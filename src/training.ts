// Entrenamiento: medición objetiva de tu beatmatching mientras mezclas.
import { create } from 'zustand'
import type { DeckId } from './audio/deck'
import { getEngine, hasEngine } from './audio/engine'
import { ctl } from './controller'
import { setDeck, toast, useApp } from './store'

export interface TrainingStats {
  overlapSec: number
  avgPhaseMs: number
  avgBpmDiff: number
  recentPhaseMs: number
  inPhasePct: number
  transitions: number
  challenge: null | { startedAt: number; target: number }
}

const empty = (): TrainingStats => ({ overlapSec: 0, avgPhaseMs: 0, avgBpmDiff: 0, recentPhaseMs: 0, inPhasePct: 0, transitions: 0, challenge: null })

export const useTraining = create<TrainingStats>(empty)

let acc = { t: 0, phase: 0, bpm: 0, inPhase: 0 }
let recent: number[] = []
let dominant: DeckId | null = null
let publishT = 0

export const training = {
  phaseInfo() {
    if (!hasEngine()) return null
    const { A, B } = getEngine().decks
    if (!A.playing || !B.playing || !A.bpm || !B.bpm) return null
    let d = B.beatPhase() - A.beatPhase()
    if (d > 0.5) d -= 1
    if (d < -0.5) d += 1
    const beatMs = 60000 / A.currentBpm
    return { offsetMs: d * beatMs, bpmDiff: B.currentBpm - A.currentBpm }
  },

  tick(dt: number) {
    if (!hasEngine()) return
    const e = getEngine()
    const a = e.audibility('A')
    const b = e.audibility('B')
    const info = training.phaseInfo()
    if (info && a > 0.15 && b > 0.15) {
      const abs = Math.abs(info.offsetMs)
      acc.t += dt
      acc.phase += abs * dt
      acc.bpm += Math.abs(info.bpmDiff) * dt
      if (abs < 15) acc.inPhase += dt
      recent.push(abs)
      if (recent.length > 600) recent.shift()
    }
    // contamos transiciones: cambia qué plato domina el master
    const dom: DeckId | null = a > 0.5 && a > b ? 'A' : b > 0.5 && b > a ? 'B' : dominant
    if (dominant && dom && dom !== dominant && acc.t > 2) {
      useTraining.setState((s) => ({ transitions: s.transitions + 1 }))
    }
    dominant = dom

    publishT += dt
    if (publishT > 0.5) {
      publishT = 0
      const r = recent.length ? recent.reduce((x, y) => x + y, 0) / recent.length : 0
      useTraining.setState({
        overlapSec: acc.t,
        avgPhaseMs: acc.t ? acc.phase / acc.t : 0,
        avgBpmDiff: acc.t ? acc.bpm / acc.t : 0,
        recentPhaseMs: r,
        inPhasePct: acc.t ? (acc.inPhase / acc.t) * 100 : 0,
      })
    }
  },

  reset() {
    acc = { t: 0, phase: 0, bpm: 0, inPhase: 0 }
    recent = []
    useTraining.setState({ ...empty(), challenge: useTraining.getState().challenge })
  },

  /** Reto: desajusta el tempo del plato B y oculta las ayudas. Tú lo cuadras a oído. */
  startChallenge() {
    if (!hasEngine()) return
    const { A, B } = getEngine().decks
    if (!A.bpm || !B.bpm) {
      toast('Carga una pista en cada plato para empezar el reto', 'error')
      return
    }
    const match = A.currentBpm / B.bpm - 1
    const offset = (Math.random() < 0.5 ? -1 : 1) * (0.015 + Math.random() * 0.035)
    let t = match + offset
    const range = Math.max(0.08, Math.min(0.5, Math.abs(t) + 0.02))
    setDeck('B', { tempoRange: range > 0.16 ? 0.5 : range > 0.08 ? 0.16 : 0.08 })
    t = Math.max(-0.5, Math.min(0.5, t))
    ctl.setTempoExact('B', t)
    useApp.setState({ training: { hideBpm: true, hidePhase: true, noSync: true } })
    training.reset()
    useTraining.setState({ challenge: { startedAt: Date.now(), target: A.currentBpm } })
    toast('Reto iniciado: el plato B está desajustado. Cuádralo a oído con el fader de tempo y el jog.')
  },

  finishChallenge() {
    const c = useTraining.getState().challenge
    if (!c || !hasEngine()) return null
    const { A, B } = getEngine().decks
    const result = {
      seconds: (Date.now() - c.startedAt) / 1000,
      bpmDiff: B.currentBpm - A.currentBpm,
      phaseMs: useTraining.getState().recentPhaseMs,
      inPhasePct: useTraining.getState().inPhasePct,
    }
    useTraining.setState({ challenge: null })
    useApp.setState({ training: { hideBpm: false, hidePhase: false, noSync: false } })
    return result
  },
}

useApp.subscribe((s, p) => {
  if (s.training !== p.training) localStorage.setItem('vibematch.training', JSON.stringify(s.training))
})
