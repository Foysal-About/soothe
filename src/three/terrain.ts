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
export const STREAM: P2[] = spline([[62, -36], [78, -24], [96, -34], [114, -58], [128, -88], [138, -118]], 14)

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

const streamFade = (z: number, x: number) => 1 - smoothstep(130, 150, Math.hypot(x, z))
export function height(x: number, z: number) {
  const h = hNoStream(x, z)
  const ds = distToPoly(STREAM, x, z)
  if (ds > 7) return h
  return h - 0.36 * (1 - smoothstep(0.9, 3.4, ds)) * streamFade(z, x)
}
/** water surface height at x,z if there is a pond or stream there, else -Infinity */
export function waterLevel(x: number, z: number) {
  if (pondT(x, z) < 1.8) return POND_LEVEL
  if (distToPoly(STREAM, x, z) < 6) return hNoStream(x, z) - 0.1
  return -Infinity
}
export const waterDepth = (x: number, z: number) => Math.max(0, waterLevel(x, z) - height(x, z))
export const pondLevel = POND_LEVEL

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
