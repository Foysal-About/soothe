import * as THREE from 'three'
import type { AvatarFrame, Rig } from '../rig'
import { swimPose } from '../swim'
import { walkPose } from '../../three/walk'
import type { CharacterConfig } from './config'
import { makeHair, type Hair } from './hair'
import { makeMaterials, type Mats } from './materials'
import { bareSkin, dress } from './outfit'
import { buildSkeleton, type Skeleton } from './skeleton'

const rad = Math.PI / 180, U = 0.0118, UP = new THREE.Vector3(0, 1, 0)
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const lerp = (a: number, b: number, k: number) => a + (b - a) * k
const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt))

/**
 * A fully procedural person: rounded meshes on a joint tree (skeleton.ts), dressed from a CharacterConfig (outfit.ts, hair.ts).
 * Pose keys and the foot-planted gait drive the base motion, exactly like Momo; on top come aim/IK overlays for emotes,
 * hand holding, climbing, rowing and flight, the same helpers the skinned rigs use. No model files.
 */
export class ProceduralHuman implements Rig {
  root = new THREE.Group()
  headWorld = new THREE.Vector3()
  height: number
  legLen: number
  terrain = true
  readonly sk: Skeleton
  private mats: Mats
  private hair: Hair
  private pivot: THREE.Group | null = null
  // smoothed state
  private tuck = 0; private squat = 0; private gripW = 0; private handW = 0; private emoteK = 0; private emoteN = ''
  private lastHand = new THREE.Vector3(); private lastSide: 'l' | 'r' = 'r'
  private look = { yaw: 0, pitch: 0 }; private sac = [0, 0]; private sacT = 1
  private sway = { x: 0, vx: 0, z: 0, vz: 0 }
  private clock = Math.random() * 20; private shiftT = 4; private shift = 0; private shiftTgt = 0
  private tmpV = new THREE.Vector3(); private tmpV2 = new THREE.Vector3(); private tmpV3 = new THREE.Vector3(); private tmpQ = new THREE.Quaternion(); private tmpQ2 = new THREE.Quaternion(); private tmpQ3 = new THREE.Quaternion()
  private ikS = new THREE.Vector3(); private ikT = new THREE.Vector3(); private ikP = new THREE.Vector3(); private ikE = new THREE.Vector3(); private ikD = new THREE.Vector3()

