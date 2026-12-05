import { Gauge, Lock, Share2, Timer, Users, Zap } from 'lucide-react'
import { GIG_ICONS } from './Brand'
import { finishGig, startGig, useCrowd } from '../crowd/crowd'
import { GIGS, levelOf } from '../crowd/gigs'
import { useProfile, type SetReport } from '../profile'
import { useApp } from '../store'

export function LevelBadge() {
  const xp = useProfile((s) => s.xp)
  const lv = levelOf(xp)
  return (
    <div className="level" title={`${xp} XP${lv.next ? ` · siguiente nivel a ${lv.next} XP` : ''}`}>
      <span className="lv-num">Nv {lv.index + 1}</span>
      <span className="lv-title">{lv.title}</span>
      <div className="lv-bar"><div style={{ width: `${lv.progress * 100}%` }} /></div>
    </div>
  )
}

export function GigsPanel({ embedded = false }: { embedded?: boolean }) {
  const { running, gig } = useCrowd()
  const profile = useProfile()
  const lv = levelOf(profile.xp)
  return (
    <div className={embedded ? 'gigs' : 'panel-body gigs'}>
      {running && (
        <div className="result">
          Estás pinchando en <b>{gig.name}</b>.{' '}
          <button className="primary small" onClick={() => { finishGig(); useApp.setState({ panel: null }) }}>Terminar set y ver informe</button>
        </div>
      )}
      <p className="muted small">Sets libres, sin objetivos: elige sala y pincha lo que quieras. Las salas se desbloquean al subir de rango.</p>
      <div className="gig-cards">
        {GIGS.map((g) => {
          const locked = lv.index < g.minLevel
          return (
            <div key={g.id} className={`gig-card ${locked ? 'locked' : ''}`}>
              <div className={`gig-emoji gig-${g.id}`}><GigIcon icon={g.icon} /></div>
              <div className="gig-info">
                <div className="gig-title">{g.name} <span className="muted">· {g.slot}</span></div>
                <p>{g.description}</p>
                <div className="gig-meta">
                  {g.id !== 'free' && <span><Gauge size={12} /> {g.bpm[0]}–{g.bpm[1]} BPM</span>}
                  <span><Zap size={12} /> energía {g.energy[0]} → {g.energy[1]}</span>
                  <span><Users size={12} /> {g.capacity}</span>
                  {g.minutes && <span><Timer size={12} /> {g.minutes} min</span>}
                </div>
              </div>
              <button
                className="primary"
                disabled={locked}
                onClick={() => { startGig(g); useApp.setState({ panel: null }) }}
              >{locked ? <><Lock size={14} /> Rango {g.minLevel + 1}</> : 'Pinchar'}</button>
            </div>
          )
        })}
      </div>

      <h4>Tus sets</h4>
      {!profile.history.length && <p className="muted small">Aún no has terminado ningún set.</p>}
      {profile.history.slice(0, 8).map((r) => (
        <div key={r.id} className="history-row" onClick={() => useCrowd.setState({ report: r })}>
          <span>{'★'.repeat(r.stars)}{'☆'.repeat(5 - r.stars)}</span>
          <span>{r.gigName}</span>
          <span className="muted">{new Date(r.date).toLocaleDateString('es')}</span>
          <b>{r.score.toLocaleString('es')}</b>
        </div>
      ))}
    </div>
  )
}

function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null
  const w = 520, h = 80
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${h - (v / 100) * h}`).join(' ')
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="spark" preserveAspectRatio="none">
      <polyline points={`0,${h} ${pts} ${w},${h}`} fill="rgba(200,255,46,0.12)" stroke="none" />
      <polyline points={pts} fill="none" stroke="var(--a)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

export function ReportModal({ report }: { report: SetReport }) {
  const close = () => useCrowd.setState({ report: null })
  const share = async () => {
    const text = `Acabo de pinchar en "${report.gigName}" en Vibematch: ${'★'.repeat(report.stars)} · ${report.score.toLocaleString('es')} puntos · ${report.peakCrowd}/${report.capacity} personas bailando.`
    try {
      if (navigator.share) await navigator.share({ text, url: location.origin })
      else { await navigator.clipboard.writeText(`${text} ${location.origin}`); alert('Copiado al portapapeles') }
    } catch { /* cancelado */ }
  }
  return (
    <div className="panel-backdrop center" onClick={close}>
      <div className="report" onClick={(e) => e.stopPropagation()}>
        <div className="report-head">
          <div>
            <div className="muted small">INFORME DEL SET</div>
            <h2>{report.gigName}</h2>
          </div>
          <div className="stars">{'★'.repeat(report.stars)}<span>{'☆'.repeat(5 - report.stars)}</span></div>
        </div>
        <div className="report-stats">
          <div><span>{report.score.toLocaleString('es')}</span>puntos</div>
          <div><span>+{report.xp}</span>XP</div>
          <div><span>{report.avgHype}</span>hype medio</div>
          <div><span>{report.peakCrowd}/{report.capacity}</span>pico de público</div>
          <div><span>{report.transitions.length}</span>transiciones</div>
          <div><span>{report.trainwrecks}</span>trenes descarrilados</div>
        </div>
        <div className="muted small">Hype durante el set</div>
        <Sparkline values={report.hypeTimeline} />
        {report.transitions.length > 0 && (
          <>
            <h4>Transiciones</h4>
            <div className="trans-list">
              {report.transitions.map((t, i) => (
                <div key={i} className="trans-row">
                  <span>{t.from}→{t.to}</span>
                  <b className={t.score >= 75 ? 'good' : t.score >= 55 ? 'mid' : 'bad'}>{t.grade}</b>
                  <span>Beat {t.beatmatch}</span>
                  <span>Vibe {t.vibe}</span>
                  <span className="muted">{t.notes.join(' · ')}</span>
                </div>
              ))}
            </div>
          </>
        )}
        <h4>Para tu próximo set</h4>
        <ul className="tips">{report.tips.map((t, i) => <li key={i}>{t}</li>)}</ul>
        <div className="report-actions">
          <button onClick={share}><Share2 size={15} /> Compartir</button>
          <button className="primary" onClick={close}>Seguir pinchando</button>
        </div>
      </div>
    </div>
  )
}

function GigIcon({ icon }: { icon: keyof typeof GIG_ICONS }) {
  const I = GIG_ICONS[icon]
  return <I size={24} />
}
