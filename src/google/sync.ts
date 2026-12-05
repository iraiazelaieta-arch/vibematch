// Sincroniza progreso, mapeos MIDI y la lista de canciones de Drive con tu cuenta de Google.
import { useMidi, type Mapping } from '../midi/midi'
import { mergeProfile, useProfile, type Profile } from '../profile'
import { toast, useApp } from '../store'
import type { Track } from '../types'
import { loadCloud, saveCloud, signIn, signOut, useGoogle } from './google'

interface CloudData {
  version: 1
  profile: Profile
  midi: Mapping[]
  driveTracks: Track[]
}

let timer = 0
let ready = false

function scheduleSave() {
  if (!ready || !useGoogle.getState().user) return
  clearTimeout(timer)
  timer = window.setTimeout(() => {
    const data: CloudData = {
      version: 1,
      profile: useProfile.getState(),
      midi: useMidi.getState().mappings,
      driveTracks: useApp.getState().driveTracks,
    }
    saveCloud(data).catch(() => toast('No se pudo guardar en Google Drive', 'error'))
  }, 2500)
}

useProfile.subscribe(scheduleSave)
useMidi.subscribe((s, p) => s.mappings !== p.mappings && scheduleSave())
useApp.subscribe((s, p) => s.driveTracks !== p.driveTracks && scheduleSave())

export async function connectGoogle() {
  try {
    const user = await signIn()
    const cloud = await loadCloud<CloudData>()
    if (cloud) {
      mergeProfile(cloud.profile)
      if (!useMidi.getState().mappings.length && cloud.midi?.length) useMidi.setState({ mappings: cloud.midi })
      const have = new Set(useApp.getState().driveTracks.map((t) => t.id))
      const extra = (cloud.driveTracks || []).filter((t) => !have.has(t.id))
      if (extra.length) useApp.setState((s) => ({ driveTracks: [...s.driveTracks, ...extra] }))
    }
    ready = true
    scheduleSave()
    toast(`¡Hola, ${user.name.split(' ')[0]}! Tu progreso se guarda en tu Google Drive.`)
  } catch (e) {
    toast(e instanceof Error ? e.message : 'No se pudo iniciar sesión con Google', 'error')
  }
}

export function disconnectGoogle() {
  ready = false
  signOut()
}
