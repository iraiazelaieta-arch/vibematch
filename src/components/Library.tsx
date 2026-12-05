import { Cloud, Disc3, HardDrive, Heart, Music } from 'lucide-react'
import { DEMO_TRACKS } from '../audio/demo'
import { useEffect, useMemo, useRef, useState } from 'react'
import { camelot, harmonicMatch } from '../audio/analysis'
import { getEngine } from '../audio/engine'
import { loadTrack, useTrackInfo } from '../controller'
import { pickDriveMusic, useGoogle } from '../google/google'
import { connectGoogle, disconnectGoogle } from '../google/sync'
import { NotConfiguredError, NotConnectedError, soundcloud } from '../soundcloud/api'
import { toast, useApp } from '../store'
import type { Playlist, Track } from '../types'
import { fmtTime } from './DeckPanel'

type View = { kind: 'likes' } | { kind: 'playlist'; id: string; title: string } | { kind: 'search'; q: string } | { kind: 'local' } | { kind: 'drive' } | { kind: 'demo' }

type ScStatus = 'checking' | 'connected' | 'disconnected' | 'unconfigured'

const AUDIO_EXT = /\.(mp3|wav|aiff?|flac|ogg|m4a|aac|opus|webm)$/i

export function Library() {
  const [status, setStatus] = useState<ScStatus>('checking')
  const [user, setUser] = useState<{ username: string; avatar: string } | null>(null)
  const [playlists, setPlaylists] = useState<Playlist[]>([])
  const [view, setView] = useState<View>({ kind: 'demo' })
  const [tracks, setTracks] = useState<Track[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('')
  const [sort, setSort] = useState<'none' | 'bpm' | 'title'>('none')
  const localTracks = useApp((s) => s.localTracks)
  const driveTracks = useApp((s) => s.driveTracks)
  const google = useGoogle()
  const info = useTrackInfo()
  const playingKey = usePlayingKey()
  const selected = useApp((s) => s.librarySelected)
  const fileInput = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    soundcloud
      .me()
      .then((me) => {
        setUser(me)
        setStatus('connected')
        return soundcloud.playlists().then(setPlaylists)
      })
      .catch((e) => setStatus(e instanceof NotConnectedError ? 'disconnected' : e instanceof NotConfiguredError ? 'unconfigured' : 'disconnected'))
  }, [])

  useEffect(() => {
    if (view.kind === 'local' || view.kind === 'drive' || view.kind === 'demo') return
    let cancel = false
    setLoading(true)
    setError(null)
    const p = view.kind === 'likes' ? soundcloud.likes() : view.kind === 'playlist' ? soundcloud.playlistTracks(view.id) : soundcloud.search(view.q)
    p.then((t) => !cancel && setTracks(t))
      .catch((e) => !cancel && setError(e.message))
      .finally(() => !cancel && setLoading(false))
    return () => {
      cancel = true
    }
  }, [view])

  const shown = useMemo(() => {
    let list = view.kind === 'demo' ? DEMO_TRACKS : view.kind === 'local' ? localTracks : view.kind === 'drive' ? driveTracks : tracks
    if (filter) {
      const f = filter.toLowerCase()
      list = list.filter((t) => `${t.title} ${t.artist} ${t.genre || ''}`.toLowerCase().includes(f))
    }
    const bpmOf = (t: Track) => info[t.id]?.bpm || t.bpm || 999
    if (sort === 'bpm') list = [...list].sort((a, b) => bpmOf(a) - bpmOf(b))
    if (sort === 'title') list = [...list].sort((a, b) => a.title.localeCompare(b.title))
    return list
  }, [view, tracks, localTracks, driveTracks, filter, sort, info])

  // la lista visible es la que se navega con el encoder de la controladora
  useEffect(() => {
    useApp.setState({ libraryTracks: shown, librarySelected: 0 })
  }, [shown])

  useEffect(() => {
    // desplazamos solo la lista, no la página entera
    const list = listRef.current
    const row = list?.querySelector<HTMLElement>('.row.selected')
    if (list && row) {
      const top = row.offsetTop - list.offsetTop
      if (top < list.scrollTop) list.scrollTop = top
      else if (top + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = top + row.offsetHeight - list.clientHeight
    }
  }, [selected])

  const addFiles = (files: FileList | null) => {
    if (!files) return
    const added: Track[] = [...files]
      .filter((f) => AUDIO_EXT.test(f.name) || f.type.startsWith('audio/'))
      .map((f) => ({ id: `local-${f.name}-${f.size}`, source: 'local' as const, title: f.name.replace(/\.[^.]+$/, ''), artist: 'Archivo local', duration: 0, file: f }))
    useApp.setState((s) => ({ localTracks: [...s.localTracks, ...added] }))
    setView({ kind: 'local' })
  }

  const isView = (v: View) => JSON.stringify(v) === JSON.stringify(view)

  return (
    <section className="library">
      <aside className="lib-side">
        <div className="account-box">
          {google.user ? (
            <div className="sc-user">
              {google.user.picture && <img src={google.user.picture} alt="" referrerPolicy="no-referrer" />}
              <span>{google.user.name}</span>
              <button className="link" onClick={disconnectGoogle}>salir</button>
            </div>
          ) : google.configured ? (
            <button className="btn-google" onClick={connectGoogle} disabled={google.busy}>
              <GoogleLogo /> Continuar con Google
            </button>
          ) : (
            <p className="muted small lib-hint">Arrastra tus MP3, WAV o FLAC a la lista o a un plato. No se suben a ningún sitio.</p>
          )}
          {status === 'connected' && user ? (
            <div className="sc-user">
              {user.avatar && <img src={user.avatar} alt="" />}
              <span>SoundCloud: {user.username}</span>
              <button className="link" onClick={() => soundcloud.logout().then(() => location.reload())}>salir</button>
            </div>
          ) : status === 'disconnected' ? (
            <button className="btn-sc" onClick={soundcloud.login}>Conectar SoundCloud</button>
          ) : null}
        </div>

        {status === 'connected' && (
          <form
            className="search"
            onSubmit={(e) => {
              e.preventDefault()
              if (query.trim()) setView({ kind: 'search', q: query.trim() })
            }}
          >
            <input placeholder="Buscar en SoundCloud…" value={query} onChange={(e) => setQuery(e.target.value)} />
          </form>
        )}

        <nav className="lib-nav">
          <button className={view.kind === 'demo' ? 'on' : ''} onClick={() => setView({ kind: 'demo' })}>
            <span className="nav-l"><Disc3 size={15} /> Música de práctica</span> <span className="count">{DEMO_TRACKS.length}</span>
          </button>
          <button className={isView({ kind: 'local' }) ? 'on' : ''} onClick={() => setView({ kind: 'local' })}>
            <span className="nav-l"><HardDrive size={15} /> Archivos locales</span> <span className="count">{localTracks.length}</span>
          </button>
          {google.user && (
            <button className={view.kind === 'drive' ? 'on' : ''} onClick={() => setView({ kind: 'drive' })}>
              <span className="nav-l"><Cloud size={15} /> Google Drive</span> <span className="count">{driveTracks.length}</span>
            </button>
          )}
          {status === 'connected' && (
            <>
              <button className={view.kind === 'likes' ? 'on' : ''} onClick={() => setView({ kind: 'likes' })}><span className="nav-l"><Heart size={15} /> Me gusta</span></button>
              <div className="nav-title">Playlists</div>
              {playlists.map((p) => (
                <button key={p.id} className={view.kind === 'playlist' && view.id === p.id ? 'on' : ''} onClick={() => setView({ kind: 'playlist', id: p.id, title: p.title })}>
                  {p.title} <span className="count">{p.count}</span>
                </button>
              ))}
              {!playlists.length && <span className="muted small">No tienes playlists</span>}
            </>
          )}
        </nav>
      </aside>

      <div className="lib-main">
        <div className="lib-toolbar">
          <strong>
            {view.kind === 'demo' ? 'Música de práctica' : view.kind === 'local' ? 'Archivos locales' : view.kind === 'drive' ? 'Google Drive' : view.kind === 'likes' ? 'Me gusta' : view.kind === 'playlist' ? view.title : `Resultados: “${view.q}”`}
          </strong>
          <input className="filter" placeholder="Filtrar…" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
            <option value="none">Orden original</option>
            <option value="bpm">Por BPM</option>
            <option value="title">Por título</option>
          </select>
          {view.kind === 'drive' && (
            <button
              onClick={async () => {
                try {
                  const picked = await pickDriveMusic()
                  const have = new Set(driveTracks.map((t) => t.id))
                  useApp.setState((s) => ({ driveTracks: [...s.driveTracks, ...picked.filter((t) => !have.has(t.id))] }))
                } catch (e) {
                  toast(e instanceof Error ? e.message : 'Error con Google Drive', 'error')
                }
              }}
            >+ Elegir de Drive</button>
          )}
          {view.kind === 'local' && (
            <>
              <button onClick={() => fileInput.current?.click()}>+ Añadir música</button>
              <input ref={fileInput} type="file" accept="audio/*" multiple hidden onChange={(e) => addFiles(e.target.files)} />
            </>
          )}
        </div>

        <div
          className="track-list"
          ref={listRef}
          onDragOver={(e) => view.kind === 'local' && e.preventDefault()}
          onDrop={(e) => {
            if (view.kind !== 'local') return
            e.preventDefault()
            addFiles(e.dataTransfer.files)
          }}
        >
          {loading && <div className="empty">Cargando…</div>}
          {error && <div className="empty error">{error}</div>}
          {!loading && !error && shown.length === 0 && (
            <div className="empty">
              {view.kind === 'local' ? (
                <>
                  Arrastra aquí tus MP3/WAV/FLAC o pulsa <b>+ Añadir música</b>.
                  <br />
                  <span className="muted">Los archivos no se suben a ningún sitio: se quedan en tu navegador.</span>
                </>
              ) : view.kind === 'drive' ? (
                <>
                  Pulsa <b>+ Elegir de Drive</b> y selecciona tus canciones (MP3, WAV, FLAC…).
                  <br />
                  <span className="muted">Solo podremos leer las canciones que tú elijas.</span>
                </>
              ) : (
                'No hay pistas'
              )}
            </div>
          )}
          {!loading &&
            shown.map((t, i) => (
              <div
                key={t.id + i}
                className={`row ${i === selected ? 'selected' : ''} ${t.access === 'blocked' ? 'blocked' : ''}`}
                draggable
                onDragStart={(e) => e.dataTransfer.setData('application/x-vibematch-track', JSON.stringify({ key: t.id }))}
                onClick={() => useApp.setState({ librarySelected: i })}
                onDoubleClick={() => loadTrack(useApp.getState().decks.A.playing ? 'B' : 'A', t)}
              >
                <button className="load load-a" onClick={(e) => { e.stopPropagation(); loadTrack('A', t) }} title="Cargar en plato A">A</button>
                <button className="load load-b" onClick={(e) => { e.stopPropagation(); loadTrack('B', t) }} title="Cargar en plato B">B</button>
                {t.artwork ? <img src={t.artwork} alt="" /> : <div className="noart"><Music size={14} /></div>}
                <div className="t-main">
                  <div className="t-title">{t.title}</div>
                  <div className="t-artist">{t.artist}</div>
                </div>
                <div className="t-genre">{t.genre}</div>
                <KeyCell k={info[t.id]?.key} playing={playingKey} />
                <div className="t-energy">{info[t.id] ? <EnergyDots e={info[t.id].energy} /> : ''}</div>
                <div className="t-bpm">{info[t.id]?.bpm ? info[t.id].bpm.toFixed(0) : t.bpm ? Math.round(t.bpm) : ''}</div>
                <div className="t-dur">
                  {t.access === 'preview' ? <span className="badge warn">30 s</span> : t.access === 'blocked' ? <span className="badge">no disp.</span> : t.duration ? fmtTime(t.duration).slice(0, -2) : ''}
                </div>
              </div>
            ))}
        </div>
      </div>
    </section>
  )
}

