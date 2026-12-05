import { Gauge, Mic2, Timer, Users, Zap } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { EVENT_ICONS, GIG_ICONS } from './Brand'
import { camelotName } from '../audio/analysis'
import { getEngine } from '../audio/engine'
import { useCrowd, vibeBetween, type VibeInfo } from '../crowd/crowd'
import { useApp } from '../store'

interface Person {
  x: number
  depth: number
  phase: number
  arms: number
  enter: number
  order: number
  w: number
}

const N = 150

function makeCrowd(): Person[] {
  const out: Person[] = []
  for (let i = 0; i < N; i++) {
    out.push({ x: Math.random() * 1.1 - 0.05, depth: Math.random(), phase: Math.random(), arms: Math.random(), enter: 0, order: Math.random(), w: 0.85 + Math.random() * 0.35 })
  }
  // de atrás hacia delante; los de delante (cerca del escenario = atrás en pantalla) llegan primero
  out.sort((a, b) => a.depth - b.depth)
  return out.map((p) => ({ ...p, order: (1 - p.depth) * 0.6 + p.order * 0.4 }))
}

const LIME = [200, 255, 46]
const PINK = [255, 61, 127]
const mixc = (a: number[], b: number[], t: number) => a.map((v, i) => Math.round(v + (b[i] - v) * t))

