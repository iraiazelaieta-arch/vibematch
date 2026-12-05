// Bucle global: estadísticas de entrenamiento y reacción del público.
import { tick as academyTick } from './academy/academy'
import { tick as crowdTick } from './crowd/crowd'
import { training } from './training'

let started = false
export function startLoop() {
  if (started) return
  started = true
  let last = performance.now()
  const step = () => {
    requestAnimationFrame(step)
    const now = performance.now()
    const dt = Math.min(0.1, (now - last) / 1000)
    last = now
    training.tick(dt)
    crowdTick(dt)
    academyTick(dt)
  }
  requestAnimationFrame(step)
}
