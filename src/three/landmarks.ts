import { POND, height, pathDist, slope, waterLevel } from './terrain'

/** Hand-placed spots that must be identical on every device. They depend only on the analytic terrain. */
function findSwingSpot() {
  let best = { x: 14, z: -6, score: 1e9 }
  const toPond = Math.atan2(POND.z, POND.x)
  for (let r = 12; r <= 26; r += 1)
    for (let a = -1.6; a <= 0.4; a += 0.05) {
      const x = Math.cos(a) * r, z = Math.sin(a) * r
      const wl = waterLevel(x, z)
      if (wl > -1e5 && height(x, z) < wl + 1.5) continue          // dry land only
      if (pathDist(x, z) < 4 || Math.hypot(x - POND.x, z - POND.z) < POND.r + 6) continue
      const sc = slope(x, z) * 12 + Math.abs(a - toPond) * 0.8 + r * 0.03
      if (sc < best.score) best = { x, z, score: sc }
    }
  return best
}
const s = findSwingSpot()
/** the swing tree. yaw: local +Z (the direction the swing travels forward) points at the pond. */
export const SWING = { x: s.x, z: s.z, y: height(s.x, s.z), yaw: Math.atan2(POND.x - s.x, POND.z - s.z) }
/** nothing else (trees, rocks, bushes) is placed inside this */
export const KEEP_CLEAR = [{ x: SWING.x, z: SWING.z, r: 7 }]
export const inKeepClear = (x: number, z: number) => KEEP_CLEAR.some((k) => (x - k.x) ** 2 + (z - k.z) ** 2 < k.r * k.r)
