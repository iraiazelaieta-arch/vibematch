// Motor del modo carrera: prepara cada nivel, mide los objetivos en vivo y da las estrellas.
import { create } from 'zustand'
import type { DeckId } from '../audio/deck'
import { demoTrackById } from '../audio/demo'
import { getEngine, hasEngine } from '../audio/engine'
import { ctl, loadTrack, onAction, refresh, type ActionType } from '../controller'
import { startGig, stopGig, useCrowd } from '../crowd/crowd'
import { GIGS } from '../crowd/gigs'
import { addCareerResult, useProfile, type SetReport, type TransitionResult } from '../profile'
import { initialDeck, setDeck, toast, useApp } from '../store'
import { training } from '../training'
import { LEVELS, levelById, levelIndex, xpFor, type Ctx, type Level, type LevelTransition } from './levels'

export interface Run {
  levelId: string
  status: 'loading' | 'playing'
  t: number
  step: number
  progress: number[]
  mistakes: number
  best: number
}

export interface LevelResult {
  levelId: string
  won: boolean
  stars: number
  prevStars: number
  xp: number
  time: number
  best: number
  mistakes: number
  reason?: string
}

interface AcademyState {
  run: Run | null
  result: LevelResult | null
  /** Nivel abierto en el mapa (ficha de detalle). */
  selected: string | null
}

export const useAcademy = create<AcademyState>(() => ({ run: null, result: null, selected: null }))

// ---------- colas de eventos entre ticks ----------
let actions: { type: ActionType; id: DeckId }[] = []
let pendingTransition: TransitionResult | null = null
let pendingReport: SetReport | null = null
let mem = { maxFilter: { A: 0, B: 0 }, beatjump: false }
let publishT = 0
let live: Run | null = null

onAction((type, id) => {
  if (live?.status === 'playing') actions.push({ type, id })
})
useCrowd.subscribe((s, p) => {
  if (!live || live.status !== 'playing') return
  if (s.lastTransition && s.lastTransition !== p.lastTransition) pendingTransition = s.lastTransition
  if (s.report && s.report !== p.report) pendingReport = s.report
  const ev = s.events[0]
  if (ev && ev !== p.events[0] && ['wreck', 'bass', 'silence', 'clip'].includes(ev.icon)) live.mistakes++
})

const bars = (id: DeckId, n: number) => {
  const d = getEngine().decks[id]
  return d.bpm ? n * 4 * d.beatLen + d.firstBeat : 0
}

async function applySetup(level: Level) {
  const e = getEngine()
  const st = level.setup
  stopGig()
  for (const id of ['A', 'B'] as DeckId[]) {
    const d = e.decks[id]
    if (d.loop?.active) d.exitLoop()
    if (d.playing) d.pause()
    refresh(id)
    if (useApp.getState().decks[id].pfl) ctl.togglePfl(id)
    ctl.setVolume(id, 0.85)
    ctl.setTrim(id, 0)
    for (const b of ['low', 'mid', 'high'] as const) ctl.setEq(id, b, 0)
    ctl.setFilter(id, 0)
    ctl.setTempoExact(id, 0)
    setDeck(id, { tempoRange: 0.08 })
  }
  ctl.setCrossfader(st.xf ?? 0.5)
  ctl.setXfCurve(level.id === 'c7-3' ? 'cut' : 'smooth')
  useApp.setState({ training: { hideBpm: false, hidePhase: false, noSync: false, ...st.training } })

  const load = async (id: DeckId, demo?: string) => {
    if (demo) return loadTrack(id, demoTrackById(demo))
    e.decks[id].unload()
    const { volume, tempoRange } = useApp.getState().decks[id]
    setDeck(id, { ...initialDeck(), volume, tempoRange, version: useApp.getState().decks[id].version + 1 })
  }
  await Promise.all([load('A', st.A), load('B', st.B)])

  if (st.barA) ctl.seek('A', bars('A', st.barA))
  if (st.barB) ctl.seek('B', bars('B', st.barB))
  if (st.tempoB === 'random') {
    const A = e.decks.A, B = e.decks.B
    const match = A.bpm && B.bpm ? A.bpm / B.bpm - 1 : 0
    ctl.setTempoExact('B', match + (Math.random() < 0.5 ? -1 : 1) * (0.012 + Math.random() * 0.02))
  } else if (typeof st.tempoB === 'number') ctl.setTempoExact('B', st.tempoB)
  if (st.volB != null) ctl.setVolume('B', st.volB)
  if (st.playA) ctl.play('A')
  if (st.playB) ctl.play('B')

  const gig = GIGS.find((g) => g.id === (st.gig ?? 'free'))!
  startGig(gig, st.gig ? undefined : `Nivel ${level.chapter}-${level.n}: ${level.title}`)
}

