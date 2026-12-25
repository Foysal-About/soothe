import * as THREE from 'three'
import type { Skeleton } from '../proc/skeleton'
import { SdfNode, box, cone, ellipsoid, rotT, type Prim, type V3 } from './sdf'

/**
 * Red's body plan: real adult proportions (about 7.5 heads tall), a joint tree named like the GLB rigs plus finger bones,
 * and the anatomy as blended primitives placed on those bones in the bind pose (arms in an A, legs a touch apart so no
 * skin webs between them). Everything is in metres; the body faces +Z, left is -X.
 */
export interface Build {
  sex: 'm' | 'f'
  height: number; legLen: number; L1: number; torsoLen: number; neckLen: number
  shoulderX: number; hipX: number; UA: number; FA: number; hand: number
  /** muscle and frame: scales the limb girths */
  build: number
}
export const HIM: Build = { sex: 'm', height: 1.8, legLen: 0.92, L1: 0.455, torsoLen: 0.57, neckLen: 0.115, shoulderX: 0.196, hipX: 0.088, UA: 0.305, FA: 0.262, hand: 1.08, build: 1.06 }
export const HER: Build = { sex: 'f', height: 1.66, legLen: 0.855, L1: 0.425, torsoLen: 0.525, neckLen: 0.11, shoulderX: 0.165, hipX: 0.088, UA: 0.285, FA: 0.24, hand: 1, build: 1 }

export const FINGERS = ['index', 'middle', 'ring', 'pinky'] as const
/** phalanx lengths (m) and root radius per finger, for a hand scale of 1 (a 17 cm hand) */
const FING: Record<string, { at: V3; len: [number, number, number]; r: number }> = {
  index: { at: [0, -0.094, 0.026], len: [0.040, 0.024, 0.019], r: 0.0086 },
  middle: { at: [0, -0.097, 0.009], len: [0.045, 0.028, 0.021], r: 0.0088 },
  ring: { at: [0, -0.095, -0.008], len: [0.042, 0.026, 0.020], r: 0.0083 },
  pinky: { at: [0, -0.088, -0.024], len: [0.033, 0.020, 0.017], r: 0.0073 },
}
const THUMB = { at: [0.0, -0.026, 0.028] as V3, len: [0.040, 0.031, 0.026], r: 0.0115 }

export const A_POSE = 0.52, LEG_OUT = 0.055
/** the neck's mid-point, where the fine head mesh meets the body mesh */
export const neckSeam = (b: Build) => b.legLen + 0.02 + b.torsoLen + b.neckLen * 0.3
/** the seam dips toward the throat so the coarse body mesh never reaches the jaw */
export const seamTilt = 0.55

export interface RealSkeleton extends Skeleton {
  fingers: THREE.Group[][][] // [side][finger 0..4 (thumb last)][phalanx 0..2]
  bones: THREE.Group[]
}

