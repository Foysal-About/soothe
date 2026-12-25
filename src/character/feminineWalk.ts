import * as THREE from 'three'
import { scaleTracks, type Rules } from './paces'

// "Walk_Feminine": the formal walk restyled for a lighter, more feminine gait (arms held in with a calmer swing, shorter step,
// fuller hip and torso sway, steadier head). Each rotation track is scaled around its own mean: <1 damps, >1 amplifies.
// Works on the model's rest (T) pose, so build it before any animation has been applied.
const WALK_RULES: Rules = [
  [/^clavicle_[lr]$/, 0.4], [/^upperarm_[lr]$/, 0.4], [/^(lowerarm|hand)_[lr]$/, 0.5], [/^(pelvis|spine_01)$/, 1.5],
  [/^(spine_02|spine_03)$/, 1.2], [/^(neck_01|Head)$/, 0.5], [/^(thigh|calf)_[lr]$/, 0.88],
]
// light female jog: a little shorter stride, soft arms held in (a stride cut to half left her feet
// touching down for 6 % of the cycle, so no cadence could match the ground speed; paces.ts warps the stance longer)
const JOG_RULES: Rules = [
  [/^clavicle_[lr]$/, 0.4], [/^upperarm_[lr]$/, 0.45], [/^(lowerarm|hand)_[lr]$/, 0.55], [/^(pelvis|spine_01)$/, 0.8],
  [/^(spine_02|spine_03)$/, 0.7], [/^(neck_01|Head)$/, 0.5], [/^thigh_[lr]$/, 0.8], [/^calf_[lr]$/, 0.85], [/^(foot|ball)_[lr]$/, 0.9],
]
const AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]

/** per side: the local rotation (about one bone axis) that most reduces `score`, found by trying each axis and sign */
function calibrate(model: THREE.Object3D, bone: string, deg: number, score: () => number, side: string) {
  const b = model.getObjectByName(`${bone}_${side}`)!, q0 = b.quaternion.clone(), rad = THREE.MathUtils.degToRad(deg)
  let best: { d: THREE.Quaternion; l: number } | null = null
  for (const ax of AXES) for (const sg of [1, -1]) {
    const d = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...ax), sg * rad)
    b.quaternion.copy(q0).multiply(d); model.updateMatrixWorld(true)
    const l = score(); if (!best || l < best.l) best = { d, l }
  }
  b.quaternion.copy(q0); model.updateMatrixWorld(true)
  return best!.d
}

export const makeFeminineWalk = (model: THREE.Object3D, src: THREE.AnimationClip) => makeClip(model, src, 'Walk_Feminine', WALK_RULES, 1)
/** light, low-bounce female jog from the stock jog clip */
export const makeFeminineJog = (model: THREE.Object3D, src: THREE.AnimationClip) => makeClip(model, src, 'Jog_Feminine', JOG_RULES, 1)

function makeClip(model: THREE.Object3D, src: THREE.AnimationClip, name: string, RULES: Rules, bounce: number): { clip: THREE.AnimationClip } {
  const v = new THREE.Vector3()
  const wp = (n: string) => model.getObjectByName(n)!.getWorldPosition(v)
  const adduct: Record<string, THREE.Quaternion> = {}, thigh: Record<string, THREE.Quaternion> = {}
  model.updateMatrixWorld(true)
  for (const s of ['l', 'r']) {
    adduct[s] = calibrate(model, 'upperarm', 10, () => wp(`hand_${s}`).y, s)       // T-pose: adduction = hand drops most
    thigh[s] = calibrate(model, 'thigh', 2.5, () => Math.abs(wp(`foot_${s}`).x), s) // narrower step width: foot moves toward the midline
  }
  const clip = scaleTracks(src, name, RULES, bounce, (bone, r) => {
    const ad = /^upperarm_([lr])$/.exec(bone), th = /^thigh_([lr])$/.exec(bone)
    if (ad) r.multiply(adduct[ad[1]])
    if (th) r.multiply(thigh[th[1]])
  })
  return { clip } // paces.ts lengthens it into the walking paces and measures their strides
}
