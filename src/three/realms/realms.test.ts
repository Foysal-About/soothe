import { describe, expect, test } from 'vitest'
import { REALMS } from './index'

// Flood fill from the spawn with the controller's walking rules (controller.ts canStand): rise/dist <= 0.9, slope <= 1.1,
// drop/dist <= 1.4, water shallower than 3 m. The walkable edge is 326 m from the middle, so every realm needs its own rim.
const S = 1, H = 340, N = Math.round((2 * H) / S) + 1
for (const R of REALMS) {
  describe(`${R.name} (realm ${R.id})`, () => {
    const h = new Float32Array(N * N), w = new Float32Array(N * N)
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const x = -H + i * S, z = -H + j * S, y = R.height(x, z); h[i * N + j] = y; w[i * N + j] = R.water(x, z) - y }
    const at = (x: number, z: number) => Math.round((x + H) / S) * N + Math.round((z + H) / S)
    const seen = new Uint8Array(N * N), q = [at(R.spawn.x, R.spawn.z)]; seen[q[0]] = 1
    const sl = (i: number, j: number) => Math.hypot(h[(i + 1) * N + j] - h[(i - 1) * N + j], h[i * N + j + 1] - h[i * N + j - 1]) / (2 * S)
    let far = 0
    while (q.length) {
      const c = q.pop()!, i = Math.floor(c / N), j = c % N
      far = Math.max(far, Math.hypot(-H + i * S, -H + j * S))
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const a = i + di, b = j + dj; if (a < 1 || b < 1 || a >= N - 1 || b >= N - 1) continue
        const n = a * N + b; if (seen[n]) continue
        const dist = S * Math.hypot(di, dj), dy = h[n] - h[c]
        if (dy / dist > 0.9 || -dy / dist > 1.4 || sl(a, b) > 1.1 || w[n] >= 3) continue
        seen[n] = 1; q.push(n)
      }
    }
    const reach = (x: number, z: number, r: number) => { for (let dx = -r; dx <= r; dx += S) for (let dz = -r; dz <= r; dz += S) if (dx * dx + dz * dz <= r * r && seen[at(x + dx, z + dz)]) return true; return false }
    test('the land is finite everywhere', () => { expect(h.every(Number.isFinite)).toBe(true) })
    test('the spawn is dry and level enough to stand on', () => { expect(R.water(R.spawn.x, R.spawn.z) - R.height(R.spawn.x, R.spawn.z)).toBeLessThan(0.3); expect(sl(Math.round((R.spawn.x + H) / S), Math.round((R.spawn.z + H) / S))).toBeLessThan(0.5) })
    test('a natural rim keeps you inside the walkable edge', () => { expect(far).toBeLessThan(300) })
    test('every spot can be walked to', () => { for (const s of R.spots) expect(reach(s.x, s.z, Math.max(1, s.r)), `${s.kind} ${s.key}`).toBe(true) })
    test('keys are unique and there is plenty to find', () => {
      expect(new Set(R.spots.map((s) => s.key)).size).toBe(R.spots.length)
      expect(R.spots.filter((s) => s.kind === 'find').length).toBeGreaterThanOrEqual(6)
      expect(R.zones.length).toBeGreaterThanOrEqual(3)
    })
  })
}
test('realm ids are unique wire values 1..15', () => { const ids = REALMS.map((r) => r.id); expect(new Set(ids).size).toBe(ids.length); expect(ids.every((i) => i >= 1 && i <= 15)).toBe(true) })
