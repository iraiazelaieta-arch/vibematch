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
  /** Tonalidad detectada: 0..11 (C..B) y modo. */
  key: KeyInfo
  /** Energía global 1..10. */
  energy: number
  /** Energía local 0..1 por segundo (para que el público reaccione). */
  energyCurve: Float32Array
}

export interface KeyInfo {
  tonic: number
  minor: boolean
  confidence: number
}

export async function analyzeBuffer(buffer: AudioBuffer): Promise<TrackAnalysis> {
  const length = Math.ceil(buffer.duration * ANALYSIS_RATE)
  const off = new OfflineAudioContext(4, length, ANALYSIS_RATE)
  const src = off.createBufferSource()
  src.buffer = buffer
  const merger = off.createChannelMerger(4)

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
  mono.connect(merger, 0, 3)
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
  const raw = rendered.getChannelData(3)
  const key = detectKey(raw)
  const { energy, energyCurve } = measureEnergy(raw, bands[2], bpm)
  return { low: lowN, mid: midN, high: highN, colors, bpm, firstBeat, confidence, key, energy, energyCurve }
}

// ---------------- Tonalidad (Krumhansl-Schmuckler sobre un cromagrama) ----------------

function fft(re: Float32Array, im: Float32Array) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j], re[i]]
      ;[im[i], im[j]] = [im[j], im[i]]
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len
    const wr = Math.cos(ang), wi = Math.sin(ang)
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2
        const tr = re[b] * cr - im[b] * ci
        const ti = re[b] * ci + im[b] * cr
        re[b] = re[a] - tr
        im[b] = im[a] - ti
        re[a] += tr
        im[a] += ti
        const ncr = cr * wr - ci * wi
        ci = cr * wi + ci * wr
        cr = ncr
      }
    }
  }
}

const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]

function correlate(a: number[], b: number[]) {
  const ma = a.reduce((x, y) => x + y, 0) / 12
  const mb = b.reduce((x, y) => x + y, 0) / 12
  let num = 0, da = 0, db = 0
  for (let i = 0; i < 12; i++) {
    num += (a[i] - ma) * (b[i] - mb)
    da += (a[i] - ma) ** 2
    db += (b[i] - mb) ** 2
  }
  return num / Math.sqrt(da * db || 1)
}

export function detectKey(mono: Float32Array): KeyInfo {
  const N = 4096
  const hop = 8192
  const pcOfBin = new Int8Array(N / 2).fill(-1)
  for (let k = 1; k < N / 2; k++) {
    const f = (k * ANALYSIS_RATE) / N
    if (f < 100 || f > 2100) continue
    const midi = 12 * Math.log2(f / 440) + 69
    pcOfBin[k] = ((Math.round(midi) % 12) + 12) % 12
  }
  const win = new Float32Array(N).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)))
  const chroma = new Array(12).fill(0)
  const re = new Float32Array(N)
  const im = new Float32Array(N)
  for (let start = 0; start + N < mono.length; start += hop) {
    let e = 0
    for (let i = 0; i < N; i++) {
      const v = mono[start + i]
      re[i] = v * win[i]
      im[i] = 0
      e += v * v
    }
    if (e / N < 1e-5) continue
    fft(re, im)
    const frame = new Array(12).fill(0)
    for (let k = 1; k < N / 2; k++) {
      const pc = pcOfBin[k]
      if (pc < 0) continue
      frame[pc] += Math.sqrt(re[k] * re[k] + im[k] * im[k])
    }
    const sum = frame.reduce((x, y) => x + y, 0) || 1
    for (let i = 0; i < 12; i++) chroma[i] += frame[i] / sum
  }
  let best = { tonic: 0, minor: false, r: -2 }
  let second = -2
  for (let t = 0; t < 12; t++) {
    for (const minor of [false, true]) {
      const prof = minor ? MINOR : MAJOR
      const rot = prof.map((_, i) => prof[(i - t + 12) % 12])
      const r = correlate(chroma, rot)
      if (r > best.r) {
        second = best.r
        best = { tonic: t, minor, r }
      } else if (r > second) second = r
    }
  }
  return { tonic: best.tonic, minor: best.minor, confidence: Math.max(0, Math.min(1, (best.r - second) * 8)) }
}

