import { create } from 'zustand'
import type { DeckId, LoopState } from './audio/deck'
import type { OutputMode, XfCurve } from './audio/engine'
import type { Track } from './types'

export interface DeckState {
  track: Track | null
  loading: number | null
  error: string | null
  preview: boolean
  playing: boolean
  bpm: number
  bpmConfidence: number
  tempo: number
  tempoRange: number
  cuePoint: number
  hotcues: (number | null)[]
  loop: LoopState | null
  quantize: boolean
  pfl: boolean
  volume: number
  trim: number
  eq: { low: number; mid: number; high: number }
  filter: number
  /** Se incrementa cuando cambian los datos de la pista (para redibujar). */
  version: number
}

export const initialDeck = (): DeckState => ({
  track: null,
  loading: null,
  error: null,
  preview: false,
  playing: false,
  bpm: 0,
  bpmConfidence: 0,
  tempo: 0,
  tempoRange: 0.08,
  cuePoint: 0,
  hotcues: [null, null, null, null],
  loop: null,
  quantize: true,
  pfl: false,
  volume: 0.85,
  trim: 0,
  eq: { low: 0, mid: 0, high: 0 },
  filter: 0,
  version: 0,
})

export type Panel = null | 'midi' | 'audio' | 'training' | 'help' | 'gigs' | 'career'

export interface TrainingSettings {
  hideBpm: boolean
  hidePhase: boolean
  noSync: boolean
}

export interface AppState {
  started: boolean
  decks: Record<DeckId, DeckState>
  crossfader: number
  xfCurve: XfCurve
  master: number
  cueMix: number
  hpVol: number
  outputMode: OutputMode
  outputDeviceId: string
  recording: boolean
  training: TrainingSettings
  libraryTracks: Track[]
  librarySelected: number
  localTracks: Track[]
  driveTracks: Track[]
  panel: Panel
  zoom: number
  toast: { text: string; kind: 'info' | 'error' } | null
}

const savedTraining = (): TrainingSettings => {
  try {
    return { hideBpm: false, hidePhase: false, noSync: false, ...JSON.parse(localStorage.getItem('vibematch.training') || '{}') }
  } catch {
    return { hideBpm: false, hidePhase: false, noSync: false }
  }
}

export const useApp = create<AppState>(() => ({
  started: false,
  decks: { A: initialDeck(), B: initialDeck() },
  crossfader: 0.5,
  xfCurve: 'smooth',
  master: 0.8,
  cueMix: 0,
  hpVol: 0.8,
  outputMode: 'stereo',
  outputDeviceId: '',
  recording: false,
  training: savedTraining(),
  libraryTracks: [],
  librarySelected: 0,
  localTracks: [],
  driveTracks: JSON.parse(localStorage.getItem('vibematch.drive') || '[]'),
  panel: null,
  zoom: 1,
  toast: null,
}))

export const setDeck = (id: DeckId, patch: Partial<DeckState>) =>
  useApp.setState((s) => ({ decks: { ...s.decks, [id]: { ...s.decks[id], ...patch } } }))

let toastTimer = 0
export function toast(text: string, kind: 'info' | 'error' = 'info') {
  useApp.setState({ toast: { text, kind } })
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => useApp.setState({ toast: null }), kind === 'error' ? 6000 : 3000)
}

useApp.subscribe((s, p) => {
  if (s.driveTracks !== p.driveTracks) localStorage.setItem('vibematch.drive', JSON.stringify(s.driveTracks))
})
