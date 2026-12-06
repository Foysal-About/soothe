import * as THREE from 'three'
import { fbm, mix, smoothstep } from './noise'

/** Everything the world needs to know about the shape of the land. All distances in metres. */
export const WORLD = { size: 900, walk: 300 }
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
function hLand(x: number, z: number, hills: number, m0: number, m1: number) {
  const r = Math.hypot(x, z)
  let h = (fbm(x * 0.008 + 10, z * 0.008 + 10, 3) - 0.45) * 14 + (fbm(x * 0.03, z * 0.03, 2) - 0.5) * 1.6
  for (let i = 0; i < hills; i++) { const b = HILLS[i]; const d = Math.hypot(x - b.x, z - b.z) / b.r; h += b.h * Math.exp(-d * d * 1.2) }
  h *= smoothstep(0, 28, r)
  const m = smoothstep(m0, m1, r)
  const ridge = 1 - Math.abs(2 * fbm(x * 0.012 + 3, z * 0.012 + 3, 4) - 1)
  return h + m * (18 + ridge * 44) + m * m * 40
}
/** how the meadow looked before the expansion: only the river's level table is computed from it, so the boat route never moves */
const hLegacy = (x: number, z: number) => hLand(x, z, OLD_HILLS, 150, 235)
/** the world as it is now: the old meadow, open countryside beyond it, mountains only at the far rim */
const hBase = (x: number, z: number) => hLand(x, z, HILLS.length, 330, 420)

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
    const lf = h + (L.level + 0.35 - h) * (1 - smoothstep(1, 2.1, lt)) * 0.85
    const lb = L.level + 0.35 - 2.4 * (1 - smoothstep(0.25, 1.25, lt))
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
export interface Lake { x: number; z: number; r: number; ph: number; level: number; name: string }
const lakeT = (L: Lake, x: number, z: number) => { const a = Math.atan2(z - L.z, x - L.x); return Math.hypot(x - L.x, z - L.z) / (L.r * (1 + 0.16 * Math.sin(3 * a + L.ph) + 0.1 * Math.sin(5 * a + L.ph * 1.7 + 2))) }
export const LAKES: Lake[] = [
  { x: -163, z: -138, r: 30, ph: 0.7, level: RL[RL.length - 1], name: 'Willow Lake' },
  { x: 110, z: -140, r: 28, ph: 2.1, level: hBase(110, -140) - 0.5, name: 'Mirror Lake' },
]
export { lakeT }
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
/** the ground itself, without any bridge deck over it (what the terrain mesh is built from) */
export function landHeight(x: number, z: number) {
  let h = rawHeight(x, z)
  const px = x - PEAK.x, pz = z - PEAK.z
  if (px * px + pz * pz < PEAK.out * PEAK.out) { const d = Math.hypot(px, pz); h = mix(peakBase(), h, smoothstep(PEAK.rim, PEAK.out, d)) + peakRise(px, pz) }
  if (!PAD.r) return h
  const d = Math.hypot(x - PAD.x, z - PAD.z); if (d >= PAD.r + PAD.blend) return h
  return d <= PAD.r ? PAD.y : mix(PAD.y, h, smoothstep(PAD.r, PAD.r + PAD.blend, d))
}

/* ---------------- Heart Peak: the climbing mountain ----------------
 * A steep butte with one ledge trail spiralling up it (counter-clockwise seen from above, x = cos, z = sin).
 * The trail is the only way up: the cliffs between its turns are far too steep to walk (see canStand).
 * s runs 0 (trailhead, at the foot) to 1 (the summit). Everything here is analytic, like the rest of the land. */
