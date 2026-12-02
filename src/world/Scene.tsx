import { memo, type ReactNode } from 'react'
import type { Layout } from './layout'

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

const inPond = (L: Layout, x: number, y: number, pad = 1.18) =>
  ((x - L.pond.x) / (L.pond.rx * pad + 20)) ** 2 + ((y - L.pond.y) / (L.pond.ry * pad + 16)) ** 2 < 1

/* ---------------- props ---------------- */
export const Tree = memo(function Tree({ x, y, s, d = 6 }: { x: number; y: number; s: number; d?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <ellipse cx="46" cy="6" rx="120" ry="20" fill="#2f5a3a" opacity=".2" />
      <path d="M-13 4 C-9 -40 -12 -90 -7 -150 L9 -150 C12 -90 10 -40 15 4 Z" fill="#9b7556" />
      <path d="M3 4 C6 -40 4 -90 8 -150 L9 -150 C12 -90 10 -40 15 4 Z" fill="#84603f" opacity=".6" />
      <g className="sway" style={{ ['--d' as string]: `${d}s` }}>
        <circle cx="-48" cy="-168" r="58" fill="#6aae6b" />
        <circle cx="52" cy="-176" r="60" fill="#6aae6b" />
        <circle cx="0" cy="-214" r="68" fill="#7bbd72" />
        <circle cx="-4" cy="-156" r="62" fill="#82c577" />
        <circle cx="-22" cy="-228" r="34" fill="#9bd584" opacity=".9" />
        <circle cx="38" cy="-190" r="26" fill="#9bd584" opacity=".7" />
        <circle cx="-62" cy="-150" r="22" fill="#5a9d60" opacity=".55" />
      </g>
    </g>
  )
})

export const Rock = memo(function Rock({ x, y, s, moss = true }: { x: number; y: number; s: number; moss?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <ellipse cx="14" cy="4" rx="64" ry="11" fill="#2f5a3a" opacity=".22" />
      <path d="M-54 2 C-62 -30 -40 -68 0 -72 C40 -74 66 -42 58 2 Z" fill="#b6b2ad" />
      <path d="M-20 -70 C20 -76 56 -48 56 -10 C30 -40 0 -48 -20 -70z" fill="#cfcbc4" opacity=".75" />
      <path d="M-54 2 C-62 -22 -52 -40 -40 -48 C-34 -20 -30 -6 -20 2z" fill="#928e8b" opacity=".6" />
      <circle cx="-18" cy="-38" r="3.5" fill="#8f8b88" opacity=".6" /><circle cx="14" cy="-26" r="2.5" fill="#8f8b88" opacity=".6" />
      {moss && <path d="M-46 -26 C-30 -62 10 -72 30 -66 C14 -58 0 -50 -6 -36 C-20 -40 -34 -32 -46 -26z" fill="#7fbf7a" />}
    </g>
  )
})

export const Bush = memo(function Bush({ x, y, s, c = '#6fb36f' }: { x: number; y: number; s: number; c?: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <ellipse cx="10" cy="4" rx="62" ry="10" fill="#2f5a3a" opacity=".2" />
      <circle cx="-26" cy="-22" r="26" fill={c} /><circle cx="22" cy="-26" r="30" fill={c} />
      <circle cx="-2" cy="-40" r="28" fill="#7fc47a" /><circle cx="-34" cy="-14" r="14" fill="#5ea163" opacity=".6" />
      <circle cx="10" cy="-50" r="10" fill="#9bd584" opacity=".8" />
    </g>
  )
})

