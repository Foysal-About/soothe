import { beforeAll, expect, test } from 'vitest'
import * as THREE from 'three'
import { cleanState } from '../../net/state'
import { CATALOG, DEFAULT_LOOK, decodeLook, encodeLook } from './looks'
import { SdfNode, ellipsoid, extract } from './sdf'
import type { RedHuman as RH } from './RedHuman'
import { idleFrame } from '../../three/charPreview'

let RedHuman: typeof RH
beforeAll(async () => {
  // the materials paint canvas textures; node has no canvas and nothing here is drawn
  const ctx = new Proxy({}, { get: (_t, k) => k === 'getImageData' ? (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : () => ({ addColorStop() {} }) })
  ;(globalThis as { document?: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) }
  RedHuman = (await import('./RedHuman')).RedHuman
})

test('a look packs into one number and back, and garbage falls back to the default', () => {
  for (const id of ['rb', 'rg'] as const) {
    const C = CATALOG(id)
    for (let h = 0; h < C.hair.length; h++) for (let o = 0; o < C.outfit.length; o++) {
      const l = { hair: h, color: (h + o) % 8, outfit: o, shoes: o % C.shoes.length, acc: (h * 3 + o) & ((1 << C.acc.length) - 1), extra: o % C.extra.length }
      expect(decodeLook(id, encodeLook(l))).toEqual(l)
    }
    expect(decodeLook(id, -1)).toEqual(DEFAULT_LOOK[id]); expect(decodeLook(id, 'x')).toEqual(DEFAULT_LOOK[id]); expect(decodeLook(id, 1.5)).toEqual(DEFAULT_LOOK[id])
  }
})

test('the wire keeps a valid look code and drops a bad one', () => {
  const base = { x: 0, y: 0, z: 0, yaw: 0, sp: 0, run: 0, po: 'stand', em: null, ed: 0, ei: 0, br: 0, sg: 0, sa: 0, sv: 0, bt: 0, bp: 0, bv: 0, bd: 0, cid: 'rg' }
  expect(cleanState({ ...base, rl: 1234 })?.rl).toBe(1234)
  expect(cleanState({ ...base, rl: -3 })?.rl).toBeUndefined()
  expect(cleanState({ ...base, rl: 1 << 22 })?.rl).toBeUndefined()
  expect(cleanState({ ...base, rl: '7' })?.rl).toBeUndefined()
  expect(cleanState(base)?.cid).toBe('rg')
})

test('surface nets put vertices on the surface with outward normals and outward-wound triangles', () => {
  const R = 0.1, f = new SdfNode([ellipsoid('pelvis', [0.01, 0.02, -0.01], [R, R, R], 0)])
  const m = extract(f, [-0.15, -0.15, -0.15], [0.15, 0.15, 0.15], 0.01)
  expect(m.idx.length / 3).toBeGreaterThan(500)
  for (let i = 0; i < m.pos.length / 3; i++) {
    const x = m.pos[i * 3] - 0.01, y = m.pos[i * 3 + 1] - 0.02, z = m.pos[i * 3 + 2] + 0.01, r = Math.hypot(x, y, z)
    expect(Math.abs(r - R)).toBeLessThan(0.0015)
    expect((x * m.nrm[i * 3] + y * m.nrm[i * 3 + 1] + z * m.nrm[i * 3 + 2]) / r).toBeGreaterThan(0.95)
    expect(m.bone[i]).toBe('pelvis')
  }
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3()
  for (let t = 0; t < m.idx.length; t += 3) {
    a.fromArray(m.pos, m.idx[t] * 3); b.fromArray(m.pos, m.idx[t + 1] * 3); c.fromArray(m.pos, m.idx[t + 2] * 3)
    const n = b.clone().sub(a).cross(c.clone().sub(a)), mid = a.clone().add(b).add(c).multiplyScalar(1 / 3).sub(new THREE.Vector3(0.01, 0.02, -0.01))
    if (n.lengthSq() > 1e-14) expect(n.dot(mid)).toBeGreaterThan(0) // (projection can collapse a sliver to nothing)
  }
})

test.each(['rg', 'rb'] as const)('%s builds within budget, skinned soundly, and stands on the ground', (id) => {
  const rig = new RedHuman(id, DEFAULT_LOOK[id], 1); rig.terrain = false
  expect(rig.red.build.tris).toBeLessThan(125000)
  expect(rig.red.build.tris).toBeGreaterThan(40000)
  let skinned = 0
  rig.root.traverse((o) => {
    const m = o as THREE.SkinnedMesh; if (!m.isSkinnedMesh) return
    skinned++
    const w = m.geometry.attributes.skinWeight, p = m.geometry.attributes.position
    for (let i = 0; i < w.count; i++) { expect(Math.abs(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i) - 1)).toBeLessThan(1e-4); expect(Number.isFinite(p.getX(i) + p.getY(i) + p.getZ(i))).toBe(true) }
  })
  expect(skinned).toBeGreaterThan(5)
  for (let k = 0; k < 30; k++) rig.apply(idleFrame(k / 60, 1 / 60, null))
  // the soles rest on the ground and the top of the head is at the body's height
  const lo = Math.min(...rig.red.sk.foot.map((f) => f.getWorldPosition(new THREE.Vector3()).y)) - 0.075
  expect(Math.abs(lo)).toBeLessThan(0.03)
  expect(Math.abs(rig.headWorld.y - rig.height)).toBeLessThan(0.05)
  rig.dispose()
}, 30000)

