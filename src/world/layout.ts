export interface Spot { x: number; y: number; face: 1 | -1 }
export interface Pond { x: number; y: number; rx: number; ry: number; k: number }
export interface Layout {
  vw: number
  vh: number
  portrait: boolean
  horizon: number
  top: number
  bottom: number
  pondAt: (k: number) => Pond | null
  pondsNear: (x: number) => Pond[]
  banks: (p: Pond) => { L: Spot; R: Spot }
  grassAt: (x: number) => Spot
  start: Spot
  fx: { tree: number; pond: number }
  charBase: number
  scaleAt: (y: number) => number
}

/** The world is endless sideways: it is built from screen-wide chunks, and every 3rd chunk holds a pond. */
export function makeLayout(w: number, h: number): Layout {
  const aspect = Math.max(0.4, w / h)
  const portrait = aspect < 0.9
  const vh = portrait ? 1400 : 900
  const vw = Math.round(vh * aspect)
  const horizon = vh * (portrait ? 0.3 : 0.36)
  const top = horizon + vh * 0.08
  const bottom = vh * 0.95
  const rx = portrait ? vw * 0.34 : Math.min(vw * 0.2, 340)
  const ry = rx * 0.27
  const py = vh * (portrait ? 0.62 : 0.68)
  const pfx = portrait ? 0.52 : 0.66
  const charBase = (portrait ? 0.0015 : 0.0019) * vh
  const scaleAt = (y: number) => {
    const t = Math.min(1, Math.max(0, (y - top) / (bottom - top)))
    return charBase * (0.66 + 0.5 * t)
  }
  const pondAt = (k: number): Pond | null => (((k % 3) + 3) % 3 === 0 ? { x: (k + pfx) * vw, y: py, rx, ry, k } : null)
  const pondsNear = (x: number) => {
    const c = Math.floor(x / vw), out: Pond[] = []
    for (let k = c - 3; k <= c + 3; k++) { const p = pondAt(k); if (p) out.push(p) }
    return out
  }
  const banks = (p: Pond) => {
    const dy = p.ry * 0.3, half = p.rx * Math.sqrt(1 - (dy / p.ry) ** 2), by = p.y + dy, gap = 30 * scaleAt(by)
    return { L: { x: p.x - half - gap, y: by, face: 1 as const }, R: { x: p.x + half + gap, y: by, face: -1 as const } }
  }
  const grassAt = (x: number): Spot => ({ x: (Math.floor(x / vw) + (portrait ? 0.5 : 0.36)) * vw, y: vh * (portrait ? 0.84 : 0.82), face: 1 })
  return {
    vw, vh, portrait, horizon, top, bottom, pondAt, pondsNear, banks, grassAt,
    start: { x: vw * (portrait ? 0.32 : 0.4), y: vh * (portrait ? 0.8 : 0.78), face: 1 },
    fx: { tree: portrait ? 0.3 : 0.24, pond: pfx },
    charBase, scaleAt,
  }
}

const inflated = (p: Pond, a: number, b: number, x: number, y: number) => ((x - p.x) / (p.rx * a + 20)) ** 2 + ((y - p.y) / (p.ry * b + 14)) ** 2 < 1

/** Waypoints to walk from A to B without stepping into a pond. */
export function route(L: Layout, x0: number, y0: number, x1: number, y1: number) {
  for (const p of L.pondsNear((x0 + x1) / 2)) {
    let hit = false
    for (let i = 0; i <= 24 && !hit; i++) { const t = i / 24; hit = inflated(p, 1.08, 1.25, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t) }
    if (!hit) continue
    const front = (y0 + y1) / 2 >= p.y
    const cy = front ? Math.min(L.bottom - 4, p.y + p.ry * 1.5 + 30) : Math.max(L.top + 4, p.y - p.ry * 1.5 - 30)
    const left = { x: p.x - p.rx * 1.2 - 24, y: cy }, right = { x: p.x + p.rx * 1.2 + 24, y: cy }
    const first = Math.abs(left.x - x0) <= Math.abs(right.x - x0) ? left : right
    const last = Math.abs(left.x - x1) <= Math.abs(right.x - x1) ? left : right
    return [...(first === last ? [first] : [first, last]), { x: x1, y: y1 }]
  }
  return [{ x: x1, y: y1 }]
}

export function inAnyPond(L: Layout, x: number, y: number) {
  return L.pondsNear(x).some((p) => ((x - p.x) / (p.rx * 1.04 + 10)) ** 2 + ((y - p.y) / (p.ry * 1.2 + 8)) ** 2 < 1)
}

export function clampGround(L: Layout, x: number, y: number) {
  let cy = Math.min(L.bottom, Math.max(L.top, y))
  for (const p of L.pondsNear(x)) {
    const a = p.rx * 1.04 + 10, b = p.ry * 1.2 + 8
    if (((x - p.x) / a) ** 2 + ((cy - p.y) / b) ** 2 < 1) cy = cy >= p.y ? p.y + b : p.y - b // push out of the water
  }
  return { x, y: Math.min(L.bottom, Math.max(L.top, cy)) }
}
