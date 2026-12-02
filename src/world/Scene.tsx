import { memo, type ReactNode } from 'react'
import type { Layout, Pond as PondT } from './layout'

export function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const inPond = (p: PondT | null, x: number, y: number, pad = 1.18) =>
  !!p && ((x - p.x) / (p.rx * pad + 20)) ** 2 + ((y - p.y) / (p.ry * pad + 16)) ** 2 < 1

/* ---------------- props ---------------- */
export const Tree = memo(function Tree({ x, y, s, d = 6 }: { x: number; y: number; s: number; d?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <ellipse cx="46" cy="6" rx="120" ry="20" fill="#1c2a5a" opacity=".2" />
      <path d="M-13 4 C-9 -40 -12 -90 -7 -150 L9 -150 C12 -90 10 -40 15 4 Z" fill="#7a5a68" />
      <path d="M3 4 C6 -40 4 -90 8 -150 L9 -150 C12 -90 10 -40 15 4 Z" fill="#5e4258" opacity=".6" />
      <g className="sway" style={{ ['--d' as string]: `${d}s` }}>
        <circle cx="-48" cy="-168" r="58" fill="#8fb843" />
        <circle cx="52" cy="-176" r="60" fill="#8fb843" />
        <circle cx="0" cy="-214" r="68" fill="#a4cc4c" />
        <circle cx="-4" cy="-156" r="62" fill="#b3d856" />
        <circle cx="-22" cy="-228" r="34" fill="#d3ee72" opacity=".9" />
        <circle cx="38" cy="-190" r="26" fill="#d3ee72" opacity=".7" />
        <circle cx="-62" cy="-150" r="22" fill="#6a9a38" opacity=".55" />
      </g>
    </g>
  )
})

export const Rock = memo(function Rock({ x, y, s, moss = true }: { x: number; y: number; s: number; moss?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <ellipse cx="14" cy="4" rx="64" ry="11" fill="#1c2a5a" opacity=".22" />
      <path d="M-54 2 C-62 -30 -40 -68 0 -72 C40 -74 66 -42 58 2 Z" fill="#8f88ae" />
      <path d="M-20 -70 C20 -76 56 -48 56 -10 C30 -40 0 -48 -20 -70z" fill="#b4aed0" opacity=".75" />
      <path d="M-54 2 C-62 -22 -52 -40 -40 -48 C-34 -20 -30 -6 -20 2z" fill="#6c6590" opacity=".6" />
      <circle cx="-18" cy="-38" r="3.5" fill="#5f5880" opacity=".6" /><circle cx="14" cy="-26" r="2.5" fill="#5f5880" opacity=".6" />
      {moss && <path d="M-46 -26 C-30 -62 10 -72 30 -66 C14 -58 0 -50 -6 -36 C-20 -40 -34 -32 -46 -26z" fill="#9bd05a" />}
    </g>
  )
})

export const Bush = memo(function Bush({ x, y, s, c = '#86b747' }: { x: number; y: number; s: number; c?: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <ellipse cx="10" cy="4" rx="62" ry="10" fill="#1c2a5a" opacity=".2" />
      <circle cx="-26" cy="-22" r="26" fill={c} /><circle cx="22" cy="-26" r="30" fill={c} />
      <circle cx="-2" cy="-40" r="28" fill="#a0cc52" /><circle cx="-34" cy="-14" r="14" fill="#5f9a40" opacity=".6" />
      <circle cx="10" cy="-50" r="10" fill="#d3ee72" opacity=".8" />
    </g>
  )
})

const PETALS = ['#fff6e2', '#ff9fc4', '#8fd6ff', '#ffe24d', '#ffffff']
export const Flower = memo(function Flower({ x, y, s, c, d, delay }: { x: number; y: number; s: number; c: number; d: number; delay: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <g className="sway-s" style={{ ['--d' as string]: `${d}s`, ['--delay' as string]: `-${delay}s` }}>
        <path d="M0 0 Q2 -10 0 -20" stroke="#6a9a38" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        {[0, 72, 144, 216, 288].map((a) => <ellipse key={a} cx="0" cy="-26" rx="3.4" ry="5.2" transform={`rotate(${a} 0 -22)`} fill={PETALS[c]} />)}
        <circle cx="0" cy="-22" r="2.6" fill={c === 3 ? '#e0904a' : '#ffd25a'} />
      </g>
    </g>
  )
})