function GoogleLogo() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  )
}

/** Tonalidad de la pista que domina el master (para sugerir mezclas armónicas). */
function usePlayingKey() {
  const [k, setK] = useState<{ tonic: number; minor: boolean } | null>(null)
  useEffect(() => {
    const t = setInterval(() => {
      const e = getEngine()
      const d = e.audibility('A') >= e.audibility('B') ? e.decks.A : e.decks.B
      const key = d.playing && d.analysis ? d.analysis.key : null
      setK((prev) => (prev?.tonic === key?.tonic && prev?.minor === key?.minor ? prev : key))
    }, 1000)
    return () => clearInterval(t)
  }, [])
  return k
}

function KeyCell({ k, playing }: { k?: { tonic: number; minor: boolean }; playing: { tonic: number; minor: boolean } | null }) {
  if (!k) return <div className="t-key" />
  const c = camelot(k)
  const m = playing ? harmonicMatch(playing, k) : null
  const cls = m ? (m.score >= 0.85 ? 'good' : m.score >= 0.55 ? 'mid' : 'bad') : ''
  return (
    <div className={`t-key ${cls}`} title={m ? `${m.label} con lo que suena` : 'Tonalidad (Camelot)'}>
      {c.num}{c.letter}
    </div>
  )
}

function EnergyDots({ e }: { e: number }) {
  const n = Math.max(1, Math.min(5, Math.round(e / 2)))
  return (
    <span className="edots" title={`Energía ${e.toFixed(1)}/10`}>
      {[0, 1, 2, 3, 4].map((i) => <i key={i} className={i < n ? 'on' : ''} />)}
    </span>
  )
}