/** La sala vista desde el fondo: público en silueta, escenario con pantalla LED y focos. */
function Scene() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const crowd = makeCrowd()
    let raf = 0
    let flash = 0
    let bad = 0
    let lastEvent = 0
    const cols = 40
    const led = new Float32Array(cols)
    const draw = () => {
      raf = requestAnimationFrame(draw)
      const cv = ref.current
      if (!cv) return
      const dpr = window.devicePixelRatio || 1
      const w = cv.clientWidth, h = cv.clientHeight
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr) }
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
      const now = performance.now() / 1000
      const ev = c.events[0]
      if (ev && ev.id !== lastEvent) {
        lastEvent = ev.id
        if (ev.kind === 'good') flash = 1
        if (ev.kind === 'bad') bad = 1
      }
      flash *= 0.93
      bad *= 0.95
      const pulse = playing ? Math.pow(1 - phase, 2.5) : 0
      const energy = playing ? 0.25 + 0.75 * hype : 0.05
      // mezcla de color según qué plato manda
      const blend = aA + aB > 0 ? aB / (aA + aB) : 0
      const main = mixc(LIME, PINK, blend)
      const rgba = (col: number[], a: number) => `rgba(${col[0]},${col[1]},${col[2]},${a})`

      // fondo
      const bg = g.createLinearGradient(0, 0, 0, h)
      bg.addColorStop(0, '#050507')
      bg.addColorStop(0.55, '#0b0a10')
      bg.addColorStop(1, '#050507')
      g.fillStyle = bg
      g.fillRect(0, 0, w, h)

      // pantalla LED del escenario
      const sw = Math.min(w * 0.46, 620), sx = (w - sw) / 2, sy = h * 0.1, sh = h * 0.36
      g.fillStyle = '#08080b'
      g.fillRect(sx - 4, sy - 4, sw + 8, sh + 8)
      const cw = sw / cols
      for (let i = 0; i < cols; i++) {
        const target = playing ? energy * (0.35 + 0.65 * Math.abs(Math.sin(i * 0.37 + now * 1.3 + (beatNo % 4) * 0.8))) * (0.55 + 0.45 * pulse) : 0.04
        led[i] += (target - led[i]) * 0.25
        const col = mixc(LIME, PINK, i / (cols - 1))
        const rows = 10
        const lit = Math.round(led[i] * rows)
        for (let r = 0; r < rows; r++) {
          const on = rows - r <= lit
          g.fillStyle = on ? rgba(col, 0.25 + 0.7 * (1 - r / rows) * energy) : 'rgba(255,255,255,0.035)'
          g.fillRect(sx + i * cw + 1, sy + r * (sh / rows) + 1, cw - 2, sh / rows - 2)
        }
      }
      // brillo de la pantalla sobre la sala
      g.globalCompositeOperation = 'lighter'
      const glow = g.createRadialGradient(w / 2, sy + sh / 2, 10, w / 2, sy + sh / 2, w * 0.55)
      glow.addColorStop(0, rgba(main, 0.12 * energy + flash * 0.15))
      glow.addColorStop(1, 'rgba(0,0,0,0)')
      g.fillStyle = glow
      g.fillRect(0, 0, w, h)

      // focos: haces desde el borde del escenario
      const beams = 8
      for (let i = 0; i < beams; i++) {
        const x0 = sx + (sw / (beams - 1)) * i
        const y0 = sy + sh + 6
        const sweep = Math.sin(now * (0.5 + hype * 0.9) + i * 1.7) * (0.35 + 0.5 * hype)
        const len = h * 1.4
        const ang = Math.PI / 2 + sweep * 0.9 + (i - (beams - 1) / 2) * 0.12
        const spread = 0.05 + 0.03 * hype
        const col = i % 2 ? LIME : PINK
        const a = (0.04 + 0.22 * energy * (0.5 + 0.5 * pulse)) * (playing ? 1 : 0.4) + flash * 0.15
        const gr = g.createLinearGradient(x0, y0, x0 + Math.cos(ang) * len, y0 + Math.sin(ang) * len)
        gr.addColorStop(0, rgba(col, a))
        gr.addColorStop(1, rgba(col, 0))
        g.fillStyle = gr
        g.beginPath()
        g.moveTo(x0, y0)
        g.lineTo(x0 + Math.cos(ang - spread) * len, y0 + Math.sin(ang - spread) * len)
        g.lineTo(x0 + Math.cos(ang + spread) * len, y0 + Math.sin(ang + spread) * len)
        g.closePath()
        g.fill()
        // foco
        g.fillStyle = rgba(col, 0.5 + 0.5 * pulse * energy)
        g.beginPath()
        g.arc(x0, y0, 2.5, 0, Math.PI * 2)
        g.fill()
      }
      g.globalCompositeOperation = 'source-over'

      // escenario y DJ
      const stageY = sy + sh + 6
      g.fillStyle = '#030304'
      g.fillRect(sx - 30, stageY, sw + 60, h - stageY)
      const bx = w / 2, by = stageY - 2
      g.fillStyle = '#020203'
      g.beginPath()
      g.arc(bx, by - 15, 6, 0, Math.PI * 2)
      g.fill()
      g.beginPath()
      g.roundRect(bx - 11, by - 9, 22, 12, 5)
      g.fill()
      g.fillStyle = rgba(main, 0.7 + 0.3 * pulse)
      g.fillRect(bx - 34, by + 2, 68, 2)

      // público (de atrás hacia delante, siluetas)
      for (const p of crowd) {
        const want = p.order < c.crowd ? 1 : 0
        p.enter += (want - p.enter) * 0.03
        if (p.enter < 0.03) continue
        const s = 0.45 + p.depth * 1.25
        const ph = (phase + p.phase * 0.18 * (1 - hype)) % 1
        const jump = playing ? Math.pow(1 - ph, 2) * (1.5 + 13 * hype * hype) * s : 0
        const sway = Math.sin(now * 2 + p.phase * 20) * 3 * hype * s
        const x = p.x * w + sway
        const y = h * (0.6 + p.depth * 0.42) - jump + (1 - p.enter) * 40
        // los de atrás quedan teñidos por la luz; los de delante, negros
        const t = p.depth
        const fog = mixc(mixc([46, 34, 58], main, 0.18 * energy), [4, 4, 6], Math.pow(t, 0.6))
        g.globalAlpha = p.enter
        g.fillStyle = `rgb(${fog[0]},${fog[1]},${fog[2]})`
        const hr = 6.2 * s
        const sw2 = 14 * s * p.w
        // brazos arriba
        const handsUp = playing && hype > 0.66 && (p.arms < hype - 0.45 || (beatNo % 8 === 0 && p.arms < hype))
        if (handsUp) {
          g.strokeStyle = g.fillStyle
          g.lineWidth = 3.6 * s
          g.lineCap = 'round'
          const lift = 26 * s + Math.sin(now * 3 + p.phase * 9) * 3 * s
          g.beginPath()
          g.moveTo(x - sw2 * 0.7, y + hr * 1.6)
          g.lineTo(x - sw2 * 0.95, y - lift)
          g.moveTo(x + sw2 * 0.7, y + hr * 1.6)
          g.lineTo(x + sw2 * 0.95, y - lift)
          g.stroke()
        }
        g.beginPath()
        g.arc(x, y, hr, 0, Math.PI * 2)
        g.fill()
        g.beginPath()
        g.roundRect(x - sw2, y + hr * 1.05, sw2 * 2, h, [sw2 * 0.8, sw2 * 0.8, 0, 0])
        g.fill()
        // luz de contorno en las cabezas
        if (energy > 0.2) {
          g.strokeStyle = rgba(main, (0.08 + 0.25 * pulse) * energy * (1 - t * 0.5))
          g.lineWidth = 1.2
          g.beginPath()
          g.arc(x, y, hr, Math.PI * 1.1, Math.PI * 1.9)
          g.stroke()
        }
      }
      g.globalAlpha = 1

      if (flash > 0.03) {
        g.fillStyle = rgba(main, flash * 0.1)
        g.fillRect(0, 0, w, h)
      }
      if (bad > 0.03) {
        const v = g.createRadialGradient(w / 2, h / 2, h * 0.3, w / 2, h / 2, w * 0.7)
        v.addColorStop(0, 'rgba(255,40,60,0)')
        v.addColorStop(1, `rgba(255,40,60,${bad * 0.35})`)
        g.fillStyle = v
        g.fillRect(0, 0, w, h)
      }
      // fundido inferior hacia la interfaz
      const fade = g.createLinearGradient(0, h - 24, 0, h)
      fade.addColorStop(0, 'rgba(12,12,15,0)')
      fade.addColorStop(1, 'rgba(12,12,15,1)')
      g.fillStyle = fade
      g.fillRect(0, h - 24, w, 24)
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
  const hypeColor = c.hype > 70 ? 'var(--a)' : c.hype > 40 ? 'var(--warn)' : 'var(--bad)'
  const GigIcon = GIG_ICONS[c.gig.icon]
  const vibeColor = vibe ? (vibe.score >= 75 ? 'var(--a)' : vibe.score >= 55 ? 'var(--warn)' : 'var(--bad)') : ''

  return (
    <section className="crowd">
      <Scene />
      <div className="crowd-hud">
        <div className="hud-left">
          <div className="gig-name">
            <GigIcon size={16} /> {c.gig.name} <span className="muted">{c.gig.slot}</span>
          </div>
          <div className="hype">
            <span className="hud-label">Hype</span>
            <div className="hype-bar"><div style={{ width: `${c.hype}%`, background: hypeColor }} /></div>
            <b>{Math.round(c.hype)}</b>
          </div>
          <div className="hud-stats">
            <span><Users size={13} /> {people}/{c.gig.capacity} bailando</span>
            <span title="Energía que sale ahora / energía que pide la sala"><Zap size={13} /> {c.energyNow.toFixed(1)} <span className="muted">· pide {c.energyTarget.toFixed(1)}</span></span>
            {c.gig.id !== 'free' && !hideBpm && <span className={c.bpmOk ? '' : 'warn-text'}><Gauge size={13} /> {c.gig.bpm[0]}–{c.gig.bpm[1]} BPM</span>}
          </div>
        </div>
        <div className="hud-center">
          {vibe ? (
            <div className="vibe-live" title={vibe.labels.join(' · ')}>
              <div className="vibe-ring" style={{ ['--p' as string]: vibe.score, ['--c' as string]: vibeColor }}>
                <span>{vibe.score}</span>
              </div>
              <div>
                <div className="vibe-title">Vibe match</div>
                <div className="vibe-labels">{vibe.labels.join(' · ')}</div>
              </div>
            </div>
          ) : (
            <div className="vibe-live empty">Carga una pista en cada plato para ver el vibe match</div>
          )}
        </div>
        <div className="hud-right">
          <div className="score">{Math.round(c.score).toLocaleString('es')}</div>
          <div className="hud-sub">
            {c.running ? (c.gig.minutes ? <><Timer size={13} /> {fmt(Math.max(0, c.gig.minutes * 60 - c.elapsed))}</> : <><Timer size={13} /> {fmt(c.elapsed)}</>) : 'Sin bolo en marcha'}
            {c.combo > 1 && <span className="combo">combo ×{c.combo}</span>}
          </div>
          {!c.running && (
            <button className="primary small" onClick={() => useApp.setState({ panel: 'gigs' })}><Mic2 size={14} /> Elegir bolo</button>
          )}
        </div>
      </div>
      <div className="feed">
        {c.events.slice(0, 3).map((ev) => {
          const Icon = EVENT_ICONS[ev.icon] || EVENT_ICONS.info
          return (
            <div key={ev.id} className={`feed-item ${ev.kind}`}>
              <Icon size={15} className="feed-icon" /> {ev.text}
              {ev.delta !== 0 && <b>{ev.delta > 0 ? ` +${ev.delta}` : ` ${ev.delta}`}</b>}
            </div>
          )
        })}
      </div>
    </section>
  )
}
