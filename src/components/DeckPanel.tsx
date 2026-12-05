import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Crosshair, Minus, Music, Music2, Pause, Play, Plus, Repeat, Zap } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { camelotName, keyName, shiftedKey } from '../audio/analysis'
import type { DeckId } from '../audio/deck'
import { getEngine } from '../audio/engine'
import { ctl, loadTrack } from '../controller'
import { useApp } from '../store'
import type { Track } from '../types'
import { Fader } from './Fader'
import { HOTCUE_COLORS, WAVE, waveColumn } from './Waveforms'

export const fmtTime = (s: number) => {
  if (!isFinite(s) || s < 0) s = 0
  const m = Math.floor(s / 60)
  const sec = s - m * 60
  return `${m}:${sec.toFixed(1).padStart(4, '0')}`
}

function useTick(ms: number) {
  const [, set] = useState(0)
  useEffect(() => {
    const t = setInterval(() => set((x) => x + 1), ms)
    return () => clearInterval(t)
  }, [ms])
}

/** Vista general de la pista: clic para saltar. */
function Overview({ id }: { id: DeckId }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const version = useApp((s) => s.decks[id].version)
  const staticImg = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const d = getEngine().decks[id]
    const cv = ref.current
    if (!cv) return
    const dpr = window.devicePixelRatio || 1
    const w = (cv.width = cv.clientWidth * dpr)
    const h = (cv.height = cv.clientHeight * dpr)
    const off = document.createElement('canvas')
    off.width = w
    off.height = h
    const g = off.getContext('2d')!
    const a = d.analysis
    if (a) {
      const n = a.low.length
      const per = n / w
      for (let x = 0; x < w; x++) {
        let max = -1
        let idx = Math.floor(x * per)
        const end = Math.min(n, Math.floor((x + 1) * per))
        let maxI = idx
        for (; idx < end; idx++) {
          const v = a.low[idx] * 0.9 + a.mid[idx] * 0.7 + a.high[idx] * 0.5
          if (v > max) { max = v; maxI = idx }
        }
        waveColumn(g, x, h / 2, h / 2 - 2 * dpr, a.low[maxI], a.mid[maxI], a.high[maxI], WAVE[id], false, 1, 0.7)
      }
    }
    staticImg.current = off
  }, [id, version])

  useEffect(() => {
    let raf = 0
    const draw = () => {
      raf = requestAnimationFrame(draw)
      const cv = ref.current
      if (!cv || !staticImg.current) return
      const d = getEngine().decks[id]
      const g = cv.getContext('2d')!
      g.clearRect(0, 0, cv.width, cv.height)
      g.drawImage(staticImg.current, 0, 0)
      if (!d.duration) return
      const x = (d.position / d.duration) * cv.width
      g.fillStyle = 'rgba(12,12,15,0.62)'
      g.fillRect(0, 0, x, cv.height)
      const mark = (t: number, c: string) => {
        g.fillStyle = c
        g.fillRect((t / d.duration) * cv.width - 1, 0, 2, cv.height)
      }
      mark(d.cuePoint, '#ffb020')
      d.hotcues.forEach((hc, i) => hc != null && mark(hc, HOTCUE_COLORS[i]))
      g.fillStyle = '#fff'
      g.fillRect(x - 1, 0, 2, cv.height)
      // aviso de final de pista (últimos 30 s)
      if (d.duration - d.position < 30 && d.playing && Math.floor(performance.now() / 400) % 2) {
        g.strokeStyle = '#ff4d4d'
        g.lineWidth = 4
        g.strokeRect(0, 0, cv.width, cv.height)
      }
    }
    draw()
    return () => cancelAnimationFrame(raf)
  }, [id])

  return (
    <canvas
      ref={ref}
      className="overview"
      onPointerDown={(e) => {
        const d = getEngine().decks[id]
        const r = e.currentTarget.getBoundingClientRect()
        ctl.seek(id, ((e.clientX - r.left) / r.width) * d.duration)
      }}
    />
  )
}

