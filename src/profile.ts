// Progreso del DJ (XP, historial de sets). Se guarda en el navegador y,
// si inicias sesión con Google, también en tu Google Drive (carpeta privada de la app).
import { create } from 'zustand'

export interface TransitionResult {
  at: number
  from: 'A' | 'B'
  to: 'A' | 'B'
  score: number
  grade: string
  beatmatch: number
  vibe: number
  overlapSec: number
  notes: string[]
}

export interface SetReport {
  id: string
  gigId: string
  gigName: string
  date: string
  durationSec: number
  score: number
  stars: number
  avgHype: number
  peakCrowd: number
  capacity: number
  transitions: TransitionResult[]
  trainwrecks: number
  bassClashes: number
  silences: number
  hypeTimeline: number[]
  tips: string[]
  xp: number
}

export interface Profile {
  xp: number
  history: SetReport[]
  /** Estrellas conseguidas en cada nivel del modo carrera. */
  career: Record<string, number>
  updatedAt: number
}

const KEY = 'vibematch.profile'

const load = (): Profile => {
  try {
    return { xp: 0, history: [], career: {}, updatedAt: 0, ...JSON.parse(localStorage.getItem(KEY) || '{}') }
  } catch {
    return { xp: 0, history: [], career: {}, updatedAt: 0 }
  }
}

export const useProfile = create<Profile>(load)

useProfile.subscribe((p) => localStorage.setItem(KEY, JSON.stringify(p)))

export function addReport(r: SetReport) {
  useProfile.setState((p) => ({ xp: p.xp + r.xp, history: [r, ...p.history].slice(0, 50), updatedAt: Date.now() }))
}

/** Une el perfil local con el de la nube (gana el que tenga más progreso). */
export function mergeProfile(remote: Partial<Profile> | null) {
  if (!remote) return
  const local = useProfile.getState()
  const ids = new Set(local.history.map((h) => h.id))
  const history = [...local.history, ...(remote.history || []).filter((h) => !ids.has(h.id))]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 50)
  const career = { ...local.career }
  for (const [k, v] of Object.entries(remote.career || {})) career[k] = Math.max(career[k] || 0, v)
  useProfile.setState({ xp: Math.max(local.xp, remote.xp || 0), history, career, updatedAt: Date.now() })
}

/** Guarda las estrellas de un nivel (solo si mejoran) y suma la XP. */
export function addCareerResult(levelId: string, stars: number, xp: number) {
  useProfile.setState((p) => ({
    xp: p.xp + xp,
    career: { ...p.career, [levelId]: Math.max(p.career[levelId] || 0, stars) },
    updatedAt: Date.now(),
  }))
}