export const Tuft = memo(function Tuft({ x, y, s, d, delay, c }: { x: number; y: number; s: number; d: number; delay: number; c: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <g className="sway-s" style={{ ['--d' as string]: `${d}s`, ['--delay' as string]: `-${delay}s` }}>
        <path d="M-6 0 Q-9 -14 -13 -22 Q-4 -14 -2 0z" fill={c} /><path d="M-2 0 Q0 -20 -2 -30 Q5 -18 4 0z" fill={c} />
        <path d="M3 0 Q8 -12 14 -18 Q8 -8 8 0z" fill={c} />
      </g>
    </g>
  )
})

export const Mushroom = memo(function Mushroom({ x, y, s }: { x: number; y: number; s: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <ellipse cx="0" cy="2" rx="40" ry="12" fill="url(#cyan)" />
      <path d="M-5 0 Q-4 -22 -3 -34 L3 -34 Q4 -22 5 0z" fill="#8a5fd0" />
      <ellipse cx="0" cy="-36" rx="15" ry="9" fill="#6ff0ff" /><ellipse cx="-3" cy="-39" rx="7" ry="3.5" fill="#e8ffff" opacity=".8" />
      <circle className="mote" cx="0" cy="-48" r="2.4" fill="#caffff" style={{ ['--d' as string]: '5s' }} />
    </g>
  )
})

export const Reed = memo(function Reed({ x, y, s, d }: { x: number; y: number; s: number; d: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <g className="sway-s" style={{ ['--d' as string]: `${d}s` }}>
        <path d="M0 0 Q-3 -30 -2 -60" stroke="#4f9a5a" strokeWidth="3" fill="none" strokeLinecap="round" />
        <path d="M6 0 Q10 -26 14 -50" stroke="#6fb06a" strokeWidth="3" fill="none" strokeLinecap="round" />
        <ellipse cx="-2" cy="-66" rx="4" ry="11" fill="#9a6d4a" />
      </g>
    </g>
  )
})

/* ---------------- pond ---------------- */
export const Pond = memo(function Pond({ p, ripples }: { p: PondT; ripples: { id: number; x: number; y: number }[] }) {
  const { x, y, rx, ry, k: ck } = p
  return (
    <g>
      <ellipse cx={x} cy={y + 8} rx={rx + 22} ry={ry + 12} fill="#1c2a5a" opacity=".16" />
      <ellipse cx={x} cy={y + 3} rx={rx + 14} ry={ry + 8} fill="#d3e79e" />
      <ellipse cx={x} cy={y + 1} rx={rx + 6} ry={ry + 4} fill="#9fc872" />
      <ellipse cx={x} cy={y} rx={rx} ry={ry} fill="url(#water)" />
      <clipPath id={`pondClip${ck}`}><ellipse cx={x} cy={y} rx={rx} ry={ry} /></clipPath>
      <g clipPath={`url(#pondClip${ck})`}>
        <ellipse cx={x - rx * 0.1} cy={y - ry * 0.35} rx={rx * 0.6} ry={ry * 0.35} fill="#fff6c8" opacity=".34" />
        <ellipse cx={x + rx * 0.35} cy={y - ry * 0.55} rx={rx * 0.3} ry={ry * 0.18} fill="#fff" opacity=".2" />
        <ellipse cx={x} cy={y + ry * 0.65} rx={rx * 0.9} ry={ry * 0.35} fill="#3a4ab0" opacity=".35" />
        {[0.25, 0.45, 0.62, 0.78].map((k, i) => (
          <rect key={i} className="shimmer" x={x - rx * 0.6 + i * rx * 0.28} y={y - ry * 0.55 + k * ry * 0.9} width={rx * 0.3} height="2.5" rx="1.2" fill="#fff"
            style={{ ['--d' as string]: `${4 + i * 1.3}s`, ['--delay' as string]: `-${i * 1.7}s` }} />
        ))}
        {ripples.filter((r) => Math.abs(r.x - x) < rx).map((r) => (
          <g key={r.id}>
            {[0, 0.35, 0.7].map((dl) => (
              <ellipse key={dl} className="ripple" cx={r.x} cy={r.y} rx="86" ry="23" fill="none" stroke="#fff" strokeWidth="2.6" style={{ animationDelay: `${dl}s`, opacity: 0 }} />
            ))}
          </g>
        ))}
      </g>
      {[[-0.5, 0.1, 1], [0.3, -0.25, 0.8], [0.55, 0.3, 0.9]].map(([a, b, k], i) => (
        <g key={i} transform={`translate(${x + rx * a} ${y + ry * b}) scale(${k})`}>
          <ellipse rx="19" ry="6.4" fill="#79b84a" /><path d="M0 0 L19 -2 L19 2z" fill="#4b9fbf" opacity=".85" />
          {i !== 1 && <><circle cx="-2" cy="-3" r="4.4" fill="#f9c7d4" /><circle cx="-2" cy="-4" r="2" fill="#ffe9a8" /></>}
        </g>
      ))}
    </g>
  )
})

