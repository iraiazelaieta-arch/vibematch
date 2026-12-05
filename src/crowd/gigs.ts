export interface Gig {
  id: string
  name: string
  slot: string
  icon: 'headphones' | 'bar' | 'club' | 'rave' | 'sunset'
  description: string
  bpm: [number, number]
  /** Energía (1-10) que espera el público al principio y al final del bolo. */
  energy: [number, number]
  minutes: number | null
  capacity: number
  minLevel: number
}

export const GIGS: Gig[] = [
  {
    id: 'free',
    name: 'Práctica libre',
    slot: 'Sin reloj',
    icon: 'headphones',
    description: 'Tu habitación con público imaginario. Sin límite de tiempo: entrena transiciones y mira cómo reacciona la pista.',
    bpm: [60, 200],
    energy: [6, 6],
    minutes: null,
    capacity: 80,
    minLevel: 0,
  },
  {
    id: 'bar',
    name: 'Bar de barrio',
    slot: '21:00 · Warm-up',
    icon: 'bar',
    description: 'La gente está cenando y charlando. Quieren groove, no un festival: 95-118 BPM y energía que suba poco a poco. Si revientas demasiado pronto, se van.',
    bpm: [95, 118],
    energy: [3, 5.5],
    minutes: 15,
    capacity: 45,
    minLevel: 0,
  },
  {
    id: 'club',
    name: 'Club',
    slot: '01:00 · Prime time',
    icon: 'club',
    description: 'La pista está llena y quiere bailar. 118-128 BPM, construye la energía hasta arriba y no dejes caer el ritmo en las transiciones.',
    bpm: [118, 128],
    energy: [5.5, 8],
    minutes: 20,
    capacity: 140,
    minLevel: 5,
  },
  {
    id: 'rave',
    name: 'Rave en una nave',
    slot: '04:00 · Peak time',
    icon: 'rave',
    description: 'Hora punta. 128-150 BPM, energía al máximo, mezclas largas y bien cuadradas. Un tren descarrilado aquí se paga caro.',
    bpm: [128, 150],
    energy: [7.5, 9.5],
    minutes: 20,
    capacity: 300,
    minLevel: 8,
  },
  {
    id: 'sunset',
    name: 'Terraza al atardecer',
    slot: '19:30 · Closing',
    icon: 'sunset',
    description: 'Cierre suave: empieza arriba y ve bajando con elegancia. Prima la armonía: mezcla en tonalidades compatibles.',
    bpm: [100, 124],
    energy: [6.5, 4],
    minutes: 15,
    capacity: 90,
    minLevel: 3,
  },
]

export const LEVELS = [
  { xp: 0, title: 'DJ de habitación' },
  { xp: 150, title: 'Aprendiz de cabina' },
  { xp: 350, title: 'Pincha en cumpleaños' },
  { xp: 600, title: 'DJ de fiestas de pueblo' },
  { xp: 900, title: 'Warm-up de bar' },
  { xp: 1250, title: 'DJ de bar' },
  { xp: 1650, title: 'Residente de bar' },
  { xp: 2100, title: 'Warm-up de club' },
  { xp: 2600, title: 'Residente de club' },
  { xp: 3200, title: 'Selector' },
  { xp: 3900, title: 'Cabeza de cartel local' },
  { xp: 4700, title: 'De gira' },
  { xp: 5600, title: 'DJ de festival' },
  { xp: 6600, title: 'Prime time' },
  { xp: 7700, title: 'Headliner' },
  { xp: 9000, title: 'Headliner internacional' },
  { xp: 10500, title: 'Leyenda de la pista' },
  { xp: 12200, title: 'Icono' },
  { xp: 14000, title: 'Mito de la cabina' },
  { xp: 16000, title: 'Salón de la fama' },
]

export function levelOf(xp: number) {
  let i = 0
  while (i + 1 < LEVELS.length && xp >= LEVELS[i + 1].xp) i++
  const next = LEVELS[i + 1]
  return { index: i, title: LEVELS[i].title, next: next?.xp ?? null, progress: next ? (xp - LEVELS[i].xp) / (next.xp - LEVELS[i].xp) : 1 }
}
