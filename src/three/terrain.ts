import * as THREE from 'three'
import { fbm, mix, smoothstep } from './noise'
import { HOME, filler, hookAtlas, passCarve, passes, placeAt, placeLand } from './atlas'
import { RB, inRidge, ridgeCarve, ridgeDeck, ridgeFlat, ridgeRise, ridgeWater } from './ridge'
import { ALPENROSE, COVE, EDGE, FARMSTEAD, MERE, MOUNTAIN_ROAD_PTS, OBSERVATORY, RAIL_PTS, RIM, STATIONS, TARN, edgeR, outerIsland, outerShape, snowK, FARM, FROST } from './outer'
export { EDGE, edgeR, beyondEdge, STATIONS } from './outer'

/** Everything the world needs to know about the shape of the land. All distances in metres.
 *  `walk` is the old circle (placement searches still use it, so nothing old moves); the walkable edge is now the
 *  rounded square `edge` (see outer.ts and `beyondEdge`). */
export const WORLD = { size: 900, walk: 300, edge: EDGE }
/** the original meadow: its layout (trees, landmarks, the river table) is kept exactly as it was before the world grew */
export const CORE = 138
export const POND = { x: 48, z: -34, r: 15 }
export const HILLS = [
  { x: -62, z: -42, h: 12, r: 26 },
  { x: 34, z: 78, h: 8.5, r: 22 },
  { x: -40, z: 66, h: 7, r: 20 },
  { x: 100, z: 28, h: 10, r: 28 },
  // the countryside beyond the old meadow: rolling hills and two lookouts (far enough out that the old land is untouched)
  { x: -238, z: 76, h: 21, r: 36 }, { x: 245, z: 190, h: 25, r: 34 }, { x: 300, z: -70, h: 15, r: 36 }, { x: -80, z: 278, h: 18, r: 38 },
  { x: 60, z: -300, h: 18, r: 40 }, { x: -250, z: -210, h: 20, r: 42 }, { x: 262, z: 120, h: 12, r: 30 }, { x: 120, z: 272, h: 14, r: 36 },
]
const OLD_HILLS = 4

type P2 = [number, number]
export function spline(pts: P2[], per = 10): P2[] {
  const out: P2[] = []
  const g = (i: number) => pts[Math.max(0, Math.min(pts.length - 1, i))]
  for (let i = 0; i < pts.length - 1; i++) {
    for (let k = 0; k < per; k++) {
      const t = k / per, t2 = t * t, t3 = t2 * t
      const [p0, p1, p2, p3] = [g(i - 1), g(i), g(i + 1), g(i + 2)]
      out.push([0, 1].map((a) => 0.5 * (2 * p1[a] + (-p0[a] + p2[a]) * t + (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * t2 + (-p0[a] + 3 * p1[a] - 3 * p2[a] + p3[a]) * t3)) as P2)
    }
  }
  out.push(pts[pts.length - 1])
  return out
}

export const PATHS: P2[][] = [
  spline([[0, 0], [9, 13], [25, 22], [41, 16], [48, 2], [50, -12]]),
  spline([[0, 0], [-13, 9], [-31, 5], [-47, -9], [-58, -26]]),
  spline([[9, 13], [18, 38], [30, 62], [34, 74]]),
]
/** the river: leaves the pond to the south, bends west across the low meadow and slips out between the far hills */
export const RIVER: P2[] = spline([[49, -42], [55, -57], [48, -73], [31, -86], [12, -96], [-5, -107], [-25, -104], [-44, -95], [-63, -97], [-82, -94], [-104, -100], [-126, -113], [-148, -128]], 12)
export const RIVER_W = 5.2 // half-width of open water, metres
const RIVER_D = 1.45 // depth along the middle: deep enough to swim and to float a boat

function distToPoly(poly: P2[], x: number, z: number) {
  let best = 1e9
  for (let i = 0; i < poly.length - 1; i++) {
    const [ax, az] = poly[i], [bx, bz] = poly[i + 1]
    const dx = bx - ax, dz = bz - az
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)))
    const d = Math.hypot(x - (ax + dx * t), z - (az + dz * t))
    if (d < best) best = d
  }
  return best
}
export const pathDist = (x: number, z: number) => Math.min(...PATHS.map((p) => distToPoly(p, x, z)))

/** the land before water is carved out; `ring` is how far out the mountain wall begins */
function hLand(x: number, z: number, hills: number, m0: number, m1: number, square = false) {
  const r = Math.hypot(x, z), e = square ? edgeR(x, z) : r
  let h = (fbm(x * 0.008 + 10, z * 0.008 + 10, 3) - 0.45) * 14 + (fbm(x * 0.03, z * 0.03, 2) - 0.5) * 1.6
  for (let i = 0; i < hills; i++) { const b = HILLS[i]; const d = Math.hypot(x - b.x, z - b.z) / b.r; h += b.h * Math.exp(-d * d * 1.2) }
  h *= smoothstep(0, 28, r)
  const m = smoothstep(m0, m1, e)
  const ridge = 1 - Math.abs(2 * fbm(x * 0.012 + 3, z * 0.012 + 3, 4) - 1)
  return h + m * (18 + ridge * 44) + m * m * 40
}
/** how the meadow looked before the expansion: only the river's level table is computed from it, so the boat route never moves */
const hLegacy = (x: number, z: number) => hLand(x, z, OLD_HILLS, 150, 235)
/** the world as it is now: the old meadow, open countryside beyond it, the new regions in the corners, mountains only at the far rim */
const hShaped = (x: number, z: number) => outerShape(x, z, hLand(x, z, HILLS.length, RIM.m0, RIM.m1, true))
/** level pads eased into the outer land (the observatory shoulder, Alpenrose, the farmstead, the frozen tarn, the stations) */
const FLATS: { x: number; z: number; r: number; blend: number; y: number }[] = []
/** a level pad blended into the land (register at module load, before anything is built from the heights) */
export function addFlat(x: number, z: number, r: number, blend: number, y = hShaped(x, z)) { FLATS.push({ x, z, r, blend, y }); return y }
function hBase(x: number, z: number) {
  let h = hShaped(x, z)
  for (const f of FLATS) { const d = Math.hypot(x - f.x, z - f.z); if (d < f.r + f.blend) h = d <= f.r ? f.y : mix(f.y, h, smoothstep(f.r, f.r + f.blend, d)) }
  return h
}

