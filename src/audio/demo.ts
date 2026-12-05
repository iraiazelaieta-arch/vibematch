// Música de práctica: pistas de house/techno generadas en el navegador.
// Tienen estructura de pista de club real (intro y outro solo con batería para
// mezclar, frases de 16 compases, break y drop) y tonalidad conocida, así que
// sirven para practicar beatmatching, frases, EQ y mezcla armónica sin subir nada.
import type { Track } from '../types'

export type DemoStyle = 'deep' | 'house' | 'techno'

export interface DemoSpec {
  id: string
  title: string
  bpm: number
  /** Tónica: 0 = Do, 9 = La… */
  tonic: number
  minor: boolean
  style: DemoStyle
  /** Intensidad 0-1: cuánto empuja la pista (hats, arpegio, saturación). */
  drive: number
  seed: number
}

const STYLE_NAME: Record<DemoStyle, string> = { deep: 'Deep house', house: 'House', techno: 'Techno' }

export const DEMOS: DemoSpec[] = [
  { id: 'luz', title: 'Primera Luz', bpm: 118, tonic: 9, minor: true, style: 'deep', drive: 0.15, seed: 11 },
  { id: 'atardecer', title: 'Atardecer', bpm: 112, tonic: 2, minor: true, style: 'deep', drive: 0.1, seed: 12 },
  { id: 'azotea', title: 'Azotea', bpm: 120, tonic: 4, minor: true, style: 'house', drive: 0.35, seed: 13 },
  { id: 'neon', title: 'Neón', bpm: 122, tonic: 2, minor: true, style: 'house', drive: 0.4, seed: 14 },
  { id: 'marea', title: 'Marea Alta', bpm: 124, tonic: 9, minor: true, style: 'house', drive: 0.5, seed: 15 },
  { id: 'kilometro', title: 'Kilómetro Cero', bpm: 124, tonic: 6, minor: true, style: 'house', drive: 0.5, seed: 16 },
  { id: 'ciudad', title: 'Ciudad Dormida', bpm: 125, tonic: 0, minor: false, style: 'house', drive: 0.45, seed: 17 },
  { id: 'sotano', title: 'Sótano', bpm: 126, tonic: 9, minor: true, style: 'techno', drive: 0.65, seed: 18 },
  { id: 'pulso', title: 'Pulso', bpm: 128, tonic: 4, minor: true, style: 'techno', drive: 0.75, seed: 19 },
  { id: 'nave', title: 'Nave 9', bpm: 132, tonic: 11, minor: true, style: 'techno', drive: 0.85, seed: 20 },
  { id: 'hora', title: 'Hora Punta', bpm: 138, tonic: 11, minor: true, style: 'techno', drive: 1, seed: 21 },
  { id: 'brisa', title: 'Brisa', bpm: 116, tonic: 7, minor: true, style: 'deep', drive: 0.2, seed: 22 },
]

/** Estructura (en compases): intro y outro solo batería para que se puedan mezclar. */
interface Section { name: string; bars: number; kick: boolean; hats: boolean; clap: boolean; bass: boolean; chords: boolean; arp: boolean; riser?: boolean; crash?: boolean }
const SECTIONS: Section[] = [
  { name: 'intro', bars: 16, kick: true, hats: true, clap: false, bass: false, chords: false, arp: false },
  { name: 'build', bars: 16, kick: true, hats: true, clap: true, bass: true, chords: false, arp: false, crash: true },
  { name: 'main', bars: 16, kick: true, hats: true, clap: true, bass: true, chords: true, arp: false, crash: true },
  { name: 'break', bars: 8, kick: false, hats: false, clap: false, bass: false, chords: true, arp: false, riser: true },
  { name: 'drop', bars: 32, kick: true, hats: true, clap: true, bass: true, chords: true, arp: true, crash: true },
  { name: 'outro', bars: 16, kick: true, hats: true, clap: false, bass: false, chords: false, arp: false, crash: true },
]
const TOTAL_BARS = SECTIONS.reduce((a, s) => a + s.bars, 0)

export const demoDuration = (s: DemoSpec) => (TOTAL_BARS * 4 * 60) / s.bpm

