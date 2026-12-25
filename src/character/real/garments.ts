import * as THREE from 'three'
import type { Build, RealSkeleton } from './anatomy'
import { SdfNode, box, cone, ellipsoid, type Field, type V3 } from './sdf'

/**
 * Clothes. Fitted pieces (bodices, shirts, waistcoats, trousers, cardigans, jackets) are the body's own distance field
 * pushed outward by the fabric's ease, carved by a region (where the garment reaches) and rippled by folds; they are
 * meshed like the body and inherit its skin weights, so they bend exactly with it. Skirts are lofted rings that flare
 * and fall in folds. Shoes are their own small fields on the foot bone.
 */
const smaxk = (a: number, b: number, k: number) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + h * h * k * 0.25 }
const sstep = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

/** world-space helpers in a bone's bind frame */
export class Frames {
  private inv = new Map<string, THREE.Matrix4>(); private w = new Map<string, THREE.Matrix4>()
  constructor(sk: RealSkeleton) { for (const b of sk.bones) { this.w.set(b.name, b.matrixWorld.clone()); this.inv.set(b.name, b.matrixWorld.clone().invert()) } }
  /** a point in a bone's frame -> world */
  p(bone: string, x: number, y: number, z: number): V3 { const v = new THREE.Vector3(x, y, z).applyMatrix4(this.w.get(bone)!); return [v.x, v.y, v.z] }
  /** a function of bone-local coordinates evaluated at a world point */
  local(bone: string) { const m = this.inv.get(bone)!.elements; return (x: number, y: number, z: number, out: number[]) => { out[0] = m[0] * x + m[4] * y + m[8] * z + m[12]; out[1] = m[1] * x + m[5] * y + m[9] * z + m[13]; out[2] = m[2] * x + m[6] * y + m[10] * z + m[14]; return out } }
}

/** a capped cylinder from a to b (flat ends), as a distance */
export function cyl(a: V3, b: V3, r: number) {
  const bax = b[0] - a[0], bay = b[1] - a[1], baz = b[2] - a[2], L = Math.hypot(bax, bay, baz), ux = bax / L, uy = bay / L, uz = baz / L
  return (x: number, y: number, z: number) => {
    const px = x - a[0], py = y - a[1], pz = z - a[2], t = px * ux + py * uy + pz * uz
    const qx = px - ux * t, qy = py - uy * t, qz = pz - uz * t, rad = Math.hypot(qx, qy, qz) - r
    const ax = Math.abs(t - L / 2) - L / 2
    return Math.min(Math.max(rad, ax), 0) + Math.hypot(Math.max(rad, 0), Math.max(ax, 0))
  }
}

export type Dist = (x: number, y: number, z: number) => number
/** a fitted garment: body offset by `ease`, kept inside `region`, with `folds` added (all metres) */
export class Fitted implements Field {
  private body: SdfNode; private ease: Dist; private region: Dist; private folds: Dist | null; private maxEase: number; private inner: number
  /** `blur`: where > 0, the body is sampled at four points that far apart and averaged, so stretched fabric bridges creases */
  blur: Dist | null = null
  constructor(body: SdfNode, ease: Dist, region: Dist, folds: Dist | null, maxEase: number, inner = 0) { this.body = body; this.ease = ease; this.region = region; this.folds = folds; this.maxEase = maxEase; this.inner = inner }
  prepare(cx: number, cy: number, cz: number, R: number) { return this.body.prepare(cx, cy, cz, R + this.maxEase + (this.blur ? 0.03 : 0)) }
  private surface(x: number, y: number, z: number) {
    const r = this.blur ? this.blur(x, y, z) : 0, B = this.body
    if (r <= 0) return B.eval(x, y, z)
    // a tetrahedron of samples: their mean is the distance plus about r²/6 of its Laplacian, which fills creases
    return (B.eval(x + r, y + r, z + r) + B.eval(x + r, y - r, z - r) + B.eval(x - r, y + r, z - r) + B.eval(x - r, y - r, z + r)) / 4
  }
  eval(x: number, y: number, z: number) {
    const reg = this.region(x, y, z)
    if (reg > 0.03) return Math.max(reg, 0.03)
    const b = this.surface(x, y, z), cloth = b - this.ease(x, y, z) - (this.folds ? this.folds(x, y, z) : 0)
    // `inner`: a shell reaching that far under the skin (straps: no wall sliced through the torso); it must span several grid cells
    return smaxk(this.inner ? Math.max(cloth, -(b + this.inner)) : cloth, reg, 0.004) // hems rounded like a turned edge
  }
  owner(x: number, y: number, z: number) { return this.body.owner(x, y, z) }
  /** is a skin point hidden under this garment */
  covers(x: number, y: number, z: number, margin = 0.004) { return this.region(x, y, z) < -margin && this.ease(x, y, z) > 0.0035 }
}

/** a small rigid field on one bone (shoes, buckles): every vertex belongs to that bone */
export class OnBone implements Field {
  node: SdfNode; bone: string
  constructor(node: SdfNode, bone: string) { this.node = node; this.bone = bone }
  prepare(cx: number, cy: number, cz: number, R: number) { return this.node.prepare(cx, cy, cz, R) }
  eval(x: number, y: number, z: number) { return this.node.eval(x, y, z) }
  owner() { return { d: 0, bone: this.bone } }
  private ready = false
  covers(x: number, y: number, z: number) { if (!this.ready) { this.node.prepareAll(); this.ready = true } return this.node.eval(x, y, z) < -0.004 }
}