/* ---------------- backdrop ---------------- */
const hills = (vw: number, base: number, amp: number, seed: number, fill: string) => {
  const r = rng(seed), n = 7
  const pts = Array.from({ length: n + 1 }, (_, i) => [(vw / n) * i, base - r() * amp])
  pts[n][1] = pts[0][1] // periodic so the tile repeats seamlessly
  let d = `M0 ${base + 400} L0 ${pts[0][1]}`
  pts.forEach(([px, py], i) => { if (i) { const [qx, qy] = pts[i - 1]; d += ` C${qx + vw / n / 2} ${qy} ${px - vw / n / 2} ${py} ${px} ${py}` } })
  d += ` L${vw} ${base + 400} Z`
  return <path d={d} fill={fill} />
}

const Tiles = ({ vw, k, children }: { vw: number; k: number; children: ReactNode }) => (
  <g data-par={k}><g>{children}</g><g transform={`translate(${vw} 0)`}>{children}</g></g>
)

export const Backdrop = memo(function Backdrop({ L }: { L: Layout }) {
  const { vw, vh, horizon } = L
  const r = rng(7)
  const clouds = [0.09, 0.17, 0.05, 0.22].map((yy, i) => ({ y: yy * vh, s: 0.7 + r() * 0.8, d: 150 + i * 40, delay: -i * 55 }))
  const stars = Array.from({ length: 70 }, () => ({ x: r() * vw, y: r() * horizon * 0.95, r: 0.8 + r() * 1.6, d: 2 + r() * 4, dl: r() * 5 }))
  const trees = Array.from({ length: Math.round(vw / 90) }, (_, i) => ({ x: (i + 0.3 + r() * 0.5) * 90, s: 0.7 + r() * 0.6, y: horizon + 40 + r() * 14 }))
  return (
    <g>
      <rect x={-vw * 2} y={-vh * 2} width={vw * 5} height={horizon + 80 + vh * 2} fill="url(#sky)" />
      <Tiles vw={vw} k={0.02}>
        {stars.map((t, i) => <circle key={i} className="star" cx={t.x} cy={t.y} r={t.r} fill="#fff" style={{ ['--d' as string]: `${t.d}s`, ['--delay' as string]: `-${t.dl}s` }} />)}
      </Tiles>
      <circle cx={vw * 0.82} cy={vh * 0.13} r={vh * 0.32} fill="url(#sun)" />
      <circle cx={vw * 0.82} cy={vh * 0.13} r="34" fill="#fff6dc" /><circle cx={vw * 0.82 + 10} cy={vh * 0.13 - 6} r="30" fill="#f3e9c8" opacity=".5" />
      {clouds.map((c, i) => (
        <g key={i} className="cloud" style={{ ['--vw' as string]: `${vw + 200}px`, ['--d' as string]: `${c.d}s`, ['--delay' as string]: `${c.delay}s` }}>
          <g transform={`translate(0 ${c.y}) scale(${c.s})`} opacity=".3">
            <ellipse cx="0" cy="0" rx="90" ry="22" fill="#e4d4ff" /><circle cx="-20" cy="-14" r="30" fill="#fff" /><circle cx="26" cy="-20" r="38" fill="#fff" /><circle cx="60" cy="-6" r="24" fill="#fff" />
            <ellipse cx="6" cy="14" rx="80" ry="10" fill="#dbeef7" opacity=".7" />
          </g>
        </g>
      ))}
      <Tiles vw={vw} k={0.08}>{hills(vw, horizon - 10, 70, 3, '#4b3f8f')}</Tiles>
      <Tiles vw={vw} k={0.2}>{hills(vw, horizon + 24, 50, 11, '#3b6f8c')}</Tiles>
      <rect x={-vw * 2} y={horizon + 20} width={vw * 5} height={vh * 2} fill="url(#meadow)" />
      <Tiles vw={vw} k={0.45}>
        {trees.map((t, i) => <g key={i} transform={`translate(${t.x} ${t.y}) scale(${t.s})`}><rect x="-3" y="-20" width="6" height="22" fill="#3a2e5c" opacity=".7" /><circle cx="0" cy="-34" r="20" fill="#4f9c80" /><circle cx="-8" cy="-28" r="14" fill="#62b090" /></g>)}
      </Tiles>
    </g>
  )
})

