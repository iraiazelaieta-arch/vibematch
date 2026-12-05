import { useEffect, useRef } from 'react'
import { BIN_SEC } from '../audio/analysis'
import type { Deck, DeckId } from '../audio/deck'
import { getEngine } from '../audio/engine'
import { useApp } from '../store'
import { training } from '../training'

const COLORS: Record<DeckId, string> = { A: '#c8ff2e', B: '#ff3d7f' }
/** Capas de la onda por plato: graves (fuera), medios y agudos (dentro). */
export const WAVE: Record<DeckId, { low: string; mid: string; high: string; past: string }> = {
  A: { low: '#5f7f12', mid: '#c8ff2e', high: '#f3ffd0', past: 'rgba(200,255,46,0.22)' },
  B: { low: '#8c1640', mid: '#ff3d7f', high: '#ffe0ea', past: 'rgba(255,61,127,0.22)' },
}

/** Dibuja una columna de onda en 3 capas proporcionales a las bandas. */
export function waveColumn(g: CanvasRenderingContext2D, x: number, mid: number, half: number, l: number, m: number, hi: number, pal: (typeof WAVE)['A'], past: boolean, colW = 1, gain = 0.85) {
  const amp = Math.min(1, (l * 0.9 + m * 0.7 + hi * 0.5) * gain)
  const sum = l + m + hi || 1
  const H = amp * half
  if (past) {
    g.fillStyle = pal.past
    g.fillRect(x, mid - H, colW, H * 2)
    return
  }
  g.fillStyle = pal.low
  g.fillRect(x, mid - H, colW, H * 2)
  const hm = H * Math.min(1, ((m + hi) / sum) * 1.1)
  g.fillStyle = pal.mid
  g.fillRect(x, mid - hm, colW, hm * 2)
  const hh = H * Math.min(1, (hi / sum) * 1.4)
  g.fillStyle = pal.high
  g.fillRect(x, mid - hh, colW, hh * 2)
}

function drawDeck(g: CanvasRenderingContext2D, d: Deck, y0: number, h: number, w: number, windowSec: number, showGrid: boolean) {
  const mid = y0 + h / 2
  g.fillStyle = '#0c0c0f'
  g.fillRect(0, y0, w, h)
  const a = d.analysis
  if (!a || !d.buffer) {
    g.fillStyle = 'rgba(255,255,255,0.05)'
    g.fillRect(0, mid, w, 1)
    g.fillStyle = '#55525e'
    g.font = '500 12px "Inter Variable", system-ui'
    g.fillText(`Plato ${d.id} vacío · carga una pista desde la biblioteca`, 16, mid - 8)
    return
  }
  const pos = d.position
  const secPerPx = windowSec / w
  const t0 = pos - windowSec / 2

  // loop
  if (d.loop) {
    const x0 = (d.loop.start - t0) / secPerPx
    const x1 = (d.loop.end - t0) / secPerPx
    g.fillStyle = d.loop.active ? 'rgba(200,255,46,0.14)' : 'rgba(255,255,255,0.06)'
    g.fillRect(x0, y0, x1 - x0, h)
  }

  // forma de onda (3 bandas)
  const n = a.low.length
  for (let x = 0; x < w; x++) {
    const t = t0 + x * secPerPx
    if (t < 0) continue
    const i = Math.floor(t / BIN_SEC)
    if (i >= n) break
    waveColumn(g, x, mid, h / 2 - 3, a.low[i], a.mid[i], a.high[i], WAVE[d.id], t < pos)
  }

  // rejilla de beats
  if (showGrid && d.bpm) {
    const bl = d.beatLen
    let k = Math.ceil((t0 - d.firstBeat) / bl)
    for (;;) {
      const t = d.firstBeat + k * bl
      const x = (t - t0) / secPerPx
      if (x > w) break
      const bar = ((k % 4) + 4) % 4 === 0
      g.fillStyle = bar ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.14)'
      g.fillRect(Math.round(x), y0, bar ? 2 : 1, bar ? h : h * 0.18)
      if (!bar) g.fillRect(Math.round(x), y0 + h * 0.82, 1, h * 0.18)
      k++
    }
  }

  // cue y hot cues
  const marker = (t: number, color: string, label: string) => {
    const x = (t - t0) / secPerPx
    if (x < -10 || x > w + 10) return
    g.fillStyle = color
    g.fillRect(x, y0, 2, h)
    g.beginPath()
    g.moveTo(x, y0)
    g.lineTo(x + 12, y0)
    g.lineTo(x + 12, y0 + 12)
    g.lineTo(x, y0 + 16)
    g.fill()
    g.fillStyle = '#000'
    g.font = 'bold 10px system-ui'
    g.fillText(label, x + 3, y0 + 10)
  }
  marker(d.cuePoint, '#ffb020', 'C')
  d.hotcues.forEach((h, i) => h != null && marker(h, HOTCUE_COLORS[i], String(i + 1)))
}

