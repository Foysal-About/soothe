export interface Spot { x: number; y: number; face: 1 | -1 }
export interface Layout {
  vw: number
  vh: number
  portrait: boolean
  horizon: number
  top: number
  bottom: number
  pond: { x: number; y: number; rx: number; ry: number }
  pondL: Spot
  pondR: Spot
  grass: Spot
  tree: Spot
  start: Spot
  charBase: number
  scaleAt: (y: number) => number
}

export function makeLayout(w: number, h: number): Layout {
  const aspect = Math.max(0.4, w / h)
  const portrait = aspect < 0.9
  const vh = portrait ? 1400 : 900
  const vw = Math.round(vh * aspect)
  const horizon = vh * (portrait ? 0.3 : 0.36)
  const top = horizon + vh * 0.08
  const bottom = vh * 0.95
  const rx = portrait ? vw * 0.34 : Math.min(vw * 0.2, 340)
  const pond = { x: portrait ? vw * 0.52 : vw * 0.66, y: vh * (portrait ? 0.62 : 0.68), rx, ry: rx * 0.27 }
  const dy = pond.ry * 0.3
  const half = pond.rx * Math.sqrt(1 - (dy / pond.ry) ** 2)
  const by = pond.y + dy
  const charBase = (portrait ? 0.0015 : 0.0019) * vh
  const scaleAt = (y: number) => {
    const t = Math.min(1, Math.max(0, (y - top) / (bottom - top)))
    return charBase * (0.66 + 0.5 * t)
  }
  const gap = 30 * scaleAt(by)
  return {
    vw, vh, portrait, horizon, top, bottom, pond,
    pondL: { x: pond.x - half - gap, y: by, face: 1 },
    pondR: { x: pond.x + half + gap, y: by, face: -1 },
    grass: { x: vw * (portrait ? 0.5 : 0.36), y: vh * (portrait ? 0.84 : 0.82), face: 1 },
    tree: { x: vw * (portrait ? 0.3 : 0.24), y: vh * (portrait ? 0.56 : 0.6), face: 1 },
    start: { x: vw * (portrait ? 0.32 : 0.4), y: vh * (portrait ? 0.8 : 0.78), face: 1 },
    charBase, scaleAt,
  }
}

/** Does the segment pass through the (inflated) pond? */
function crossesPond(L: Layout, x0: number, y0: number, x1: number, y1: number) {
  const { x, y, rx, ry } = L.pond
  const a = rx * 1.08 + 20, b = ry * 1.25 + 14
  for (let i = 0; i <= 24; i++) {
    const t = i / 24
    const px = x0 + (x1 - x0) * t, py = y0 + (y1 - y0) * t
    if (((px - x) / a) ** 2 + ((py - y) / b) ** 2 < 1) return true
  }
  return false
}

/** Waypoints to walk from A to B without stepping into the pond. */
export function route(L: Layout, x0: number, y0: number, x1: number, y1: number) {
  if (!crossesPond(L, x0, y0, x1, y1)) return [{ x: x1, y: y1 }]
  const { x, y, rx, ry } = L.pond
  const front = (y0 + y1) / 2 >= y
  const cy = front ? Math.min(L.bottom - 4, y + ry * 1.5 + 30) : Math.max(L.top + 4, y - ry * 1.5 - 30)
  const left = { x: x - rx * 1.2 - 24, y: cy }
  const right = { x: x + rx * 1.2 + 24, y: cy }
  const d = (p: { x: number }, q: number) => Math.abs(p.x - q)
  const first = d(left, x0) <= d(right, x0) ? left : right
  const last = d(left, x1) <= d(right, x1) ? left : right
  const pts = first === last ? [first] : [first, last]
  return [...pts, { x: x1, y: y1 }]
}

export function clampGround(L: Layout, x: number, y: number) {
  const cx = Math.min(L.vw - 50, Math.max(50, x))
  let cy = Math.min(L.bottom, Math.max(L.top, y))
  const { x: px, y: py, rx, ry } = L.pond
  const a = rx * 1.04 + 10, b = ry * 1.2 + 8
  const k = ((cx - px) / a) ** 2 + ((cy - py) / b) ** 2
  if (k < 1) cy = cy >= py ? py + b : py - b // push out of the water
  return { x: cx, y: Math.min(L.bottom, Math.max(L.top, cy)) }
}