  constructor(cfg: CharacterConfig) {
    this.mats = makeMaterials(cfg)
    this.sk = buildSkeleton(cfg, this.mats, bareSkin(cfg))
    dress(this.sk, cfg, this.mats)
    this.armRest = [...this.sk.upper, ...this.sk.lower, ...this.sk.hand].map((b) => [b, b.quaternion.clone()] as const)
    this.hair = makeHair(cfg, this.sk.face, this.mats)
    this.sk.head.add(this.hair.still)
    if (this.hair.sway) {
      const c = this.sk.face.center, py = c.y + 0.03, pz = c.z - 0.02
      this.pivot = new THREE.Group(); this.pivot.position.set(0, py, pz)
      this.hair.sway.position.set(0, -py, -pz); this.pivot.add(this.hair.sway); this.sk.head.add(this.pivot)
    }
    this.root.add(this.sk.body)
    this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true } })
    this.legLen = cfg.body.legLen; this.height = this.legLen + 0.02 + this.sk.dim.torsoLen + this.sk.dim.neckLen + this.sk.face.center.y + this.sk.face.radius
    this.sk.body.position.y = this.legLen
    this.root.updateMatrixWorld(true)
  }

  handWorld(out: THREE.Vector3) { this.sk.hand[1].getWorldPosition(out); return out.y += 0.03, out }

  /** the arm bones' rest rotations: the emote, grip and hand-hold overlays turn these bones freely (twist included),
   *  but the base pose only writes some axes, so each frame starts from rest or an old twist would stay after the emote */
  private armRest: (readonly [THREE.Object3D, THREE.Quaternion])[] = []
  apply(f: AvatarFrame) {
    for (const [b, q] of this.armRest) b.quaternion.copy(q)
    const { p, walkW: w, phase } = f, sk = this.sk, d = sk.dim, dt = clamp(f.dt ?? 1 / 60, 0.001, 0.1), post = f.post ?? 'stand'
    this.clock += dt
    const r = this.root, sw = f.swim, ba = p.breathAmt
    // ---- legs: gait (foot-planted, on the real terrain), swim, jump
    const wk = w > 0.001 ? walkPose(f, d.L1, d.L2, [sk.thigh[0].position.x, sk.thigh[1].position.x], this.terrain ? { x: r.position.x, y: r.position.y, z: r.position.z, yaw: r.rotation.y, scale: 1 } : null) : null
    const hips = [p.hipL, p.hipR], knees = [p.kneeL, p.kneeR], toe = [-(p.hipL + p.kneeL) * 0.85, -(p.hipR + p.kneeR) * 0.85], gy = [0, 0]
    if (wk) for (let i = 0; i < 2; i++) { hips[i] = lerp(hips[i], wk.legs[i].hip, w); knees[i] = lerp(knees[i], wk.legs[i].knee, w); toe[i] = lerp(toe[i], wk.legs[i].footPitch, w); gy[i] = wk.ground[i] * w }
    const sp = sw > 0.001 ? swimPose(f.swimCycle, f.swimSpeed, d.L1 + d.L2) : null
    if (sp) for (let i = 0; i < 2; i++) { hips[i] = lerp(hips[i], sp.legs[i].hip, sw); knees[i] = lerp(knees[i], sp.legs[i].knee, sw); toe[i] = lerp(toe[i], sp.legs[i].foot, sw) }
    const j = f.jump, ground = (1 - sw) * (post === 'stand' ? 1 : 0)
    this.tuck = damp(this.tuck, j?.air ? 1 : 0, j?.air ? 16 : 9, dt)
    this.squat = damp(this.squat, j && !j.air ? clamp(j.land / 0.22, 0, 1) : 0, 20, dt)
    const tk = this.tuck * ground, sq = this.squat * ground
    if (tk > 0.01) for (let i = 0; i < 2; i++) { hips[i] = lerp(hips[i], -30 - 10 * i, tk); knees[i] = lerp(knees[i], 62 - 18 * i, tk); toe[i] = lerp(toe[i], 25, tk) }
    if (sq > 0.01) for (let i = 0; i < 2; i++) { hips[i] = lerp(hips[i], -52, sq); knees[i] = lerp(knees[i], 98, sq); toe[i] = lerp(toe[i], 10, sq) }
    const drop = (h: number, k: number) => d.L1 * Math.cos(h * rad) + d.L2 * Math.cos((h + k) * rad)
    let hipY = Math.max(drop(hips[0], knees[0]) + gy[0], drop(hips[1], knees[1]) + gy[1]) + p.lift * U + (wk ? wk.air * w : 0)
    if (sp) hipY = lerp(hipY, sp.hipY, sw)
    // ---- the pelvis: bob, sway and a small weight shift while idle
    this.shiftT -= dt; if (this.shiftT < 0) { this.shiftTgt = Math.random() < 0.5 ? -1 : 1; this.shiftT = 3 + Math.random() * 4 }
    this.shift = damp(this.shift, this.shiftTgt * (1 - w) * ground, 1.4, dt)
    const sway = wk ? wk.sway : 0, twist = wk ? wk.twist : 0, idle = f.idleBreath
    sk.body.position.set(-sway * 0.03 * w + this.shift * 0.012, hipY, 0)
    sk.body.rotation.set(sp ? sp.pitch * rad * sw : 0, 0, sway * 0.06 * w + f.turnLean + (sp ? sp.roll * sw : 0) + this.shift * 0.025)
    // set, not just .x: the aim overlays slerp whole quaternions, and a twist they leave behind must not freeze in as they fade
    sk.thigh.forEach((th, i) => { th.rotation.set(hips[i] * rad, 0, 0); sk.calf[i].rotation.set(knees[i] * rad, 0, 0); sk.foot[i].rotation.set(toe[i] * rad, 0, 0) })
    // ---- torso, arms
    sk.torso.rotation.x = ((p.torso + w * (1.5 + 9 * f.run * f.run) + f.speedLean * 7 - ba * 4 + sq * 12) * (1 - sw)) * rad
    sk.torso.rotation.y = -twist * 0.14 * w + Math.sin(this.clock * 0.5) * 0.02 * (1 - w) * (post === 'stand' ? 1 : 0)
    sk.torso.scale.set(1 + 0.01 * idle + 0.05 * ba, 1 + 0.016 * idle + 0.08 * ba, 1 + 0.01 * idle + 0.05 * ba)
    for (let i = 0; i < 2; i++) {
      const swing = wk ? wk.arm[i] * 1.1 * w : 0, shv = i === 0 ? p.shL : p.shR, elv = i === 0 ? p.elL : p.elR
      const sx = shv + swing - ba * 10 + (j?.air ? -34 * this.tuck : 0) + (this.squat > 0.01 ? -18 * this.squat : 0)
      const ez = (i === 0 ? -1 : 1) * (0.11 + 0.04 * idle) * (Math.abs(shv) < 60 ? 1 : 0.25), ex = elv + (wk ? wk.elbow[i] * w : 0) - 6 * this.tuck
      sk.upper[i].rotation.x = (sp ? lerp(sx, sp.arm[i], sw) : sx) * rad
      sk.upper[i].rotation.z = sp ? lerp(ez, (i === 0 ? -1 : 1) * sp.armOut[i], sw) : ez
      sk.lower[i].rotation.x = (sp ? lerp(ex, sp.elbow[i], sw) : ex) * rad
    }
    // ---- head and gaze
    this.look.yaw = damp(this.look.yaw, f.lookYaw + p.lookX * 0.4, 6, dt); this.look.pitch = damp(this.look.pitch, f.lookPitch + p.lookY * -0.2, 6, dt)
    sk.neck.rotation.set(this.look.pitch * 0.4 * rad * 0 + this.look.pitch * 0.4, this.look.yaw * 0.4, Math.sin(phase + 1.1) * 0.02 * w)
    sk.head.rotation.set((-(p.torso + w * 5 + sq * 12) * 0.4 * (1 - sw) + p.lookY * -12 + (sp ? sp.headPitch * sw : 0)) * rad * 0.8 + this.look.pitch * 0.6 + Math.sin(phase * 2) * 0.02 * w + Math.sin(this.clock * 0.7) * 0.012,
      this.look.yaw * 0.6, Math.sin(this.clock * 0.43) * 0.012 + (p.head * 0.0) * rad)
    // ---- face: blink, happy squint (arc > 0), peaceful closed eyes (arc < 0), smile, gaze with tiny saccades
    this.sacT -= dt; if (this.sacT < 0) { this.sac = [(Math.random() - 0.5) * 0.12, (Math.random() - 0.5) * 0.08]; this.sacT = 0.7 + Math.random() * 2.6 }
    const closed = p.arc < 0 ? clamp(-p.arc, 0, 1) : 0, happy = p.arc > 0 ? clamp(p.arc, 0, 1) : 0
    const open = clamp(p.open, 0, 1) * (1 - f.blink) * (1 - closed) * (1 - 0.35 * happy)
    sk.face.update(open, happy, p.smile, p.mouth, p.blush, clamp(this.look.yaw * 0.5 + this.sac[0], -0.38, 0.38), clamp(this.look.pitch * 0.4 + this.sac[1] - p.lookY * 0.15, -0.3, 0.3), clamp(p.head * 0.02 + happy * 0.4, -1, 1))
    // ---- hair swings with the body: it lifts back when moving, trails turns and settles
    if (this.pivot) {
      const s = this.sway, tx = -clamp(f.speed / 3.2, 0, 1) * 0.28 - (p.torso + sq * 12) * 0.006 + (f.fly ?? 0) * 0.5 - this.tuck * 0.18, tz = -f.turnLean * 2.2 + Math.sin(phase * 2) * 0.03 * w
      const k = 38, c = 7.5, n = Math.ceil(dt / 0.01), h = dt / n // small steps: one long frame must not blow the spring up
      for (let i = 0; i < n; i++) { s.vx += (k * (tx - s.x) - c * s.vx) * h; s.x += s.vx * h; s.vz += (k * (tz - s.z) - c * s.vz) * h; s.z += s.vz * h }
      this.pivot.rotation.set(s.x + Math.sin(phase * 2) * 0.05 * w - this.look.pitch * 0.4, 0, s.z)
    }
    // ---- dancing: hips swing, shoulders roll
    const em = f.emote
    if (em?.n === 'dance') { const e = clamp(Math.min(em.t / 0.4, (em.d - em.t) / 0.4), 0, 1), q = em.t * 5.2; sk.body.rotation.z += Math.sin(q) * 0.09 * e; sk.body.rotation.y = Math.sin(q * 0.5) * 0.25 * e; sk.torso.rotation.y += -Math.sin(q * 0.5) * 0.3 * e; sk.torso.rotation.z = Math.sin(q + 0.8) * 0.05 * e } else { sk.body.rotation.y = 0; sk.torso.rotation.z = 0 }
    this.root.updateMatrixWorld(true)
    this.overlays(f, dt, post)
    this.root.updateMatrixWorld(true)
    sk.head.getWorldPosition(this.headWorld); this.headWorld.y += 0.14
  }

  /** aim a joint so its child points along a world direction (axis-agnostic), weight 0..1 */
  private aim(bone: string, child: string, dir: THREE.Vector3, k: number) {
    if (k < 0.002) return
    const b = this.sk.byName.get(bone)!, c = this.sk.byName.get(child)!
    const p0 = b.getWorldPosition(this.tmpV), p1 = c.getWorldPosition(this.tmpV2), cur = p1.sub(p0).normalize()
    const dq = this.tmpQ.setFromUnitVectors(cur, dir.normalize())
    const wq = b.getWorldQuaternion(this.tmpQ2); wq.premultiply(dq)
    const local = b.parent!.getWorldQuaternion(this.tmpQ3).invert().multiply(wq)
    b.quaternion.slerp(local, k); b.updateMatrixWorld(true)
  }
  /** two-bone arm IK to a world point, elbow down and out */
  private ik(up: string, lo: string, hd: string, T: THREE.Vector3, side: number, w: number, toWorld: (x: number, y: number, z: number) => THREE.Vector3, poleUp = false) {
    const B = this.sk.byName
    const S = this.ikS.copy(B.get(up)!.getWorldPosition(this.tmpV)), E0 = B.get(lo)!.getWorldPosition(this.tmpV2), H0 = B.get(hd)!.getWorldPosition(this.tmpV3)
    const l1 = S.distanceTo(E0), l2 = E0.distanceTo(H0), to = this.ikT.copy(T).sub(S)
    let dd = to.length(); if (dd < 1e-3) return
    to.multiplyScalar(1 / dd); dd = Math.min(dd, (l1 + l2) * 0.995)
    const a = (l1 * l1 - l2 * l2 + dd * dd) / (2 * dd), h = Math.sqrt(Math.max(0, l1 * l1 - a * a))
    const pole = toWorld(side * 0.55, poleUp ? 0.2 : -1, -0.25), pv = this.ikP.copy(pole).addScaledVector(to, -pole.dot(to)).normalize()
    const el = this.ikE.copy(S).addScaledVector(to, a).addScaledVector(pv, h)
    this.aim(up, lo, this.ikD.copy(el).sub(S), w)
    const E1 = B.get(lo)!.getWorldPosition(this.tmpV2)
    this.aim(lo, hd, this.ikD.copy(T).sub(E1), w)
  }

  private overlays(f: AvatarFrame, dt: number, post: string) {
    const yaw = this.root.rotation.y, tw = new THREE.Vector3()
    const toWorld = (x: number, y: number, z: number) => tw.set(x, y, z).applyAxisAngle(UP, yaw)
    const aim = (a: string, b: string, dir: THREE.Vector3, k: number) => this.aim(a, b, dir, k)
    // emotes
    const em = f.emote
    if (em) { this.emoteN = em.n; this.emoteK = damp(this.emoteK, clamp(Math.min(em.t / 0.35, (em.d - em.t) / 0.35), 0, 1), 12, dt) } else this.emoteK = damp(this.emoteK, 0, 8, dt)
    const k = this.emoteK, t = em?.t ?? 0, ed = em?.d ?? 1
    if (k > 0.003) switch (this.emoteN) {
      case 'wave':
        aim('upperarm_r', 'lowerarm_r', toWorld(0.55, 0.45, 0.35), k); aim('lowerarm_r', 'hand_r', toWorld(0.25 + 0.55 * Math.sin(t * 9), 1, 0.15), k); break
      case 'hug': case 'smooch': case 'sway':
        aim('upperarm_l', 'lowerarm_l', toWorld(-0.55, 0.0, 0.8), k); aim('upperarm_r', 'lowerarm_r', toWorld(0.55, 0.0, 0.8), k)
        aim('lowerarm_l', 'hand_l', toWorld(0.7, 0.1, 0.7), k); aim('lowerarm_r', 'hand_r', toWorld(-0.7, 0.1, 0.7), k); break
      case 'kiss': { const th = clamp((t / ed - 0.5) / 0.22, 0, 1)
        aim('upperarm_r', 'lowerarm_r', toWorld(0.35, 0.3, 0.8), k); aim('lowerarm_r', 'hand_r', toWorld(-0.15 + 0.35 * th, 0.9 - 0.55 * th, 0.45 + 0.55 * th), k); break }
      case 'whistle': aim('upperarm_r', 'lowerarm_r', toWorld(0.35, 0.3, 0.8), k); aim('lowerarm_r', 'hand_r', toWorld(-0.12, 0.95, 0.4), k); break
      case 'throw': { const w = clamp(t / (ed * 0.4), 0, 1), th = clamp((t / ed - 0.4) / 0.25, 0, 1), s = th * th * (3 - 2 * th)
        aim('upperarm_r', 'lowerarm_r', toWorld(0.5 - 0.3 * s, 0.35 * (1 - s) + 0.4 * s, -0.7 * (1 - s) * w + 0.7 * s), k)
        aim('lowerarm_r', 'hand_r', toWorld(0.4 - 0.3 * s, 0.9 * (1 - s) + 0.5 * s, -0.5 * (1 - s) * w + 0.9 * s), k); break }
      case 'offer': aim('upperarm_r', 'lowerarm_r', toWorld(0.3, 0.1, 0.95), k); aim('lowerarm_r', 'hand_r', toWorld(0.1, 0.25, 1), k); break
      case 'reach': aim('upperarm_r', 'lowerarm_r', toWorld(0.3, -0.6, 0.75), k); aim('lowerarm_r', 'hand_r', toWorld(0.2, -0.7, 0.7), k); break
    }
    // climbing: knees bend toward the wall, one leg stepping up with each reach
    const hang = clamp(f.hang ?? 0, 0, 1)
    if (hang > 0.01) for (const [side, sx] of [['l', -1], ['r', 1]] as const) {
      const step = 0.5 + 0.5 * Math.sin(f.phase * Math.PI * 2 + (sx > 0 ? Math.PI : 0))
      aim(`thigh_${side}`, `calf_${side}`, toWorld(sx * 0.12, -0.75 + 0.45 * step, 0.45 + 0.25 * step), hang)
      aim(`calf_${side}`, `foot_${side}`, toWorld(sx * 0.06, -1, 0.05 - 0.2 * step), hang)
    }
    // both hands on two grips: oars, the wheel, holds on a wall, a rope
    this.gripW = damp(this.gripW, f.grips ? 1 : 0, f.hang ? 14 : 8, dt)
    if (this.gripW > 0.01 && f.grips) {
      const B = this.sk.byName, hl = B.get('hand_l')!.getWorldPosition(this.tmpV), dA = hl.distanceToSquared(f.grips[0]) + B.get('hand_r')!.getWorldPosition(this.tmpV2).distanceToSquared(f.grips[1])
      const dB = hl.distanceToSquared(f.grips[1]) + this.tmpV2.distanceToSquared(f.grips[0])
      const straight = f.hang ? true : dA <= dB, gl = straight ? f.grips[0] : f.grips[1], gr = straight ? f.grips[1] : f.grips[0]
      this.ik('upperarm_l', 'lowerarm_l', 'hand_l', gl, -1, this.gripW, toWorld, !!f.hang); this.ik('upperarm_r', 'lowerarm_r', 'hand_r', gr, 1, this.gripW, toWorld, !!f.hang)
    }
    // flight: hovering with loose arms, then flat out with the arms ahead and the legs trailing
    const fk = clamp(f.fly ?? 0, 0, 1), lean = clamp(this.root.rotation.x, 0, 1.5)
    if (fk > 0.01) {
      const ca = Math.cos(lean), sa = Math.sin(lean), ahead = clamp((lean - 0.55) / 0.6, 0, 1), hov = 1 - ahead, drift = Math.sin(this.clock * 1.6) * 0.08 * hov
      for (const [side, sx] of [['l', -1], ['r', 1]] as const) {
        const knee = side === 'l' ? 0.45 : 0.18
        aim(`upperarm_${side}`, `lowerarm_${side}`, toWorld(sx * (0.62 * hov + 0.16 * ahead), -0.6 * hov + ca * ahead + drift, 0.18 * hov + sa * ahead), fk)
        aim(`lowerarm_${side}`, `hand_${side}`, toWorld(sx * (0.32 * hov + 0.14 * ahead), -0.45 * hov + ca * ahead + drift, 0.6 * hov + sa * ahead), fk)
        aim(`thigh_${side}`, `calf_${side}`, toWorld(sx * 0.07, -ca, -sa + knee * hov), fk)
        aim(`calf_${side}`, `foot_${side}`, toWorld(sx * 0.05, -ca + 0.22 * ahead, -sa - knee * 1.4 * hov), fk)
      }
      this.sk.neck.rotation.x -= lean * fk * 0.35; this.sk.head.rotation.x -= lean * fk * 0.45   // lift the head to look where it is going
    }
    // one hand holding the partner's (or reaching down to pull them up), after the flight pose so a hand held in the air stays held
    this.handW = damp(this.handW, f.hand ? 1 : 0, 9, dt)
    if (this.handW > 0.01 && f.hand) { this.lastHand.copy(f.hand.at); this.lastSide = f.hand.side }
    if (this.handW > 0.01) { const sd = this.lastSide; this.ik(`upperarm_${sd}`, `lowerarm_${sd}`, `hand_${sd}`, this.lastHand, sd === 'l' ? -1 : 1, this.handW, toWorld) }
    void post
  }

  dispose() {
    const own = new Set<THREE.Material>(Object.values(this.mats))
    own.forEach((m) => m.dispose())
    this.root.traverse((o) => { const g = (o as THREE.Mesh).geometry; if (g) g.dispose() }) // textures are shared and stay
  }
}
