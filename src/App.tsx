import { useEffect } from 'react'
import { DeckPanel } from './components/DeckPanel'
import { Library } from './components/Library'
import { MidiPanel } from './components/MidiPanel'
import { Mixer } from './components/Mixer'
import { AudioPanel, HelpPanel, TrainingPanel } from './components/Panels'
import { Waveforms } from './components/Waveforms'
import { ctl, start } from './controller'
import { installKeyboard } from './keyboard'
import { enableMidi, useMidi } from './midi/midi'
import { toast, useApp, type Panel } from './store'
import { useTraining } from './training'

const PANEL_TITLE: Record<Exclude<Panel, null>, string> = {
  midi: 'Controladora MIDI',
  audio: 'Audio y cascos',
  training: 'Entrenamiento',
  help: 'Ayuda',
}

function Splash() {
  const midiSupported = useMidi((s) => s.supported)
  return (
    <div className="splash">
      <div className="splash-card">
        <div className="logo big">
          <span className="disc" /> Pintxa
        </div>
        <p>Tu cabina de práctica de DJ en el navegador.</p>
        <ul>
          <li>🎵 Mezcla tus playlists y "me gusta" de <b>SoundCloud</b> o tus archivos locales</li>
          <li>🎛️ Funciona con <b>cualquier controladora MIDI</b> (MIDI Learn o mapeos de Mixxx)</li>
          <li>🎯 Medidor de fase, retos de beatmatching a oído y grabación de tus sesiones</li>
        </ul>
        <button
          className="primary big"
          onClick={() => {
            start()
            if (midiSupported) enableMidi()
          }}
        >
          Entrar en la cabina
        </button>
        {!midiSupported && <p className="muted small">Para usar controladora, abre Pintxa en Chrome o Edge de escritorio.</p>}
      </div>
    </div>
  )
}

function TopBar() {
  const recording = useApp((s) => s.recording)
  const panel = useApp((s) => s.panel)
  const training = useApp((s) => s.training)
  const challenge = useTraining((s) => s.challenge)
  const midi = useMidi()
  const open = (p: Panel) => useApp.setState({ panel: panel === p ? null : p })
  const trainingOn = training.hideBpm || training.hidePhase || training.noSync
  return (
    <header className="topbar">
      <div className="logo">
        <span className="disc" /> Pintxa
      </div>
      <div className="top-actions">
        <button className={`top-btn ${midi.inputs.length ? 'ok' : ''}`} onClick={() => open('midi')}>
          <span className={`dot ${midi.inputs.length ? 'on' : ''} ${midi.activity % 2 ? 'blink' : ''}`} />
          {midi.inputs.length ? midi.inputs[0] : 'MIDI'}
        </button>
        <button className="top-btn" onClick={() => open('audio')}>⚙ Audio</button>
        <button className={`top-btn ${trainingOn || challenge ? 'ok' : ''}`} onClick={() => open('training')}>
          🎯 Entrenamiento{challenge ? ' (reto)' : ''}
        </button>
        <button className={`top-btn rec ${recording ? 'on' : ''}`} onClick={ctl.toggleRecording} title="Graba lo que sale por el master">
          ● {recording ? 'Grabando…' : 'REC'}
        </button>
        <button className="top-btn" onClick={() => open('help')}>?</button>
      </div>
    </header>
  )
}

export default function App() {
  const started = useApp((s) => s.started)
  const panel = useApp((s) => s.panel)
  const t = useApp((s) => s.toast)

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
          </div>
        </div>
      )}
      {t && <div className={`toast ${t.kind}`}>{t.text}</div>}
    </div>
  )
}