export function demoTrack(s: DemoSpec): Track {
  return {
    id: `demo-${s.id}`,
    source: 'demo',
    demoId: s.id,
    title: s.title,
    artist: 'Vibematch Studio',
    genre: STYLE_NAME[s.style],
    duration: demoDuration(s),
    bpm: s.bpm,
  }
}

export const DEMO_TRACKS: Track[] = DEMOS.map(demoTrack)
export const demoById = (id: string) => DEMOS.find((d) => d.id === id)
export const demoTrackById = (id: string) => DEMO_TRACKS.find((t) => t.demoId === id)!

// ---------------------------------------------------------------------------
// Síntesis

const SR = 44100
const TAU = Math.PI * 2
const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12)

function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function kick(drive: number): Float32Array {
  const len = Math.floor(SR * 0.42)
  const out = new Float32Array(len)
  let ph = 0
  for (let i = 0; i < len; i++) {
    const t = i / SR
    const f = 46 + 120 * Math.exp(-t * 30)
    ph += (TAU * f) / SR
    const env = Math.exp(-t * (6.5 - drive * 1.5))
    const click = i < 180 ? (1 - i / 180) * 0.35 * Math.sin(i * 0.9) : 0
    out[i] = Math.tanh(Math.sin(ph) * env * (1.8 + drive * 1.5)) * 0.95 + click
  }
  return out
}

function noise(r: () => number, dur: number, decay: number, hp: number, lp = 1, attack = 0): Float32Array {
  const len = Math.floor(SR * dur)
  const out = new Float32Array(len)
  let px = 0, py = 0, l = 0
  for (let i = 0; i < len; i++) {
    const t = i / SR
    const x = r() * 2 - 1
    py = hp * (py + x - px) // paso alto de un polo
    px = x
    l += lp * (py - l) // paso bajo
    const env = (attack ? Math.min(1, t / attack) : 1) * Math.exp(-t * decay)
    out[i] = l * env
  }
  return out
}

function clap(r: () => number): Float32Array {
  const len = Math.floor(SR * 0.3)
  const out = new Float32Array(len)
  let px = 0, py = 0, l = 0
  for (let i = 0; i < len; i++) {
    const t = i / SR
    const x = r() * 2 - 1
    py = 0.92 * (py + x - px)
    px = x
    l += 0.45 * (py - l)
    // tres golpes muy juntos y una cola
    const burst = [0, 0.011, 0.022].reduce((a, o) => a + (t >= o ? Math.exp(-(t - o) * 180) : 0), 0)
    const env = Math.min(1, burst) * 0.8 + Math.exp(-t * 16) * 0.55
    out[i] = l * env * 1.4
  }
  return out
}

/** Bajo: diente de sierra + sub con filtro paso bajo que se cierra. */
function bassNote(m: number, len: number, bright: number, style: DemoStyle): Float32Array {
  const out = new Float32Array(len)
  const f = mtof(m)
  let ph = 0, l1 = 0, l2 = 0
  for (let i = 0; i < len; i++) {
    const t = i / SR
    ph = (ph + f / SR) % 1
    const saw = 2 * ph - 1
    const sub = Math.sin(ph * TAU)
    const fc = 90 + bright * (style === 'techno' ? 2600 : 1400) * Math.exp(-t * (style === 'deep' ? 6 : 14))
    const a = 1 - Math.exp((-TAU * fc) / SR)
    l1 += a * (saw - l1)
    l2 += a * (l1 - l2)
    const env = Math.min(1, t / 0.003) * Math.min(1, (len - i) / (SR * 0.012))
    out[i] = (l2 * 0.75 + sub * 0.55) * env
  }
  return out
}

/** Acorde: dos sierras desafinadas por nota, filtradas. Stab corto o pad largo. */
function chord(notes: number[], len: number, pad: boolean, cutoff: number): Float32Array {
  const out = new Float32Array(len)
  for (const m of notes) {
    for (const det of [-0.08, 0.08]) {
      const f = mtof(m + det)
      let ph = Math.random(), l = 0
      for (let i = 0; i < len; i++) {
        const t = i / SR
        ph = (ph + f / SR) % 1
        const fc = pad ? cutoff * (0.6 + 0.4 * Math.sin(t * 0.8)) : cutoff * (0.3 + Math.exp(-t * 9))
        l += (1 - Math.exp((-TAU * fc) / SR)) * (2 * ph - 1 - l)
        const env = pad ? Math.min(1, t / 0.35) * Math.min(1, (len - i) / (SR * 0.3)) : Math.exp(-t * 7) * Math.min(1, t / 0.004)
        out[i] += l * env * 0.16
      }
    }
  }
  return out
}

