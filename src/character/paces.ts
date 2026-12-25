import * as THREE from 'three'

// Five locomotion paces for the clip-driven bodies, built at load from the three library clips (walk, jog, sprint).
//
// Why: the library walk covers 1.31 m per cycle at its own tempo (0.98 m/s), so playing it at a 2 m/s walk spun the legs at
// 1.6-2.4x their tempo; the jog and sprint keep a foot down for only 6-13 % of the cycle (a person: about 35 %), so matching
// their foot sweep to the ground speed forced a slow-motion cadence (94 steps a minute at 4.3 m/s). Here each pace gets a
// clip whose stride suits its speed at a human cadence: the walks rescale the leg swing, the runs time-warp the cycle so the
// stance lasts longer. Every stride is then measured from the clip itself, so planted feet stay planted whatever the numbers.

/** the paces in m/s for a full-size body (the controller scales them for small ones) */
export const SPEED = { slow: 0.9, walk: 1.5, brisk: 2.2, jog: 3.3, sprint: 5.2 }
export const PACE_V = [SPEED.slow, SPEED.walk, SPEED.brisk, SPEED.jog, SPEED.sprint]

export type Rules = [RegExp, number][]
const frac = (x: number) => ((x % 1) + 1) % 1

/** each rotation track scaled about its own mean (a weight above 1 amplifies); the pelvis bounce scaled by `bounce`; `post`
 *  may adjust each resulting key (bone name, quaternion) */
export function scaleTracks(src: THREE.AnimationClip, name: string, rules: Rules, bounce = 1, post?: (bone: string, q: THREE.Quaternion) => void) {
  const clip = src.clone(); clip.name = name
  clip.tracks = clip.tracks.filter((t) => !t.name.endsWith('.position') || !t.name.startsWith('root')) // in place: the game moves the body
  const mean = new THREE.Quaternion(), q = new THREE.Quaternion(), r = new THREE.Quaternion()
  for (const t of clip.tracks) {
    if (t.name === 'pelvis.position' && bounce !== 1) { // the body's bounce about its mean
      const pv = t.values, np = pv.length / 3, mp = [0, 0, 0]
      for (let i = 0; i < np; i++) for (let a = 0; a < 3; a++) mp[a] += pv[i * 3 + a] / np
      for (let i = 0; i < np; i++) for (let a = 0; a < 3; a++) pv[i * 3 + a] = mp[a] + (pv[i * 3 + a] - mp[a]) * bounce
      continue
    }
    const m = t.name.match(/^(\w+)\.quaternion$/); if (!m) continue
    const rule = rules.find(([re]) => re.test(m[1])); if (!rule && !post) continue
    const vals = t.values, n = vals.length / 4
    mean.set(0, 0, 0, 0)
    for (let i = 0; i < n; i++) { q.fromArray(vals, i * 4); if (i && mean.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w); mean.x += q.x; mean.y += q.y; mean.z += q.z; mean.w += q.w }
    mean.normalize()
    for (let i = 0; i < n; i++) {
      q.fromArray(vals, i * 4); if (mean.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w)
      r.copy(mean).slerp(q, rule ? rule[1] : 1).normalize()
      post?.(m[1], r)
      r.toArray(vals, i * 4)
    }
  }
  return clip
}

/** the leg swing (and with it the arms and hips) scaled by k: k > 1 a longer, fuller stride, k < 1 a shorter, calmer one */
const ampRules = (k: number): Rules => [
  [/^(thigh|calf|foot|ball)_[lr]$/, k], [/^(upperarm|lowerarm|hand)_[lr]$/, 1 + (k - 1) * 1.15], [/^clavicle_[lr]$/, 1 + (k - 1) * 0.8],
  [/^(pelvis|spine_0[1-3])$/, 1 + (k - 1) * 0.6],
]
export const amplify = (model: THREE.Object3D, src: THREE.AnimationClip, name: string, k: number, floor?: Floor) => groundPelvis(model, scaleTracks(src, name, ampRules(k)), floor)

