import { describe, expect, test } from 'vitest'
import { landHeight, waterLevel } from './terrain'
import { BRIDGE, CHECKPOINTS, RIDGE_BOX, ridgeDeck, ridgeZone } from './ridge'

// Flood fill with the controller's walking rules (controller.ts canStand): rise/dist <= 0.9, slope <= 1.1,
// drop/dist <= 1.4, water shallower than 3 m. Jumps, climbing and the rope are not walking, so they never connect.
const S = 0.6, X0 = RIDGE_BOX.x0, Z0 = RIDGE_BOX.z0, NX = Math.ceil((RIDGE_BOX.x1 - X0) / S), NZ = Math.ceil((RIDGE_BOX.z1 - Z0) / S)
function grid(bridge: boolean) {
  const h = new Float32Array(NX * NZ), w = new Float32Array(NX * NZ), deck = new Uint8Array(NX * NZ)
  for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) {
    const x = X0 + i * S, z = Z0 + j * S, d = ridgeDeck(x, z)
    const y = Math.max(landHeight(x, z), d && (bridge || d.kind !== 'bridge') ? d.y : -Infinity)
    h[i * NZ + j] = y; w[i * NZ + j] = waterLevel(x, z) - y; deck[i * NZ + j] = d && (bridge || d.kind !== 'bridge') ? 1 : 0
  }
  return { h, w, deck }
}
const G = { on: grid(true), off: grid(false) }
const idx = (x: number, z: number) => Math.round((x - X0) / S) * NZ + Math.round((z - Z0) / S)
function flood(sx: number, sz: number, bridge = true) {
  const { h, w, deck } = bridge ? G.on : G.off, seen = new Uint8Array(NX * NZ), q = [idx(sx, sz)]; seen[q[0]] = 1
  const sl = (i: number, j: number) => deck[i * NZ + j] ? 0 : i < 1 || j < 1 || i >= NX - 1 || j >= NZ - 1 ? 9 : Math.hypot(h[(i + 1) * NZ + j] - h[(i - 1) * NZ + j], h[i * NZ + j + 1] - h[i * NZ + j - 1]) / (2 * S)
  while (q.length) {
    const c = q.pop()!, i = Math.floor(c / NZ), j = c % NZ
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const a = i + di, b = j + dj; if (a < 1 || b < 1 || a >= NX - 1 || b >= NZ - 1) continue
      const n = a * NZ + b; if (seen[n]) continue
      const dist = S * Math.hypot(di, dj), dy = h[n] - h[c]
      if (dy / dist > 0.9 || -dy / dist > 1.4 || sl(a, b) > 1.1 || w[n] >= 3) continue
      seen[n] = 1; q.push(n)
    }
  }
  return (x: number, z: number) => seen[idx(x, z)] === 1
}

describe('Lumen Ridge: the only way up is the route', () => {
  const P = { camp: [-214, -20], fordEast: [-244.6, -39.2], landing: [-259.8, -40.6], lower: [-300, -32], bridgeS: [-300, -18.4], north: [-300, 18], wallBase: [-320.4, 17], upperN: [-338, 16], ropeN: [-340, 1.6], upperS: [-338, -20], summit: [-356, -68] } as const
  const at = (r: (x: number, z: number) => boolean, k: keyof typeof P) => r(P[k][0], P[k][1])
  test('from base camp the ford can be reached, but nothing across the creek', () => {
    const r = flood(...P.camp)
    expect(at(r, 'fordEast')).toBe(true)
    for (const k of ['landing', 'lower', 'north', 'upperN', 'upperS', 'summit'] as const) expect(at(r, k), k).toBe(false)
  })
  test('from the landing the ramp leads up to the bridge; across the gorge only over the bridge', () => {
    expect(at(flood(...P.landing), 'bridgeS')).toBe(true)
    expect(at(flood(...P.landing), 'fordEast')).toBe(false)
    const off = flood(...P.landing, false)
    for (const k of ['north', 'upperN', 'upperS', 'summit'] as const) expect(at(off, k), k).toBe(false)
    expect(at(flood(...P.landing), 'north')).toBe(true)
  })
  test('the north tier is closed off by the granite wall, the upper tier split by the stream, the summit up the switchbacks', () => {
    const n = flood(...P.north, false)
    expect(at(n, 'wallBase')).toBe(true); expect(at(n, 'upperN')).toBe(false)
    const u = flood(...P.upperN); expect(at(u, 'ropeN')).toBe(true); expect(at(u, 'upperS')).toBe(false); expect(at(u, 'north')).toBe(false)
    const s = flood(...P.upperS); expect(at(s, 'summit')).toBe(true); expect(at(s, 'upperN')).toBe(false); expect(at(s, 'lower')).toBe(false)
  })
  test('every checkpoint is dry, walkable ground in its own zone; the summit stays under the wire clamp', () => {
    for (const c of CHECKPOINTS) {
      const y = Math.max(landHeight(c.x, c.z), ridgeDeck(c.x, c.z)?.y ?? -Infinity)
      expect(ridgeZone(c.x, y, c.z), `${c.zone} ${c.x},${c.z}`).toBe(c.zone)
      expect(waterLevel(c.x, c.z) < y, `${c.x},${c.z} dry`).toBe(true)
    }
    expect(landHeight(P.summit[0], P.summit[1])).toBeLessThan(150)
    expect(ridgeDeck(BRIDGE.ax, (BRIDGE.az + BRIDGE.bz) / 2)!.kind).toBe('bridge')
  })
})