// ---------------------------------------------------------------- the pieces

export interface Ctx { sk: RealSkeleton; b: Build; F: Frames; body: SdfNode }
const T = (c: Ctx) => c.b.torsoLen

/** distance-from-spine in the spine's frame, with the torso's own height range */
function torsoRegion(c: Ctx, y0: number, y1: number, r: number): Dist {
  const lp = c.F.local('spine_03'), q = [0, 0, 0]
  return (x, y, z) => { lp(x, y, z, q); return Math.max(Math.hypot(q[0], q[2] * 1.2) - r, y0 - q[1], q[1] - y1) }
}
/** sleeve region: from the shoulder down the arm to `len` metres along it (past the elbow continues on the forearm) */
function sleeveRegion(c: Ctx, s: number, len: number, r = 0.11): Dist {
  const sd = s < 0 ? 'l' : 'r', U = c.b.UA
  const up = cyl(c.F.p(`upperarm_${sd}`, 0, 0.06, 0), c.F.p(`upperarm_${sd}`, 0, -Math.min(len, U + 0.02), 0), r)
  if (len <= U) return up
  const lo = cyl(c.F.p(`lowerarm_${sd}`, 0, 0.03, 0), c.F.p(`lowerarm_${sd}`, 0, -(len - U), 0), r * 0.75)
  return (x, y, z) => Math.min(up(x, y, z), lo(x, y, z))
}
/** leg region from the waist down to `len` metres below the knee */
function legRegion(c: Ctx, s: number, below: number, r = 0.15): Dist {
  const sd = s < 0 ? 'l' : 'r'
  const th = cyl(c.F.p(`thigh_${sd}`, 0, 0.05, 0), c.F.p(`thigh_${sd}`, 0, -c.b.L1 - 0.02, 0), r)
  const ca = cyl(c.F.p(`calf_${sd}`, 0, 0.04, 0), c.F.p(`calf_${sd}`, 0, -below, 0), r * 0.8)
  return (x, y, z) => Math.min(th(x, y, z), ca(x, y, z))
}
const minOf = (...ds: Dist[]): Dist => (x, y, z) => { let v = Infinity; for (const d of ds) v = Math.min(v, d(x, y, z)); return v }
const cutOut = (keep: Dist, cut: Dist): Dist => (x, y, z) => Math.max(keep(x, y, z), -cut(x, y, z))

/** soft folds round a limb near a joint: a few broad, uneven rings where the sleeve or trouser leg gathers */
function bunch(c: Ctx, bone: string, at: number, spread: number, amp: number, wave = 0.05): Dist {
  const lp = c.F.local(bone), q = [0, 0, 0]
  // only round the limb itself: unlimited, the rings would carry on as planes through the chest (diagonal stripes)
  return (x, y, z) => { lp(x, y, z, q); const rr = Math.hypot(q[0], q[2]); if (rr > 0.14) return 0; const d = q[1] - at, a = Math.atan2(q[0], q[2]); return amp * sstep(0.14, 0.1, rr) * Math.exp(-(d * d) / (2 * spread * spread)) * Math.sin(d / wave * 6.283 + Math.sin(a * 1.3) * 1.4 + a * 0.35) }
}
/** gathers: fine vertical pleats round a limb between two heights (a puffed sleeve's crown and cuff) */
function gathers(c: Ctx, bone: string, y0: number, y1: number, n: number, amp: number): Dist {
  const lp = c.F.local(bone), q = [0, 0, 0]
  return (x, y, z) => { lp(x, y, z, q); if (q[1] > y0 + 0.02 || q[1] < y1 - 0.02 || Math.hypot(q[0], q[2]) > 0.12) return 0; const w = Math.sin(Math.max(0, Math.min(1, (y0 - q[1]) / (y0 - y1))) * Math.PI); return amp * w * Math.sin(Math.atan2(q[0], q[2]) * n) }
}
/** soft drape on the torso: long vertical folds below the chest, a few broad pulls from the armpits; none below `stop` */
function drape(c: Ctx, amp: number, stop = -1): Dist {
  const lp = c.F.local('spine_03'), q = [0, 0, 0]
  return (x, y, z) => { lp(x, y, z, q); if (q[1] < stop) return 0; const a = Math.atan2(q[0], q[2]); return amp * (0.65 * Math.sin(a * 5 + q[1] * 4 + 0.7) * sstep(0.05, 0.3, 0.36 - q[1]) + 0.35 * Math.sin(q[1] * 11 + Math.abs(q[0]) * 16)) * sstep(stop, stop + 0.04, q[1]) }
}

