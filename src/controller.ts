// Todas las acciones de la cabina pasan por aquí: UI, teclado y MIDI usan lo mismo.
import { create } from 'zustand'
import { analyzeBuffer, type KeyInfo } from './audio/analysis'
import type { DeckId } from './audio/deck'
import { getEngine, hasEngine, type OutputMode, type XfCurve } from './audio/engine'
import { demoById } from './audio/demo'
import { loadTrackAudio } from './audio/loader'
import { setDeck, toast, useApp } from './store'
import type { Track } from './types'

const other = (d: DeckId): DeckId => (d === 'A' ? 'B' : 'A')
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

/** Copia el estado del motor a la UI. */
export function refresh(id: DeckId) {
  const d = getEngine().decks[id]
  setDeck(id, {
    playing: d.playing,
    bpm: d.bpm,
    tempo: d.tempo,
    cuePoint: d.cuePoint,
    hotcues: [...d.hotcues],
    loop: d.loop ? { ...d.loop } : null,
    quantize: d.quantize,
  })
}

export function start() {
  const e = getEngine()
  e.ctx.resume()
  const s = useApp.getState()
  for (const id of ['A', 'B'] as DeckId[]) {
    const ds = s.decks[id]
    const d = e.decks[id]
    d.setVolume(ds.volume)
    d.onEnded = () => refresh(id)
  }
  e.setMaster(s.master)
  e.setHeadphoneVolume(s.hpVol)
  e.setCueMix(s.cueMix)
  e.setCrossfader(s.crossfader, s.xfCurve)
  useApp.setState({ started: true })
}

/** Caché de análisis por pista (BPM, tonalidad, energía) para mostrarlo en la biblioteca. */
export interface TrackInfo { bpm: number; key: KeyInfo; energy: number }
export const useTrackInfo = create<Record<string, TrackInfo>>(() => {
  try { return JSON.parse(localStorage.getItem('vibematch.trackinfo') || '{}') } catch { return {} }
})
useTrackInfo.subscribe((s) => localStorage.setItem('vibematch.trackinfo', JSON.stringify(s)))

const loadTokens: Record<DeckId, number> = { A: 0, B: 0 }

export async function loadTrack(id: DeckId, track: Track) {
  if (track.access === 'blocked') {
    toast('Esta pista no está disponible para reproducir desde la API de SoundCloud', 'error')
    return
  }
  const e = getEngine()
  const deck = e.decks[id]
  if (deck.playing && e.audibility(id) > 0.05) {
    toast(`El plato ${id} está sonando en el master: bájalo antes de cargar otra pista`, 'error')
    return
  }
  const token = ++loadTokens[id]
  syncLock[id] = false
  deck.unload()
  setDeck(id, { track, loading: 0, error: null, playing: false, bpm: 0, hotcues: [null, null, null, null], loop: null, preview: false })
  try {
    const { buffer, preview } = await loadTrackAudio(track, e.ctx, (p) => {
      if (token === loadTokens[id]) setDeck(id, { loading: p * 0.9 })
    })
    if (token !== loadTokens[id]) return
    setDeck(id, { loading: 0.95 })
    const analysis = await analyzeBuffer(buffer)
    if (token !== loadTokens[id]) return
    // las pistas de práctica traen su tonalidad y energía exactas
    const spec = track.demoId ? demoById(track.demoId) : null
    if (spec) {
      analysis.key = { tonic: spec.tonic, minor: spec.minor, confidence: 1 }
      analysis.energy = Math.round((4 + spec.drive * 5.5) * 10) / 10
      analysis.bpm = spec.bpm
      analysis.firstBeat = 0
    }
    deck.load(buffer, analysis)
    useTrackInfo.setState({ [track.id]: { bpm: analysis.bpm, key: analysis.key, energy: analysis.energy } })
    // mantenemos el tempo del fader
    deck.setTempo(useApp.getState().decks[id].tempo)
    setDeck(id, {
      loading: null,
      preview,
      bpmConfidence: analysis.confidence,
      version: useApp.getState().decks[id].version + 1,
    })
    refresh(id)
    fire('load', id)
    if (preview) toast('SoundCloud solo da un fragmento de 30 s de esta pista (contenido Go+)', 'info')
  } catch (err) {
    if (token !== loadTokens[id]) return
    setDeck(id, { loading: null, error: err instanceof Error ? err.message : 'Error al cargar' })
    toast(err instanceof Error ? err.message : 'Error al cargar la pista', 'error')
  }
}

