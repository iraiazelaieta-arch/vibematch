import { Deck, type DeckId } from './deck'

export type OutputMode = 'stereo' | 'split' | 'quad'
export type XfCurve = 'smooth' | 'cut'

/**
 * Motor de audio: 2 platos → bus master (con limitador) y bus de cue (auriculares).
 *
 * Modos de salida:
 *  - stereo: solo master por la salida elegida.
 *  - split:  cascos "partidos": izquierda = cue (mono), derecha = master (mono).
 *  - quad:   tarjetas de 4 canales (la mayoría de controladoras): master 1-2, cue 3-4.
 */
export class AudioEngine {
  readonly ctx: AudioContext
  readonly decks: Record<DeckId, Deck>
  private masterBus: GainNode
  private cueBus: GainNode
  private masterVol: GainNode
  private limiter: DynamicsCompressorNode
  readonly masterMeter: AnalyserNode
  private hpCue: GainNode
  private hpMaster: GainNode
  private hpVol: GainNode
  private routing: AudioNode[] = []
  private recDest: MediaStreamAudioDestinationNode
  private recorder: MediaRecorder | null = null
  private recChunks: Blob[] = []

  outputMode: OutputMode = 'stereo'
  xfValue = 0.5
  xfCurve: XfCurve = 'smooth'

  constructor() {
    const ctx = new AudioContext({ latencyHint: 'interactive' })
    this.ctx = ctx
    this.masterBus = ctx.createGain()
    this.cueBus = ctx.createGain()
    this.masterVol = ctx.createGain()
    this.masterVol.gain.value = 0.64
    this.masterMeter = ctx.createAnalyser()
    this.masterMeter.fftSize = 1024
    this.limiter = ctx.createDynamicsCompressor()
    this.limiter.threshold.value = -1
    this.limiter.knee.value = 0
    this.limiter.ratio.value = 20
    this.limiter.attack.value = 0.002
    this.limiter.release.value = 0.12

    this.masterBus.connect(this.masterVol)
    this.masterVol.connect(this.masterMeter)
    this.masterVol.connect(this.limiter)

    this.hpCue = ctx.createGain()
    this.hpMaster = ctx.createGain()
    this.hpVol = ctx.createGain()
    this.hpVol.gain.value = 0.7
    this.cueBus.connect(this.hpCue).connect(this.hpVol)
    this.limiter.connect(this.hpMaster).connect(this.hpVol)

    this.recDest = ctx.createMediaStreamDestination()
    this.limiter.connect(this.recDest)

    this.decks = {
      A: new Deck('A', ctx, this.masterBus, this.cueBus),
      B: new Deck('B', ctx, this.masterBus, this.cueBus),
    }
    this.setCueMix(0)
    this.setCrossfader(0.5)
    this.setOutputMode('stereo')
  }

  get maxChannels() {
    return this.ctx.destination.maxChannelCount
  }

  setOutputMode(mode: OutputMode) {
    const ctx = this.ctx
    for (const n of this.routing) n.disconnect()
    this.routing = []
    try { this.limiter.disconnect(ctx.destination) } catch { /* no conectado */ }
    this.limiter.disconnect()
    this.limiter.connect(this.hpMaster)
    this.limiter.connect(this.recDest)
    this.hpVol.disconnect()

    if (mode === 'quad' && ctx.destination.maxChannelCount < 4) mode = 'stereo'
    const dest = ctx.destination

    if (mode === 'stereo') {
      dest.channelCount = 2
      dest.channelInterpretation = 'speakers'
      this.limiter.connect(dest)
    } else if (mode === 'split') {
      dest.channelCount = 2
      dest.channelInterpretation = 'discrete'
      const merger = ctx.createChannelMerger(2)
      const mMono = ctx.createGain()
      const hMono = ctx.createGain()
      for (const g of [mMono, hMono]) {
        g.channelCount = 1
        g.channelCountMode = 'explicit'
        g.channelInterpretation = 'speakers'
      }
      this.hpVol.connect(hMono).connect(merger, 0, 0)
      this.limiter.connect(mMono).connect(merger, 0, 1)
      merger.connect(dest)
      this.routing.push(merger, mMono, hMono)
    } else {
      dest.channelCount = 4
      dest.channelCountMode = 'explicit'
      dest.channelInterpretation = 'discrete'
      const merger = ctx.createChannelMerger(4)
      const sM = ctx.createChannelSplitter(2)
      const sH = ctx.createChannelSplitter(2)
      this.limiter.connect(sM)
      this.hpVol.connect(sH)
      sM.connect(merger, 0, 0)
      sM.connect(merger, 1, 1)
      sH.connect(merger, 0, 2)
      sH.connect(merger, 1, 3)
      merger.connect(dest)
      this.routing.push(merger, sM, sH)
    }
    this.outputMode = mode
    return mode
  }