export type Neck = 'square' | 'round' | 'collar' | 'vee' | 'open' | 'crew'
/** a neckline as a region to cut away from a torso garment, in the spine frame */
function neckCut(c: Ctx, kind: Neck): Dist {
  const lp = c.F.local('spine_03'), q = [0, 0, 0], t = T(c)
  return (x, y, z) => {
    lp(x, y, z, q); const ax = Math.abs(q[0]), front = q[2] > 0.0
    if (kind === 'square') return Math.max(front ? Math.max(ax - 0.078, t - 0.085 - q[1]) : t - 0.012 - q[1], -1)
    if (kind === 'round') return front ? Math.max(Math.hypot(q[0] / 0.075, (q[1] - t + 0.01) / 0.065) - 1, -1) * 0.05 : t + 0.005 - q[1]
    if (kind === 'crew') return Math.min(front ? Math.max(Math.hypot(q[0] / 0.068, (q[1] - t - 0.006) / 0.036) - 1, -1) * 0.05 : 1, t + 0.012 - q[1])
    if (kind === 'vee') return front ? Math.max(ax - Math.max(0.012, (q[1] - (t - 0.21)) * 0.42), (t - 0.21) - q[1]) : t + 0.02 - q[1]
    if (kind === 'open') return front ? Math.max(ax - Math.max(0.02, (q[1] - (t - 0.13)) * 0.5), (t - 0.13) - q[1]) : t + 0.025 - q[1]
    return t + 0.02 - q[1]
  }
}
/** the front opening of a cardigan or jacket */
function frontOpen(c: Ctx, gap: number, from: number): Dist {
  const lp = c.F.local('spine_03'), q = [0, 0, 0]
  return (x, y, z) => { lp(x, y, z, q); return q[2] > 0 ? Math.max(Math.abs(q[0]) - gap - Math.max(0, q[1] - from) * 0.35, -q[2] + 0.02) : 1 }
}

export interface Piece {
  field: Fitted | OnBone; mat: string; h?: number; shade?: (x: number, y: number, z: number) => THREE.Color | null
  /** inner layers are not meshed where an outer layer covers them (1 shirt/bodice, 2 trousers, 3 waistcoat, 4 coat) */
  layer?: number
  /** grid bounds, if smaller than the whole body */
  lo?: V3; hi?: V3
  /** what the mesh depends on (memo key for its surface; colours are not part of it) */
  key?: string
}

/** bodice/blouse: the torso to the waist, a neckline, short puffed or long sleeves */
export function bodice(c: Ctx, o: { neck: Neck; sleeve: 'puff' | 'short' | 'long' | 'none'; bottom: number; ease: number; mat: string }): Piece {
  const t = T(c), lp = c.F.local('spine_03'), q = [0, 0, 0]
  const sleeves = o.sleeve === 'none' ? [] : [-1, 1].map((s) => sleeveRegion(c, s, o.sleeve === 'long' ? c.b.UA + c.b.FA - 0.015 : o.sleeve === 'puff' ? 0.115 : 0.16, 0.12))
  const torso = torsoRegion(c, o.bottom, t + 0.06, 0.2)
  const region = cutOut(minOf(torso, ...sleeves), neckCut(c, o.neck))
  const puffs = [-1, 1].map((s) => { const ul = c.F.local(s < 0 ? 'upperarm_l' : 'upperarm_r'); return { ul, s } })
  const ease: Dist = (x, y, z) => {
    lp(x, y, z, q); let e = o.ease + 0.004 * sstep(0.1, 0.25, q[1]) * sstep(0.04, 0.0, Math.abs(q[1] - 0.12))
    if (o.sleeve === 'puff') for (const p of puffs) { const r = p.ul(x, y, z, [0, 0, 0]); if (r[1] < 0.06 && r[1] > -0.13) e = Math.max(e, o.ease + 0.017 * Math.sin(Math.max(0, Math.min(1, (r[1] + 0.12) / 0.15)) * Math.PI) ** 0.7) }
    return e
  }
  const pf = [-1, 1].map((s) => o.sleeve === 'puff' ? gathers(c, s < 0 ? 'upperarm_l' : 'upperarm_r', 0.03, -0.11, 16, 0.0016) : bunch(c, s < 0 ? 'upperarm_l' : 'upperarm_r', -0.06, 0.05, 0.001))
  const el = [-1, 1].map((s) => bunch(c, s < 0 ? 'lowerarm_l' : 'lowerarm_r', 0.0, 0.05, 0.002))
  const dr = drape(c, 0.0009, o.bottom + 0.03)
  const folds: Dist = (x, y, z) => dr(x, y, z) + pf[0](x, y, z) + pf[1](x, y, z) + (o.sleeve === 'long' ? el[0](x, y, z) + el[1](x, y, z) : 0)
  return { field: new Fitted(c.body, ease, region, folds, 0.03), mat: o.mat, layer: 1 }
}