/**
 * Move the pelvis on every key so the lowest foot (ankle or ball) stands on the floor: a longer leg arc otherwise lifts both feet
 * off the ground near double support, the body sailing on stiff legs (the procedural rigs' rule: the lowest foot is down).
 * `floor` is the idle stance's (the library walk carries the feet 3-4 cm above it, so they hovered); without it, the clip's own
 * lowest. `each` false: one shift for the whole loop, only so its lowest moment is on the floor (a run keeps its flight).
 */
export function groundPelvis(model: THREE.Object3D, clip: THREE.AnimationClip, floor?: Floor, each = true) {
  const tr = clip.tracks.find((t) => t.name === 'pelvis.position'); if (!tr) return clip
  const pel = model.getObjectByName('pelvis')!, pts = ['ball_l', 'ball_r', 'foot_l', 'foot_r'].map((n) => model.getObjectByName(n)!)
  const bones: THREE.Object3D[] = []; model.traverse((o) => { if ((o as THREE.Bone).isBone) bones.push(o) })
  const keep = bones.map((b) => [b.position.clone(), b.quaternion.clone()] as const)
  const mixer = new THREE.AnimationMixer(model), act = mixer.clipAction(clip); act.play()
  const v = new THREE.Vector3(), n = tr.times.length, h = pts.map(() => new Float32Array(n))
  for (let i = 0; i < n; i++) { mixer.setTime(tr.times[i]); model.updateMatrixWorld(true); pts.forEach((p, k) => { h[k][i] = p.getWorldPosition(v).y }) }
  const min = floor ? [floor.ball, floor.ball, floor.ankle, floor.ankle] : h.map((a) => Math.min(...a)), inv = new THREE.Matrix4()
  const lowest = (i: number) => Math.min(h[0][i] - min[0], h[1][i] - min[1], h[2][i] - min[2], h[3][i] - min[3])
  let once = Infinity; if (!each) for (let i = 0; i < n; i++) once = Math.min(once, lowest(i))
  for (let i = 0; i < n; i++) {
    mixer.setTime(tr.times[i]); model.updateMatrixWorld(true)
    const drop = each ? lowest(i) : once
    if (!drop) continue
    inv.copy(pel.parent!.matrixWorld).invert(); v.set(0, -drop, 0).applyMatrix3(new THREE.Matrix3().setFromMatrix4(inv))
    tr.values[i * 3] += v.x; tr.values[i * 3 + 1] += v.y; tr.values[i * 3 + 2] += v.z
  }
  mixer.stopAllAction(); mixer.uncacheClip(clip); mixer.uncacheRoot(model)
  bones.forEach((b, i) => { b.position.copy(keep[i][0]); b.quaternion.copy(keep[i][1]) }); model.updateMatrixWorld(true)
  return clip
}

/**
 * Time-warp a symmetric locomotion loop so each foot's stance (centred on phase u0 and u0 + 1/2) plays slower and the swing
 * faster: clip phase w(u) = u - a sin(4π(u - u0)) / 4π, so stance runs at (1 - a) and the flight at (1 + a). The foot sweeps
 * the same distance over a longer share of the cycle, which is what a real run looks like next to the library's bounding one.
 */
export function warp(src: THREE.AnimationClip, name: string, a: number, u0: number) {
  const dur = src.duration, n = Math.max(8, Math.round(dur * 60)), times = new Float32Array(n + 1)
  for (let i = 0; i <= n; i++) times[i] = (dur * i) / n
  const tracks = src.tracks.filter((t) => !t.name.endsWith('.position') || !t.name.startsWith('root')).map((t) => {
    const it = (t as unknown as { createInterpolant(): THREE.Interpolant }).createInterpolant(), size = t.getValueSize(), vals = new Float32Array((n + 1) * size)
    for (let i = 0; i <= n; i++) {
      const u = i / n, w = u - (a / (4 * Math.PI)) * Math.sin(4 * Math.PI * (u - u0))
      vals.set(it.evaluate(Math.min(dur, frac(w) * dur)) as ArrayLike<number>, i * size)
    }
    const Track = t.constructor as new (n: string, t: ArrayLike<number>, v: ArrayLike<number>) => THREE.KeyframeTrack
    return new Track(t.name, times, vals)
  })
  return new THREE.AnimationClip(name, dur, tracks)
}

