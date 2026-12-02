import { useRef } from 'react'

const R = 46 // max knob travel (px)

export function Joystick({ onMove }: { onMove: (x: number, y: number) => void }) {
  const base = useRef<HTMLDivElement>(null)
  const knob = useRef<HTMLDivElement>(null)
  const id = useRef<number | null>(null)

  const update = (e: React.PointerEvent) => {
    const r = base.current!.getBoundingClientRect()
    let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2)
    const d = Math.hypot(dx, dy)
    if (d > R) { dx = (dx / d) * R; dy = (dy / d) * R }
    knob.current!.style.transform = `translate(${dx}px, ${dy}px)`
    onMove(dx / R, dy / R)
  }
  const end = () => {
    id.current = null
    knob.current!.style.transform = 'translate(0,0)'
    onMove(0, 0)
  }
  return (
    <div
      ref={base}
      role="application" aria-label="Move Momo. Drag, or use arrow keys / WASD."
      className="absolute bottom-[max(1.1rem,env(safe-area-inset-bottom))] left-4 h-[124px] w-[124px] touch-none rounded-full bg-cream/80 shadow-[0_8px_22px_-10px_rgba(47,74,54,.5),inset_0_0_0_2px_rgba(47,74,54,.12)] sm:left-8 sm:h-[140px] sm:w-[140px]"
      onPointerDown={(e) => { id.current = e.pointerId; e.currentTarget.setPointerCapture(e.pointerId); update(e) }}
      onPointerMove={(e) => { if (id.current === e.pointerId) update(e) }}
      onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
    >
      <div ref={knob} className="pointer-events-none absolute left-1/2 top-1/2 -ml-[27px] -mt-[27px] h-[54px] w-[54px] rounded-full bg-moss shadow-[0_3px_0_#1d3023] transition-transform duration-75" />
    </div>
  )
}