export async function startLevel(id: string) {
  const level = levelById(id)
  if (!level || !hasEngine()) return
  useApp.setState({ panel: null })
  live = { levelId: id, status: 'loading', t: 0, step: 0, progress: level.objectives.map(() => 0), mistakes: 0, best: 0 }
  useAcademy.setState({ run: { ...live }, result: null, selected: null })
  try {
    await applySetup(level)
  } catch (err) {
    toast(err instanceof Error ? err.message : 'No se pudo preparar el nivel', 'error')
  }
  if (live?.levelId !== id) return
  actions = []
  pendingTransition = null
  pendingReport = null
  mem = { maxFilter: { A: 0, B: 0 }, beatjump: false }
  live.status = 'playing'
  useAcademy.setState({ run: { ...live } })
}

export function quitLevel() {
  live = null
  stopGig()
  useApp.setState({ training: { hideBpm: false, hidePhase: false, noSync: false } })
  useAcademy.setState({ run: null })
}

export function nextLevelId(id: string) {
  const i = levelIndex(id)
  return i >= 0 && i + 1 < LEVELS.length ? LEVELS[i + 1].id : null
}

function finish(level: Level, won: boolean, reason?: string) {
  const r = live!
  const prev = useProfile.getState().career[level.id] || 0
  let stars = 0
  if (won) {
    const { mode, par } = level.stars
    if (mode === 'time') stars = 1 + (r.t <= par * 1.6 ? 1 : 0) + (r.t <= par ? 1 : 0)
    else if (mode === 'quality') stars = 1 + (r.mistakes === 0 ? 1 : 0) + (r.best >= par ? 1 : 0)
    else stars = Math.max(1, Math.min(3, (pendingReportStars ?? par) - par + 1))
  }
  // XP: la primera vez que lo pasas, y un extra por cada estrella nueva
  const xp = won ? (prev ? 0 : xpFor(level)) + Math.max(0, stars - prev) * 15 : 0
  if (won) addCareerResult(level.id, stars, xp)
  const result: LevelResult = { levelId: level.id, won, stars, prevStars: prev, xp, time: r.t, best: r.best, mistakes: r.mistakes, reason }
  live = null
  stopGig()
  // dejamos la música sonando, pero quitamos las ayudas ocultas
  useApp.setState({ training: { hideBpm: false, hidePhase: false, noSync: false } })
  useAcademy.setState({ run: null, result })
}
let pendingReportStars: number | null = null

/** Lo llama el bucle global en cada frame. */
export function tick(dt: number) {
  const r = live
  if (!r || r.status !== 'playing' || !hasEngine()) return
  const level = levelById(r.levelId)!
  const e = getEngine()
  const app = useApp.getState()
  r.t += dt
  const aud = { A: e.audibility('A'), B: e.audibility('B') }

  // memoria de la mezcla en curso (filtro de la que sale, beat jump)
  if (aud.A > 0.15 && aud.B > 0.15 && e.decks.A.playing && e.decks.B.playing) {
    mem.maxFilter.A = Math.max(mem.maxFilter.A, Math.abs(app.decks.A.filter))
    mem.maxFilter.B = Math.max(mem.maxFilter.B, Math.abs(app.decks.B.filter))
  }
  if (actions.some((a) => a.type === 'beatjump')) mem.beatjump = true

  let transition: LevelTransition | null = null
  if (pendingTransition) {
    const t = pendingTransition
    const ef = e.decks[t.from].analysis?.energy ?? 0, et = e.decks[t.to].analysis?.energy ?? 0
    transition = { ...t, maxFilterOut: mem.maxFilter[t.from], energyDelta: et - ef, beatjumped: mem.beatjump }
    r.best = Math.max(r.best, t.score)
    mem = { maxFilter: { A: 0, B: 0 }, beatjump: false }
    pendingTransition = null
  }
  const report = pendingReport
  pendingReport = null

  const c: Ctx = { dt, t: r.t, app, e, aud, phase: training.phaseInfo(), actions, transition, report, hype: useCrowd.getState().hype }
  actions = []

  const obj = level.objectives[r.step]
  if (obj) {
    r.progress[r.step] = Math.min(obj.target, obj.step(c, r.progress[r.step]))
    if (r.progress[r.step] >= obj.target) {
      r.step++
      if (r.step < level.objectives.length) toast(`Bien: ${obj.label}`)
    }
  }

  if (report) pendingReportStars = report.stars
  if (r.step >= level.objectives.length) return finish(level, true)
  if (report && level.stars.mode === 'gig') return finish(level, false, `El bolo terminó con ${report.stars} estrellas. Necesitas ${level.stars.par}.`)
  if (level.timeLimit && r.t > level.timeLimit) return finish(level, false, 'Se acabó el tiempo.')

  publishT += dt
  if (publishT > 0.1) {
    publishT = 0
    useAcademy.setState({ run: { ...r, progress: [...r.progress] } })
  }
}

export const careerStars = () => {
  const c = useProfile.getState().career
  return LEVELS.reduce((a, l) => a + (c[l.id] || 0), 0)
}