function pluck(m: number, bright: number): Float32Array {
  const len = Math.floor(SR * 0.22)
  const out = new Float32Array(len)
  const f = mtof(m)
  let ph = 0, l = 0
  for (let i = 0; i < len; i++) {
    const t = i / SR
    ph = (ph + f / SR) % 1
    const sq = ph < 0.5 ? 1 : -1
    const fc = 400 + bright * 4000 * Math.exp(-t * 25)
    l += (1 - Math.exp((-TAU * fc) / SR)) * (sq - l)
    out[i] = l * Math.exp(-t * 16) * Math.min(1, t / 0.002) * 0.35
  }
  return out
}

function add(dst: Float32Array, src: Float32Array, at: number, gain: number) {
  const start = Math.max(0, Math.floor(at))
  const n = Math.min(src.length, dst.length - start)
  for (let i = 0; i < n; i++) dst[start + i] += src[i] * gain
}

/** Progresiones de 4 compases (raíz relativa a la tónica + calidad del acorde). */
const PROG_MINOR: [number, boolean][] = [[0, true], [8, false], [3, false], [10, false]]
const PROG_MINOR_ALT: [number, boolean][] = [[0, true], [5, true], [8, false], [7, true]]
const PROG_MAJOR: [number, boolean][] = [[0, false], [7, false], [9, true], [5, false]]

