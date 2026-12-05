import { useEffect, useRef, useState } from 'react'
import { camelotName } from '../audio/analysis'
import { getEngine } from '../audio/engine'
import { useCrowd, vibeBetween, type VibeInfo } from '../crowd/crowd'
import { useApp } from '../store'

interface Dancer {
  x: number
  depth: number
  phase: number
  hue: number
  style: number
  enter: number
  order: number
}

const N = 140

function makeDancers(): Dancer[] {
  const out: Dancer[] = []
  for (let i = 0; i < N; i++) {
    out.push({ x: Math.random(), depth: Math.pow(Math.random(), 0.8), phase: Math.random() * 0.25, hue: [190, 15, 280, 330, 45, 160][i % 6], style: Math.floor(Math.random() * 3), enter: 0, order: Math.random() })
  }
  // los que están más cerca del DJ son los primeros en llegar
  return out.sort((a, b) => a.depth - b.depth).map((d, i) => ({ ...d, order: (i / N) * 0.7 + d.order * 0.3 }))
}

/** La pista de baile: público animado que salta al ritmo del master y reacciona a tu mezcla. */
function Scene() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const dancers = makeDancers()
    let raf = 0
    let flash = 0
    let lastEvent = 0
    const draw = () => {
      raf = requestAnimationFrame(draw)
      const cv = ref.current
      if (!cv) return
      const dpr = window.devicePixelRatio || 1
      const w = cv.clientWidth, h = cv.clientHeight
      if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr) }
      const g = cv.getContext('2d')!
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      const c = useCrowd.getState()
      const e = getEngine()
      const aA = e.audibility('A'), aB = e.audibility('B')
      const dom = aA >= aB ? e.decks.A : e.decks.B
      const playing = dom.playing && Math.max(aA, aB) > 0.05
      const phase = playing && dom.bpm ? dom.beatPhase() : 0
      const beatNo = playing && dom.bpm ? Math.floor((dom.position - dom.firstBeat) / dom.beatLen) : 0
      const hype = c.hype / 100
      const ev = c.events[0]
      if (ev && ev.id !== lastEvent) {
        lastEvent = ev.id
        if (ev.kind === 'good') flash = 1
      }
      flash *= 0.94

      // fondo y luces
      const bg = g.createLinearGradient(0, 0, 0, h)
      bg.addColorStop(0, '#07080d')
      bg.addColorStop(1, '#120d1c')
      g.fillStyle = bg
      g.fillRect(0, 0, w, h)
      const pulse = playing ? Math.pow(1 - phase, 3) : 0
      const beams = 6
      for (let i = 0; i < beams; i++) {
        const t = performance.now() / 1000
        const x0 = (w / (beams + 1)) * (i + 1)
        const sway = Math.sin(t * 0.6 + i) * w * 0.12 * (0.3 + hype)
        const col = i % 2 ? '43,212,255' : '255,106,61'
        const alpha = (0.05 + 0.18 * hype * (0.5 + 0.5 * pulse)) + flash * 0.25
        const gr = g.createLinearGradient(x0, 0, x0 + sway, h)
        gr.addColorStop(0, `rgba(${col},${alpha})`)
        gr.addColorStop(1, `rgba(${col},0)`)
        g.fillStyle = gr
        g.beginPath()
        g.moveTo(x0 - 3, 0)
        g.lineTo(x0 + 3, 0)
        g.lineTo(x0 + sway + 60, h)
        g.lineTo(x0 + sway - 60, h)
        g.fill()
      }
      // suelo
      g.fillStyle = 'rgba(255,255,255,0.03)'
      for (let i = 0; i < 8; i++) g.fillRect(0, h * 0.45 + i * i * 2.2, w, 1)

      // público (de atrás hacia delante)
      for (const d of dancers) {
        const want = d.order < c.crowd ? 1 : 0
        d.enter += (want - d.enter) * 0.02
        if (d.enter < 0.02) continue
        const scale = 0.45 + d.depth * 0.75
        const baseY = h * 0.42 + d.depth * h * 0.58
        const x = d.x * w + Math.sin(performance.now() / 900 + d.phase * 30) * 6 * hype
        const ph = (phase + d.phase * (1 - hype)) % 1
        const jump = playing ? Math.pow(1 - ph, 2) * (2 + 16 * hype * hype) * scale : 0
        const y = baseY - jump + (1 - d.enter) * 30
        const light = 18 + d.depth * 25 + pulse * 10 * hype
        g.globalAlpha = d.enter * (0.55 + d.depth * 0.45)
        g.fillStyle = `hsl(${d.hue}, ${30 + hype * 50}%, ${light}%)`
        // cuerpo
        const bw = 13 * scale, bh = 26 * scale
        g.beginPath()
        g.roundRect(x - bw / 2, y - bh, bw, bh, 5 * scale)
        g.fill()
        // cabeza
        g.beginPath()
        g.arc(x, y - bh - 6 * scale, 6 * scale, 0, Math.PI * 2)
        g.fill()
        // brazos arriba cuando la pista está a tope (en el 1 de cada compás)
        const handsUp = hype > 0.72 && (beatNo % 4 === 0 || hype > 0.88 || d.style === 0) && playing
        if (handsUp) {
          g.strokeStyle = g.fillStyle
          g.lineWidth = 3 * scale
          g.lineCap = 'round'
          g.beginPath()
          g.moveTo(x - bw / 2 + 1, y - bh + 3)
          g.lineTo(x - bw / 2 - 4 * scale, y - bh - 16 * scale)
          g.moveTo(x + bw / 2 - 1, y - bh + 3)
          g.lineTo(x + bw / 2 + 4 * scale, y - bh - 16 * scale)
          g.stroke()
        }
      }
      g.globalAlpha = 1
      // cabina del DJ
      g.fillStyle = '#05060a'
      g.fillRect(w * 0.38, h - 16, w * 0.24, 16)
      g.fillStyle = `rgba(43,212,255,${0.4 + pulse * 0.6})`
      g.fillRect(w * 0.38, h - 16, w * 0.24, 2)
      if (flash > 0.05) {
        g.fillStyle = `rgba(255,255,255,${flash * 0.12})`
        g.fillRect(0, 0, w, h)
      }
    }
    draw()
    return () => cancelAnimationFrame(raf)
  }, [])
  return <canvas ref={ref} className="crowd-canvas" />
}

