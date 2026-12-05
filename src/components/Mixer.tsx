import { Headphones } from 'lucide-react'
import type { DeckId } from '../audio/deck'
import { getEngine } from '../audio/engine'
import { ctl } from '../controller'
import { useApp } from '../store'
import { Fader } from './Fader'
import { Knob } from './Knob'
import { Meter } from './Meter'

const dbFmt = (v: number) => (v <= -0.98 ? 'KILL' : `${v < 0 ? (v * 26).toFixed(1) : '+' + (v * 6).toFixed(1)} dB`)

function Channel({ id }: { id: DeckId }) {
  const ds = useApp((s) => s.decks[id])
  const color = id === 'A' ? 'var(--deck-a)' : 'var(--deck-b)'
  const kill = (band: 'low' | 'mid' | 'high') => ctl.setEq(id, band, ds.eq[band] <= -0.98 ? 0 : -1)
  return (
    <div className={`channel ch-${id}`}>
      <Knob label="GAIN" value={ds.trim} onChange={(v) => ctl.setTrim(id, v)} color={color} format={(v) => `${(v * 12).toFixed(1)} dB`} />
      <Knob label="HI" value={ds.eq.high} onChange={(v) => ctl.setEq(id, 'high', v)} color={color} format={dbFmt} />
      <Knob label="MID" value={ds.eq.mid} onChange={(v) => ctl.setEq(id, 'mid', v)} color={color} format={dbFmt} />
      <Knob label="LOW" value={ds.eq.low} onChange={(v) => ctl.setEq(id, 'low', v)} color={color} format={dbFmt} />
      <div className="kills">
        {(['high', 'mid', 'low'] as const).map((b) => (
          <button key={b} className={ds.eq[b] <= -0.98 ? 'on' : ''} onClick={() => kill(b)} title={`Kill ${b}`}>
            {b[0].toUpperCase()}
          </button>
        ))}
      </div>
      <Knob label="FILTER" value={ds.filter} onChange={(v) => ctl.setFilter(id, v)} color="#c9a7ff" format={(v) => (Math.abs(v) < 0.03 ? 'OFF' : v < 0 ? 'LPF' : 'HPF')} />
      <button className={`btn-pfl ${ds.pfl ? 'on' : ''}`} onClick={() => ctl.togglePfl(id)} title="Escuchar este canal por los cascos"><Headphones size={14} /> Cue</button>
      <div className="fader-row">
        <Meter analyser={getEngine().decks[id].meter} height={130} />
        <Fader vertical className="channel-fader" value={1 - ds.volume} onChange={(v) => ctl.setVolume(id, 1 - v)} title={`Volumen canal ${id}`} />
      </div>
    </div>
  )
}

export function Mixer() {
  const s = useApp()
  return (
    <section className="mixer">
      <div className="mixer-channels">
        <Channel id="A" />
        <div className="mixer-master">
          <Knob label="MASTER" value={s.master} min={0} max={1} defaultValue={0.8} bipolar={false} onChange={ctl.setMaster} color="#fff" />
          <Meter analyser={getEngine().masterMeter} height={110} />
          <Knob label="CUE/MST" value={s.cueMix} min={0} max={1} defaultValue={0} bipolar={false} onChange={ctl.setCueMix} color="var(--warn)" format={(v) => (v < 0.05 ? 'solo cue' : v > 0.95 ? 'solo master' : 'mezcla')} />
          <Knob label="CASCOS" value={s.hpVol} min={0} max={1} defaultValue={0.8} bipolar={false} onChange={ctl.setHpVol} color="var(--warn)" />
          {s.outputMode === 'stereo' && (s.decks.A.pfl || s.decks.B.pfl) && (
            <button className="hint" onClick={() => useApp.setState({ panel: 'audio' })}>Configurar cascos</button>
          )}
        </div>
        <Channel id="B" />
      </div>
      <div className="xfader">
        <span>A</span>
        <Fader className="crossfader" value={s.crossfader} onChange={ctl.setCrossfader} defaultValue={0.5} title="Crossfader (doble clic = centro)" />
        <span>B</span>
        <select value={s.xfCurve} onChange={(e) => ctl.setXfCurve(e.target.value as 'smooth' | 'cut')} title="Curva del crossfader">
          <option value="smooth">Suave</option>
          <option value="cut">Corte</option>
        </select>
      </div>
    </section>
  )
}
