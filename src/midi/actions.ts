import type { DeckId } from '../audio/deck'
import { ctl } from '../controller'
import { useApp } from '../store'

export type ActionKind = 'button' | 'continuous' | 'jog'

export interface Action {
  id: string
  label: string
  group: string
  kind: ActionKind
  /** button: pressed · continuous: 0..1 · jog: delta */
  run: (v: number, pressed: boolean) => void
  /** valor actual 0..1 (para encoders relativos en controles continuos) */
  get?: () => number
}

const deckActions = (d: DeckId): Action[] => {
  const g = `Plato ${d}`
  const st = () => useApp.getState().decks[d]
  const press = (fn: () => void) => (_v: number, p: boolean) => { if (p) fn() }
  const acts: Action[] = [
    { id: `${d}.play`, label: 'Play / Pausa', group: g, kind: 'button', run: press(() => ctl.play(d)) },
    { id: `${d}.cue`, label: 'Cue', group: g, kind: 'button', run: (_v, p) => (p ? ctl.cueDown(d) : ctl.cueUp(d)) },
    { id: `${d}.sync`, label: 'Sync', group: g, kind: 'button', run: press(() => ctl.sync(d)) },
    { id: `${d}.tempo`, label: 'Fader de tempo', group: g, kind: 'continuous', run: (v) => ctl.setTempo(d, v * 2 - 1), get: () => (st().tempo / st().tempoRange + 1) / 2 },
    { id: `${d}.jog`, label: 'Jog wheel', group: g, kind: 'jog', run: (v) => ctl.jog(d, v) },
    { id: `${d}.bendDown`, label: 'Pitch bend −', group: g, kind: 'button', run: (_v, p) => ctl.bend(d, p ? -1 : 0) },
    { id: `${d}.bendUp`, label: 'Pitch bend +', group: g, kind: 'button', run: (_v, p) => ctl.bend(d, p ? 1 : 0) },
    ...[0, 1, 2, 3].map((i): Action => ({ id: `${d}.hotcue${i + 1}`, label: `Hot cue ${i + 1}`, group: g, kind: 'button', run: press(() => ctl.hotcue(d, i)) })),
    ...[0, 1, 2, 3].map((i): Action => ({ id: `${d}.hotcueClear${i + 1}`, label: `Borrar hot cue ${i + 1}`, group: g, kind: 'button', run: press(() => ctl.clearHotcue(d, i)) })),
    ...[1, 2, 4, 8, 16].map((b): Action => ({ id: `${d}.loop${b}`, label: `Auto loop ${b} beats`, group: g, kind: 'button', run: press(() => ctl.autoLoop(d, b)) })),
    { id: `${d}.loopHalve`, label: 'Loop ÷2', group: g, kind: 'button', run: press(() => ctl.loopHalve(d)) },
    { id: `${d}.loopDouble`, label: 'Loop ×2', group: g, kind: 'button', run: press(() => ctl.loopDouble(d)) },
    { id: `${d}.reloop`, label: 'Reloop / salir del loop', group: g, kind: 'button', run: press(() => ctl.reloop(d)) },
    { id: `${d}.jumpBack`, label: 'Beat jump −4', group: g, kind: 'button', run: press(() => ctl.beatJump(d, -4)) },
    { id: `${d}.jumpFwd`, label: 'Beat jump +4', group: g, kind: 'button', run: press(() => ctl.beatJump(d, 4)) },
    { id: `${d}.load`, label: 'Cargar pista seleccionada', group: g, kind: 'button', run: press(() => ctl.loadSelected(d)) },
    { id: `${d}.volume`, label: 'Fader de canal', group: `Mixer ${d}`, kind: 'continuous', run: (v) => ctl.setVolume(d, v), get: () => st().volume },
    { id: `${d}.trim`, label: 'Trim / Gain', group: `Mixer ${d}`, kind: 'continuous', run: (v) => ctl.setTrim(d, v * 2 - 1), get: () => (st().trim + 1) / 2 },
    { id: `${d}.eqHigh`, label: 'EQ agudos', group: `Mixer ${d}`, kind: 'continuous', run: (v) => ctl.setEq(d, 'high', v * 2 - 1), get: () => (st().eq.high + 1) / 2 },
    { id: `${d}.eqMid`, label: 'EQ medios', group: `Mixer ${d}`, kind: 'continuous', run: (v) => ctl.setEq(d, 'mid', v * 2 - 1), get: () => (st().eq.mid + 1) / 2 },
    { id: `${d}.eqLow`, label: 'EQ graves', group: `Mixer ${d}`, kind: 'continuous', run: (v) => ctl.setEq(d, 'low', v * 2 - 1), get: () => (st().eq.low + 1) / 2 },
    { id: `${d}.filter`, label: 'Filtro', group: `Mixer ${d}`, kind: 'continuous', run: (v) => ctl.setFilter(d, v * 2 - 1), get: () => (st().filter + 1) / 2 },
    { id: `${d}.pfl`, label: 'Cue auriculares (PFL)', group: `Mixer ${d}`, kind: 'button', run: press(() => ctl.togglePfl(d)) },
  ]
  return acts
}

export const ACTIONS: Action[] = [
  ...deckActions('A'),
  ...deckActions('B'),
  { id: 'crossfader', label: 'Crossfader', group: 'Master', kind: 'continuous', run: (v) => ctl.setCrossfader(v), get: () => useApp.getState().crossfader },
  { id: 'master', label: 'Volumen master', group: 'Master', kind: 'continuous', run: (v) => ctl.setMaster(v), get: () => useApp.getState().master },
  { id: 'cueMix', label: 'Mezcla cue/master (cascos)', group: 'Master', kind: 'continuous', run: (v) => ctl.setCueMix(v), get: () => useApp.getState().cueMix },
  { id: 'hpVol', label: 'Volumen cascos', group: 'Master', kind: 'continuous', run: (v) => ctl.setHpVol(v), get: () => useApp.getState().hpVol },
  { id: 'browse', label: 'Navegar biblioteca (encoder)', group: 'Biblioteca', kind: 'jog', run: (v) => ctl.browse(v) },
  { id: 'browseUp', label: 'Biblioteca ↑', group: 'Biblioteca', kind: 'button', run: (_v, p) => p && ctl.browse(-1) },
  { id: 'browseDown', label: 'Biblioteca ↓', group: 'Biblioteca', kind: 'button', run: (_v, p) => p && ctl.browse(1) },
]

export const ACTION_BY_ID = new Map(ACTIONS.map((a) => [a.id, a]))