/** Genera la pista completa (mono, 44,1 kHz). */
export function renderDemo(s: DemoSpec): Float32Array<ArrayBuffer> {
  const r = rng(s.seed)
  const beat = (60 / s.bpm) * SR
  const step = beat / 4
  const bar = beat * 4
  const out = new Float32Array(Math.ceil(TOTAL_BARS * bar + SR * 0.5))
  const d = s.drive

  const K = kick(d)
  const CH = noise(r, 0.07, 70, 0.96, 0.9)
  const OH = noise(r, 0.32, 11, 0.97, 0.85)
  const CL = clap(r)
  const CRASH = noise(r, 2.2, 1.8, 0.95, 0.7)
  const RIM = noise(r, 0.04, 120, 0.7, 0.6)

  const prog = s.minor ? (s.seed % 2 ? PROG_MINOR : PROG_MINOR_ALT) : PROG_MAJOR
  const chordNotes = (bi: number, oct: number, seventh: boolean) => {
    const [root, minor] = prog[bi % 4]
    const base = 48 + ((s.tonic + root) % 12) + oct * 12
    const n = [base, base + (minor ? 3 : 4), base + 7]
    if (seventh) n.push(base + (minor ? 10 : 11))
    return n
  }
  const bassRoot = (bi: number) => {
    let m = 36 + ((s.tonic + prog[bi % 4][0]) % 12)
    if (m > 43) m -= 12
    return m
  }

  const bassCache = new Map<string, Float32Array>()
  const getBass = (m: number, steps: number) => {
    const key = `${m}-${steps}`
    let b = bassCache.get(key)
    if (!b) bassCache.set(key, (b = bassNote(m, Math.floor(step * steps), 0.35 + d * 0.6, s.style)))
    return b
  }
  const chordCache = new Map<string, Float32Array>()
  const getChord = (bi: number, pad: boolean) => {
    const key = `${bi % 4}-${pad}`
    let c = chordCache.get(key)
    if (!c) chordCache.set(key, (c = chord(chordNotes(bi, s.style === 'techno' ? 0 : 1, s.style === 'deep'), Math.floor(pad ? bar : step * 3), pad, s.style === 'techno' ? 1400 : 2200)))
    return c
  }
  const pluckCache = new Map<number, Float32Array>()
  const getPluck = (m: number) => {
    let p = pluckCache.get(m)
    if (!p) pluckCache.set(m, (p = pluck(m, 0.4 + d * 0.6)))
    return p
  }

  // patrones de bajo (pasos de semicorchea → semitonos sobre la raíz)
  const BASS: Record<DemoStyle, [number, number, number][]> = {
    deep: [[0, 0, 3], [3, 0, 2], [6, 7, 2], [10, 0, 3], [14, 12, 2]],
    house: [[2, 0, 1.6], [6, 0, 1.6], [10, 0, 1.6], [13, 12, 1], [14, 0, 1.6]],
    techno: [1, 2, 3, 5, 6, 7, 9, 10, 11, 13, 14, 15].map((st) => [st, st === 7 || st === 15 ? 12 : 0, 0.85]),
  }

  let barNo = 0
  for (const sec of SECTIONS) {
    for (let b = 0; b < sec.bars; b++, barNo++) {
      const t0 = barNo * bar
      const lastBarOfSection = b === sec.bars - 1
      if (sec.crash && b === 0) add(out, CRASH, t0, 0.22)
      for (let st = 0; st < 16; st++) {
        const at = t0 + st * step
        if (sec.kick && st % 4 === 0) add(out, K, at, 0.95)
        if (sec.hats) {
          if (st % 4 === 2) add(out, sec.arp && s.style !== 'deep' ? OH : CH, at, sec.arp && s.style !== 'deep' ? 0.16 + d * 0.06 : 0.22)
          if (s.style === 'techno' && st % 2 === 1) add(out, CH, at, 0.08 + d * 0.06)
          if (s.style === 'house' && st % 4 === 3 && r() < 0.5) add(out, CH, at, 0.1)
        }
        if (sec.clap && (st === 4 || st === 12)) add(out, CL, at, s.style === 'deep' ? 0.3 : 0.42)
        if (s.style === 'deep' && sec.hats && (st === 7 || st === 10) && barNo % 2) add(out, RIM, at, 0.25)
        // redoble al final de cada sección (marca la frase)
        if (lastBarOfSection && sec.name !== 'outro' && st >= 12 && (sec.clap || sec.name === 'intro')) add(out, CL, at, 0.12 + (st - 12) * 0.06)
      }
      if (sec.bass && !(sec.name === 'outro')) {
        for (const [st, semi, len] of BASS[s.style]) add(out, getBass(bassRoot(barNo) + semi, len), t0 + st * step, 0.5)
      }
      if (sec.chords) {
        if (s.style === 'deep' || sec.name === 'break') add(out, getChord(barNo, true), t0, sec.name === 'break' ? 0.5 : 0.32)
        else if (s.style === 'house') for (const st of [3, 6, 10, 14]) add(out, getChord(barNo, false), t0 + st * step, 0.4)
        else if (barNo % 2 === 0) add(out, getChord(barNo, false), t0 + 14 * step, 0.5)
      }
      if (sec.arp && d > 0.3) {
        const notes = chordNotes(barNo, 1 + (s.style === 'techno' ? 0 : 1), false)
        for (let st = 0; st < 16; st++) add(out, getPluck(notes[(st * 3 + (st >> 2)) % notes.length] + (st % 8 === 7 ? 12 : 0)), t0 + st * step, 0.18 + d * 0.12)
      }
      if (sec.riser) {
        // ruido que sube durante el break
        const R = noise(r, bar / SR, 0, 0.9 + 0.09 * (b / sec.bars), 0.5)
        add(out, R, t0, 0.04 + 0.18 * Math.pow(b / sec.bars, 2))
      }
    }
  }

  // un poco de "pegamento": saturación suave y normalización
  let peak = 0
  for (let i = 0; i < out.length; i++) {
    const v = Math.tanh(out[i] * (1.1 + d * 0.4))
    out[i] = v
    if (Math.abs(v) > peak) peak = Math.abs(v)
  }
  const g = 0.89 / (peak || 1)
  for (let i = 0; i < out.length; i++) out[i] *= g
  return out
}

const cache = new Map<string, AudioBuffer>()

export function demoBuffer(id: string, ctx: BaseAudioContext): AudioBuffer {
  const hit = cache.get(id)
  if (hit) return hit
  const spec = demoById(id)
  if (!spec) throw new Error('Pista de práctica desconocida')
  const data = renderDemo(spec)
  const buf = ctx.createBuffer(1, data.length, SR)
  buf.copyToChannel(data, 0)
  cache.set(id, buf)
  if (cache.size > 4) cache.delete(cache.keys().next().value!)
  return buf
}
