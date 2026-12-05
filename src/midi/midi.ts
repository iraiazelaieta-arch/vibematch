// Web MIDI: funciona con cualquier controladora class-compliant (Pioneer, Numark,
// Hercules, Denon, Reloop, Traktor en modo MIDI, Native Instruments, etc.)
// mediante "MIDI Learn" o importando un mapeo de Mixxx (.midi.xml).
import { create } from 'zustand'
import { ACTION_BY_ID } from './actions'
import CONTROLLERS from './mixxx-controllers.json'
import { toast } from '../store'

export type MsgType = 'note' | 'cc' | 'pb'
export type MapMode = 'button' | 'abs' | 'rel64' | 'rel2c'

export interface Mapping {
  id: string
  action: string
  type: MsgType
  channel: number // 0..15
  number: number
  mode: MapMode
  invert?: boolean
  /** Controladora a la que pertenece (vacío = cualquiera). */
  device?: string
}

interface MidiState {
  autoMapped: string | null
  supported: boolean
  enabled: boolean
  error: string | null
  inputs: string[]
  mappings: Mapping[]
  learning: string | null
  monitor: string[]
  activity: number
}

const STORAGE = 'vibematch.midi.mappings'

const loadMappings = (): Mapping[] => {
  try {
    return JSON.parse(localStorage.getItem(STORAGE) || '[]')
  } catch {
    return []
  }
}

export const useMidi = create<MidiState>(() => ({
  autoMapped: localStorage.getItem('vibematch.midi.auto'),
  supported: typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator,
  enabled: false,
  error: null,
  inputs: [],
  mappings: loadMappings(),
  learning: null,
  monitor: [],
  activity: 0,
}))

useMidi.subscribe((s, prev) => {
  if (s.mappings !== prev.mappings) localStorage.setItem(STORAGE, JSON.stringify(s.mappings))
})

const uid = () => Math.random().toString(36).slice(2, 10)
const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

interface Msg {
  type: MsgType
  channel: number
  number: number
  value: number // 0..127 (pb: 0..16383)
  noteOn: boolean
}

function parse(data: Uint8Array): Msg | null {
  if (data.length < 2) return null
  const cmd = data[0] & 0xf0
  const channel = data[0] & 0x0f
  if (cmd === 0x90 || cmd === 0x80) {
    const vel = data[2] ?? 0
    return { type: 'note', channel, number: data[1], value: vel, noteOn: cmd === 0x90 && vel > 0 }
  }
  if (cmd === 0xb0) return { type: 'cc', channel, number: data[1], value: data[2] ?? 0, noteOn: (data[2] ?? 0) > 0 }
  if (cmd === 0xe0) return { type: 'pb', channel, number: 0, value: ((data[2] ?? 0) << 7) | data[1], noteOn: false }
  return null
}

const keyOf = (m: { type: MsgType; channel: number; number: number }) => `${m.type}:${m.channel}:${m.number}`

export function describe(m: Pick<Mapping, 'type' | 'channel' | 'number'>) {
  const t = m.type === 'note' ? 'Nota' : m.type === 'cc' ? 'CC' : 'Pitch'
  return m.type === 'pb' ? `${t} · canal ${m.channel + 1}` : `${t} ${m.number} · canal ${m.channel + 1}`
}

let access: MIDIAccess | null = null
const lastAbs = new Map<string, number>()

// ---- aprendizaje ----
let learnBuf: Msg[] = []
let learnDevice = ''
let learnTimer = 0

function finishLearn() {
  const action = ACTION_BY_ID.get(useMidi.getState().learning || '')
  const buf = learnBuf
  learnBuf = []
  if (!action || !buf.length) return
  let candidates = buf
  if (action.kind === 'jog') {
    const noNotes = buf.filter((m) => m.type !== 'note')
    if (noNotes.length) candidates = noNotes
  }
  // contamos por control; descartamos el LSB de pares de 14 bits (CC n+32)
  const counts = new Map<string, { m: Msg; n: number; values: number[] }>()
  for (const m of candidates) {
    const k = keyOf(m)
    const c = counts.get(k) || { m, n: 0, values: [] }
    c.n++
    c.values.push(m.value)
    counts.set(k, c)
  }
  for (const [k, c] of counts) {
    if (c.m.type === 'cc' && c.m.number >= 32 && c.m.number < 64 && counts.has(keyOf({ ...c.m, number: c.m.number - 32 }))) counts.delete(k)
  }
  const best = [...counts.values()].sort((a, b) => b.n - a.n)[0]
  if (!best) return
  const { m, values } = best

  let mode: MapMode
  if (m.type === 'note') mode = 'button'
  else if (m.type === 'pb') mode = 'abs'
  else if (action.kind === 'button') mode = 'button'
  else if (action.kind === 'jog') mode = values.every((v) => Math.abs(v - 64) < 24) ? 'rel64' : 'rel2c'
  else {
    // ¿encoder sin fin en un control continuo?
    const looksRel = values.length >= 3 && values.every((v) => v <= 8 || v >= 120)
    const looks64 = values.length >= 3 && values.every((v) => Math.abs(v - 64) <= 4 && v !== 64)
    mode = looksRel ? 'rel2c' : looks64 ? 'rel64' : 'abs'
  }

  const mapping: Mapping = { id: uid(), action: action.id, type: m.type, channel: m.channel, number: m.number, mode, device: learnDevice || undefined }
  const mappings = useMidi.getState().mappings.filter((x) => !(x.action === action.id && keyOf(x) === keyOf(mapping) && (x.device || '') === (mapping.device || '')))
  useMidi.setState({ mappings: [...mappings, mapping], learning: null })
}

