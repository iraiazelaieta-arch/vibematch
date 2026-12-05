// El público virtual: escucha lo que sale por el master y reacciona a tu
// BEAT MATCH (¿están cuadrados los platos?) y a tu VIBE MATCH (¿encaja la pista
// que entra en tonalidad, tempo y energía con la que sonaba y con lo que pide la sala?).
import { create } from 'zustand'
import { harmonicMatch, shiftedKey } from '../audio/analysis'
import type { Deck, DeckId } from '../audio/deck'
import { getEngine, hasEngine, peakDb } from '../audio/engine'
import { addReport, type SetReport, type TransitionResult } from '../profile'
import { useApp } from '../store'
import { training } from '../training'
import { GIGS, type Gig } from './gigs'

export interface CrowdEvent {
  id: number
  at: number
  text: string
  icon: string
  kind: 'good' | 'bad' | 'info'
  delta: number
}

export interface VibeInfo {
  score: number
  harmonic: { score: number; label: string } | null
  bpmFit: number
  energyFit: number
  labels: string[]
}

interface CrowdState {
  gig: Gig
  running: boolean
  elapsed: number
  hype: number
  crowd: number
  score: number
  combo: number
  energyNow: number
  energyTarget: number
  bpmOk: boolean
  events: CrowdEvent[]
  lastTransition: TransitionResult | null
  report: SetReport | null
}

export const useCrowd = create<CrowdState>(() => ({
  gig: GIGS[0],
  running: false,
  elapsed: 0,
  hype: 40,
  crowd: 0.35,
  score: 0,
  combo: 0,
  energyNow: 0,
  energyTarget: 6,
  bpmOk: true,
  events: [],
  lastTransition: null,
  report: null,
}))

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v))
const other = (d: DeckId): DeckId => (d === 'A' ? 'B' : 'A')

let evId = 0
function emit(text: string, icon: string, kind: CrowdEvent['kind'], delta = 0, hypeDelta = 0) {
  useCrowd.setState((s) => ({
    events: [{ id: ++evId, at: performance.now(), text, icon, kind, delta }, ...s.events].slice(0, 6),
    score: Math.max(0, s.score + delta),
    hype: clamp(s.hype + hypeDelta, 0, 100),
  }))
}

// ---------- utilidades de análisis en vivo ----------

function lowOpen(id: DeckId) {
  return useApp.getState().decks[id].eq.low > -0.35
}

/** Energía (1-10) que aporta un plato ahora mismo, teniendo en cuenta EQ y filtro. */
function deckEnergy(d: Deck): number {
  const a = d.analysis
  if (!a) return 0
  const curve = a.energyCurve[Math.min(a.energyCurve.length - 1, Math.floor(d.position))] ?? 0.5
  const ds = useApp.getState().decks[d.id]
  const bass = ds.eq.low <= -0.98 ? 0.55 : ds.eq.low < 0 ? 1 + ds.eq.low * 0.4 : 1
  const filt = 1 - Math.min(0.45, Math.abs(ds.filter) * 0.5)
  return a.energy * (0.5 + 0.5 * curve) * bass * filt
}

export function vibeBetween(from: Deck, to: Deck, gig: Gig = useCrowd.getState().gig): VibeInfo | null {
  if (!from.analysis || !to.analysis || !from.bpm || !to.bpm) return null
  const labels: string[] = []
  let harmonic: VibeInfo['harmonic'] = null
  const kf = shiftedKey(from.analysis.key, from.rate)
  const kt = shiftedKey(to.analysis.key, 1 + to.tempo)
  harmonic = harmonicMatch(kf, kt)
  labels.push(harmonic.label)

  // ¿cuánto hay que estirar la pista que entra?
  const target = from.currentBpm
  const ratios = [0.5, 1, 2].map((r) => Math.abs((to.bpm * r) / target - 1))
  const stretch = Math.min(...ratios)
  const bpmFit = stretch <= 0.03 ? 1 : clamp(1 - (stretch - 0.03) / 0.07, 0.15, 1)
  if (stretch > 0.06) labels.push(`Tempo muy distinto (${(stretch * 100).toFixed(0)} %)`)

  // energía: ¿va en la dirección que pide la sala?
  const dE = to.analysis.energy - from.analysis.energy
  const slope = gig.energy[1] - gig.energy[0]
  const pref = slope > 0.5 ? 0.6 : slope < -0.5 ? -0.6 : 0
  const energyFit = clamp(1 - Math.max(0, Math.abs(dE - pref) - 0.8) / 3)
  if (dE > 2) labels.push('Subidón de energía')
  else if (dE < -2) labels.push('Bajón de energía')
  else labels.push('Energía coherente')

  const score = Math.round(100 * (0.45 * harmonic.score + 0.3 * bpmFit + 0.25 * energyFit))
  return { score, harmonic, bpmFit, energyFit, labels }
}

