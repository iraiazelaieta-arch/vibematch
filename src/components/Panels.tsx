import { useEffect, useState } from 'react'
import { getEngine } from '../audio/engine'
import { ctl } from '../controller'
import { useApp } from '../store'
import { training, useTraining } from '../training'

export function AudioPanel() {
  const s = useApp()
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const canSink = 'setSinkId' in AudioContext.prototype
  const maxCh = getEngine().maxChannels

  const refreshDevices = async () => {
    const list = await navigator.mediaDevices?.enumerateDevices?.()
    setDevices((list || []).filter((d) => d.kind === 'audiooutput'))
  }
  useEffect(() => {
    refreshDevices()
  }, [])
  const noLabels = devices.length > 0 && devices.every((d) => !d.label)

  return (
    <div className="panel-body">
      <h4>Salida de audio</h4>
      {canSink ? (
        <>
          <select value={s.outputDeviceId} onChange={(e) => ctl.setOutputDevice(e.target.value)}>
            <option value="">Predeterminada del sistema</option>
            {devices.filter((d) => d.deviceId !== 'default').map((d, i) => (
              <option key={d.deviceId} value={d.deviceId}>{d.label || `Salida ${i + 1}`}</option>
            ))}
          </select>
          {noLabels && (
            <button
              className="link"
              onClick={async () => {
                // Chrome solo muestra los nombres tras conceder un permiso de audio
                try {
                  const st = await navigator.mediaDevices.getUserMedia({ audio: true })
                  st.getTracks().forEach((t) => t.stop())
                } catch { /* sin permiso */ }
                refreshDevices()
              }}
            >Mostrar nombres de los dispositivos</button>
          )}
        </>
      ) : (
        <p className="muted">Tu navegador no deja elegir la salida: usa Chrome o Edge, o cámbiala en el sistema.</p>
      )}
      <p className="muted small">Canales disponibles en esta salida: {maxCh}</p>

      <h4>Cascos / pre-escucha</h4>
      <label className="radio">
        <input type="radio" checked={s.outputMode === 'stereo'} onChange={() => ctl.setOutputMode('stereo')} />
        <span><b>Solo master (estéreo)</b> — sin pre-escucha por cascos.</span>
      </label>
      <label className="radio">
        <input type="radio" checked={s.outputMode === 'quad'} disabled={maxCh < 4} onChange={() => ctl.setOutputMode('quad')} />
        <span><b>4 canales</b> — master por salidas 1-2 y cascos por 3-4. Es lo que usan casi todas las controladoras con tarjeta de sonido (DDJ, Mixtrack, Inpulse, Traktor S2/S4…). {maxCh < 4 && <em>(Esta salida solo tiene {maxCh} canales: elige la tarjeta de la controladora arriba.)</em>}</span>
      </label>
      <label className="radio">
        <input type="radio" checked={s.outputMode === 'split'} onChange={() => ctl.setOutputMode('split')} />
        <span><b>Cascos divididos</b> — con unos cascos normales: oído izquierdo = cue, derecho = master (en mono). Ideal para practicar sin controladora.</span>
      </label>
      <p className="muted small">Pulsa <b>Cue</b> en un canal para escucharlo en los cascos. El knob <b>CUE/MST</b> mezcla cue y master.</p>
    </div>
  )
}

