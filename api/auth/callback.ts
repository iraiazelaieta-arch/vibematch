// Recibe el "code" de SoundCloud y lo cambia por tokens (guardados en cookies httpOnly).
import type { IncomingMessage, ServerResponse } from 'node:http'

function parseCookies(req: IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {}
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=')
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim())
  }
  return out
}

function redirectUri(req: IncomingMessage): string {
  if (process.env.SOUNDCLOUD_REDIRECT_URI) return process.env.SOUNDCLOUD_REDIRECT_URI
  const proto = (req.headers['x-forwarded-proto'] as string) || 'http'
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host
  return `${proto}://${host}/api/auth/callback`
}

function cookie(name: string, value: string, maxAge: number, secure: boolean) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`
}

function fail(res: ServerResponse, msg: string) {
  res.statusCode = 302
  res.setHeader('Location', '/?sc_error=' + encodeURIComponent(msg))
  res.end()
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url || '/', 'http://x')
  const code = url.searchParams.get('code')
  const state = url.searchParams.get('state')
  const err = url.searchParams.get('error')
  const cookies = parseCookies(req)
  if (err) return fail(res, `SoundCloud: ${err}`)
  if (!code) return fail(res, 'No se recibió el código de autorización')
  if (!state || state !== cookies.sc_state) return fail(res, 'El estado OAuth no coincide, vuelve a intentarlo')

  const uri = redirectUri(req)
  const secure = uri.startsWith('https://')
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: process.env.SOUNDCLOUD_CLIENT_ID || '',
    client_secret: process.env.SOUNDCLOUD_CLIENT_SECRET || '',
    redirect_uri: uri,
    code_verifier: cookies.sc_pkce || '',
    code,
  })
  try {
    const r = await fetch('https://secure.soundcloud.com/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json; charset=utf-8' },
      body,
    })
    const tok = (await r.json()) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string }
    if (!r.ok || !tok.access_token) return fail(res, `Error al obtener el token (${tok.error || r.status})`)
    res.setHeader('Set-Cookie', [
      cookie('sc_at', tok.access_token, Math.max(60, (tok.expires_in || 3600) - 60), secure),
      cookie('sc_rt', tok.refresh_token || '', 60 * 60 * 24 * 180, secure),
      cookie('sc_pkce', '', 0, secure),
      cookie('sc_state', '', 0, secure),
    ])
    res.statusCode = 302
    res.setHeader('Location', '/?sc=connected')
    res.end()
  } catch (e) {
    fail(res, 'No se pudo contactar con SoundCloud')
  }
}