export function buildSkeleton(b: Build): RealSkeleton {
  const byName = new Map<string, THREE.Object3D>(), bones: THREE.Group[] = []
  const G = (name: string, parent: THREE.Object3D | null, x = 0, y = 0, z = 0) => {
    const g = new THREE.Group(); g.name = name; g.position.set(x, y, z); parent?.add(g); byName.set(name, g); bones.push(g); return g
  }
  const ankle = 0.075, L2 = b.legLen - b.L1, shoulderY = b.torsoLen - 0.04
  const sk = { fingers: [[], []], bones } as unknown as RealSkeleton
  sk.body = G('pelvis', null); sk.body.position.y = b.legLen
  sk.torso = G('spine_03', sk.body, 0, 0.02, 0)
  sk.neck = G('neck_01', sk.torso, 0, b.torsoLen, -0.01)
  sk.head = G('Head', sk.neck, 0, b.neckLen, 0.012)
  sk.thigh = []; sk.calf = []; sk.foot = []; sk.upper = []; sk.lower = []; sk.hand = []
  for (const s of [-1, 1]) {
    const sd = s < 0 ? 'l' : 'r', si = s < 0 ? 0 : 1
    const th = G(`thigh_${sd}`, sk.body, s * b.hipX, 0, 0), ca = G(`calf_${sd}`, th, 0, -b.L1, 0), ft = G(`foot_${sd}`, ca, 0, -(L2 - ankle), 0)
    sk.thigh.push(th); sk.calf.push(ca); sk.foot.push(ft)
    const ua = G(`upperarm_${sd}`, sk.torso, s * b.shoulderX, shoulderY, -0.012), la = G(`lowerarm_${sd}`, ua, 0, -b.UA, 0), hd = G(`hand_${sd}`, la, 0, -b.FA, 0)
    sk.upper.push(ua); sk.lower.push(la); sk.hand.push(hd)
    const H = b.hand
    for (const f of FINGERS) {
      const d = FING[f], ch: THREE.Group[] = []
      let parent: THREE.Group = hd, y = 0
      d.len.forEach((L, i) => {
        const g = G(`${f}_0${i + 1}_${sd}`, parent, i === 0 ? d.at[0] * H : 0, i === 0 ? d.at[1] * H : -y, i === 0 ? d.at[2] * H : 0)
        ch.push(g); parent = g; y = L * H
      })
      sk.fingers[si].push(ch)
    }
    // the thumb leaves the palm forward and in, toward the palm side (the palm faces the body: +X on the left hand)
    const tch: THREE.Group[] = []
    let tp: THREE.Group = hd
    THUMB.len.forEach((L, i) => {
      const g = G(`thumb_0${i + 1}_${sd}`, tp, i === 0 ? -s * 0.008 * H : 0, i === 0 ? THUMB.at[1] * H : -(THUMB.len[i - 1] * H), i === 0 ? THUMB.at[2] * H : 0)
      if (i === 0) g.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), new THREE.Vector3(-s * 0.42, -0.78, 0.46).normalize())
      tch.push(g); tp = g; void L
    })
    sk.fingers[si].push(tch)
  }
  sk.byName = byName
  sk.dim = { L1: b.L1, L2, UA: b.UA, FA: b.FA, ankle, torsoLen: b.torsoLen, shoulderY, neckLen: b.neckLen, hipX: b.hipX, shoulderX: b.shoulderX, head: 0.12 }
  return sk
}

/** the rest curl of the fingers (radians per joint), also the bind pose so the skin is modelled softly bent */
export const REST_CURL = [0.2, 0.28, 0.18]
export function setCurl(sk: RealSkeleton, curl: number[][], thumb: number[]) {
  for (let si = 0; si < 2; si++) {
    const s = si === 0 ? -1 : 1
    sk.fingers[si].forEach((ch, fi) => {
      if (fi === 4) { ch.forEach((g, i) => { if (i > 0) g.rotation.set(0, 0, -s * thumb[si] * (i === 1 ? 0.6 : 0.8)) }); return }
      ch.forEach((g, i) => g.rotation.set(0, 0, -s * curl[si] [i] * (1 + fi * 0.06)))
    })
  }
}
/** put the skeleton in the bind pose the skin is modelled in */
export function bindPose(sk: RealSkeleton) {
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? -1 : 1
    sk.upper[i].rotation.set(0, 0, s * A_POSE); sk.lower[i].rotation.set(0, 0, 0); sk.hand[i].rotation.set(0, 0, 0)
    sk.thigh[i].rotation.set(0, 0, s * LEG_OUT); sk.calf[i].rotation.set(0, 0, 0); sk.foot[i].rotation.set(0, 0, 0)
  }
  sk.torso.rotation.set(0, 0, 0); sk.neck.rotation.set(0, 0, 0); sk.head.rotation.set(0, 0, 0); sk.body.rotation.set(0, 0, 0)
  setCurl(sk, [REST_CURL, REST_CURL], [0.15, 0.15])
  sk.body.updateMatrixWorld(true)
}

