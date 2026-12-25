import * as THREE from 'three'
import type { AvatarFrame } from '../rig'
import { PRESETS, variant } from '../proc/config'
import { ProceduralHuman } from '../proc/ProceduralHuman'
import { windU } from '../../three/vegetation'
import { REST_CURL, setCurl } from './anatomy'
import { buildRed, type RedBody } from './build'
import type { RedId, RedLook } from './looks'
import type { Wear } from './catalog'

const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt))
/** build density: phones get a coarser body and fewer hair cards */
export const redQuality = () => (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches ? 0.65 : 1)

/**
 * Red, him or her: the realistic bodies. The motion is ProceduralHuman's (human gait with planted feet, emotes, hand
 * holding, sitting, lying, swimming, climbing, flight) driving a sculpted, skinned body; on top of it this adds the
 * fingers (relaxed curl, a grip on oars and holds, a softer hold of a hand), the hair's and the skirt's follow-through
 * from the body's motion and the wind, and a kiss's pursed lips.
 */
export class RedHuman extends ProceduralHuman {
  readonly red: RedBody
  private curl = [[...REST_CURL], [...REST_CURL]]; private th = [0.15, 0.15]
  private hv = { x: new THREE.Vector3(), v: new THREE.Vector3(), last: new THREE.Vector3(), lastV: new THREE.Vector3(), init: false }
  private sv = { x: new THREE.Vector3(), v: new THREE.Vector3(), last: new THREE.Vector3(), init: false }
  private hairLen: number
  private t = Math.random() * 10
  private tmp = new THREE.Vector3(); private tq = new THREE.Quaternion()
  // scratch vectors for the springs (they run every frame for every Red body: no garbage per frame)
  private w = [0, 1, 2, 3, 4, 5, 6].map(() => new THREE.Vector3())

