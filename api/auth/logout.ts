import type { IncomingMessage, ServerResponse } from 'node:http'

export default function handler(_req: IncomingMessage, res: ServerResponse) {
  res.setHeader('Set-Cookie', [
    'sc_at=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0',
    'sc_rt=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0',
  ])
  res.setHeader('Content-Type', 'application/json')
  res.end('{"ok":true}')
}
