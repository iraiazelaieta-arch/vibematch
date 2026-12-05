// Modo carrera: 40 niveles en 8 capítulos. Cada nivel enseña UNA habilidad real
// de DJ y la mide con el motor de audio (fase en ms, BPM, EQ, frases, tonalidad…).
import { harmonicMatch } from '../audio/analysis'
import type { DeckId } from '../audio/deck'
import type { AudioEngine } from '../audio/engine'
import type { ActionType } from '../controller'
import type { SetReport, TransitionResult } from '../profile'
import type { AppState, TrainingSettings } from '../store'

export interface LevelTransition extends TransitionResult {
  /** Máximo giro del filtro del plato que salía durante la mezcla (0-1). */
  maxFilterOut: number
  /** Energía de la que entra menos la de la que sale. */
  energyDelta: number
  beatjumped: boolean
}

export interface Ctx {
  dt: number
  t: number
  app: AppState
  e: AudioEngine
  aud: Record<DeckId, number>
  phase: { offsetMs: number; bpmDiff: number } | null
  actions: { type: ActionType; id: DeckId }[]
  transition: LevelTransition | null
  report: SetReport | null
  hype: number
}

export interface Objective {
  label: string
  target: number
  unit: 's' | 'n' | ''
  step: (c: Ctx, p: number) => number
}

export interface Setup {
  A?: string
  B?: string
  /** Compás en el que arranca cada plato. */
  barA?: number
  barB?: number
  playA?: boolean
  playB?: boolean
  volB?: number
  xf?: number
  tempoB?: number | 'random'
  training?: Partial<TrainingSettings>
  gig?: string
}

export interface Level {
  id: string
  n: number
  chapter: number
  title: string
  brief: string
  tips: string[]
  setup: Setup
  objectives: Objective[]
  /** time: por rapidez · quality: sin errores y mejor transición ≥ par · gig: estrellas del bolo. */
  stars: { mode: 'time' | 'quality' | 'gig'; par: number }
  timeLimit?: number
}

export interface Chapter {
  n: number
  title: string
  subtitle: string
}

export const CHAPTERS: Chapter[] = [
  { n: 1, title: 'Primeros pasos', subtitle: 'Play, cue, crossfader, hot cues y loops' },
  { n: 2, title: 'El tempo', subtitle: 'Iguala BPM y fase, primero con ayuda y luego a mano' },
  { n: 3, title: 'De oído', subtitle: 'Beatmatching sin números ni medidores, como en un club' },
  { n: 4, title: 'Tu primera mezcla', subtitle: 'Transiciones que el público no nota' },
  { n: 5, title: 'EQ y filtros', subtitle: 'Bass swap, graves limpios y barridos de filtro' },
  { n: 6, title: 'Armonía y energía', subtitle: 'Rueda Camelot y cómo llevar la energía de la pista' },
  { n: 7, title: 'Técnicas avanzadas', subtitle: 'Loops de salida, beat jump, cortes y maratones' },
  { n: 8, title: 'De gira', subtitle: 'Bolos completos delante de público exigente' },
]

// ---------- piezas para construir objetivos ----------

const hold = (label: string, secs: number, cond: (c: Ctx) => boolean): Objective => ({
  label,
  target: secs,
  unit: 's',
  // seguidos: si lo pierdes, vuelve a empezar (con un pequeño margen)
  step: (c, p) => (cond(c) ? p + c.dt : Math.max(0, p - c.dt * 4)),
})
const reach = (label: string, cond: (c: Ctx) => boolean): Objective => ({ label, target: 1, unit: '', step: (c, p) => (p >= 1 || cond(c) ? 1 : 0) })
const count = (label: string, n: number, pred: (a: { type: ActionType; id: DeckId }, c: Ctx) => boolean): Objective => ({
  label,
  target: n,
  unit: 'n',
  step: (c, p) => p + c.actions.filter((a) => pred(a, c)).length,
})
const mix = (label: string, n: number, pred: (t: LevelTransition, c: Ctx) => boolean): Objective => ({
  label,
  target: n,
  unit: 'n',
  step: (c, p) => (c.transition && pred(c.transition, c) ? p + 1 : p),
})

