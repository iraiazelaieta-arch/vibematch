// Análisis de la pista: forma de onda en 3 bandas + detección de BPM y rejilla de beats.

export const ANALYSIS_RATE = 11025
export const HOP = 64 // muestras a 11025 Hz por bin ≈ 5.8 ms
export const BIN_SEC = HOP / ANALYSIS_RATE

export interface TrackAnalysis {
  /** Amplitud por bin (0..1) para cada banda. */
  low: Float32Array
  mid: Float32Array
  high: Float32Array
  /** Color precalculado por bin (para dibujar rápido). */
  colors: string[]
  bpm: number
  /** Segundos hasta el primer beat de la rejilla. */
  firstBeat: number
  /** Confianza de la detección 0..1. */
  confidence: number
}

export async function analyzeBuffer(buffer: AudioBuffer): Promise<TrackAnalysis> {
  const length = Math.ceil(buffer.duration * ANALYSIS_RATE)
  const off = new OfflineAudioContext(3, length, ANALYSIS_RATE)
  const src = off.createBufferSource()
  src.buffer = buffer
  const merger = off.createChannelMerger(3)

  const low = off.createBiquadFilter()
  low.type = 'lowpass'
  low.frequency.value = 180
  const mid = off.createBiquadFilter()
  mid.type = 'bandpass'
  mid.frequency.value = 1200
  mid.Q.value = 0.6
  const high = off.createBiquadFilter()
  high.type = 'highpass'
  high.frequency.value = 3500

  // Mezcla a mono antes de filtrar
  const mono = off.createGain()
  mono.channelCount = 1
  mono.channelCountMode = 'explicit'
  src.connect(mono)
  mono.connect(low).connect(merger, 0, 0)
  mono.connect(mid).connect(merger, 0, 1)
  mono.connect(high).connect(merger, 0, 2)
  merger.connect(off.destination)
  src.start()
  const rendered = await off.startRendering()

  const bins = Math.floor(rendered.length / HOP)
  const bands = [0, 1, 2].map((ch) => {
    const data = rendered.getChannelData(ch)
    const out = new Float32Array(bins)
    for (let b = 0; b < bins; b++) {
      let sum = 0
      const o = b * HOP
      for (let i = 0; i < HOP; i++) {
        const v = data[o + i]
        sum += v * v
      }
      out[b] = Math.sqrt(sum / HOP)
    }
    return out
  })

  // Normalizamos para dibujar
  const norm = (a: Float32Array) => {
    let max = 1e-6
    for (let i = 0; i < a.length; i++) if (a[i] > max) max = a[i]
    const out = new Float32Array(a.length)
    for (let i = 0; i < a.length; i++) out[i] = Math.min(1, a[i] / max)
    return out
  }
  const [lowN, midN, highN] = bands.map(norm)

  const colors = new Array<string>(bins)
  for (let i = 0; i < bins; i++) {
    const l = lowN[i], m = midN[i], h = highN[i]
    const sum = l + m + h + 1e-6
    // graves = azul, medios = ámbar, agudos = blanco
    const r = Math.round((30 * l + 255 * m + 240 * h) / sum)
    const g = Math.round((110 * l + 170 * m + 245 * h) / sum)
    const bl = Math.round((255 * l + 60 * m + 255 * h) / sum)
    colors[i] = `rgb(${r},${g},${bl})`
  }

  const { bpm, firstBeat, confidence } = detectBeat(bands[0], bands[1])
  return { low: lowN, mid: midN, high: highN, colors, bpm, firstBeat, confidence }
}

/** Envolvente de "onsets" (subidas bruscas de energía). */
function onsetEnvelope(lowBand: Float32Array, midBand: Float32Array): Float32Array {
  const n = lowBand.length
  const out = new Float32Array(n)
  let prevL = 0, prevM = 0
  for (let i = 0; i < n; i++) {
    const l = Math.log1p(lowBand[i] * 100)
    const m = Math.log1p(midBand[i] * 100)
    out[i] = Math.max(0, l - prevL) + 0.5 * Math.max(0, m - prevM)
    prevL = l
    prevM = m
  }
  // quitamos la media local para resaltar picos
  const w = 32
  const res = new Float32Array(n)
  let acc = 0
  for (let i = 0; i < n; i++) {
    acc += out[i]
    if (i >= w) acc -= out[i - w]
    const mean = acc / Math.min(i + 1, w)
    res[i] = Math.max(0, out[i] - mean)
  }
  return res
}

const PHASE_BINS = 96

/** "Pliega" la envolvente con un periodo dado y mide lo concentrada que queda. */
function foldScore(env: Float32Array, periodBins: number) {
  const hist = new Float32Array(PHASE_BINS)
  const inv = PHASE_BINS / periodBins
  for (let i = 0; i < env.length; i++) {
    const v = env[i]
    if (v === 0) continue
    const ph = (i % periodBins) * inv
    hist[Math.floor(ph) % PHASE_BINS] += v
  }
  let total = 0
  for (let i = 0; i < PHASE_BINS; i++) total += hist[i]
  const mean = total / PHASE_BINS || 1e-9
  let best = 0, bestIdx = 0
  for (let i = 0; i < PHASE_BINS; i++) {
    const s = hist[(i + PHASE_BINS - 1) % PHASE_BINS] * 0.5 + hist[i] + hist[(i + 1) % PHASE_BINS] * 0.5
    if (s > best) { best = s; bestIdx = i }
  }
  return { score: best / (2 * mean), phase: bestIdx / PHASE_BINS }
}

export function detectBeat(lowBand: Float32Array, midBand: Float32Array) {
  const env = onsetEnvelope(lowBand, midBand)
  const binsPerMin = 60 / BIN_SEC
  const evalBpm = (bpm: number) => foldScore(env, binsPerMin / bpm)

  // 1) barrido grueso
  let best = { bpm: 120, score: 0, phase: 0 }
  for (let bpm = 78; bpm <= 180; bpm += 0.25) {
    const r = evalBpm(bpm)
    if (r.score > best.score) best = { bpm, ...r }
  }
  // 2) afinado fino (sobre toda la pista → mucha precisión)
  const coarse = best.bpm
  for (let bpm = coarse - 0.4; bpm <= coarse + 0.4; bpm += 0.01) {
    const r = evalBpm(bpm)
    if (r.score > best.score) best = { bpm, ...r }
  }
  // 3) errores de octava: preferimos el doble si es casi igual de bueno
  if (best.bpm < 90) {
    const dbl = evalBpm(best.bpm * 2)
    if (dbl.score > best.score * 0.85) best = { bpm: best.bpm * 2, ...dbl }
  }
  // redondeo suave: muchas pistas electrónicas tienen BPM entero
  const rounded = Math.round(best.bpm)
  if (Math.abs(rounded - best.bpm) < 0.06) {
    const r = evalBpm(rounded)
    if (r.score > best.score * 0.97) best = { bpm: rounded, ...r }
  }
  const beatSec = 60 / best.bpm
  let firstBeat = best.phase * beatSec + BIN_SEC * 0.5
  firstBeat = firstBeat % beatSec
  const confidence = Math.max(0, Math.min(1, (best.score - 1.2) / 3))
  return { bpm: Math.round(best.bpm * 100) / 100, firstBeat, confidence }
}