  async setOutputDevice(deviceId: string) {
    const c = this.ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> }
    if (!c.setSinkId) throw new Error('Tu navegador no permite elegir la salida de audio (usa Chrome o Edge).')
    await c.setSinkId(deviceId)
    return this.setOutputMode(this.outputMode)
  }

  setCrossfader(x: number, curve: XfCurve = this.xfCurve) {
    this.xfValue = x
    this.xfCurve = curve
    let a: number, b: number
    if (curve === 'cut') {
      a = Math.min(1, (1 - x) * 12)
      b = Math.min(1, x * 12)
    } else {
      a = Math.cos((x * Math.PI) / 2)
      b = Math.sin((x * Math.PI) / 2)
      // normalizamos para que en el centro ambos suenen a tope
      a = Math.min(1, a * Math.SQRT2)
      b = Math.min(1, b * Math.SQRT2)
    }
    const t = this.ctx.currentTime
    this.decks.A.xfade.gain.setTargetAtTime(a, t, 0.005)
    this.decks.B.xfade.gain.setTargetAtTime(b, t, 0.005)
  }

  /** Cuánto suena cada plato en el master (0..1), para estadísticas. */
  audibility(id: DeckId) {
    const d = this.decks[id]
    if (!d.playing) return 0
    return d.fader.gain.value * d.xfade.gain.value
  }

  setMaster(v: number) {
    this.masterVol.gain.setTargetAtTime(v * v, this.ctx.currentTime, 0.01)
  }

  /** 0 = solo cue, 1 = solo master en los cascos. */
  setCueMix(v: number) {
    const t = this.ctx.currentTime
    this.hpCue.gain.setTargetAtTime(Math.cos((v * Math.PI) / 2), t, 0.01)
    this.hpMaster.gain.setTargetAtTime(Math.sin((v * Math.PI) / 2), t, 0.01)
  }

  setHeadphoneVolume(v: number) {
    this.hpVol.gain.setTargetAtTime(v * v, this.ctx.currentTime, 0.01)
  }

  // ---- Grabación de la sesión ----
  get recording() {
    return this.recorder?.state === 'recording'
  }

  startRecording() {
    const type = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find((t) => MediaRecorder.isTypeSupported(t))
    this.recChunks = []
    this.recorder = new MediaRecorder(this.recDest.stream, type ? { mimeType: type, audioBitsPerSecond: 192000 } : undefined)
    this.recorder.ondataavailable = (e) => e.data.size && this.recChunks.push(e.data)
    this.recorder.start(1000)
  }

  stopRecording(): Promise<Blob> {
    return new Promise((resolve) => {
      const rec = this.recorder
      if (!rec) return resolve(new Blob())
      rec.onstop = () => resolve(new Blob(this.recChunks, { type: rec.mimeType }))
      rec.stop()
      this.recorder = null
    })
  }
}

let engine: AudioEngine | null = null
export function getEngine(): AudioEngine {
  if (!engine) engine = new AudioEngine()
  return engine
}
export function hasEngine() {
  return engine !== null
}

/** Nivel de pico en dBFS de un analizador. */
const meterBuf = new Float32Array(1024)
export function peakDb(an: AnalyserNode) {
  an.getFloatTimeDomainData(meterBuf)
  let p = 0
  for (let i = 0; i < meterBuf.length; i++) {
    const v = Math.abs(meterBuf[i])
    if (v > p) p = v
  }
  return 20 * Math.log10(p + 1e-9)
}
