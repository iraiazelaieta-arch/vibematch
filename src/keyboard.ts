import type { DeckId } from './audio/deck'
import { getEngine, hasEngine } from './audio/engine'
import { ctl } from './controller'
import { useApp } from './store'

type Binding = { down: () => void; up?: () => void }

const tempoStep = (d: DeckId, dir: number) => {
  if (!hasEngine()) return
  const deck = getEngine().decks[d]
  const range = useApp.getState().decks[d].tempoRange
  ctl.setTempoExact(d, Math.max(-range, Math.min(range, deck.tempo + dir * 0.0002)))
}

const map: Record<string, Binding> = {
  KeyQ: { down: () => ctl.play('A') },
  KeyW: { down: () => ctl.cueDown('A'), up: () => ctl.cueUp('A') },
  KeyE: { down: () => ctl.sync('A') },
  KeyR: { down: () => ctl.autoLoop('A', 4) },
  KeyA: { down: () => ctl.bend('A', -1), up: () => ctl.bend('A', 0) },
  KeyS: { down: () => ctl.bend('A', 1), up: () => ctl.bend('A', 0) },
  KeyZ: { down: () => tempoStep('A', -1) },
  KeyX: { down: () => tempoStep('A', 1) },
  KeyP: { down: () => ctl.play('B') },
  KeyO: { down: () => ctl.cueDown('B'), up: () => ctl.cueUp('B') },
  KeyI: { down: () => ctl.sync('B') },
  KeyU: { down: () => ctl.autoLoop('B', 4) },
  KeyK: { down: () => ctl.bend('B', -1), up: () => ctl.bend('B', 0) },
  KeyL: { down: () => ctl.bend('B', 1), up: () => ctl.bend('B', 0) },
  KeyN: { down: () => tempoStep('B', -1) },
  KeyM: { down: () => tempoStep('B', 1) },
  Digit1: { down: () => ctl.hotcue('A', 0) },
  Digit2: { down: () => ctl.hotcue('A', 1) },
  Digit3: { down: () => ctl.hotcue('A', 2) },
  Digit4: { down: () => ctl.hotcue('A', 3) },
  Digit7: { down: () => ctl.hotcue('B', 0) },
  Digit8: { down: () => ctl.hotcue('B', 1) },
  Digit9: { down: () => ctl.hotcue('B', 2) },
  Digit0: { down: () => ctl.hotcue('B', 3) },
  ArrowLeft: { down: () => ctl.setCrossfader(Math.max(0, useApp.getState().crossfader - 0.05)) },
  ArrowRight: { down: () => ctl.setCrossfader(Math.min(1, useApp.getState().crossfader + 0.05)) },
  ArrowDown: { down: () => ctl.setCrossfader(0.5) },
}

const typing = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement
  return t.tagName === 'INPUT' && (t as HTMLInputElement).type !== 'range' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT'
}

export function installKeyboard() {
  const down = (e: KeyboardEvent) => {
    if (typing(e) || e.metaKey || e.ctrlKey || e.altKey || !useApp.getState().started) return
    const b = map[e.code]
    if (!b) return
    e.preventDefault()
    if (e.repeat && b.up) return
    b.down()
  }
  const up = (e: KeyboardEvent) => {
    if (typing(e)) return
    map[e.code]?.up?.()
  }
  window.addEventListener('keydown', down)
  window.addEventListener('keyup', up)
  return () => {
    window.removeEventListener('keydown', down)
    window.removeEventListener('keyup', up)
  }
}