const POND_LEVEL = hLegacy(POND.x, POND.z) - 0.35

function pondT(x: number, z: number) {
  const a = Math.atan2(z - POND.z, x - POND.x)
  return Math.hypot(x - POND.x, z - POND.z) / (POND.r * (1 + 0.18 * Math.sin(3 * a + 1) + 0.1 * Math.sin(5 * a + 2)))
}

/** terrain with the pond basin but without the stream channel */
function hNoStream(x: number, z: number) {
  let h = hBase(x, z)
  const t = pondT(x, z)
  const flat = h + (POND_LEVEL + 0.35 - h) * (1 - smoothstep(1, 3.2, t)) * 0.85
  const bowl = POND_LEVEL + 0.35 - 2.05 * (1 - smoothstep(0.25, 1.25, t))
  h = mix(flat, bowl, 1 - smoothstep(0.9, 1.5, t))
  for (const L of LAKES) { // the two big lakes of the countryside: the same shape of basin, a little wider
    if ((x - L.x) ** 2 + (z - L.z) ** 2 > (L.r * 2.8) ** 2) continue
    const lt = lakeT(L, x, z)
    let lf = h + (L.level + 0.35 - h) * (1 - smoothstep(1, 2.1, lt)) * 0.85
    if (L.tight && lt > 1.0) lf = Math.max(lf, L.level + 0.3 - 0.3 * smoothstep(1.7, 2.5, lt) - 2.5 * smoothstep(2.2, 2.8, lt)) // a dry bank: low ground beyond the shore never fills
    const lb = L.level + 0.35 - (L.depth ?? 2.4) * (1 - smoothstep(0.25, 1.25, lt))
    h = mix(lf, lb, 1 - smoothstep(0.9, 1.5, lt))
  }
  return h
}

/* river: arclength + a smoothed water level per vertex that never rises downstream, pinned to the pond at the source */
const RS: number[] = [0]
for (let i = 1; i < RIVER.length; i++) RS.push(RS[i - 1] + Math.hypot(RIVER[i][0] - RIVER[i - 1][0], RIVER[i][1] - RIVER[i - 1][1]))
const RL: number[] = (() => {
  const raw = RIVER.map(([x, z]) => hLegacy(x, z) - 0.55)
  // stay at pond level until the river is clear of the pond's water (pondT 1.8 is where waterLevel switches over), or the surface steps down there
  const out = RIVER.findIndex(([x, z]) => pondT(x, z) >= 1.9), s0 = RS[Math.max(0, out)]
  let lv = POND_LEVEL
  return raw.map((_, i) => {
    let a = 0, w = 0
    for (let j = 0; j < raw.length; j++) { const d = RS[j] - RS[i]; if (Math.abs(d) < 45) { const k = Math.exp(-d * d / 450); a += raw[j] * k; w += k } }
    lv = Math.min(lv, mix(a / w, POND_LEVEL, 1 - smoothstep(s0, s0 + 45, RS[i])))
    return lv
  })
})()
// a coarse grid of the river segments that can matter for each 12 m cell, so height() stays cheap away from the water
const CELL = 12, REACH = RIVER_W * 3.4, rGrid = new Map<number, number[]>()
for (let i = 0; i < RIVER.length - 1; i++) {
  const [ax, az] = RIVER[i], [bx, bz] = RIVER[i + 1]
  for (let cx = Math.floor((Math.min(ax, bx) - REACH) / CELL); cx <= Math.floor((Math.max(ax, bx) + REACH) / CELL); cx++)
    for (let cz = Math.floor((Math.min(az, bz) - REACH) / CELL); cz <= Math.floor((Math.max(az, bz) + REACH) / CELL); cz++) {
      const k = cx * 4096 + cz; let l = rGrid.get(k); if (!l) rGrid.set(k, (l = [])); l.push(i)
    }
}
export const RIVER_S = RS, RIVER_LEVEL = RL

/** the countryside's lakes. West: the river runs into it, so it holds the river's final level. East: a quiet mountain lake. */
export interface Lake { x: number; z: number; r: number; ph: number; level: number; name: string; /** basin depth below the shore flat (default 2.4) */ depth?: number; /** a warm sea lagoon (turquoise water) */ sea?: boolean; /** water only inside its own basin, never in low ground beyond the shore (the new lakes near the edge) */ tight?: boolean }
const lakeT = (L: Lake, x: number, z: number) => { const a = Math.atan2(z - L.z, x - L.x); return Math.hypot(x - L.x, z - L.z) / (L.r * (1 + 0.16 * Math.sin(3 * a + L.ph) + 0.1 * Math.sin(5 * a + L.ph * 1.7 + 2))) }
export const LAKES: Lake[] = [
  { x: -163, z: -138, r: 30, ph: 0.7, level: RL[RL.length - 1], name: 'Willow Lake' },
  { x: 110, z: -140, r: 28, ph: 2.1, level: hBase(110, -140) - 0.5, name: 'Mirror Lake' },
]
export { lakeT }
/** islands raised inside the lakes: a flat top about 1.2 m over the water, easing down to the lake bed. Swim out to them. */
export interface Island { x: number; z: number; r: number; top: number; name: string }
export const ISLANDS: Island[] = [
  { x: 119, z: -134, r: 9, top: LAKES[1].level + 1.25, name: 'Heron Isle' },
  { x: 98, z: -151, r: 5, top: LAKES[1].level + 1.0, name: 'Pebble Isle' },
  { x: -171, z: -130, r: 10, top: LAKES[0].level + 1.3, name: 'Willow Isle' },
]
const islandRise = (x: number, z: number, h: number) => {
  for (const I of ISLANDS) { const dx = x - I.x, dz = z - I.z; if (dx * dx + dz * dz > (I.r * 2.1) ** 2) continue; const d = Math.hypot(dx, dz); h = Math.max(h, mix(I.top, h, smoothstep(I.r * 0.6, I.r * 2, d))) }
  return h
}
/** distance to the river's middle line, the water level there and the distance along the river; null when far away */
export function riverAt(x: number, z: number) {
  const segs = rGrid.get(Math.floor(x / CELL) * 4096 + Math.floor(z / CELL)); if (!segs) return null
  let best = 1e9, lv = 0, s = 0
  for (const i of segs) {
    const [ax, az] = RIVER[i], [bx, bz] = RIVER[i + 1], dx = bx - ax, dz = bz - az
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)))
    const d = Math.hypot(x - (ax + dx * t), z - (az + dz * t))
    if (d < best) { best = d; lv = RL[i] + (RL[i + 1] - RL[i]) * t; s = RS[i] + (RS[i + 1] - RS[i]) * t }
  }
  return best < REACH ? { d: best, lv, s } : null
}

