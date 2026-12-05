import { downloadDriveFile } from '../google/google'
import type { Track } from '../types'
import { demoBuffer } from './demo'

type Progress = (fraction: number) => void

interface StreamSource {
  type: 'progressive' | 'hls'
  url: string
  preview: boolean
}

const proxied = (url: string) => `/api/sc?op=media&url=${encodeURIComponent(url)}`

/** Intenta descargar directo del CDN (CORS) y si falla, a través de nuestro proxy. */
async function fetchMedia(url: string): Promise<Response> {
  try {
    const r = await fetch(url, { mode: 'cors' })
    if (r.ok) return r
  } catch { /* CORS o red: probamos el proxy */ }
  const r = await fetch(proxied(url))
  if (!r.ok) throw new Error(`No se pudo descargar el audio (${r.status})`)
  return r
}

async function readAll(r: Response, onProgress?: Progress): Promise<ArrayBuffer> {
  const total = Number(r.headers.get('content-length')) || 0
  if (!r.body || !total || !onProgress) return r.arrayBuffer()
  const reader = r.body.getReader()
  const chunks: Uint8Array[] = []
  let got = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    got += value.length
    onProgress(Math.min(1, got / total))
  }
  return concat(chunks).buffer as ArrayBuffer
}

function concat(parts: Uint8Array[]): Uint8Array {
  const len = parts.reduce((a, p) => a + p.length, 0)
  const out = new Uint8Array(len)
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

/** Descarga un HLS completo (segmentos en orden) y lo une en un único buffer. */
async function fetchHls(url: string, onProgress?: Progress): Promise<ArrayBuffer> {
  const text = await (await fetchMedia(url)).text()
  const base = new URL(url)
  const lines = text.split(/\r?\n/).map((l) => l.trim())

  if (lines.some((l) => l.startsWith('#EXT-X-STREAM-INF'))) {
    const variant = lines.find((l) => l && !l.startsWith('#'))
    if (!variant) throw new Error('HLS sin variantes')
    return fetchHls(new URL(variant, base).toString(), onProgress)
  }
  if (lines.some((l) => l.startsWith('#EXT-X-KEY') && !l.includes('METHOD=NONE'))) {
    throw new Error('Esta pista está cifrada (DRM) y no se puede mezclar')
  }
  const urls: string[] = []
  const map = lines.find((l) => l.startsWith('#EXT-X-MAP'))
  if (map) {
    const m = map.match(/URI="([^"]+)"/)
    if (m) urls.push(new URL(m[1], base).toString())
  }
  for (const l of lines) if (l && !l.startsWith('#')) urls.push(new URL(l, base).toString())

  const parts: Uint8Array[] = new Array(urls.length)
  let done = 0
  let next = 0
  const worker = async () => {
    while (next < urls.length) {
      const i = next++
      const r = await fetchMedia(urls[i])
      parts[i] = new Uint8Array(await r.arrayBuffer())
      onProgress?.(++done / urls.length)
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker))
  return concat(parts).buffer as ArrayBuffer
}

export async function loadTrackAudio(track: Track, ctx: BaseAudioContext, onProgress?: Progress): Promise<{ buffer: AudioBuffer; preview: boolean }> {
  if (track.source === 'demo') {
    onProgress?.(0.5)
    await new Promise((r) => setTimeout(r, 30)) // deja pintar la barra antes de sintetizar
    const buffer = demoBuffer(track.demoId || '', ctx)
    onProgress?.(1)
    return { buffer, preview: false }
  }

  if (track.source === 'local') {
    if (!track.file) throw new Error('Archivo no disponible')
    const data = await track.file.arrayBuffer()
    onProgress?.(1)
    return { buffer: await ctx.decodeAudioData(data), preview: false }
  }

  if (track.source === 'drive') {
    const data = await downloadDriveFile(track.driveId || '', onProgress)
    return { buffer: await ctx.decodeAudioData(data), preview: false }
  }

  const r = await fetch(`/api/sc?op=stream&id=${encodeURIComponent(track.id)}`)
  const info = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(info.error === 'not_connected' ? 'Conecta tu cuenta de SoundCloud' : info.error || 'No se pudo obtener el audio')
  const sources: StreamSource[] = info.sources || []

  let lastErr: unknown = null
  for (const s of sources) {
    try {
      const data = s.type === 'hls' ? await fetchHls(s.url, onProgress) : await readAll(await fetchMedia(s.url), onProgress)
      const buffer = await ctx.decodeAudioData(data)
      return { buffer, preview: s.preview }
    } catch (e) {
      lastErr = e
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('No se pudo decodificar el audio')
}
