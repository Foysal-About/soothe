// Where Nightfall's places stand: found once by deterministic searches over the analytic land, so every screen agrees.
// Pure positions only (no meshes): the jungle's plants keep clear of these (`nearSite`), the horror module builds on them.
import { BRIDGES, DEEP_TRAIL, HOLLOW_TRAIL, POOL, anyPathDist, height, jungleK, roadDist, slope, waterDepth } from '../terrain'

type P = { x: number; z: number }
export type Site = P & { yaw: number }
const flatAt = (x: number, z: number, r: number) => {
  let lo = 1e9, hi = -1e9
  for (let a = 0; a < 6.28; a += 0.8) for (const k of [0.4, 1]) { const h = height(x + Math.cos(a) * r * k, z + Math.sin(a) * r * k); lo = Math.min(lo, h); hi = Math.max(hi, h); if (waterDepth(x + Math.cos(a) * r * k, z + Math.sin(a) * r * k) > 0.02) return 99 }
  return hi - lo
}
const faceTo = (from: P, to: P) => Math.atan2(to.x - from.x, to.z - from.z)
/** the best spot by score in a box, stepping `step` metres (lower score is better; Infinity = not allowed) */
function best(x0: number, x1: number, z0: number, z1: number, step: number, score: (x: number, z: number) => number): P {
  let b = { x: (x0 + x1) / 2, z: (z0 + z1) / 2 }, bs = Infinity
  for (let x = x0; x <= x1; x += step) for (let z = z0; z <= z1; z += step) { const s = score(x, z); if (s < bs) { bs = s; b = { x, z } } }
  return b
}
const RUIN_C = (() => { const i = Math.round(DEEP_TRAIL.length * 0.27); return { x: DEEP_TRAIL[i][0], z: DEEP_TRAIL[i][1] } })() // roughly where hollow.ts puts the ruins
const GATE0 = { x: HOLLOW_TRAIL[0][0], z: HOLLOW_TRAIL[0][1] }

/** the Lost Village: a flat clearing in the northern jungle, off the trails and the road */
export const VILLAGE_C: Site = (() => {
  const p = best(190, 285, 40, 160, 4, (x, z) => {
    if (jungleK(x, z) < 0.75 || roadDist(x, z) < 26 || anyPathDist(x, z) < 15 || Math.hypot(x - POOL.x, z - POOL.z) < 34) return Infinity
    const f = flatAt(x, z, 15); if (f > 2.4) return Infinity
    return f + Math.abs(Math.hypot(x - 225, z - 90) - 20) * 0.02
  })
  return { ...p, yaw: faceTo(p, { x: POOL.x, z: POOL.z }) }
})()
/** five cabins round the clearing and the chapel at its head (yaw: each door faces the middle) */
export const CABINS: Site[] = [0, 1, 2, 3, 4].map((i) => {
  const a = VILLAGE_C.yaw + Math.PI + (i - 2) * 0.95 + (i > 2 ? 0.2 : 0), x = VILLAGE_C.x + Math.sin(a) * 12.5, z = VILLAGE_C.z + Math.cos(a) * 12.5
  return { x, z, yaw: faceTo({ x, z }, VILLAGE_C) }
}).filter((_, i) => i !== 2)
export const CHAPEL: Site = (() => { const a = VILLAGE_C.yaw + Math.PI, x = VILLAGE_C.x + Math.sin(a) * 15, z = VILLAGE_C.z + Math.cos(a) * 15; return { x, z, yaw: faceTo({ x, z }, VILLAGE_C) } })()

/** the watchtower: just inside the trees on the first trail, the first thing you reach */
export const TOWER: Site = (() => {
  const i = Math.max(4, HOLLOW_TRAIL.findIndex(([x, z]) => jungleK(x, z) > 0.6) + 6), [tx, tz] = HOLLOW_TRAIL[Math.min(HOLLOW_TRAIL.length - 1, i)]
  const p = best(tx - 14, tx + 14, tz - 14, tz + 14, 2, (x, z) => { const d = anyPathDist(x, z); if (d < 5 || flatAt(x, z, 3) > 1) return Infinity; return Math.abs(d - 7) + Math.hypot(x - tx, z - tz) * 0.1 })
  return { ...p, yaw: faceTo(p, { x: tx, z: tz }) }
})()

