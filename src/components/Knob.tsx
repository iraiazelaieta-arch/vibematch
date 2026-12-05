import { useRef } from 'react'

interface Props {
  value: number
  min?: number
  max?: number
  defaultValue?: number
  onChange: (v: number) => void
  label: string
  size?: number
  color?: string
  bipolar?: boolean
  format?: (v: number) => string
}

/** Knob giratorio: arrastra arriba/abajo, rueda del ratón, doble clic = centro. */
export function Knob({ value, min = -1, max = 1, defaultValue = 0, onChange, label, size = 38, color = 'var(--accent)', bipolar = true, format }: Props) {
  const drag = useRef<{ y: number; v: number } | null>(null)
  const span = max - min
  const norm = (value - min) / span
  const angle = -135 + norm * 270
  const r = size / 2 - 4
  const c = size / 2
  const polar = (a: number) => {
    const rad = ((a - 90) * Math.PI) / 180
    return [c + r * Math.cos(rad), c + r * Math.sin(rad)]
  }
  const arc = (a0: number, a1: number) => {
    const [x0, y0] = polar(a0)
    const [x1, y1] = polar(a1)
    const large = Math.abs(a1 - a0) > 180 ? 1 : 0
    return `M ${x0} ${y0} A ${r} ${r} 0 ${large} ${a1 > a0 ? 1 : 0} ${x1} ${y1}`
  }
  const from = bipolar ? 0 : -135
  const set = (v: number) => onChange(Math.max(min, Math.min(max, v)))
  const [px, py] = polar(angle)

  return (
    <div className="knob" title={`${label}${format ? ': ' + format(value) : ''} (doble clic = reset)`}>
      <svg
        width={size}
        height={size}
        onPointerDown={(e) => {
          ;(e.target as Element).setPointerCapture(e.pointerId)
          drag.current = { y: e.clientY, v: value }
        }}
        onPointerMove={(e) => {
          if (!drag.current) return
          const fine = e.shiftKey ? 0.25 : 1
          set(drag.current.v + ((drag.current.y - e.clientY) / 160) * span * fine)
        }}
        onPointerUp={() => (drag.current = null)}
        onDoubleClick={() => set(defaultValue)}
        onWheel={(e) => set(value - Math.sign(e.deltaY) * span * 0.02)}
      >
        <path d={arc(-135, 135)} className="knob-track" />
        {Math.abs(angle - from) > 0.5 && <path d={arc(Math.min(from, angle), Math.max(from, angle))} stroke={color} className="knob-val" />}
        <circle cx={c} cy={c} r={r - 5} className="knob-cap" />
        <line x1={c} y1={c} x2={c + (px - c) * 0.7} y2={c + (py - c) * 0.7} className="knob-ptr" />
      </svg>
      <span className="knob-label">{label}</span>
    </div>
  )
}