function useVibe(): { vibe: VibeInfo | null; keys: [string, string] | null } {
  const [v, setV] = useState<{ vibe: VibeInfo | null; keys: [string, string] | null }>({ vibe: null, keys: null })
  useEffect(() => {
    const t = setInterval(() => {
      const e = getEngine()
      const { A, B } = e.decks
      const aA = e.audibility('A'), aB = e.audibility('B')
      const [from, to] = aA >= aB ? [A, B] : [B, A]
      const vibe = vibeBetween(from, to)
      const keys = A.analysis && B.analysis ? ([camelotName(A.analysis.key), camelotName(B.analysis.key)] as [string, string]) : null
      setV({ vibe, keys })
    }, 400)
    return () => clearInterval(t)
  }, [])
  return v
}

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

export function Crowd() {
  const c = useCrowd()
  const { vibe } = useVibe()
  const hideBpm = useApp((s) => s.training.hideBpm)
  const people = Math.round(c.crowd * c.gig.capacity)
  const hypeColor = c.hype > 70 ? 'var(--ok)' : c.hype > 40 ? 'var(--warn)' : 'var(--bad)'

  return (
    <section className="crowd">
      <Scene />
      <div className="crowd-hud">
        <div className="hud-left">
          <div className="gig-name">
            {c.gig.emoji} {c.gig.name} <span className="muted">· {c.gig.slot}</span>
          </div>
          <div className="hype">
            <span>HYPE</span>
            <div className="hype-bar"><div style={{ width: `${c.hype}%`, background: hypeColor }} /></div>
            <b>{Math.round(c.hype)}</b>
          </div>
          <div className="hud-stats">
            <span>💃 {people}/{c.gig.capacity} bailando</span>
            <span title="Energía que sale ahora / energía que pide la sala">⚡ {c.energyNow.toFixed(1)} <span className="muted">/ pide {c.energyTarget.toFixed(1)}</span></span>
            {c.gig.id !== 'free' && !hideBpm && <span className={c.bpmOk ? '' : 'warn-text'}>🎚 {c.gig.bpm[0]}-{c.gig.bpm[1]} BPM</span>}
          </div>
        </div>
        <div className="hud-center">
          {vibe ? (
            <div className="vibe-live" title={vibe.labels.join(' · ')}>
              <div className="vibe-score" style={{ color: vibe.score >= 75 ? 'var(--ok)' : vibe.score >= 55 ? 'var(--warn)' : 'var(--bad)' }}>{vibe.score}</div>
              <div>
                <div className="vibe-title">VIBE MATCH</div>
                <div className="vibe-labels">{vibe.labels.join(' · ')}</div>
              </div>
            </div>
          ) : (
            <div className="vibe-live muted small">Carga una pista en cada plato para ver el vibe match</div>
          )}
        </div>
        <div className="hud-right">
          <div className="score">{Math.round(c.score).toLocaleString('es')}</div>
          <div className="muted small">
            {c.running ? (c.gig.minutes ? `⏱ ${fmt(Math.max(0, c.gig.minutes * 60 - c.elapsed))}` : `⏱ ${fmt(c.elapsed)}`) : 'sin bolo en marcha'}
            {c.combo > 1 && <span className="combo"> · combo ×{c.combo}</span>}
          </div>
          {!c.running ? (
            <button className="primary small" onClick={() => useApp.setState({ panel: 'gigs' })}>🎤 Elegir bolo</button>
          ) : null}
        </div>
      </div>
      <div className="feed">
        {c.events.slice(0, 3).map((ev) => (
          <div key={ev.id} className={`feed-item ${ev.kind}`}>
            <span className="emoji">{ev.emoji}</span> {ev.text}
            {ev.delta !== 0 && <b>{ev.delta > 0 ? ` +${ev.delta}` : ` ${ev.delta}`}</b>}
          </div>
        ))}
      </div>
    </section>
  )
}