export interface Measure {
  /** metres the body travels per cycle with the planted foot holding still */
  stride: number
  /** phase of the left foot's mid-stance */
  u0: number
  /** phase where the feet pass each other (the other is half a cycle on): a stop finishes its step here */
  rest: number
  /** share of the cycle the left foot is on the ground */
  duty: number
}

/**
 * Stride, stance phase and passing phase of a loop, from the foot bones. The bones are put back afterwards, so later clips can
 * still be built from the rest pose.
 */
export function measure(model: THREE.Object3D, clip: THREE.AnimationClip, N = 300, floor?: Floor): Measure {
  const bones: THREE.Object3D[] = []; model.traverse((o) => { if ((o as THREE.Bone).isBone) bones.push(o) })
  const keep = bones.map((b) => [b.position.clone(), b.quaternion.clone(), b.scale.clone()] as const)
  const names = ['ball_l', 'ball_r', 'foot_l', 'foot_r'], obj = names.map((n) => model.getObjectByName(n)!), v = new THREE.Vector3()
  const ys = names.map(() => new Float32Array(N + 1)), zs = names.map(() => new Float32Array(N + 1))
  const mixer = new THREE.AnimationMixer(model), act = mixer.clipAction(clip), dur = clip.duration; act.play()
  for (let i = 0; i <= N; i++) {
    mixer.setTime((dur * i) / N); model.updateMatrixWorld(true)
    obj.forEach((o, k) => { o.getWorldPosition(v); ys[k][i] = v.y; zs[k][i] = v.z })
  }
  mixer.stopAllAction(); mixer.uncacheClip(clip); mixer.uncacheRoot(model)
  bones.forEach((b, i) => { b.position.copy(keep[i][0]); b.quaternion.copy(keep[i][1]); b.scale.copy(keep[i][2]) }); model.updateMatrixWorld(true)
  // a foot is down while its ankle is within 5 cm of its height in the idle stance (the heel) or its ball within 3.5 cm (toe-off,
  // and a run that lands on the ball, heel up): the same test as the foot lock in skinned.ts, which holds the heel, or the ball once the heel is up.
  // The stride is the mean backward speed of that point while down (what the body must cover while the lock holds it) x length.
  const dt = dur / N; let sum = 0, cnt = 0, u0 = 0, duty = 0
  for (const side of [0, 1]) {
    const b = side, f = side + 2, bMin = floor?.ball ?? Math.min(...ys[b]), fMin = floor?.ankle ?? Math.min(...ys[f])
    let cx = 0, cy = 0, n = 0
    for (let i = 1; i < N; i++) {
      const heel = ys[f][i] - fMin <= 0.05; if (!heel && ys[b][i] - bMin > 0.035) continue
      const k = heel ? f : b; sum += -(zs[k][i + 1] - zs[k][i - 1]) / (2 * dt); cnt++; n++
      if (side === 0) { cx += Math.cos((2 * Math.PI * i) / N); cy += Math.sin((2 * Math.PI * i) / N) }
    }
    if (side === 0) { u0 = frac(Math.atan2(cy, cx) / (2 * Math.PI)); duty = n / (N - 1) }
  }
  const stride = Math.max(0.2, (cnt ? sum / cnt : 1) * dur)
  // the feet pass where the balls are closest fore and aft, near mid-stance
  let rest = u0, best = Infinity
  for (let i = 0; i <= N; i++) {
    const u = i / N, du = Math.abs(frac(u - u0 + 0.5) - 0.5); if (du > 0.2) continue
    const g = Math.abs(zs[0][i] - zs[1][i]); if (g < best) { best = g; rest = u }
  }
  return { stride, u0, rest, duty }
}

/** ankle and ball-of-foot heights in the idle stance: the floor the foot-down test measures from */
export interface Floor { ankle: number; ball: number }