export const Defs = memo(function Defs() {
  return (
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1b1850" /><stop offset=".5" stopColor="#4a3c9c" /><stop offset=".85" stopColor="#8a6cc8" /><stop offset="1" stopColor="#6fc4bc" /></linearGradient>
      <radialGradient id="sun"><stop offset="0" stopColor="#fff3d6" stopOpacity=".9" /><stop offset=".3" stopColor="#d9c8ff" stopOpacity=".3" /><stop offset="1" stopColor="#d9c8ff" stopOpacity="0" /></radialGradient><radialGradient id="pool"><stop offset="0" stopColor="#f6ff9a" stopOpacity=".55" /><stop offset="1" stopColor="#f6ff9a" stopOpacity="0" /></radialGradient><radialGradient id="cyan"><stop offset="0" stopColor="#7ff3ff" stopOpacity=".5" /><stop offset="1" stopColor="#7ff3ff" stopOpacity="0" /></radialGradient>
      <linearGradient id="meadow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#9ad45a" /><stop offset=".35" stopColor="#5db95c" /><stop offset="1" stopColor="#1d7462" /></linearGradient>
      <linearGradient id="water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#86dcee" /><stop offset="1" stopColor="#4a5cb8" /></linearGradient>
      <linearGradient id="beamG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff7d6" stopOpacity=".28" /><stop offset="1" stopColor="#fff7d6" stopOpacity="0" /></linearGradient>
      <radialGradient id="vig" cx=".5" cy=".5" r=".75"><stop offset=".62" stopColor="#1b1245" stopOpacity="0" /><stop offset="1" stopColor="#1b1245" stopOpacity=".5" /></radialGradient>
      <radialGradient id="fgBush" cx=".5" cy=".4" r=".7"><stop offset="0" stopColor="#4aa14e" /><stop offset="1" stopColor="#1b6650" /></radialGradient>
    </defs>
  )
})

/* ---------------- overlay light ---------------- */
export const Light = memo(function Light({ L }: { L: Layout }) {
  const { vw, vh } = L
  const r = rng(21)
  return (
    <g pointerEvents="none">
      <ellipse cx={vw * 0.3} cy={vh * 0.78} rx={vw * 0.28} ry={vh * 0.14} fill="url(#pool)" />
      <ellipse cx={vw * 0.72} cy={vh * 0.9} rx={vw * 0.3} ry={vh * 0.12} fill="url(#cyan)" />
      <ellipse cx={vw * 0.5} cy={vh * 0.5} rx={vw * 0.3} ry={vh * 0.1} fill="url(#pool)" opacity=".6" />
      {Array.from({ length: 16 }, (_, i) => (
        <circle key={i} className="mote" cx={r() * vw} cy={vh * (0.5 + r() * 0.45)} r={2 + r() * 2.6} fill="#f2ff8a"
          style={{ ['--d' as string]: `${10 + r() * 10}s`, ['--delay' as string]: `-${r() * 14}s`, ['--dx' as string]: `${(r() - 0.4) * 80}px` }} />
      ))}
      {/* foreground bushes frame the scene and add depth */}
      <ellipse cx={-30} cy={vh + 20} rx={vw * 0.2} ry={vh * 0.13} fill="url(#fgBush)" opacity=".95" />
      <ellipse cx={vw * 0.06} cy={vh + 50} rx={vw * 0.14} ry={vh * 0.1} fill="#2a7d55" opacity=".9" />
      <ellipse cx={vw + 20} cy={vh + 10} rx={vw * 0.18} ry={vh * 0.12} fill="url(#fgBush)" opacity=".95" />
      <rect width={vw} height={vh} fill="url(#vig)" />
    </g>
  )
})