/** a level pad the land is eased onto (the cottage); registered once by landmarks.ts */
const PAD = { x: 0, z: 0, y: 0, r: 0, blend: 0 }
export function setPad(x: number, z: number, y: number, r: number, blend: number) { PAD.x = x; PAD.z = z; PAD.y = y; PAD.r = r; PAD.blend = blend }
/** lines cut level into the outer land: the railway bed and the upper mountain road (registered at the end of this module) */
interface Grade { pts: P2[]; y: number[]; w: number; blend: number; grid: Map<number, number[]>; inner: number }
const GRADES: Grade[] = []
function gradeNear(g: Grade, x: number, z: number) {
  const l = g.grid.get(Math.floor(x / 16) * 4096 + Math.floor(z / 16)); if (!l) return null
  let best = 1e9, y = 0
  for (const i of l) {
    const [ax, az] = g.pts[i], [bx, bz] = g.pts[i + 1], dx = bx - ax, dz = bz - az
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))), d = Math.hypot(x - (ax + dx * t), z - (az + dz * t))
    if (d < best) { best = d; y = g.y[i] + (g.y[i + 1] - g.y[i]) * t }
  }
  return { d: best, y }
}
function graded(x: number, z: number, h: number) {
  for (const g of GRADES) {
    const n = gradeNear(g, x, z); if (!n || n.d > g.w + g.blend) continue
    const k = (1 - smoothstep(g.w, g.w + g.blend, n.d)) * smoothstep(g.inner, g.inner + 25, Math.hypot(x, z))
    h = mix(h, n.y, k)
  }
  return h
}
/** the whole map before the passes: the meadow (eased into the wild mountains near its edge), a place's tile (atlas.ts), or wild mountain */
function baseLand(x: number, z: number) {
  const c = Math.max(Math.abs(x), Math.abs(z))
  if (c <= HOME) { const h = homeLand(x, z); return c > 410 ? mix(h, filler(x, z), smoothstep(410, HOME, c)) : h }
  const p = placeAt(x, z); return p ? placeLand(p, x - p.x, z - p.z, p.info.height(x - p.x, z - p.z)) : filler(x, z)
}
/** the ground itself, without any bridge deck over it (what the terrain mesh is built from); the passes are cut in out past 320 m */
export function landHeight(x: number, z: number) {
  const h = baseLand(x, z)
  return Math.abs(x) > 320 || Math.abs(z) > 320 ? passCarve(x, z, h) : h
}
/** the meadow's own land */
function homeLand(x: number, z: number) {
  let h = rawHeight(x, z)
  if (x < -190 && x > -412 && z > -120 && z < 68) { // Lumen Ridge: the valley levelled, the massif raised, the water cut in
    const k = ridgeFlat(x, z); if (k > 0) h = mix(h, RB, k)
    h = ridgeCarve(x, z, Math.max(h, ridgeRise(x, z)))
  }
  if (GRADES.length && (x * x + z * z > 280 * 280)) h = graded(x, z, h) // the railway bed and the mountain road, cut level into the outer hills
  h = outerIsland(x, z, islandRise(x, z, h))
  if (!PAD.r) return h
  const d = Math.hypot(x - PAD.x, z - PAD.z); if (d >= PAD.r + PAD.blend) return h
  return d <= PAD.r ? PAD.y : mix(PAD.y, h, smoothstep(PAD.r, PAD.r + PAD.blend, d))
}
/** a raised rectangle you can walk onto (the king bed): top at y, sloping down over `m` metres around it. f along yaw, r across. */
const RAISED = { on: false, x: 0, z: 0, s: 0, c: 1, hl: 0, hw: 0, y: 0, m: 1 }
export function setRaised(x: number, z: number, yaw: number, hl: number, hw: number, y: number, m: number) { Object.assign(RAISED, { on: true, x, z, s: Math.sin(yaw), c: Math.cos(yaw), hl, hw, y, m }) }
function raisedAt(x: number, z: number, base: number) {
  const dx = x - RAISED.x, dz = z - RAISED.z; if (dx * dx + dz * dz > 25) return -Infinity
  const f = dx * RAISED.s + dz * RAISED.c, r = dx * RAISED.c - dz * RAISED.s
  const d = Math.hypot(Math.max(Math.abs(r) - RAISED.hw, 0), Math.max(Math.abs(f) - RAISED.hl, 0)); if (d >= RAISED.m) return -Infinity
  return base + (RAISED.y - base) * (1 - d / RAISED.m)
}
/** flat walkable boards over water or air (jetties, the pier, the treehouse floor): a rectangle `hl` long (along yaw) and `hw` wide, top at y */
const DECKS: { x: number; z: number; s: number; c: number; hl: number; hw: number; y: number }[] = []
export function addDeck(x: number, z: number, yaw: number, hl: number, hw: number, y: number) { DECKS.push({ x, z, s: Math.sin(yaw), c: Math.cos(yaw), hl, hw, y }) }
function boardAt(x: number, z: number) {
  let y = -Infinity
  for (const d of DECKS) { const dx = x - d.x, dz = z - d.z; if (Math.abs(dx * d.s + dz * d.c) <= d.hl && Math.abs(dx * d.c - dz * d.s) <= d.hw && d.y > y) y = d.y }
  return y
}
/** where you can stand: the ground, or a bridge deck over it */
export function height(x: number, z: number) {
  const h = landHeight(x, z); if (Math.abs(x) > HOME || Math.abs(z) > HOME) return h // a place's own height already has its decks and bridges
  const d = ridgeDeck(x, z)
  return Math.max(h, deckAt(x, z), d ? d.y : -Infinity, RAISED.on ? raisedAt(x, z, h) : -Infinity, DECKS.length ? boardAt(x, z) : -Infinity)
}
function rawHeight(x: number, z: number) {
  const h = hNoStream(x, z), r = riverAt(x, z)
  if (!r) return h
  const W = RIVER_W, ds = r.d
  // a soft-sided channel with a low grassy lip, blended back into the land over a few metres
  const chan = r.lv - RIVER_D * (1 - smoothstep(0.2 * W, 1.05 * W, ds)) + 0.4 * smoothstep(0.95 * W, 1.9 * W, ds)
  const out = mix(chan, h, smoothstep(1.6 * W, 3.2 * W, ds))
  return pondT(x, z) < 2.2 ? Math.min(out, h) : out
}
/** water surface height at x,z if there is a pond or river there, else -Infinity */
export function waterLevel(x: number, z: number) {
  if (Math.abs(x) > HOME || Math.abs(z) > HOME) { const p = placeAt(x, z); return p ? p.info.water(x - p.x, z - p.z) : -Infinity }
  if (inRidge(x, z)) { const w = ridgeWater(x, z); if (w > -1e5) return w }
  if (pondT(x, z) < 1.8) return POND_LEVEL
  for (const L of LAKES) if ((x - L.x) ** 2 + (z - L.z) ** 2 < (L.r * 1.6) ** 2 && lakeT(L, x, z) < (L.tight ? 1.3 : 1.8)) return L.level
  const r = riverAt(x, z)
  if (r && r.d < RIVER_W * 1.3) return r.lv
  return -Infinity
}
export const waterDepth = (x: number, z: number) => Math.max(0, waterLevel(x, z) - height(x, z))
export const pondLevel = POND_LEVEL
export { pondT }