/** a man's shirt: tucked in, sleeves rolled to the forearm (a thick rolled band), open at the throat */
export function shirt(c: Ctx, mat: string, rolled = true, short = false): Piece {
  const t = T(c), lp = c.F.local('spine_03'), q = [0, 0, 0]
  const len = short ? 0.17 : rolled ? c.b.UA + 0.11 : c.b.UA + c.b.FA - 0.012
  const region = cutOut(minOf(torsoRegion(c, -0.16, t + 0.06, 0.21), ...[-1, 1].map((s) => sleeveRegion(c, s, len, 0.12))), neckCut(c, 'open'))
  const lows = [c.F.local('lowerarm_l'), c.F.local('lowerarm_r')], r = [0, 0, 0]
  const ease: Dist = (x, y, z) => {
    lp(x, y, z, q)
    let e = 0.0055 + 0.004 * sstep(0.09, 0.14, q[1]) * sstep(0.3, 0.16, q[1]) + 0.003 * sstep(0.32, 0.42, q[1]) // blouses over the belt, roomy chest
    if (q[1] < 0.09) e = 0.004 // tucked in tight below the belt
    if (rolled && !short) for (const l of lows) { l(x, y, z, r); if (r[1] < 0.04) e = Math.max(e, 0.006 + 0.009 * Math.exp(-((r[1] + (len - c.b.UA) - 0.022) ** 2) / (2 * 0.011 ** 2))) }
    return e
  }
  const el = [-1, 1].map((s) => bunch(c, s < 0 ? 'lowerarm_l' : 'lowerarm_r', 0.01, 0.05, 0.0024))
  const ax = [-1, 1].map((s) => bunch(c, s < 0 ? 'upperarm_l' : 'upperarm_r', -0.05, 0.05, 0.0016, 0.06))
  const dr = drape(c, 0.0016, 0.09)
  const folds: Dist = (x, y, z) => dr(x, y, z) + el[0](x, y, z) + el[1](x, y, z) + ax[0](x, y, z) + ax[1](x, y, z)
  return { field: new Fitted(c.body, ease, region, folds, 0.03), mat, layer: 1 }
}

export interface TeeOpts { neck?: Neck; sleeve?: 'short' | 'cap' | 'long' | 'none'; bottom?: number; loose?: boolean; ease?: number }
/** a fitted T-shirt: crew neck, short sleeves hugging the upper arm, tucked in at the belt. Options make the other knits from it:
 *  long sleeves, a tank (no sleeves, the armholes cut out), a crop (`bottom` high), or `loose` (worn over the trousers: a sweater) */
export function tee(c: Ctx, mat: string, o: TeeOpts = {}): Piece {
  const t = T(c), lp = c.F.local('spine_03'), q = [0, 0, 0], sl = o.sleeve ?? 'short', e0 = o.ease ?? 0.0042, loose = !!o.loose
  const ups = [c.F.local('upperarm_l'), c.F.local('upperarm_r')], r = [0, 0, 0]
  const len = sl === 'long' ? c.b.UA + c.b.FA - 0.015 : sl === 'cap' ? 0.09 : 0.155
  const torso = torsoRegion(c, o.bottom ?? -0.16, t + 0.06, 0.21)
  const body = sl === 'none' ? cutOut(torso, minOf(...[-1, 1].map((s) => cyl(c.F.p(s < 0 ? 'upperarm_l' : 'upperarm_r', 0, 0.1, 0), c.F.p(s < 0 ? 'upperarm_l' : 'upperarm_r', 0, -0.4, 0), 0.068))))
    : minOf(torso, ...[-1, 1].map((s) => sleeveRegion(c, s, len, 0.12)))
  const region = cutOut(body, neckCut(c, o.neck ?? 'crew'))
  const ease: Dist = (x, y, z) => {
    lp(x, y, z, q)
    let e = e0 + 0.0025 * sstep(0.08, 0.13, q[1]) * sstep(0.26, 0.14, q[1]) + 0.0022 * sstep(0.28, 0.4, q[1]) // a little blousing above the belt; spans the chest's creases
    if (q[1] < 0.08) e = loose ? e0 + 0.003 : 0.0036 // a sweater hangs straight over the belt; a tee is tucked in
    if (sl === 'short' || sl === 'cap') for (const u of ups) { u(x, y, z, r); if (r[1] < -(len - 0.035) && r[1] > -(len + 0.045)) e = Math.max(e, e0 + 0.0022 * sstep(-(len - 0.03), -(len - 0.005), r[1])) } // a turned hem
    return e
  }
  const ax = [-1, 1].map((s) => bunch(c, s < 0 ? 'upperarm_l' : 'upperarm_r', -0.04, 0.045, 0.0012, 0.06))
  const el = sl === 'long' ? [-1, 1].map((s) => bunch(c, s < 0 ? 'lowerarm_l' : 'lowerarm_r', 0.0, 0.05, 0.0022)) : []
  const wr = sl === 'long' ? [-1, 1].map((s) => bunch(c, s < 0 ? 'lowerarm_l' : 'lowerarm_r', -c.b.FA + 0.07, 0.035, 0.002, 0.035)) : []
  const dr = drape(c, loose ? 0.0012 : 0.0005, loose ? -1 : 0.08)
  const folds: Dist = (x, y, z) => { let f = dr(x, y, z); if (sl !== 'none') f += ax[0](x, y, z) + ax[1](x, y, z); for (const d of el) f += d(x, y, z); for (const d of wr) f += d(x, y, z); return f }
  const field = new Fitted(c.body, ease, region, folds, 0.03 + e0)
  // the torso only (arms stay as they are), easing off toward the shoulders and the belt
  field.blur = (x, y, z) => { lp(x, y, z, q); return 0.015 * sstep(0.03, 0.12, q[1]) * sstep(0.19, 0.13, Math.abs(q[0])) }
  // worn over the trousers, it must be the outer of the two (a tucked tee sits under them)
  return { field, mat, layer: loose ? 2.5 : 1 }
}

