import { Activity, ArrowRight, Circle, Cloud, GraduationCap, Headphones, HelpCircle, Mic2, Music2, Target, Usb, Users, X } from 'lucide-react'
import { useAcademy } from './academy/academy'
import { levelById } from './academy/levels'
import { CareerPanel, CoachBar, LevelResultModal } from './components/Career'
import { useProfile } from './profile'
import { useEffect } from 'react'
import { Logo } from './components/Brand'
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
  gigs: 'Bolos libres',
  career: 'Carrera',
}

function enter() {
  start()
  startLoop()
  if (useMidi.getState().supported) enableMidi()
  // la primera vez, directo al primer nivel
  if (!Object.keys(useProfile.getState().career).length) useApp.setState({ panel: 'career' })
}

function Splash() {
  const midiSupported = useMidi((s) => s.supported)
  const google = useGoogle()
  useEffect(() => preloadGoogle(), [])
  return (
    <div className="splash">
      <div className="splash-glow" aria-hidden />
      <div className="splash-card">
        <Logo big />
        <h1 className="tagline">Pincha delante de un público que siente tu mezcla.</h1>
        <div className="pillars">
          <div>
            <Activity size={20} className="pi-a" />
            <b>Beat match</b>
            <span>El público nota al milisegundo si tus platos están cuadrados.</span>
          </div>
          <div>
            <Music2 size={20} className="pi-b" />
            <b>Vibe match</b>
            <span>Tonalidad, tempo y energía: elige la pista que la sala necesita.</span>
          </div>
          <div>
            <Users size={20} className="pi-c" />
            <b>La pista</b>
            <span>La gente entra, salta y levanta las manos… o se va a la barra.</span>
          </div>
        </div>
        <ul className="splash-list">
          <li><Usb size={16} /> Funciona con <b>cualquier controladora MIDI</b>: se configura sola o con un asistente</li>
          <li><Cloud size={16} /> Música de práctica incluida: entra y pincha ya. También tus archivos o tu Drive</li>
          <li><Mic2 size={16} /> <b>Modo carrera de 40 niveles</b>: del primer play a cerrar un club, midiendo cada mezcla</li>
        </ul>
        <div className="splash-actions">
          {google.configured && !google.user && (
            <button className="btn-google big" onClick={async () => { enter(); await connectGoogle() }}>
              <GoogleG /> Continuar con Google
            </button>
          )}
          <button className="primary big" onClick={enter}>
            {google.configured && !google.user ? 'Entrar sin cuenta' : 'Entrar en la cabina'}
            <ArrowRight size={18} />
          </button>
        </div>
        {!midiSupported && <p className="muted small">Para usar tu controladora, abre Vibematch en Chrome o Edge de escritorio.</p>}
      </div>
    </div>
  )
}

function GoogleG() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  )
}

function TopBar() {
  const recording = useApp((s) => s.recording)
  const panel = useApp((s) => s.panel)
  const training = useApp((s) => s.training)
  const running = useCrowd((s) => s.running)
  const run = useAcademy((s) => s.run)
  const user = useGoogle((s) => s.user)
  const midi = useMidi()
  const open = (p: Panel) => useApp.setState({ panel: panel === p ? null : p })
  const trainingOn = training.hideBpm || training.hidePhase || training.noSync
  return (
    <header className="topbar">
      <Logo />
      <LevelBadge />
      <nav className="top-actions">
        <button className={`top-btn ${run || running ? 'live' : 'cta'}`} onClick={() => open('career')}>
          <GraduationCap size={16} /> {run ? `Nivel ${levelById(run.levelId)!.chapter}-${levelById(run.levelId)!.n}` : running ? 'En directo' : 'Carrera'}
        </button>
        <button className={`top-btn ${midi.inputs.length ? 'ok' : ''}`} onClick={() => open('midi')} title={midi.inputs.join(', ')}>
          <span className={`dot ${midi.inputs.length ? 'on' : ''} ${midi.activity % 2 ? 'blink' : ''}`} />
          {midi.inputs.length ? (midi.inputs.length > 1 ? `${midi.inputs.length} controladoras` : midi.inputs[0]) : 'Controladora'}
        </button>
        <button className="top-btn icon-only" onClick={() => open('audio')} title="Audio y cascos"><Headphones size={17} /></button>
        <button className={`top-btn icon-only ${trainingOn ? 'ok' : ''}`} onClick={() => open('training')} title="Entrenamiento"><Target size={17} /></button>
        <button className={`top-btn rec ${recording ? 'on' : ''}`} onClick={ctl.toggleRecording} title="Graba lo que sale por el master">
          <Circle size={10} fill="currentColor" /> {recording ? 'Grabando' : 'Rec'}
        </button>
        {user?.picture && <img className="avatar" src={user.picture} alt={user.name} title={user.email} referrerPolicy="no-referrer" />}
        <button className="top-btn icon-only" onClick={() => open('help')} title="Ayuda"><HelpCircle size={17} /></button>
      </nav>
    </header>
  )
}

export default function App() {
  const started = useApp((s) => s.started)
  const panel = useApp((s) => s.panel)
  const t = useApp((s) => s.toast)
  const report = useCrowd((s) => s.report)
  const levelResult = useAcademy((s) => s.result)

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
      <CoachBar />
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
              <button className="x" onClick={() => useApp.setState({ panel: null })} aria-label="Cerrar"><X size={20} /></button>
            </div>
            {panel === 'midi' && <MidiPanel />}
            {panel === 'audio' && <AudioPanel />}
            {panel === 'training' && <TrainingPanel />}
            {panel === 'help' && <HelpPanel />}
            {panel === 'gigs' && <GigsPanel />}
            {panel === 'career' && <CareerPanel />}
          </div>
        </div>
      )}
      {report && !levelResult && <ReportModal report={report} />}
      <LevelResultModal />
      {t && <div className={`toast ${t.kind}`}>{t.text}</div>}
    </div>
  )
}