/** ¿Tiene ya esta controladora controles asignados? (los mapeos sin dispositivo valen para todas) */
export function hasMappingFor(device: string) {
  return useMidi.getState().mappings.some((m) => !m.device || m.device === device)
}

export function clearDevice(device: string) {
  useMidi.setState((s) => ({ mappings: s.mappings.filter((m) => m.device !== device) }))
}

export function startLearn(actionId: string | null) {
  learnBuf = []
  clearTimeout(learnTimer)
  useMidi.setState({ learning: actionId })
}

// ---- despacho ----
function dispatch(msg: Msg, device: string) {
  const k = keyOf(msg)
  for (const map of useMidi.getState().mappings) {
    if (keyOf(map) !== k) continue
    if (map.device && map.device !== device) continue
    const action = ACTION_BY_ID.get(map.action)
    if (!action) continue

    const rel = map.mode === 'rel64' ? msg.value - 64 : map.mode === 'rel2c' ? (msg.value < 64 ? msg.value : msg.value - 128) : 0
    const sign = map.invert ? -1 : 1

    if (action.kind === 'button') {
      const pressed = msg.type === 'note' ? msg.noteOn : msg.value > 0
      action.run(pressed ? 1 : 0, map.invert ? !pressed : pressed)
    } else if (action.kind === 'continuous') {
      if (map.mode === 'rel64' || map.mode === 'rel2c') {
        action.run(clamp01((action.get?.() ?? 0.5) + (sign * rel) / 100), true)
      } else if (map.mode === 'button') {
        const pressed = msg.type === 'note' ? msg.noteOn : msg.value > 0
        action.run(pressed ? 1 : 0, pressed)
      } else {
        let x = msg.type === 'pb' ? msg.value / 16383 : msg.value / 127
        if (map.invert) x = 1 - x
        action.run(x, true)
      }
    } else {
      // jog
      if (map.mode === 'rel64' || map.mode === 'rel2c') {
        if (rel) action.run(sign * rel, true)
      } else if (map.mode === 'button') {
        if (msg.type === 'note' ? msg.noteOn : msg.value > 0) action.run(sign, true)
      } else {
        const prev = lastAbs.get(device + k)
        lastAbs.set(device + k, msg.value)
        if (prev != null) {
          let d = msg.value - prev
          if (d > 64) d -= 128
          if (d < -64) d += 128
          if (d) action.run(sign * d, true)
        }
      }
    }
  }
}

function onMessage(e: MIDIMessageEvent, device: string) {
  if (!e.data) return
  const msg = parse(e.data)
  if (!msg) return
  const st = useMidi.getState()
  const line = `${device}: ${describe(msg)} = ${msg.value}`
  useMidi.setState({ monitor: [line, ...st.monitor].slice(0, 12), activity: st.activity + 1 })

  if (st.learning) {
    // ignoramos "note off" / soltar botón para no aprender el evento equivocado
    if (msg.type === 'note' && !msg.noteOn) return
    if (learnBuf.length && device !== learnDevice) return
    learnDevice = device
    learnBuf.push(msg)
    if (learnBuf.length === 1) learnTimer = window.setTimeout(finishLearn, 450)
    return
  }
  dispatch(msg, device)
}

function bindInputs() {
  if (!access) return
  const names: string[] = []
  access.inputs.forEach((input) => {
    const name = input.name || 'MIDI'
    input.onmidimessage = (e: MIDIMessageEvent) => onMessage(e, name)
    names.push(name)
  })
  const prev = useMidi.getState().inputs
  useMidi.setState({ inputs: names })
  // cada controladora nueva sin mapeo propio: intentamos configurarla sola
  for (const fresh of names.filter((n) => !prev.includes(n))) {
    if (hasMappingFor(fresh)) continue
    autoConfigure(fresh)
      .then((r) => r ? toast(`${fresh} detectada y configurada (${r.count} controles)`) : toast(`${fresh} conectada. Abre "Controladora" y usa el asistente para configurarla en 2 minutos.`))
      .catch(() => {})
  }
}