export function slope(x: number, z: number) {
  if (ridgeDeck(x, z)) return 0 // stones, the log and the bridge are narrower than the probe; their edges are guarded by the drop rule
  const e = 0.6
  return Math.hypot(height(x + e, z) - height(x - e, z), height(x, z + e) - height(x, z - e)) / (2 * e)
}

/** shore point of the pond nearest to (x,z) plus the outward direction there */
export function pondShore(x: number, z: number) {
  const a = Math.atan2(z - POND.z, x - POND.x), dx = Math.cos(a), dz = Math.sin(a)
  let r = POND.r * 1.6
  while (r > 0 && waterDepth(POND.x + dx * r, POND.z + dz * r) < 0.05) r -= 0.2
  return { x: POND.x + dx * r, z: POND.z + dz * r, dx, dz }
}


/* ---------------- bridges, roads, footpaths, biomes ---------------- */
export interface Bridge { x: number; z: number; yaw: number; len: number; w: number; kind: 'road' | 'foot'; ya: number; yb: number; rise: number; ax: number; az: number; bx: number; bz: number }
export const BRIDGES: Bridge[] = []
const BR_RAMP = 0.5
/** deck height at x,z if a bridge is overhead there, else -Infinity. Deck = straight line between the banks plus a gentle arch. */
/** Nightfall breaks one bridge: its middle (t 0.4..0.6) is not walkable while `b` is set (null = every bridge whole) */
export const BROKEN: { b: Bridge | null } = { b: null }
export function deckAt(x: number, z: number) {
  for (const b of BRIDGES) {
    const dx = x - b.ax, dz = z - b.az, ux = (b.bx - b.ax) / b.len, uz = (b.bz - b.az) / b.len
    const t = (dx * ux + dz * uz) / b.len, lat = Math.abs(-dx * uz + dz * ux)
    if (t < 0 || t > 1 || lat > b.w / 2 + BR_RAMP) continue
    if (b === BROKEN.b && t > 0.4 && t < 0.6) continue
    const y = b.ya + (b.yb - b.ya) * t + b.rise * Math.pow(Math.sin(Math.PI * t), 0.8)
    return lat > b.w / 2 ? y - (lat - b.w / 2) / BR_RAMP * 0.35 : y
  }
  return -Infinity
}
function addBridge(cx: number, cz: number, yaw: number, len: number, w: number, kind: 'road' | 'foot', clearance: number) {
  const ux = Math.sin(yaw), uz = Math.cos(yaw)
  const ax = cx - ux * len / 2, az = cz - uz * len / 2, bx = cx + ux * len / 2, bz = cz + uz * len / 2
  const ya = landHeight(ax, az) + 0.02, yb = landHeight(bx, bz) + 0.02
  const lv = waterLevel(cx, cz), mid = (ya + yb) / 2
  const rise = Math.max(0.9, (lv > -1e5 ? lv : mid) + clearance - mid)
  const b: Bridge = { x: cx, z: cz, yaw, len, w, kind, ya, yb, rise, ax, az, bx, bz }
  BRIDGES.push(b); return b
}
// a stone road bridge below the boat's reach, and a high wooden footbridge over the river's rowing stretch
addBridge(-96.5, -98.5, Math.atan2(-3, -38), 38, 6.4, 'road', 2.6)
addBridge(-34, -99, Math.atan2(7, 34), 36, 2.4, 'foot', 3.6)