// ---------- estado interno del motor ----------

interface Overlap {
  start: number
  from: DeckId
  to: DeckId
  qSum: number
  qT: number
  lowQT: number
  trainwreck: boolean
  clashT: number
  bassClash: boolean
  swap: 0 | 1 | 2
  phrase: boolean
  vibe: VibeInfo | null
}

let overlap: Overlap | null = null
let dominant: DeckId | null = null
let silenceT = 0
let hasPlayed = false
let clipT = 0
let clipCooldown = 0
let dropCooldown = 0
let recentQuality = 0.8
let hypeSamples: number[] = []
let sampleT = 0
let stats = { trainwrecks: 0, bassClashes: 0, silences: 0, peakCrowd: 0, hypeSum: 0, hypeT: 0 }
let transitions: TransitionResult[] = []
const prevEnergy: Record<DeckId, number[]> = { A: [], B: [] }

function beatIndex(d: Deck) {
  return (d.position - d.firstBeat) / d.beatLen
}

function startOverlap(from: DeckId) {
  const e = getEngine()
  const to = other(from)
  const df = e.decks[from], dt = e.decks[to]
  // ¿entran las frases a la vez? (múltiplos de 16 beats)
  let phrase = false
  if (df.bpm && dt.bpm) {
    const diff = (((beatIndex(dt) - beatIndex(df)) % 16) + 16) % 16
    phrase = diff < 0.35 || diff > 15.65
  }
  overlap = { start: useCrowd.getState().elapsed, from, to, qSum: 0, qT: 0, lowQT: 0, trainwreck: false, clashT: 0, bassClash: false, swap: 0, phrase, vibe: vibeBetween(df, dt) }
}

function finishOverlap(completed: boolean) {
  const o = overlap
  overlap = null
  if (!o) return
  const s = useCrowd.getState()
  const overlapSec = s.elapsed - o.start
  if (!completed || overlapSec < 0.8) return

  const notes: string[] = []
  const beatmatch = o.qT > 0 ? (o.qSum / o.qT) * 100 : 100
  const vibe = o.vibe?.score ?? 60
  const isCut = overlapSec < 3
  let score = isCut ? 0.3 * beatmatch + 0.5 * vibe + 12 : 0.5 * beatmatch + 0.35 * vibe + 12
  if (o.phrase) { score += 10; notes.push('Entrada en frase') }
  if (o.swap === 2) { score += 10; notes.push('Bass swap limpio') }
  if (o.bassClash) { score -= 15; notes.push('Graves pisados') }
  if (o.trainwreck) { score -= 30; notes.push('Tren descarrilado') }
  if (isCut) notes.push('Corte rápido')
  else if (overlapSec > 20 && beatmatch > 80) { score += 5; notes.push('Blend largo') }
  if (o.vibe?.harmonic && o.vibe.harmonic.score >= 0.85) notes.push('Armónica')
  score = Math.round(clamp(score, 0, 100))
  const grade = score >= 90 ? '¡PERFECTA!' : score >= 75 ? 'MUY BUENA' : score >= 55 ? 'CORRECTA' : 'FLOJA'
  const combo = score >= 75 ? s.combo + 1 : 0
  const points = Math.round(score * 3 * (1 + combo * 0.25))
  const result: TransitionResult = { at: o.start, from: o.from, to: o.to, score, grade, beatmatch: Math.round(beatmatch), vibe, overlapSec, notes }
  transitions.push(result)
  useCrowd.setState({ combo, lastTransition: result })
  emit(`Transición ${grade} · ${notes.slice(0, 2).join(' · ') || `${score}/100`}`, score >= 90 ? 'cheer' : score >= 75 ? 'fire' : score >= 55 ? 'ok' : 'meh', score >= 55 ? 'good' : 'bad', points, (score - 55) / 2.5)
}

// ---------- bucle principal (lo llama el loop global ~60 fps) ----------

