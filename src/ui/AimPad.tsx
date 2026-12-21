import { useRef } from 'react'

/** A round pad for aiming a throw: drag from the middle (up is away from you), the distance is the throw, let go to throw.
 *  The knob moves through a ref, not React state, so a 120 Hz pointer does not re-render anything. */
export function AimPad({ onAim, onEnd }: { onAim: (x: number, y: number) => void; onEnd: (fire: boolean) => void }) {
  const ref = useRef<HTMLDivElement>(null), knob = useRef<HTMLDivElement>(null), down = useRef(false)
  const place = (x: number, y: number) => { if (knob.current) { knob.current.style.left = `calc(50% + ${x * 42}% - 18px)`; knob.current.style.top = `calc(50% - ${y * 42}% - 18px)` } }
  const drag = (e: React.PointerEvent) => {
    e.stopPropagation()
    const r = ref.current!.getBoundingClientRect(), R = r.width / 2
    let x = (e.clientX - (r.left + R)) / R, y = -(e.clientY - (r.top + R)) / R
    const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l }
    place(x, y); onAim(x, y)
  }
  const end = (fire: boolean) => { if (!down.current) return; down.current = false; place(0, 0); onEnd(fire) }
  return (
    <div className="pointer-events-auto absolute bottom-5 right-5 [@media(max-height:500px)]:bottom-2 z-20 flex flex-col items-center gap-1.5 select-none">
      <div
        ref={ref}
        role="group"
        aria-label="Aim the throw: drag, then let go"
        className="relative h-36 w-36 touch-none rounded-full border-2 border-cream/80 bg-cream/35 shadow-lg backdrop-blur-sm max-[560px]:h-28 max-[560px]:w-28 [@media(max-height:500px)]:h-28 [@media(max-height:500px)]:w-28"
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); down.current = true; drag(e) }}
        onPointerMove={(e) => { if (down.current) drag(e) }}
        onPointerUp={(e) => { e.stopPropagation(); end(true) }}
        onPointerCancel={() => end(false)}
        onLostPointerCapture={() => end(false)}
      >
        <div className="absolute inset-[22%] rounded-full border border-dashed border-cream/70" />
        <div ref={knob} className="absolute h-9 w-9 rounded-full bg-[#d5e64a] shadow-md ring-2 ring-white/80" style={{ left: 'calc(50% - 18px)', top: 'calc(50% - 18px)' }} />
      </div>
      <span className="rounded-full bg-cream/90 px-3 py-1 text-[11px] font-semibold text-moss">Drag to aim, let go to throw</span>
    </div>
  )
}
