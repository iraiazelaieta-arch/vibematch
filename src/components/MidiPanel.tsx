import { useEffect, useMemo, useRef } from 'react'
import { ACTIONS } from '../midi/actions'
import { autoConfigure, findControllerMapping, clearMappings, describe, enableMidi, exportMappings, importMappingFile, removeMapping, startLearn, updateMapping, useMidi, type MapMode } from '../midi/midi'
import { toast } from '../store'

const MODE_LABEL: Record<MapMode, string> = {
  button: 'Botón',
  abs: 'Absoluto',
  rel64: 'Relativo (64)',
  rel2c: 'Relativo (±)',
}

export function MidiPanel() {
  const m = useMidi()
  const fileRef = useRef<HTMLInputElement>(null)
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

  return (
    <div className="panel-body midi-panel">
      <div className="midi-top">
        <div>
          {!m.supported ? (
            <p className="error">Tu navegador no soporta Web MIDI. Usa Chrome o Edge (en escritorio).</p>
          ) : !m.enabled ? (
            <button className="primary" onClick={enableMidi}>Activar MIDI</button>
          ) : m.inputs.length ? (
            <p>🎛️ Conectado: <b>{m.inputs.join(', ')}</b></p>
          ) : (
            <p className="muted">MIDI activo, pero no se detecta ninguna controladora. Conéctala por USB (no hace falta reiniciar).</p>
          )}
          {m.error && <p className="error">{m.error}</p>}
          {m.autoMapped && m.mappings.length > 0 && <p className="small">✨ Mapeo automático: <b>{m.autoMapped}</b> (de la comunidad Mixxx). Prueba los controles y ajusta con “Aprender” lo que falte.</p>}
          {m.inputs.length > 0 && (
            <button
              className="small"
              onClick={async () => {
                const name = m.inputs[0]
                if (!findControllerMapping(name)) return toast(`No encuentro un mapeo para "${name}". Usa Aprender o importa un archivo.`, 'error')
                const r = await autoConfigure(name).catch(() => null)
                toast(r ? `Mapeo "${r.file}" cargado (${r.count} controles)` : 'No se pudo descargar el mapeo', r ? 'info' : 'error')
              }}
            >✨ Configurar automáticamente</button>
          )}
        </div>
        <div className="midi-actions">
          <button onClick={() => fileRef.current?.click()} title="Importa un mapeo de Vibematch (.json) o de Mixxx (.midi.xml)">Importar…</button>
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
                toast(`Importados ${n} controles. Revisa jog y tempo por si hay que invertirlos.`)
              } catch (err) {
                toast(err instanceof Error ? err.message : 'No se pudo importar', 'error')
              }
              e.target.value = ''
            }}
          />
          <button onClick={exportMappings} disabled={!m.mappings.length}>Exportar</button>
          <button onClick={() => confirm('¿Borrar todo el mapeo?') && clearMappings()} disabled={!m.mappings.length}>Borrar todo</button>
        </div>
      </div>

      <details className="howto">
        <summary>¿Cómo conecto mi controladora?</summary>
        <ol>
          <li>Conecta la controladora por USB y pulsa <b>Activar MIDI</b> (Chrome te pedirá permiso). Si es una controladora conocida, Vibematch busca su mapeo y la configura sola.</li>
          <li><b>Opción rápida:</b> descarga el mapeo de tu controladora de Mixxx (github.com/mixxxdj/mixxx → <code>res/controllers</code>, el archivo <code>.midi.xml</code>) e impórtalo aquí.</li>
          <li><b>Opción manual (MIDI Learn):</b> pulsa <b>Aprender</b> en una acción y mueve/pulsa el control de tu controladora. Puedes asignar varios controles a la misma acción.</li>
          <li>Si un fader va al revés, marca <b>Invertir</b>. Si el jog va raro, prueba otro modo relativo.</li>
          <li>Para oír los cascos por la controladora, ve a <b>Audio</b> y elige su tarjeta con modo <b>4 canales</b>.</li>
        </ol>
      </details>

      {m.enabled && (
        <div className="monitor">
          <span className="muted">Monitor MIDI:</span> {m.monitor[0] || '— mueve un control —'}
        </div>
      )}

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
                      <span key={mp.id} className="chip">
                        {describe(mp)}
                        <select value={mp.mode} onChange={(e) => updateMapping(mp.id, { mode: e.target.value as MapMode })}>
                          {(Object.keys(MODE_LABEL) as MapMode[]).map((k) => (
                            <option key={k} value={k}>{MODE_LABEL[k]}</option>
                          ))}
                        </select>
                        <label title="Invertir">
                          <input type="checkbox" checked={!!mp.invert} onChange={(e) => updateMapping(mp.id, { invert: e.target.checked || undefined })} />⇅
                        </label>
                        <button className="x" onClick={() => removeMapping(mp.id)} title="Quitar">×</button>
                      </span>
                    ))}
                  </div>
                  <button className={`learn ${learning ? 'on' : ''}`} disabled={!m.enabled} onClick={() => startLearn(learning ? null : a.id)}>
                    {learning ? 'Mueve un control… (Esc)' : 'Aprender'}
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
