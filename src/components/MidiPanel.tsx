import { ArrowUpDown, CheckCircle2, CircleDashed, Download, Sparkles, Trash2, Upload, Usb, Wand2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ACTIONS, ACTION_BY_ID } from '../midi/actions'
import {
  autoConfigure,
  clearDevice,
  clearMappings,
  describe,
  enableMidi,
  exportMappings,
  findControllerMapping,
  importMappingFile,
  removeMapping,
  startLearn,
  updateMapping,
  useMidi,
  type MapMode,
} from '../midi/midi'
import { toast } from '../store'

const MODE_LABEL: Record<MapMode, string> = {
  button: 'Botón',
  abs: 'Absoluto',
  rel64: 'Relativo (64)',
  rel2c: 'Relativo (±)',
}

/** Pasos del asistente: lo imprescindible para pinchar con cualquier controladora. */
const WIZARD: { id: string; hint: string }[] = [
  { id: 'A.play', hint: 'Pulsa PLAY del plato izquierdo' },
  { id: 'A.cue', hint: 'Pulsa CUE del plato izquierdo' },
  { id: 'A.jog', hint: 'Gira el jog (la rueda grande) izquierdo' },
  { id: 'A.tempo', hint: 'Mueve el fader de TEMPO izquierdo de arriba a abajo' },
  { id: 'A.sync', hint: 'Pulsa SYNC del plato izquierdo' },
  { id: 'B.play', hint: 'Pulsa PLAY del plato derecho' },
  { id: 'B.cue', hint: 'Pulsa CUE del plato derecho' },
  { id: 'B.jog', hint: 'Gira el jog derecho' },
  { id: 'B.tempo', hint: 'Mueve el fader de TEMPO derecho' },
  { id: 'B.sync', hint: 'Pulsa SYNC del plato derecho' },
  { id: 'A.volume', hint: 'Mueve el fader de canal izquierdo' },
  { id: 'B.volume', hint: 'Mueve el fader de canal derecho' },
  { id: 'crossfader', hint: 'Mueve el crossfader de lado a lado' },
  { id: 'A.eqHigh', hint: 'Gira el EQ de agudos (HI) del canal izquierdo' },
  { id: 'A.eqMid', hint: 'Gira el EQ de medios (MID) del canal izquierdo' },
  { id: 'A.eqLow', hint: 'Gira el EQ de graves (LOW) del canal izquierdo' },
  { id: 'B.eqHigh', hint: 'Gira el EQ de agudos (HI) del canal derecho' },
  { id: 'B.eqMid', hint: 'Gira el EQ de medios (MID) del canal derecho' },
  { id: 'B.eqLow', hint: 'Gira el EQ de graves (LOW) del canal derecho' },
  { id: 'A.filter', hint: 'Gira el FILTRO del canal izquierdo (si tiene)' },
  { id: 'B.filter', hint: 'Gira el FILTRO del canal derecho (si tiene)' },
  { id: 'A.pfl', hint: 'Pulsa el botón de cascos (CUE/PFL) del canal izquierdo' },
  { id: 'B.pfl', hint: 'Pulsa el botón de cascos (CUE/PFL) del canal derecho' },
  { id: 'A.hotcue1', hint: 'Pulsa el primer pad del plato izquierdo (hot cue 1)' },
  { id: 'B.hotcue1', hint: 'Pulsa el primer pad del plato derecho (hot cue 1)' },
  { id: 'browse', hint: 'Gira el selector de la biblioteca (BROWSE)' },
  { id: 'A.load', hint: 'Pulsa LOAD del plato izquierdo' },
  { id: 'B.load', hint: 'Pulsa LOAD del plato derecho' },
]

function Wizard({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState(0)
  const mappings = useMidi((s) => s.mappings)
  const learning = useMidi((s) => s.learning)
  const before = useRef(0)
  const cur = WIZARD[step]

  useEffect(() => {
    if (!cur) return
    before.current = useMidi.getState().mappings.filter((m) => m.action === cur.id).length
    startLearn(cur.id)
  }, [step, cur])

  // cuando se aprende el control, pasamos solos al siguiente
  useEffect(() => {
    if (!cur || learning) return
    if (mappings.filter((m) => m.action === cur.id).length > before.current) {
      const t = setTimeout(() => setStep((s) => s + 1), 350)
      return () => clearTimeout(t)
    }
  }, [mappings, learning, cur])

  if (!cur) {
    return (
      <div className="wizard done">
        <CheckCircle2 size={28} className="good" />
        <div>
          <b>¡Controladora lista!</b>
          <p className="muted small">Puedes afinar cualquier control abajo o volver a lanzar el asistente cuando quieras.</p>
        </div>
        <button className="primary" onClick={onClose}>Hecho</button>
      </div>
    )
  }
  return (
    <div className="wizard">
      <div className="wizard-top">
        <span className="muted small">Paso {step + 1} de {WIZARD.length} · {ACTION_BY_ID.get(cur.id)?.label}</span>
        <button className="x" onClick={() => { startLearn(null); onClose() }} aria-label="Cerrar asistente"><X size={18} /></button>
      </div>
      <div className="wizard-hint"><span className="pulse-dot" /> {cur.hint}</div>
      <div className="wizard-bar"><div style={{ width: `${(step / WIZARD.length) * 100}%` }} /></div>
      <div className="wizard-actions">
        <button onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}>Atrás</button>
        <button onClick={() => setStep((s) => s + 1)}>Mi controladora no lo tiene</button>
      </div>
    </div>
  )
}

