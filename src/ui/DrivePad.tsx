import { useRef } from 'react'

/** Touch driving controls beside the stick: hold Brake (the handbrake), tap Horn and Lights. The stick steers and drives. */
export function DrivePad({ kmh, lights, onBrake, onHorn, onLights }: { kmh: number; lights: boolean; onBrake: (v: number) => void; onHorn: () => void; onLights: () => void }) {
  const held = useRef<number | null>(null)
  const brake = {
    onPointerDown: (e: React.PointerEvent) => { e.currentTarget.setPointerCapture(e.pointerId); held.current = e.pointerId; onBrake(1) },
    onPointerUp: () => { held.current = null; onBrake(0) },
    onPointerCancel: () => { held.current = null; onBrake(0) },
    onLostPointerCapture: () => { if (held.current !== null) { held.current = null; onBrake(0) } },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  }
  const round = 'grid touch-none select-none place-items-center rounded-full bg-cream/85 text-moss shadow-[0_8px_22px_-10px_rgba(47,74,54,.5)] active:bg-moss active:text-cream'
  return (
    <div className="absolute bottom-[max(1.1rem,env(safe-area-inset-bottom))] right-4 flex items-end gap-2 sm:right-8" role="group" aria-label="Driving">
      <div className="mb-1 rounded-full bg-cream/90 px-3 py-1 text-sm font-bold tabular-nums text-moss">{kmh} <span className="text-xs font-semibold">km/h</span></div>
      <button className={`${round} h-12 w-12 sm:h-14 sm:w-14 ${lights ? '!bg-moss !text-cream' : ''}`} aria-pressed={lights} aria-label="Headlights" onClick={onLights}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M11 5a7 7 0 0 0 0 14c1 0 2-.4 2-1.5V6.5C13 5.4 12 5 11 5Z" /><path d="M17 8h4M17 12h4M17 16h4" /></svg>
      </button>
      <button className={`${round} h-12 w-12 sm:h-14 sm:w-14`} aria-label="Horn (H)" onClick={onHorn}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 10v4h3l5 4V6L7 10H4Z" /><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" /></svg>
      </button>
      <button className={`${round} h-16 w-16 text-sm font-bold sm:h-20 sm:w-20`} aria-label="Brake (hold)" {...brake}>Brake</button>
    </div>
  )
}