/** the countryside road: one loop round the whole land, and a spur from the starting meadow. Splines through the waypoints. */
const roadSpline = (pts: P2[]) => spline(pts, 8)
export const ROADS: P2[][] = (() => {
  const b0 = BRIDGES[0], sIn = [b0.ax, b0.az] as P2, sOut = [b0.bx, b0.bz] as P2 // the road runs onto and off the bridge ends
  const spur = roadSpline([[-5, -9], [-13, -46], [-32, -72], [-62, -80], sIn])
  const loop = roadSpline([
    sOut, [-102, -148], [-88, -196], [-48, -234], [14, -250], [76, -238], [140, -204], [186, -160], [226, -100], [246, -34], [240, 36], [222, 102], [198, 152], [150, 196], [90, 226], [24, 236],
    [-40, 228], [-100, 212], [-150, 170], [-182, 112], [-186, 52], [-176, -4], [-150, -36], [-122, -60], [-104, -72], sIn,
  ])
  return [spur, loop]
})()
ROADS.push(roadSpline(MOUNTAIN_ROAD_PTS)) // up from the loop to Alpenrose and the observatory
export const ROAD_W = 3.2 // half-width
/** extra footpaths: from the old paths' ends and the roads to lookouts, picnic spots and the footbridge. Kept apart from PATHS so the old land is unchanged. */
export const WALKS: P2[][] = []
export function addWalk(pts: P2[]) { WALKS.push(spline(pts, 8)) }
// the footbridge path: from the end of the west path, across the river, to the riverside meadow beyond
addWalk([[-58, -26], [-54, -50], [-44, -68], [-33, -78], [-30.4, -81.4]])
addWalk([[-37.6, -116.6], [-34, -126], [-26, -138], [-14, -148]])
/** Emerald Hollow: a jungle valley east of the meadow, with a still pool crossed by a rope-and-plank footbridge and a dirt trail through the trees */
export const HOLLOW = { x: 190, z: 10, r: 62 }
export const POOL = { x: 205, z: 32 }
LAKES.push({ x: POOL.x, z: POOL.z, r: 11, ph: 1.3, level: hBase(POOL.x, POOL.z) - 0.6, name: 'Hollow Pool' })
addBridge(POOL.x, POOL.z, Math.PI / 2, 34, 2.4, 'foot', 1.2)
addWalk([[128, 4], [140, -2], [152, -8], [164, -4], [172, 6], [178, 20], [184, 30], [188, 32], [205, 32], [222, 32], [230, 26], [236, 14], [236, 0], [230, -12], [224, -22], [218, -28]])
export const HOLLOW_TRAIL = WALKS[WALKS.length - 1]
/** the deep trail: on from the first trail's end, south past the old ruins, up the east side and round the giant tree back to the pool */
addWalk([[218, -28], [212, -50], [204, -76], [214, -104], [236, -118], [258, -98], [266, -62], [270, -24], [268, 14], [262, 52], [250, 86], [232, 112], [208, 120], [188, 100], [178, 74], [182, 50], [188, 32]])
export const DEEP_TRAIL = WALKS[WALKS.length - 1]
/** the jungle reaches across the whole east side: a wide arc between the old meadow and the edge of the world (the first hollow
 *  inside it), about four times the first hollow's area. 0 outside, 1 deep in. Flower fields stay open as clearings. */
export const JUNGLE = { r0: 142, r1: 292, a: 0.08, half: 0.74, box: { x0: 110, x1: 300, z0: -190, z1: 200 } }
export function jungleK(x: number, z: number) {
  if (x < JUNGLE.box.x0 || x > JUNGLE.box.x1 || z < JUNGLE.box.z0 || z > JUNGLE.box.z1) return 0
  const r = Math.hypot(x, z), wob = fbm(x * 0.02 + 7, z * 0.02 + 3, 2) - 0.5
  const da = Math.abs(Math.atan2(z, x) - JUNGLE.a) + wob * 0.12
  const arc = smoothstep(JUNGLE.r0 - 4, JUNGLE.r0 + 12, r + wob * 14) * (1 - smoothstep(JUNGLE.r1 - 14, JUNGLE.r1, r + wob * 14)) * (1 - smoothstep(JUNGLE.half - 0.12, JUNGLE.half, da))
  const first = 1 - smoothstep(HOLLOW.r * 0.5, HOLLOW.r * 1.05, Math.hypot(x - HOLLOW.x, z - HOLLOW.z))
  return Math.max(arc, first) * (1 - fieldK(x, z))
}
const cellGrid = (polys: P2[][], reach: number, cell: number) => {
  const g = new Map<number, [number, number][]>()
  polys.forEach((pl, pi) => { for (let i = 0; i < pl.length - 1; i++) {
    const [ax, az] = pl[i], [bx, bz] = pl[i + 1]
    for (let cx = Math.floor((Math.min(ax, bx) - reach) / cell); cx <= Math.floor((Math.max(ax, bx) + reach) / cell); cx++)
      for (let cz = Math.floor((Math.min(az, bz) - reach) / cell); cz <= Math.floor((Math.max(az, bz) + reach) / cell); cz++) { const k = cx * 4096 + cz; let l = g.get(k); if (!l) g.set(k, (l = [])); l.push([pi, i]) }
  } })
  return g
}
const segDist = (a: P2, b: P2, x: number, z: number) => {
  const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)))
  return Math.hypot(x - (a[0] + dx * t), z - (a[1] + dz * t))
}
const roadGrid = cellGrid(ROADS, 24, 24)
/** distance to the nearest road's middle line (a big number away from any road) */
export function roadDist(x: number, z: number) {
  const l = roadGrid.get(Math.floor(x / 24) * 4096 + Math.floor(z / 24)); if (!l) return 99
  let best = 99
  for (const [pi, i] of l) { const d = segDist(ROADS[pi][i], ROADS[pi][i + 1], x, z); if (d < best) best = d }
  return best
}
let walkGrid: Map<number, [number, number][]> | null = null, walkN = -1
/** distance to the new footpaths */
export function walkDist(x: number, z: number) {
  if (walkN !== WALKS.length) { walkGrid = cellGrid(WALKS, 6, 24); walkN = WALKS.length }
  const l = walkGrid!.get(Math.floor(x / 24) * 4096 + Math.floor(z / 24)); if (!l) return 99
  let best = 99
  for (const [pi, i] of l) { const d = segDist(WALKS[pi][i], WALKS[pi][i + 1], x, z); if (d < best) best = d }
  return best
}
/** the old paths plus the new ones: what trees and grass keep off */
export const anyPathDist = (x: number, z: number) => Math.min(pathDist(x, z), walkDist(x, z))