  constructor(id: RedId, look: RedLook, quality = redQuality(), wear?: Wear) {
    const red = buildRed(id, look, quality, wear)
    // from the A-pose the skin was bound in to the rig's neutral stand (the motion code writes angles from zero)
    const sk = red.sk
    for (const g of [...sk.upper, ...sk.lower, ...sk.hand, ...sk.thigh, ...sk.calf, ...sk.foot]) g.rotation.set(0, 0, 0)
    const base = PRESETS[id === 'rb' ? 'cb' : 'cg']
    const cfg = variant(base, { id, body: { ...base.body, legLen: red.b.legLen }, motion: id === 'rb' ? { arm: 1.12, elbow: -7, twist: 0.9, list: 0.75, step: 0.086, lean: 0.6, asym: 0.08, bounce: 1.18 } : { arm: 0.9, elbow: -8, twist: 1.15, list: 1.1, step: 0.064, lean: -0.4, asym: -0.04, bounce: 0.92 } })
    super(cfg, { sk, hair: { still: red.hair.mesh, sway: null, swayLen: 0 }, own: red.own })
    this.red = red
    // small facial parts do not cast shadows (lashes and lids flicker in a shadow map); the bounds cover any pose
    red.face.head.traverse((o) => { o.castShadow = false })
    this.root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) (o as THREE.SkinnedMesh).boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.15, 0), 1.25) })
    this.hairLen = red.hair.mesh.userData.len ?? 0.1
  }

  apply(f: AvatarFrame) {
    const dt = Math.min(0.1, Math.max(0.001, f.dt ?? 1 / 60)), sk = this.red.sk
    this.red.face.pucker = f.emote && /^(kiss|smooch)$/.test(f.emote.n) ? 1 : 0
    super.apply(f)
    // breathing scales the chest bone: keep the head and arms their own size
    const ts = sk.torso.scale
    if (ts.x !== 1 || ts.y !== 1) { sk.neck.scale.set(1 / ts.x, 1 / ts.y, 1 / ts.z); for (const u of sk.upper) u.scale.copy(sk.neck.scale) }
    // fingers: relaxed, curled round a grip, soft round a held hand, a little tighter when running
    const run = Math.min(1, Math.max(0, (f.speed - 2.4) / 1.5)) * f.walkW
    for (let i = 0; i < 2; i++) {
      const held = f.hand && (f.hand.side === 'l') === (i === 0) ? this.handW : 0, grip = Math.max(this.gripW, f.hang ?? 0)
      const tgt = REST_CURL.map((r, k) => r + run * [0.35, 0.45, 0.3][k] + held * [0.35, 0.45, 0.3][k] + grip * [0.95, 1.05, 0.75][k])
      for (let k = 0; k < 3; k++) this.curl[i][k] = damp(this.curl[i][k], tgt[k], 12, dt)
      this.th[i] = damp(this.th[i], 0.15 + grip * 0.7 + held * 0.3, 12, dt)
    }
    setCurl(sk, this.curl, this.th)
    this.secondary(f, dt)
    sk.torso.updateMatrixWorld(true)
  }

  /** hair and skirt follow-through: springs fed by the head's and the hips' acceleration, gravity as the head tilts, and wind */
  private secondary(f: AvatarFrame, dt: number) {
    const sk = this.red.sk, H = this.hv, mat = this.red.hair.mat.userData
    this.t += dt
    const hw = sk.head.getWorldPosition(this.tmp)
    if (!H.init) { H.last.copy(hw); H.lastV.set(0, 0, 0); H.init = true }
    const [vel, acc, grav, drag, d, pw, tg] = this.w
    vel.copy(H.last).sub(hw).multiplyScalar(-1 / dt); H.last.copy(hw)
    acc.copy(vel).sub(H.lastV).multiplyScalar(1 / dt).clampLength(0, 40); H.lastV.copy(vel)
    const qi = sk.head.getWorldQuaternion(this.tq).invert()
    grav.set(0, -1, 0).applyQuaternion(qi); grav.y += 1; grav.multiplyScalar(this.hairLen)
    drag.copy(vel).multiplyScalar(-0.012).addScaledVector(acc, -0.0016).applyQuaternion(qi)
    const tgt = grav.add(drag).clampLength(0, 0.12)
    const n = Math.ceil(dt / 0.01), h = dt / n
    for (let i = 0; i < n; i++) { H.v.addScaledVector(d.copy(H.x).sub(tgt), -60 * h).multiplyScalar(1 - 7 * h); H.x.addScaledVector(H.v, h) }
    mat.sway.value.copy(H.x)
    const gust = windU.uWind.value * (0.55 + 0.45 * Math.sin(this.t * 0.4)) * (f.fly ? 3 : 1)
    mat.wind.value.set(0.011, 0, 0.004).multiplyScalar(gust).applyQuaternion(qi)
    mat.time.value = this.t
    // the skirt: trails the hips' motion in the body's own frame and swishes with the stride
    if (this.red.sway.length) {
      const S = this.sv; sk.body.getWorldPosition(pw)
      if (!S.init) { S.last.copy(pw); S.init = true }
      const v = vel.copy(pw).sub(S.last).multiplyScalar(1 / dt); S.last.copy(pw)
      const c = Math.cos(this.root.rotation.y), sn = Math.sin(this.root.rotation.y), vx = v.x * c - v.z * sn, vz = v.x * sn + v.z * c // into the body's frame
      tg.set(-vx * 0.018, Math.min(0, -Math.abs(v.y) * 0.01), -vz * 0.022 + Math.sin(f.phase * 2) * 0.006 * f.walkW).clampLength(0, 0.08)
      for (let i = 0; i < n; i++) { S.v.addScaledVector(d.copy(S.x).sub(tg), -45 * h).multiplyScalar(1 - 6 * h); S.x.addScaledVector(S.v, h) }
      for (const m of this.red.sway) { (m.userData.sway as { value: THREE.Vector3 }).value.copy(S.x); (m.userData.time as { value: number }).value = this.t }
    }
  }

  dispose() {
    super.dispose()
    this.root.traverse((o) => { const s = (o as THREE.SkinnedMesh).skeleton; if (s) s.dispose() })
  }
}