// ---------------- Energía ----------------

function measureEnergy(mono: Float32Array, highBand: Float32Array, bpm: number) {
  const sec = ANALYSIS_RATE
  const n = Math.floor(mono.length / sec)
  const curve = new Float32Array(Math.max(1, n))
  let total = 0, count = 0
  for (let s = 0; s < n; s++) {
    let sum = 0
    for (let i = s * sec; i < (s + 1) * sec; i++) sum += mono[i] * mono[i]
    const rms = Math.sqrt(sum / sec)
    curve[s] = rms
    if (rms > 0.01) { total += rms; count++ }
  }
  let max = 1e-6
  for (const v of curve) if (v > max) max = v
  for (let i = 0; i < curve.length; i++) curve[i] = curve[i] / max
  // suavizado (4 s)
  const smooth = new Float32Array(curve.length)
  for (let i = 0; i < curve.length; i++) {
    let a = 0, c = 0
    for (let j = Math.max(0, i - 2); j <= Math.min(curve.length - 1, i + 2); j++) { a += curve[j]; c++ }
    smooth[i] = a / c
  }
  const meanRms = count ? total / count : 0
  const loud = Math.max(0, Math.min(1, (20 * Math.log10(meanRms + 1e-9) + 24) / 16))
  let hi = 0
  for (let i = 0; i < highBand.length; i++) hi += highBand[i]
  const bright = Math.max(0, Math.min(1, (hi / Math.max(1, highBand.length)) / (meanRms + 1e-6) / 0.35))
  const tempo = Math.max(0, Math.min(1, (bpm - 85) / 65))
  const energy = Math.round((1 + 9 * (0.45 * loud + 0.2 * bright + 0.35 * tempo)) * 10) / 10
  return { energy, energyCurve: smooth }
}

// ---------------- Rueda Camelot ----------------

const CAMELOT_MAJOR = [8, 3, 10, 5, 12, 7, 2, 9, 4, 11, 6, 1] // C, Db, D, ...
const CAMELOT_MINOR = [5, 12, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10] // Cm, C#m, Dm, ...
const NOTE = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']

export interface Camelot { num: number; letter: 'A' | 'B' }

export function camelot(k: { tonic: number; minor: boolean }): Camelot {
  return k.minor ? { num: CAMELOT_MINOR[k.tonic], letter: 'A' } : { num: CAMELOT_MAJOR[k.tonic], letter: 'B' }
}

export const keyName = (k: { tonic: number; minor: boolean }) => NOTE[k.tonic] + (k.minor ? 'm' : '')
export const camelotName = (k: { tonic: number; minor: boolean }) => { const c = camelot(k); return `${c.num}${c.letter}` }

/** Tonalidad efectiva al cambiar el tempo sin key lock (el tono sube/baja con la velocidad). */
export function shiftedKey(k: KeyInfo, rate: number) {
  // por debajo de ~0,7 semitonos el oído aún lo percibe como la misma tonalidad
  const raw = 12 * Math.log2(rate)
  const semis = Math.abs(raw) < 0.7 ? 0 : Math.round(raw)
  return { tonic: (((k.tonic + semis) % 12) + 12) % 12, minor: k.minor, semis }
}

/** Compatibilidad armónica 0..1 según la rueda Camelot. */
export function harmonicMatch(a: { tonic: number; minor: boolean }, b: { tonic: number; minor: boolean }) {
  const ca = camelot(a), cb = camelot(b)
  const d = Math.min((ca.num - cb.num + 12) % 12, (cb.num - ca.num + 12) % 12)
  if (ca.letter === cb.letter) {
    if (d === 0) return { score: 1, label: 'Misma tonalidad' }
    if (d === 1) return { score: 0.9, label: 'Armónica (±1)' }
    if (d === 2) return { score: 0.6, label: 'Subidón de energía (+2)' }
    return { score: 0.2, label: 'Choque de tonos' }
  }
  if (d === 0) return { score: 0.85, label: 'Relativa mayor/menor' }
  return { score: d === 1 ? 0.45 : 0.15, label: 'Choque de tonos' }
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
