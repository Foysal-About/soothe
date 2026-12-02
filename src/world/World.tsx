import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Character, makeRig } from '../character/Character'
import { world, type Brain } from '../character/brain'
import type { Layout } from './layout'
import { Backdrop, Defs, Light, Pond, buildChunk, rng } from './Scene'

export type CamMode = 'third' | 'first'

/** Butterflies drift around wherever the camera is; the character follows them with its eyes. */
const Butterflies = memo(function Butterflies({ L, camX }: { L: Layout; camX: React.RefObject<{ x: number }> }) {
  const refs = useRef<(SVGGElement | null)[]>([])
  useEffect(() => {
    const r = rng(5)
    const bf = [0, 1, 2].map((i) => ({ ox: (i - 1) * L.vw * 0.28, cy: L.vh * (0.55 + r() * 0.2), a: r() * 6, b: r() * 6, sp: 0.25 + r() * 0.2 }))
    world.butterflies = bf.map(() => ({ x: 0, y: 0 }))
    let raf = 0
    const tick = (now: number) => {
      const t = now / 1000
      bf.forEach((b, i) => {
        const x = camX.current.x + b.ox + Math.sin(t * b.sp + b.a) * L.vw * 0.12 + Math.sin(t * 1.7 + b.b) * 20
        const y = b.cy + Math.sin(t * b.sp * 1.3 + b.b) * L.vh * 0.1 + Math.sin(t * 2.3 + b.a) * 12
        world.butterflies[i].x = x; world.butterflies[i].y = y
        const dir = Math.cos(t * b.sp + b.a) >= 0 ? 1 : -1
        refs.current[i]?.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${dir} 1)`)
      })
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(raf); world.butterflies = [] }
  }, [L, camX])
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

const chunkCache = new Map<string, ReturnType<typeof buildChunk>>()
const getChunk = (L: Layout, c: number) => {
  const key = `${L.vw}x${L.vh}:${c}`
  let v = chunkCache.get(key)
  if (!v) { if (chunkCache.size > 40) chunkCache.clear(); v = buildChunk(L, c); chunkCache.set(key, v) }
  return v
}

interface Props { brain: Brain; L: Layout; mode: CamMode; onBackgroundTap?: () => void }

export function World({ brain, L, mode, onBackgroundTap }: Props) {
  const svgRef = useRef<SVGSVGElement>(null)
  const camG = useRef<SVGGElement>(null)
  const worldG = useRef<SVGGElement>(null)
  const charRef = useRef<SVGGElement>(null)
  const [ripples, setRipples] = useState<{ id: number; x: number; y: number }[]>([])
  const [hearts, setHearts] = useState<{ id: number; x: number; y: number; dx: number }[]>([])
  const [layer, setLayer] = useState(0)
  const [chunk, setChunk] = useState(() => Math.floor(brain.x / L.vw))
  const cam = useRef({ x: brain.x, z: 1, fy: L.vh / 2, op: 1 })
  const modeRef = useRef(mode); modeRef.current = mode
  const nid = useRef(0)

  const chunks = useMemo(() => [chunk - 1, chunk, chunk + 1].map((c) => ({ c, ...getChunk(L, c) })), [L, chunk])
  const props = useMemo(() => chunks.flatMap((c) => c.props).sort((a, b) => a.y - b.y), [chunks])
  const ys = useRef<number[]>([]); ys.current = props.map((p) => p.y)
  useEffect(() => { setLayer(ys.current.filter((v) => v < brain.y).length) }, [props, brain])

  useEffect(() => {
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
    return () => { brain.ev.ripple = brain.ev.heart = brain.ev.layer = undefined }
  }, [brain])

  // main loop: brain -> pose -> rig + camera (direct DOM writes, no React renders per frame)
  useEffect(() => {
    const rig = makeRig(charRef.current!)
    const par = [...svgRef.current!.querySelectorAll<SVGGElement>('[data-par]')].map((el) => ({ el, k: +el.dataset.par! }))
    const { vw, vh, horizon } = L
    let raf = 0, last = performance.now(), alive = true, lastChunk = chunk
    const tick = (now: number) => {
      if (!alive) return
      const dt = Math.min(0.05, (now - last) / 1000); last = now
      const f = brain.update(dt, now / 1000)
      rig(f)
      const c = cam.current, first = modeRef.current === 'first'
      c.x += (f.x + (first ? 0 : Math.sign(f.facing) * vw * 0.06) - c.x) * (1 - Math.exp(-dt * (first ? 8 : 3.2)))
      const tz = first ? 1.75 : 1.3
      const tfy = first ? (f.y + horizon) / 2 + Math.sin(f.phase * 2) * 4 * f.walkW : Math.max(vh * 0.38, f.y - vh * 0.15)
      c.z += (tz - c.z) * (1 - Math.exp(-dt * 3)); c.fy += (tfy - c.fy) * (1 - Math.exp(-dt * 3))
      c.op += ((first ? 0 : 1) - c.op) * (1 - Math.exp(-dt * 6))
      camG.current!.setAttribute('transform', `translate(${vw / 2} ${vh / 2}) scale(${c.z.toFixed(4)}) translate(${-vw / 2} ${-c.fy.toFixed(1)})`)
      worldG.current!.setAttribute('transform', `translate(${(vw / 2 - c.x).toFixed(1)} 0)`)
      for (const { el, k } of par) {
        const m = (((c.x * k - vw / 2) % vw) + vw) % vw
        el.setAttribute('transform', `translate(${(-m).toFixed(1)} 0)`)
      }
      charRef.current!.style.opacity = c.op.toFixed(2)
      const cc = Math.floor(c.x / vw)
      if (cc !== lastChunk) { lastChunk = cc; setChunk(cc) }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => { alive = false; cancelAnimationFrame(raf) }
  }, [brain, L]) // eslint-disable-line react-hooks/exhaustive-deps

  const toWorld = useCallback((e: { clientX: number; clientY: number }) => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svgRef.current!.getScreenCTM()!.inverse())
    const { z, fy, x } = cam.current
    return { x: (p.x - L.vw / 2) / z + x, y: (p.y - L.vh / 2) / z + fy }
  }, [L])

  const onMove = (e: React.PointerEvent) => { const p = toWorld(e); world.pointer = { x: p.x, y: p.y, at: performance.now() / 1000 } }
  const onDown = (e: React.PointerEvent) => {
    const p = toWorld(e)
    world.pointer = { x: p.x, y: p.y, at: performance.now() / 1000 }
    onBackgroundTap?.()
    if (modeRef.current === 'first') return
    const s = L.scaleAt(brain.y), lying = brain.posture === 'lie'
    const w = (lying ? 120 : 52) * s, hgt = (lying ? 45 : 135) * s
    if (Math.abs(p.x - brain.x) < w + 14 && p.y > brain.y - hgt - 14 && p.y < brain.y + 14) return brain.tap()
    for (const pd of L.pondsNear(p.x)) if (((p.x - pd.x) / pd.rx) ** 2 + ((p.y - pd.y) / pd.ry) ** 2 < 1) return brain.pondTouched(p.x, p.y)
    if (p.y > L.top - 6) brain.walkTo(p.x, p.y)
  }

  const nodes = [...props.slice(0, layer).map((p) => p.node), <g key="char" ref={charRef}><Character /></g>, ...props.slice(layer).map((p) => p.node)]
  return (
    <svg ref={svgRef} viewBox={`0 0 ${L.vw} ${L.vh}`} preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full touch-none"
      onPointerMove={onMove} onPointerDown={onDown} role="img" aria-label="An endless twilight meadow with ponds. Momo, a small round creature, wanders and rests.">
      <Defs />
      <g ref={camG}>
        <Backdrop L={L} />
        <g ref={worldG}>
          {chunks.map((c) => c.floor)}
          {chunks.map((c) => { const p = L.pondAt(c.c); return p && <Pond key={`p${c.c}`} p={p} ripples={ripples} /> })}
          {nodes}
          <Butterflies L={L} camX={cam} />
          {hearts.map((h) => (
            <g key={h.id} transform={`translate(${h.x} ${h.y}) scale(1.6)`} pointerEvents="none"><path className="heart" d="M0 6 C-10 -2 -8 -12 0 -7 C8 -12 10 -2 0 6z" fill="#f48aa0" style={{ ['--hx' as string]: `${h.dx}px` }} /></g>
          ))}
        </g>
      </g>
      <Light L={L} />
    </svg>
  )
}
