import { useEffect, useMemo, useRef, useState } from 'react'
import { loadTrack } from '../controller'
import { NotConfiguredError, NotConnectedError, soundcloud } from '../soundcloud/api'
import { useApp } from '../store'
import type { Playlist, Track } from '../types'
import { fmtTime } from './DeckPanel'

type View = { kind: 'likes' } | { kind: 'playlist'; id: string; title: string } | { kind: 'search'; q: string } | { kind: 'local' }

type ScStatus = 'checking' | 'connected' | 'disconnected' | 'unconfigured'

const AUDIO_EXT = /\.(mp3|wav|aiff?|flac|ogg|m4a|aac|opus|webm)$/i

export function Library() {
  const [status, setStatus] = useState<ScStatus>('checking')
  const [user, setUser] = useState<{ username: string; avatar: string } | null>(null)
  const [playlists, setPlaylists] = useState<Playlist[]>([])
  const [view, setView] = useState<View>({ kind: 'local' })
  const [tracks, setTracks] = useState<Track[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('')
  const [sort, setSort] = useState<'none' | 'bpm' | 'title'>('none')
  const localTracks = useApp((s) => s.localTracks)
  const selected = useApp((s) => s.librarySelected)
  const fileInput = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    soundcloud
      .me()
      .then((me) => {
        setUser(me)
        setStatus('connected')
        setView({ kind: 'likes' })
        return soundcloud.playlists().then(setPlaylists)
      })
      .catch((e) => setStatus(e instanceof NotConnectedError ? 'disconnected' : e instanceof NotConfiguredError ? 'unconfigured' : 'disconnected'))
  }, [])

  useEffect(() => {
    if (view.kind === 'local') return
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
    let list = view.kind === 'local' ? localTracks : tracks
    if (filter) {
      const f = filter.toLowerCase()
      list = list.filter((t) => `${t.title} ${t.artist} ${t.genre || ''}`.toLowerCase().includes(f))
    }
    if (sort === 'bpm') list = [...list].sort((a, b) => (a.bpm || 999) - (b.bpm || 999))
    if (sort === 'title') list = [...list].sort((a, b) => a.title.localeCompare(b.title))
    return list
  }, [view, tracks, localTracks, filter, sort])

  // la lista visible es la que se navega con el encoder de la controladora
  useEffect(() => {
    useApp.setState({ libraryTracks: shown, librarySelected: 0 })
  }, [shown])

  useEffect(() => {
    listRef.current?.querySelector('.row.selected')?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  const addFiles = (files: FileList | null) => {
    if (!files) return
    const added: Track[] = [...files]
      .filter((f) => AUDIO_EXT.test(f.name) || f.type.startsWith('audio/'))
      .map((f, i) => ({ id: `local-${Date.now()}-${i}`, source: 'local' as const, title: f.name.replace(/\.[^.]+$/, ''), artist: 'Archivo local', duration: 0, file: f }))
    useApp.setState((s) => ({ localTracks: [...s.localTracks, ...added] }))
    setView({ kind: 'local' })
  }

  const isView = (v: View) => JSON.stringify(v) === JSON.stringify(view)

  return (
    <section className="library">
      <aside className="lib-side">
        <div className="sc-box">
          {status === 'connected' && user ? (
            <div className="sc-user">
              {user.avatar && <img src={user.avatar} alt="" />}
              <span>{user.username}</span>
              <button className="link" onClick={() => soundcloud.logout().then(() => location.reload())}>salir</button>
            </div>
          ) : status === 'checking' ? (
            <span className="muted">Comprobando SoundCloud…</span>
          ) : (
            <>
              <button className="btn-sc" onClick={soundcloud.login} disabled={status === 'unconfigured'}>
                Conectar SoundCloud
              </button>
              {status === 'unconfigured' && <p className="muted small">El servidor aún no tiene las claves de SoundCloud (mira el README). Mientras, usa archivos locales.</p>}
            </>
          )}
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
          <button className={isView({ kind: 'local' }) ? 'on' : ''} onClick={() => setView({ kind: 'local' })}>
            💾 Archivos locales <span className="count">{localTracks.length}</span>
          </button>
          {status === 'connected' && (
            <>
              <button className={view.kind === 'likes' ? 'on' : ''} onClick={() => setView({ kind: 'likes' })}>♥ Me gusta</button>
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
            {view.kind === 'local' ? 'Archivos locales' : view.kind === 'likes' ? 'Me gusta' : view.kind === 'playlist' ? view.title : `Resultados: “${view.q}”`}
          </strong>
          <input className="filter" placeholder="Filtrar…" value={filter} onChange={(e) => setFilter(e.target.value)} />
          <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
            <option value="none">Orden original</option>
            <option value="bpm">Por BPM</option>
            <option value="title">Por título</option>
          </select>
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
                onDragStart={(e) => e.dataTransfer.setData('application/x-pintxa-track', JSON.stringify({ key: t.id }))}
                onClick={() => useApp.setState({ librarySelected: i })}
                onDoubleClick={() => loadTrack(useApp.getState().decks.A.playing ? 'B' : 'A', t)}
              >
                <button className="load load-a" onClick={(e) => { e.stopPropagation(); loadTrack('A', t) }} title="Cargar en plato A">A</button>
                <button className="load load-b" onClick={(e) => { e.stopPropagation(); loadTrack('B', t) }} title="Cargar en plato B">B</button>
                {t.artwork ? <img src={t.artwork} alt="" /> : <div className="noart">♪</div>}
                <div className="t-main">
                  <div className="t-title">{t.title}</div>
                  <div className="t-artist">{t.artist}</div>
                </div>
                <div className="t-genre">{t.genre}</div>
                <div className="t-bpm">{t.bpm ? Math.round(t.bpm) : ''}</div>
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