export function MidiPanel() {
  const m = useMidi()
  const fileRef = useRef<HTMLInputElement>(null)
  const [wizard, setWizard] = useState(false)
  const groups = useMemo(() => {
    const out = new Map<string, typeof ACTIONS>()
    for (const a of ACTIONS) out.set(a.group, [...(out.get(a.group) || []), a])
    return [...out]
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && startLearn(null)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      startLearn(null)
    }
  }, [])

  const countFor = (dev: string) => m.mappings.filter((x) => x.device === dev || !x.device).length

  return (
    <div className="panel-body midi-panel">
      {!m.supported ? (
        <p className="error">Tu navegador no soporta Web MIDI. Usa Chrome o Edge de escritorio.</p>
      ) : !m.enabled ? (
        <div className="midi-empty">
          <Usb size={28} />
          <p>Conecta tu controladora por USB y activa MIDI. Vale cualquier controladora MIDI: Pioneer, Numark, Hercules, Denon, Reloop, Native Instruments, Behringer, Akai…</p>
          <button className="primary" onClick={enableMidi}>Activar MIDI</button>
        </div>
      ) : (
        <div className="devices">
          {m.inputs.length === 0 && <p className="muted">MIDI activo. Conecta tu controladora por USB: aparecerá aquí sola, sin recargar.</p>}
          {m.inputs.map((dev) => {
            const n = countFor(dev)
            const known = findControllerMapping(dev)
            return (
              <div key={dev} className="device">
                <div className="device-name">
                  {n ? <CheckCircle2 size={18} className="good" /> : <CircleDashed size={18} className="muted" />}
                  <div>
                    <b>{dev}</b>
                    <div className="muted small">{n ? `${n} controles asignados` : 'Sin configurar'}</div>
                  </div>
                </div>
                <div className="device-actions">
                  {known && (
                    <button
                      className="small"
                      onClick={async () => {
                        const r = await autoConfigure(dev).catch(() => null)
                        toast(r ? `Mapeo "${r.file}" cargado (${r.count} controles)` : 'No se pudo descargar el mapeo', r ? 'info' : 'error')
                      }}
                    ><Sparkles size={14} /> Automático</button>
                  )}
                  <button className="small primary" onClick={() => setWizard(true)}><Wand2 size={14} /> Asistente</button>
                  {n > 0 && <button className="small icon-only" title="Borrar el mapeo de esta controladora" onClick={() => clearDevice(dev)}><Trash2 size={14} /></button>}
                </div>
              </div>
            )
          })}
        </div>
      )}
      {m.error && <p className="error">{m.error}</p>}

      {wizard && m.enabled && <Wizard onClose={() => setWizard(false)} />}

      {m.enabled && (
        <div className="monitor">
          <span className="muted">Señal MIDI</span> {m.monitor[0] || 'mueve cualquier control…'}
        </div>
      )}

      <details className="howto">
        <summary>¿Cómo funciona con mi controladora?</summary>
        <ol>
          <li>Si es un modelo conocido (unos 140: DDJ-400, FLX4, Mixtrack, Inpulse, Traktor…), se configura sola al conectarla.</li>
          <li>Si no, el <b>asistente</b> te pide que toques cada control uno a uno. Son 2 minutos.</li>
          <li>Puedes conectar <b>varias controladoras a la vez</b>: cada una guarda su propio mapeo.</li>
          <li>Si un fader va al revés, marca invertir. Si el jog va raro, prueba otro modo relativo.</li>
          <li>Para sacar los cascos por la tarjeta de la controladora: Audio y cascos → 4 canales.</li>
        </ol>
      </details>

      <div className="midi-tools">
        <button className="small" onClick={() => fileRef.current?.click()} title="Mapeo de Vibematch (.json) o de Mixxx (.midi.xml)"><Upload size={14} /> Importar</button>
        <input
          ref={fileRef}
          type="file"
          accept=".json,.xml"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0]
            if (!f) return
            try {
              const n = await importMappingFile(f)
              toast(`Importados ${n} controles`)
            } catch (err) {
              toast(err instanceof Error ? err.message : 'No se pudo importar', 'error')
            }
            e.target.value = ''
          }}
        />
        <button className="small" onClick={exportMappings} disabled={!m.mappings.length}><Download size={14} /> Exportar</button>
        <button className="small" onClick={() => clearMappings()} disabled={!m.mappings.length}><Trash2 size={14} /> Borrar todo</button>
      </div>

      <div className="map-groups">
        {groups.map(([group, acts]) => (
          <div key={group} className="map-group">
            <h4>{group}</h4>
            {acts.map((a) => {
              const maps = m.mappings.filter((x) => x.action === a.id)
              const learning = m.learning === a.id
              return (
                <div key={a.id} className={`map-row ${learning ? 'learning' : ''}`}>
                  <span className="map-label">{a.label}</span>
                  <div className="map-chips">
                    {maps.map((mp) => (
                      <span key={mp.id} className="chip" title={mp.device || 'Cualquier controladora'}>
                        {describe(mp)}
                        <select value={mp.mode} onChange={(e) => updateMapping(mp.id, { mode: e.target.value as MapMode })}>
                          {(Object.keys(MODE_LABEL) as MapMode[]).map((k) => (
                            <option key={k} value={k}>{MODE_LABEL[k]}</option>
                          ))}
                        </select>
                        <label title="Invertir">
                          <input type="checkbox" checked={!!mp.invert} onChange={(e) => updateMapping(mp.id, { invert: e.target.checked || undefined })} />
                          <ArrowUpDown size={12} />
                        </label>
                        <button className="x" onClick={() => removeMapping(mp.id)} aria-label="Quitar"><X size={13} /></button>
                      </span>
                    ))}
                  </div>
                  <button className={`learn ${learning ? 'on' : ''}`} disabled={!m.enabled} onClick={() => startLearn(learning ? null : a.id)}>
                    {learning ? 'Toca el control…' : 'Aprender'}
                  </button>
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}
