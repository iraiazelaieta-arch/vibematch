import { useEffect } from 'react'
import { Crowd } from './components/Crowd'
import { DeckPanel } from './components/DeckPanel'
import { GigsPanel, LevelBadge, ReportModal } from './components/Gigs'
import { Library } from './components/Library'
import { MidiPanel } from './components/MidiPanel'
import { Mixer } from './components/Mixer'
import { AudioPanel, HelpPanel, TrainingPanel } from './components/Panels'
import { Waveforms } from './components/Waveforms'
import { ctl, start } from './controller'
import { useCrowd } from './crowd/crowd'
import { preloadGoogle, useGoogle } from './google/google'
import { connectGoogle } from './google/sync'
import { installKeyboard } from './keyboard'
import { startLoop } from './loop'
import { enableMidi, useMidi } from './midi/midi'
import { toast, useApp, type Panel } from './store'

const PANEL_TITLE: Record<Exclude<Panel, null>, string> = {
  midi: 'Tu controladora',
  audio: 'Audio y cascos',
  training: 'Entrenamiento',
  help: 'Ayuda',
  gigs: 'Bolos y carrera',
}

function enter() {
  start()
  startLoop()
  if (useMidi.getState().supported) enableMidi()
}

function Splash() {
  const midiSupported = useMidi((s) => s.supported)
  const google = useGoogle()
  useEffect(() => preloadGoogle(), [])
  return (
    <div className="splash">
      <div className="splash-card">
        <div className="logo big">
          <span className="disc" /> Vibematch
        </div>
        <p className="tagline">Pincha delante de un público que <b>siente</b> tu mezcla.</p>
        <div className="pillars">
          <div><b>🥁 Beat match</b><span>¿Están cuadrados tus platos? El público lo nota al milisegundo.</span></div>
          <div><b>🎼 Vibe match</b><span>Tonalidad, tempo y energía: elige la pista que la sala necesita.</span></div>
          <div><b>💃 La pista</b><span>La gente entra, salta y levanta las manos… o se va a la barra.</span></div>
        </div>
        <ul>
          <li>🎛️ Conecta <b>tu propia controladora</b>: se configura sola o con MIDI Learn</li>
          <li>☁️ Entra con <b>Google</b> y pincha la música de tu Drive (o arrastra tus archivos)</li>
          <li>🎤 Bolos con reloj (bar, club, rave…), informe de cada set y niveles de carrera</li>
        </ul>
        <div className="splash-actions">
          {google.configured && !google.user && (
            <button className="btn-google big" onClick={async () => { enter(); await connectGoogle() }}>
              Continuar con Google
            </button>
          )}
          <button className="primary big" onClick={enter}>
            {google.configured && !google.user ? 'Entrar sin cuenta' : 'Entrar en la cabina'}
          </button>
        </div>
        {!midiSupported && <p className="muted small">Para usar tu controladora, abre Vibematch en Chrome o Edge de escritorio.</p>}
      </div>
    </div>
  )
}

function TopBar() {
  const recording = useApp((s) => s.recording)
  const panel = useApp((s) => s.panel)
  const training = useApp((s) => s.training)
  const running = useCrowd((s) => s.running)
  const user = useGoogle((s) => s.user)
  const midi = useMidi()
  const open = (p: Panel) => useApp.setState({ panel: panel === p ? null : p })
  const trainingOn = training.hideBpm || training.hidePhase || training.noSync
  return (
    <header className="topbar">
      <div className="logo">
        <span className="disc" /> Vibematch
      </div>
      <LevelBadge />
      <div className="top-actions">
        <button className={`top-btn ${running ? 'ok' : 'cta'}`} onClick={() => open('gigs')}>🎤 {running ? 'Bolo en marcha' : 'Bolos'}</button>
        <button className={`top-btn ${midi.inputs.length ? 'ok' : ''}`} onClick={() => open('midi')}>
          <span className={`dot ${midi.inputs.length ? 'on' : ''} ${midi.activity % 2 ? 'blink' : ''}`} />
          {midi.inputs.length ? midi.inputs[0] : 'Controladora'}
        </button>
        <button className="top-btn" onClick={() => open('audio')}>⚙ Audio</button>
        <button className={`top-btn ${trainingOn ? 'ok' : ''}`} onClick={() => open('training')}>🎯 Entrenar</button>
        <button className={`top-btn rec ${recording ? 'on' : ''}`} onClick={ctl.toggleRecording} title="Graba lo que sale por el master">
          ● {recording ? 'Grabando…' : 'REC'}
        </button>
        {user?.picture && <img className="avatar" src={user.picture} alt={user.name} title={user.email} referrerPolicy="no-referrer" />}
        <button className="top-btn" onClick={() => open('help')}>?</button>
      </div>
    </header>
  )
}

export default function App() {
  const started = useApp((s) => s.started)
  const panel = useApp((s) => s.panel)
  const t = useApp((s) => s.toast)
  const report = useCrowd((s) => s.report)

  useEffect(() => installKeyboard(), [])

  useEffect(() => {
    const q = new URLSearchParams(location.search)
    if (q.get('sc_error')) toast(q.get('sc_error')!, 'error')
    if (q.get('sc') === 'connected') toast('¡SoundCloud conectado!')
    if (q.has('sc') || q.has('sc_error')) history.replaceState(null, '', '/')
  }, [])

  if (!started) return <Splash />

  return (
    <div className="app">
      <TopBar />
      <Crowd />
      <Waveforms />
      <main className="booth">
        <DeckPanel id="A" />
        <Mixer />
        <DeckPanel id="B" />
      </main>
      <Library />
      {panel && (
        <div className="panel-backdrop" onClick={() => useApp.setState({ panel: null })}>
          <div className={`panel panel-${panel}`} onClick={(e) => e.stopPropagation()}>
            <div className="panel-head">
              <h3>{PANEL_TITLE[panel]}</h3>
              <button className="x" onClick={() => useApp.setState({ panel: null })}>×</button>
            </div>
            {panel === 'midi' && <MidiPanel />}
            {panel === 'audio' && <AudioPanel />}
            {panel === 'training' && <TrainingPanel />}
            {panel === 'help' && <HelpPanel />}
            {panel === 'gigs' && <GigsPanel />}
          </div>
        </div>
      )}
      {report && <ReportModal report={report} />}
      {t && <div className={`toast ${t.kind}`}>{t.text}</div>}
    </div>
  )
}