// ---- Configuración automática: busca tu controladora entre los mapeos de Mixxx ----
const MIXXX_COMMIT = '9021282efb1b125dc7a34a4abea3dd0a08b1bdcc'
const norm = (s: string) => s.toLowerCase().replace(/\.midi\.xml$/, '').replace(/[^a-z0-9]/g, '')

function lcs(a: string, b: string) {
  let best = 0
  const dp = new Array(b.length + 1).fill(0)
  for (let i = 1; i <= a.length; i++) {
    let prev = 0
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j]
      dp[j] = a[i - 1] === b[j - 1] ? prev + 1 : 0
      if (dp[j] > best) best = dp[j]
      prev = tmp
    }
  }
  return best
}

/** Devuelve el archivo de Mixxx que mejor encaja con el nombre del dispositivo MIDI. */
export function findControllerMapping(deviceName: string): string | null {
  const dev = norm(deviceName.replace(/\b(midi|usb|port|\d+:\d+)\b/gi, ''))
  if (dev.length < 3) return null
  let best: { file: string; score: number } | null = null
  for (const file of CONTROLLERS as string[]) {
    const f = norm(file)
    let score = lcs(dev, f)
    // penalizamos archivos con mucho texto que no aparece en el dispositivo (p.ej. otro modelo)
    score -= Math.max(0, f.length - score) * 0.05
    if (!best || score > best.score) best = { file, score }
  }
  return best && best.score >= 5 ? best.file : null
}

export async function autoConfigure(deviceName: string): Promise<{ file: string; count: number } | null> {
  const file = findControllerMapping(deviceName)
  if (!file) return null
  const url = `https://raw.githubusercontent.com/mixxxdj/mixxx/${MIXXX_COMMIT}/res/controllers/${encodeURIComponent(file)}`
  const r = await fetch(url)
  if (!r.ok) return null
  const maps = parseMixxx(await r.text())
  if (!maps.length) return null
  const label = file.replace(/\.midi\.xml$/, '').replace(/[-_]/g, ' ')
  localStorage.setItem('vibematch.midi.auto', label)
  const others = useMidi.getState().mappings.filter((m) => m.device !== deviceName)
  useMidi.setState({ mappings: [...others, ...maps.map((m) => ({ ...m, device: deviceName }))], autoMapped: label })
  return { file: label, count: maps.length }
}

export async function enableMidi() {
  if (!useMidi.getState().supported) {
    useMidi.setState({ error: 'Tu navegador no soporta Web MIDI. Usa Chrome, Edge, Opera o Firefox.' })
    return
  }
  try {
    access = await navigator.requestMIDIAccess({ sysex: false })
    access.onstatechange = bindInputs
    bindInputs()
    useMidi.setState({ enabled: true, error: null })
  } catch {
    useMidi.setState({ error: 'Permiso MIDI denegado. Actívalo en la configuración del sitio del navegador.' })
  }
}

export function updateMapping(id: string, patch: Partial<Mapping>) {
  useMidi.setState((s) => ({ mappings: s.mappings.map((m) => (m.id === id ? { ...m, ...patch } : m)) }))
}
export function removeMapping(id: string) {
  useMidi.setState((s) => ({ mappings: s.mappings.filter((m) => m.id !== id) }))
}
export function clearMappings() {
  useMidi.setState({ mappings: [] })
}

