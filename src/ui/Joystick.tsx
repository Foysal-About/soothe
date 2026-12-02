import { useEffect, useRef } from 'react'
import type { Brain } from '../character/brain'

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

export function useKeys(brain: Brain, on: boolean) {
  useEffect(() => {
    if (!on) return
    const down = new Set<string>()
    const map: Record<string, [number, number]> = { arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0], arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1] }
    const sync = () => {
      let x = 0, y = 0
      down.forEach((k) => { x += map[k][0]; y += map[k][1] })
      const m = Math.hypot(x, y) || 1
      brain.stick.x = x / m; brain.stick.y = y / m
    }
    const kd = (e: KeyboardEvent) => { const k = e.key.toLowerCase(); if (k in map) { e.preventDefault(); down.add(k); sync() } }
    const ku = (e: KeyboardEvent) => { down.delete(e.key.toLowerCase()); sync() }
    window.addEventListener('keydown', kd); window.addEventListener('keyup', ku)
    return () => { window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku) }
  }, [brain, on])
}
