import type { TrackAnalysis } from './analysis'

export type DeckId = 'A' | 'B'

export interface LoopState {
  start: number
  end: number
  beats: number
  active: boolean
}

const dbToGain = (db: number) => Math.pow(10, db / 20)

/** Un plato: reproductor + canal del mixer (trim, EQ 3 bandas, filtro, fader). */
export class Deck {
  buffer: AudioBuffer | null = null
  analysis: TrackAnalysis | null = null
  playing = false
  tempo = 0 // fracción: 0.05 = +5 %
  bpm = 0 // BPM original de la pista
  firstBeat = 0
  cuePoint = 0
  hotcues: (number | null)[] = [null, null, null, null]
  loop: LoopState | null = null
  quantize = true
  previewing = false

  private source: AudioBufferSourceNode | null = null
  private anchorPos = 0
  private anchorTime = 0
  private bend = 1
  private bendTimer = 0
  onEnded: () => void = () => {}

  // nodos
  readonly trim: GainNode
  readonly eqLow: BiquadFilterNode
  readonly eqMid: BiquadFilterNode
  readonly eqHigh: BiquadFilterNode
  readonly hp: BiquadFilterNode
  readonly lp: BiquadFilterNode
  readonly fader: GainNode
  readonly xfade: GainNode
  readonly pfl: GainNode
  readonly meter: AnalyserNode

  constructor(public readonly id: DeckId, private ctx: AudioContext, masterBus: AudioNode, cueBus: AudioNode) {
    this.trim = ctx.createGain()
    this.eqLow = ctx.createBiquadFilter()
    this.eqLow.type = 'lowshelf'
    this.eqLow.frequency.value = 220
    this.eqMid = ctx.createBiquadFilter()
    this.eqMid.type = 'peaking'
    this.eqMid.frequency.value = 1000
    this.eqMid.Q.value = 0.7
    this.eqHigh = ctx.createBiquadFilter()
    this.eqHigh.type = 'highshelf'
    this.eqHigh.frequency.value = 4000
    this.hp = ctx.createBiquadFilter()
    this.hp.type = 'highpass'
    this.hp.frequency.value = 10
    this.hp.Q.value = 0.9
    this.lp = ctx.createBiquadFilter()
    this.lp.type = 'lowpass'
    this.lp.frequency.value = 22000
    this.lp.Q.value = 0.9
    this.fader = ctx.createGain()
    this.xfade = ctx.createGain()
    this.pfl = ctx.createGain()
    this.pfl.gain.value = 0
    this.meter = ctx.createAnalyser()
    this.meter.fftSize = 1024

    this.trim.connect(this.eqLow).connect(this.eqMid).connect(this.eqHigh).connect(this.hp).connect(this.lp)
    this.lp.connect(this.meter)
    this.lp.connect(this.fader).connect(this.xfade).connect(masterBus)
    this.lp.connect(this.pfl).connect(cueBus)
  }

  get duration() {
    return this.buffer?.duration ?? 0
  }
  get rate() {
    return (1 + this.tempo) * this.bend
  }
  get currentBpm() {
    return this.bpm * (1 + this.tempo)
  }
  /** Duración de un beat en segundos de la pista. */
  get beatLen() {
    return this.bpm > 0 ? 60 / this.bpm : 0.5
  }

  get position(): number {
    if (!this.playing) return this.anchorPos
    let p = this.anchorPos + (this.ctx.currentTime - this.anchorTime) * this.rate
    const l = this.loop
    if (l?.active && p >= l.end && this.anchorPos < l.end + 0.001) {
      p = l.start + ((p - l.start) % (l.end - l.start))
    }
    return Math.min(p, this.duration)
  }

  /** Fase dentro del beat (0..1). */
  beatPhase(pos = this.position) {
    if (!this.bpm) return 0
    const b = (pos - this.firstBeat) / this.beatLen
    return b - Math.floor(b)
  }

  /** Ajusta una posición al beat más cercano (si la cuantización está activa). */
  snap(pos: number, mode: 'nearest' | 'floor' = 'nearest') {
    if (!this.quantize || !this.bpm) return pos
    const b = (pos - this.firstBeat) / this.beatLen
    const n = mode === 'floor' ? Math.floor(b + 0.02) : Math.round(b)
    return Math.max(0, this.firstBeat + n * this.beatLen)
  }