/** flower fields: soft circles of meadow beside the road (fixed, so both partners and every device agree) */
export const FIELDS = [{ x: 150, z: -64, r: 46 }, { x: -118, z: 154, r: 42 }, { x: 78, z: 176, r: 40 }, { x: -118, z: -196, r: 36 }]
export function fieldK(x: number, z: number) {
  let k = 0
  for (const f of FIELDS) { const d = Math.hypot(x - f.x, z - f.z) / (f.r * (1 + 0.18 * Math.sin(Math.atan2(z - f.z, x - f.x) * 3 + f.x))); k = Math.max(k, 1 - smoothstep(0.65, 1, d)) }
  return k
}
/** 0 in open meadow, up to 1 deep in the woods: only out in the countryside, never in the old meadow */
export function forestK(x: number, z: number) {
  const r = Math.hypot(x, z)
  return smoothstep(0.43, 0.56, fbm(x * 0.0085 + 17, z * 0.0085 + 41, 3)) * smoothstep(CORE + 6, CORE + 40, r) * (1 - fieldK(x, z)) * smoothstep(5, 14, roadDist(x, z))
}
/** continuous grid coordinate (0..seg) of a world coordinate along one axis of the terrain mesh, for readers of the baked vertices */
export const gridMix = 0.5
const gridX = (u: number) => WORLD.size / 2 * (gridMix * u + (1 - gridMix) * u * u * u)
export function gridIndex(x: number, seg: number) {
  const target = x / (WORLD.size / 2); let u = target
  for (let i = 0; i < 12; i++) u -= (gridMix * u + (1 - gridMix) * u * u * u - target) / (gridMix + 3 * (1 - gridMix) * u * u)
  return (Math.min(1, Math.max(-1, u)) + 1) / 2 * seg
}

