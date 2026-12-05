interface Props {
  value: number
  min?: number
  max?: number
  step?: number
  onChange: (v: number) => void
  vertical?: boolean
  className?: string
  title?: string
  defaultValue?: number
}

export function Fader({ value, min = 0, max = 1, step = 0.001, onChange, vertical, className = '', title, defaultValue }: Props) {
  return (
    <input
      type="range"
      className={`fader ${vertical ? 'vertical' : 'horizontal'} ${className}`}
      min={min}
      max={max}
      step={step}
      value={value}
      title={title}
      onChange={(e) => onChange(Number(e.target.value))}
      onDoubleClick={() => defaultValue !== undefined && onChange(defaultValue)}
    />
  )
}
