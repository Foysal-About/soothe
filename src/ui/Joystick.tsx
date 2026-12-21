import { useRef } from 'react'

const TRAVEL = 0.34 // max knob travel, as a share of the base's width, so the big and small bases feel the same
const DEAD = 0.08 // a resting thumb a few pixels off centre does not move anyone

export function Joystick({ onMove }: { onMove: (x: number, y: number) => void }) {
  const base = useRef<HTMLDivElement>(null)
  const knob = useRef<HTMLDivElement>(null)
  const id = useRef<number | null>(null)

  const update = (e: React.PointerEvent) => {
    const r = base.current!.getBoundingClientRect(), R = r.width * TRAVEL
    let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2)
    const d = Math.hypot(dx, dy)
    if (d > R) { dx = (dx / d) * R; dy = (dy / d) * R }
    knob.current!.style.transform = `translate(${dx}px, ${dy}px)`
    const m = Math.min(1, d / R), k = m < DEAD ? 0 : (m - DEAD) / (1 - DEAD) / m // rescale past the dead zone so full push is still 1
    onMove((dx / R) * k, (dy / R) * k)
  }
  const end = () => {
    if (id.current === null) return // pointerup and lostpointercapture both land here
    id.current = null
    knob.current!.style.transform = 'translate(0,0)'
    onMove(0, 0)
  }
  return (
    <div
      ref={base}
      role="group" aria-label="Movement stick. On a keyboard use WASD or the arrow keys."
      className="absolute bottom-[max(1.1rem,env(safe-area-inset-bottom))] left-4 h-[124px] w-[124px] touch-none rounded-full bg-cream/45 backdrop-blur-sm shadow-[0_8px_22px_-10px_rgba(47,74,54,.5),inset_0_0_0_2px_rgba(47,74,54,.12)] sm:left-8 sm:h-[140px] sm:w-[140px]"
      onPointerDown={(e) => { id.current = e.pointerId; e.currentTarget.setPointerCapture(e.pointerId); update(e) }}
      onPointerMove={(e) => { if (id.current === e.pointerId) update(e) }}
      onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
    >
      <div ref={knob} className="pointer-events-none absolute left-1/2 top-1/2 -ml-[27px] -mt-[27px] h-[54px] w-[54px] rounded-full bg-moss/90 shadow-[0_3px_0_#1d3023]" />
    </div>
  )
}

