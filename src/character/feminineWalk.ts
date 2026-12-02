import * as THREE from 'three'

// "Walk_Feminine": the formal walk restyled for a lighter, more feminine gait (arms held in with a calmer swing, shorter step,
// fuller hip and torso sway, steadier head). Each rotation track is scaled around its own mean: <1 damps, >1 amplifies.
// Works on the model's rest (T) pose, so build it before any animation has been applied.
type Rules = [RegExp, number][]
const WALK_RULES: Rules = [
  [/^clavicle_[lr]$/, 0.4], [/^upperarm_[lr]$/, 0.4], [/^(lowerarm|hand)_[lr]$/, 0.5], [/^(pelvis|spine_01)$/, 1.5],
  [/^(spine_02|spine_03)$/, 1.2], [/^(neck_01|Head)$/, 0.5], [/^(thigh|calf)_[lr]$/, 0.88],
]
// light female jog: shorter, lower stride, soft arms held in, little vertical bounce
const JOG_RULES: Rules = [
  [/^clavicle_[lr]$/, 0.4], [/^upperarm_[lr]$/, 0.45], [/^(lowerarm|hand)_[lr]$/, 0.55], [/^(pelvis|spine_01)$/, 0.8],
  [/^(spine_02|spine_03)$/, 0.7], [/^(neck_01|Head)$/, 0.5], [/^thigh_[lr]$/, 0.45], [/^calf_[lr]$/, 0.55], [/^(foot|ball)_[lr]$/, 0.6],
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
export const makeFeminineJog = (model: THREE.Object3D, src: THREE.AnimationClip) => makeClip(model, src, 'Jog_Feminine', JOG_RULES, 0.3)

function makeClip(model: THREE.Object3D, src: THREE.AnimationClip, name: string, RULES: Rules, bounce: number): { clip: THREE.AnimationClip; stride: number } {
  const v = new THREE.Vector3()
  const wp = (n: string) => model.getObjectByName(n)!.getWorldPosition(v)
  const adduct: Record<string, THREE.Quaternion> = {}, thigh: Record<string, THREE.Quaternion> = {}
  model.updateMatrixWorld(true)
  for (const s of ['l', 'r']) {
    adduct[s] = calibrate(model, 'upperarm', 10, () => wp(`hand_${s}`).y, s)       // T-pose: adduction = hand drops most
    thigh[s] = calibrate(model, 'thigh', 2.5, () => Math.abs(wp(`foot_${s}`).x), s) // narrower step width: foot moves toward the midline
  }
  const clip = src.clone(); clip.name = name
  clip.tracks = clip.tracks.filter((t) => !t.name.endsWith('.position') || !t.name.startsWith('root'))   // in place: the game moves the body
  const mean = new THREE.Quaternion(), q = new THREE.Quaternion(), r = new THREE.Quaternion()
  for (const t of clip.tracks) {
    if (t.name === 'pelvis.position' && bounce < 1) {                      // flatten the body bounce around its mean
      const pv = t.values as Float32Array, np = pv.length / 3, mp = [0, 0, 0]
      for (let i = 0; i < np; i++) for (let a = 0; a < 3; a++) mp[a] += pv[i * 3 + a] / np
      for (let i = 0; i < np; i++) for (let a = 0; a < 3; a++) pv[i * 3 + a] = mp[a] + (pv[i * 3 + a] - mp[a]) * bounce
      continue
    }
    const m = t.name.match(/^(\w+)\.quaternion$/); if (!m) continue
    const rule = RULES.find(([re]) => re.test(m[1])); if (!rule) continue
    const vals = t.values as Float32Array, n = vals.length / 4
    mean.set(0, 0, 0, 0)
    for (let i = 0; i < n; i++) { q.fromArray(vals, i * 4); if (i && mean.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w); mean.x += q.x; mean.y += q.y; mean.z += q.z; mean.w += q.w }
    mean.normalize()
    const ad = /^upperarm_([lr])$/.exec(m[1]), th = /^thigh_([lr])$/.exec(m[1])
    for (let i = 0; i < n; i++) {
      q.fromArray(vals, i * 4); if (mean.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w)
      r.copy(mean).slerp(q, rule[1]).normalize()
      if (ad) r.multiply(adduct[ad[1]])
      if (th) r.multiply(thigh[th[1]])
      r.toArray(vals, i * 4)
    }
  }
  // metres travelled per cycle = mean backward speed of the planted ball joints x clip duration (so feet do not skate)
  const mixer = new THREE.AnimationMixer(model), act = mixer.clipAction(clip); act.play()
  const balls = ['ball_l', 'ball_r'].map((n) => model.getObjectByName(n)!), N = 240, dur = clip.duration, tr: [number, number][][] = [[], []]
  for (let i = 0; i <= N; i++) { mixer.setTime(dur * i / N); model.updateMatrixWorld(true); balls.forEach((b, k) => { b.getWorldPosition(v); tr[k].push([v.y, v.z]) }) }
  mixer.stopAllAction(); mixer.uncacheRoot(model)
  const dt = dur / N, sp: number[] = []
  for (const t of tr) {
    const ymin = Math.min(...t.map((p) => p[0])), vs: number[] = []
    for (let i = 1; i < t.length - 1; i++) if (t[i][0] < ymin + 0.02) vs.push(-(t[i + 1][1] - t[i - 1][1]) / (2 * dt))
    if (vs.length) sp.push(vs.reduce((a, b) => a + b, 0) / vs.length)
  }
  const stride = (sp.reduce((a, b) => a + b, 0) / sp.length) * dur
  return { clip, stride }
}
