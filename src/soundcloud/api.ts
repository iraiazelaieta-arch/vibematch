import type { Playlist, Track } from '../types'

export class NotConnectedError extends Error {}
export class NotConfiguredError extends Error {}

async function call<T>(params: Record<string, string>): Promise<T> {
  const r = await fetch('/api/sc?' + new URLSearchParams(params), { credentials: 'same-origin' })
  const ct = r.headers.get('content-type') || ''
  if (!ct.includes('json')) throw new NotConfiguredError('La API no está disponible (¿ejecutas con "vercel dev" o en Vercel?)')
  const data = await r.json()
  if (r.status === 401) throw new NotConnectedError('No conectado')
  if (r.status === 503) throw new NotConfiguredError('Falta configurar SoundCloud en el servidor')
  if (!r.ok) throw new Error(data.error || `Error ${r.status}`)
  return data as T
}

const withSource = (ts: Omit<Track, 'source'>[]): Track[] => ts.map((t) => ({ ...t, source: 'soundcloud' as const }))

export const soundcloud = {
  login: () => { window.location.href = '/api/auth/login' },
  logout: () => fetch('/api/auth/logout', { method: 'POST' }),
  me: () => call<{ username: string; avatar: string; permalink: string }>({ op: 'me' }),
  playlists: () => call<Playlist[]>({ op: 'playlists' }),
  playlistTracks: async (id: string) => withSource(await call<Omit<Track, 'source'>[]>({ op: 'playlist', id })),
  likes: async () => withSource(await call<Omit<Track, 'source'>[]>({ op: 'likes' })),
  search: async (q: string) => withSource(await call<Omit<Track, 'source'>[]>({ op: 'search', q })),
}