/** a waistcoat: no sleeves, deep V, a little longer at the front points */
export function waistcoat(c: Ctx, mat: string, ease0 = 0.0125): Piece {
  const t = T(c), lp = c.F.local('spine_03'), q = [0, 0, 0]
  const arms = [-1, 1].map((s) => cyl(c.F.p(s < 0 ? 'upperarm_l' : 'upperarm_r', 0, 0.1, 0), c.F.p(s < 0 ? 'upperarm_l' : 'upperarm_r', 0, -0.4, 0), 0.07))
  const torso: Dist = (x, y, z) => { lp(x, y, z, q); const bottom = q[2] > 0 ? 0.04 + 0.03 * sstep(0.0, 0.07, Math.abs(q[0])) - 0.025 * sstep(0.045, 0.01, Math.abs(q[0] - Math.sign(q[0]) * 0.03)) : 0.085; return Math.max(Math.hypot(q[0], q[2] * 1.2) - 0.21, bottom - q[1], q[1] - (t + 0.05)) }
  const region = cutOut(cutOut(torso, minOf(...arms)), neckCut(c, 'vee'))
  const ease: Dist = (x, y, z) => { lp(x, y, z, q); return ease0 + 0.003 * sstep(0.2, 0.05, q[1]) }
  return { field: new Fitted(c.body, ease, region, drape(c, 0.0006), 0.03 + ease0), mat, layer: 3 }
}

export type Fit = 'straight' | 'slim' | 'wide' | 'cargo' | 'jogger' | 'legging'
/** trousers: the hips and both legs, straight-cut, with creases at the knee and a break at the ankle. `fit` shapes the leg
 *  (slim tapers, wide flares, cargo has thigh pockets, joggers gather at a cuff, leggings hug); `short` (metres down the
 *  thigh) makes shorts */
export function trousers(c: Ctx, mat: string, toAnkle: number, slim = false, o: { fit?: Fit; short?: number } = {}): Piece {
  const fit: Fit = o.fit ?? (slim ? 'slim' : 'straight'), short = o.short ?? 0
  const lp = c.F.local('pelvis'), q = [0, 0, 0]
  const hips: Dist = (x, y, z) => { lp(x, y, z, q); return Math.max(Math.hypot(q[0], q[2]) - 0.25, q[1] - 0.095, -0.12 - q[1]) }
  const legs = short ? [-1, 1].map((s) => { const sd = s < 0 ? 'l' : 'r'; return cyl(c.F.p(`thigh_${sd}`, 0, 0.05, 0), c.F.p(`thigh_${sd}`, 0, -short, 0), 0.15) }) : [legRegion(c, -1, toAnkle), legRegion(c, 1, toAnkle)]
  const region = minOf(hips, ...legs)
  const calfs = [c.F.local('calf_l'), c.F.local('calf_r')], thighs = [c.F.local('thigh_l'), c.F.local('thigh_r')], r = [0, 0, 0]
  const out = [-1, 1].map((s) => Math.sign(c.F.p(s < 0 ? 'thigh_l' : 'thigh_r', 0, -0.2, 0)[0]) || s), mid = [-1, 1].map((s) => c.F.p(s < 0 ? 'thigh_l' : 'thigh_r', 0, -0.2, 0)[0])
  const base = fit === 'legging' ? 0.0032 : short ? 0.009 : 0.007
  const ease: Dist = (x, y, z) => {
    let e = base
    if (fit === 'legging') return e
    for (const cl of calfs) {
      cl(x, y, z, r); if (r[1] > 0.08 || Math.hypot(r[0], r[2]) > 0.12) continue
      const down = sstep(0.05, -0.25, r[1])
      e = Math.max(e, fit === 'slim' ? 0.0075 + 0.005 * down : fit === 'wide' ? 0.012 + 0.03 * down : fit === 'jogger' ? 0.009 + 0.004 * down - 0.007 * sstep(-toAnkle + 0.1, -toAnkle + 0.04, r[1]) : 0.009 + 0.012 * down) // the leg's line down the shin; joggers gather at the cuff
    }
    if (fit === 'cargo') for (let i = 0; i < 2; i++) { // a bellows pocket on the outside of each thigh
      thighs[i](x, y, z, r); if (r[1] > -0.17 || r[1] < -0.34 || (x - mid[i]) * out[i] < 0.03) continue
      e = Math.max(e, 0.009 + 0.011 * sstep(-0.17, -0.2, r[1]) * sstep(-0.34, -0.31, r[1]) * sstep(0.03, 0.06, (x - mid[i]) * out[i]))
    }
    if (short) for (const th of thighs) { th(x, y, z, r); if (r[1] < -(short - 0.04)) e = Math.max(e, 0.011) } // a turned-up hem
    return e
  }
  const kn = short ? [] : [-1, 1].map((s) => bunch(c, s < 0 ? 'calf_l' : 'calf_r', 0.02, 0.05, fit === 'slim' ? 0.001 : 0.0018, 0.05))
  const an = short ? [] : [-1, 1].map((s) => bunch(c, s < 0 ? 'calf_l' : 'calf_r', -toAnkle + 0.04, 0.035, fit === 'jogger' ? 0.0035 : 0.0028, 0.04))
  const folds: Dist = (x, y, z) => { let f = 0; for (const d of kn) f += d(x, y, z); for (const d of an) f += d(x, y, z); return f }
  return { field: new Fitted(c.body, ease, region, folds, fit === 'wide' ? 0.05 : 0.035), mat, layer: 2 }
}

