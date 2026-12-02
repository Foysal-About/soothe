import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Character, makeRig } from '../character/Character'
import { world, type Brain } from '../character/brain'
import type { Layout } from './layout'
import { Backdrop, Defs, Light, Pond, buildProps, rng } from './Scene'

/** Butterflies wander on their own; the character follows them with its eyes. */
const Butterflies = memo(function Butterflies({ L }: { L: Layout }) {
  const refs = useRef<(SVGGElement | null)[]>([])
  useEffect(() => {
    const r = rng(5)
    const bf = [0, 1, 2].map((i) => ({ cx: L.vw * (0.25 + i * 0.25), cy: L.vh * (0.55 + r() * 0.2), a: r() * 6, b: r() * 6, sp: 0.25 + r() * 0.2 }))
    world.butterflies = bf.map((b) => ({ x: b.cx, y: b.cy }))
    let raf = 0, last = performance.now()
    const tick = (now: number) => {
      const t = now / 1000; last = now
      bf.forEach((b, i) => {
        const x = b.cx + Math.sin(t * b.sp + b.a) * L.vw * 0.18 + Math.sin(t * 1.7 + b.b) * 20
        const y = b.cy + Math.sin(t * b.sp * 1.3 + b.b) * L.vh * 0.1 + Math.sin(t * 2.3 + b.a) * 12
        world.butterflies[i].x = x; world.butterflies[i].y = y
        const dir = Math.cos(t * b.sp + b.a) >= 0 ? 1 : -1
        refs.current[i]?.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${dir} 1)`)
      })
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick); void last
    return () => { cancelAnimationFrame(raf); world.butterflies = [] }
  }, [L])
  const cols = ['#ffd96a', '#c9b3f5', '#ffffff']
  return (
    <g pointerEvents="none">
      {cols.map((c, i) => (
        <g key={i} ref={(el) => { refs.current[i] = el }}>
          <g className="wing" style={{ animationDelay: `${i * 0.07}s` }}>
            <ellipse cx="-6" cy="-3" rx="7" ry="5" fill={c} /><ellipse cx="6" cy="-3" rx="7" ry="5" fill={c} />
            <ellipse cx="-4" cy="4" rx="5" ry="4" fill={c} opacity=".85" /><ellipse cx="4" cy="4" rx="5" ry="4" fill={c} opacity=".85" />
          </g>
          <rect x="-1" y="-6" width="2" height="12" rx="1" fill="#4a3b3b" />
        </g>
      ))}
    </g>
  )
})

interface Props { brain: Brain; L: Layout; onBackgroundTap?: () => void; running: boolean }

export function World({ brain, L, onBackgroundTap, running }: Props) {
  const svgRef = useRef<SVGSVGElement>(null)
  const charRef = useRef<SVGGElement>(null)
  const [ripples, setRipples] = useState<{ id: number; x: number; y: number }[]>([])
  const [hearts, setHearts] = useState<{ id: number; x: number; y: number; dx: number }[]>([])
  const [layer, setLayer] = useState(0)
  const props = useMemo(() => buildProps(L), [L])
  const ys = useRef<number[]>([])
  ys.current = props.map((p) => p.y)
  const nid = useRef(0)

  useEffect(() => {
    const quiet = matchMedia('(prefers-reduced-motion: reduce)').matches
    brain.ev.ripple = (x, y) => {
      const id = nid.current++
      setRipples((r) => [...r.slice(-3), { id, x, y }])
      setTimeout(() => setRipples((r) => r.filter((q) => q.id !== id)), 3600)
    }
    brain.ev.heart = (x, y) => {
      const batch = [0, 1, 2].map((i) => ({ id: nid.current++, x: x + (i - 1) * 22, y: y - i * 8, dx: (i - 1) * 18 }))
      setHearts((h) => [...h, ...batch])
      setTimeout(() => setHearts((h) => h.filter((q) => !batch.includes(q))), 2000)
    }
    brain.ev.layer = (y) => setLayer(ys.current.filter((v) => v < y).length)
    void quiet
    return () => { brain.ev.ripple = brain.ev.heart = brain.ev.layer = undefined }
  }, [brain])

  // animation loop: brain -> pose -> rig (direct DOM, no React renders)
  useEffect(() => {
    const root = charRef.current!
    const rig = makeRig(root)
    let raf = 0, last = performance.now(), alive = true
    const tick = (now: number) => {
      if (!alive) return
      const dt = (now - last) / 1000; last = now
      if (running) rig(brain.update(dt, now / 1000))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    const vis = () => { last = performance.now() }
    document.addEventListener('visibilitychange', vis)
    return () => { alive = false; cancelAnimationFrame(raf); document.removeEventListener('visibilitychange', vis) }
  }, [brain, running])

  const toWorld = useCallback((e: { clientX: number; clientY: number }) => {
    const svg = svgRef.current!
    const m = svg.getScreenCTM()!.inverse()
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m)
    return { x: p.x, y: p.y }
  }, [])

  const onMove = (e: React.PointerEvent) => {
    const p = toWorld(e); world.pointer = { x: p.x, y: p.y, at: performance.now() / 1000 }
  }
  const onDown = (e: React.PointerEvent) => {
    const p = toWorld(e)
    world.pointer = { x: p.x, y: p.y, at: performance.now() / 1000 }
    onBackgroundTap?.()
    const s = L.scaleAt(brain.y)
    const lying = brain.posture === 'lie'
    const w = (lying ? 120 : 52) * s, hgt = (lying ? 45 : 135) * s
    if (Math.abs(p.x - brain.x) < w + 14 && p.y > brain.y - hgt - 14 && p.y < brain.y + 14) return brain.tap()
    const { x, y, rx, ry } = L.pond
    if (((p.x - x) / rx) ** 2 + ((p.y - y) / ry) ** 2 < 1) return brain.pondTouched(p.x, p.y)
    if (p.y > L.top - 6) brain.walkTo(p.x, p.y)
  }

  const before = props.slice(0, layer), after = props.slice(layer)
  return (
    <svg ref={svgRef} viewBox={`0 0 ${L.vw} ${L.vh}`} preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full touch-none"
      onPointerMove={onMove} onPointerDown={onDown} role="img" aria-label="A peaceful meadow with a pond. Momo, a small round creature, wanders and rests.">
      <Defs />
      <Backdrop L={L} />
      <Pond L={L} ripples={ripples} />
      {[...before.map((p) => p.node), <g key="char" ref={charRef}><Character /></g>, ...after.map((p) => p.node)]}
      <Butterflies L={L} />
      {hearts.map((h) => (
        <g key={h.id} transform={`translate(${h.x} ${h.y}) scale(1.6)`} pointerEvents="none"><path className="heart" d="M0 6 C-10 -2 -8 -12 0 -7 C8 -12 10 -2 0 6z" fill="#f48aa0" style={{ ['--hx' as string]: `${h.dx}px` }} /></g>
      ))}
      <Light L={L} />
    </svg>
  )
}
