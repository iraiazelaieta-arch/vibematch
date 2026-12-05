// Inicia el login con SoundCloud (OAuth 2.1 + PKCE).
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createHash, randomBytes } from 'node:crypto'

function redirectUri(req: IncomingMessage): string {
  if (process.env.SOUNDCLOUD_REDIRECT_URI) return process.env.SOUNDCLOUD_REDIRECT_URI
  const proto = (req.headers['x-forwarded-proto'] as string) || 'http'
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host
  return `${proto}://${host}/api/auth/callback`
}

function cookie(name: string, value: string, maxAge: number, secure: boolean) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`
}

export default function handler(req: IncomingMessage, res: ServerResponse) {
  const clientId = process.env.SOUNDCLOUD_CLIENT_ID
  if (!clientId || !process.env.SOUNDCLOUD_CLIENT_SECRET) {
    res.statusCode = 302
    res.setHeader('Location', '/?sc_error=' + encodeURIComponent('Faltan SOUNDCLOUD_CLIENT_ID / SOUNDCLOUD_CLIENT_SECRET en el servidor'))
    return res.end()
  }
  const verifier = randomBytes(48).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  const state = randomBytes(16).toString('base64url')
  const uri = redirectUri(req)
  const secure = uri.startsWith('https://')

  const url = new URL('https://secure.soundcloud.com/authorize')
  url.searchParams.set('client_id', clientId)
  url.searchParams.set('redirect_uri', uri)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('code_challenge', challenge)
  url.searchParams.set('code_challenge_method', 'S256')
  url.searchParams.set('state', state)

  res.setHeader('Set-Cookie', [
    cookie('sc_pkce', verifier, 600, secure),
    cookie('sc_state', state, 600, secure),
  ])
  res.statusCode = 302
  res.setHeader('Location', url.toString())
  res.end()
}
