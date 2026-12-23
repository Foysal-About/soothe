import { describe, expect, test } from 'vitest'
import { PLACES, airOK, fromWire, passDist, passes, toWire, walkOK } from './atlas'
import { HOME, TILE, filler } from './atlas'
import { WORLD, edgeR, height, landHeight, slope, waterLevel } from './terrain'
import { inRidge } from './ridge'

// One flood fill over the whole big map from the meadow's start, with the controller's walking rules (canStand): rise/dist
// <= 0.9, slope <= 1.1, drop/dist <= 1.4, water shallower than 3 m, and past the meadow's edge only where walkOK says so.
const S = 2, H = 1200, N = Math.round((2 * H) / S) + 1
const h = new Float32Array(N * N), w = new Float32Array(N * N), seen = new Uint8Array(N * N)
const at = (x: number, z: number) => Math.round((x + H) / S) * N + Math.round((z + H) / S)
const allowed = (x: number, z: number) => edgeR(x, z) <= WORLD.edge + 24 || inRidge(x, z) || walkOK(x, z)
for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
  const x = -H + i * S, z = -H + j * S
  if (!allowed(x, z)) { h[i * N + j] = NaN; continue }
  const y = height(x, z); h[i * N + j] = y; w[i * N + j] = waterLevel(x, z) - y
}
{
  const q = [at(0, 0)]; seen[q[0]] = 1
  while (q.length) {
    const c = q.pop()!, i = Math.floor(c / N), j = c % N
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const a = i + di, b = j + dj; if (a < 1 || b < 1 || a >= N - 1 || b >= N - 1) continue
      const n = a * N + b; if (seen[n] || Number.isNaN(h[n])) continue
      const x = -H + a * S, z = -H + b * S, dist = S * Math.hypot(di, dj), dy = h[n] - h[c]
      if (dy / dist > 0.9 || -dy / dist > 1.4 || slope(x, z) > 1.1 || w[n] >= 3) continue
      seen[n] = 1; q.push(n)
    }
  }
}

describe('the big map', () => {
  for (const p of PLACES) test(`${p.info.name} can be walked to from the meadow`, () => {
    expect(seen[at(p.x + Math.round(p.info.spawn.x / S) * S, p.z + Math.round(p.info.spawn.z / S) * S)]).toBe(1)
  })
  test('nobody walks out into the wild mountains between the places', () => {
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      if (!seen[i * N + j]) continue
      const x = -H + i * S, z = -H + j * S
      expect(Math.max(Math.abs(x), Math.abs(z)) <= HOME || PLACES.some((p) => Math.abs(x - p.x) <= TILE && Math.abs(z - p.z) <= TILE)).toBe(true)
    }
  })
  test('the land meets at the tile edges (no step where the meshes join)', () => {
    for (const p of PLACES) for (let k = -TILE; k <= TILE; k += 10) for (const [x, z] of [[p.x + k, p.z - TILE], [p.x + k, p.z + TILE], [p.x - TILE, p.z + k], [p.x + TILE, p.z + k]]) {
      expect(Math.abs(landHeight(x + 0.01 * Math.sign(x - p.x), z + 0.01 * Math.sign(z - p.z)) - landHeight(x - 0.01 * Math.sign(x - p.x), z - 0.01 * Math.sign(z - p.z)))).toBeLessThan(0.5)
    }
    for (let k = -HOME; k <= HOME; k += 10) if (passDist(k, HOME) > 50) expect(Math.abs(landHeight(k, HOME - 0.01) - filler(k, HOME))).toBeLessThan(0.5) // (a pass is cut through on purpose)
  })
  test('every pass floor is above water', () => { for (const p of passes()) for (let s = 0; s < p.len; s += 2) { const x = p.ax + p.dx * s, z = p.az + p.dz * s; expect(waterLevel(x, z) - height(x, z)).toBeLessThan(0.5) } })
  test('flight is allowed over every pass and place', () => { for (const p of PLACES) expect(airOK(p.x, p.z)).toBe(true) })
  test('positions survive the wire', () => {
    for (const [x, z] of [[0, 0], [399, -399], [420, 0], [800, -400], [1100, -700], [-650, 410], [30, 1100]]) {
      const v = toWire(x, z); expect(Math.abs(v.x)).toBeLessThanOrEqual(400); expect(Math.abs(v.z)).toBeLessThanOrEqual(400)
      const b = fromWire(v.x, v.z, v.rg); expect(b.x).toBeCloseTo(x); expect(b.z).toBeCloseTo(z)
    }
  })
})
