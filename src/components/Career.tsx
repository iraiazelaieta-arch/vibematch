import { ArrowLeft, Check, ChevronRight, Clock, Lightbulb, Lock, Map, Play, RotateCcw, Star, Target, Trophy, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { nextLevelId, quitLevel, startLevel, useAcademy } from '../academy/academy'
import { CHAPTERS, LEVELS, isUnlocked, levelById, xpFor, type Level } from '../academy/levels'
import { levelOf } from '../crowd/gigs'
import { useProfile } from '../profile'
import { useApp } from '../store'
import { GigsPanel } from './Gigs'

export function Stars({ n, size = 14, of = 3 }: { n: number; size?: number; of?: number }) {
  return (
    <span className="stars-row" aria-label={`${n} de ${of} estrellas`}>
      {Array.from({ length: of }, (_, i) => (
        <Star key={i} size={size} className={i < n ? 'on' : ''} fill={i < n ? 'currentColor' : 'none'} />
      ))}
    </span>
  )
}

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

function starRules(l: Level): string[] {
  const { mode, par } = l.stars
  if (mode === 'time') return ['Supera el nivel', `Hazlo en menos de ${Math.round(par * 1.6)} s`, `Hazlo en menos de ${par} s`]
  if (mode === 'quality') return ['Supera el nivel', 'Sin errores: ni trenes, ni graves pisados, ni silencios', `Una transición de ${par} puntos o más`]
  return [`Termina el bolo con ${par} estrellas`, `Con ${Math.min(5, par + 1)} estrellas`, `Con ${Math.min(5, par + 2)} estrellas`]
}

function RankCard() {
  const xp = useProfile((s) => s.xp)
  const career = useProfile((s) => s.career)
  const lv = levelOf(xp)
  const total = LEVELS.reduce((a, l) => a + (career[l.id] || 0), 0)
  const done = LEVELS.filter((l) => career[l.id]).length
  return (
    <div className="rank-card">
      <div className="rank-num">{lv.index + 1}</div>
      <div className="rank-info">
        <div className="rank-title">{lv.title}</div>
        <div className="rank-bar"><div style={{ width: `${lv.progress * 100}%` }} /></div>
        <div className="muted small">{xp.toLocaleString('es')} XP{lv.next ? ` · siguiente rango a ${lv.next.toLocaleString('es')}` : ''}</div>
      </div>
      <div className="rank-stats">
        <div><b>{done}</b><span>/{LEVELS.length} niveles</span></div>
        <div><b>{total}</b><span>/{LEVELS.length * 3} <Star size={11} fill="currentColor" /></span></div>
      </div>
    </div>
  )
}

function LevelDetail({ level }: { level: Level }) {
  const best = useProfile((s) => s.career[level.id] || 0)
  const rules = starRules(level)
  const chapter = CHAPTERS[level.chapter - 1]
  return (
    <div className="panel-body level-detail">
      <button className="back" onClick={() => useAcademy.setState({ selected: null })}><ArrowLeft size={16} /> Mapa</button>
      <div className="ld-kicker">Capítulo {level.chapter} · {chapter.title}</div>
      <h2 className="ld-title"><span>{level.chapter}-{level.n}</span> {level.title}</h2>
      <p className="ld-brief">{level.brief}</p>

      <h4>Objetivos</h4>
      <ol className="ld-objectives">
        {level.objectives.map((o, i) => <li key={i}><span>{i + 1}</span>{o.label}</li>)}
      </ol>

      <h4>Cómo hacerlo</h4>
      <ul className="ld-tips">
        {level.tips.map((t, i) => <li key={i}><Lightbulb size={14} />{t}</li>)}
      </ul>

      <h4>Estrellas</h4>
      <div className="ld-stars">
        {rules.map((r, i) => (
          <div key={i} className={i < best ? 'got' : ''}><Stars n={i + 1} size={13} of={i + 1} /> {r}</div>
        ))}
      </div>
      {level.timeLimit && <p className="muted small"><Clock size={13} /> Límite de tiempo: {fmt(level.timeLimit)}</p>}

      <div className="ld-actions">
        <span className="muted small">+{xpFor(level)} XP la primera vez · +15 por estrella</span>
        <button className="primary big" onClick={() => startLevel(level.id)}><Play size={18} fill="currentColor" /> {best ? 'Repetir nivel' : 'Empezar nivel'}</button>
      </div>
    </div>
  )
}

export function CareerPanel() {
  const career = useProfile((s) => s.career)
  const selected = useAcademy((s) => s.selected)
  const [tab, setTab] = useState<'levels' | 'gigs'>('levels')
  const sel = selected ? levelById(selected) : null
  if (sel) return <LevelDetail level={sel} />
  const nextId = LEVELS.find((l) => !career[l.id] && isUnlocked(l.id, career))?.id

  return (
    <div className="panel-body career">
      <RankCard />
      <div className="tabs">
        <button className={tab === 'levels' ? 'on' : ''} onClick={() => setTab('levels')}><Map size={15} /> Niveles</button>
        <button className={tab === 'gigs' ? 'on' : ''} onClick={() => setTab('gigs')}><Trophy size={15} /> Bolos libres</button>
      </div>
      {tab === 'gigs' ? (
        <GigsPanel embedded />
      ) : (
        <>
          {nextId && (
            <button className="continue" onClick={() => useAcademy.setState({ selected: nextId })}>
              <Target size={18} />
              <div>
                <span className="muted small">Siguiente reto</span>
                <b>{levelById(nextId)!.chapter}-{levelById(nextId)!.n} · {levelById(nextId)!.title}</b>
              </div>
              <ChevronRight size={18} />
            </button>
          )}
          {CHAPTERS.map((ch) => {
            const lv = LEVELS.filter((l) => l.chapter === ch.n)
            const got = lv.reduce((a, l) => a + (career[l.id] || 0), 0)
            const open = isUnlocked(lv[0].id, career)
            return (
              <section key={ch.n} className={`chapter ${open ? '' : 'locked'}`}>
                <div className="chapter-head">
                  <span className="ch-num">{ch.n}</span>
                  <div className="ch-text">
                    <b>{ch.title}</b>
                    <span>{ch.subtitle}</span>
                  </div>
                  <span className="ch-stars">{got}/{lv.length * 3} <Star size={12} fill="currentColor" /></span>
                </div>
                <div className="level-grid">
                  {lv.map((l) => {
                    const st = career[l.id] || 0
                    const unlocked = isUnlocked(l.id, career)
                    return (
                      <button
                        key={l.id}
                        className={`level-tile ${unlocked ? '' : 'locked'} ${st ? 'done' : ''} ${l.id === nextId ? 'next' : ''}`}
                        disabled={!unlocked}
                        onClick={() => useAcademy.setState({ selected: l.id })}
                        title={l.brief}
                      >
                        <span className="lt-n">{unlocked ? `${l.chapter}-${l.n}` : <Lock size={13} />}</span>
                        <span className="lt-title">{l.title}</span>
                        <Stars n={st} size={12} />
                      </button>
                    )
                  })}
                </div>
              </section>
            )
          })}
        </>
      )}
    </div>
  )
}

/** Barra del entrenador: el nivel en curso, sus objetivos y el progreso en vivo. */
export function CoachBar() {
  const run = useAcademy((s) => s.run)
  const [tips, setTips] = useState(true)
  useEffect(() => setTips(true), [run?.levelId])
  if (!run) return null
  const level = levelById(run.levelId)!
  const left = level.timeLimit ? Math.max(0, level.timeLimit - run.t) : null
  return (
    <div className="coach">
      <div className="coach-main">
        <div className="coach-level">
          <span className="coach-tag">Nivel {level.chapter}-{level.n}</span>
          <b>{level.title}</b>
        </div>
        <div className="coach-steps">
          {run.status === 'loading' ? (
            <div className="coach-step cur"><span className="pulse-dot" /> Preparando los platos…</div>
          ) : (
            level.objectives.map((o, i) => {
              const p = run.progress[i]
              const state = i < run.step ? 'done' : i === run.step ? 'cur' : ''
              return (
                <div key={i} className={`coach-step ${state}`}>
                  <span className="cs-icon">{i < run.step ? <Check size={13} strokeWidth={3} /> : i + 1}</span>
                  <span className="cs-label">{o.label}</span>
                  {state === 'cur' && o.target > 1 && (
                    <span className="cs-progress">
                      <span className="cs-bar"><span style={{ width: `${(p / o.target) * 100}%` }} /></span>
                      <span className="cs-val">{o.unit === 's' ? `${p.toFixed(1)}/${o.target} s` : `${Math.floor(p)}/${o.target}`}</span>
                    </span>
                  )}
                </div>
              )
            })
          )}
        </div>
        <div className="coach-side">
          <span className={`coach-time ${left != null && left < 15 ? 'bad' : ''}`}><Clock size={14} /> {fmt(left ?? run.t)}</span>
          {level.stars.mode === 'quality' && <span className="coach-mist" title="Errores (trenes, graves pisados, silencios, saturación)">{run.mistakes} err.</span>}
          <button className={`icon-only small ${tips ? 'on' : ''}`} onClick={() => setTips(!tips)} title="Consejos"><Lightbulb size={15} /></button>
          <button className="icon-only small" onClick={() => startLevel(level.id)} title="Reiniciar nivel"><RotateCcw size={15} /></button>
          <button className="icon-only small" onClick={quitLevel} title="Salir del nivel"><X size={15} /></button>
        </div>
      </div>
      {tips && (
        <div className="coach-tips">
          {level.tips.map((t, i) => <span key={i}><Lightbulb size={13} /> {t}</span>)}
        </div>
      )}
    </div>
  )
}

export function LevelResultModal() {
  const r = useAcademy((s) => s.result)
  if (!r) return null
  const level = levelById(r.levelId)!
  const next = nextLevelId(r.levelId)
  const close = () => useAcademy.setState({ result: null })
  return (
    <div className="panel-backdrop center" onClick={close}>
      <div className={`result-card ${r.won ? 'won' : 'lost'}`} onClick={(e) => e.stopPropagation()}>
        <div className="muted small rc-kicker">Nivel {level.chapter}-{level.n} · {level.title}</div>
        <h2>{r.won ? (r.stars === 3 ? '¡Perfecto!' : '¡Nivel superado!') : 'Casi…'}</h2>
        {r.won ? (
          <div className="rc-stars">
            {[0, 1, 2].map((i) => (
              <Star key={i} size={54} className={i < r.stars ? 'on' : ''} fill={i < r.stars ? 'currentColor' : 'none'} style={{ animationDelay: `${0.15 + i * 0.18}s` }} />
            ))}
          </div>
        ) : (
          <p className="rc-reason">{r.reason}</p>
        )}
        <div className="rc-stats">
          <div><span>{fmt(r.time)}</span>tiempo</div>
          {r.best > 0 && <div><span>{r.best}</span>mejor transición</div>}
          {level.stars.mode === 'quality' && <div><span>{r.mistakes}</span>errores</div>}
          {r.won && <div><span>+{r.xp}</span>XP</div>}
        </div>
        {r.won && r.stars < 3 && <p className="muted small">Para más estrellas: {starRules(level).slice(r.stars).join(' · ').toLowerCase()}.</p>}
        <div className="rc-actions">
          <button onClick={() => { close(); useApp.setState({ panel: 'career' }) }}><Map size={15} /> Mapa</button>
          <button onClick={() => startLevel(level.id)}><RotateCcw size={15} /> {r.won ? 'Repetir' : 'Reintentar'}</button>
          {r.won && next && <button className="primary" onClick={() => startLevel(next)}>Siguiente nivel <ChevronRight size={16} /></button>}
        </div>
      </div>
    </div>
  )
}
