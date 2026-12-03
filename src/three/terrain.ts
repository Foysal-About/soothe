import * as THREE from 'three'
import { fbm, mix, smoothstep } from './noise'

/** Everything the world needs to know about the shape of the land. All distances in metres. */
export const WORLD = { size: 440, walk: 138 }
export const POND = { x: 48, z: -34, r: 15 }
export const HILLS = [
  { x: -62, z: -42, h: 12, r: 26 },
  { x: 34, z: 78, h: 8.5, r: 22 },
  { x: -40, z: 66, h: 7, r: 20 },
  { x: 100, z: 28, h: 10, r: 28 },
]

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

/** terrain before any water is carved out of it */
function hBase(x: number, z: number) {
  const r = Math.hypot(x, z)
  let h = (fbm(x * 0.008 + 10, z * 0.008 + 10, 3) - 0.45) * 14 + (fbm(x * 0.03, z * 0.03, 2) - 0.5) * 1.6
  for (const b of HILLS) { const d = Math.hypot(x - b.x, z - b.z) / b.r; h += b.h * Math.exp(-d * d * 1.2) }
  h *= smoothstep(0, 28, r)
  const m = smoothstep(150, 235, r)
  const ridge = 1 - Math.abs(2 * fbm(x * 0.012 + 3, z * 0.012 + 3, 4) - 1)
  return h + m * (18 + ridge * 44) + m * m * 40
}

const POND_LEVEL = hBase(POND.x, POND.z) - 0.35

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
  return h
}

/* river: arclength + a smoothed water level per vertex that never rises downstream, pinned to the pond at the source */
const RS: number[] = [0]
for (let i = 1; i < RIVER.length; i++) RS.push(RS[i - 1] + Math.hypot(RIVER[i][0] - RIVER[i - 1][0], RIVER[i][1] - RIVER[i - 1][1]))
const RL: number[] = (() => {
  const raw = RIVER.map(([x, z]) => hBase(x, z) - 0.55)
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
export function height(x: number, z: number) {
  const h = rawHeight(x, z)
  if (!PAD.r) return h
  const d = Math.hypot(x - PAD.x, z - PAD.z); if (d >= PAD.r + PAD.blend) return h
  return d <= PAD.r ? PAD.y : mix(PAD.y, h, smoothstep(PAD.r, PAD.r + PAD.blend, d))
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

const C = (h: string) => new THREE.Color(h)
export function buildTerrain(seg: number) {
  const g = new THREE.PlaneGeometry(WORLD.size, WORLD.size, seg, seg)
  g.rotateX(-Math.PI / 2)
  const pos = g.attributes.position as THREE.BufferAttribute
  const col = new Float32Array(pos.count * 3)
  const grassA = C('#5fae48'), grassB = C('#9bd05a'), grassD = C('#357a3d'), sand = C('#d9c796'), rock = C('#8e9a7e'), peak = C('#c9ccd8'), path = C('#cdb88a'), mud = C('#7a6a4a')
  const tmp = new THREE.Color()
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), y = height(x, z)
    pos.setY(i, y)
    const sl = slope(x, z)
    const n = fbm(x * 0.02 + 40, z * 0.02 + 40, 3), n2 = fbm(x * 0.15, z * 0.15, 2)
    tmp.copy(grassA).lerp(grassB, smoothstep(0.35, 0.7, n)).lerp(grassD, smoothstep(0.55, 0.85, n2) * 0.35)
    const wd = waterLevel(x, z)
    if (wd > -1e5) { tmp.lerp(sand, 0.85 * (1 - smoothstep(wd + 0.04, wd + 0.3, y))); if (y < wd) tmp.lerp(mud, 0.8) }
    const pd = pathDist(x, z)
    tmp.lerp(path, (1 - smoothstep(0.9, 2.1, pd)) * 0.9)
    const mt = smoothstep(30, 62, y) + smoothstep(0.7, 1.3, sl)
    tmp.lerp(rock, Math.min(0.85, mt * 0.7)).lerp(peak, smoothstep(70, 110, y))
    col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.computeVertexNormals()
  return g
}
