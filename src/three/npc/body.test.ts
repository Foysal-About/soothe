import { beforeAll, expect, test } from 'vitest'
import * as THREE from 'three'
import { POSTURES, clone } from '../../character/pose'
import type { AvatarFrame } from '../../character/rig'
import { PEOPLE } from './people'
import type { buildBody as BB } from './body'

let buildBody: typeof BB, buildDog: typeof import('./body').buildDog
beforeAll(async () => {
  // the materials paint small canvas textures; node has no canvas, and nothing here is drawn
  const ctx = new Proxy({}, { get: () => () => ({ addColorStop() {} }) })
  ;(globalThis as { document?: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) }
  ;({ buildBody, buildDog } = await import('./body'))
})

const frame = (speed: number, phase: number): AvatarFrame => ({ p: clone(POSTURES.stand), walkW: speed > 0 ? 1 : 0, phase, run: 0, speed, swim: 0, swimCycle: 0, swimSpeed: 0, t: phase, blink: 0, idleBreath: 0.5, lookYaw: 0.3, lookPitch: 0.1, turnLean: 0, speedLean: 0, dt: 1 / 60, post: 'stand' })

test('a person draws in three calls, with shared materials', () => {
  const a = buildBody(PEOPLE[0]), b = buildBody(PEOPLE[1])
  expect(a.meshes.length).toBeLessThanOrEqual(3)
  expect(a.meshes[0].material).toBe(b.meshes[0].material) // the body material is shared by everyone
  let drawn = 0; a.rig.root.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.layers.isEnabled(0)) drawn++ })
  expect(drawn).toBe(a.meshes.length)
})

test('the baked skin puts every vertex exactly where the original part would draw it, as the body walks', () => {
  const body = buildBody(PEOPLE[5]), rig = body.rig; rig.terrain = false
  for (let i = 0; i < 40; i++) { rig.root.position.z += 1.3 / 60; rig.apply(frame(1.3, i * 0.12)) }
  body.sync()
  const sm = body.meshes[0], geo = sm.geometry, pos = geo.attributes.position, si = geo.attributes.skinIndex
  const v = new THREE.Vector3(), want = new THREE.Vector3(), bones = sm.skeleton.bones
  sm.skeleton.update()
  let worst = 0
  for (let k = 0; k < pos.count; k += 97) {
    v.fromBufferAttribute(pos, k); want.copy(v).applyMatrix4(bones[si.getX(k)].matrixWorld) // the part's own transform
    sm.applyBoneTransform(k, v.fromBufferAttribute(pos, k)); v.applyMatrix4(sm.matrixWorld) // what the skinning shader computes
    worst = Math.max(worst, v.distanceTo(want))
  }
  expect(worst).toBeLessThan(1e-4)
})

test('building and driving a crowd is cheap', () => {
  const t0 = performance.now(), bodies = PEOPLE.slice(10, 22).map((p) => buildBody(p)), build = (performance.now() - t0) / bodies.length
  bodies.forEach((b) => { b.rig.terrain = false })
  const t1 = performance.now()
  for (let i = 0; i < 120; i++) for (const b of bodies) { b.rig.apply(frame(1.2, i * 0.1)); b.sync() }
  const per = (performance.now() - t1) / (120 * bodies.length)
  expect(build).toBeLessThan(25) // ms per body (desktop node; a phone is slower, so the crowd builds one every few frames)
  expect(per).toBeLessThan(0.25) // ms per body per frame
})

test('a dog walker\'s dog bakes the same way and trots', () => {
  const d = buildDog(3)
  expect(d.meshes.length).toBeLessThanOrEqual(3)
  for (let i = 0; i < 30; i++) { d.group.position.z += 1.2 / 60; d.pup.apply({ dt: 1 / 60, t: i / 60, speed: 1.2, moved: 1.2 / 60, gh: [0, 0, 0, 0], sit: 0, lie: 0, sleep: 0, down: 0, scratch: 0, bow: 0, alert: 0, pet: 0, happy: 0.5, pant: 1, yip: 0, carry: false, lookYaw: 0, lookPitch: 0 }); d.group.updateMatrixWorld(true); d.sync() }
  const sm = d.meshes[0]; sm.skeleton.update()
  const v = sm.applyBoneTransform(0, new THREE.Vector3().fromBufferAttribute(sm.geometry.attributes.position, 0)).applyMatrix4(sm.matrixWorld)
  expect(Number.isFinite(v.x) && v.distanceTo(d.group.position) < 1.5).toBe(true)
})