const PEAK_R = 34, PEAK_TOP = 9, PEAK_TURNS = 2.5
export const PEAK = {
  x: -236, z: -34, R: PEAK_R, top: PEAK_TOP, turns: PEAK_TURNS, H: 36, W: 1.8,
  a0: Math.atan2(30, 60), // the trailhead faces the road
  dr: (PEAK_R - PEAK_TOP) / PEAK_TURNS, // metres between one turn of the trail and the next
  rim: PEAK_R + (PEAK_R - PEAK_TOP) / PEAK_TURNS, out: PEAK_R + (PEAK_R - PEAK_TOP) / PEAK_TURNS + 9,
}
let PB = NaN
/** the level ground the mountain stands on: the land's average round its foot */
function peakBase() {
  if (PB === PB) return PB
  let t = 0; for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2; t += rawHeight(PEAK.x + Math.cos(a) * PEAK.out, PEAK.z + Math.sin(a) * PEAK.out) }
  return (PB = t / 24)
}
const TAU = Math.PI * 2
/** turn fraction of a direction from the peak's centre, 0 at the trailhead's direction */
const peakPhi = (px: number, pz: number) => { const f = ((Math.atan2(pz, px) - PEAK.a0) / TAU) % 1; return f < 0 ? f + 1 : f }
const ledgeY = (s: number) => PEAK.H * Math.min(1, Math.max(0, s))
/** height of the mountain above its base at an offset from its centre */
function peakRise(px: number, pz: number) {
  const P = PEAK, d = Math.hypot(px, pz), D = P.R - P.top
  if (d > P.rim) return 0
  const phi = peakPhi(px, pz)
  // turn k of the trail passes this direction at s = (phi + k) / turns, at radius R - D s. kc: the (fractional) turn at this radius
  const kc = (P.R - d) / D * P.turns - phi, k0 = Math.floor(kc), g = (kc - k0) * P.dr
  const yo = ledgeY((phi + k0) / P.turns), yi = ledgeY((phi + k0 + 1) / P.turns)
  if (g <= P.W) return yo
  if (P.dr - g <= P.W) return yi
  const u = (g - P.W) / (P.dr - 2 * P.W), w = u * u * u * (u * (u * 6 - 15) + 10) // smootherstep: a cliff, steepest in the middle
  const rough = Math.sin(u * Math.PI) * (yi - yo) * 0.05 * (Math.sin(phi * 97 + d * 0.9) + Math.sin(phi * 41 - d * 1.7))
  return yo + (yi - yo) * w + rough
}
/** a point on the trail: s 0..1 from foot to summit, lat metres off its middle line (positive = outward, toward the drop) */
export function trailPoint(s: number, lat = 0) {
  const P = PEAK, D = P.R - P.top, a = P.a0 + s * P.turns * TAU, r = P.R - D * s + lat
  const x = P.x + Math.cos(a) * r, z = P.z + Math.sin(a) * r
  const tx = -D * Math.cos(a) - r * Math.sin(a) * P.turns * TAU, tz = -D * Math.sin(a) + r * Math.cos(a) * P.turns * TAU
  return { x, z, y: height(x, z), yaw: Math.atan2(tx, tz) } // yaw: facing up the trail
}
/** the nearest bit of trail to x,z: s along it and lat across it (as in trailPoint); null away from the mountain */
export function trailAt(x: number, z: number) {
  const P = PEAK, px = x - P.x, pz = z - P.z, d = Math.hypot(px, pz)
  if (d > P.rim) return null
  const phi = peakPhi(px, pz), kc = (P.R - d) / (P.R - P.top) * P.turns - phi, k = Math.round(kc)
  return { s: (phi + k) / P.turns, lat: (k - kc) * P.dr }
}
export const nearPeak = (x: number, z: number, pad = 0) => (x - PEAK.x) ** 2 + (z - PEAK.z) ** 2 < (PEAK.out + pad) ** 2
/** where you can stand: the ground, or a bridge deck over it */
export function height(x: number, z: number) {
  const h = landHeight(x, z)
  return BRIDGES.length ? Math.max(h, deckAt(x, z)) : h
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
  if (pondT(x, z) < 1.8) return POND_LEVEL
  for (const L of LAKES) if ((x - L.x) ** 2 + (z - L.z) ** 2 < (L.r * 1.6) ** 2 && lakeT(L, x, z) < 1.8) return L.level
  const r = riverAt(x, z)
  if (r && r.d < RIVER_W * 1.3) return r.lv
  return -Infinity
}
export const waterDepth = (x: number, z: number) => Math.max(0, waterLevel(x, z) - height(x, z))
export const pondLevel = POND_LEVEL
export { pondT }

