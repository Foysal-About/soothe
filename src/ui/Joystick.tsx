import { useEffect, useRef } from 'react'

const TRAVEL = 0.34 // max knob travel, as a share of the base's width, so the big and small bases feel the same
const DEAD = 0.08 // a resting thumb a few pixels off centre does not move anyone
const NAV_H = 64, NAV_X = 148 // the bottom row of chips starts here (App's nav has pl-[148px]); the touch zone leaves it free
const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches

/**
 * Touch stick. On touch screens it floats: a thumb anywhere in the lower-left zone puts the stick under it (no hunting for
 * a fixed circle), and it slides back to its resting spot when let go. With a mouse it is the plain fixed stick.
 */
export function Joystick({ onMove, clip = true }: { onMove: (x: number, y: number) => void; /** leave the bottom chip row free (off where there is no row) */ clip?: boolean }) {
  const zone = useRef<HTMLDivElement>(null)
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
  const start = (e: React.PointerEvent) => {
    if (id.current !== null) return
    id.current = e.pointerId; e.currentTarget.setPointerCapture(e.pointerId)
    if (coarse && zone.current && base.current) { // float: centre the stick under the thumb, kept inside the zone
      const z = zone.current.getBoundingClientRect(), w = base.current.offsetWidth, h = w / 2
      const x = Math.min(z.width - h, Math.max(h, e.clientX - z.left)), y = Math.min(z.height - h, Math.max(h, e.clientY - z.top))
      Object.assign(base.current.style, { transition: 'none', left: `${x - h}px`, top: `${y - h}px`, bottom: 'auto' })
    }
    update(e)
  }
  const end = () => {
    if (id.current === null) return // pointerup and lostpointercapture both land here
    id.current = null
    knob.current!.style.transform = 'translate(0,0)'
    if (coarse && base.current) Object.assign(base.current.style, { transition: 'left .25s ease, top .25s ease', left: '', top: '', bottom: '' })
    onMove(0, 0)
  }
  // switching apps mid-push may never deliver the pointerup: let go, or the stick stays held and ignores the next thumb
  const endRef = useRef(end); endRef.current = end
  useEffect(() => { const f = () => { if (document.hidden) endRef.current() }; document.addEventListener('visibilitychange', f); return () => document.removeEventListener('visibilitychange', f) }, [])
  const stick = (
    <div
      ref={base}
      role="group" aria-label="Movement stick. On a keyboard use WASD or the arrow keys."
      className={`absolute bottom-[max(1.1rem,env(safe-area-inset-bottom))] left-4 h-[124px] w-[124px] touch-none rounded-full bg-cream/45 backdrop-blur-sm shadow-[0_8px_22px_-10px_rgba(47,74,54,.5),inset_0_0_0_2px_rgba(47,74,54,.12)] sm:left-8 sm:h-[140px] sm:w-[140px] ${coarse ? 'pointer-events-none' : ''}`}
      {...(coarse ? {} : { onPointerDown: start, onPointerMove: (e: React.PointerEvent) => { if (id.current === e.pointerId) update(e) }, onPointerUp: end, onPointerCancel: end, onLostPointerCapture: end })}
    >
      <div ref={knob} className="pointer-events-none absolute left-1/2 top-1/2 -ml-[27px] -mt-[27px] h-[54px] w-[54px] rounded-full bg-moss/90 shadow-[0_3px_0_#1d3023]" />
    </div>
  )
  if (!coarse) return stick
  return (
    <div
      ref={zone}
      className="absolute bottom-0 left-0 h-[min(58vh,340px)] w-[min(44vw,360px)] touch-none"
      style={clip ? { clipPath: `polygon(0 0, 100% 0, 100% calc(100% - ${NAV_H}px), ${NAV_X}px calc(100% - ${NAV_H}px), ${NAV_X}px 100%, 0 100%)` } : undefined}
      onPointerDown={start} onPointerMove={(e) => { if (id.current === e.pointerId) update(e) }}
      onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
    >
      {stick}
    </div>
  )
}