export function tick(dt: number) {
  if (!hasEngine()) return
  const e = getEngine()
  const s = useCrowd.getState()
  const { A, B } = e.decks
  const aud = { A: e.audibility('A'), B: e.audibility('B') }
  const gig = s.gig
  const elapsed = s.running ? s.elapsed + dt : s.elapsed
  const anyPlaying = (A.playing && aud.A > 0.05) || (B.playing && aud.B > 0.05)

  // energía y lo que pide la sala
  const eA = aud.A * deckEnergy(A)
  const eB = aud.B * deckEnergy(B)
  const energyNow = Math.max(eA, eB) + 0.15 * Math.min(eA, eB)
  const progress = gig.minutes ? clamp(elapsed / (gig.minutes * 60)) : 0
  const energyTarget = gig.energy[0] + (gig.energy[1] - gig.energy[0]) * progress
  const domDeck = aud.A >= aud.B ? A : B
  const bpm = domDeck.currentBpm
  const bpmOk = !bpm || (bpm >= gig.bpm[0] - 0.5 && bpm <= gig.bpm[1] + 0.5) || gig.id === 'free'
  const bpmFit = bpmOk ? 1 : clamp(1 - Math.min(Math.abs(bpm - gig.bpm[0]), Math.abs(bpm - gig.bpm[1])) / 10)
  const energyFit = clamp(1 - Math.abs(energyNow - energyTarget) / 4)

  // silencio y saturación
  const level = peakDb(e.masterMeter)
  if (s.running && level > -40) hasPlayed = true
  if (s.running && hasPlayed && level < -50) {
    silenceT += dt
    if (silenceT > 2 && silenceT - dt <= 2) { stats.silences++; emit('¡Silencio en la pista!', 'silence', 'bad', -100, -10) }
  } else silenceT = 0
  clipCooldown -= dt
  if (level > -0.3) clipT += dt
  else clipT = Math.max(0, clipT - dt)
  if (clipT > 1.5 && clipCooldown <= 0) { clipCooldown = 12; emit('Master en rojo: baja el GAIN', 'clip', 'bad', -30, -3) }

  // solapes entre platos → beat match en vivo
  const both = A.playing && B.playing && aud.A > 0.15 && aud.B > 0.15
  if (both && !overlap) startOverlap(dominant ?? (aud.A >= aud.B ? 'A' : 'B'))
  if (overlap) {
    if (both) {
      const info = training.phaseInfo()
      if (info) {
        const q = clamp(1 - (Math.abs(info.offsetMs) - 10) / 40) * clamp(1 - Math.abs(info.bpmDiff) / 1.5)
        const w = Math.min(aud.A, aud.B)
        overlap.qSum += q * dt * w
        overlap.qT += dt * w
        recentQuality += (q - recentQuality) * dt * 0.3
        if (q < 0.35 && w > 0.3) overlap.lowQT += dt
        else overlap.lowQT = Math.max(0, overlap.lowQT - dt)
        if (overlap.lowQT > 1.2 && !overlap.trainwreck) {
          overlap.trainwreck = true
          stats.trainwrecks++
          useCrowd.setState({ combo: 0 })
          emit('¡Tren descarrilado! Los bombos galopan', 'wreck', 'bad', -150, -12)
        }
      }
      const fromOpen = lowOpen(overlap.from), toOpen = lowOpen(overlap.to)
      if (fromOpen && toOpen && aud.A > 0.5 && aud.B > 0.5) overlap.clashT += dt
      if (overlap.clashT > 3.5 && !overlap.bassClash) {
        overlap.bassClash = true
        stats.bassClashes++
        emit('Choque de graves: quita LOW a una pista', 'bass', 'bad', -60, -5)
      }
      if (overlap.swap === 0 && fromOpen && !toOpen) overlap.swap = 1
      if (overlap.swap === 1 && toOpen && !fromOpen) overlap.swap = 2
    } else {
      const toStays = e.decks[overlap.to].playing && aud[overlap.to] > 0.15
      finishOverlap(toStays)
    }
  }
  if (aud.A > 0.4 || aud.B > 0.4) dominant = aud.A >= aud.B ? 'A' : 'B'

  // drops: la energía de la pista que domina pega un salto
  dropCooldown -= dt
  for (const d of [A, B]) {
    const hist = prevEnergy[d.id]
    // solo comparamos mientras la pista suena de verdad en el master
    if (!d.playing || aud[d.id] < 0.6) { hist.length = 0; continue }
    hist.push(deckEnergy(d))
    if (hist.length > 120) hist.shift()
    if (d.playing && aud[d.id] > 0.6 && hist.length > 100 && dropCooldown <= 0 && s.hype > 35) {
      const before = hist[0], now = hist[hist.length - 1]
      if (now - before > 1.6) {
        dropCooldown = 25
        emit('¡Drop! La pista explota', 'drop', 'good', 120, 6)
      }
    }
  }

  // el público: la emoción tiende a un objetivo y la gente entra o sale de la pista
  const hypeTarget = anyPlaying ? 12 + 85 * (0.5 * energyFit + 0.25 * bpmFit + 0.25 * clamp(recentQuality)) : 8
  const hype = clamp(s.hype + (hypeTarget - s.hype) * Math.min(1, dt * 0.07), 0, 100)
  const crowd = clamp(s.crowd + (0.1 + 0.9 * (hype / 100) - s.crowd) * dt * 0.05)
  let score = s.score
  if (s.running && anyPlaying) score += (hype / 100) * dt * 4

  if (s.running) {
    stats.peakCrowd = Math.max(stats.peakCrowd, crowd)
    stats.hypeSum += hype * dt
    stats.hypeT += dt
    sampleT += dt
    if (sampleT >= 5) { sampleT = 0; hypeSamples.push(Math.round(hype)) }
  }

  useCrowd.setState({ elapsed, hype, crowd, score, energyNow, energyTarget, bpmOk })

  if (s.running && gig.minutes && elapsed >= gig.minutes * 60) finishGig()
}