/** a knit cardigan or a work jacket: long sleeves, open front, ending at `hem` in the spine frame */
export function outer(c: Ctx, mat: string, o: { hem: number; ease: number; gap: number; neck: Neck; arm?: number }): Piece {
  const t = T(c), lp = c.F.local('spine_03'), q = [0, 0, 0]
  const region = cutOut(cutOut(minOf(torsoRegion(c, o.hem, t + 0.07, 0.24), ...[-1, 1].map((s) => sleeveRegion(c, s, c.b.UA + c.b.FA - 0.03, 0.13))), neckCut(c, o.neck)), frontOpen(c, o.gap, t - 0.25))
  const ups = [c.F.local('upperarm_l'), c.F.local('upperarm_r')], r = [0, 0, 0]
  const ease: Dist = (x, y, z) => { lp(x, y, z, q); let e = o.ease; for (const u of ups) { u(x, y, z, r); if (r[1] > -0.14 && Math.hypot(r[0], r[2]) < 0.09) e = Math.max(e, o.ease + (o.arm ?? 0.012) * sstep(-0.14, -0.05, r[1])) } return e }
  const el = [-1, 1].map((s) => bunch(c, s < 0 ? 'lowerarm_l' : 'lowerarm_r', 0.0, 0.06, 0.003))
  const wr = [-1, 1].map((s) => bunch(c, s < 0 ? 'lowerarm_l' : 'lowerarm_r', -c.b.FA + 0.06, 0.04, 0.0022, 0.04))
  const dr = drape(c, 0.0016, o.hem + 0.02)
  const folds: Dist = (x, y, z) => dr(x, y, z) + el[0](x, y, z) + el[1](x, y, z) + wr[0](x, y, z) + wr[1](x, y, z)
  return { field: new Fitted(c.body, ease, region, folds, 0.05), mat, layer: 4 }
}

export type ShoeKind = 'flats' | 'boots' | 'brogues' | 'tall' | 'sneakers' | 'sandals' | 'heels' | 'loafers' | 'hightops' | 'cowboy' | 'biker'
const LOW: ShoeKind[] = ['flats', 'brogues', 'sneakers', 'sandals', 'heels', 'loafers']
const SHAFT: Partial<Record<ShoeKind, number>> = { boots: 0.1, tall: 0.24, cowboy: 0.2, biker: 0.16, hightops: 0.035 }
/** does this shoe come up over the trouser hem (the trousers end above it, tucked in) */
export const tallShoe = (k: ShoeKind) => k === 'tall' || k === 'cowboy' || k === 'biker'
/** shoes: a last-shaped upper on a sole, low-cut (flats, brogues, loafers, pumps, sandal straps) or with a shaft (boots) */
export function shoe(c: Ctx, s: number, kind: ShoeKind, soleCol: THREE.Color): Piece {
  const sd = s < 0 ? 'l' : 'r', fb = `foot_${sd}`, m = c.b.sex === 'm' ? 1.1 : 1, P = (x: number, y: number, z: number) => c.F.p(fb, x * m, y, z * m)
  const E = (cc: V3, r: V3, k = 0.02) => ellipsoid(fb, P(...cc), [r[0] * m, r[1], r[2] * m], k)
  const sneak = kind === 'sneakers' || kind === 'hightops', point = kind === 'heels' || kind === 'cowboy'
  const node = new SdfNode([
    sneak ? box(fb, P(0, -0.0625, 0.068), [0.043 * m, 0.011, 0.13 * m], 0.009, 0.004) : box(fb, P(0, -0.066, point ? 0.074 : 0.068), [(point ? 0.037 : 0.041) * m, 0.0075, (point ? 0.134 : 0.128) * m], 0.007, 0.004),
    E([0, -0.046, 0.065], [0.042, 0.03, 0.118], 0.03), E([0, -0.04, -0.028], [0.036, 0.04, 0.047], 0.03), point ? E([0, -0.054, 0.165], [0.026, 0.017, 0.07], 0.03) : E([0, -0.052, 0.15], [0.038, 0.021, 0.055], 0.03),
  ])
  if (sneak) node.prims.push(E([0, -0.03, 0.05], [0.04, 0.032, 0.085], 0.03), E([0, -0.022, -0.012], [0.042, 0.034, 0.052], 0.03))
  const shaft = SHAFT[kind]
  if (shaft) node.prims.push(cone(fb, P(0, -0.04, -0.006), c.F.p(`calf_${sd}`, 0, -(c.b.legLen - c.b.L1 - 0.075) + shaft, -0.004), (kind === 'hightops' ? 0.05 : 0.046) * m, (kind === 'tall' || kind === 'cowboy' ? 0.055 : kind === 'biker' ? 0.06 : kind === 'boots' ? 0.046 : 0.05) * m, 0.03))
  if (kind === 'heels') node.prims.push(box(fb, P(0, -0.062, -0.052), [0.012 * m, 0.012, 0.012 * m], 0.004, 0.004)) // a slim heel
  else if (kind === 'cowboy') node.prims.push(box(fb, P(0, -0.06, -0.04), [0.03 * m, 0.016, 0.03 * m], 0.005, 0.004)) // a stacked riding heel
  else if (!LOW.includes(kind) || kind === 'brogues' || kind === 'loafers') { if (!sneak) node.prims.push(box(fb, P(0, -0.061, -0.04), [0.034 * m, 0.013, 0.036 * m], 0.006, 0.004)) } // heel block
  const lp = c.F.local(fb), q = [0, 0, 0]
  // low shoes: cut the top off behind the toe box so the instep shows; sandals keep only two straps above the sole
  const band = (z: number, at: number, w: number) => sstep(w, w * 0.5, Math.abs(z - at))
  const cutH = (z: number) => kind === 'flats' ? -0.038 - 0.012 * sstep(0.02, 0.09, z) : kind === 'sneakers' ? 0.004 - 0.016 * sstep(0.06, 0.13, z)
    : kind === 'sandals' ? -0.057 + 0.03 * Math.max(band(z, 0.1, 0.014), band(z, 0.01, 0.012), band(z, -0.06, 0.01)) : kind === 'heels' ? -0.044 - 0.014 * sstep(0.02, 0.1, z)
    : kind === 'loafers' ? -0.03 - 0.006 * sstep(0.04, 0.1, z) : -0.026 - 0.01 * sstep(0.04, 0.1, z)
  const field = LOW.includes(kind) ? new OnBone(cutNode(node, (x, y, z) => { lp(x, y, z, q); return q[1] - cutH(q[2] / m) }), fb) : new OnBone(node, fb)
  const a = c.F.p(fb, 0, -0.08, -0.08), bb = c.F.p(fb, 0, 0.3, 0.24)
  return { lo: [Math.min(a[0], bb[0]) - 0.08, 0, Math.min(a[2], bb[2]) - 0.08], hi: [Math.max(a[0], bb[0]) + 0.08, Math.max(a[1], bb[1]) + (shaft && shaft > 0.12 ? 0.15 : 0.02), Math.max(a[2], bb[2]) + 0.08], field, mat: 'shoe', h: 0.006, layer: 5, shade: (x, y, z) => { lp(x, y, z, q); return q[1] < (sneak ? -0.052 : -0.058) ? soleCol : null } }
}
function cutNode(n: SdfNode, cut: Dist): SdfNode {
  const o = new SdfNode(n.prims); const ev = o.eval.bind(o)
  o.eval = (x, y, z) => Math.max(ev(x, y, z), cut(x, y, z))
  return o
}