/* ---------------- the outer ring: new lakes, level pads, the railway and the mountain road ---------------- */
LAKES.push(
  { x: MERE.x, z: MERE.z, r: MERE.r, ph: 0.4, level: hBase(MERE.x, MERE.z) - 0.6, name: 'Long Mere', depth: 3.2, tight: true },
  { x: COVE.x, z: COVE.z, r: COVE.r, ph: 2.6, level: COVE.level, name: 'Palm Cove lagoon', depth: COVE.depth, sea: true, tight: true },
)
export const OBS_Y = addFlat(OBSERVATORY.x, OBSERVATORY.z, OBSERVATORY.r, 10)
addFlat(ALPENROSE.x, ALPENROSE.z, ALPENROSE.r * 0.8, 14)
export const TARN_Y = addFlat(TARN.x, TARN.z, TARN.r * 1.15, 26) + 0.05 // a wide blend: the shore eases up to the ice, so it can be walked onto
addFlat(FARMSTEAD.x, FARMSTEAD.z, 20, 12)
function makeGrade(pts: P2[], w: number, blend: number, inner: number, lift = 0): Grade {
  const w0 = w
  const S = [0]; for (let i = 1; i < pts.length; i++) S.push(S[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
  const raw = pts.map(([x, z]) => Math.max(landHeight(x, z), waterLevel(x, z) + 1.2)) // over water the bed stays above it
  const wet = pts.map(([x, z]) => { let w = -Infinity; for (let k = 0; k < 8; k++) { const a = k * 0.785; w = Math.max(w, waterLevel(x + Math.cos(a) * (w0 + blend), z + Math.sin(a) * (w0 + blend))) } return w + 1.0 })
  const y = raw.map((_, i) => { let a = 0, wt = 0; for (let j = 0; j < raw.length; j++) { const d = S[j] - S[i]; if (Math.abs(d) < 60) { const k = Math.exp(-d * d / 500); a += raw[j] * k; wt += k } } return Math.max(a / wt, wet[i]) + lift }) // never a trench the water could fill
  const grid = new Map<number, number[]>(), reach = w + blend
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1]
    for (let cx = Math.floor((Math.min(ax, bx) - reach) / 16); cx <= Math.floor((Math.max(ax, bx) + reach) / 16); cx++)
      for (let cz = Math.floor((Math.min(az, bz) - reach) / 16); cz <= Math.floor((Math.max(az, bz) + reach) / 16); cz++) { const k = cx * 4096 + cz; let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(i) }
  }
  return { pts, y, w, blend, grid, inner }
}
/** the railway, splined: points, distance along it and the level of its bed */
export const RAIL: P2[] = spline(RAIL_PTS, 12)
export const RAIL_S: number[] = [0]
for (let i = 1; i < RAIL.length; i++) RAIL_S.push(RAIL_S[i - 1] + Math.hypot(RAIL[i][0] - RAIL[i - 1][0], RAIL[i][1] - RAIL[i - 1][1]))
export const RAIL_LEN = RAIL_S[RAIL_S.length - 1]
const railGrade = makeGrade(RAIL, 2.6, 7, 0, 0.15)
GRADES.push(railGrade, makeGrade(ROADS[2], ROAD_W + 0.6, 6, 300))
{ // a footpath from the observatory shoulder down to Glass Tarn, cut level into the crags
  const tarnPath: P2[] = spline([[OBSERVATORY.x - 3, OBSERVATORY.z - 8], [276, -298], [271, -309], [TARN.x + 2, TARN.z + TARN.r * 0.9]], 8)
  addWalk([[OBSERVATORY.x - 3, OBSERVATORY.z - 8], [276, -298], [271, -309], [TARN.x + 2, TARN.z + TARN.r * 0.9]]); GRADES.push(makeGrade(tarnPath, 1.8, 5, 300))
}
export const RAIL_Y = railGrade.y
/** where the rail is at distance s along it (clamped to the line): position on the bed and the heading */
export function railAt(s: number, out = { x: 0, y: 0, z: 0, yaw: 0 }) {
  s = Math.max(0, Math.min(RAIL_LEN, s))
  let lo = 0, hi = RAIL_S.length - 1
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (RAIL_S[m] <= s) lo = m; else hi = m }
  const t = (s - RAIL_S[lo]) / (RAIL_S[hi] - RAIL_S[lo] || 1), a = RAIL[lo], b = RAIL[hi]
  out.x = a[0] + (b[0] - a[0]) * t; out.z = a[1] + (b[1] - a[1]) * t; out.y = RAIL_Y[lo] + (RAIL_Y[hi] - RAIL_Y[lo]) * t; out.yaw = Math.atan2(b[0] - a[0], b[1] - a[1])
  return out
}
/** distance to the railway's middle line (99 far away) */
export const railDist = (x: number, z: number) => gradeNear(railGrade, x, z)?.d ?? 99
{ // stations: the nearest point of the line to each name's spot
  const near = (x: number, z: number) => { let b = 0, bd = 1e9; RAIL.forEach((p, i) => { const d = Math.hypot(p[0] - x, p[1] - z); if (d < bd) { bd = d; b = i } }); return RAIL_S[b] }
  for (const [key, name, x, z] of [['hayfield', 'Hayfield', -262, 266], ['brookside', 'Brookside Halt', 0, 328], ['mere', 'Long Mere', 240, 258], ['alpenrose', 'Alpenrose', 238, -234]] as const) {
    const s0 = Math.max(14, Math.min(RAIL_LEN - 14, near(x, z))), p = railAt(s0)
    STATIONS.push({ key, name, s: s0, x: p.x, z: p.z, yaw: p.yaw })
  }
}
/** 0..1 how much of the farm's patchwork of crops is under x,z (0 on lanes, the farmstead, roads and the railway) */
/** places that keep the crops off (the dairy's grounds); pushed at load, before the terrain is built */
export const CROP_FREE: ((x: number, z: number) => boolean)[] = []
export function cropAt(x: number, z: number) {
  if (x > -120 || z < 120) return null
  if (CROP_FREE.some((f) => f(x, z))) return null
  const d = Math.hypot(x - FARM.x, z - FARM.z); if (d > FARM.r * 0.86) return null
  if (Math.hypot(x - FARMSTEAD.x, z - FARMSTEAD.z) < 34 || railDist(x, z) < 6 || roadDist(x, z) < 6 || walkDist(x, z) < 2.5) return null
  const c = Math.cos(0.35), s = Math.sin(0.35), u = x * c - z * s, v = x * s + z * c, cu = Math.floor(u / 28), cv = Math.floor(v / 19)
  const fu = u / 28 - cu, fv = v / 19 - cv
  if (fu < 0.05 || fu > 0.95 || fv < 0.07 || fv > 0.93) return null // grassy lanes between the fields
  const hsh = Math.abs(Math.sin(cu * 12.9898 + cv * 78.233) * 43758.5453) % 1
  return { kind: Math.floor(hsh * 6), u: fu, v: fv, cu, cv }
}
export const CROPS = ['wheat', 'corn', 'lavender', 'plowed', 'sunflower', 'pasture'] as const

