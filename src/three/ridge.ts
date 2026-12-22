import { REALM } from './realmLand'
// Lumen Ridge: the land of the mountain expedition, as analytic functions (the same on every device, like terrain.ts).
// A stepped massif of cliff-walled tiers west of the road loop. The only way up is the route:
//   valley + base camp -> Silver Creek ford (stepping stones, a fallen log) -> switchback ramp up the east cliff
//   -> the gorge, crossed by a swinging bridge -> the granite wall (climb) -> the stream above the falls (rope)
//   -> two switchbacks to the summit.
// Every cliff is steeper than the controller's slope limit, every water gap deeper than it can swim across.
// Pure functions only: terrain.ts folds them into height() and waterLevel().
import { fbm } from './noise'

type P3 = [number, number, number]
/** the valley floor the massif stands on (the land here is about this height) */
export const RB = -2
/** the expedition's land: walking is allowed in here even past the usual world edge */
export const RIDGE_BOX = { x0: -392, x1: -205, z0: -100, z1: 48 }
/** inside the massif's box (never while you are in a destination: its coordinates are its own) */
export const inRidge = (x: number, z: number) => !REALM.land && x >= RIDGE_BOX.x0 && x <= RIDGE_BOX.x1 && z >= RIDGE_BOX.z0 && z <= RIDGE_BOX.z1
const STEEP = 2.6 // cliff faces: metres of drop per metre out (the walk limit is 1.1)

/** level tops, each a union of rectangles [x0, x1, z0, z1] */
export const TIERS: { name: string; y: number; rects: [number, number, number, number][] }[] = [
  { name: 'south', y: 12, rects: [[-368, -274, -82, -13], [-274, -268, -34, -13]] },
  { name: 'north', y: 12, rects: [[-325, -268, 3, 34]] },
  { name: 'upper', y: 18.5, rects: [[-352, -325, -30, 32]] },
  { name: 'summit', y: 34, rects: [[-370, -340, -80, -55]] },
]
/** the granite wall: the upper tier's east face here is near vertical and set with holds (faces +x) */
export const WALL = { x: -325, z0: 13, z1: 21, y0: 12, y1: 18.5, steep: 7 }
export const wallFaceX = (y: number) => WALL.x + (WALL.y1 - y) / WALL.steep

/** ramps cut into cliffs (a ~2.6 m wide shelf from a to b) and the little landings where they turn */
export const RAMPS: { a: P3; b: P3; w: number }[] = [
  { a: [-258.6, -43, RB], b: [-262, -68, 5.5], w: 1.3 }, { a: [-266, -68.5, 5.5], b: [-270.4, -34.1, 12], w: 1.3 },
  { a: [-336, -30.5, 18.5], b: [-350.3, -44.4, 26], w: 1.3 }, { a: [-350.4, -47.7, 26], b: [-343.4, -55.1, 34], w: 1.3 },
]
const PADS: P3[] = [[-264, -69.5, 5.5], [-352, -46, 26]]
const PAD_R = 2.4

/** water: a polyline with a level and a bed half-width at each point (the gorge, then the creek), plus round pools */
interface Flow { pts: P3[]; wb: number[]; depth: number }
export const CREEK: Flow = {
  pts: [[-329, -5, 0], [-300, -5, 0], [-272, -5.5, 0], [-266, -6.5, -1.2], [-261, -9, -2.6], [-258, -18, -2.6], [-257, -28, -2.6], [-252, -38, -2.6], [-251, -55, -2.6], [-253, -70, -2.6], [-260, -82, -2.6]],
  wb: [2.2, 2.2, 2.2, 2.6, 3, 3, 3, 3, 3, 3, 3], depth: 3.4,
}
export const STREAM: Flow = { pts: [[-358, -6, 18], [-325, -6, 18]], wb: [2, 2], depth: 3.4 }
export const POOLS: { x: number; z: number; r: number; y: number }[] = [{ x: -262, z: -84, r: 9, y: -2.6 }, { x: -327, z: -5, r: 4.5, y: 0 }]
const BANK = 3 // banks: metres of rise per metre out from the bed's edge

