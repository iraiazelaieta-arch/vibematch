import {
  AudioWaveform,
  Beer,
  CircleAlert,
  Disc3,
  Flame,
  Frown,
  Headphones,
  PartyPopper,
  Sunset,
  ThumbsUp,
  TrainFront,
  VolumeX,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import type { Gig } from '../crowd/gigs'

/** Marca: dos discos que se solapan; la intersección es el "match". */
export function LogoMark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="logo-mark">
      <defs>
        <clipPath id="vm-a">
          <circle cx="12" cy="16" r="10" />
        </clipPath>
      </defs>
      <circle cx="12" cy="16" r="10" fill="var(--a)" />
      <circle cx="20" cy="16" r="10" fill="var(--b)" />
      <circle cx="20" cy="16" r="10" fill="#fff" clipPath="url(#vm-a)" />
      <circle cx="16" cy="16" r="1.6" fill="var(--bg)" />
    </svg>
  )
}

export function Logo({ big = false }: { big?: boolean }) {
  return (
    <div className={`logo ${big ? 'big' : ''}`}>
      <LogoMark size={big ? 56 : 26} />
      <span>vibematch</span>
    </div>
  )
}

export const EVENT_ICONS: Record<string, LucideIcon> = {
  cheer: PartyPopper,
  fire: Flame,
  ok: ThumbsUp,
  meh: Frown,
  wreck: TrainFront,
  bass: AudioWaveform,
  silence: VolumeX,
  clip: CircleAlert,
  drop: Zap,
  info: Disc3,
}

export const GIG_ICONS: Record<Gig['icon'], LucideIcon> = {
  headphones: Headphones,
  bar: Beer,
  club: Disc3,
  rave: Zap,
  sunset: Sunset,
}