export function exportMappings() {
  const blob = new Blob([JSON.stringify({ app: 'vibematch', version: 1, mappings: useMidi.getState().mappings }, null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `vibematch-mapeo-${(useMidi.getState().inputs[0] || 'midi').replace(/\W+/g, '-')}.json`
  a.click()
}

/** Importa un mapeo propio (.json) o de Mixxx (.midi.xml). Devuelve cuántos controles se mapearon. */
export async function importMappingFile(file: File): Promise<number> {
  const text = await file.text()
  let maps: Mapping[]
  if (text.trimStart().startsWith('<')) maps = parseMixxx(text)
  else {
    const j = JSON.parse(text)
    maps = (j.mappings || j).filter((m: Mapping) => ACTION_BY_ID.has(m.action)).map((m: Mapping) => ({ ...m, id: uid() }))
  }
  useMidi.setState({ mappings: maps, autoMapped: null })
  return maps.length
}

// ---- Importador de mapeos Mixxx ----
// Mixxx tiene mapeos para cientos de controladoras. Importamos los controles
// directos (los que llevan lógica en JavaScript se aproximan: jog, etc.).
function mixxxAction(group: string, key: string): string | null {
  const deckOf = (g: string) => (g.includes('[Channel1]') ? 'A' : g.includes('[Channel2]') ? 'B' : null)
  const k = key.split('.').pop() || key
  const kl = key.toLowerCase()
  if (group === '[Master]' || group === '[Mixer]') {
    if (k === 'crossfader') return 'crossfader'
    if (k === 'gain') return 'master'
    if (k === 'headMix') return 'cueMix'
    if (k === 'headGain') return 'hpVol'
    return null
  }
  if (group === '[Library]' || group === '[Playlist]') {
    if (k === 'MoveVertical' || k === 'SelectTrackKnob') return 'browse'
    if (k === 'MoveUp' || k === 'SelectPrevTrack') return 'browseUp'
    if (k === 'MoveDown' || k === 'SelectNextTrack') return 'browseDown'
    return null
  }
  const d = deckOf(group)
  if (!d) return null
  if (group.startsWith('[EqualizerRack1_')) {
    return k === 'parameter1' ? `${d}.eqLow` : k === 'parameter2' ? `${d}.eqMid` : k === 'parameter3' ? `${d}.eqHigh` : null
  }
  if (group.startsWith('[QuickEffectRack1_')) return k === 'super1' ? `${d}.filter` : null
  const direct: Record<string, string> = {
    play: 'play', cue_default: 'cue', cue_cdj: 'cue', sync_enabled: 'sync', beatsync: 'sync', beatsync_tempo: 'sync',
    rate: 'tempo', volume: 'volume', pregain: 'trim', pfl: 'pfl', filterLow: 'eqLow', filterMid: 'eqMid', filterHigh: 'eqHigh',
    loop_halve: 'loopHalve', loop_double: 'loopDouble', reloop_toggle: 'reloop', reloop_exit: 'reloop',
    beatjump_backward: 'jumpBack', beatjump_4_backward: 'jumpBack', beatjump_forward: 'jumpFwd', beatjump_4_forward: 'jumpFwd',
    rate_temp_down: 'bendDown', rate_temp_up: 'bendUp', LoadSelectedTrack: 'load', jog: 'jog',
  }
  if (direct[k]) return `${d}.${direct[k]}`
  let m = k.match(/^hotcue_([1-4])_(activate|clear)$/)
  if (m) return m[2] === 'clear' ? `${d}.hotcueClear${m[1]}` : `${d}.hotcue${m[1]}`
  m = k.match(/^beatloop_(\d+)_(toggle|activate)$/)
  if (m && ['1', '2', '4', '8', '16'].includes(m[1])) return `${d}.loop${m[1]}`
  if (kl.includes('jog') || kl.includes('wheel')) return `${d}.jog`
  if (/play/i.test(k) && !/playlist/i.test(k)) return `${d}.play`
  if (/^cue/i.test(k)) return `${d}.cue`
  if (/sync/i.test(k)) return `${d}.sync`
  return null
}

function parseMixxx(xml: string): Mapping[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.querySelector('parsererror')) throw new Error('XML no válido')
  const out: Mapping[] = []
  const seen = new Set<string>()
  doc.querySelectorAll('controls > control').forEach((c) => {
    const txt = (sel: string) => c.querySelector(sel)?.textContent?.trim() || ''
    const group = txt('group')
    const key = txt('key')
    const status = parseInt(txt('status'), 16)
    const number = parseInt(txt('midino'), 16)
    if (isNaN(status)) return
    const opts = new Set([...c.querySelectorAll('options > *')].map((o) => o.tagName.toLowerCase()))
    if (opts.has('fourteen-bit-lsb')) return
    const actionId = mixxxAction(group, key)
    const action = actionId ? ACTION_BY_ID.get(actionId) : null
    if (!action) return
    const cmd = status & 0xf0
    const type: MsgType = cmd === 0xb0 ? 'cc' : cmd === 0xe0 ? 'pb' : 'note'
    if (cmd === 0x80) return // los note-off van implícitos
    let mode: MapMode = action.kind === 'button' ? 'button' : 'abs'
    if (action.kind === 'jog') mode = opts.has('selectknob') ? 'rel2c' : 'rel64'
    if (action.kind === 'continuous' && (opts.has('diff') || opts.has('spread64'))) mode = 'rel64'
    if (action.kind === 'continuous' && opts.has('selectknob')) mode = 'rel2c'
    if (type === 'note' && action.kind !== 'jog') mode = 'button'
    const mapping: Mapping = { id: uid(), action: action.id, type, channel: status & 0x0f, number: type === 'pb' ? 0 : number, mode, invert: opts.has('invert') || undefined }
    const sig = `${mapping.action}|${keyOf(mapping)}`
    if (seen.has(sig)) return
    seen.add(sig)
    out.push(mapping)
  })
  return out
}