/** where the feet stand in a pose (the first frame of `clip`) */
export function floorOf(model: THREE.Object3D, clip: THREE.AnimationClip): Floor {
  const bones: THREE.Object3D[] = []; model.traverse((o) => { if ((o as THREE.Bone).isBone) bones.push(o) })
  const keep = bones.map((b) => [b.position.clone(), b.quaternion.clone()] as const), v = new THREE.Vector3()
  const mixer = new THREE.AnimationMixer(model); mixer.clipAction(clip).play(); mixer.setTime(0); model.updateMatrixWorld(true)
  const y = (n: string) => model.getObjectByName(n)!.getWorldPosition(v).y
  const out = { ankle: Math.min(y('foot_l'), y('foot_r')), ball: Math.min(y('ball_l'), y('ball_r')) }
  mixer.stopAllAction(); mixer.uncacheRoot(model)
  bones.forEach((b, i) => { b.position.copy(keep[i][0]); b.quaternion.copy(keep[i][1]) }); model.updateMatrixWorld(true)
  return out
}

export interface Pace { name: string; clip: THREE.AnimationClip; stride: number; /** phase offset onto the walk's cycle */ off: number }
export interface PaceSet { paces: Pace[]; /** passing phase on the shared cycle (and +1/2) */ rest: number; /** the left heel strikes here (the right half a cycle on) */ strike: number }

/**
 * Leg-swing scale for slow / walk / brisk, and leg scale plus stance warp for the jog (warp only for the sprint). Fitted offline
 * against the measured strides so that a 1.78 m body steps about 98 / 122 / 147 / 160 / 181 times a minute at 0.9 / 1.5 / 2.2 / 3.3 / 5.2 m/s (paces.test.ts checks
 * the cadences on both bodies; a shorter body steps a little quicker, as people do). The library walk is a short-stepping stroll
 * (0.98 m/s at its own tempo), so even the slow walk lengthens it.
 */
export const PACE_FIT = { slow: 1.112, walk: 1.473, brisk: 1.742, jogK: 0.75, jog: 0.726, sprint: 0.755 }
export const PACE_FIT_FEM = { slow: 1.229, walk: 1.66, brisk: 1.967, jogK: 0.85, jog: 0.633, sprint: 0.764 }

/** the five pace clips for one body; `walk` and `jog` are its own base clips (the stock ones, or her restyled ones) */
export function buildPaces(model: THREE.Object3D, idle: THREE.AnimationClip, walk: THREE.AnimationClip, jog: THREE.AnimationClip, sprint: THREE.AnimationClip, fit = PACE_FIT): PaceSet {
  const fl = floorOf(model, idle), base = measure(model, walk, 300, fl)
  const make = (name: string, clip: THREE.AnimationClip): Pace => { const m = measure(model, clip, 300, fl); return { name, clip, stride: m.stride, off: frac(m.u0 - base.u0) } }
  // the jog's bounce is eased a little (the library's is about 25 cm); the sprint's is left alone, flattening it lifted the stance foot
  const run = (src: THREE.AnimationClip, name: string, k: number, a: number, bounce: number) => { const c = scaleTracks(src, name, ampRules(k), bounce); return groundPelvis(model, warp(c, name, a, measure(model, c, 300, fl).u0), fl, false) }
  const paces = [
    make('Pace_Slow', amplify(model, walk, 'Pace_Slow', fit.slow, fl)),
    make('Pace_Walk', amplify(model, walk, 'Pace_Walk', fit.walk, fl)),
    make('Pace_Brisk', amplify(model, walk, 'Pace_Brisk', fit.brisk, fl)),
    make('Pace_Jog', run(jog, 'Pace_Jog', fit.jogK, fit.jog, 0.85)),
    make('Pace_Sprint', run(sprint, 'Pace_Sprint', 1, fit.sprint, 1)),
  ]
  return { paces, rest: base.rest, strike: frac(base.u0 - base.duty / 2) }
}

/**
 * Blend weights of the five paces for a ground speed (out, length 5). Neighbouring paces cross-fade linearly, except walk to
 * jog, which changes gait and so crosses in the middle third of its gap (no long half-walk, half-run).
 */
export function paceWeights(s: number, out: number[]) {
  out.fill(0)
  const V = PACE_V
  if (s <= V[0]) { out[0] = 1; return out }
  if (s >= V[4]) { out[4] = 1; return out }
  let i = 0; while (s >= V[i + 1]) i++
  let t = (s - V[i]) / (V[i + 1] - V[i])
  if (i === 2) { t = Math.min(1, Math.max(0, (t - 0.33) / 0.34)); t = t * t * (3 - 2 * t) }
  out[i] = 1 - t; out[i + 1] = t
  return out
}