/** Avisos de lo que hace el DJ (para el modo carrera). */
export type ActionType = 'play' | 'pause' | 'cue' | 'sync' | 'hotcue' | 'hotcueSet' | 'loop' | 'beatjump' | 'jog' | 'load'
type ActionListener = (type: ActionType, id: DeckId) => void
const actionListeners = new Set<ActionListener>()
export function onAction(fn: ActionListener) {
  actionListeners.add(fn)
  return () => { actionListeners.delete(fn) }
}
const fire = (type: ActionType, id: DeckId) => actionListeners.forEach((f) => f(type, id))

/** Tras pulsar SYNC, el plato arranca siempre en fase con el otro (como un CDJ en sync). */
const syncLock: Record<DeckId, boolean> = { A: false, B: false }

const deck = (id: DeckId) => getEngine().decks[id]
const ready = () => hasEngine() && useApp.getState().started

export const ctl = {
  play(id: DeckId) {
    if (!ready()) return
    const d = deck(id)
    d.togglePlay()
    const o = deck(other(id))
    if (d.playing && syncLock[id] && o.playing && d.bpm && o.bpm) d.alignPhase(o)
    fire(d.playing ? 'play' : 'pause', id)
    refresh(id)
  },
  cueDown(id: DeckId) {
    if (!ready()) return
    deck(id).cueDown()
    fire('cue', id)
    refresh(id)
  },
  cueUp(id: DeckId) {
    if (!ready()) return
    deck(id).cueUp()
    refresh(id)
  },
  sync(id: DeckId) {
    if (!ready()) return
    if (useApp.getState().training.noSync) {
      toast('Sync desactivado en modo entrenamiento: ¡a oído!', 'info')
      return
    }
    const d = deck(id)
    const o = deck(other(id))
    if (!d.bpm || !o.bpm) return
    const range = useApp.getState().decks[id].tempoRange
    d.syncTo(o, range)
    syncLock[id] = true
    fire('sync', id)
    const needed = Math.abs(d.tempo)
    if (needed > range) {
      const r = [0.08, 0.16, 0.5].find((x) => x >= needed) ?? 0.5
      setDeck(id, { tempoRange: r })
    }
    refresh(id)
  },
  hotcue(id: DeckId, i: number) {
    if (!ready()) return
    const wasSet = deck(id).hotcues[i] != null
    deck(id).hotcue(i)
    fire(wasSet ? 'hotcue' : 'hotcueSet', id)
    refresh(id)
  },
  clearHotcue(id: DeckId, i: number) {
    if (!ready()) return
    deck(id).clearHotcue(i)
    refresh(id)
  },
  autoLoop(id: DeckId, beats: number) {
    if (!ready()) return
    deck(id).autoLoop(beats)
    fire('loop', id)
    refresh(id)
  },
  loopHalve(id: DeckId) {
    if (!ready()) return
    deck(id).loopHalve()
    refresh(id)
  },
  loopDouble(id: DeckId) {
    if (!ready()) return
    deck(id).loopDouble()
    refresh(id)
  },
  reloop(id: DeckId) {
    if (!ready()) return
    deck(id).reloop()
    refresh(id)
  },
  beatJump(id: DeckId, beats: number) {
    if (!ready()) return
    deck(id).beatJump(beats)
    fire('beatjump', id)
    refresh(id)
  },
  seek(id: DeckId, t: number) {
    if (!ready()) return
    deck(id).seek(t)
    refresh(id)
  },
  /** v: -1..1 → -rango..+rango */
  setTempo(id: DeckId, v: number) {
    if (!ready()) return
    const range = useApp.getState().decks[id].tempoRange
    syncLock[id] = false
    deck(id).setTempo(clamp(v, -1, 1) * range)
    refresh(id)
  },
  setTempoExact(id: DeckId, t: number) {
    if (!ready()) return
    deck(id).setTempo(t)
    refresh(id)
  },
  cycleTempoRange(id: DeckId) {
    const ranges = [0.06, 0.08, 0.16, 0.5]
    const cur = useApp.getState().decks[id].tempoRange
    const next = ranges[(ranges.indexOf(cur) + 1) % ranges.length]
    setDeck(id, { tempoRange: next })
    if (ready() && Math.abs(deck(id).tempo) > next) ctl.setTempoExact(id, Math.sign(deck(id).tempo) * next)
  },
  bend(id: DeckId, dir: -1 | 0 | 1) {
    if (!ready()) return
    deck(id).setBend(1 + dir * 0.04)
    if (dir) fire('jog', id)
  },
  jog(id: DeckId, delta: number) {
    if (!ready()) return
    deck(id).jog(delta)
    fire('jog', id)
  },
  toggleQuantize(id: DeckId) {
    if (!ready()) return
    deck(id).quantize = !deck(id).quantize
    refresh(id)
  },
  bpmScale(id: DeckId, f: number) {
    if (!ready()) return
    const d = deck(id)
    if (!d.bpm) return
    d.bpm = Math.round(d.bpm * f * 100) / 100
    refresh(id)
    setDeck(id, { version: useApp.getState().decks[id].version + 1 })
  },
  /** Mueve la rejilla de beats (ms). */
  gridShift(id: DeckId, ms: number) {
    if (!ready()) return
    const d = deck(id)
    if (!d.bpm) return
    d.firstBeat = ((d.firstBeat + ms / 1000) % d.beatLen + d.beatLen) % d.beatLen
    setDeck(id, { version: useApp.getState().decks[id].version + 1 })
  },
  /** Coloca un beat de la rejilla justo en la posición actual. */
  gridHere(id: DeckId) {
    if (!ready()) return
    const d = deck(id)
    if (!d.bpm) return
    d.firstBeat = d.position % d.beatLen
    setDeck(id, { version: useApp.getState().decks[id].version + 1 })
  },
  setBpm(id: DeckId, bpm: number) {
    if (!ready() || !(bpm > 30 && bpm < 300)) return
    deck(id).bpm = bpm
    refresh(id)
    setDeck(id, { version: useApp.getState().decks[id].version + 1 })
  },

  // ---- mixer ----
  setVolume(id: DeckId, v: number) {
    setDeck(id, { volume: v })
    if (hasEngine()) deck(id).setVolume(v)
  },
  setTrim(id: DeckId, v: number) {
    setDeck(id, { trim: v })
    if (hasEngine()) deck(id).setTrim(v)
  },
  setEq(id: DeckId, band: 'low' | 'mid' | 'high', v: number) {
    setDeck(id, { eq: { ...useApp.getState().decks[id].eq, [band]: v } })
    if (hasEngine()) deck(id).setEq(band, v)
  },
  setFilter(id: DeckId, v: number) {
    setDeck(id, { filter: v })
    if (hasEngine()) deck(id).setFilter(v)
  },
  togglePfl(id: DeckId) {
    const on = !useApp.getState().decks[id].pfl
    setDeck(id, { pfl: on })
    if (hasEngine()) deck(id).setPfl(on)
  },
  setCrossfader(v: number) {
    useApp.setState({ crossfader: v })
    if (hasEngine()) getEngine().setCrossfader(v)
  },
  setXfCurve(c: XfCurve) {
    useApp.setState({ xfCurve: c })
    if (hasEngine()) getEngine().setCrossfader(useApp.getState().crossfader, c)
  },
  setMaster(v: number) {
    useApp.setState({ master: v })
    if (hasEngine()) getEngine().setMaster(v)
  },
  setCueMix(v: number) {
    useApp.setState({ cueMix: v })
    if (hasEngine()) getEngine().setCueMix(v)
  },
  setHpVol(v: number) {
    useApp.setState({ hpVol: v })
    if (hasEngine()) getEngine().setHeadphoneVolume(v)
  },
  setOutputMode(m: OutputMode) {
    const applied = getEngine().setOutputMode(m)
    useApp.setState({ outputMode: applied })
    if (applied !== m) toast('Esta salida no tiene 4 canales: usando estéreo', 'error')
  },
  async setOutputDevice(deviceId: string) {
    try {
      const applied = await getEngine().setOutputDevice(deviceId)
      useApp.setState({ outputDeviceId: deviceId, outputMode: applied })
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo cambiar la salida', 'error')
    }
  },

  // ---- biblioteca ----
  browse(delta: number) {
    const s = useApp.getState()
    const n = s.libraryTracks.length
    if (!n) return
    useApp.setState({ librarySelected: clamp(s.librarySelected + Math.sign(delta), 0, n - 1) })
  },
  loadSelected(id: DeckId) {
    const s = useApp.getState()
    const t = s.libraryTracks[s.librarySelected]
    if (t) loadTrack(id, t)
  },

  // ---- grabación ----
  async toggleRecording() {
    const e = getEngine()
    if (e.recording) {
      const blob = await e.stopRecording()
      useApp.setState({ recording: false })
      const ext = blob.type.includes('ogg') ? 'ogg' : blob.type.includes('mp4') ? 'm4a' : 'webm'
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `vibematch-mix-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.${ext}`
      a.click()
      toast('Mezcla guardada. ¡Escúchala y busca qué mejorar!')
    } else {
      e.startRecording()
      useApp.setState({ recording: true })
    }
  },
}