  load(buffer: AudioBuffer, analysis: TrackAnalysis | null) {
    this.stopSource()
    this.playing = false
    this.previewing = false
    this.buffer = buffer
    this.analysis = analysis
    this.bpm = analysis?.bpm ?? 0
    this.firstBeat = analysis?.firstBeat ?? 0
    this.hotcues = [null, null, null, null]
    this.loop = null
    this.cuePoint = this.bpm ? this.firstBeat : 0
    this.anchorPos = this.cuePoint
  }

  unload() {
    this.stopSource()
    this.playing = false
    this.buffer = null
    this.analysis = null
    this.bpm = 0
    this.anchorPos = 0
  }

  private stopSource() {
    if (this.source) {
      this.source.onended = null
      try { this.source.stop() } catch { /* ya parado */ }
      this.source.disconnect()
      this.source = null
    }
  }

  private startSource(at: number) {
    if (!this.buffer) return
    this.stopSource()
    const src = this.ctx.createBufferSource()
    src.buffer = this.buffer
    src.playbackRate.value = this.rate
    this.applyLoopToSource(src)
    src.connect(this.trim)
    src.onended = () => {
      if (this.source !== src) return
      this.anchorPos = this.duration
      this.playing = false
      this.source = null
      this.onEnded()
    }
    src.start(0, Math.max(0, Math.min(at, this.duration - 0.001)))
    this.source = src
    this.anchorPos = at
    this.anchorTime = this.ctx.currentTime
  }

  private applyLoopToSource(src: AudioBufferSourceNode) {
    const l = this.loop
    if (l?.active) {
      src.loopStart = l.start
      src.loopEnd = Math.min(l.end, this.duration)
      src.loop = true
    } else {
      src.loop = false
    }
  }

  private reanchor() {
    this.anchorPos = this.position
    this.anchorTime = this.ctx.currentTime
  }

  play() {
    if (!this.buffer || this.playing) return
    if (this.anchorPos >= this.duration - 0.01) return
    this.startSource(this.anchorPos)
    this.playing = true
  }

  pause() {
    if (!this.playing) return
    this.anchorPos = this.position
    this.stopSource()
    this.playing = false
  }

  togglePlay() {
    if (this.previewing) {
      this.previewing = false
      return
    }
    if (this.playing) this.pause()
    else this.play()
  }

  seek(t: number) {
    if (!this.buffer) return
    t = Math.max(0, Math.min(t, this.duration - 0.001))
    if (this.loop?.active && (t < this.loop.start || t >= this.loop.end)) {
      // salir del loop si saltamos fuera
      this.loop.active = false
    }
    if (this.playing) this.startSource(t)
    else this.anchorPos = t
  }

  // ---- CUE estilo CDJ ----
  cueDown() {
    if (!this.buffer) return
    if (this.playing && !this.previewing) {
      this.pause()
      this.seek(this.cuePoint)
      return
    }
    if (!this.playing) {
      const pos = this.position
      if (Math.abs(pos - this.cuePoint) > 0.005) this.cuePoint = this.snap(pos)
      this.seek(this.cuePoint)
      this.play()
      this.previewing = true
    }
  }

  cueUp() {
    if (this.previewing) {
      this.previewing = false
      this.pause()
      this.seek(this.cuePoint)
    }
  }

  // ---- Hot cues ----
  hotcue(i: number) {
    if (!this.buffer) return
    const h = this.hotcues[i]
    if (h == null) {
      this.hotcues[i] = this.snap(this.position)
    } else {
      this.seek(h)
    }
  }
  clearHotcue(i: number) {
    this.hotcues[i] = null
  }

  // ---- Tempo ----
  setTempo(t: number) {
    this.reanchor()
    this.tempo = t
    this.source?.playbackRate.setValueAtTime(this.rate, this.ctx.currentTime)
  }

  setBend(b: number) {
    this.reanchor()
    this.bend = b
    this.source?.playbackRate.setValueAtTime(this.rate, this.ctx.currentTime)
  }

  /** Rueda de jog: empuja el tempo si suena, mueve la aguja si está parado. */
  jog(delta: number) {
    if (!this.buffer) return
    if (!this.playing) {
      this.seek(this.position + delta * 0.008)
      return
    }
    const b = 1 + Math.max(-0.25, Math.min(0.25, delta * 0.006))
    this.setBend(b)
    clearTimeout(this.bendTimer)
    this.bendTimer = window.setTimeout(() => this.setBend(1), 70)
  }