/** placing primitives on bones: local positions and rotations become world (bind pose) ones */
export class Placer {
  private v = new THREE.Vector3(); private q = new THREE.Quaternion(); private m = new THREE.Matrix4()
  private sk: RealSkeleton
  constructor(sk: RealSkeleton) { this.sk = sk }
  bone(n: string) { return this.sk.byName.get(n)! }
  p(bone: string, x: number, y: number, z: number): V3 { const o = this.bone(bone); this.v.set(x, y, z).applyMatrix4(o.matrixWorld); return [this.v.x, this.v.y, this.v.z] }
  /** world-from-local rotation, then local Euler on top, as the transposed 3x3 the SDF wants */
  rot(bone: string, rx = 0, ry = 0, rz = 0): number[] {
    this.bone(bone).getWorldQuaternion(this.q)
    this.q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')))
    this.m.makeRotationFromQuaternion(this.q); const e = this.m.elements
    // elements are column-major: R[r][c] = e[c*4+r]; we store R^T row-major = R column-major rows
    return [e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]]
  }
  E(bone: string, c: V3, r: V3, k = 0.02, rx = 0, ry = 0, rz = 0, sub = false): Prim { return ellipsoid(bone, this.p(bone, ...c), r, k, this.rot(bone, rx, ry, rz), sub) }
  C(bone: string, a: V3, b: V3, ra: number, rb: number, k = 0.02, sub = false, tag = bone): Prim { return cone(tag, this.p(bone, ...a), this.p(bone, ...b), ra, rb, k, sub) }
  B(bone: string, c: V3, half: V3, round: number, k = 0.02, rx = 0, ry = 0, rz = 0): Prim { return box(bone, this.p(bone, ...c), half, round, k, this.rot(bone, rx, ry, rz)) }
}
void rotT

export interface Anatomy {
  root: SdfNode; head: SdfNode
  /** eye centres in Head space and the eyeball radius */
  eyes: { l: V3; r: V3; rad: number }
  /** fingernail centres (world, bind pose) with their bone, painted on the skin */
  nails: { at: V3; r: number }[]
}

