import { describe, expect, test } from 'vitest'
import type * as THREE from 'three'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { loadGlb } from '../test/glb'
import { PACE_FIT, PACE_FIT_FEM, PACE_V, buildPaces, floorOf, measure, paceWeights, type Floor, type PaceSet } from './paces'
import { makeFeminineJog, makeFeminineWalk } from './feminineWalk'

// The real bodies and clips (textures dropped): the cadence each pace steps at, how long a foot stays down, and that a change of
// speed never jumps the cadence. Steps per minute = 120 x speed / stride (two steps per cycle).
const bodies: Record<string, { set: PaceSet; model: THREE.Object3D; floor: Floor }> = {}
const ready = (async () => {
  const anims = await loadGlb('public/models/anims.glb'), C: Record<string, THREE.AnimationClip> = {}
  for (const c of anims.animations) C[c.name] = c
  for (const role of ['bf', 'gf']) {
    const g = await loadGlb(`public/models/${role}.glb`), fem = role === 'gf'
    const walk = fem ? makeFeminineWalk(clone(g.scene), C.Walk_Formal_Loop).clip : C.Walk_Loop
    const jog = fem ? makeFeminineJog(clone(g.scene), C.Jog_Fwd_Loop).clip : C.Jog_Fwd_Loop
    const model = clone(g.scene)
    bodies[role] = { set: buildPaces(model, C.Idle_Loop, walk, jog, C.Sprint_Loop, fem ? PACE_FIT_FEM : PACE_FIT), model, floor: floorOf(model, C.Idle_Loop) }
  }
})()
const spm = (set: PaceSet, s: number) => { const w = paceWeights(s, [0, 0, 0, 0, 0]); let st = 0; set.paces.forEach((p, i) => { st += w[i] * p.stride }); return (120 * s) / st }

describe.each(['bf', 'gf'])('%s paces', (role) => {
  // slow walk, walk, brisk walk, jog, sprint: what people do at these speeds (a shorter body steps a little quicker)
  const RANGE = [[88, 112], [110, 135], [135, 165], [145, 180], [165, 200]]
  test('each pace steps at a human cadence at its speed', async () => {
    await ready
    const set = bodies[role].set
    PACE_V.forEach((v, i) => { const c = spm(set, v); expect(c, `${v} m/s`).toBeGreaterThan(RANGE[i][0]); expect(c, `${v} m/s`).toBeLessThan(RANGE[i][1]) })
  }, 60000)
  test('walking keeps a foot on the ground most of the time, running has a real stance and a flight', async () => {
    await ready
    const { set, model, floor } = bodies[role], duty = set.paces.map((p) => measure(model, p.clip, 300, floor).duty)
    for (const d of duty.slice(0, 3)) expect(d).toBeGreaterThan(0.5) // before the pelvis was re-grounded the longer walks floated (0.31)
    for (const d of duty.slice(3)) { expect(d).toBeGreaterThan(0.12); expect(d).toBeLessThan(0.45) } // the library runs: 6-16 %
  }, 60000)
  // the walk-to-jog crossing (about 2.55-2.95 m/s) is the steepest: the cadence dips as the stride lengthens into the run
  test('a change of speed never jumps the cadence', async () => {
    await ready
    const set = bodies[role].set
    let prev = spm(set, 0.5)
    for (let s = 0.55; s <= 5.2; s += 0.05) { const c = spm(set, s); expect(Math.abs(c - prev)).toBeLessThan(8); prev = c }
  }, 60000)
})

test('pace weights always sum to one and favour the nearest pace', () => {
  const w = [0, 0, 0, 0, 0]
  for (let s = 0; s < 6; s += 0.1) expect(paceWeights(s, w).reduce((a, b) => a + b, 0)).toBeCloseTo(1)
  PACE_V.forEach((v, i) => expect(paceWeights(v, w)[i]).toBeCloseTo(1))
})