const PETALS = ['#fff6e2', '#f7b6c6', '#c9b6f0', '#ffd870', '#ffffff']
export const Flower = memo(function Flower({ x, y, s, c, d, delay }: { x: number; y: number; s: number; c: number; d: number; delay: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <g className="sway-s" style={{ ['--d' as string]: `${d}s`, ['--delay' as string]: `-${delay}s` }}>
        <path d="M0 0 Q2 -10 0 -20" stroke="#5a9d60" strokeWidth="2.2" fill="none" strokeLinecap="round" />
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

export const Reed = memo(function Reed({ x, y, s, d }: { x: number; y: number; s: number; d: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <g className="sway-s" style={{ ['--d' as string]: `${d}s` }}>
        <path d="M0 0 Q-3 -30 -2 -60" stroke="#6ea46f" strokeWidth="3" fill="none" strokeLinecap="round" />
        <path d="M6 0 Q10 -26 14 -50" stroke="#7fb57c" strokeWidth="3" fill="none" strokeLinecap="round" />
        <ellipse cx="-2" cy="-66" rx="4" ry="11" fill="#9a6d4a" />
      </g>
    </g>
  )
})

/* ---------------- pond ---------------- */
export const Pond = memo(function Pond({ L, ripples }: { L: Layout; ripples: { id: number; x: number; y: number }[] }) {
  const { x, y, rx, ry } = L.pond
  return (
    <g>
      <ellipse cx={x} cy={y + 8} rx={rx + 22} ry={ry + 12} fill="#2f5a3a" opacity=".16" />
      <ellipse cx={x} cy={y + 3} rx={rx + 14} ry={ry + 8} fill="#e6d6ae" />
      <ellipse cx={x} cy={y + 1} rx={rx + 6} ry={ry + 4} fill="#cdb98a" />
      <ellipse cx={x} cy={y} rx={rx} ry={ry} fill="url(#water)" />
      <clipPath id="pondClip"><ellipse cx={x} cy={y} rx={rx} ry={ry} /></clipPath>
      <g clipPath="url(#pondClip)">
        <ellipse cx={x - rx * 0.1} cy={y - ry * 0.35} rx={rx * 0.6} ry={ry * 0.35} fill="#fff" opacity=".28" />
        <ellipse cx={x + rx * 0.35} cy={y - ry * 0.55} rx={rx * 0.3} ry={ry * 0.18} fill="#fff" opacity=".2" />
        <ellipse cx={x} cy={y + ry * 0.65} rx={rx * 0.9} ry={ry * 0.35} fill="#3f93b8" opacity=".35" />
        {[0.25, 0.45, 0.62, 0.78].map((k, i) => (
          <rect key={i} className="shimmer" x={x - rx * 0.6 + i * rx * 0.28} y={y - ry * 0.55 + k * ry * 0.9} width={rx * 0.3} height="2.5" rx="1.2" fill="#fff"
            style={{ ['--d' as string]: `${4 + i * 1.3}s`, ['--delay' as string]: `-${i * 1.7}s` }} />
        ))}
        {ripples.map((r) => (
          <g key={r.id}>
            {[0, 0.35, 0.7].map((dl) => (
              <ellipse key={dl} className="ripple" cx={r.x} cy={r.y} rx="86" ry="23" fill="none" stroke="#fff" strokeWidth="2.6" style={{ animationDelay: `${dl}s`, opacity: 0 }} />
            ))}
          </g>
        ))}
      </g>
      {[[-0.5, 0.1, 1], [0.3, -0.25, 0.8], [0.55, 0.3, 0.9]].map(([a, b, k], i) => (
        <g key={i} transform={`translate(${x + rx * a} ${y + ry * b}) scale(${k})`}>
          <ellipse rx="19" ry="6.4" fill="#6fb46d" /><path d="M0 0 L19 -2 L19 2z" fill="#4b9fbf" opacity=".85" />
          {i !== 1 && <><circle cx="-2" cy="-3" r="4.4" fill="#f9c7d4" /><circle cx="-2" cy="-4" r="2" fill="#ffe9a8" /></>}
        </g>
      ))}
    </g>
  )
})

/* ---------------- backdrop ---------------- */
const hills = (vw: number, base: number, amp: number, seed: number, fill: string) => {
  const r = rng(seed), n = 7
  let d = `M0 ${base + 400} L0 ${base}`
  const pts = Array.from({ length: n + 1 }, (_, i) => [(vw / n) * i, base - r() * amp])
  pts.forEach(([px, py], i) => { if (i) { const [qx, qy] = pts[i - 1]; d += ` C${qx + vw / n / 2} ${qy} ${px - vw / n / 2} ${py} ${px} ${py}` } })
  d += ` L${vw} ${base + 400} Z`
  return <path d={d} fill={fill} />
}

export const Backdrop = memo(function Backdrop({ L }: { L: Layout }) {
  const { vw, vh, horizon } = L
  const r = rng(7)
  const clouds = [0.09, 0.17, 0.05, 0.22].map((yy, i) => ({ y: yy * vh, s: 0.7 + r() * 0.8, d: 150 + i * 40, delay: -i * 55 }))
  const patches = Array.from({ length: 16 }, () => ({ x: r() * vw, y: L.top + r() * (vh - L.top), rx: 90 + r() * 200, l: r() > 0.5 }))
  return (
    <g>
      <rect width={vw} height={horizon + 80} fill="url(#sky)" />
      <circle cx={vw * 0.14} cy={vh * 0.07} r={vh * 0.5} fill="url(#sun)" />
      {clouds.map((c, i) => (
        <g key={i} className="cloud" style={{ ['--vw' as string]: `${vw + 200}px`, ['--d' as string]: `${c.d}s`, ['--delay' as string]: `${c.delay}s` }}>
          <g transform={`translate(0 ${c.y}) scale(${c.s})`} opacity=".92">
            <ellipse cx="0" cy="0" rx="90" ry="22" fill="#fff" /><circle cx="-20" cy="-14" r="30" fill="#fff" /><circle cx="26" cy="-20" r="38" fill="#fff" /><circle cx="60" cy="-6" r="24" fill="#fff" />
            <ellipse cx="6" cy="14" rx="80" ry="10" fill="#dbeef7" opacity=".7" />
          </g>
        </g>
      ))}
      {[0, 1, 2].map((i) => (
        <g key={i} className="bird" style={{ ['--vw' as string]: `${vw + 200}px`, ['--d' as string]: `${46 + i * 14}s`, ['--delay' as string]: `-${i * 17}s`, ['--dy' as string]: `${-20 - i * 18}px` }}>
          <g transform={`translate(0 ${vh * (0.12 + i * 0.05)}) scale(${0.8 + i * 0.15})`}>
            <g className="bird-wing" style={{ animationDelay: `${i * 0.11}s` }}><path d="M0 0 Q-8 -8 -18 -3 Q-8 -3 0 2z" fill="#4a5a63" /><path d="M0 0 Q8 -8 18 -3 Q8 -3 0 2z" fill="#4a5a63" /></g>
          </g>
        </g>
      ))}
      {hills(vw, horizon - 10, 70, 3, '#b9dcc9')}
      {hills(vw, horizon + 24, 50, 11, '#a6d4a3')}
      <rect y={horizon + 20} width={vw} height={vh} fill="url(#meadow)" />
      {/* distant tree line */}
      {Array.from({ length: Math.round(vw / 90) }, (_, i) => {
        const tx = (i + 0.3 + r() * 0.5) * 90, ts = 0.7 + r() * 0.6
        return <g key={i} transform={`translate(${tx} ${horizon + 40 + r() * 14}) scale(${ts})`}><rect x="-3" y="-20" width="6" height="22" fill="#7d6a52" opacity=".7" /><circle cx="0" cy="-34" r="20" fill="#7fbf84" /><circle cx="-8" cy="-28" r="14" fill="#8ccb8c" /></g>
      })}
      {patches.map((p, i) => <ellipse key={i} cx={p.x} cy={p.y} rx={p.rx} ry={p.rx * 0.2} fill={p.l ? '#c8ea9a' : '#4f9a5c'} opacity={p.l ? 0.3 : 0.18} />)}
      {/* dappled shade from the big tree */}
      <ellipse cx={L.tree.x + 40} cy={L.tree.y + 8} rx="190" ry="34" fill="#2f6a46" opacity=".16" />
    </g>
  )
})

export const Defs = memo(function Defs() {
  return (
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#9fd6ee" /><stop offset=".6" stopColor="#cdeaf0" /><stop offset="1" stopColor="#eef6e3" /></linearGradient>
      <radialGradient id="sun"><stop offset="0" stopColor="#fff6d0" stopOpacity=".95" /><stop offset=".35" stopColor="#fff2c2" stopOpacity=".35" /><stop offset="1" stopColor="#fff2c2" stopOpacity="0" /></radialGradient>
      <linearGradient id="meadow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#a7d98f" /><stop offset=".35" stopColor="#8ccb83" /><stop offset="1" stopColor="#62aa68" /></linearGradient>
      <linearGradient id="water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#a6dcec" /><stop offset="1" stopColor="#62b4d2" /></linearGradient>
      <linearGradient id="beamG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff7d6" stopOpacity=".28" /><stop offset="1" stopColor="#fff7d6" stopOpacity="0" /></linearGradient>
      <radialGradient id="vig" cx=".5" cy=".5" r=".75"><stop offset=".62" stopColor="#1d3a2a" stopOpacity="0" /><stop offset="1" stopColor="#1d3a2a" stopOpacity=".3" /></radialGradient>
      <radialGradient id="fgBush" cx=".5" cy=".4" r=".7"><stop offset="0" stopColor="#5ea663" /><stop offset="1" stopColor="#3f8450" /></radialGradient>
    </defs>
  )
})

/* ---------------- overlay light ---------------- */
export const Light = memo(function Light({ L }: { L: Layout }) {
  const { vw, vh } = L
  const r = rng(21)
  return (
    <g pointerEvents="none">
      {[0, 1, 2].map((i) => (
        <polygon key={i} className="beam" fill="url(#beamG)" style={{ animationDelay: `-${i * 3}s`, animationDuration: `${8 + i * 2}s` }}
          points={`${vw * (0.04 + i * 0.1)},0 ${vw * (0.12 + i * 0.1)},0 ${vw * (0.5 + i * 0.16)},${vh} ${vw * (0.3 + i * 0.16)},${vh}`} />
      ))}
      {Array.from({ length: 16 }, (_, i) => (
        <circle key={i} className="mote" cx={r() * vw} cy={vh * (0.5 + r() * 0.45)} r={1.6 + r() * 2.2} fill="#fffbe0"
          style={{ ['--d' as string]: `${10 + r() * 10}s`, ['--delay' as string]: `-${r() * 14}s`, ['--dx' as string]: `${(r() - 0.4) * 80}px` }} />
      ))}
      {/* foreground bushes frame the scene and add depth */}
      <ellipse cx={-30} cy={vh + 20} rx={vw * 0.2} ry={vh * 0.13} fill="url(#fgBush)" opacity=".95" />
      <ellipse cx={vw * 0.06} cy={vh + 50} rx={vw * 0.14} ry={vh * 0.1} fill="#4a9558" opacity=".9" />
      <ellipse cx={vw + 20} cy={vh + 10} rx={vw * 0.18} ry={vh * 0.12} fill="url(#fgBush)" opacity=".95" />
      <rect width={vw} height={vh} fill="url(#vig)" />
    </g>
  )
})

export function buildProps(L: Layout): { y: number; node: ReactNode }[] {
  const r = rng(Math.round(L.vw) * 7 + (L.portrait ? 1 : 2))
  const out: { y: number; node: ReactNode }[] = []
  const span = L.bottom - L.top
  const k = L.portrait ? 0.8 : 1
  let id = 0
  const add = (y: number, node: ReactNode) => out.push({ y, node: <g key={id++}>{node}</g> })

  add(L.tree.y + 10, <Tree x={L.tree.x - 95 * k} y={L.tree.y + 10} s={(L.portrait ? 0.95 : 1.35)} />)
  add(L.top + span * 0.12, <Tree x={L.vw * 0.93} y={L.top + span * 0.12} s={L.portrait ? 0.7 : 0.9} d={7} />)
  add(L.top + span * 0.02, <Tree x={L.vw * (L.portrait ? 0.72 : 0.5)} y={L.top + span * 0.03} s={L.portrait ? 0.5 : 0.6} d={5} />)
  add(L.top + span * 0.16, <Rock x={L.vw * (L.portrait ? 0.14 : 0.36)} y={L.top + span * 0.12} s={(L.portrait ? 0.9 : 1.5)} />)

  // rocks + reeds on the rim of the pond
  const { x, y, rx, ry } = L.pond
  const rims = [[250, 0.9], [150, 0.6], [30, 0.7], [335, 0.8], [110, 0.55]]
  rims.forEach(([a, sc]) => {
    const ang = (a * Math.PI) / 180
    const px = x + Math.cos(ang) * (rx + 18), py = y - Math.sin(ang) * (ry + 8) + 4
    add(py, <Rock x={px} y={py} s={sc * (L.portrait ? 0.5 : 0.7)} moss={a > 100 && a < 250} />)
  })
  ;[255, 235, 285, 300, 70, 100].forEach((a, i) => {
    const ang = (a * Math.PI) / 180
    const px = x + Math.cos(ang) * (rx * 0.97), py = y - Math.sin(ang) * (ry * 0.95)
    add(py + 2, <Reed x={px} y={py} s={0.7 + (i % 3) * 0.15} d={3.5 + i * 0.4} />)
  })

  const free = (px: number, py: number) => !inPond(L, px, py, 1.3)
  for (let i = 0; i < 6; i++) {
    const px = r() * L.vw, py = L.top + r() * span * 0.7
    if (free(px, py)) add(py, <Bush x={px} y={py} s={(0.6 + r() * 0.6) * k} c={i % 2 ? '#6fb36f' : '#5fa56a'} />)
  }
  for (let i = 0; i < 34; i++) {
    const px = r() * L.vw, py = L.top + 12 + r() * (span - 10)
    if (free(px, py)) add(py, <Flower x={px} y={py} s={(0.8 + r() * 0.7) * (0.7 + (py - L.top) / span * 0.6)} c={Math.floor(r() * 5)} d={3 + r() * 3} delay={r() * 5} />)
  }
  for (let i = 0; i < 80; i++) {
    const px = r() * L.vw, py = L.top + r() * (span + 20)
    if (free(px, py)) add(py, <Tuft x={px} y={py} s={(0.8 + r() * 0.9) * (0.7 + (py - L.top) / span * 0.8)} d={2.5 + r() * 3} delay={r() * 4} c={r() > 0.5 ? '#5ea860' : '#78bb6c'} />)
  }
  return out.sort((a, b) => a.y - b.y)
}