  // ---- Loops ----
  autoLoop(beats: number) {
    if (!this.buffer) return
    if (this.loop?.active && this.loop.beats === beats) {
      this.exitLoop()
      return
    }
    const pos = this.position
    const start = this.loop?.active ? this.loop.start : this.snap(pos, 'floor')
    this.setLoop(start, beats, pos)
  }

  private setLoop(start: number, beats: number, pos: number) {
    const end = Math.min(start + beats * this.beatLen, this.duration)
    this.reanchor()
    this.loop = { start, end, beats, active: true }
    if (pos >= end || pos < start) {
      const len = end - start
      const p = pos >= end ? start + ((pos - start) % len) : start
      if (this.playing) this.startSource(p)
      else this.anchorPos = p
    } else if (this.source) {
      this.applyLoopToSource(this.source)
    }
  }

  loopHalve() {
    const l = this.loop
    if (!l?.active || l.beats <= 1 / 8) return
    this.setLoop(l.start, l.beats / 2, this.position)
  }
  loopDouble() {
    const l = this.loop
    if (!l?.active || l.beats >= 64) return
    this.setLoop(l.start, l.beats * 2, this.position)
  }
  exitLoop() {
    if (!this.loop) return
    this.reanchor()
    this.loop.active = false
    if (this.source) this.source.loop = false
  }
  reloop() {
    if (!this.loop) return
    if (this.loop.active) return this.exitLoop()
    this.setLoop(this.loop.start, this.loop.beats, this.position)
  }

  beatJump(beats: number) {
    if (!this.buffer) return
    const d = beats * this.beatLen
    if (this.loop?.active) {
      this.loop.start += d
      this.loop.end += d
    }
    const p = this.position + d
    if (this.playing) this.startSource(Math.max(0, p))
    else this.anchorPos = Math.max(0, p)
  }

  /** Alinea tempo y fase con otro plato. */
  syncTo(other: Deck, range: number) {
    if (!this.bpm || !other.bpm) return
    const target = other.currentBpm
    // si uno es mitad/doble del otro, sincronizamos al múltiplo más cercano
    const ratios = [0.5, 1, 2]
    let bestT = Infinity
    for (const r of ratios) {
      const t = (target * r) / this.bpm - 1
      if (Math.abs(t) < Math.abs(bestT)) bestT = t
    }
    if (Math.abs(bestT) > Math.max(range, 0.5)) return
    this.setTempo(bestT)
    if (other.playing && this.playing) this.alignPhase(other)
  }

  alignPhase(other: Deck) {
    let d = other.beatPhase() - this.beatPhase()
    if (d > 0.5) d -= 1
    if (d < -0.5) d += 1
    this.seek(this.position + d * this.beatLen)
  }

  // ---- Mixer ----
  setTrim(v: number) {
    // v: -1..1  → -12..+12 dB
    this.trim.gain.setTargetAtTime(dbToGain(v * 12), this.ctx.currentTime, 0.01)
  }

  setEq(band: 'low' | 'mid' | 'high', v: number) {
    // v: -1..1 → kill(-40 dB)..+6 dB
    const db = v <= -0.98 ? -40 : v < 0 ? v * 26 : v * 6
    const node = band === 'low' ? this.eqLow : band === 'mid' ? this.eqMid : this.eqHigh
    node.gain.setTargetAtTime(db, this.ctx.currentTime, 0.01)
  }

  /** Filtro de un solo knob: izquierda = paso bajo, derecha = paso alto. */
  setFilter(v: number) {
    const t = this.ctx.currentTime
    if (Math.abs(v) < 0.03) {
      this.lp.frequency.setTargetAtTime(22000, t, 0.02)
      this.hp.frequency.setTargetAtTime(10, t, 0.02)
    } else if (v < 0) {
      const f = 22000 * Math.pow(120 / 22000, -v)
      this.lp.frequency.setTargetAtTime(f, t, 0.02)
      this.hp.frequency.setTargetAtTime(10, t, 0.02)
    } else {
      const f = 20 * Math.pow(9000 / 20, v)
      this.hp.frequency.setTargetAtTime(f, t, 0.02)
      this.lp.frequency.setTargetAtTime(22000, t, 0.02)
    }
  }

  setVolume(v: number) {
    this.fader.gain.setTargetAtTime(v * v, this.ctx.currentTime, 0.008)
  }

  setPfl(on: boolean) {
    this.pfl.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.01)
  }
}