test('an outfit packs into a short code and back; unknown or misplaced items are dropped', async () => {
  const { ITEMS, SLOTS, decodeWear, encodeWear, defaultWear, resolveWear, wearItem, itemIndex } = await import('./catalog')
  for (const id of ['rb', 'rg'] as const) {
    const w = defaultWear(id), code = encodeWear(w)
    expect(code).toMatch(/^[0-9a-z]{33}$/)
    expect(decodeWear(code)).toEqual(w)
    expect(resolveWear(id, {}).top).toBeDefined(); expect(resolveWear(id, {}).shoes).toBeDefined()
  }
  // every item survives the round trip in its own slot, with its last colourway
  ITEMS.forEach((it, i) => { const w = { [it.slot]: [i, it.v.length - 1] }; expect(decodeWear(encodeWear(w))).toEqual(w) })
  expect(new Set(ITEMS.map((x) => x.id)).size).toBe(ITEMS.length)
  // a dress takes the place of the bottom, and a bottom takes off a dress
  const dressI = itemIndex.get('f-gown')!, jeans = itemIndex.get('f-skinny')!
  let w = wearItem(defaultWear('rg'), jeans, 0); w = wearItem(w, dressI, 0); expect(w.bottom).toBeUndefined()
  w = wearItem(w, jeans, 1); expect(w.top).toBeUndefined(); expect(resolveWear('rg', w).top).toBeDefined()
  // garbage: wrong length, an item in the wrong slot, a variant past the end
  expect(decodeWear('x')).toBeNull(); expect(decodeWear(12)).toBeNull()
  const shoe = itemIndex.get('m-cowboy')!, bad = SLOTS.map((s) => (s === 'top' ? (shoe + 1).toString(36).padStart(2, '0') + '0' : '00z')).join('')
  expect(decodeWear(bad)).toEqual({})
  const base = { x: 0, y: 0, z: 0, yaw: 0, sp: 0, run: 0, po: 'stand', em: null, ed: 0, ei: 0, br: 0, sg: 0, sa: 0, sv: 0, bt: 0, bp: 0, bv: 0, bd: 0, cid: 'rg' }
  expect(cleanState({ ...base, rw: encodeWear(defaultWear('rg')) })?.rw).toBe(encodeWear(defaultWear('rg')))
  expect(cleanState({ ...base, rw: 'DROP TABLE' })?.rw).toBeUndefined()
})

test.each(['rb', 'rg'] as const)('every %s item builds and is meshed (outfits round-robin through the stock)', async (id) => {
  const { ITEMS, stockFor, SLOTS } = await import('./catalog')
  const by = new Map(SLOTS.map((s) => [s, stockFor(id).filter((it) => it.slot === s && !it.fills)]))
  const dresses = stockFor(id).filter((it) => it.fills)
  const n = Math.max(...[...by.values()].map((l) => l.length))
  for (let k = 0; k < n + dresses.length; k++) {
    const w: Record<string, [number, number]> = {}
    for (const [s, l] of by) if (l.length) { const it = l[(k + s.length) % l.length]; w[s] = [ITEMS.indexOf(it), k % it.v.length] }
    if (k >= n) { const it = dresses[k - n]; w.top = [ITEMS.indexOf(it), k % it.v.length]; delete w.bottom }
    const rig = new RedHuman(id, DEFAULT_LOOK[id], 0.65, w); rig.terrain = false
    const parts = rig.red.build.parts
    for (const s of ['top', 'outer', 'bottom'] as const) {
      const e = w[s]; if (!e) continue
      const g = ITEMS[e[0]].g
      if (g.k === 'skirt' || (s === 'outer' && g.k === 'braces')) continue
      expect(parts, `${ITEMS[e[0]].id} has no mesh`).toContain(`cloth-${s}`)
    }
    expect(parts).toContain('cloth-shoe')
    if (w.bottom && ITEMS[w.bottom[0]].g.k === 'skirt') expect(rig.red.sway.length).toBeGreaterThan(0)
    expect(rig.red.build.tris).toBeLessThan(200000)
    for (let f = 0; f < 3; f++) rig.apply(idleFrame(f / 60, 1 / 60, null))
    rig.root.traverse((o) => { const m = o as THREE.SkinnedMesh; if (m.isSkinnedMesh) { const p = m.geometry.attributes.position; for (let i = 0; i < p.count; i += 97) expect(Number.isFinite(p.getX(i) + p.getY(i) + p.getZ(i))).toBe(true) } })
    rig.dispose()
  }
}, 240000)