export function buildChunk(L: Layout, c: number): { floor: ReactNode; props: { y: number; node: ReactNode }[] } {
  const ox = c * L.vw
  const r = rng((Math.round(L.vw) * 7 + (L.portrait ? 1 : 2)) ^ Math.imul(c + 1000, 2654435761))
  const pond = L.pondAt(c)
  const out: { y: number; node: ReactNode }[] = []
  const span = L.bottom - L.top
  const k = L.portrait ? 0.8 : 1
  let id = 0
  const add = (y: number, node: ReactNode) => out.push({ y, node: <g key={`${c}-${id++}`}>{node}</g> })
  const X = (f: number) => ox + L.vw * f
  const ty = L.vh * (L.portrait ? 0.56 : 0.6)

  add(ty + 10, <Tree x={X(L.fx.tree) - 95 * k} y={ty + 10} s={L.portrait ? 0.95 : 1.35} />)
  add(L.top + span * 0.12, <Tree x={X(0.93)} y={L.top + span * 0.12} s={L.portrait ? 0.7 : 0.9} d={7} />)
  add(L.top + span * 0.02, <Tree x={X(L.portrait ? 0.72 : 0.5)} y={L.top + span * 0.03} s={L.portrait ? 0.5 : 0.6} d={5} />)
  add(L.top + span * 0.16, <Rock x={X(L.portrait ? 0.14 : 0.36)} y={L.top + span * 0.12} s={L.portrait ? 0.9 : 1.5} />)
  if (!pond) { // no pond here: a grove and a boulder fill the space
    add(L.top + span * 0.5, <Tree x={X(0.68)} y={L.top + span * 0.5} s={L.portrait ? 0.8 : 1.1} d={6.5} />)
    add(L.top + span * 0.78, <Rock x={X(0.82)} y={L.top + span * 0.78} s={L.portrait ? 0.7 : 1} />)
    add(L.top + span * 0.35, <Bush x={X(0.56)} y={L.top + span * 0.35} s={1.1 * k} />)
  }
  if (pond) {
    const { x, y, rx, ry } = pond
    ;[[250, 0.9], [150, 0.6], [30, 0.7], [335, 0.8], [110, 0.55]].forEach(([a, sc]) => {
      const ang = (a * Math.PI) / 180
      const px = x + Math.cos(ang) * (rx + 18), py = y - Math.sin(ang) * (ry + 8) + 4
      add(py, <Rock x={px} y={py} s={sc * (L.portrait ? 0.5 : 0.7)} moss={a > 100 && a < 250} />)
    })
    ;[255, 235, 285, 300, 70, 100].forEach((a, i) => {
      const ang = (a * Math.PI) / 180
      const px = x + Math.cos(ang) * (rx * 0.97), py = y - Math.sin(ang) * (ry * 0.95)
      add(py + 2, <Reed x={px} y={py} s={0.7 + (i % 3) * 0.15} d={3.5 + i * 0.4} />)
    })
  }
  ;[[0.18, 0.84], [0.44, 0.93], [0.83, 0.82], [0.9, 0.62], [0.08, 0.7]].forEach(([fx, fy]) => {
    const mx = X(L.portrait ? Math.min(0.92, fx + 0.05) : fx), my = L.vh * fy
    if (!inPond(pond, mx, my, 1.3)) add(my, <Mushroom x={mx} y={my} s={L.portrait ? 1.1 : 1.3} />)
  })
  const free = (px: number, py: number) => !inPond(pond, px, py, 1.3)
  for (let i = 0; i < 6; i++) {
    const px = ox + r() * L.vw, py = L.top + r() * span * 0.7
    if (free(px, py)) add(py, <Bush x={px} y={py} s={(0.6 + r() * 0.6) * k} c={i % 2 ? '#86b747' : '#6fa843'} />)
  }
  for (let i = 0; i < 34; i++) {
    const px = ox + r() * L.vw, py = L.top + 12 + r() * (span - 10)
    if (free(px, py)) add(py, <Flower x={px} y={py} s={(0.8 + r() * 0.7) * (0.7 + (py - L.top) / span * 0.6)} c={Math.floor(r() * 5)} d={3 + r() * 3} delay={r() * 5} />)
  }
  for (let i = 0; i < 80; i++) {
    const px = ox + r() * L.vw, py = L.top + r() * (span + 20)
    if (free(px, py)) add(py, <Tuft x={px} y={py} s={(0.8 + r() * 0.9) * (0.7 + (py - L.top) / span * 0.8)} d={2.5 + r() * 3} delay={r() * 4} c={r() > 0.5 ? '#6aa83e' : '#a8d85a'} />)
  }
  const floor = (
    <g key={`f${c}`}>
      {Array.from({ length: 16 }, (_, i) => {
        const rr = 90 + r() * 200, light = r() > 0.5
        return <ellipse key={i} cx={ox + r() * L.vw} cy={L.top + r() * (L.vh - L.top)} rx={rr * 1.2} ry={rr * 0.28} fill={light ? '#e8f78a' : '#1d6a5c'} opacity={light ? 0.3 : 0.18} />
      })}
      <ellipse cx={X(L.fx.tree) + 40} cy={ty + 8} rx="190" ry="34" fill="#1c3a6a" opacity=".16" />
    </g>
  )
  return { floor, props: out.sort((a, b) => a.y - b.y) }
}