function JogWheel({ id }: { id: DeckId }) {
  const ref = useRef<HTMLDivElement>(null)
  const platter = useRef<HTMLDivElement>(null)
  const ring = useRef<HTMLDivElement>(null)
  const time = useRef<HTMLDivElement>(null)
  const last = useRef<number | null>(null)

  useEffect(() => {
    let raf = 0
    const draw = () => {
      raf = requestAnimationFrame(draw)
      const d = getEngine().decks[id]
      // 33⅓ rpm: una vuelta cada 1,8 s de pista
      if (platter.current) platter.current.style.transform = `rotate(${(d.position / 1.8) * 360}deg)`
      if (ring.current) ring.current.style.setProperty('--prog', d.duration ? String(d.position / d.duration) : '0')
      if (time.current) time.current.textContent = d.duration ? `-${fmtTime(d.duration - d.position).slice(0, -2)}` : ''
    }
    draw()
    return () => cancelAnimationFrame(raf)
  }, [id])

  const angle = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect()
    return (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI
  }

  return (
    <div
      ref={ref}
      className={`jog jog-${id}`}
      title="Jog: gira para empujar el tempo (sonando) o mover la aguja (parado)"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        last.current = angle(e)
      }}
      onPointerMove={(e) => {
        if (last.current == null) return
        const a = angle(e)
        let d = a - last.current
        if (d > 180) d -= 360
        if (d < -180) d += 360
        last.current = a
        ctl.jog(id, d / 2)
      }}
      onPointerUp={() => (last.current = null)}
      onWheel={(e) => ctl.jog(id, -Math.sign(e.deltaY) * 3)}
    >
      <div ref={ring} className="jog-ring" />
      <div ref={platter} className="jog-platter">
        <div className="jog-marker" />
      </div>
      <div className="jog-center">
        <span className="jog-letter">{id}</span>
        <span ref={time} className="jog-time" />
      </div>
    </div>
  )
}

