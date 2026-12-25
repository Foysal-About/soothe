import { describe, expect, test, vi } from 'vitest'
import * as THREE from 'three'
import type { AvatarFrame } from '../character/rig'
import { POSTURES, clone } from '../character/pose'
import { defaultLook } from '../character/rig'

// The real couple (gf.glb, bf.glb, anims.glb; textures dropped) walked, run and stopped on flat ground: a foot on the ground
// must hold still in the world (stride-matched paces plus the foot lock), and a stop must finish its step and stand.
vi.mock('./models', async () => {
  const { loadGlb } = await import('../test/glb')
  const [anims, bf, gf] = await Promise.all(['anims', 'bf', 'gf'].map((n) => loadGlb(`public/models/${n}.glb`)))
  const clips: Record<string, THREE.AnimationClip> = {}; for (const c of anims.animations) clips[c.name] = c
  return { assets: { hair: {}, bf, gf, clips }, loadAssets: async () => {} }
})
const { SkinnedHuman } = await import('./skinned')

/** run a speed profile; returns the mean world slip (m/s) of feet within 2 cm of the floor, and the rig */
function drive(role: 'bf' | 'gf', profile: (t: number) => number, secs: number) {
  const rig = new SkinnedHuman(role, defaultLook(role)); rig.ground = () => 0
  const dt = 1 / 60, p = clone(POSTURES.stand), feet = ['foot_l', 'foot_r'].map((n) => rig.root.getObjectByName(n)!), balls = ['ball_l', 'ball_r'].map((n) => rig.root.getObjectByName(n)!)
  const r0 = rig as unknown as { ankleH: number; ballH: number }, a = new THREE.Vector3(), b = new THREE.Vector3()
  // the point a down foot stands on: the heel (ankle) while it is down, else the ball; slip = how fast that point moves
  const last = [new THREE.Vector3(), new THREE.Vector3()], lastK = [-1, -1]
  let slip = 0, n = 0, z = 0
  for (let k = 0; k * dt < secs; k++) {
    const sp = profile(k * dt); z += sp * dt; rig.root.position.set(0, 0, z)
    const f: AvatarFrame = { p, walkW: 1, phase: 0, run: 0, speed: sp, swim: 0, swimCycle: 0, swimSpeed: 0, t: k * dt, blink: 0, idleBreath: 0.5, lookYaw: 0, lookPitch: 0, turnLean: 0, speedLean: 0, dt, post: 'stand', rev: false, emote: null, fly: 0, jump: null }
    rig.apply(f)
    for (let i = 0; i < 2; i++) {
      feet[i].getWorldPosition(a); balls[i].getWorldPosition(b); expect(Number.isFinite(a.x + a.y + a.z)).toBe(true)
      const kind = a.y < r0.ankleH + 0.05 ? 0 : b.y < r0.ballH + 0.035 ? 1 : -1, P = kind === 0 ? a : b
      if (k > 30 && kind >= 0 && kind === lastK[i]) { slip += Math.hypot(P.x - last[i].x, P.z - last[i].z) / dt; n++ }
      last[i].copy(P); lastK[i] = kind
    }
  }
  return { slip: slip / Math.max(1, n), n, rig, feet }
}
const ramp = (v: number, acc: number, dec: number, stopAt: number) => (t: number) => t < stopAt ? Math.min(v, t * acc) : Math.max(0, v - (t - stopAt) * dec)

describe.each(['bf', 'gf'] as const)('%s', (role) => {
  test.each([['walk', 1.5], ['brisk walk', 2.2], ['jog', 3.3], ['sprint', 5.2]])('%s: planted feet hold still', (_, v) => {
    const r = drive(role, ramp(v as number, 4.8, 5, 99), 4)
    expect(r.n).toBeGreaterThan(20)
    expect(r.slip).toBeLessThan((v as number) > 5 ? 0.3 : 0.12) // the sprint's push-off sweeps faster than the body for a frame or two (it was 1-2.5 m/s)
  })
  test('a stop finishes its step, then stands with the feet side by side', () => {
    const r = drive(role, ramp(1.5, 4.8, 5, 3), 5)
    expect(r.slip).toBeLessThan(0.12)
    const s = r.rig as unknown as { settled: boolean }; expect(s.settled).toBe(true)
    const a = r.feet[0].getWorldPosition(new THREE.Vector3()), b = r.feet[1].getWorldPosition(new THREE.Vector3())
    expect(Math.abs(a.z - b.z)).toBeLessThan(0.25) // no stance frozen mid-stride (that is 0.5-0.7 m)
  })
})