export function TrainingPanel() {
  const t = useApp((s) => s.training)
  const st = useTraining()
  const [result, setResult] = useState<ReturnType<typeof training.finishChallenge>>(null)
  const set = (patch: Partial<typeof t>) => useApp.setState({ training: { ...t, ...patch } })
  const grade = (ms: number) => (ms < 10 ? 'Nivel club' : ms < 20 ? 'Muy bien' : ms < 40 ? 'Se oye algún flam' : 'Se nota el tren descarrilando')

  return (
    <div className="panel-body training">
      <h4>Ayudas visuales</h4>
      <label className="check"><input type="checkbox" checked={t.hideBpm} onChange={(e) => set({ hideBpm: e.target.checked })} /> Ocultar BPM y % de tempo</label>
      <label className="check"><input type="checkbox" checked={t.hidePhase} onChange={(e) => set({ hidePhase: e.target.checked })} /> Ocultar medidor de fase</label>
      <label className="check"><input type="checkbox" checked={t.noSync} onChange={(e) => set({ noSync: e.target.checked })} /> Desactivar SYNC</label>
      <p className="muted small">Quitando ayudas entrenas el oído: así mezclarás en cualquier equipo, con o sin pantalla.</p>

      <h4>Reto de beatmatching</h4>
      {!st.challenge ? (
        <>
          <p className="small">Carga una pista en cada plato y pon A sonando. El reto desajusta el tempo de B y oculta todo: cuádralo de oído con el fader de tempo y el jog, súbelo al master y pulsa <b>Evaluar</b>.</p>
          <button className="primary" onClick={() => { setResult(null); training.startChallenge() }}>Empezar reto</button>
        </>
      ) : (
        <>
          <p className="small">Reto en marcha… Cuando creas que está clavado, deja ambos sonando unos segundos y evalúa.</p>
          <button className="primary" onClick={() => setResult(training.finishChallenge())}>Evaluar</button>
        </>
      )}
      {result && (
        <div className="result">
          <div><b>Diferencia de tempo:</b> {result.bpmDiff >= 0 ? '+' : ''}{result.bpmDiff.toFixed(2)} BPM <span className={Math.abs(result.bpmDiff) < 0.05 ? 'good' : Math.abs(result.bpmDiff) < 0.2 ? 'mid' : 'bad'}>{Math.abs(result.bpmDiff) < 0.05 ? 'clavado' : Math.abs(result.bpmDiff) < 0.2 ? 'casi' : 'desajustado'}</span></div>
          <div><b>Desfase medio reciente:</b> {result.phaseMs.toFixed(0)} ms — {grade(result.phaseMs)}</div>
          <div><b>Tiempo en fase:</b> {result.inPhasePct.toFixed(0)} %</div>
          <div><b>Tiempo:</b> {result.seconds.toFixed(0)} s</div>
        </div>
      )}

      <h4>Estadísticas de la sesión</h4>
      <div className="stats">
        <div><span>{st.overlapSec.toFixed(0)} s</span>con los dos platos sonando</div>
        <div><span>{st.avgPhaseMs.toFixed(0)} ms</span>desfase medio</div>
        <div><span>{st.inPhasePct.toFixed(0)} %</span>del tiempo en fase (&lt;15 ms)</div>
        <div><span>{st.avgBpmDiff.toFixed(2)}</span>Δ BPM medio</div>
        <div><span>{st.transitions}</span>transiciones</div>
      </div>
      <button onClick={training.reset}>Reiniciar estadísticas</button>
    </div>
  )
}

export function HelpPanel() {
  return (
    <div className="panel-body help">
      <h4>Atajos de teclado</h4>
      <table>
        <tbody>
          <tr><th></th><th>Plato A</th><th>Plato B</th></tr>
          <tr><td>Play / pausa</td><td><kbd>Q</kbd></td><td><kbd>P</kbd></td></tr>
          <tr><td>Cue (mantener)</td><td><kbd>W</kbd></td><td><kbd>O</kbd></td></tr>
          <tr><td>Sync</td><td><kbd>E</kbd></td><td><kbd>I</kbd></td></tr>
          <tr><td>Hot cues</td><td><kbd>1</kbd>–<kbd>4</kbd></td><td><kbd>7</kbd>–<kbd>0</kbd></td></tr>
          <tr><td>Nudge −/+</td><td><kbd>A</kbd> <kbd>S</kbd></td><td><kbd>K</kbd> <kbd>L</kbd></td></tr>
          <tr><td>Tempo −/+ (0,02 %)</td><td><kbd>Z</kbd> <kbd>X</kbd></td><td><kbd>N</kbd> <kbd>M</kbd></td></tr>
          <tr><td>Loop 4 beats</td><td><kbd>R</kbd></td><td><kbd>U</kbd></td></tr>
          <tr><td>Crossfader</td><td colSpan={2}><kbd>←</kbd> <kbd>→</kbd> (<kbd>↓</kbd> centro)</td></tr>
        </tbody>
      </table>
      <h4>Cómo practicar</h4>
      <ol>
        <li><b>Beatmatching a oído:</b> activa “Ocultar BPM” y “Desactivar SYNC”. Escucha B en los cascos (botón Cue), lánzalo en el primer beat de un compás y ajusta tempo hasta que los bombos no “galopen”.</li>
        <li><b>Gain staging:</b> ajusta GAIN para que ambos canales marquen parecido (zona verde/amarilla, nunca rojo).</li>
        <li><b>Transiciones con EQ:</b> nunca dos graves a la vez: quita LOW del que entra y haz el cambio de graves en el inicio de una frase (cada 16/32 beats).</li>
        <li><b>Graba tu mezcla</b> (● REC) y escúchala luego: es la forma más rápida de mejorar.</li>
      </ol>
    </div>
  )
}