export function slope(x: number, z: number) {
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
export function deckAt(x: number, z: number) {
  for (const b of BRIDGES) {
    const dx = x - b.ax, dz = z - b.az, ux = (b.bx - b.ax) / b.len, uz = (b.bz - b.az) / b.len
    const t = (dx * ux + dz * uz) / b.len, lat = Math.abs(-dx * uz + dz * ux)
    if (t < 0 || t > 1 || lat > b.w / 2 + BR_RAMP) continue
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
export const ROAD_W = 3.2 // half-width
/** extra footpaths: from the old paths' ends and the roads to lookouts, picnic spots and the footbridge. Kept apart from PATHS so the old land is unchanged. */
export const WALKS: P2[][] = []
export function addWalk(pts: P2[]) { WALKS.push(spline(pts, 8)) }
// the footbridge path: from the end of the west path, across the river, to the riverside meadow beyond
addWalk([[-58, -26], [-54, -50], [-44, -68], [-33, -78], [-30.4, -81.4]])
addWalk([[-37.6, -116.6], [-34, -126], [-26, -138], [-14, -148]])
// to the foot of Heart Peak, from the road's nearest bend
addWalk([[-176, -4], [-192, -10], [PEAK.x + Math.cos(PEAK.a0) * (PEAK.R + 3), PEAK.z + Math.sin(PEAK.a0) * (PEAK.R + 3)]])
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

const C = (h: string) => new THREE.Color(h)
export function buildTerrain(seg: number) {
  const g = new THREE.PlaneGeometry(2, 2, seg, seg)
  g.rotateX(-Math.PI / 2)
  const pos = g.attributes.position as THREE.BufferAttribute
  // a grid that is fine around the start and coarser toward the far rim (the same detail as before near the meadow, no seams)
  for (let i = 0; i < pos.count; i++) pos.setXYZ(i, gridX(pos.getX(i)), 0, gridX(pos.getZ(i)))
  const col = new Float32Array(pos.count * 3)
  const grassA = C('#5fae48'), grassB = C('#9bd05a'), grassD = C('#357a3d'), sand = C('#d9c796'), rock = C('#8e9a7e'), peak = C('#c9ccd8'), path = C('#cdb88a'), mud = C('#7a6a4a'), wood = C('#2e6b3a'), bloom = C('#8fcf62')
  const tmp = new THREE.Color()
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), y = landHeight(x, z)
    pos.setY(i, nearPeak(x, z, -3) ? peakBase() - 3 : y) // Heart Peak draws its own, finer mesh; this coarse one hides below it
    const sl = slope(x, z)
    const n = fbm(x * 0.02 + 40, z * 0.02 + 40, 3), n2 = fbm(x * 0.15, z * 0.15, 2)
    tmp.copy(grassA).lerp(grassB, smoothstep(0.35, 0.7, n)).lerp(grassD, smoothstep(0.55, 0.85, n2) * 0.35)
    const fk = forestK(x, z), ff = fieldK(x, z)
    if (fk > 0) tmp.lerp(wood, fk * 0.55)
    if (ff > 0) tmp.lerp(bloom, ff * 0.6)
    const wd = waterLevel(x, z)
    if (wd > -1e5) { tmp.lerp(sand, 0.85 * (1 - smoothstep(wd + 0.04, wd + 0.3, y))); if (y < wd) tmp.lerp(mud, 0.8) }
    const pd = Math.min(pathDist(x, z), walkDist(x, z))
    tmp.lerp(path, (1 - smoothstep(0.9, 2.1, pd)) * 0.9)
    const mt = smoothstep(30, 62, y) + smoothstep(0.7, 1.3, sl)
    tmp.lerp(rock, Math.min(0.85, mt * 0.7)).lerp(peak, smoothstep(70, 110, y))
    col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.computeVertexNormals()
  return g
}