/** the whole body as one distance field: torso core, with head, arms (hands, fingers) and legs blended on as branches */
export function anatomy(sk: RealSkeleton, b: Build): Anatomy {
  const P = new Placer(sk), f = b.sex === 'f', m = f ? 0 : 1, g = b.build, T = b.torsoLen
  const mix = (a: number, c: number) => a + (c - a) * m // female value, male value
  // ---- torso (spine) and pelvis
  const core = new SdfNode([
    P.E('pelvis', [0, 0.015, -0.008], [mix(0.158, 0.146) * g, mix(0.11, 0.1), mix(0.098, 0.096)], 0.04),
    P.E('pelvis', [0, 0.05, 0.04], [mix(0.098, 0.1), 0.065, 0.05], 0.05),
    ...[-1, 1].map((s) => P.E('pelvis', [s * 0.062, -0.035, -0.052], [mix(0.074, 0.066), mix(0.085, 0.078), mix(0.07, 0.062)], 0.05, 0, 0, s * 0.12)),
    P.E('spine_03', [0, 0.13, 0.002], [mix(0.108, 0.121) * g, 0.12, mix(0.082, 0.088)], 0.07),
    P.E('spine_03', [0, 0.06, 0.022], [mix(0.104, 0.114), 0.085, mix(0.074, 0.068)], 0.05),
    P.E('spine_03', [0, T * 0.58, -0.004], [mix(0.122, 0.152) * g, mix(0.16, 0.17), mix(0.092, 0.104)], 0.07),
    P.E('spine_03', [0, T * 0.78, -0.016], [mix(0.138, 0.162) * g, 0.085, mix(0.082, 0.09)], 0.05),
    ...[-1, 1].map((s) => P.E('spine_03', [s * 0.068, T * 0.72, -0.058], [mix(0.066, 0.083), 0.1, 0.04], 0.05)), // shoulder blades, lats
    // collarbones and the slope of the trapezius to the shoulder point
    ...[-1, 1].map((s) => P.C('spine_03', [s * 0.022, T - 0.035, 0.044], [s * (b.shoulderX - 0.02), T - 0.025, 0.006], 0.011, 0.012, 0.02)),
    ...[-1, 1].map((s) => P.C('spine_03', [s * 0.03, T + 0.01, -0.03], [s * (b.shoulderX - 0.03), T - 0.03, -0.018], mix(0.036, 0.044), 0.03, 0.04)),
  ])
  if (f) for (const s of [-1, 1]) core.prims.push(P.E('spine_03', [s * 0.054, T * 0.6, 0.066], [0.056, 0.054, 0.048], 0.04, -0.08, s * 0.2, 0))
  else for (const s of [-1, 1]) core.prims.push(P.E('spine_03', [s * 0.058, T * 0.7, 0.055], [0.07, 0.05, 0.036], 0.04, 0, s * 0.15, 0))
  // ---- legs
  const L2 = b.legLen - b.L1, ank = 0.075
  for (const s of [-1, 1]) {
    const sd = s < 0 ? 'l' : 'r', th = `thigh_${sd}`, ca = `calf_${sd}`
    const leg = new SdfNode([
      P.C(th, [0, 0.0, 0.004], [0, -b.L1 + 0.03, 0.004], mix(0.088, 0.086) * g, mix(0.05, 0.052) * g, 0.04),
      P.E(th, [s * 0.006, -b.L1 * 0.42, 0.022], [mix(0.06, 0.064) * g, 0.17, mix(0.055, 0.06)], 0.05),
      P.E(th, [0, -b.L1 * 0.45, -0.024], [mix(0.056, 0.058) * g, 0.16, 0.05], 0.05),
      P.E(th, [s * 0.034, -0.085, -0.008], [mix(0.058, 0.044), 0.1, 0.07], 0.05),
      P.E(th, [0, -b.L1 + 0.005, 0.014], [0.046, 0.05, 0.046], 0.035),
      P.E(th, [0, -b.L1 + 0.01, 0.046], [0.022, 0.024, 0.012], 0.02), // kneecap
      P.C(ca, [0, 0, 0.004], [0, -(L2 - ank) + 0.015, -0.004], mix(0.047, 0.05) * g, mix(0.03, 0.033), 0.035),
      P.E(ca, [-s * 0.004, -0.115, -0.03], [mix(0.048, 0.052) * g, 0.105, 0.045], 0.045),
      P.E(ca, [0, -(L2 - ank), 0.002], [0.032, 0.03, 0.034], 0.025),
      // the foot itself (inside the shoe, but it keeps the ankle round)
      P.C(`foot_${sd}`, [0, -0.035, -0.01], [0, -0.06, 0.12], 0.035, 0.026, 0.03),
    ])
    core.add(leg, 0.045)
  }
  // ---- arms, hands, fingers
  const nails: Anatomy['nails'] = []
  for (const s of [-1, 1]) {
    const sd = s < 0 ? 'l' : 'r', ua = `upperarm_${sd}`, la = `lowerarm_${sd}`, hd = `hand_${sd}`, H = b.hand
    const arm = new SdfNode([
      P.C(ua, [0, 0.0, 0], [0, -b.UA, 0], mix(0.044, 0.047) * g, mix(0.033, 0.036) * g, 0.03),
      P.E(ua, [s * 0.01, -0.03, 0.002], [mix(0.043, 0.05) * g, 0.074, mix(0.045, 0.052)], 0.035),
      P.E(ua, [0, -b.UA * 0.52, 0.011], [mix(0.028, 0.038) * g, 0.075, mix(0.028, 0.038)], 0.035),
      P.E(ua, [0, -b.UA * 0.42, -0.01], [mix(0.031, 0.04) * g, 0.09, mix(0.031, 0.038)], 0.035),
      P.E(ua, [0, -b.UA + 0.004, -0.01], [0.031, 0.03, 0.029], 0.02),
      P.C(la, [0, 0, 0], [0, -b.FA + 0.01, 0], mix(0.035, 0.043) * g, mix(0.022, 0.026) * g, 0.025),
      P.E(la, [0, -0.062, 0.002], [mix(0.035, 0.046) * g, 0.085, mix(0.03, 0.038)], 0.035),
      P.E(la, [0, -b.FA + 0.006, 0], [0.018 * H, 0.02, 0.026 * H], 0.02),
    ])
    const hand = new SdfNode([
      P.B(hd, [0, -0.053 * H, 0.002 * H], [0.0115 * H, 0.04 * H, 0.035 * H], 0.0105 * H, 0.012),
      P.E(hd, [-s * 0.008 * H, -0.044 * H, 0.022 * H], [0.013 * H, 0.03 * H, 0.016 * H], 0.012),
      P.E(hd, [-s * 0.006 * H, -0.062 * H, -0.024 * H], [0.01 * H, 0.03 * H, 0.012 * H], 0.012),
      P.E(hd, [0, -0.008 * H, 0], [0.017 * H, 0.016 * H, 0.025 * H], 0.016),
    ])
    sk.fingers[s < 0 ? 0 : 1].forEach((ch, fi) => {
      const isT = fi === 4, d = isT ? THUMB : FING[FINGERS[fi]]
      const fn = new SdfNode([])
      ch.forEach((gb, i) => {
        const L = d.len[i] * H, r0 = d.r * H * (1 - i * 0.1), r1 = d.r * H * (1 - (i + 1) * 0.1) * (i === 2 ? 0.92 : 1)
        fn.prims.push(P.C(gb.name, [0, 0, 0], [0, -L + r1 * 0.9, 0], r0, r1, 0.004))
        if (i === 0 && !isT) fn.prims.push(P.E(gb.name, [0, 0.002, 0], [r0 * 1.05, r0 * 1.05, r0 * 1.1], 0.006)) // knuckle
        if (i === 2) nails.push({ at: P.p(gb.name, s * r1 * 0.75, -L * 0.6, 0), r: r1 * 0.95 })
      })
      hand.add(fn, isT ? 0.012 : 0.007)
    })
    arm.add(hand, 0.012)
    core.add(arm, mix(0.028, 0.032))
  }
  // ---- neck and head
  const fh = f ? 1 : 1.055
  const hs = (v: V3): V3 => [v[0] * fh, v[1] * fh, v[2] * fh]
  const HE = (c: V3, r: V3, k = 0.02, rx = 0, ry = 0, rz = 0, sub = false) => P.E('Head', hs(c), [r[0] * fh, r[1] * fh, r[2] * fh], k * fh, rx, ry, rz, sub)
  const HC = (a: V3, c: V3, ra: number, rb: number, k = 0.02, sub = false) => P.C('Head', hs(a), hs(c), ra * fh, rb * fh, k * fh, sub)
  const neck = new SdfNode([
    P.C('spine_03', [0, T - 0.04, -0.016], [0, T + b.neckLen + 0.03, -0.006], mix(0.047, 0.054) * g, mix(0.04, 0.047) * g, 0.03, false, 'neck_01'),
    ...[-1, 1].map((s) => P.C('spine_03', [s * 0.014, T - 0.012, 0.03], [s * 0.044, T + b.neckLen + 0.005, -0.008], 0.012, 0.013, 0.03, false, 'neck_01')),
  ])
  const head = new SdfNode([
    // proportions by thirds: brow line 0.05, nose base -0.012, chin -0.074 (head space, a head scale of 1)
    HE([0, 0.05, -0.012], [0.073, 0.092, 0.098], 0.03),                                       // cranium
    HE([0, 0.072, 0.03], [0.064, 0.05, 0.065], 0.03),                                          // forehead
    HE([0, 0.018, 0.035], [mix(0.058, 0.062), 0.04, 0.05], 0.03),                              // upper face
    ...[-1, 1].map((s) => HE([s * 0.045, 0.014, 0.058], [0.018, 0.012, 0.018], 0.02)),          // cheekbones
    ...[-1, 1].map((s) => HE([s * 0.03, 0.013, 0.074], [0.019, 0.01, 0.013], 0.014)),           // under the eyes
    ...[-1, 1].map((s) => HE([s * mix(0.034, 0.036), -0.02, 0.052], [0.019, 0.024, 0.023], 0.03)), // cheeks
    HE([0, -0.029, 0.069], [0.031, 0.029, 0.03], 0.022),                                       // the mouth's muzzle
    ...[-1, 1].map((s) => HC([s * mix(0.046, 0.052), -0.044, -0.006], [s * mix(0.013, 0.017), -0.068, 0.072], mix(0.011, 0.015), mix(0.01, 0.013), 0.024)), // jaw
    HE([0, -0.046, 0.034], [mix(0.04, 0.048), 0.027, 0.042], 0.028),                           // mandible
    HE([0, -0.064, 0.078], [mix(0.017, 0.0235), mix(0.016, 0.018), 0.0135], 0.014),            // chin (his squarer)
    HC([-0.034, 0.048, 0.086], [0.034, 0.048, 0.086], mix(0.0076, 0.0095), mix(0.0076, 0.0095), 0.02), // brow ridge
    ...[-1, 1].map((s) => HE([s * 0.031, 0.031, 0.0905], [0.0135, 0.0085, 0.0075], 0.004, 0, 0, 0, true)), // clear the skin off the front of the eye
    HC([0, 0.036, 0.09], [0, 0.003, mix(0.109, 0.112)], 0.0062, mix(0.0076, 0.0088), 0.011),    // nose bridge
    HE([0, -0.002, mix(0.1105, 0.1125)], [mix(0.0086, 0.0098), 0.0082, 0.0082], 0.006),        // nose tip
    ...[-1, 1].map((s) => HE([s * mix(0.0102, 0.0112), -0.0076, 0.0995], [0.0058, 0.0054, 0.0068], 0.008)), // nostril wings
    HE([0, -0.0085, 0.1045], [0.0036, 0.0036, 0.007], 0.004),                                  // columella
    HE([0, -0.0302, 0.0962], [0.0198, mix(0.0047, 0.0035), mix(0.0072, 0.006)], 0.004),      // upper lip (his thinner, flatter)
    ...[-1, 1].map((s) => HE([s * 0.0045, -0.0278, 0.0978], [0.0048, 0.0026, 0.0048], 0.004)), // cupid's bow
    HE([0, -0.041, 0.0935], [0.0168, mix(0.0055, 0.0041), mix(0.0072, 0.0062)], 0.004),      // lower lip
    HE([0, -0.0358, 0.1025], [0.021, 0.0015, 0.0085], 0.004, 0, 0, 0, true),                  // a soft line between the lips
  ])
  if (!f) neck.prims.push(P.C('spine_03', [0, T + 0.035, 0.042], [0, T + 0.06, 0.044], 0.009, 0.008, 0.02, false, 'neck_01')) // Adam's apple
  for (const s of [-1, 1]) {
    const ear = new SdfNode([
      HE([s * 0.075, 0.022, -0.012], [0.0075, 0.029, 0.017], 0.006, 0, s * 0.35, s * -0.12),
      HE([s * 0.074, -0.006, -0.006], [0.006, 0.009, 0.007], 0.006),
      HE([s * 0.0815, 0.02, -0.008], [0.0045, 0.015, 0.009], 0.003, 0, s * 0.35, 0, true),
    ])
    head.add(ear, 0.006)
  }
  neck.add(head, mix(0.016, 0.012))
  core.add(neck, 0.035)
  const eR = 0.0118 * fh
  return { root: core, head, eyes: { l: hs([-0.031, 0.031, 0.0785]), r: hs([0.031, 0.031, 0.0785]), rad: eR }, nails }
}