/**
 * A flared, folded skirt as a loft of rings: it clears the hips (measured from the body field), flares to the hem and
 * falls in soft folds that deepen toward the hem. Weights: the waist rides the pelvis, the lower skirt follows each
 * thigh in part (the front of the left half with the left leg), so it swings with the stride.
 */
export function skirt(c: Ctx, o: { top: number; hem: number; flare: number; folds: number; depth: number }) {
  const RING = 72, ROWS = 30, b = c.b, y0 = b.legLen + o.top, y1 = o.hem
  const body = c.body, prof: number[][] = []
  // the body's radius at each height and angle, swept downward as a running maximum so the skirt hangs from the hips
  const run = new Array(RING).fill(0)
  for (let j = 0; j <= ROWS; j++) {
    const t = j / ROWS, y = y0 + (y1 - y0) * t, row: number[] = []
    body.prepare(0, y, 0, 0.3)
    for (let i = 0; i < RING; i++) {
      const a = (i / RING) * Math.PI * 2, dx = Math.sin(a), dz = Math.cos(a)
      let rr = 0.02
      if (y > b.legLen - b.L1 * 0.55) { for (let r = 0.3; r > 0.02; r -= 0.004) if (body.eval(dx * r, y, dz * r) < 0) { rr = r; break } }
      run[i] = Math.max(run[i], rr); row.push(run[i])
    }
    prof.push(row)
  }
  const P: number[] = [], SI: number[] = [], SW: number[] = [], TIP: number[] = [], idx: number[] = []
  const bone = (n: string) => c.sk.bones.findIndex((x) => x.name === n)
  const pel = bone('pelvis'), thl = bone('thigh_l'), thr = bone('thigh_r')
  for (let j = 0; j <= ROWS; j++) {
    const t = j / ROWS, y = y0 + (y1 - y0) * t, drop = y0 - y
    for (let i = 0; i <= RING; i++) {
      const a = (i / RING) * Math.PI * 2, ii = i % RING
      const fold = Math.sin(a * o.folds + Math.sin(a * 3) * 0.8) * (0.0015 + o.depth * t ** 1.3) + Math.sin(a * o.folds * 2 + 1) * 0.001 * (1 - t)
      const r = prof[j][ii] + 0.009 + o.flare * Math.max(0, drop - 0.06) ** 1.1 + fold
      const x = Math.sin(a) * r, z = Math.cos(a) * r, hemY = y + (j === ROWS ? Math.sin(a * 5) * 0.004 : 0)
      P.push(x, hemY, z)
      const k = 0.6 * sstep(0.08, 0.6, drop / (y0 - y1)) , side = Math.max(-1, Math.min(1, x / Math.max(0.05, r) * 1.6))
      const wl = k * (0.5 - 0.5 * side), wr = k * (0.5 + 0.5 * side)
      SI.push(pel, thl, thr, 0); SW.push(1 - wl - wr, wl, wr, 0)
      TIP.push(t, (i / RING))
      if (i < RING && j < ROWS) { const A = j * (RING + 1) + i, B = A + RING + 1; idx.push(A, B, A + 1, B, B + 1, A + 1) }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4)); g.setAttribute('aTip', new THREE.Float32BufferAttribute(TIP, 2))
  g.setIndex(idx); g.computeVertexNormals()
  // rest normal = outward, kept for the triplanar print
  return { geo: g, covers: (x: number, y: number, z: number) => y < y0 - 0.02 && y > y1 + 0.1 && Math.hypot(x, z) < prof[Math.min(ROWS, Math.max(0, Math.round((y0 - y) / (y0 - y1) * ROWS)))][0] + 0.05, topR: prof[0] }
}

