import { beforeAll, expect, test } from 'vitest'
import * as THREE from 'three'
import { POSTURES, clone } from '../pose'
import { gait } from '../gait'
import type { AvatarFrame } from '../rig'
import { PRESETS } from './config'
import type { ProceduralHuman as PH } from './ProceduralHuman'

let ProceduralHuman: typeof PH
beforeAll(async () => {
  // the materials paint small canvas textures; node has no canvas, and nothing here is drawn
  const ctx = new Proxy({}, { get: () => () => ({ addColorStop() {} }) })
  ;(globalThis as { document?: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) }
  ProceduralHuman = (await import('./ProceduralHuman')).ProceduralHuman
})

/** walk a body straight ahead on flat ground and measure how fast a planted foot moves over the ground (it should not) */
function slip(id: 'cb' | 'cg', speed: number, run: number) {
  const rig = new ProceduralHuman(PRESETS[id]); rig.terrain = false
  const dt = 1 / 60, p = clone(POSTURES.stand), track: THREE.Vector3[][] = [[], []]
  let phase = 0, z = 0
  for (let k = 0; k < 360; k++) {
    phase += gait(speed, rig.legLen, run, true).rate * dt; z += speed * dt
    rig.root.position.set(0, 0, z); rig.root.updateMatrixWorld(true)
    const f: AvatarFrame = { p, walkW: 1, phase, run, speed, swim: 0, swimCycle: 0, swimSpeed: 0, t: k * dt, blink: 0, idleBreath: 0.5, lookYaw: 0, lookPitch: 0, turnLean: 0, speedLean: 0, dt, post: 'stand', rev: false, emote: null, fly: 0, jump: null }
    rig.apply(f)
    rig.sk.foot.forEach((ft, i) => track[i].push(ft.getWorldPosition(new THREE.Vector3())))
  }
  // planted = the ankle at its lowest height (flat on the ground), two frames running
  const floor = Math.min(...track.flat().map((v) => v.y)) + 0.012
  let sum = 0, n = 0, lat = 0
  for (const t of track) for (let k = 61; k < t.length; k++) {
    if (t[k].y > floor || t[k - 1].y > floor) continue
    sum += Math.hypot(t[k].x - t[k - 1].x, t[k].z - t[k - 1].z) / dt; n++
    lat = Math.max(lat, Math.abs(t[k].x - t[k - 1].x) / dt)
  }
  return { slide: sum / Math.max(1, n), lat, n }
}

for (const id of ['cb', 'cg'] as const) {
  test(`${id}: the planted foot stays put at walk, brisk walk and run`, () => {
    for (const [speed, run] of [[0.9, 0], [1.5, 0], [2.2, 0.5], [3.3, 1], [5.2, 1]]) { // the controller's slow walk, walk, brisk walk, jog and sprint
      const s = slip(id, speed, run)
      expect(s.n).toBeGreaterThan(30)
      expect(s.slide).toBeLessThan(0.03 * speed + 0.02) // before the ankle-IK fix the shoe glided at 0.13-0.3 m/s
      expect(s.lat).toBeLessThan(0.01) // no sideways skating from the pelvis shift, tilt and turn (was up to 0.1 m/s)
    }
  })
}

/** walk, then stop the way the controller does; how far does a foot travel while it is on the ground? */
function stopGlide(id: 'cb' | 'cg', speed0: number) {
  const rig = new ProceduralHuman(PRESETS[id]); rig.terrain = false
  const dt = 1 / 60, p = clone(POSTURES.stand), track: THREE.Vector3[][] = [[], []]
  let phase = 0, z = 0, v = speed0, gs = speed0, w = 1
  for (let k = 0; k < 240; k++) {
    if (k >= 120) { v = Math.max(0, v - 12 * dt); w *= Math.exp(-dt * 9); if (w < 0.003) w = 0 } // DECEL, and walkW fading out
    gs += (v - gs) * (1 - Math.exp(-dt * 40)); z += v * dt // as Controller.gaitSpeed
    if (w > 0) phase += gait(gs, rig.legLen, 0, true).rate * dt
    rig.root.position.set(0, 0, z); rig.root.updateMatrixWorld(true)
    rig.apply({ p, walkW: w, phase, run: 0, speed: gs, swim: 0, swimCycle: 0, swimSpeed: 0, t: k * dt, blink: 0, idleBreath: 0.5, lookYaw: 0, lookPitch: 0, turnLean: 0, speedLean: 0, dt, post: 'stand', rev: false, emote: null, fly: 0, jump: null })
    rig.sk.foot.forEach((ft, i) => track[i].push(ft.getWorldPosition(new THREE.Vector3())))
  }
  const floor = Math.min(...track.flat().map((q) => q.y)) + 0.012
  let glide = 0
  for (const t of track) for (let k = 121; k < t.length; k++) if (t[k].y <= floor && t[k - 1].y <= floor) glide += Math.hypot(t[k].x - t[k - 1].x, t[k].z - t[k - 1].z)
  const end = track.map((t) => t[t.length - 1])
  return { glide, apart: Math.abs(end[0].z - end[1].z) }
}

for (const id of ['cb', 'cg'] as const) {
  test(`${id}: stopping steps the feet in instead of sliding them`, () => {
    for (const sp of [1.15, 2.15]) {
      const s = stopGlide(id, sp)
      expect(s.glide).toBeLessThan(0.01) // metres a grounded foot moves during the whole stop (was 0.10-0.17)
      expect(s.apart).toBeLessThan(0.05) // and they end side by side, under the hips
    }
  })
}

test('the upper body leans into a start, sits back against a stop and settles (secondary motion)', () => {
  const rig = new ProceduralHuman(PRESETS.cb); rig.terrain = false
  const dt = 1 / 60, p = clone(POSTURES.stand), pitch: number[] = []
  let phase = 0, z = 0, v = 0, w = 0
  for (let k = 0; k < 300; k++) {
    const want = k < 150 ? 2.15 : 0
    v = want > v ? Math.min(want, v + 5 * dt) : Math.max(want, v - 7 * dt) // ACCEL_H / DECEL_H
    w += ((v > 0.15 ? 1 : 0) - w) * (1 - Math.exp(-dt * (v > 0.15 ? 7 : 9)))
    phase += gait(v, rig.legLen, 0, true).rate * dt; z += v * dt
    rig.root.position.set(0, 0, z); rig.root.updateMatrixWorld(true)
    rig.apply({ p, walkW: w, phase, run: 0, speed: v, swim: 0, swimCycle: 0, swimSpeed: 0, t: k * dt, blink: 0, idleBreath: 0.5, lookYaw: 0, lookPitch: 0, turnLean: 0, speedLean: 0, dt, post: 'stand', rev: false, emote: null, fly: 0, jump: null })
    pitch.push(rig.sk.torso.rotation.x)
  }
  const avg = (a: number, b: number) => pitch.slice(a, b).reduce((s, x) => s + x, 0) / (b - a)
  const cruise = avg(100, 150)
  expect(Math.max(...pitch.slice(5, 40))).toBeGreaterThan(cruise + 0.03) // leaning into the start
  expect(Math.min(...pitch.slice(150, 200))).toBeLessThan(avg(260, 300) - 0.03) // sitting back against the stop
  expect(Math.abs(pitch[299] - pitch[290])).toBeLessThan(0.005) // and settled a second later
  for (const x of pitch) expect(Number.isFinite(x)).toBe(true)
})