export function DeckPanel({ id }: { id: DeckId }) {
  useTick(100)
  const ds = useApp((s) => s.decks[id])
  const hideBpm = useApp((s) => s.training.hideBpm)
  const noSync = useApp((s) => s.training.noSync)
  const [dragOver, setDragOver] = useState(false)
  const d = getEngine().decks[id]
  const pos = d.position
  const remain = d.duration - pos
  const curBpm = ds.bpm * (1 + ds.tempo)
  const t = ds.track
  const an = d.analysis
  const effKey = an ? shiftedKey(an.key, 1 + ds.tempo) : null

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    const file = e.dataTransfer.files?.[0]
    if (file) {
      const track: Track = { id: `local-${file.name}-${file.size}`, source: 'local', title: file.name.replace(/\.[^.]+$/, ''), artist: 'Archivo local', duration: 0, file }
      useApp.setState((s) => ({ localTracks: [...s.localTracks, track] }))
      loadTrack(id, track)
      return
    }
    const json = e.dataTransfer.getData('application/x-vibematch-track')
    if (json) {
      const { key } = JSON.parse(json)
      const s = useApp.getState()
      const tr = [...s.libraryTracks, ...s.localTracks, ...s.driveTracks].find((x) => x.id === key)
      if (tr) loadTrack(id, tr)
    }
  }

  return (
    <section
      className={`deck deck-${id} ${dragOver ? 'drag-over' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
      onDragLeave={() => setDragOver(false)}
      onDrop={onDrop}
    >
      <header className="deck-head">
        <div className="deck-letter">{id}</div>
        {t?.artwork ? <img className="art" src={t.artwork} alt="" /> : <div className="art art-empty"><Music size={18} /></div>}
        <div className="deck-title">
          <div className="title">{t ? t.title : 'Sin pista'}</div>
          <div className="artist">
            {t ? t.artist : 'Arrastra una canción o pulsa ' + id + ' en la biblioteca'}
            {ds.preview && <span className="badge warn">PREVIEW 30 s</span>}
          </div>
          {an && effKey && (
            <div className="deck-tags">
              <span className="tag key" title={`Tonalidad: ${keyName(effKey)}${effKey.semis ? ` (movida ${effKey.semis > 0 ? '+' : ''}${effKey.semis} semitono por el tempo; original ${keyName(an.key)})` : ''}`}>
                <Music2 size={11} /> {camelotName(effKey)}{effKey.semis ? <em> ({effKey.semis > 0 ? '+' : ''}{effKey.semis})</em> : null}
              </span>
              <span className="tag energy" title="Energía de la pista (1-10)"><Zap size={11} /> {an.energy.toFixed(1)}</span>
            </div>
          )}
        </div>
        <div className="deck-bpm" title={ds.bpmConfidence < 0.3 && ds.bpm ? 'Detección de BPM poco segura: revisa la rejilla' : ''}>
          {hideBpm ? <div className="bpm-big">?.??</div> : <div className="bpm-big">{ds.bpm ? curBpm.toFixed(2) : '—'}</div>}
          <div className="bpm-sub">
            {hideBpm ? 'BPM oculto' : ds.bpm ? `orig ${ds.bpm.toFixed(2)}` : 'BPM'}
            {ds.bpm > 0 && ds.bpmConfidence < 0.3 && !hideBpm ? ' · revisar' : ''}
          </div>
        </div>
      </header>

      {ds.loading != null && (
        <div className="loading">
          <div className="loading-bar" style={{ width: `${Math.round(ds.loading * 100)}%` }} />
          <span>{ds.loading < 0.9 ? 'Descargando…' : 'Analizando BPM y rejilla…'}</span>
        </div>
      )}
      {ds.error && <div className="deck-error">{ds.error}</div>}

      <Overview id={id} />
      <div className="times">
        <span>{fmtTime(pos)}</span>
        <span className={remain < 30 && ds.playing ? 'warn-text' : ''}>-{fmtTime(remain)}</span>
      </div>

      <div className="deck-main">
        <div className="jog-area">
          <JogWheel id={id} />
        </div>
        <div className="tempo-col">
          <button className="small range" onClick={() => ctl.cycleTempoRange(id)} title="Rango del fader de tempo">±{Math.round(ds.tempoRange * 100)}%</button>
          <Fader vertical className="tempo" min={-1} max={1} value={ds.tempoRange ? ds.tempo / ds.tempoRange : 0} onChange={(v) => ctl.setTempo(id, v)} defaultValue={0} title="Tempo (doble clic = 0)" />
          <div className="tempo-val">{hideBpm ? '??' : `${ds.tempo >= 0 ? '+' : ''}${(ds.tempo * 100).toFixed(1)}%`}</div>
          <div className="bend">
            <button onPointerDown={() => ctl.bend(id, -1)} onPointerUp={() => ctl.bend(id, 0)} onPointerLeave={() => ctl.bend(id, 0)} title="Frenar (pitch bend)"><Minus size={13} /></button>
            <button onPointerDown={() => ctl.bend(id, 1)} onPointerUp={() => ctl.bend(id, 0)} onPointerLeave={() => ctl.bend(id, 0)} title="Acelerar (pitch bend)"><Plus size={13} /></button>
          </div>
        </div>
      </div>

      <div className="transport">
        <button
          className="btn-cue"
          onPointerDown={() => ctl.cueDown(id)}
          onPointerUp={() => ctl.cueUp(id)}
          onPointerLeave={() => ds.playing && ctl.cueUp(id)}
        >CUE</button>
        <button className={`btn-play ${ds.playing ? 'on' : ''}`} onClick={() => ctl.play(id)} aria-label={ds.playing ? 'Pausa' : 'Play'}>{ds.playing ? <Pause size={22} fill="currentColor" /> : <Play size={22} fill="currentColor" />}</button>
        <span className="grow" />
        <button className={`btn-sync ${noSync ? 'disabled' : ''}`} onClick={() => ctl.sync(id)}>SYNC</button>
        <button className={`btn-q ${ds.quantize ? 'on' : ''}`} onClick={() => ctl.toggleQuantize(id)} title="Cuantizar cues y loops a la rejilla">Q</button>
      </div>

      <div className="pad-label">Hot cues</div>
      <div className="pads">
        {ds.hotcues.map((h, i) => (
          <button
            key={i}
            className={`pad ${h != null ? 'set' : ''}`}
            style={{ ['--pc' as string]: HOTCUE_COLORS[i] }}
            onClick={(e) => (e.shiftKey ? ctl.clearHotcue(id, i) : ctl.hotcue(id, i))}
            onContextMenu={(e) => { e.preventDefault(); ctl.clearHotcue(id, i) }}
            title="Clic: fijar/saltar · Clic derecho o Shift+clic: borrar"
          >{i + 1}</button>
        ))}
      </div>
      <div className="pad-label">Loop y saltos</div>
      <div className="loops">
        {[1, 2, 4, 8, 16].map((b) => (
          <button key={b} className={ds.loop?.active && ds.loop.beats === b ? 'on' : ''} onClick={() => ctl.autoLoop(id, b)}>{b}</button>
        ))}
        <button onClick={() => ctl.loopHalve(id)} title="Loop ÷2">½</button>
        <button onClick={() => ctl.loopDouble(id)} title="Loop ×2">×2</button>
        <button className={ds.loop?.active ? 'on' : ''} onClick={() => ctl.reloop(id)} title="Reloop / salir"><Repeat size={14} /></button>
      </div>
      <div className="row-btns">
        <button onClick={() => ctl.beatJump(id, -16)} title="Saltar 16 beats atrás"><ChevronsLeft size={14} />16</button>
        <button onClick={() => ctl.beatJump(id, -4)} title="Saltar 4 beats atrás"><ChevronLeft size={14} />4</button>
        <button onClick={() => ctl.beatJump(id, 4)} title="Saltar 4 beats adelante">4<ChevronRight size={14} /></button>
        <button onClick={() => ctl.beatJump(id, 16)} title="Saltar 16 beats adelante">16<ChevronsRight size={14} /></button>
      </div>
      <details className="grid-tools">
        <summary>Ajustar rejilla y BPM</summary>
        <div className="row-btns">
          <button onClick={() => ctl.bpmScale(id, 0.5)}>/2</button>
          <button onClick={() => ctl.bpmScale(id, 2)}>×2</button>
          <button onClick={() => ctl.gridShift(id, -5)} title="Mover rejilla −5 ms"><ChevronLeft size={14} /></button>
          <button onClick={() => ctl.gridShift(id, 5)} title="Mover rejilla +5 ms"><ChevronRight size={14} /></button>
          <button onClick={() => ctl.gridHere(id)} title="Poner un beat donde está la aguja"><Crosshair size={14} /></button>
          <TapTempo id={id} />
        </div>
      </details>
    </section>
  )
}

function TapTempo({ id }: { id: DeckId }) {
  const taps = useRef<number[]>([])
  return (
    <button
      onClick={() => {
        const now = performance.now()
        taps.current = [...taps.current.filter((t) => now - t < 3000), now].slice(-8)
        if (taps.current.length >= 4) {
          const iv = (taps.current[taps.current.length - 1] - taps.current[0]) / (taps.current.length - 1)
          const d = getEngine().decks[id]
          // tap sobre la pista sonando: dividimos por el tempo para obtener el BPM original
          ctl.setBpm(id, Math.round((60000 / iv / (1 + d.tempo)) * 100) / 100)
        }
      }}
      title="Marca el ritmo (4+ toques) para corregir el BPM"
    >TAP</button>
  )
}
