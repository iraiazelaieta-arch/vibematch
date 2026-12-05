import { useEffect, useRef } from 'react'
import { peakDb } from '../audio/engine'

/** Vúmetro vertical de picos con retención. */
export function Meter({ analyser, height = 120 }: { analyser: AnalyserNode | null; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (!analyser) return
    let raf = 0
    let level = -60
    let hold = -60
    let holdT = 0
    const draw = () => {
      raf = requestAnimationFrame(draw)
      const cv = ref.current
      if (!cv) return
      const g = cv.getContext('2d')!
      const db = Math.max(-60, peakDb(analyser))
      level = db > level ? db : level - 1.2
      if (db >= hold) { hold = db; holdT = 40 } else if (--holdT < 0) hold -= 0.6
      const toY = (d: number) => cv.height * (1 - (d + 60) / 63)
      g.clearRect(0, 0, cv.width, cv.height)
      const segs = 24
      for (let i = 0; i < segs; i++) {
        const segDb = -60 + (i / segs) * 63
        const y = toY(segDb)
        const on = level >= segDb
        g.fillStyle = segDb > 0 ? '#ff3b3b' : segDb > -6 ? '#ffc23d' : '#3ee67a'
        g.globalAlpha = on ? 1 : 0.12
        g.fillRect(0, y - cv.height / segs + 1, cv.width, cv.height / segs - 1.5)
      }
      g.globalAlpha = 1
      g.fillStyle = hold > 0 ? '#ff3b3b' : '#fff'
      g.fillRect(0, toY(hold), cv.width, 2)
    }
    draw()
    return () => cancelAnimationFrame(raf)
  }, [analyser])
  return <canvas ref={ref} className="meter" width={8} height={height} />
}