/** a band round the body at a height (waist ribbon, belt): its own small loft, rigid on one bone */
export function band(c: Ctx, y: number, h: number, out: number, bone: string, bow: boolean) {
  const RING = 64, body = c.body, P: number[] = [], idx: number[] = []
  body.prepare(0, y, 0, 0.3)
  const rad: number[] = []
  for (let i = 0; i < RING; i++) { const a = (i / RING) * Math.PI * 2; let rr = 0.05; for (let r = 0.3; r > 0.02; r -= 0.002) if (body.eval(Math.sin(a) * r, y, Math.cos(a) * r) < 0) { rr = r; break } rad.push(rr) }
  const rows = [[-h / 2, out * 0.7], [-h / 2 + 0.002, out], [h / 2 - 0.002, out], [h / 2, out * 0.7]]
  rows.forEach(([dy, o], j) => { for (let i = 0; i <= RING; i++) { const a = (i / RING) * Math.PI * 2, r = rad[i % RING] + o; P.push(Math.sin(a) * r, y + dy, Math.cos(a) * r); if (j < rows.length - 1 && i < RING) { const A = j * (RING + 1) + i, B = A + RING + 1; idx.push(A, A + 1, B, B, A + 1, B + 1) } } })
  const parts: THREE.BufferGeometry[] = []
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(idx); g.computeVertexNormals(); parts.push(g)
  if (bow) { // a bow at the back: two loops and two tails
    const back = rad[RING / 2] + out, cz = -back - 0.006
    for (const s of [-1, 1]) {
      const loop = new THREE.TorusGeometry(0.022, 0.0055, 8, 20); loop.scale(1, 0.62, 0.45); loop.rotateZ(s * 0.25); loop.translate(s * 0.024, y + 0.002, cz); parts.push(loop)
      const tail = new THREE.BoxGeometry(0.016, 0.11, 0.003, 1, 6, 1); const tp = tail.attributes.position
      for (let i = 0; i < tp.count; i++) { const ty = tp.getY(i); tp.setX(i, tp.getX(i) + s * (0.012 - ty * 0.18) ); tp.setZ(i, tp.getZ(i) + Math.sin(ty * 30) * 0.003) }
      tail.translate(0, y - 0.055, cz - 0.002); tail.computeVertexNormals(); parts.push(tail)
    }
    const knot = new THREE.SphereGeometry(0.009, 10, 8); knot.scale(1, 0.85, 0.6); knot.translate(0, y, cz); parts.push(knot)
  }
  return { parts, bone }
}

/**
 * A strap lying on the clothes: the body pushed out by `ease`, kept inside a band `w` wide. The band is a slab whose
 * centre line runs through the spine frame's x-y plane at angle `a` (0 = upright) through x = `c`; on the front (z > 0)
 * and back (z < 0) it may follow different lines (braces cross at the back), and it stays on the torso between y0 and y1.
 */
export function strap(c: Ctx, mat: string, o: { front: [number, number]; back: [number, number]; w: number; ease: number; y0: number; y1: number }): Piece {
  const lp = c.F.local('spine_03'), q = [0, 0, 0]
  const slab = (x: number, y: number, [a, cx]: [number, number]) => Math.abs((x - cx) * Math.cos(a) - (y - 0.3) * Math.sin(a)) - o.w / 2
  const region: Dist = (x, y, z) => {
    lp(x, y, z, q)
    const on = q[2] >= 0 ? slab(q[0], q[1], o.front) : slab(q[0], q[1], o.back)
    return Math.max(on, Math.hypot(q[0], q[2] * 1.2) - 0.25, o.y0 - q[1], q[1] - o.y1)
  }
  const t = c.F.p('spine_03', 0, 0, 0) // a narrow band needs a finer grid, but only round the torso
  return { field: new Fitted(c.body, () => o.ease, region, null, o.ease, 0.014), mat, layer: 5, h: 0.0078, lo: [t[0] - 0.3, t[1] + o.y0 - 0.05, t[2] - 0.22], hi: [t[0] + 0.3, t[1] + o.y1 + 0.05, t[2] + 0.22] }
}
