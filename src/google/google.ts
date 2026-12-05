// "Continuar con Google": inicio de sesión 100 % en el navegador (Google Identity Services).
// - Música: eliges canciones de tu Google Drive con el selector oficial de Google.
// - Progreso: XP, sets y mapeos MIDI se guardan en una carpeta privada de la app en tu Drive.
// Solo pedimos acceso a los archivos que tú eliges (drive.file) y a la carpeta de la app.
import { create } from 'zustand'
import type { Track } from '../types'

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined
const API_KEY = import.meta.env.VITE_GOOGLE_API_KEY as string | undefined
const APP_ID = import.meta.env.VITE_GOOGLE_APP_ID as string | undefined
const SCOPES = 'openid email profile https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive.appdata'
const SAVE_NAME = 'vibematch.json'

export interface GoogleUser {
  name: string
  email: string
  picture: string
}

interface GoogleState {
  configured: boolean
  user: GoogleUser | null
  busy: boolean
}

export const useGoogle = create<GoogleState>(() => ({ configured: !!CLIENT_ID, user: null, busy: false }))

let token: { value: string; exp: number } | null = null
let tokenClient: any = null
let pending: { resolve: (t: string) => void; reject: (e: Error) => void } | null = null

declare global {
  interface Window {
    google?: any
    gapi?: any
  }
}

function loadScript(src: string) {
  return new Promise<void>((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) return resolve()
    const s = document.createElement('script')
    s.src = src
    s.async = true
    s.onload = () => resolve()
    s.onerror = () => reject(new Error('No se pudo cargar ' + src))
    document.head.appendChild(s)
  })
}

async function ensureGis() {
  if (!CLIENT_ID) throw new Error('Falta VITE_GOOGLE_CLIENT_ID (mira el README)')
  await loadScript('https://accounts.google.com/gsi/client')
  if (!tokenClient) {
    tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: SCOPES,
      callback: (r: any) => {
        if (r.error) {
          pending?.reject(new Error(r.error_description || r.error))
        } else {
          token = { value: r.access_token, exp: Date.now() + (Number(r.expires_in) - 60) * 1000 }
          localStorage.setItem('vibematch.google', '1')
          pending?.resolve(r.access_token)
        }
        pending = null
      },
      error_callback: (e: any) => {
        pending?.reject(new Error(e?.message || 'Inicio de sesión cancelado'))
        pending = null
      },
    })
  }
}

/** Precarga el script de Google para que la ventana de login no la bloquee el navegador. */
export function preloadGoogle() {
  if (CLIENT_ID) ensureGis().catch(() => {})
}

async function getToken(interactive = true): Promise<string> {
  if (token && token.exp > Date.now()) return token.value
  await ensureGis()
  if (!interactive && !localStorage.getItem('vibematch.google')) throw new Error('no_session')
  return new Promise((resolve, reject) => {
    pending = { resolve, reject }
    tokenClient.requestAccessToken({ prompt: token ? '' : localStorage.getItem('vibematch.google') ? '' : 'consent' })
  })
}

async function gfetch(url: string, init: RequestInit = {}) {
  const t = await getToken()
  const r = await fetch(url, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${t}` } })
  if (r.status === 401) {
    token = null
    const t2 = await getToken()
    return fetch(url, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${t2}` } })
  }
  return r
}

export async function signIn(): Promise<GoogleUser> {
  useGoogle.setState({ busy: true })
  try {
    await getToken(true)
    const r = await gfetch('https://www.googleapis.com/oauth2/v3/userinfo')
    const u = await r.json()
    const user = { name: u.name || u.email, email: u.email, picture: u.picture }
    useGoogle.setState({ user })
    return user
  } finally {
    useGoogle.setState({ busy: false })
  }
}

export function signOut() {
  if (token && window.google) window.google.accounts.oauth2.revoke(token.value, () => {})
  token = null
  localStorage.removeItem('vibematch.google')
  useGoogle.setState({ user: null })
}

/** Selector oficial de Google Drive para elegir canciones. */
export async function pickDriveMusic(): Promise<Track[]> {
  if (!API_KEY) throw new Error('Falta VITE_GOOGLE_API_KEY para el selector de Drive (mira el README)')
  const t = await getToken()
  await loadScript('https://apis.google.com/js/api.js')
  await new Promise<void>((res) => window.gapi.load('picker', () => res()))
  const gp = window.google.picker
  return new Promise((resolve) => {
    const view = new gp.DocsView(gp.ViewId.DOCS)
      .setMimeTypes('audio/mpeg,audio/mp3,audio/wav,audio/x-wav,audio/flac,audio/x-flac,audio/aac,audio/mp4,audio/x-m4a,audio/ogg,audio/aiff,audio/x-aiff')
      .setIncludeFolders(true)
      .setMode(gp.DocsViewMode.LIST)
    let builder = new gp.PickerBuilder()
      .addView(view)
      .enableFeature(gp.Feature.MULTISELECT_ENABLED)
      .setOAuthToken(t)
      .setDeveloperKey(API_KEY)
      .setTitle('Elige canciones para pinchar')
      .setCallback((data: any) => {
        if (data.action === gp.Action.PICKED) {
          resolve(
            data.docs.map((d: any): Track => ({
              id: `drive-${d.id}`,
              driveId: d.id,
              source: 'drive',
              title: String(d.name).replace(/\.[^.]+$/, ''),
              artist: 'Google Drive',
              duration: (Number(d.duration) || 0) / 1000,
            })),
          )
        } else if (data.action === gp.Action.CANCEL) resolve([])
      })
    if (APP_ID) builder = builder.setAppId(APP_ID)
    builder.build().setVisible(true)
  })
}

export async function downloadDriveFile(fileId: string, onProgress?: (f: number) => void): Promise<ArrayBuffer> {
  const r = await gfetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`)
  if (!r.ok) throw new Error(r.status === 404 ? 'No tengo permiso para ese archivo: vuelve a elegirlo en Drive' : `Drive respondió ${r.status}`)
  const total = Number(r.headers.get('content-length')) || 0
  if (!r.body || !total || !onProgress) return r.arrayBuffer()
  const reader = r.body.getReader()
  const parts: Uint8Array[] = []
  let got = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value)
    got += value.length
    onProgress(got / total)
  }
  const out = new Uint8Array(got)
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  return out.buffer
}

// ---- guardado en la nube (appDataFolder: invisible para el usuario, solo esta app) ----

let saveFileId: string | null = null

async function findSaveFile(): Promise<string | null> {
  if (saveFileId) return saveFileId
  const q = encodeURIComponent(`name='${SAVE_NAME}'`)
  const r = await gfetch(`https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id)`)
  const j = await r.json()
  saveFileId = j.files?.[0]?.id ?? null
  return saveFileId
}

export async function loadCloud<T>(): Promise<T | null> {
  const id = await findSaveFile()
  if (!id) return null
  const r = await gfetch(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`)
  return r.ok ? ((await r.json()) as T) : null
}

export async function saveCloud(data: unknown) {
  const id = await findSaveFile()
  const meta = id ? {} : { name: SAVE_NAME, parents: ['appDataFolder'] }
  const boundary = 'vbm' + Math.random().toString(36).slice(2)
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n` +
    `--${boundary}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(data)}\r\n--${boundary}--`
  const url = id
    ? `https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=multipart`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id'
  const r = await gfetch(url, { method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body })
  if (!id && r.ok) saveFileId = (await r.json()).id
}
