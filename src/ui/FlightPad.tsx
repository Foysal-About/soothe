import { useRef } from 'react'

const Wing = () => (
  <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M2.5 15.5c3.2.6 6.2-.4 8.2-3 1.7-2.2 4.4-3.6 8.3-3.5-.4 2.7-1.7 4.7-3.6 5.8 1.6.1 3-.2 4.6-1-1.2 3.4-4.4 5.6-8.2 5.6-3.8 0-7.4-1.6-9.3-3.9Z" />
    <path d="M8 16.2c2.2-.3 4.2-1.5 5.6-3.4" />
  </svg>
)

/** The wing button beside the stick, and on the other side a jump button on foot or (while flying) hold-to-climb / hold-to-descend pads. */
export function FlightPad({ flying, onToggle, onLift, onJump, altOnly }: { flying: boolean; onToggle: () => void; onLift: (v: number) => void; onJump?: () => void; /** only the climb/descend pads (the helicopter) */ altOnly?: boolean }) {
  const held = useRef<number | null>(null)
  const hold = (v: number) => ({
    onPointerDown: (e: React.PointerEvent) => { e.currentTarget.setPointerCapture(e.pointerId); held.current = e.pointerId; onLift(v) },
    onPointerUp: () => { held.current = null; onLift(0) },
    onPointerCancel: () => { held.current = null; onLift(0) },
    onLostPointerCapture: () => { if (held.current !== null) { held.current = null; onLift(0) } },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  })
  return (
    <>
      {!altOnly && <button
        onClick={onToggle} aria-pressed={flying} aria-label={flying ? 'Land' : 'Take flight (F)'} title={flying ? 'Land (F)' : 'Fly (F)'}
        className={`fly-btn absolute bottom-[max(1.1rem,env(safe-area-inset-bottom))] left-[calc(1rem+132px)] grid h-12 w-12 touch-none place-items-center rounded-full shadow-[0_8px_22px_-10px_rgba(47,74,54,.5)] transition-colors sm:left-[calc(2rem+148px)] sm:h-14 sm:w-14 ${flying ? 'bg-moss text-cream' : 'bg-cream/85 text-moss'}`}
      ><Wing /></button>}
      {!flying && onJump && (
        <button
          className="fly-btn absolute bottom-[max(1.1rem,env(safe-area-inset-bottom))] right-4 grid h-14 w-14 touch-none select-none place-items-center rounded-full bg-cream/60 text-moss shadow-[0_8px_22px_-10px_rgba(47,74,54,.5)] backdrop-blur-sm active:bg-moss active:text-cream sm:right-8 [@media(max-height:500px)]:h-12 [@media(max-height:500px)]:w-12"
          aria-label="Jump (Space)" title="Jump (Space)"
          onPointerDown={(e) => { e.preventDefault(); onJump() }} onContextMenu={(e) => e.preventDefault()}
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 19V7" /><path d="M6.5 11.5 12 6l5.5 5.5" /><path d="M7 21h10" /></svg>
        </button>
      )}
      {flying && (
        <div className="absolute bottom-[max(1.1rem,env(safe-area-inset-bottom))] right-4 flex flex-col gap-2 sm:right-8" role="group" aria-label="Altitude">
          <button className="fly-btn grid h-14 w-14 touch-none select-none place-items-center rounded-full bg-cream/85 text-moss shadow-[0_8px_22px_-10px_rgba(47,74,54,.5)] active:bg-moss active:text-cream" aria-label="Rise (hold)" {...hold(1)}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M6 14l6-6 6 6" /></svg>
          </button>
          <button className="fly-btn grid h-14 w-14 touch-none select-none place-items-center rounded-full bg-cream/85 text-moss shadow-[0_8px_22px_-10px_rgba(47,74,54,.5)] active:bg-moss active:text-cream" aria-label="Descend (hold)" {...hold(-1)}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M6 10l6 6 6-6" /></svg>
          </button>
        </div>
      )}
    </>
  )
}