const playing = (c: Ctx, id: DeckId) => c.e.decks[id].playing
const matched = (c: Ctx, ms: number, bpm = 0.1) => !!c.phase && Math.abs(c.phase.offsetMs) < ms && Math.abs(c.phase.bpmDiff) < bpm
const bpmEqual = (c: Ctx, tol = 0.1) => playing(c, 'A') && playing(c, 'B') && Math.abs(c.e.decks.A.currentBpm - c.e.decks.B.currentBpm) < tol
const harmonicLoaded = (c: Ctx) => {
  const a = c.e.decks.A.analysis?.key, b = c.e.decks.B.analysis?.key
  return !!a && !!b && harmonicMatch(a, b).score >= 0.85
}

const L = (l: Omit<Level, 'id'>): Level => ({ ...l, id: `c${l.chapter}-${l.n}` })

// ---------- los niveles ----------

export const LEVELS: Level[] = [
  // ===== 1 · Primeros pasos =====
  L({
    chapter: 1, n: 1, title: 'Dale al play',
    brief: 'Todo empieza aquí: arrancar una pista y dejar que suene.',
    tips: ['Pulsa PLAY en el plato A (el botón con el triángulo), la barra espaciadora o el PLAY de tu controladora.', 'Mira cómo el público entra a la pista cuando la música suena.'],
    setup: { A: 'marea' },
    objectives: [reach('Pon en marcha el plato A', (c) => playing(c, 'A')), hold('Deja que suene 8 segundos', 8, (c) => playing(c, 'A'))],
    stars: { mode: 'time', par: 15 },
  }),
  L({
    chapter: 1, n: 2, title: 'El punto de CUE',
    brief: 'El CUE es tu marcapáginas: el punto exacto desde el que entrará la pista.',
    tips: ['Con la pista PARADA, mueve la aguja (clic en la vista general o gira el jog) y pulsa CUE: ahí queda tu punto.', 'Con la pista sonando, pulsa CUE y vuelve al punto al instante. Mantén CUE pulsado para escucharla mientras lo pulsas.'],
    setup: { A: 'marea' },
    objectives: [
      reach('Marca un punto de CUE que no sea el principio', (c) => c.e.decks.A.cuePoint > 1),
      count('Vuelve a tu CUE 3 veces', 3, (a, c) => a.type === 'cue' && a.id === 'A' && c.e.decks.A.cuePoint > 1),
    ],
    stars: { mode: 'time', par: 30 },
  }),
  L({
    chapter: 1, n: 3, title: 'El crossfader',
    brief: 'Los dos platos suenan cuadrados. Con el crossfader eliges cuál oye la gente.',
    tips: ['Arrastra el crossfader (abajo del mixer) del todo a la izquierda: solo suena A.', 'Luego del todo a la derecha: solo suena B. Hazlo rápido, en el golpe de bombo.'],
    setup: { A: 'marea', B: 'kilometro', playA: true, playB: true, xf: 0.5 },
    objectives: [
      reach('Crossfader del todo a la izquierda (solo A)', (c) => c.app.crossfader < 0.04),
      reach('Ahora del todo a la derecha (solo B)', (c) => c.app.crossfader > 0.96),
      hold('Déjalo en B 5 segundos', 5, (c) => c.app.crossfader > 0.9),
    ],
    stars: { mode: 'time', par: 20 },
  }),
  L({
    chapter: 1, n: 4, title: 'Hot cues',
    brief: 'Los hot cues son atajos: saltas al instante a los momentos clave de la pista.',
    tips: ['Pulsa un pad vacío (1-4) y se guarda la posición actual con su color.', 'Pulsa un pad ya guardado y la pista salta ahí. Clic derecho o Shift+clic lo borra.', 'Truco pro: marca el inicio, el primer drop y el break.'],
    setup: { A: 'marea', playA: true },
    objectives: [
      count('Guarda 3 hot cues en el plato A', 3, (a) => a.type === 'hotcueSet' && a.id === 'A'),
      count('Salta entre ellos 5 veces', 5, (a) => a.type === 'hotcue' && a.id === 'A'),
    ],
    stars: { mode: 'time', par: 40 },
  }),
  L({
    chapter: 1, n: 5, title: 'Loops',
    brief: 'Un loop repite un trozo de la pista: te da tiempo extra y crea tensión.',
    tips: ['Pulsa 4 en la fila de loops: repite los próximos 4 beats, encajado en la rejilla.', 'Pulsa el botón de reloop (flechas en círculo) para salir y que la pista siga.'],
    setup: { A: 'marea', playA: true, barA: 16 },
    objectives: [
      reach('Activa un loop de 4 beats', (c) => !!c.e.decks.A.loop?.active && c.e.decks.A.loop.beats === 4),
      hold('Mantenlo 6 segundos', 6, (c) => !!c.e.decks.A.loop?.active),
      reach('Sal del loop sin parar la música', (c) => !c.e.decks.A.loop?.active && playing(c, 'A')),
    ],
    stars: { mode: 'time', par: 25 },
  }),

  // ===== 2 · El tempo =====
  L({
    chapter: 2, n: 1, title: 'SYNC: el atajo',
    brief: 'A suena a 124 BPM y B va a 126. SYNC iguala el tempo y la fase de B con A.',
    tips: ['Pulsa SYNC en el plato B y luego PLAY.', 'Mira el medidor de fase entre las ondas: en verde = cuadrados.', 'SYNC es útil, pero un buen DJ sabe hacerlo sin él: lo aprenderás en el siguiente nivel.'],
    setup: { A: 'marea', B: 'sotano', playA: true, volB: 0.85 },
    objectives: [
      count('Pulsa SYNC en el plato B', 1, (a) => a.type === 'sync' && a.id === 'B'),
      hold('B sonando, cuadrado con A, 6 segundos', 6, (c) => matched(c, 20)),
    ],
    stars: { mode: 'time', par: 15 },
  }),
  L({
    chapter: 2, n: 2, title: 'Iguala el BPM a mano',
    brief: 'Sin SYNC. A va a 124 BPM; B está a 120. Mueve el fader de tempo de B hasta igualarlo.',
    tips: ['El fader de tempo está a la derecha de cada plato. Hacia + acelera, hacia − frena.', 'Mira el número grande de BPM del plato B hasta que marque lo mismo que A (124.00).', 'Para afinar, arrastra con Shift o usa la rueda del ratón sobre el fader.'],
    setup: { A: 'marea', B: 'azotea', playA: true, training: { noSync: true } },
    objectives: [
      reach('Pon en marcha el plato B', (c) => playing(c, 'B')),
      hold('Mismo BPM que A (±0,1) durante 5 s', 5, (c) => bpmEqual(c, 0.1)),
    ],
    stars: { mode: 'time', par: 30 },
  }),
  L({
    chapter: 2, n: 3, title: 'Empuja con el jog',
    brief: 'Mismo tempo, pero los bombos no coinciden: galopan. Empuja el plato B hasta encajarlos.',
    tips: ['Gira el jog de B (la rueda) con la pista sonando: hacia la derecha acelera un instante, hacia la izquierda frena.', 'También puedes usar los botones − y + de pitch bend bajo el tempo.', 'El medidor de fase te dice si B va adelantado o retrasado.'],
    setup: { A: 'marea', B: 'kilometro', playA: true, playB: true, barB: 16, training: { noSync: true } },
    objectives: [hold('Fase en menos de 15 ms durante 8 s', 8, (c) => matched(c, 15))],
    stars: { mode: 'time', par: 25 },
  }),
  L({
    chapter: 2, n: 4, title: 'Tempo y fase',
    brief: 'Ahora todo junto: B va a 128 BPM. Igualas el tempo con el fader y la fase con el jog.',
    tips: ['Primero el tempo: deja el BPM de B igual que el de A.', 'Luego la fase: empuja con el jog hasta que el medidor esté en verde.', 'Si se vuelve a desajustar, el tempo aún no es exacto: retoca el fader un pelín.'],
    setup: { A: 'marea', B: 'pulso', playA: true, training: { noSync: true } },
    objectives: [reach('Pon en marcha el plato B', (c) => playing(c, 'B')), hold('Cuadrados (<15 ms) durante 10 s', 10, (c) => matched(c, 15))],
    stars: { mode: 'time', par: 45 },
  }),
  L({
    chapter: 2, n: 5, title: 'Rango de tempo',
    brief: 'B va a 138 BPM y A a 124: el fader normal (±8 %) no llega. Cambia el rango.',
    tips: ['Pulsa el botón ±8% bajo el fader de tempo de B para pasar a ±16%.', 'Con más rango el fader es más sensible: muévelo con calma.'],
    setup: { A: 'marea', B: 'hora', playA: true, training: { noSync: true } },
    objectives: [
      reach('Amplía el rango del tempo de B', (c) => c.app.decks.B.tempoRange >= 0.16),
      hold('Cuadrados (<20 ms) durante 8 s', 8, (c) => matched(c, 20)),
    ],
    stars: { mode: 'time', par: 50 },
  }),

  // ===== 3 · De oído =====
  L({
    chapter: 3, n: 1, title: 'Sin números',
    brief: 'Los BPM están ocultos. Solo tienes el medidor de fase y tus oídos.',
    tips: ['Si el medidor de fase se mueve solo hacia un lado, B va más rápido o más lento que A.', 'Corrige el tempo hasta que el medidor se quede quieto, luego empuja con el jog.'],
    setup: { A: 'marea', B: 'azotea', playA: true, training: { hideBpm: true, noSync: true } },
    objectives: [reach('Pon en marcha el plato B', (c) => playing(c, 'B')), hold('Cuadrados (<20 ms) durante 10 s', 10, (c) => matched(c, 20, 0.15))],
    stars: { mode: 'time', par: 50 },
  }),
  L({
    chapter: 3, n: 2, title: 'Sin medidor',
    brief: 'Ves los BPM, pero no el medidor de fase. La fase la juzgas tú escuchando los bombos.',
    tips: ['Iguala el BPM con los números.', 'Escucha: si oyes "pum-pum" doble, los bombos no están juntos. Empuja con el jog hasta oír un solo golpe.', 'Las ondas de arriba también ayudan: alinea los picos de bombo de A y B.'],
    setup: { A: 'marea', B: 'sotano', playA: true, training: { hidePhase: true, noSync: true } },
    objectives: [reach('Pon en marcha el plato B', (c) => playing(c, 'B')), hold('Cuadrados (<20 ms) durante 10 s', 10, (c) => matched(c, 20, 0.15))],
    stars: { mode: 'time', par: 50 },
  }),
  L({
    chapter: 3, n: 3, title: 'A ciegas',
    brief: 'Ni BPM ni medidor. Así se pinchaba con vinilos.',
    tips: ['Primero escucha qué plato va más rápido: los bombos de uno "adelantan" al otro poco a poco.', 'Corrige el tempo en pasos pequeños; empuja con el jog para juntar los golpes.', 'Paciencia: cuando el desfase deja de cambiar, ya tienes el tempo.'],
    setup: { A: 'neon', B: 'sotano', playA: true, training: { hideBpm: true, hidePhase: true, noSync: true } },
    objectives: [reach('Pon en marcha el plato B', (c) => playing(c, 'B')), hold('Cuadrados (<25 ms) durante 10 s', 10, (c) => matched(c, 25, 0.2))],
    stars: { mode: 'time', par: 75 },
  }),
  L({
    chapter: 3, n: 4, title: 'Por los cascos',
    brief: 'En un club, la pista que entra solo la oyes tú. Cuádrala por los cascos sin que el público la oiga.',
    tips: ['Activa Cue (el botón de cascos) del canal B: la oyes por los cascos.', 'Deja el fader de canal de B abajo del todo: el público no la oye.', 'Si no tienes cascos separados, en "Audio y cascos" elige "cascos divididos".'],
    setup: { A: 'marea', B: 'pulso', playA: true, volB: 0, training: { hideBpm: true, noSync: true } },
    objectives: [
      reach('Activa el Cue (cascos) del canal B', (c) => c.app.decks.B.pfl),
      hold('B cuadrado y en silencio para el público 10 s', 10, (c) => matched(c, 20, 0.15) && c.aud.B < 0.1),
    ],
    stars: { mode: 'time', par: 60 },
  }),
  L({
    chapter: 3, n: 5, title: 'Contrarreloj',
    brief: 'El plato B tiene el tempo desajustado al azar. Tienes 60 segundos y ninguna ayuda.',
    tips: ['No toques el plato A: es la referencia.', 'Primero tempo, después fase. Respira.'],
    setup: { A: 'marea', B: 'kilometro', playA: true, playB: true, tempoB: 'random', training: { hideBpm: true, hidePhase: true, noSync: true } },
    objectives: [hold('Cuadrados (<20 ms) durante 8 s', 8, (c) => matched(c, 20, 0.15))],
    stars: { mode: 'time', par: 35 },
    timeLimit: 60,
  }),

  // ===== 4 · Tu primera mezcla =====
  L({
    chapter: 4, n: 1, title: 'Primer blend',
    brief: 'Pasa de la pista A a la B sin que la pista se vacíe. Puedes usar SYNC.',
    tips: ['Pulsa SYNC en B y luego PLAY con su fader abajo (o el crossfader en A).', 'Sube poco a poco el fader de B mientras bajas el de A (o mueve el crossfader despacio).', 'Termina con A en silencio y B sonando sola.'],
    setup: { A: 'marea', B: 'sotano', playA: true, barA: 56, volB: 0 },
    objectives: [mix('Mezcla de A a B con nota de 55 o más', 1, (t) => t.score >= 55)],
    stars: { mode: 'quality', par: 80 },
  }),
  L({
    chapter: 4, n: 2, title: 'Mezcla larga',
    brief: 'Los grandes blends duran 16 o 32 compases: la pista nueva entra sin que nadie lo note.',
    tips: ['Deja las dos pistas sonando juntas al menos 16 segundos.', 'Para que no se amontone, baja un poco los graves de la que entra (LOW).'],
    setup: { A: 'marea', B: 'sotano', playA: true, barA: 56, volB: 0 },
    objectives: [mix('Transición de 16 s o más con nota 70+', 1, (t) => t.overlapSec >= 16 && t.score >= 70)],
    stars: { mode: 'quality', par: 85 },
  }),
  L({
    chapter: 4, n: 3, title: 'Entra en la frase',
    brief: 'La música va en frases de 16 compases. Si B entra justo al empezar una frase de A, la mezcla suena natural.',
    tips: ['En la onda, las líneas gruesas son el primer beat de cada compás. Cuenta 4 compases = 16 beats.', 'Arranca B (desde su CUE) en el primer beat de una frase de A, justo cuando A cambia (entra un elemento, un redoble…).', 'Usa SYNC si quieres: aquí lo importante es el momento.'],
    setup: { A: 'marea', B: 'sotano', playA: true, barA: 48, volB: 0 },
    objectives: [mix('Mezcla que entre en frase', 1, (t) => t.notes.includes('Entrada en frase'))],
    stars: { mode: 'quality', par: 85 },
  }),
  L({
    chapter: 4, n: 4, title: 'Sin red',
    brief: 'La misma mezcla, ahora sin SYNC. Cuadra tú y no dejes que descarrile.',
    tips: ['Prepara B por los cascos antes de subirla.', 'Si oyes que empieza a galopar en mitad de la mezcla, corrige con el jog: no lo dejes.'],
    setup: { A: 'marea', B: 'pulso', playA: true, barA: 56, volB: 0, training: { noSync: true } },
    objectives: [mix('Transición de nota 70+ sin descarrilar', 1, (t) => t.score >= 70 && !t.notes.includes('Tren descarrilado'))],
    stars: { mode: 'quality', par: 85 },
  }),
  L({
    chapter: 4, n: 5, title: 'Dos seguidas',
    brief: 'Un set es una cadena. Mezcla A → B, carga otra pista en A y vuelve a mezclar.',
    tips: ['Cuando B suene sola, baja el fader de A y carga otra canción en A desde la biblioteca.', 'Repite: cuadra, mezcla, suelta.'],
    setup: { A: 'neon', B: 'marea', playA: true, barA: 56, volB: 0 },
    objectives: [mix('Dos transiciones con nota 65+', 2, (t) => t.score >= 65)],
    stars: { mode: 'quality', par: 85 },
  }),

  // ===== 5 · EQ y filtros =====
  L({
    chapter: 5, n: 1, title: 'Graves limpios',
    brief: 'Dos líneas de bajo a la vez embarran el sonido. Mezcla sin pisar graves.',
    tips: ['Antes de subir B, baja su LOW del todo (o pulsa la L de kill).', 'Cuando quieras que B mande, baja el LOW de A y sube el de B.'],
    setup: { A: 'marea', B: 'sotano', playA: true, barA: 56, volB: 0 },
    objectives: [mix('Transición 65+ sin choque de graves', 1, (t) => t.score >= 65 && !t.notes.includes('Graves pisados'))],
    stars: { mode: 'quality', par: 85 },
  }),
  L({
    chapter: 5, n: 2, title: 'Bass swap',
    brief: 'La técnica más usada en house y techno: intercambiar los graves de una pista a otra en el golpe.',
    tips: ['Entra con B sin graves (LOW abajo).', 'Al empezar una frase, en el mismo golpe: baja el LOW de A y sube el LOW de B.', 'Con controladora se hace con dos dedos a la vez.'],
    setup: { A: 'marea', B: 'sotano', playA: true, barA: 56, volB: 0 },
    objectives: [mix('Transición con bass swap limpio', 1, (t) => t.notes.includes('Bass swap limpio'))],
    stars: { mode: 'quality', par: 85 },
  }),
  L({
    chapter: 5, n: 3, title: 'Barrido de filtro',
    brief: 'El filtro "aleja" una pista. Es perfecto para sacar la que se va con estilo.',
    tips: ['Mientras suenan las dos, gira el FILTER del canal que sale hacia la derecha (paso alto): se queda sin cuerpo.', 'Al final, baja su fader y devuelve el filtro al centro.'],
    setup: { A: 'marea', B: 'sotano', playA: true, barA: 56, volB: 0 },
    objectives: [mix('Transición 60+ filtrando la pista que sale', 1, (t) => t.score >= 60 && t.maxFilterOut >= 0.55)],
    stars: { mode: 'quality', par: 85 },
  }),
  L({
    chapter: 5, n: 4, title: 'Mantén la sala',
    brief: 'Una mezcla técnica no sirve si la gente se enfría. Mezcla manteniendo el hype alto.',
    tips: ['Elige el momento: no cortes la energía en mitad de la parte fuerte.', 'Si bajas mucho los graves demasiado tiempo, el hype cae.'],
    setup: { A: 'marea', B: 'pulso', playA: true, barA: 56, volB: 0 },
    objectives: [hold('Lleva el hype por encima de 60', 3, (c) => c.hype >= 60), mix('Transición 70+ con el hype en 55 o más', 1, (t, c) => t.score >= 70 && c.hype >= 55)],
    stars: { mode: 'quality', par: 85 },
  }),
  L({
    chapter: 5, n: 5, title: 'Mezcla de libro',
    brief: 'Todo lo aprendido junto: en frase, con bass swap y sin errores.',
    tips: ['Prepara B por los cascos sin graves.', 'Entra al empezar una frase y haz el bass swap 8 o 16 compases después.'],
    setup: { A: 'marea', B: 'sotano', playA: true, barA: 48, volB: 0 },
    objectives: [mix('Transición 85+ en frase y con bass swap', 1, (t) => t.score >= 85 && t.notes.includes('Entrada en frase') && t.notes.includes('Bass swap limpio'))],
    stars: { mode: 'quality', par: 95 },
  }),

  // ===== 6 · Armonía y energía =====
  L({
    chapter: 6, n: 1, title: 'La rueda Camelot',
    brief: 'Las pistas en tonalidades compatibles se mezclan sin chirriar. Elige tú la siguiente.',
    tips: ['En la biblioteca, la columna de tonalidad se pone en verde cuando la pista casa con lo que suena.', 'Regla Camelot: el mismo número, ±1 (8A con 7A o 9A), o la misma cifra con la otra letra (8A con 8B).', 'Carga una verde en B y mézclala.'],
    setup: { A: 'marea', playA: true, barA: 56 },
    objectives: [reach('Carga en B una pista compatible (en verde)', harmonicLoaded), mix('Mézclala con nota 60+', 1, (t) => t.score >= 60 && t.notes.includes('Armónica'))],
    stars: { mode: 'quality', par: 85 },
  }),
  L({
    chapter: 6, n: 2, title: 'Sube la energía',
    brief: 'Un set es un viaje. Ahora toca subir: elige una pista con más energía.',
    tips: ['Los puntos de energía de la biblioteca te dicen lo fuerte que es cada pista.', 'Suele funcionar subir a la vez algo de BPM. Techno > house > deep.'],
    setup: { A: 'azotea', playA: true, barA: 56 },
    objectives: [mix('Transición 65+ a una pista con más energía', 1, (t) => t.score >= 65 && t.energyDelta >= 1)],
    stars: { mode: 'quality', par: 85 },
  }),
  L({
    chapter: 6, n: 3, title: 'Bajar con clase',
    brief: 'Al final de la noche (o en un warm-up) hay que bajar la energía sin que la pista se vacíe.',
    tips: ['Elige una pista con menos energía y BPM cercano.', 'Una mezcla larga y suave disimula la bajada.'],
    setup: { A: 'pulso', playA: true, barA: 56 },
    objectives: [mix('Transición 65+ a una pista con menos energía', 1, (t) => t.score >= 65 && t.energyDelta <= -1)],
    stars: { mode: 'quality', par: 85 },
  }),
  L({
    chapter: 6, n: 4, title: 'Vibe match',
    brief: 'El vibe match combina tonalidad, tempo y energía. Consigue que la sala note que todo encaja.',
    tips: ['El círculo de Vibe match (arriba, en la pista) te dice cuánto encajan las dos pistas antes de mezclar.', 'Busca 85 o más antes de lanzarte.'],
    setup: { A: 'neon', playA: true, barA: 56 },
    objectives: [mix('Transición con vibe match de 85+', 1, (t) => t.vibe >= 85 && t.score >= 60)],
    stars: { mode: 'quality', par: 85 },
  }),
  L({
    chapter: 6, n: 5, title: 'Tres armónicas',
    brief: 'Encadena tres mezclas armónicas seguidas: así suena un set que fluye.',
    tips: ['Planifica: 8A → 8A/9A/7A → ...', 'Ve cargando la siguiente mientras suena la actual.'],
    setup: { A: 'luz', playA: true, barA: 56 },
    objectives: [mix('Tres transiciones armónicas con nota 60+', 3, (t) => t.score >= 60 && t.notes.includes('Armónica'))],
    stars: { mode: 'quality', par: 90 },
  }),

  // ===== 7 · Técnicas avanzadas =====
  L({
    chapter: 7, n: 1, title: 'Loop de rescate',
    brief: 'La pista A se acaba y aún no has preparado B. Un loop te salva.',
    tips: ['Activa un loop de 4 u 8 beats en A antes de que termine.', 'Con A en bucle, cuadra B con calma y mezcla.', 'Al terminar, sal del loop o baja A del todo.'],
    setup: { A: 'marea', B: 'sotano', playA: true, barA: 96, volB: 0 },
    objectives: [
      reach('Pon un loop en A antes de que acabe', (c) => !!c.e.decks.A.loop?.active),
      mix('Transición 65+', 1, (t) => t.score >= 65),
    ],
    stars: { mode: 'quality', par: 85 },
  }),
  L({
    chapter: 7, n: 2, title: 'Beat jump',
    brief: 'Si B va desfasada de frase, salta 4 o 16 beats para recolocarla sin parar.',
    tips: ['Con B cuadrada y sonando por los cascos, usa ‹4 4› o «16 16» para mover su frase.', 'Cuando las frases coincidan, súbela.'],
    setup: { A: 'marea', B: 'sotano', playA: true, playB: true, barA: 48, barB: 6, volB: 0 },
    objectives: [count('Usa el beat jump en B', 1, (a) => a.type === 'beatjump' && a.id === 'B'), mix('Transición en frase', 1, (t) => t.notes.includes('Entrada en frase'))],
    stars: { mode: 'quality', par: 85 },
  }),
  L({
    chapter: 7, n: 3, title: 'Corte en seco',
    brief: 'A veces lo mejor es un corte limpio en el golpe: rápido y con impacto.',
    tips: ['Cuadra B por los cascos y déjala lista en el inicio de una frase.', 'En el primer beat de la frase, pasa el crossfader de golpe (curva "Corte").'],
    setup: { A: 'marea', B: 'sotano', playA: true, barA: 56, xf: 0 },
    objectives: [mix('Corte (menos de 3 s) con nota 65+', 1, (t) => t.overlapSec < 3 && t.score >= 65)],
    stars: { mode: 'quality', par: 80 },
  }),
  L({
    chapter: 7, n: 4, title: 'Alta velocidad',
    brief: 'A 132 y 138 BPM cualquier error se nota el doble. Mezcla sin SYNC.',
    tips: ['Con tempos altos, el desfase crece rápido: corrige pronto.', 'Mezclas más cortas te dan menos riesgo.'],
    setup: { A: 'nave', B: 'hora', playA: true, barA: 56, volB: 0, training: { noSync: true } },
    objectives: [mix('Transición 70+ sin SYNC', 1, (t) => t.score >= 70)],
    stars: { mode: 'quality', par: 85 },
  }),
  L({
    chapter: 7, n: 5, title: 'Maratón',
    brief: 'Cuatro mezclas seguidas en menos de 12 minutos, sin silencios.',
    tips: ['Ten siempre la siguiente pista cargada y cuadrada.', 'Si te pilla el final de una pista, usa un loop.'],
    setup: { A: 'luz', playA: true, barA: 40 },
    objectives: [mix('Cuatro transiciones con nota 65+', 4, (t) => t.score >= 65)],
    stars: { mode: 'quality', par: 85 },
    timeLimit: 720,
  }),

  // ===== 8 · De gira =====
  L({
    chapter: 8, n: 1, title: 'Warm-up en el bar',
    brief: 'Bolo completo: 15 minutos de warm-up. Groove, 95-118 BPM y energía que sube poco a poco.',
    tips: ['Empieza suave (deep) y sube despacio.', 'Termina el bolo con 3 estrellas o más.'],
    setup: { A: 'atardecer', B: 'brisa', playA: true, volB: 0, gig: 'bar' },
    objectives: [reach('Termina el bolo con 3 estrellas o más', (c) => !!c.report && c.report.stars >= 3)],
    stars: { mode: 'gig', par: 3 },
  }),
  L({
    chapter: 8, n: 2, title: 'Atardecer en la terraza',
    brief: 'Closing al aire libre: empieza arriba y baja con elegancia, siempre armónico.',
    tips: ['Prioriza mezclas armónicas.', 'Ve bajando energía pista a pista.'],
    setup: { A: 'marea', B: 'luz', playA: true, volB: 0, gig: 'sunset' },
    objectives: [reach('Termina el bolo con 3 estrellas o más', (c) => !!c.report && c.report.stars >= 3)],
    stars: { mode: 'gig', par: 3 },
  }),
  L({
    chapter: 8, n: 3, title: 'Prime time en el club',
    brief: 'La pista está llena. 118-128 BPM y energía que sube hasta arriba.',
    tips: ['Transiciones largas y cuadradas.', 'No dejes que la energía caiga en las mezclas.'],
    setup: { A: 'neon', B: 'marea', playA: true, volB: 0, gig: 'club' },
    objectives: [reach('Termina el bolo con 3 estrellas o más', (c) => !!c.report && c.report.stars >= 3)],
    stars: { mode: 'gig', par: 3 },
  }),
  L({
    chapter: 8, n: 4, title: 'Rave en la nave',
    brief: 'Peak time: 128-150 BPM, energía máxima y cero errores.',
    tips: ['Techno duro y mezclas sin SYNC si te atreves.', 'Un tren descarrilado aquí se paga caro.'],
    setup: { A: 'pulso', B: 'nave', playA: true, volB: 0, gig: 'rave' },
    objectives: [reach('Termina el bolo con 3 estrellas o más', (c) => !!c.report && c.report.stars >= 3)],
    stars: { mode: 'gig', par: 3 },
  }),
  L({
    chapter: 8, n: 5, title: 'Leyenda',
    brief: 'El último reto: un prime time de club perfecto. Cinco estrellas.',
    tips: ['Todo cuenta: beat match, frases, graves, armonía y energía.', 'Haz pocas mezclas, pero perfectas.'],
    setup: { A: 'neon', B: 'marea', playA: true, volB: 0, gig: 'club' },
    objectives: [reach('Termina el bolo con 5 estrellas', (c) => !!c.report && c.report.stars >= 5)],
    stars: { mode: 'gig', par: 5 },
  }),
]

export const levelById = (id: string) => LEVELS.find((l) => l.id === id)
export const levelIndex = (id: string) => LEVELS.findIndex((l) => l.id === id)
export const xpFor = (l: Level) => 40 + l.chapter * 20

/** Un nivel está abierto si es el primero o si el anterior tiene al menos una estrella. */
export function isUnlocked(id: string, career: Record<string, number>) {
  const i = levelIndex(id)
  return i <= 0 || (career[LEVELS[i - 1].id] || 0) > 0
}
