import { useEffect, useRef } from 'react'
import { BIN_SEC } from '../audio/analysis'
import type { Deck, DeckId } from '../audio/deck'
import { getEngine } from '../audio/engine'
import { useApp } from '../store'
import { training } from '../training'

const COLORS: Record<DeckId, string> = { A: '#2bd4ff', B: '#ff6a3d' }

function drawDeck(g: CanvasRenderingContext2D, d: Deck, y0: number, h: number, w: number, windowSec: number, showGrid: boolean) {
  const mid = y0 + h / 2
  g.fillStyle = '#0d1017'
  g.fillRect(0, y0, w, h)
  const a = d.analysis
  if (!a || !d.buffer) {
    g.fillStyle = '#3a4150'
    g.font = '12px system-ui'
    g.fillText(`Plato ${d.id}: arrastra una pista aquí o pulsa "${d.id}" en la biblioteca`, 12, mid + 4)
    return
  }
  const pos = d.position
  const secPerPx = windowSec / w
  const t0 = pos - windowSec / 2

  // loop
  if (d.loop) {
    const x0 = (d.loop.start - t0) / secPerPx
    const x1 = (d.loop.end - t0) / secPerPx
    g.fillStyle = d.loop.active ? 'rgba(62,230,122,0.18)' : 'rgba(255,255,255,0.06)'
    g.fillRect(x0, y0, x1 - x0, h)
  }

  // forma de onda (3 bandas)
  const n = a.low.length
  for (let x = 0; x < w; x++) {
    const t = t0 + x * secPerPx
    if (t < 0) continue
    const i = Math.floor(t / BIN_SEC)
    if (i >= n) break
    const amp = Math.min(1, (a.low[i] * 0.9 + a.mid[i] * 0.7 + a.high[i] * 0.5) * 0.85)
    const hh = amp * (h / 2 - 2)
    g.fillStyle = t < pos ? 'rgba(130,140,160,0.55)' : a.colors[i]
    g.fillRect(x, mid - hh, 1, hh * 2)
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
      g.fillStyle = bar ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.18)'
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
  marker(d.cuePoint, '#ffb02e', 'C')
  d.hotcues.forEach((h, i) => h != null && marker(h, HOTCUE_COLORS[i], String(i + 1)))
}

export const HOTCUE_COLORS = ['#ff4f6e', '#3ee67a', '#4f8bff', '#ffd23d']

/** Las dos formas de onda apiladas (como en Rekordbox/Serato) + medidor de fase. */
export function Waveforms() {
  const ref = useRef<HTMLCanvasElement>(null)
  const zoom = useApp((s) => s.zoom)
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom

  useEffect(() => {
    let raf = 0
    let last = performance.now()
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
      const now = performance.now()
      training.tick(Math.min(0.1, (now - last) / 1000))
      last = now

      const st = useApp.getState()
      const windowSec = 8 / zoomRef.current
      const meterH = 22
      const h = (ch - meterH) / 2
      drawDeck(g, e.decks.A, 0, h, cw, windowSec, true)
      drawDeck(g, e.decks.B, h + meterH, h, cw, windowSec, true)

      // barra central (fase)
      const my = h
      g.fillStyle = '#07090d'
      g.fillRect(0, my, cw, meterH)
      const info = training.phaseInfo()
      if (info && !st.training.hidePhase) {
        const cx = cw / 2
        const maxMs = 120
        const x = cx + (Math.max(-maxMs, Math.min(maxMs, info.offsetMs)) / maxMs) * (cw * 0.25)
        const abs = Math.abs(info.offsetMs)
        const color = abs < 12 ? '#3ee67a' : abs < 35 ? '#ffc23d' : '#ff3b3b'
        g.fillStyle = 'rgba(255,255,255,0.08)'
        g.fillRect(cx - cw * 0.25, my + 8, cw * 0.5, 6)
        g.fillStyle = color
        g.fillRect(Math.min(cx, x), my + 8, Math.abs(x - cx) || 2, 6)
        g.fillStyle = '#c8cfdb'
        g.font = '11px system-ui'
        const txt = `Fase B vs A: ${info.offsetMs > 0 ? '+' : ''}${info.offsetMs.toFixed(0)} ms` + (st.training.hideBpm ? '' : `   ·   Δ tempo ${info.bpmDiff > 0 ? '+' : ''}${info.bpmDiff.toFixed(2)} BPM`)
        g.fillText(txt, 10, my + 15)
        g.fillText(abs < 12 ? 'EN FASE' : info.offsetMs > 0 ? 'B va adelantado' : 'B va retrasado', cw - 110, my + 15)
      } else {
        g.fillStyle = '#4b5263'
        g.font = '11px system-ui'
        g.fillText(st.training.hidePhase ? 'Medidor de fase oculto (modo entrenamiento) — usa los oídos 🎧' : 'Medidor de fase: reproduce los dos platos', 10, my + 15)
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