export const HOTCUE_COLORS = ['#ff3d7f', '#c8ff2e', '#3dd6ff', '#ffb020']

/** Las dos formas de onda apiladas (como en Rekordbox/Serato) + medidor de fase. */
export function Waveforms() {
  const ref = useRef<HTMLCanvasElement>(null)
  const zoom = useApp((s) => s.zoom)
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom

  useEffect(() => {
    let raf = 0
    const draw = () => {
      raf = requestAnimationFrame(draw)
      const cv = ref.current
      if (!cv) return
      const dpr = window.devicePixelRatio || 1
      const cw = cv.clientWidth
      const ch = cv.clientHeight
      if (cv.width !== Math.round(cw * dpr) || cv.height !== Math.round(ch * dpr)) {
        cv.width = Math.round(cw * dpr)
        cv.height = Math.round(ch * dpr)
      }
      const g = cv.getContext('2d')!
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      const e = getEngine()

      const st = useApp.getState()
      const windowSec = 8 / zoomRef.current
      const meterH = 22
      const h = (ch - meterH) / 2
      drawDeck(g, e.decks.A, 0, h, cw, windowSec, true)
      drawDeck(g, e.decks.B, h + meterH, h, cw, windowSec, true)

      // barra central (fase)
      const my = h
      g.fillStyle = '#121217'
      g.fillRect(0, my, cw, meterH)
      const info = training.phaseInfo()
      if (info && !st.training.hidePhase) {
        const cx = cw / 2
        const maxMs = 120
        const x = cx + (Math.max(-maxMs, Math.min(maxMs, info.offsetMs)) / maxMs) * (cw * 0.25)
        const abs = Math.abs(info.offsetMs)
        const color = abs < 12 ? '#c8ff2e' : abs < 35 ? '#ffb020' : '#ff4d4d'
        g.fillStyle = 'rgba(255,255,255,0.08)'
        g.fillRect(cx - cw * 0.25, my + 8, cw * 0.5, 6)
        g.fillStyle = color
        g.fillRect(Math.min(cx, x), my + 8, Math.abs(x - cx) || 2, 6)
        g.fillStyle = '#c8cfdb'
        g.font = '500 11px "Inter Variable", system-ui'
        const txt = `Fase B vs A: ${info.offsetMs > 0 ? '+' : ''}${info.offsetMs.toFixed(0)} ms` + (st.training.hideBpm ? '' : `   ·   Δ tempo ${info.bpmDiff > 0 ? '+' : ''}${info.bpmDiff.toFixed(2)} BPM`)
        g.fillText(txt, 10, my + 15)
        g.fillText(abs < 12 ? 'EN FASE' : info.offsetMs > 0 ? 'B va adelantado' : 'B va retrasado', cw - 110, my + 15)
      } else {
        g.fillStyle = '#4b5263'
        g.font = '500 11px "Inter Variable", system-ui'
        g.fillText(st.training.hidePhase ? 'Medidor de fase oculto (modo entrenamiento) — mezcla de oído' : 'Medidor de fase: reproduce los dos platos', 10, my + 15)
      }

      // cabezal
      g.fillStyle = '#ffffff'
      g.fillRect(cw / 2 - 1, 0, 2, ch)
      g.fillStyle = COLORS.A
      g.fillRect(0, 0, 3, h)
      g.fillStyle = COLORS.B
      g.fillRect(0, h + meterH, 3, h)
    }
    draw()
    return () => cancelAnimationFrame(raf)
  }, [])

  return (
    <div className="waveforms">
      <canvas ref={ref} />
      <div className="zoom">
        <button onClick={() => useApp.setState({ zoom: Math.max(0.25, zoom / 1.5) })} title="Alejar">−</button>
        <button onClick={() => useApp.setState({ zoom: Math.min(6, zoom * 1.5) })} title="Acercar">+</button>
      </div>
    </div>
  )
}