// ---------- bolos ----------

export function startGig(gig: Gig, message?: string) {
  overlap = null
  silenceT = 0
  hasPlayed = false
  hypeSamples = []
  transitions = []
  stats = { trainwrecks: 0, bassClashes: 0, silences: 0, peakCrowd: 0, hypeSum: 0, hypeT: 0 }
  recentQuality = 0.8
  useCrowd.setState({ gig, running: true, elapsed: 0, hype: gig.id === 'bar' ? 25 : 40, crowd: 0.25, score: 0, combo: 0, events: [], lastTransition: null, report: null })
  emit(message ?? `${gig.name} · ${gig.slot}. ¡Tu turno!`, 'info', 'info')
}

/** Para el público sin generar informe (al salir de un nivel). */
export function stopGig() {
  overlap = null
  silenceT = 0
  useCrowd.setState({ running: false })
}

function buildTips(r: SetReport): string[] {
  const tips: string[] = []
  const avgOverlap = r.transitions.length ? r.transitions.reduce((a, t) => a + t.overlapSec, 0) / r.transitions.length : 0
  const avgBeat = r.transitions.length ? r.transitions.reduce((a, t) => a + t.beatmatch, 0) / r.transitions.length : 100
  const avgVibe = r.transitions.length ? r.transitions.reduce((a, t) => a + t.vibe, 0) / r.transitions.length : 100
  if (!r.transitions.length) tips.push('No hiciste ninguna transición: sube el plato que entra con el fader o el crossfader mientras suena el otro.')
  if (r.trainwrecks) tips.push('Hubo trenes descarrilados: antes de subir el fader, escucha el plato que entra en los cascos (botón Cue del canal) y ajusta el tempo hasta que los bombos no galopen.')
  if (avgBeat < 70 && r.transitions.length) tips.push(`Tu beat match medio fue de ${avgBeat.toFixed(0)}/100. Practica el reto de beatmatching con las ayudas ocultas.`)
  if (r.bassClashes) tips.push('Choque de graves: deja LOW al mínimo en la pista que entra y haz el "bass swap" (bajas uno y subes el otro) al principio de una frase.')
  if (avgVibe < 60 && r.transitions.length) tips.push('Vibe match bajo: elige pistas con tonalidades compatibles (mismo número Camelot o ±1) y BPM parecidos.')
  if (avgOverlap > 0 && avgOverlap < 6) tips.push(`Tus mezclas duran ${avgOverlap.toFixed(0)} s de media. Prueba blends de 16-32 beats para que la pista ni lo note.`)
  if (r.silences) tips.push('Dejaste la pista en silencio: prepara la siguiente canción con tiempo (el aviso rojo de la vista general te marca los últimos 30 s).')
  if (r.avgHype < 45) tips.push('La sala no terminó de entrar: fíjate en la energía que pide (objetivo en el panel del público) y en el rango de BPM.')
  if (!tips.length) tips.push('¡Set redondo! Prueba un bolo más exigente o activa el modo entrenamiento para mezclar sin ayudas.')
  return tips
}

export function finishGig() {
  const s = useCrowd.getState()
  if (!s.running) return
  if (overlap) finishOverlap(true)
  const avgHype = stats.hypeT ? stats.hypeSum / stats.hypeT : s.hype
  const tAvg = transitions.length ? transitions.reduce((a, t) => a + t.score, 0) / transitions.length : 40
  const stars = Math.max(1, Math.min(5, Math.round((avgHype / 100) * 2.5 + (tAvg / 100) * 2.5)))
  const report: SetReport = {
    id: `${Date.now()}`,
    gigId: s.gig.id,
    gigName: s.gig.name,
    date: new Date().toISOString(),
    durationSec: Math.round(s.elapsed),
    score: Math.round(s.score),
    stars,
    avgHype: Math.round(avgHype),
    peakCrowd: Math.round(stats.peakCrowd * s.gig.capacity),
    capacity: s.gig.capacity,
    transitions: [...transitions],
    trainwrecks: stats.trainwrecks,
    bassClashes: stats.bassClashes,
    silences: stats.silences,
    hypeTimeline: [...hypeSamples],
    tips: [],
    xp: Math.round(s.score / 10 + stars * 40),
  }
  report.tips = buildTips(report)
  addReport(report)
  useCrowd.setState({ running: false, report })
}