/** things to stand on over water and air: stepping stones, the fallen log, the swinging bridge */
export const STONES = [{ x: -248.6, z: -38.8, r: 0.62 }, { x: -250.7, z: -39.5, r: 0.55 }, { x: -252.8, z: -38.9, r: 0.6 }]
export const STONE_Y = -2.05
export const LOG = { ax: -253.4, az: -39.1, bx: -259, bz: -40.6, hw: 0.24, y: -2.0 }
export const BRIDGE = { ax: -300, az: -15.6, bx: -300, bz: 5.6, hw: 0.75, y: 12.02, sag: 0.9 }
/** the rope over the stream, between two posts (y: where it is tied, metres above the tier) */
export const ROPE = { ax: -340, az: -0.2, bx: -340, bz: -11.8, y: 18.5 + 2.15, sag: 0.4 }

/* ---------------- shape ---------------- */
const rectD = (r: [number, number, number, number], x: number, z: number) => {
  const dx = Math.max(r[0] - x, 0, x - r[1]), dz = Math.max(r[2] - z, 0, z - r[3])
  return Math.hypot(dx, dz)
}
/** distance from a point to segment a-b, the fraction along it, and the signed side */
function seg(ax: number, az: number, bx: number, bz: number, x: number, z: number) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2))
  return { d: Math.hypot(x - (ax + dx * t), z - (az + dz * t)), t }
}
/** nearest point of a flow: lateral distance, level and bed half-width there */
function flowAt(f: Flow, x: number, z: number) {
  let best = 1e9, lv = 0, wb = 0
  for (let i = 0; i < f.pts.length - 1; i++) {
    const a = f.pts[i], b = f.pts[i + 1], s = seg(a[0], a[1], b[0], b[1], x, z)
    if (s.d < best) { best = s.d; lv = a[2] + (b[2] - a[2]) * s.t; wb = f.wb[i] + (f.wb[i + 1] - f.wb[i]) * s.t }
  }
  return { d: best, lv, wb }
}

/** the massif above the (flattened) land at x,z, or -Infinity where it adds nothing; cliffs get a little rock relief */
export function ridgeRise(x: number, z: number) {
  let h = -Infinity, win = 0
  for (const t of TIERS) {
    let d = 1e9; for (const r of t.rects) d = Math.min(d, rectD(r, x, z))
    const st = t.name === 'upper' && x > WALL.x - 0.5 && z > WALL.z0 - 0.5 && z < WALL.z1 + 0.5 ? WALL.steep : STEEP
    const y = t.y - st * d
    if (y > h) { h = y; win = d }
  }
  for (const r of RAMPS) {
    const s = seg(r.a[0], r.a[1], r.b[0], r.b[1], x, z), y = r.a[2] + (r.b[2] - r.a[2]) * s.t - STEEP * Math.max(0, s.d - r.w)
    if (y > h) { h = y; win = Math.max(0, s.d - r.w) }
  }
  for (const p of PADS) { const d = Math.max(0, Math.hypot(x - p[0], z - p[1]) - PAD_R), y = p[2] - STEEP * d; if (y > h) { h = y; win = d } }
  if (win > 0.05) h += (fbm(x * 0.35 + 7, z * 0.35 + 3, 2) - 0.5) * Math.min(1, win) * 0.9 // weathered rock on the faces
  else h += (fbm(x * 0.08, z * 0.08, 2) - 0.5) * 0.25 // gentle, almost flat tops
  return h
}
/** how much the land under the massif is levelled to the valley floor (1 inside, 0 outside, so the far rim never touches a tier) */
export function ridgeFlat(x: number, z: number) {
  const out = Math.max(-372 - x, z - 42, -94 - z, 0)
  if (x > -215) return Math.max(0, 1 - (x + 215) / 12) * (out > 0 ? Math.max(0, 1 - out / 18) : 1)
  return out > 0 ? Math.max(0, 1 - out / 18) : 1
}
/** cut the water courses into the land: returns the lowered height (or h unchanged) */
export function ridgeCarve(x: number, z: number, h: number) {
  for (const f of [CREEK, STREAM]) {
    const w = flowAt(f, x, z); if (w.d > w.wb + 8) continue
    h = Math.min(h, w.lv - f.depth + BANK * Math.max(0, w.d - w.wb))
  }
  for (const p of POOLS) { const d = Math.hypot(x - p.x, z - p.z); if (d < p.r + 6) h = Math.min(h, p.y - 3.4 + BANK * Math.max(0, d - (p.r - 1.2))) }
  return h
}
/** the water surface of the creek, the gorge, the stream or a pool here, or -Infinity */
export function ridgeWater(x: number, z: number) {
  for (const f of [CREEK, STREAM]) { const w = flowAt(f, x, z); if (w.d < w.wb + f.depth / BANK + 0.4) return w.lv }
  for (const p of POOLS) if (Math.hypot(x - p.x, z - p.z) < p.r - 1.2 + 3.4 / BANK + 0.4) return p.y
  return -Infinity
}
/** distance to running water (for its sound), metres */
export function ridgeWaterDist(x: number, z: number) {
  let d = 1e9
  for (const f of [CREEK, STREAM]) { const w = flowAt(f, x, z); d = Math.min(d, Math.max(0, w.d - w.wb)) }
  return d
}