/** the abandoned jeep: by the road where it runs through the southern jungle */
export const JEEP: Site = (() => {
  const p = best(200, 260, -150, -40, 3, (x, z) => { const rd = roadDist(x, z); if (rd < 6 || rd > 12 || jungleK(x, z) < 0.6 || flatAt(x, z, 3) > 0.8) return Infinity; return Math.hypot(x - 238, z + 95) * 0.05 + Math.abs(rd - 8) })
  return { ...p, yaw: faceTo(p, { x: 0, z: 0 }) + 1.3 }
})()

/** the cave tunnel: one mouth near the village, one near the temple; walking in one comes out of the other */
const cave = (near: P, away: number): Site => {
  const p = best(near.x - 34, near.x + 34, near.z - 34, near.z + 34, 3, (x, z) => {
    const d = Math.hypot(x - near.x, z - near.z); if (d < 22 || Math.hypot(x - JEEP.x, z - JEEP.z) < 18 || jungleK(x, z) < 0.6 || anyPathDist(x, z) < 7 || roadDist(x, z) < 9 || flatAt(x, z, 4) > 1.6) return Infinity
    return Math.abs(d - 26) + (Math.hypot(x, z) < away ? 0 : 3)
  })
  return { ...p, yaw: faceTo(p, near) }
}
export const CAVE_A = cave(VILLAGE_C, 400), CAVE_B = cave(RUIN_C, 400)

/** the way out: an old iron gate at the jungle's northern rim */
export const EXIT: Site = (() => {
  const p = best(150, 240, 120, 210, 3, (x, z) => { const k = jungleK(x, z); if (k < 0.25 || k > 0.7 || Math.hypot(x, z) > 290 || flatAt(x, z, 4) > 1.2 || roadDist(x, z) < 10) return Infinity; return -Math.hypot(x - GATE0.x, z - GATE0.z) * 0.05 + Math.abs(k - 0.45) * 10 })
  return { ...p, yaw: faceTo(p, VILLAGE_C) }
})()
/** the bridge the river crossing breaks: the pool's footbridge */
export const POOL_BRIDGE = BRIDGES.find((b) => b.kind === 'foot' && Math.hypot(b.x - POOL.x, b.z - POOL.z) < 4) ?? null

/** a few dense thickets to crouch in: off the trails, spread along both of them */
export const THICKETS: P[] = (() => {
  const out: P[] = [], trails = [HOLLOW_TRAIL, DEEP_TRAIL]
  for (const t of trails) for (let i = 8; i < t.length - 4; i += 11) {
    const [x, z] = t[i], [x2, z2] = t[Math.min(t.length - 1, i + 2)], l = Math.hypot(x2 - x, z2 - z) || 1, s = (i / 11) % 2 ? 1 : -1
    const px = x - ((z2 - z) / l) * 5.5 * s, pz = z + ((x2 - x) / l) * 5.5 * s
    if (jungleK(px, pz) > 0.4 && slope(px, pz) < 0.5 && waterDepth(px, pz) < 0.02 && roadDist(px, pz) > 5) out.push({ x: px, z: pz })
  }
  return out
})()

/** the plants keep these clear (passed to the jungle builder) */
export function nearSite(x: number, z: number) {
  const d = (p: P, r: number) => (x - p.x) ** 2 + (z - p.z) ** 2 < r * r
  return d(VILLAGE_C, 22) || d(TOWER, 5) || d(JEEP, 5) || d(CAVE_A, 6) || d(CAVE_B, 6) || d(EXIT, 7) || THICKETS.some((t) => d(t, 2.2))
}
