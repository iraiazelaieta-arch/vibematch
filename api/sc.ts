// Proxy hacia la API de SoundCloud. El token vive en cookies httpOnly y el
// client_secret nunca llega al navegador.
//   /api/sc?op=me | playlists | playlist&id= | likes | search&q= | stream&id= | media&url=
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Readable } from 'node:stream'

const API = 'https://api.soundcloud.com'

function parseCookies(req: IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {}
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim())
  }
  return out
}

function isSecure(req: IncomingMessage) {
  return (req.headers['x-forwarded-proto'] as string) === 'https' || (process.env.SOUNDCLOUD_REDIRECT_URI || '').startsWith('https://')
}

function cookie(name: string, value: string, maxAge: number, secure: boolean) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`
}

function json(res: ServerResponse, status: number, data: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(data))
}

class Session {
  at: string
  rt: string
  refreshed = false
  constructor(private req: IncomingMessage, private res: ServerResponse) {
    const c = parseCookies(req)
    this.at = c.sc_at || ''
    this.rt = c.sc_rt || ''
  }

  async refresh(): Promise<boolean> {
    if (!this.rt || this.refreshed) return false
    this.refreshed = true
    const r = await fetch('https://secure.soundcloud.com/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json; charset=utf-8' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: process.env.SOUNDCLOUD_CLIENT_ID || '',
        client_secret: process.env.SOUNDCLOUD_CLIENT_SECRET || '',
        refresh_token: this.rt,
      }),
    })
    if (!r.ok) return false
    const tok = (await r.json()) as { access_token?: string; refresh_token?: string; expires_in?: number }
    if (!tok.access_token) return false
    this.at = tok.access_token
    if (tok.refresh_token) this.rt = tok.refresh_token
    const secure = isSecure(this.req)
    this.res.setHeader('Set-Cookie', [
      cookie('sc_at', this.at, Math.max(60, (tok.expires_in || 3600) - 60), secure),
      cookie('sc_rt', this.rt, 60 * 60 * 24 * 180, secure),
    ])
    return true
  }

  async fetch(url: string, init: RequestInit = {}): Promise<Response> {
    if (!this.at) await this.refresh()
    const go = () =>
      fetch(url.startsWith('http') ? url : API + url, {
        ...init,
        headers: { Accept: 'application/json; charset=utf-8', ...(init.headers || {}), Authorization: `OAuth ${this.at}` },
      })
    let r = await go()
    if (r.status === 401 && (await this.refresh())) r = await go()
    return r
  }

  async getJson<T = any>(url: string): Promise<T> {
    const r = await this.fetch(url)
    if (r.status === 401) throw Object.assign(new Error('not_connected'), { status: 401 })
    if (!r.ok) throw Object.assign(new Error(`SoundCloud respondió ${r.status}`), { status: r.status })
    return (await r.json()) as T
  }

  /** Recorre la paginación (linked_partitioning) hasta `max` elementos. */
  async collect(url: string, max = 500): Promise<any[]> {
    const out: any[] = []
    let next: string | null = url
    while (next && out.length < max) {
      const page: any = await this.getJson(next)
      const items = Array.isArray(page) ? page : page.collection || []
      out.push(...items)
      next = Array.isArray(page) ? null : page.next_href || null
    }
    return out
  }
}

function trackOut(t: any) {
  if (!t || (t.kind && t.kind !== 'track')) return null
  return {
    id: String(t.urn || t.id),
    title: t.title,
    artist: t.user?.username || t.metadata_artist || '',
    artwork: t.artwork_url || t.user?.avatar_url || null,
    duration: (t.duration || 0) / 1000,
    bpm: t.bpm || null,
    genre: t.genre || null,
    access: t.access || (t.streamable === false ? 'blocked' : 'playable'),
    permalink: t.permalink_url || null,
  }
}

const MEDIA_HOSTS = [/\.sndcdn\.com$/, /\.soundcloud\.cloud$/, /\.soundcloud\.com$/]

/** Las URLs de api.soundcloud.com redirigen al CDN: devolvemos la URL final firmada. */
async function resolveMedia(s: Session, url: string): Promise<string | null> {
  const host = new URL(url).hostname
  if (host !== 'api.soundcloud.com') return url
  const r = await s.fetch(url, { redirect: 'manual' })
  if (r.status >= 300 && r.status < 400) return r.headers.get('location')
  if (r.ok && (r.headers.get('content-type') || '').includes('json')) {
    const j: any = await r.json()
    return j.url || j.location || null
  }
  return null
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const q = new URL(req.url || '/', 'http://x').searchParams
  const op = q.get('op')
  const s = new Session(req, res)

  if (!process.env.SOUNDCLOUD_CLIENT_ID) return json(res, 503, { error: 'not_configured' })
  if (!s.at && !s.rt) return json(res, 401, { error: 'not_connected' })

  try {
    switch (op) {
      case 'me': {
        const me = await s.getJson('/me')
        return json(res, 200, { username: me.username, avatar: me.avatar_url, permalink: me.permalink_url })
      }
      case 'playlists': {
        const items = await s.collect('/me/playlists?limit=50&show_tracks=false&linked_partitioning=true', 300)
        return json(res, 200, items.map((p: any) => ({
          id: String(p.urn || p.id), title: p.title, count: p.track_count, artwork: p.artwork_url,
        })))
      }
      case 'playlist': {
        const id = q.get('id') || ''
        const items = await s.collect(`/playlists/${encodeURIComponent(id)}/tracks?limit=200&linked_partitioning=true`, 1000)
        return json(res, 200, items.map(trackOut).filter(Boolean))
      }
      case 'likes': {
        const items = await s.collect('/me/likes/tracks?limit=200&linked_partitioning=true', 1000)
        return json(res, 200, items.map(trackOut).filter(Boolean))
      }
      case 'search': {
        const term = q.get('q') || ''
        const page: any = await s.getJson(`/tracks?q=${encodeURIComponent(term)}&limit=50&linked_partitioning=true&access=playable,preview`)
        return json(res, 200, (page.collection || page || []).map(trackOut).filter(Boolean))
      }
      case 'stream': {
        const id = q.get('id') || ''
        const st: any = await s.getJson(`/tracks/${encodeURIComponent(id)}/streams`)
        const order: [string, 'progressive' | 'hls', boolean][] = [
          ['http_mp3_128_url', 'progressive', false],
          ['hls_mp3_128_url', 'hls', false],
          ['hls_aac_160_url', 'hls', false],
          ['hls_aac_96_url', 'hls', false],
          ['preview_mp3_128_url', 'progressive', true],
        ]
        const sources = []
        for (const [key, type, preview] of order) {
          if (!st[key]) continue
          try {
            const url = await resolveMedia(s, st[key])
            if (url) sources.push({ type, url, preview })
          } catch { /* probamos el siguiente */ }
        }
        if (!sources.length) return json(res, 404, { error: 'Esta pista no se puede reproducir desde la API' })
        return json(res, 200, { sources })
      }
      case 'media': {
        // Plan B si el CDN no permite CORS: lo servimos nosotros (solo hosts de SoundCloud).
        const target = q.get('url') || ''
        let host = ''
        try { host = new URL(target).hostname } catch { /* inválida */ }
        if (!MEDIA_HOSTS.some((re) => re.test(host))) return json(res, 400, { error: 'host no permitido' })
        const r = await fetch(target)
        res.statusCode = r.status
        res.setHeader('Content-Type', r.headers.get('content-type') || 'application/octet-stream')
        res.setHeader('Cache-Control', 'no-store')
        if (!r.body) return res.end()
        Readable.fromWeb(r.body as any).pipe(res)
        return
      }
      default:
        return json(res, 400, { error: 'op desconocida' })
    }
  } catch (e: any) {
    return json(res, e?.status === 401 ? 401 : 502, { error: e?.message || 'error' })
  }
}