/* ---------------- decks ---------------- */
export type DeckKind = 'stone' | 'log' | 'bridge'
/** the deck height here (stones, the log, the bridge), or -Infinity; kind says which */
export function ridgeDeck(x: number, z: number): { y: number; kind: DeckKind; t?: number } | null {
  if (x < -305 || x > -246 || z < -42 || z > 7) return null
  for (const s of STONES) { const d = Math.hypot(x - s.x, z - s.z); if (d < s.r) return { y: STONE_Y - 0.12 * (d / s.r) ** 2, kind: 'stone' } }
  { const s = seg(LOG.ax, LOG.az, LOG.bx, LOG.bz, x, z); if (s.d < LOG.hw && s.t > 0 && s.t < 1) return { y: LOG.y - 0.08 * (s.d / LOG.hw) ** 2, kind: 'log', t: s.t } }
  const B = BRIDGE
  if (Math.abs(x - B.ax) < B.hw && z > B.az && z < B.bz) { const t = (z - B.az) / (B.bz - B.az); return { y: B.y - B.sag * Math.sin(Math.PI * t), kind: 'bridge', t } }
  return null
}
/** a point on the rope at fraction t from post a to post b */
export function ropeAt(t: number) { return { x: ROPE.ax + (ROPE.bx - ROPE.ax) * t, z: ROPE.az + (ROPE.bz - ROPE.az) * t, y: ROPE.y - ROPE.sag * Math.sin(Math.PI * t) } }

/* ---------------- places ---------------- */
export type Zone = 'valley' | 'lower' | 'north' | 'upperN' | 'upperS' | 'summit'
/** which part of the route a standing body is on (y decides the tier; z splits the halves) */
export function ridgeZone(x: number, y: number, z: number): Zone {
  if (y > 29) return 'summit'
  if (y > 16.2) return z > -6 ? 'upperN' : 'upperS'
  if (y > 9) return z > -4 ? 'north' : 'lower'
  if (x < -254.5 && x > -276 && z < -30 && z > -80 && y > -2.4) return 'lower' // the landing below the first ramp
  return 'valley'
}
/** where a person is brought back to after a slip, by zone (the nearest one of their zone is used) */
export const CHECKPOINTS: { zone: Zone; x: number; z: number; yaw: number }[] = [
  { zone: 'valley', x: -214, z: -24, yaw: -1.6 }, { zone: 'valley', x: -244.6, z: -39.2, yaw: -1.6 },
  { zone: 'lower', x: -259.8, z: -40.6, yaw: Math.PI }, { zone: 'lower', x: -300, z: -18.4, yaw: 0 },
  { zone: 'north', x: -300, z: 8.4, yaw: 0 }, { zone: 'north', x: -320.4, z: 17, yaw: -Math.PI / 2 },
  { zone: 'upperN', x: -328, z: 17, yaw: Math.PI }, { zone: 'upperN', x: -340, z: 1.6, yaw: Math.PI },
  { zone: 'upperS', x: -340, z: -13.6, yaw: Math.PI }, { zone: 'upperS', x: -335, z: -27.5, yaw: Math.PI },
  { zone: 'summit', x: -350, z: -64, yaw: Math.PI },
]
export const BASE_CAMP = { x: -214, z: -20 }
/** the forest trail from base camp to the ford's east bank */
export const FORD_TRAIL: [number, number][] = [[-214, -20], [-222, -28], [-231, -31], [-239, -37], [-244.6, -39.2]]
export const SUMMIT_SPOT = { x: -356, z: -68 }
