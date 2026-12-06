import { describe, expect, test } from 'vitest'
import { POND, RIVER, RIVER_LEVEL, RIVER_W, WORLD, height, pondLevel, riverAt, waterDepth, waterLevel } from './terrain'

describe('terrain is the single source of truth for land and water', () => {
  test('height is finite everywhere in the world', () => {
    for (let x = -WORLD.size / 2; x <= WORLD.size / 2; x += 7) for (let z = -WORLD.size / 2; z <= WORLD.size / 2; z += 7) expect(Number.isFinite(height(x, z))).toBe(true)
  })
  test('water depth is never negative and the pond holds water', () => {
    for (let x = -140; x <= 140; x += 5) for (let z = -140; z <= 140; z += 5) expect(waterDepth(x, z)).toBeGreaterThanOrEqual(0)
    expect(waterLevel(POND.x, POND.z)).toBe(pondLevel)
    expect(waterDepth(POND.x, POND.z)).toBeGreaterThan(0.95) // deep enough to swim
  })
  test('the river starts at pond level and never rises downstream', () => {
    expect(RIVER_LEVEL[0]).toBeCloseTo(pondLevel, 6)
    for (let i = 1; i < RIVER_LEVEL.length; i++) expect(RIVER_LEVEL[i]).toBeLessThanOrEqual(RIVER_LEVEL[i - 1] + 1e-9)
  })
  test('riverAt (grid lookup) agrees with a brute-force distance near the water', () => {
    const brute = (x: number, z: number) => {
      let b = 1e9
      for (let i = 0; i < RIVER.length - 1; i++) {
        const [ax, az] = RIVER[i], [bx, bz] = RIVER[i + 1], dx = bx - ax, dz = bz - az
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)))
        b = Math.min(b, Math.hypot(x - (ax + dx * t), z - (az + dz * t)))
      }
      return b
    }
    for (const [px, pz] of RIVER.filter((_, i) => i % 5 === 0)) for (const o of [-RIVER_W * 2, -2, 0, 3, RIVER_W * 2]) {
      const x = px + o, z = pz - o * 0.5, r = riverAt(x, z)
      expect(r).not.toBeNull()
      expect(r!.d).toBeCloseTo(brute(x, z), 6)
    }
  })
})

describe('Heart Peak', async () => {
  const { PEAK, slope, trailPoint, trailAt, WALKS } = await import('./terrain')
  test('the trail can be walked from the foot to the summit (canStand: rise/dist <= 0.9, slope <= 1.1)', () => {
    let prev = trailPoint(0)
    for (let s = 0.002; s <= 1; s += 0.002) for (const lat of [-0.9, 0, 0.9]) {
      const p = trailPoint(s, lat)
      expect(slope(p.x, p.z), `s ${s.toFixed(3)} lat ${lat}`).toBeLessThan(1.1)
      if (lat === 0) { expect((p.y - prev.y) / Math.hypot(p.x - prev.x, p.z - prev.z)).toBeLessThan(0.9); prev = p }
    }
    expect(trailPoint(1).y - trailPoint(0).y).toBeGreaterThan(PEAK.H - 1)
    expect(trailPoint(1).y).toBeLessThan(180) // NetState and save_state clamp y at 200
  })
  test('the cliffs between turns are walls from s 0.15 up, so the gates can not be walked round', () => {
    for (let s = 0.15; s < 1 - 1 / PEAK.turns; s += 0.01) {
      const mid = trailPoint(s, -PEAK.dr / 2) // halfway to the next turn up
      expect(slope(mid.x, mid.z), `s ${s.toFixed(2)}`).toBeGreaterThan(1.1)
    }
  })
  test('trailAt finds the way back to s and lat', () => {
    for (const s of [0.05, 0.3, 0.62, 0.9]) { const p = trailPoint(s, 0.7), t = trailAt(p.x, p.z)!; expect(t.s).toBeCloseTo(s, 4); expect(t.lat).toBeCloseTo(0.7, 3) }
  })
  test('stays inside the walkable world and a footpath reaches the trailhead', () => {
    expect(Math.hypot(PEAK.x, PEAK.z) + PEAK.rim).toBeLessThan(WORLD.walk - 4)
    const t = trailPoint(0, 3)
    expect(Math.min(...WALKS.flat().map(([x, z]) => Math.hypot(x - t.x, z - t.z)))).toBeLessThan(2)
  })
})