const C = (h: string) => new THREE.Color(h)
export function buildTerrain(seg: number) {
  const g = new THREE.PlaneGeometry(2, 2, seg, seg)
  g.rotateX(-Math.PI / 2)
  const pos = g.attributes.position as THREE.BufferAttribute
  // a grid that is fine around the start and coarser toward the far rim (the same detail as before near the meadow, no seams)
  for (let i = 0; i < pos.count; i++) pos.setXYZ(i, gridX(pos.getX(i)), 0, gridX(pos.getZ(i)))
  const col = new Float32Array(pos.count * 3)
  const grassA = C('#5fae48'), grassB = C('#9bd05a'), grassD = C('#357a3d'), sand = C('#d9c796'), rock = C('#8e9a7e'), peak = C('#c9ccd8'), path = C('#cdb88a'), mud = C('#7a6a4a'), wood = C('#2e6b3a'), bloom = C('#8fcf62')
  const tmp = new THREE.Color(), jungle = C('#1f5a30'), dirt = C('#9c5b3b'), verge = C('#a89a78')
  // per-vertex surface weights for the ground material (pbr.ts): x soil, y rock, z wet, w openness (filled in below)
  const surf = new Float32Array(pos.count * 4)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), y = landHeight(x, z)
    pos.setY(i, y)
    const sl = slope(x, z)
    const n = fbm(x * 0.02 + 40, z * 0.02 + 40, 3), n2 = fbm(x * 0.15, z * 0.15, 2)
    tmp.copy(grassA).lerp(grassB, smoothstep(0.35, 0.7, n)).lerp(grassD, smoothstep(0.55, 0.85, n2) * 0.35)
    const fk = forestK(x, z), ff = fieldK(x, z)
    if (fk > 0) tmp.lerp(wood, fk * 0.55)
    if (ff > 0) tmp.lerp(bloom, ff * 0.6)
    const wd = waterLevel(x, z)
    let soil = 0, wet = 0
    if (wd > -1e5) { const shore = 1 - smoothstep(wd + 0.04, wd + 0.3, y); tmp.lerp(sand, 0.85 * shore); if (y < wd) tmp.lerp(mud, 0.8); soil = Math.max(soil, shore * 0.5); wet = 1 - smoothstep(wd + 0.02, wd + 0.5, y) }
    const pd = Math.min(pathDist(x, z), walkDist(x, z)), pk = 1 - smoothstep(0.9, 2.1, pd)
    tmp.lerp(path, pk * 0.9); soil = Math.max(soil, pk)
    { const rd = roadDist(x, z) - ROAD_W; if (rd < 3.2) { const vk = (1 - smoothstep(0.4, 3.2, rd)) * 0.55; tmp.lerp(verge, vk); soil = Math.max(soil, vk) } } // a worn gravel verge, so the road ribbon sits into the land
    const hk = jungleK(x, z)
    if (hk > 0) { tmp.lerp(jungle, hk * 0.62); const tk = (1 - smoothstep(0.8, 2.3, pd)) * Math.min(1, hk * 3); tmp.lerp(dirt, tk); soil = Math.max(soil, tk) } // deep jungle floor, a red-brown trail
    const mt = smoothstep(30, 62, y) + smoothstep(0.7, 1.3, sl)
    tmp.lerp(rock, Math.min(0.85, mt * 0.7)).lerp(peak, smoothstep(70, 110, y))
    if (x * x + z * z > 270 * 270) outerTint(tmp, x, z, y, sl, wd)
    col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b
    surf[i * 4] = soil; surf[i * 4 + 1] = Math.min(1, mt * 0.8) * (1 - smoothstep(70, 110, y)); surf[i * 4 + 2] = wet; surf[i * 4 + 3] = 1
  }
  { // openness: hollows and ditches (the ground higher all round) see less sky
    const n = seg + 1
    for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
      const k = j * n + i, h = pos.getY(k), s = (Math.abs(pos.getX(k + 1) - pos.getX(k - 1)) + Math.abs(pos.getZ(k + n) - pos.getZ(k - n))) / 4
      const curv = ((pos.getY(k - 1) + pos.getY(k + 1) + pos.getY(k - n) + pos.getY(k + n)) / 4 - h) / Math.max(0.5, s)
      surf[k * 4 + 3] = 1 - Math.min(0.6, Math.max(0, curv * 1.3))
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.setAttribute('aSurf', new THREE.BufferAttribute(surf, 4))
  g.computeVertexNormals()
  return g
}
const T = { snow: C('#eef2f7'), snowB: C('#d5dfea'), ice: C('#bcd8e8'), sand: C('#ecdcaa'), wetSand: C('#c9b27c'), reef: C('#3fb7a8'), ballast: C('#8a7f70'),
  crops: [C('#d9be5c'), C('#5f9a35'), C('#8f7fc4'), C('#8a6743'), C('#d6b13a'), C('#79b552')], alp: C('#7cc35a'), tmp: C('#000') }
/** the outer regions' ground colours: snow above the line on Frostcrown, ice on the tarn, sand round the lagoon, crops, ballast */
function outerTint(c: THREE.Color, x: number, z: number, y: number, sl: number, wl: number) {
  const sk = snowK(x, z, y) * (1 - smoothstep(0.95, 1.4, sl))
  if (sk > 0) c.lerp(T.tmp.copy(T.snow).lerp(T.snowB, smoothstep(0.4, 1, sl)), sk)
  if (Math.hypot(x - TARN.x, z - TARN.z) < TARN.r * 1.08 + Math.sin(Math.atan2(z - TARN.z, x - TARN.x) * 3) * 1.5) c.copy(T.ice)
  if (x > 120 && z < -120 && Math.hypot(x - ALPENROSE.x, z - ALPENROSE.z) < 70 && sk < 0.3) c.lerp(T.alp, 0.35 * (1 - Math.hypot(x - ALPENROSE.x, z - ALPENROSE.z) / 70))
  if (x < -150 && z < -150) { // Palm Cove: dry sand above the water, a pale reef floor under it
    const d = Math.hypot(x - COVE.x, z - COVE.z)
    if (d < 150) {
      const dry = 1 - smoothstep(COVE.level + 2.2, COVE.level + 4.2, y), k = 1 - smoothstep(110, 150, d)
      if (y < COVE.level) c.copy(T.reef).lerp(T.sand, smoothstep(-4.5, -0.4, y - COVE.level) * 0.75)
      else c.lerp(y < COVE.level + 0.5 ? T.wetSand : T.sand, dry * k)
    }
  }
  const cr = cropAt(x, z)
  if (cr && wl < -1e5) c.lerp(T.crops[cr.kind], cr.kind === 5 ? 0.3 : 0.82)
  if (railDist(x, z) < 2.9) c.lerp(T.ballast, 0.85)
}
/** the walk limit is a rounded square now: how far past it a point is (negative inside) */
export const pastEdge = (x: number, z: number) => edgeR(x, z) - EDGE
export { FROST }
/* ---------------- the big map: passes to the places around the meadow (atlas.ts) ---------------- */
hookAtlas(baseLand, waterLevel)
for (const p of passes()) { // a footpath from the nearest road out to each pass, so the way is easy to find (and plants keep off it)
  let best: P2 = [0, 0], bd = Infinity
  for (const r of ROADS.slice(0, 2)) for (const q of r) { const d = Math.hypot(q[0] - p.mouthA[0], q[1] - p.mouthA[1]); if (d < bd) { bd = d; best = q } }
  let s = 0; while (Math.max(Math.abs(p.mouthA[0] + p.dx * s), Math.abs(p.mouthA[1] + p.dz * s)) < HOME - 10) s += 4 // on to the meadow's edge
  addWalk([best, p.mouthA, [p.mouthA[0] + p.dx * s, p.mouthA[1] + p.dz * s]])
}
