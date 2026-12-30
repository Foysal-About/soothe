import * as THREE from 'three'
import type { AvatarFrame, Rig } from '../rig'
import { swimPose } from '../swim'
import { walkPose } from '../../three/walk'
import { height } from '../../three/terrain'
import { MOTION, type CharacterConfig, type Motion } from './config'
import type { Face } from './face'
import { makeHair, type Hair } from './hair'
import { makeMaterials } from './materials'
import { bareSkin, dress } from './outfit'
import { buildSkeleton, type Skeleton } from './skeleton'

const rad = Math.PI / 180, U = 0.0118, UP = new THREE.Vector3(0, 1, 0)
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const lerp = (a: number, b: number, k: number) => a + (b - a) * k
const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt))
const sstep = (e0: number, e1: number, x: number) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t) }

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
  readonly human = true
  terrain = true
  readonly sk: Skeleton
  /** the materials this rig owns (disposed with it; shared textures are not) */
  protected own: THREE.Material[]
  private hair: Hair
  private pivot: THREE.Group | null = null
  // smoothed state
  private tuck = 0; private squat = 0; private emoteK = 0; private emoteN = ''
  protected gripW = 0; protected handW = 0
  private lastHand = new THREE.Vector3(); private lastSide: 'l' | 'r' = 'r'
  private look = { yaw: 0, pitch: 0 }; private sac = [0, 0]; private sacT = 1
  private sway = { x: 0, vx: 0, z: 0, vz: 0 }
  private clock = Math.random() * 20; private shiftT = 4; private shift = 0; private shiftTgt = 0
  private tmpV = new THREE.Vector3(); private tmpV2 = new THREE.Vector3(); private tmpV3 = new THREE.Vector3(); private tmpQ = new THREE.Quaternion(); private tmpQ2 = new THREE.Quaternion(); private tmpQ3 = new THREE.Quaternion()
  private tmpE = new THREE.Euler(); private tmpQ4 = new THREE.Quaternion()
  private mo: Motion; private seed = Math.random() * 10
  // secondary motion: the upper body is carried by the pelvis, not bolted to it. Springs (angle, velocity) for the torso's
  // follow-through, an inertial nod at each footfall, and the lean into a start or back against a stop (with a small rock as it settles)
  private tor = { x: 0, vx: 0, y: 0, vy: 0, z: 0, vz: 0 }; private nod = { x: 0, v: 0 }; private rock = { x: 0, v: 0 }
  private lastHipY = NaN; private lastSpeed = 0; private accF = 0
  private grade = 0 // the slope along the heading (rise over run), smoothed: lean into a climb, sit back going down
  private prevYaw = 0; private turnRate = 0; private pivW = 0; private pivPhase = 0
  // stopping: both feet planted where they were, then stepped in under the hips one at a time (they used to glide there)
  private settle: { t: number; order: number[]; from: THREE.Vector3[]; go: (boolean | null)[] } | null = null; private setW = 0; private prevW = 0
  private lastFoot = [new THREE.Vector3(), new THREE.Vector3()]; private footT = [new THREE.Vector3(), new THREE.Vector3()]
  private armS = [0, 0]; private armV = [0, 0]; private elS = [0, 0]; private elV = [0, 0] // arm swing and elbow springs (degrees)
  private pegW = 0; private pegAt = [new THREE.Vector3(), new THREE.Vector3()]
  private ikS = new THREE.Vector3(); private ikT = new THREE.Vector3(); private ikP = new THREE.Vector3(); private ikE = new THREE.Vector3(); private ikD = new THREE.Vector3()

  /** `kit`: a body built elsewhere on the same joint tree (Red); without it the rounded parts of this folder are used */
  constructor(cfg: CharacterConfig, kit?: { sk: Skeleton; hair: Hair; own: THREE.Material[] }) {
    this.mo = { ...MOTION, ...cfg.motion }
    if (kit) { this.sk = kit.sk; this.hair = kit.hair; this.own = kit.own } else {
      const mats = makeMaterials(cfg); this.own = Object.values(mats)
      this.sk = buildSkeleton(cfg, mats, bareSkin(cfg))
      dress(this.sk, cfg, mats)
      this.hair = makeHair(cfg, this.sk.face as Face, mats)
    }
    this.armRest = [...this.sk.upper, ...this.sk.lower, ...this.sk.hand].map((b) => [b, b.quaternion.clone()] as const)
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
    this.sk.body.rotation.order = 'YXZ' // pelvis turn outermost: the hip joints move as walk.ts assumes (hipZ)
    this.root.updateMatrixWorld(true)
  }

  handWorld(out: THREE.Vector3) { this.sk.hand[1].getWorldPosition(out); return out.y += 0.03, out }

  /** the arm bones' rest rotations: the emote, grip and hand-hold overlays turn these bones freely (twist included),
   *  but the base pose only writes some axes, so each frame starts from rest or an old twist would stay after the emote */
  private armRest: (readonly [THREE.Object3D, THREE.Quaternion])[] = []
  apply(f: AvatarFrame) {
    for (const [b, q] of this.armRest) b.quaternion.copy(q)
    const { p, walkW: w, phase } = f, sk = this.sk, d = sk.dim, dt = clamp(f.dt ?? 1 / 60, 0.001, 0.1), post = f.post ?? 'stand', M = this.mo
    this.clock += dt
    const r = this.root, sw = f.swim, ba = p.breathAmt
    const root = this.terrain ? { x: r.position.x, y: r.position.y, z: r.position.z, yaw: r.rotation.y, scale: 1 } : null
    const hipX: [number, number] = [sk.thigh[0].position.x, sk.thigh[1].position.x]
    // turning on the spot: short steps round on the body's own clock (the planted feet used to spin with the body)
    const yawNow = r.rotation.y, yr = Math.atan2(Math.sin(yawNow - this.prevYaw), Math.cos(yawNow - this.prevYaw)) / dt; this.prevYaw = yawNow
    this.turnRate = damp(this.turnRate, Math.min(8, Math.abs(yr)), 10, dt)
    const canStep = post === 'stand' && sw < 0.05 && !f.jump && (f.fly ?? 0) < 0.05 && !f.grips && !(f.hang ?? 0)
    this.pivW = damp(this.pivW, canStep ? sstep(0.9, 2.4, this.turnRate) * (1 - sstep(0.2, 0.6, f.speed)) : 0, 8, dt)
    if (this.pivW > 0.01) this.pivPhase += 2 * Math.PI * (0.85 + 0.08 * this.turnRate) * dt
    const pw = this.pivW * (1 - w)
    // ---- legs: gait (foot-planted, on the real terrain, solved from hip joints that turn with the stride), swim, jump
    const wk = w > 0.001 ? walkPose(f, d.L1, d.L2, hipX, root, 0.16 * M.twist, d.ankle, true) : null
    const pk = pw > 0.01 ? walkPose({ phase: this.pivPhase, run: 0, speed: 0.2 }, d.L1, d.L2, hipX, root, 0, d.ankle) : null // old rule on purpose: short shuffling steps, its own clock
    const hips = [p.hipL, p.hipR], knees = [p.kneeL, p.kneeR], toe = [-(p.hipL + p.kneeL) * 0.85, -(p.hipR + p.kneeR) * 0.85], gy = [0, 0]
    if (pk) for (let i = 0; i < 2; i++) { hips[i] = lerp(hips[i], pk.legs[i].hip, pw); knees[i] = lerp(knees[i], pk.legs[i].knee, pw); toe[i] = lerp(toe[i], pk.legs[i].footPitch, pw); gy[i] = pk.ground[i] * pw }
    if (wk) for (let i = 0; i < 2; i++) { hips[i] = lerp(hips[i], wk.legs[i].hip, w); knees[i] = lerp(knees[i], wk.legs[i].knee, w); toe[i] = lerp(toe[i], wk.legs[i].footPitch, w); gy[i] = lerp(gy[i], wk.ground[i], w) }
    const sp = sw > 0.001 ? swimPose(f.swimCycle, f.swimSpeed, d.L1 + d.L2) : null
    if (sp) for (let i = 0; i < 2; i++) { hips[i] = lerp(hips[i], sp.legs[i].hip, sw); knees[i] = lerp(knees[i], sp.legs[i].knee, sw); toe[i] = lerp(toe[i], sp.legs[i].foot, sw) }
    const j = f.jump, ground = (1 - sw) * (post === 'stand' ? 1 : 0)
    this.tuck = damp(this.tuck, j?.air ? 1 : 0, j?.air ? 16 : 9, dt)
    this.squat = damp(this.squat, j && !j.air ? clamp(j.land / 0.22, 0, 1) : 0, 20, dt)
    const tk = this.tuck * ground, sq = this.squat * ground
    if (tk > 0.01) for (let i = 0; i < 2; i++) { hips[i] = lerp(hips[i], -30 - 10 * i, tk); knees[i] = lerp(knees[i], 62 - 18 * i, tk); toe[i] = lerp(toe[i], 25, tk) }
    if (sq > 0.01) for (let i = 0; i < 2; i++) { hips[i] = lerp(hips[i], -52, sq); knees[i] = lerp(knees[i], 98, sq); toe[i] = lerp(toe[i], 10, sq) }
    const drop = (h: number, k: number) => d.L1 * Math.cos(h * rad) + (d.L2 - d.ankle) * Math.cos((h + k) * rad) + d.ankle // hip to sole, the foot flat under the ankle
    let hipY = Math.max(drop(hips[0], knees[0]) + gy[0], drop(hips[1], knees[1]) + gy[1]) + p.lift * U + (wk ? wk.air * w : 0)
    if (sp) hipY = lerp(hipY, sp.hipY, sw)
    // ---- stopping
    const yawR = r.rotation.y, cy = Math.cos(yawR), syw = Math.sin(yawR), gAt = (x: number, z: number) => this.terrain ? height(x, z) : r.position.y
    const still = canStep && pw < 0.05 && !f.emote?.n.match(/^(dance|sway)$/)
    if (!still || w > 0.9) this.settle = null
    else if (!this.settle && this.prevW > 0.85 && w <= 0.85) { // the walk is fading out: plant the feet; the one in the air (or the farther one) steps first
      const rest = [0, 1].map((i) => this.restFoot(hipX[i], cy, syw, gAt, this.tmpV2.clone()))
      const lift = this.lastFoot.map((v, i) => v.y - rest[i].y), far = this.lastFoot.map((v, i) => Math.hypot(v.x - rest[i].x, v.z - rest[i].z))
      const first = lift[0] > 0.02 || lift[1] > 0.02 ? (lift[0] > lift[1] ? 0 : 1) : far[0] > far[1] ? 0 : 1
      this.settle = { t: 0, order: [first, 1 - first], from: this.lastFoot.map((v, i) => new THREE.Vector3(v.x, Math.max(v.y, rest[i].y), v.z)), go: [null, null] }
      this.setW = 1 // at once: the targets are exactly where the feet were last frame, and a slow ramp let the fading walk drag them
    }
    this.prevW = w
    this.setW = damp(this.setW, this.settle ? 1 : 0, this.settle ? 30 : 12, dt)
    if (this.settle) {
      const st = this.settle, STEP = 0.3; st.t += dt
      for (let n = 0; n < 2; n++) {
        const i = st.order[n], rest = this.restFoot(hipX[i], cy, syw, gAt, this.tmpV2), from = st.from[i], T = this.footT[i]
        const t0 = n === 0 ? 0.04 : 0.04 + STEP * 0.85
        if (st.go[i] === null && st.t >= t0) st.go[i] = Math.hypot(from.x - rest.x, from.z - rest.z) > 0.07 || from.y - rest.y > 0.02 // decided once, at its turn
        const far = !!st.go[i], e = far ? clamp((st.t - t0) / STEP, 0, 1) : 0, k = e * e * (3 - 2 * e) // a foot that need not step stays planted
        T.lerpVectors(from, rest, k); T.y += far ? 0.06 * Math.sqrt(Math.sin(Math.PI * e)) : 0 // up first, across, then down: no skimming
      }
    }
    if (this.setW > 0.01 && this.settle) for (let i = 0; i < 2; i++) { // the pelvis sits low enough for both planted feet to be reached
      const T = this.footT[i], hx = r.position.x + hipX[i] * cy, hz = r.position.z - hipX[i] * syw, reach = 0.99 * (d.L1 + d.L2 - d.ankle)
      const cap = T.y - r.position.y + Math.sqrt(Math.max(0.01, reach * reach - (T.x - hx) ** 2 - (T.z - hz) ** 2))
      hipY = Math.min(hipY, cap) // in full at once: it only ever binds when a planted foot is out of reach, and a part-lowered pelvis dragged that foot
    }
    // ---- the pelvis: turns with the leading leg, tilts and shifts over the planted foot, and shifts its weight while idle
    this.shiftT -= dt; if (this.shiftT < 0) { this.shiftTgt = Math.random() < 0.5 ? -1 : 1; this.shiftT = 3 + Math.random() * 4 }
    this.shift = damp(this.shift, this.shiftTgt * (1 - w) * ground, 1.4, dt)
    const sway = wk ? wk.sway * w : 0, twist = wk ? wk.twist * w : 0, yawP = wk ? wk.yaw * w : 0, idle = f.idleBreath
    const list = sway * 0.06 * M.list, bx = -sway * 0.03 * M.list + this.shift * 0.012
    const pitch = sp ? sp.pitch * rad * sw : 0, roll = sp ? sp.roll * sw : 0
    sk.body.position.set(bx, hipY, 0)
    sk.body.rotation.set(pitch, yawP, list + f.turnLean + roll + this.shift * 0.025)
    // the legs hang from the pelvis but are placed in a level frame: its turn, tilt and sideways shift no longer drag the planted
    // feet across the ground. The feet track a little inside hip width (a person walks on two close lines, not two rails) and the
    // swinging foot passes a touch wide of the planted one.
    const bq = sk.body.quaternion, inv = this.tmpQ4.copy(bq).invert(), keep = this.tmpQ2.setFromEuler(this.tmpE.set(pitch, 0, roll, 'YXZ'))
    const walking = Math.max(w, pw) * ground
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? -1 : 1, hj = this.tmpV.set(hipX[i], 0, 0).applyQuaternion(bq)
      const wide = wk ? clamp((wk.legs[i].y - 0.036) / 0.04, 0, 1) * w : 0 // only once the foot is really up: a planted heel lifts up to 3.5 cm
      const fx = lerp(hipX[i], s * (M.step + 0.03 * wide), walking)
      const reach = Math.max(0.25, d.L1 + (d.L2 - d.ankle) * Math.cos(knees[i] * rad)) // hip to ankle along the leg's own plane
      const lat = Math.asin(clamp((fx - bx - hj.x) / reach, -0.5, 0.5))
      this.tmpQ.setFromEuler(this.tmpE.set(hips[i] * rad, 0, lat, 'XYZ'))
      sk.thigh[i].quaternion.copy(inv).multiply(keep).multiply(this.tmpQ)
      sk.calf[i].rotation.set(knees[i] * rad, 0, 0); sk.foot[i].rotation.set(toe[i] * rad, 0, 0)
    }
    // ---- torso: shoulders turn against the hips and level out against the pelvis tilt
    const torsoY = -yawP * 1.6 - twist * 0.02 + Math.sin(this.clock * 0.5) * 0.02 * (1 - w) * (post === 'stand' ? 1 : 0)
    const runK = wk ? wk.run : f.run // the pace the speed really asks for (a jog at 3 m/s even with the brisk key)
    const gr = this.terrain && w > 0.01 ? clamp((height(r.position.x + syw * 0.6, r.position.z + cy * 0.6) - height(r.position.x - syw * 0.6, r.position.z - cy * 0.6)) / 1.2, -0.6, 0.6) : 0
    this.grade = damp(this.grade, gr * w * ground, 5, dt)
    const tX = ((p.torso + w * (1.5 + 9 * runK * runK + M.lean) + f.speedLean * 7 - ba * 4 + sq * 12 + this.grade * 22) * (1 - sw)) * rad
    // footfall: the pelvis drops at each step and the chest's inertia carries on a moment (a soft nod forward, then back)
    const hipVy = Number.isFinite(this.lastHipY) ? clamp((hipY - this.lastHipY) / dt, -2, 2) : 0; this.lastHipY = hipY
    // speeding up leans into it, slowing down sits back against it; the spring lets it rock once and settle
    const acc = clamp((f.speed - this.lastSpeed) / dt, -10, 10); this.lastSpeed = f.speed; this.accF = damp(this.accF, acc, 10, dt)
    const nodT = clamp(-hipVy * 0.09, -0.05, 0.05) * walking, rockT = clamp(this.accF * 0.035, -0.16, 0.12) * ground * (1 - sw)
    const T = this.tor, n2 = Math.ceil(dt / 0.008), h2 = dt / n2
    const spr = (x: number, v: number, to: number, om: number, z: number) => { const a = om * om * (to - x) - 2 * z * om * v; v += a * h2; return [x + v * h2, v] }
    for (let q = 0; q < n2; q++) {
      ;[T.x, T.vx] = spr(T.x, T.vx, tX, 18, 0.65); [T.y, T.vy] = spr(T.y, T.vy, torsoY, 16, 0.6); [T.z, T.vz] = spr(T.z, T.vz, -list * 0.75, 16, 0.6)
      ;[this.nod.x, this.nod.v] = spr(this.nod.x, this.nod.v, nodT, 20, 0.45); [this.rock.x, this.rock.v] = spr(this.rock.x, this.rock.v, rockT, 7, 0.5)
    }
    // no two steps alike: a little drift in the shoulders' turn and roll while walking
    const nz = (a: number, b: number) => Math.sin(this.clock * a + this.seed * b)
    sk.torso.rotation.x = T.x + this.nod.x + this.rock.x
    sk.torso.rotation.y = T.y + (nz(1.3, 1) + nz(2.1, 3)) * 0.006 * walking
    sk.torso.rotation.z = T.z + (nz(1.7, 5) + nz(0.9, 7)) * 0.005 * walking
    sk.torso.scale.set(1 + 0.01 * idle + 0.05 * ba, 1 + 0.016 * idle + 0.08 * ba, 1 + 0.01 * idle + 0.05 * ba)
    // ---- arms: they hang from the shoulders like pendulums, following the stride a beat late and settling softly, never locked
    // to the legs; each person swings a little differently, one arm a touch more than the other, and the swing drifts slowly
    const drift = Math.sin(this.clock * 0.37 + this.seed) * 0.5 + Math.sin(this.clock * 0.61 + this.seed * 2) * 0.5
    const om = 20 / M.bounce, ka = om * om, ca = 2 * 0.68 * om, // about 20° behind the legs at a walk, 34° at a run
       ke = ka * 1.6, ce = ca * 1.26, n = Math.ceil(dt / 0.008), h = dt / n
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? -1 : 1, amp = M.arm * (1 + s * M.asym) * (1 + 0.06 * drift)
      const aT = wk ? wk.arm[i] * 1.1 * w * amp : 0, eT = wk ? (wk.elbow[i] + M.elbow) * w : 0
      for (let q = 0; q < n; q++) {
        this.armV[i] += (ka * (aT - this.armS[i]) - ca * this.armV[i]) * h; this.armS[i] += this.armV[i] * h
        this.elV[i] += (ke * (eT - this.elS[i]) - ce * this.elV[i]) * h; this.elS[i] += this.elV[i] * h
      }
      const shv = i === 0 ? p.shL : p.shR, elv = i === 0 ? p.elL : p.elR
      const sx = shv + this.armS[i] - ba * 10 + (j?.air ? -34 * this.tuck : 0) + (this.squat > 0.01 ? -18 * this.squat : 0)
      const ez = s * (0.11 + 0.04 * idle) * (Math.abs(shv) < 60 ? 1 : 0.25) - s * Math.max(0, -this.armS[i]) * 0.0018, ex = elv + this.elS[i] - 6 * this.tuck // a forward swing comes in a little toward the body
      sk.upper[i].rotation.x = (sp ? lerp(sx, sp.arm[i], sw) : sx) * rad
      sk.upper[i].rotation.z = sp ? lerp(ez, s * sp.armOut[i], sw) : ez
      sk.lower[i].rotation.x = (sp ? lerp(ex, sp.elbow[i], sw) : ex) * rad
      sk.hand[i].rotateX(clamp(-this.armV[i] * 0.0009, -0.22, 0.22) * walking * (1 - sw)) // the wrist trails the swing, loose
    }
    // ---- head and gaze: the head holds its heading while the shoulders turn beneath it
    const net = yawP + torsoY
    this.look.yaw = damp(this.look.yaw, f.lookYaw + p.lookX * 0.4, 6, dt); this.look.pitch = damp(this.look.pitch, f.lookPitch + p.lookY * -0.2, 6, dt)
    sk.neck.rotation.set(this.look.pitch * 0.4, this.look.yaw * 0.4 - net * 0.5, Math.sin(phase + 1.1) * 0.02 * w - list * 0.25) // the neck takes out what is left of the pelvis tilt: the head stays level
    sk.head.rotation.set((-(p.torso + w * 5 + sq * 12) * 0.4 * (1 - sw) + p.lookY * -12 + (sp ? sp.headPitch * sw : 0)) * rad * 0.8 + this.look.pitch * 0.6 + Math.sin(phase * 2) * 0.02 * w + Math.sin(this.clock * 0.7) * 0.012 - this.grade * 0.23, // eyes stay on the path on a slope
      this.look.yaw * 0.6 - net * 0.4, Math.sin(this.clock * 0.43) * 0.012)
    sk.head.rotation.x -= 0.55 * (this.nod.x + this.rock.x) // the head stays level while the chest nods and rocks
    // ---- face: blink, happy squint (arc > 0), peaceful closed eyes (arc < 0), smile, gaze with tiny saccades
    this.sacT -= dt; if (this.sacT < 0) { this.sac = [(Math.random() - 0.5) * 0.12, (Math.random() - 0.5) * 0.08]; this.sacT = 0.7 + Math.random() * 2.6 }
    const closed = p.arc < 0 ? clamp(-p.arc, 0, 1) : 0, happy = p.arc > 0 ? clamp(p.arc, 0, 1) : 0
    const open = clamp(p.open, 0, 1) * (1 - f.blink) * (1 - closed) * (1 - 0.35 * happy)
    sk.face.update(open, happy, p.smile, p.mouth, p.blush, clamp(this.look.yaw * 0.5 + this.sac[0], -0.38, 0.38), clamp(this.look.pitch * 0.4 + this.sac[1] - p.lookY * 0.15, -0.3, 0.3), clamp(p.head * 0.02 + happy * 0.4, -1, 1))
    // ---- hair swings with the body: it lifts back when moving, trails turns and settles
    if (this.pivot) {
      const s = this.sway, tx = -clamp(f.speed / 3.2, 0, 1) * 0.28 - (p.torso + sq * 12) * 0.006 + (f.fly ?? 0) * 0.5 - this.tuck * 0.18 - this.nod.x * 2.5 + this.rock.x * 1.5, tz = -f.turnLean * 2.2 + Math.sin(phase * 2) * 0.03 * w
      const k = 38, c = 7.5, n = Math.ceil(dt / 0.01), h = dt / n // small steps: one long frame must not blow the spring up
      for (let i = 0; i < n; i++) { s.vx += (k * (tx - s.x) - c * s.vx) * h; s.x += s.vx * h; s.vz += (k * (tz - s.z) - c * s.vz) * h; s.z += s.vz * h }
      this.pivot.rotation.set(s.x + Math.sin(phase * 2) * 0.05 * w - this.look.pitch * 0.4, 0, s.z)
    }
    // ---- dancing: hips swing, shoulders roll
    const em = f.emote
    if (em?.n === 'dance') { const e = clamp(Math.min(em.t / 0.4, (em.d - em.t) / 0.4), 0, 1), q = em.t * 5.2; sk.body.rotation.z += Math.sin(q) * 0.09 * e; sk.body.rotation.y += Math.sin(q * 0.5) * 0.25 * e; sk.torso.rotation.y += -Math.sin(q * 0.5) * 0.3 * e; sk.torso.rotation.z += Math.sin(q + 0.8) * 0.05 * e }
    this.root.updateMatrixWorld(true)
    if (this.setW > 0.01 && this.settle) for (let i = 0; i < 2; i++) this.legIk(i, this.footT[i], this.setW, yawR)
    this.overlays(f, dt, post)
    this.root.updateMatrixWorld(true)
    sk.head.getWorldPosition(this.headWorld); this.headWorld.y += 0.14
    sk.foot.forEach((ft, i) => ft.getWorldPosition(this.lastFoot[i]))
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
  /** where a standing foot's ankle rests: under its hip, on the ground */
  private restFoot(hx: number, cy: number, sy: number, gAt: (x: number, z: number) => number, out: THREE.Vector3) {
    const x = this.root.position.x + hx * cy, z = this.root.position.z - hx * sy
    return out.set(x, gAt(x, z) + this.sk.dim.ankle, z)
  }
  /** two-bone leg IK to a world ankle point, the knee bending forward, the foot flat and pointing ahead */
  private legIk(i: number, T: THREE.Vector3, w: number, yaw: number) {
    const sd = i === 0 ? 'l' : 'r', B = this.sk.byName, th = B.get(`thigh_${sd}`)!, ca = B.get(`calf_${sd}`)!, ft = B.get(`foot_${sd}`)!
    const S = this.ikS.copy(th.getWorldPosition(this.tmpV)), l1 = this.sk.dim.L1, l2 = this.sk.dim.L2 - this.sk.dim.ankle, to = this.ikT.copy(T).sub(S)
    let dd = to.length(); if (dd < 1e-3) return
    to.multiplyScalar(1 / dd); dd = Math.min(dd, (l1 + l2) * 0.999)
    const a = (l1 * l1 - l2 * l2 + dd * dd) / (2 * dd), h = Math.sqrt(Math.max(0, l1 * l1 - a * a))
    const pole = this.ikP.set(Math.sin(yaw), 0, Math.cos(yaw)), pv = pole.addScaledVector(to, -pole.dot(to)).normalize()
    const knee = this.ikE.copy(S).addScaledVector(to, a).addScaledVector(pv, h)
    this.aim(`thigh_${sd}`, `calf_${sd}`, this.ikD.copy(knee).sub(S), w)
    this.aim(`calf_${sd}`, `foot_${sd}`, this.ikD.copy(T).sub(ca.getWorldPosition(this.tmpV2)), w)
    const flat = this.tmpQ.setFromAxisAngle(UP, yaw), pq = ft.parent!.getWorldQuaternion(this.tmpQ2).invert()
    ft.quaternion.slerp(pq.multiply(flat), w); ft.updateMatrixWorld(true)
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
    // both feet on two points (a motorcycle's footpegs, or one foot put down at a stop)
    this.pegW = damp(this.pegW, f.pegs ? 1 : 0, 9, dt)
    if (f.pegs) { this.pegAt[0].copy(f.pegs[0]); this.pegAt[1].copy(f.pegs[1]) }
    if (this.pegW > 0.01) { // each foot to the nearer point, whatever side the rig calls left
      const hl = this.sk.byName.get('thigh_l')!.getWorldPosition(this.tmpV), sw = hl.distanceToSquared(this.pegAt[0]) > hl.distanceToSquared(this.pegAt[1])
      for (let i = 0; i < 2; i++) this.legIk(i, this.pegAt[sw ? 1 - i : i], this.pegW, yaw)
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
    new Set(this.own).forEach((m) => m.dispose())
    this.root.traverse((o) => { const g = (o as THREE.Mesh).geometry; if (g) g.dispose() }) // textures are shared and stay
  }
}
