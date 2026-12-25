import * as THREE from 'three'
import { Blink, ORDER, POSTURES, TRANSITION, applyEmote, clone, springPose, swimNow, zeroPose, type Pose, type Posture } from '../character/pose'
import { HILLS, POND, WORLD, edgeR, height, pondShore, slope, waterDepth, waterLevel } from './terrain'
import type { Solid } from './vegetation'
import type { AvatarFrame } from '../character/rig'
import { gait } from '../character/gait'
import { SPEED } from '../character/paces'
import type { Swing } from './swing'
import type { Boat, Ride } from './boat'
import type { Car } from './car'
import type { Bike } from './bike'
import type { Seated } from './vehicles/vehicle'
import { applySwingLegs } from '../character/pose'

type Task =
  | { k: 'walk'; x: number; z: number; r?: number }
  | { k: 'post'; p: Posture }
  | { k: 'emote'; n: string; d: number; fx?: () => void }
  | { k: 'wait'; d: number }
  | { k: 'face'; yaw: number }
  | { k: 'breath'; cycles: number }
  | { k: 'call'; fn: () => void }
  | { k: 'mount'; slot: number; ride: Ride }
  | { k: 'dismount'; slot: number; ride: Ride }

export interface Events {
  ripple?: (x: number, z: number, s?: number) => void
  splash?: (x: number, z: number) => void
  heart?: (p: THREE.Vector3) => void
  message?: (t: string) => void
  breath?: (phase: 'in' | 'hold' | 'out' | null, cycle: number) => void
  /** a foot lands: which one (0 left, 1 right), how hard (0 walk .. 1 run), and whether it is in water */
  step?: (side: number, power: number, wet: boolean) => void
}

export const MESSAGES = [
  "You don't have to figure everything out today.",
  "Take a little breath. You're doing okay.",
  "It's okay to slow down.",
  'Stay here for a moment.',
  'One small step is enough.',
  'Nothing is waiting for you right now.',
  'The grass is moving, and so is the water. You can move slowly too.',
  'You made it to this moment. That counts.',
]

/** m/s for a full-size body: a slow stroll, a normal walk, a brisk walk, a jog and a sprint (a small body scales them, `paceK`) */
export const SLOW = SPEED.slow, WALK = SPEED.walk, FAST = SPEED.brisk, JOG = SPEED.jog, SPRINT = SPEED.sprint
/** Momo's quick little legs answer the stick at once */
export const ACCEL = 9, DECEL = 12
/** a person's body gets going over a step or two (walk in 0.3 s, a sprint in about 1.2) and stops in a step: a snap to full
 *  speed read as mechanical, and a stop much quicker than a step leaves the legs no time to finish it */
const ACCEL_H = 4.8, DECEL_H = 5
const SPRINT_AFTER = 1.1 // seconds Shift is held on the keyboard before the jog opens into a sprint
/** the stick's push (0..1) to speed: a short flat stretch at each pace, so a thumb can hold a slow walk, a walk, a brisk walk or a
 *  jog without wobbling between them; the last few percent of the push is the sprint */
const STICK: [number, number][] = [[0.12, 0.5], [0.24, SLOW], [0.32, SLOW], [0.42, WALK], [0.52, WALK], [0.6, FAST], [0.72, FAST], [0.8, JOG], [0.92, JOG], [0.98, SPRINT]]
export function stickSpeed(m: number) {
  if (m <= STICK[0][0]) return 0
  for (let i = 1; i < STICK.length; i++) if (m <= STICK[i][0]) { const [a, va] = STICK[i - 1], [b, vb] = STICK[i]; return va + ((vb - va) * (m - a)) / (b - a) }
  return SPRINT
}
/** the pace value the gaits and step sounds use: 0 a walk, 0.5 a brisk walk, 1 a run */
const paceOf = (v: number) => v <= WALK ? 0 : v <= FAST ? (0.5 * (v - WALK)) / (FAST - WALK) : Math.min(1, 0.5 + (0.5 * (v - FAST)) / (JOG - FAST))
// jumping: take-off speed and gravity give about 0.6 s in the air and 2.5 m across at a run
const JUMP_V = 5.2, GRAVITY = 16, AIR_ACC = 3
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const rnd = (a: number, b: number) => a + Math.random() * (b - a)
const ease = (t: number) => t * t * (3 - 2 * t)
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))

/** movement intent: run = may run (Shift, a near-full stick push; a held Shift or a full push sprints), fast = a brisk walk (a firm
 *  push, Caps Lock), slow = a slow walk (Alt), kb = it comes from the keyboard. Without `run` the stick is capped at a brisk walk,
 *  without `run` or `fast` at a walk (Nightfall's exhaustion, hand in hand, pulling someone along) */
export interface Input { x: number; y: number; run: boolean; fast?: boolean; slow?: boolean; kb?: boolean; lift?: number }

// flight: cruise speed, how fast it speeds up / slows, climb rate, and the lowest and highest the body may fly
const FLY = 9, FLY_FAST = 36, FLY_ACC = 5, FLY_DEC = 3.5, CLIMB = 5, MIN_ALT = 0.8, MAX_ALT = 70, TREE_TOP = 14

export class Controller {
  pos = new THREE.Vector3(0, 0, 0)
  yaw = 0; faceYaw = 0
  speed = 0; run = 0
  posture: Posture = 'stand'
  pose: Pose = clone(POSTURES.stand)
  private tgt: Pose = clone(POSTURES.stand) // scratch: this frame's target pose
  vel: Pose = zeroPose()
  walkW = 0; phase = 0; t = 0
  private blink = new Blink(0.2)
  queue: Task[] = []; cur: Task | null = null; tt = 0
  emote: { n: string; t: number; d: number } | null = null
  ev: Events = {}
  solids: Solid[] = []; bigTrees: Solid[] = []
  /** places past the usual world edge where walking is allowed (the mountain trail) */
  inCorridor?: (x: number, z: number) => boolean
  /** ice underfoot (Glass Tarn): you glide, slow to start and slower to stop */
  ice?: (x: number, z: number) => boolean
  /** no wings here (the mountain is climbed on foot): flight is refused inside and pushed back at its edge */
  noFly?: (x: number, z: number) => boolean
  /** past the meadow's edge, may a flyer be here (over a pass or a place round the meadow, atlas.ts) */
  airOK?: (x: number, z: number) => boolean
  /** held by something else (a climbing wall, a rope): position and heading come from outside, nothing walks or falls */
  held: { x: number; y: number; z: number; yaw: number } | null = null
  breathAmt = 0; breathing = false; breathPhase: string | null = null
  quiet = false
  legLen = 0.472 // metres; set from the rig so strides match the ground speed
  /** speeds scale with the square root of leg length (the same Froude number, so a small body looks as unhurried): Momo ~0.72 */
  get paceK() { return Math.min(1, Math.max(0.6, Math.sqrt(this.legLen / 0.9))) }
  human = false // the rig walks like a person (Rig.human): same gait rule as the body, or the feet slide
  emoteSeq = 0
  moving = false; manual = false; inWater = false
  swing: Swing | null = null; boat: Boat | null = null; car: Car | null = null; bike: Bike | null = null; seat: { slot: number; ride: Ride } | null = null; tilt = 0
  get onSwing() { return !!this.seat && this.seat.ride === this.swing }
  get inBoat() { return !!this.seat && this.seat.ride === this.boat }
  get inCar() { return !!this.seat && this.seat.ride === this.car }
  get onBike() { return !!this.seat && this.seat.ride === this.bike }
  /** any other vehicle (helicopter, jeep, tractor, motorboat, train, balloon): the seat's ride if it is one */
  get inVehicle(): Seated | null { const r = this.seat?.ride as Partial<Seated> | undefined; return r && typeof r.kind === 'number' ? (r as Seated) : null }
  get onBench() { return !!this.seat && !this.onSwing && !this.inBoat && !this.inCar && !this.onBike && !this.inVehicle }
  private from = new THREE.Vector3(); private to = new THREE.Vector3(); private move = new THREE.Vector3()
  swimming = false; swimW = 0; swimCycle = 0; private swimSpeed = 0
  /** metres under the surface while swimming (dive with C, rise with Space) */
  dive = 0; private diveIn = 0
  private idle = 0; private idleLimit = 7; private msgAt = 18; private lastMsg = -1
  private lookYaw = 0; private lookPitch = 0; private prevYaw = 0; private turnLean = 0; private speedLean = 0
  private stuck = 0; private lastPos = new THREE.Vector3()
  butterflies: THREE.Vector3[] = []
  /** flight: none, a crouch and push-off, in the air, or coming down */
  flyPhase: 'none' | 'takeoff' | 'air' | 'landing' = 'none'
  flyW = 0; private vy = 0; private flyT = 0
  get flying() { return this.flyPhase !== 'none' }
  /** metres above the ground or water under us */
  get altitude() { return this.pos.y - Math.max(height(this.pos.x, this.pos.z), waterLevel(this.pos.x, this.pos.z)) }
  /** wings on or off: a crouch and push-off up, or a slow descent to a soft landing */
  toggleFlight() {
    if (this.flyPhase === 'none') {
      if (this.seat || this.swimming || this.held || this.cur?.k === 'mount' || this.cur?.k === 'dismount') return
      if (this.noFly?.(this.pos.x, this.pos.z)) { this.ev.message?.('The mountain is climbed on foot. Wings can wait for the meadow.'); return }
      this.cancel(); this.flyPhase = 'takeoff'; this.flyT = 0; this.posture = 'crouch'; this.emote = null
      this.vx *= 0.3; this.vz *= 0.3
      this.ev.message?.('Up is Space, down is C, hold Shift to fly faster. Press F whenever you want to land.')
    } else if (this.flyPhase === 'takeoff') { this.flyPhase = 'none'; this.posture = 'stand' }
    else this.flyPhase = this.flyPhase === 'air' ? 'landing' : 'air'
  }
  /** straight into the air with no crouch (taken up by the partner's hand) */
  liftOff() { this.cancel(); this.flyPhase = 'air'; this.flyT = 2; this.posture = 'stand'; this.emote = null; this.air = false; this.jvy = 0 }
  /** carried through the air by the partner's hand: the spot at their side, set every frame from outside (null when nobody tows us) */
  tow: { x: number; y: number; z: number; yaw: number } | null = null
  private towLast = new THREE.Vector3(); private towHas = false
  /** drop everything at once (a new world, a teleport) */
  endFlight() { this.tow = null; this.flyPhase = 'none'; this.flyW = 0; this.vy = 0; this.tilt = 0; this.air = false; this.jvy = 0 }
  /** in the air from a jump (not flying) */
  air = false; jvy = 0; airT = 0; landT = 0
  /** off the ground with a little spring; only on foot, standing, not swimming or seated. Set from outside: may the body jump here */
  canJump = true
  jump() {
    if (this.air || this.flying || this.seat || this.held || this.swimming || this.posture !== 'stand' || !this.canJump || this.cur?.k === 'mount' || this.cur?.k === 'dismount') return false
    this.cancel(); this.air = true; this.jvy = JUMP_V; this.airT = 0; return true
  }

  constructor() { this.pos.y = height(0, 0) }

  /* ---------------- commands ---------------- */
  cancel() { this.queue = []; this.cur = null; this.emote = null; if (this.breathing) this.stopBreath(); if (this.seat) this.leaveSeat() }
  private stopBreath() { this.breathing = false; this.breathPhase = null; this.ev.breath?.(null, 0) }

  private goTo(x: number, z: number, then: Task[] = []) { this.queue.push({ k: 'post', p: 'stand' }, { k: 'walk', x, z }, ...then) }

  pond() {
    this.cancel()
    const sh = pondShore(this.pos.x, this.pos.z)
    const sx = sh.x + sh.dx * 1.0, sz = sh.z + sh.dz * 1.0
    const face = Math.atan2(-sh.dx, -sh.dz)
    const ripple = () => this.ev.ripple?.(sh.x - sh.dx * 1.2, sh.z - sh.dz * 1.2, 1.2)
    this.goTo(sx, sz, [
      { k: 'face', yaw: face }, { k: 'post', p: 'sit' }, { k: 'wait', d: 1.2 },
      { k: 'emote', n: 'gaze', d: 3.4 },
      { k: 'emote', n: 'reach', d: 3.2, fx: () => { setTimeout(ripple, 1500); setTimeout(ripple, 2300) } },
      { k: 'emote', n: 'look', d: 4 },
      { k: 'call', fn: () => this.ev.message?.('Stay here for a moment.') },
      { k: 'emote', n: 'gaze', d: 8 },
    ])
  }

  treeRest() {
    this.cancel()
    const trees = this.bigTrees.length ? this.bigTrees : this.solids
    let best = trees[0], bd = 1e9
    for (const t of trees) { const d = Math.hypot(t.x - this.pos.x, t.z - this.pos.z); if (d < bd && Math.hypot(t.x, t.z) < WORLD.walk - 6) { bd = d; best = t } }
    if (!best) return
    const dx = this.pos.x - best.x, dz = this.pos.z - best.z, l = Math.hypot(dx, dz) || 1
    const sx = best.x + (dx / l) * (best.r + 1.1), sz = best.z + (dz / l) * (best.r + 1.1)
    this.goTo(sx, sz, [
      { k: 'face', yaw: Math.atan2(dx, dz) }, { k: 'post', p: 'sit' }, { k: 'wait', d: 1 }, { k: 'post', p: 'lie' },
      { k: 'call', fn: () => this.ev.message?.("It's okay to slow down.") },
      { k: 'emote', n: 'doze', d: rnd(16, 22) }, { k: 'post', p: 'sit' }, { k: 'emote', n: 'gaze', d: 4 },
    ])
  }

  hilltop() {
    this.cancel()
    let best = HILLS[0], bd = 1e9
    for (const h of HILLS) { const d = Math.hypot(h.x - this.pos.x, h.z - this.pos.z); if (d < bd) { bd = d; best = h } }
    this.goTo(best.x, best.z, [
      { k: 'face', yaw: Math.atan2(best.x - POND.x * 0.2, best.z + 40) }, { k: 'emote', n: 'gaze', d: 3 }, { k: 'emote', n: 'look', d: 6 },
      { k: 'call', fn: () => this.ev.message?.('One small step is enough.') }, { k: 'emote', n: 'gaze', d: 5 },
    ])
  }

  wave() {
    if (this.seat) { this.emote = { n: 'wave', t: 0, d: 2.6 }; this.emoteSeq++; return } // wave from the swing without getting off it
    this.cancel(); if (this.posture === 'lie') this.queue.push({ k: 'post', p: 'sit' }); this.queue.push({ k: 'emote', n: 'wave', d: 2.6 })
  }
  dance() { if (this.seat) return; this.cancel(); if (this.posture !== 'stand') this.queue.push({ k: 'post', p: 'stand' }); this.queue.push({ k: 'emote', n: 'dance', d: 7 }) }
  greet() { this.cancel(); this.queue.push({ k: 'wait', d: 0.4 }, { k: 'emote', n: 'wave', d: 2.8 }) }

  breathe() {
    if (this.breathing) { this.cancel(); this.queue.push({ k: 'emote', n: 'giggle', d: 0.1 }); return }
    this.cancel()
    this.queue.push({ k: 'post', p: 'sit' }, { k: 'wait', d: 0.8 }, { k: 'breath', cycles: 3 }, { k: 'emote', n: 'giggle', d: 1.4 })
    this.ev.message?.("Take a little breath. You're doing okay.")
  }

  /* ---- swing ---- */
  /** walk to the plank, then step up onto it */
  mountSwing(slot: number) {
    if (!this.swing || this.swimming) return
    this.cancel(); const p = this.swing.standPoint(slot, new THREE.Vector3())
    const a = this.swing.approachPoint(slot, new THREE.Vector3())
    this.queue.push({ k: 'post', p: 'stand' }, { k: 'walk', x: a.x, z: a.z, r: 0.5 }, { k: 'walk', x: p.x, z: p.z, r: 0.3 }, { k: 'mount', slot, ride: this.swing })
  }
  /** step off whatever we are sitting on (swing or boat) */
  leaveSeat() {
    if (!this.seat) return
    if (this.seat.ride === this.car && this.car!.speed > 2.5) return // no stepping out of a moving car
    if (this.seat.ride === this.bike && this.bike!.speed > 1.5) return
    { const v = this.inVehicle; if (v && !v.canLeave(this.seat.slot)) { this.ev.message?.(v.busyLine ?? 'Not yet.'); return } }
    const { slot, ride } = this.seat; this.seat = null; this.emote = null
    this.cur = { k: 'dismount', slot, ride }; this.start(this.cur)
  }

  /* ---- benches ---- */
  /** walk round to the front of the bench, then sit down on your side of it */
  sitBench(b: Ride & { approachPoint(slot: number, out: THREE.Vector3): THREE.Vector3 }, slot: number) {
    if (this.swimming) return
    this.cancel(); const p = b.standPoint(slot, new THREE.Vector3())
    if (this.pos.distanceTo(p) > 1.2) { const a = b.approachPoint(slot, new THREE.Vector3()); this.queue.push({ k: 'post', p: 'stand' }, { k: 'walk', x: a.x, z: a.z, r: 0.5 }) }
    this.queue.push({ k: 'post', p: 'stand' }, { k: 'walk', x: p.x, z: p.z, r: 0.25 }, { k: 'mount', slot, ride: b })
  }

  /* ---- boat ---- */
  /** close by (or swimming beside it): climb straight in; otherwise walk to the bank beside it first */
  boardBoat(slot: number) {
    const b = this.boat; if (!b) return
    this.cancel()
    if (this.swimming || b.distTo(this.pos.x, this.pos.z) < 3.4) { this.queue.push({ k: 'mount', slot, ride: b }); return }
    const p = b.standPoint(slot, new THREE.Vector3())
    this.queue.push({ k: 'post', p: 'stand' }, { k: 'walk', x: p.x, z: p.z, r: 0.5 }, { k: 'mount', slot, ride: b })
  }

  /* ---- car ---- */
  /** walk to the door and get in: the driver's seat is slot 0, the passenger's is slot 1 */
  boardCar(slot: number) {
    const c = this.car; if (!c || this.swimming) return
    this.cancel(); const p = c.standPoint(slot, new THREE.Vector3())
    this.queue.push({ k: 'post', p: 'stand' }, { k: 'walk', x: p.x, z: p.z, r: 0.45 }, { k: 'mount', slot, ride: c })
  }

  /** walk to a vehicle's door and climb in (close by: straight in) */
  boardVehicle(v: Seated, slot: number) {
    if (this.swimming && !(v as { drives?: boolean }).drives) return
    this.cancel()
    const p = v.standPoint(slot, new THREE.Vector3())
    if (v.distTo(this.pos.x, this.pos.z) > 2.2 && !this.swimming) this.queue.push({ k: 'post', p: 'stand' }, { k: 'walk', x: p.x, z: p.z, r: 0.5 })
    this.queue.push({ k: 'mount', slot, ride: v })
  }

  /** walk to the tandem's side and climb on: slot 0 in front (pedals and steers), slot 1 behind */
  boardBike(slot: number) {
    const b = this.bike; if (!b || this.swimming) return
    this.cancel(); const p = b.standPoint(slot, new THREE.Vector3())
    this.queue.push({ k: 'post', p: 'stand' }, { k: 'walk', x: p.x, z: p.z, r: 0.4 }, { k: 'mount', slot, ride: b })
  }

  /* ---- together ---- */
  private near(px: number, pz: number, dist: number) {
    const dx = this.pos.x - px, dz = this.pos.z - pz, l = Math.hypot(dx, dz) || 1
    return { x: px + (dx / l) * dist, z: pz + (dz / l) * dist }
  }
  /** walk up beside them and stand there */
  goToPartner(px: number, pz: number) {
    this.cancel(); const t = this.near(px, pz, 1.2)
    this.goTo(t.x, t.z, [{ k: 'face', yaw: Math.atan2(px - t.x, pz - t.z) }])
  }
  /** sit down next to them, looking the same way */
  walkTo(x: number, z: number) { this.cancel(); this.goTo(x, z) }
  sitBeside(px: number, pz: number, pyaw: number) {
    this.cancel()
    const x = px - Math.cos(pyaw) * 0.85, z = pz + Math.sin(pyaw) * 0.85
    this.goTo(x, z, [{ k: 'face', yaw: pyaw }, { k: 'post', p: 'sit' }, { k: 'emote', n: 'gaze', d: 6 }])
  }
  /** walk over, then give a hug; onArrive fires when the hug starts */
  hugTo(px: number, pz: number, onArrive: () => void) {
    this.cancel(); const t = this.near(px, pz, 0.85)
    this.goTo(t.x, t.z, [
      { k: 'face', yaw: Math.atan2(px - t.x, pz - t.z) },
      { k: 'emote', n: 'hug', d: 3.4, fx: () => { onArrive(); this.ev.heart?.(new THREE.Vector3(this.pos.x, this.pos.y + 2, this.pos.z)) } },
    ])
  }
  /** they hugged us: turn toward them and hug back */
  hugBack(fx: number, fz: number) {
    this.cancel(); if (this.posture !== 'stand') this.queue.push({ k: 'post', p: 'stand' })
    this.queue.push({ k: 'face', yaw: Math.atan2(fx - this.pos.x, fz - this.pos.z) }, { k: 'emote', n: 'hug', d: 3.2, fx: () => this.ev.heart?.(new THREE.Vector3(this.pos.x, this.pos.y + 2, this.pos.z)) })
  }
  /** walk up close, face them and lean in for a kiss with arms around them */
  smoochTo(px: number, pz: number, onArrive: () => void) {
    this.cancel(); const t = this.near(px, pz, 0.6)
    this.goTo(t.x, t.z, [
      { k: 'face', yaw: Math.atan2(px - t.x, pz - t.z) },
      { k: 'emote', n: 'smooch', d: 3.2, fx: () => { onArrive(); this.ev.heart?.(new THREE.Vector3(this.pos.x, this.pos.y + 2, this.pos.z)) } },
    ])
  }
  /** they kissed us: turn toward them and kiss back */
  smoochBack(fx: number, fz: number) {
    this.cancel(); if (this.posture !== 'stand') this.queue.push({ k: 'post', p: 'stand' })
    this.queue.push({ k: 'face', yaw: Math.atan2(fx - this.pos.x, fz - this.pos.z) }, { k: 'emote', n: 'smooch', d: 3, fx: () => this.ev.heart?.(new THREE.Vector3(this.pos.x, this.pos.y + 2, this.pos.z)) })
  }
  /** slow dance: walk up close, face them, arms around each other and sway; onArrive fires as the dance starts */
  slowDanceTo(px: number, pz: number, onArrive: () => void) {
    this.cancel(); const t = this.near(px, pz, 0.55)
    this.goTo(t.x, t.z, [{ k: 'face', yaw: Math.atan2(px - t.x, pz - t.z) }, { k: 'emote', n: 'sway', d: 18, fx: onArrive }, { k: 'call', fn: () => this.ev.message?.('Just the two of you, and the music in your heads.') }])
  }
  /** they asked for a dance: turn to them and sway along */
  slowDanceBack(fx: number, fz: number) {
    this.cancel(); if (this.posture !== 'stand') this.queue.push({ k: 'post', p: 'stand' })
    this.queue.push({ k: 'face', yaw: Math.atan2(fx - this.pos.x, fz - this.pos.z) }, { k: 'emote', n: 'sway', d: 17.5, fx: () => this.ev.heart?.(new THREE.Vector3(this.pos.x, this.pos.y + 2, this.pos.z)) })
  }
  /** blow a kiss; fx fires when it leaves the hand */
  kiss(fx: () => void, toward?: { x: number; z: number }) {
    this.cancel(); if (this.posture === 'lie') this.queue.push({ k: 'post', p: 'sit' })
    if (toward && this.posture !== 'sit') this.queue.push({ k: 'face', yaw: Math.atan2(toward.x - this.pos.x, toward.z - this.pos.z) }) // turn to them first
    this.queue.push({ k: 'emote', n: 'kiss', d: 2.4, fx: () => setTimeout(fx, 1250) })
  }
  /** walk up to them and hold a flower out; onGive fires as the arm comes out */
  flowerTo(px: number, pz: number, onGive: () => void) {
    this.cancel(); const t = this.near(px, pz, 1.1)
    this.goTo(t.x, t.z, [{ k: 'face', yaw: Math.atan2(px - t.x, pz - t.z) }, { k: 'emote', n: 'offer', d: 3, fx: () => { onGive(); setTimeout(() => this.ev.heart?.(new THREE.Vector3(this.pos.x, this.pos.y + 2, this.pos.z)), 900) } }])
  }
  /** walk up to the dog, crouch to its level and stroke it; onPet fires once you are down */
  petAt(px: number, pz: number, onPet: () => void) {
    this.cancel(); const t = this.near(px, pz, 0.8)
    this.goTo(t.x, t.z, [{ k: 'face', yaw: Math.atan2(px - t.x, pz - t.z) }, { k: 'post', p: 'crouch' }, { k: 'call', fn: onPet }, { k: 'wait', d: 3.2 }, { k: 'post', p: 'stand' }])
  }
  /** an overarm throw toward yaw; fx fires as the ball leaves the hand */
  throwAt(yaw: number, fx: () => void) {
    if (this.seat) return
    this.cancel(); if (this.posture !== 'stand') this.queue.push({ k: 'post', p: 'stand' })
    this.queue.push({ k: 'face', yaw }, { k: 'emote', n: 'throw', d: 1.1, fx: () => setTimeout(fx, 560) })
  }
  /** a whistle: finger to the lips; fx fires as the sound starts */
  whistleFx(fx: () => void) {
    if (this.seat) { fx(); return }
    this.cancel(); if (this.posture !== 'stand') this.queue.push({ k: 'post', p: 'stand' })
    this.queue.push({ k: 'emote', n: 'whistle', d: 1.6, fx: () => setTimeout(fx, 450) })
  }
  /** take a ball from a pocket; fx fires when it is in the hand */
  pickFx(fx: () => void) {
    if (this.seat) { fx(); return }
    this.cancel(); if (this.posture !== 'stand') this.queue.push({ k: 'post', p: 'stand' })
    this.queue.push({ k: 'emote', n: 'reach', d: 1.3, fx: () => setTimeout(fx, 500) })
  }
  /** sit on the hearth rug in front of the fire, on your side of it, looking into the flames */
  sitAt(x: number, z: number, yaw: number, secs = 20) {
    this.cancel(); this.goTo(x, z, [{ k: 'face', yaw }, { k: 'post', p: 'sit' }, { k: 'wait', d: 0.8 }, { k: 'emote', n: 'gaze', d: secs }])
  }
  /** a gift or a kiss arrived: a small happy reaction */
  delight() { if (this.seat || this.posture !== 'stand' || this.cur) return; this.queue.push({ k: 'emote', n: 'giggle', d: 1.6 }) }
  /** sit down on the picnic blanket at x,z, facing its middle */
  picnicAt(x: number, z: number, yaw: number) {
    this.cancel(); this.goTo(x, z, [{ k: 'face', yaw }, { k: 'post', p: 'sit' }, { k: 'wait', d: 0.7 }, { k: 'emote', n: 'giggle', d: 1.4 }, { k: 'emote', n: 'gaze', d: 10 }, { k: 'call', fn: () => this.ev.message?.('Nowhere to be. Just this.') }])
  }
  /** lie back and look up */
  stargaze() {
    this.cancel(); this.queue.push({ k: 'post', p: 'sit' }, { k: 'wait', d: 0.8 }, { k: 'post', p: 'lie' }, { k: 'wait', d: 0.6 }, { k: 'emote', n: 'gaze', d: 40 }, { k: 'call', fn: () => this.ev.message?.('So many of them. Take your time.') })
  }
  /** lie down at x,z facing yaw (beside a sleeping pup) and look up at the sky */
  napAt(x: number, z: number, yaw: number) {
    this.cancel(); this.goTo(x, z, [{ k: 'face', yaw }, { k: 'post', p: 'sit' }, { k: 'wait', d: 0.8 }, { k: 'post', p: 'lie' }, { k: 'wait', d: 0.6 }, { k: 'emote', n: 'gaze', d: 900 }, { k: 'call', fn: () => this.ev.message?.('The whole sky, and a warm little friend beside you.') }])
  }
  /** walk to x,z, then lie down facing yaw and rest */
  lieAt(x: number, z: number, yaw: number, msg: string) {
    this.cancel(); this.goTo(x, z, [{ k: 'face', yaw }, { k: 'post', p: 'sit' }, { k: 'wait', d: 0.8 }, { k: 'post', p: 'lie' }, { k: 'wait', d: 0.6 }, { k: 'emote', n: 'gaze', d: 300 }, { k: 'call', fn: () => this.ev.message?.(msg) }])
  }
  sunset(yaw: number) {
    this.cancel(); this.queue.push({ k: 'post', p: 'stand' }, { k: 'face', yaw }, { k: 'post', p: 'sit' }, { k: 'emote', n: 'gaze', d: 14 }, { k: 'call', fn: () => this.ev.message?.('The light is soft tonight.') })
  }
  startBreath() { if (!this.breathing) this.breathe() }
  /** a little heart floats up without interrupting what you are doing */
  sendHeart() { this.ev.heart?.(new THREE.Vector3(this.pos.x, this.pos.y + 2, this.pos.z)) }

  tap() {
    this.ev.heart?.(new THREE.Vector3(this.pos.x, this.pos.y + 1.7, this.pos.z))
    const keep = this.posture === 'lie'
    this.cancel(); if (keep) this.queue.push({ k: 'post', p: 'sit' })
    this.queue.push({ k: 'emote', n: Math.random() < 0.4 ? 'giggle' : 'wave', d: 2 })
  }

  /* ---------------- movement ---------------- */
  private canStand(x: number, z: number, from: THREE.Vector3) {
    if (edgeR(x, z) > WORLD.edge + 24 && !this.inCorridor?.(x, z)) return false
    const dist = Math.hypot(x - from.x, z - from.z) || 1
    const h = height(x, z), h0 = height(from.x, from.z)
    if ((h - h0) / dist > 0.9 || slope(x, z) > 1.1) return false // mountains are walls
    if ((h0 - h) / dist > 1.4) return false // and nobody walks off a ledge or a bridge deck (a jump can)
    return waterDepth(x, z) < 3 // deep water is swimmable, not a wall
  }
  private pushOut(x: number, z: number, r: number) {
    for (const s of this.solids) {
      const dx = x - s.x, dz = z - s.z, m = s.r + r
      if (dx * dx + dz * dz < m * m) { const d = Math.hypot(dx, dz) || 0.001; x = s.x + (dx / d) * m; z = s.z + (dz / d) * m }
    }
    return { x, z }
  }
  /** a move in the air: anything higher than the feet stops it (a cliff, the side of a stone); trees and walls still push */
  private airStep(dx: number, dz: number) {
    const o = this.pushOut(this.pos.x + dx, this.pos.z + dz, 0.34)
    if (edgeR(o.x, o.z) > WORLD.edge + 24 && !this.inCorridor?.(o.x, o.z)) return false
    if (height(o.x, o.z) > this.pos.y + 0.2) return false
    this.pos.x = o.x; this.pos.z = o.z; return true
  }
  /** move by a small amount with the walking rules (slopes, water, trunks); false when blocked */
  nudge(dx: number, dz: number) { return this.flying ? this.airStep(dx, dz) : this.step(dx, dz) }
  private step(dx: number, dz: number) {
    for (let k = 0; k < 3; k++) { // straight, then slide along x, then along z
      const ax = k === 2 ? 0 : dx, az = k === 1 ? 0 : dz
      if (!ax && !az) continue
      const o = this.pushOut(this.pos.x + ax, this.pos.z + az, 0.34)
      if (this.canStand(o.x, o.z, this.pos)) { this.pos.x = o.x; this.pos.z = o.z; return true }
    }
    return false
  }

  private start(task: Task) {
    this.tt = 0
    switch (task.k) {
      case 'post': {
        if (this.posture === 'perch') this.posture = 'stand'
        if (this.swimming || task.p === this.posture) { this.cur = null; return }
        const i = ORDER.indexOf(this.posture), j = ORDER.indexOf(task.p), next = ORDER[i + Math.sign(j - i)]
        this.posture = next
        if (next !== task.p) this.queue.unshift(task)
        this.cur = { k: 'wait', d: TRANSITION[`${ORDER[i]}>${next}`] ?? 0.5 }
        break
      }
      case 'face': this.faceYaw = task.yaw; this.cur = { k: 'wait', d: 0.5 }; break
      case 'emote': this.emote = { n: task.n, t: 0, d: task.d }; this.emoteSeq++; task.fx?.(); break
      case 'call': task.fn(); this.cur = null; break
      case 'breath': this.breathing = true; break
      case 'mount': this.from.copy(this.pos); this.posture = 'perch'; this.emote = null; this.swimming = false; break
      case 'dismount':
        this.from.copy(this.pos); task.ride.standPoint(task.slot, this.to); this.posture = 'stand'
        this.faceYaw = task.ride === this.swing ? task.ride.yaw + (task.slot === 0 ? -1.2 : 1.2) : Math.atan2(this.to.x - this.from.x, this.to.z - this.from.z)
        break
      case 'walk': if (this.posture !== 'stand') { this.queue.unshift({ k: 'post', p: 'stand' }, task); this.cur = null }
    }
  }

  update(dt0: number, input: Input, camYaw: number): AvatarFrame {
    const dt = Math.max(1e-4, Math.min(dt0, 1 / 20)) // the first frame can arrive with a zero or negative step
    this.t += dt
    this.diveIn = input.lift ?? 0
    this.lastPos.copy(this.pos)

    if (this.flyPhase !== 'none') return this.flyStep(dt, input, camYaw)
    if (this.flyW) { this.flyW *= Math.exp(-dt * 3.5); if (this.flyW < 0.003) this.flyW = 0 } // landed: the wing pose folds away (it used to stay at about a third)
    if (this.held) { // on the wall or the rope: the body is wherever the hold puts it
      const h = this.held; this.pos.set(h.x, h.y, h.z); this.yaw = this.faceYaw = h.yaw
      this.speed = 0; this.vx = this.vz = 0; this.moving = false; this.manual = false; this.idle = 0; this.air = false; this.swimming = false; this.posture = 'stand'
      this.walkW *= Math.exp(-dt * 9); this.gaitSpeed = 0; this.swimW = 0; this.tilt *= Math.exp(-dt * 8); this.inWater = false; this.backing = false
      return this.finishFrame(dt)
    }

    // -- manual input takes over from any autonomous task
    const mag = Math.min(1, Math.hypot(input.x, input.y))
    this.manual = mag > 0.12
    const tw = this.cur?.k === 'mount' || this.cur?.k === 'dismount'
    if (this.manual && !this.seat && !tw) {
      if (this.cur || this.queue.length) this.cancel()
      this.idle = 0
      if (this.posture !== 'stand' && !this.cur && !this.queue.length) this.queue.push({ k: 'post', p: 'stand' })
    }

    // -- swimming: derived from the water depth under us (the same maths runs on the partner's screen)
    const depth = waterDepth(this.pos.x, this.pos.z)
    if (this.seat || tw || this.air) { /* sitting in the boat over deep water is not swimming; nor is a jump over it */ }
    else if (swimNow(this.swimming, depth) !== this.swimming) {
      this.swimming = !this.swimming; this.ev.splash?.(this.pos.x, this.pos.z)
      if (this.swimming) { this.cancel(); this.posture = 'stand' }
    }
    this.swimW += ((this.swimming ? 1 : 0) - this.swimW) * (1 - Math.exp(-dt * 4))
    if (this.swimW < 0.002) this.swimW = 0
    const waterK = this.swimming ? 0.62 : depth > 0.3 ? 0.82 : 1 // swimming is slower than walking; wading slightly so

    // -- task runner
    if (!this.cur) { const nx = this.queue.shift(); if (nx) { this.cur = nx; this.start(nx) } else if (!this.manual) { this.idle += dt; if (this.idle > this.idleLimit) this.fidget() } }
    if (this.cur) this.idle = 0
    let wantSpeed = 0, faceDir: number | null = null, backpedal = false
    this.backing = false
    const c = this.cur
    if (c) {
      this.tt += dt
      if (c.k === 'wait' && this.tt >= c.d) this.cur = null
      else if (c.k === 'emote') { if (this.emote) this.emote.t = this.tt; if (this.tt >= c.d) { this.cur = null; this.emote = null } }
      else if (c.k === 'walk') {
        const dx = c.x - this.pos.x, dz = c.z - this.pos.z, dist = Math.hypot(dx, dz)
        if (dist < (c.r ?? 0.3) || this.stuck > 1.2) { this.cur = null; this.stuck = 0 }
        else { wantSpeed = WALK * this.paceK * 1.06 * Math.min(1, 0.35 + dist / 2.5); faceDir = Math.atan2(dx, dz); this.speedDir = faceDir }
      } else if (c.k === 'breath') {
        const T = 12, cyc = Math.floor(this.tt / T), q = this.tt % T, ph = q < 4 ? 'in' : q < 6 ? 'hold' : 'out'
        if (ph !== this.breathPhase) { this.breathPhase = ph; this.ev.breath?.(ph, cyc + 1) }
        this.breathAmt = q < 4 ? ease(q / 4) : q < 6 ? 1 : 1 - ease((q - 6) / 6)
        if (this.tt >= c.cycles * T) { this.cur = null; this.stopBreath() }
      }
    }
    if (this.cur?.k !== 'breath') this.breathAmt = 0

    if (this.manual && this.posture === 'stand' && !this.cur) {
      // camera-relative: forward (sin, cos) of the camera yaw times y, plus its right (-cos, sin) times x
      const d = this.move.set(Math.sin(camYaw) * input.y - Math.cos(camYaw) * input.x, 0, Math.cos(camYaw) * input.y + Math.sin(camYaw) * input.x)
      if (d.lengthSq() > 1) d.normalize()
      // pace. Keyboard: a walk; Alt a slow walk, Caps Lock a brisk one; Shift a jog that opens into a sprint once held for a moment.
      // The stick picks by how far it is pushed (STICK), capped by the flags (see Input).
      this.shiftT = input.run && input.kb && mag > 0.2 ? this.shiftT + dt : 0
      let v: number
      if (input.kb) v = input.run ? (this.shiftT >= SPRINT_AFTER ? SPRINT : JOG) : input.slow ? SLOW : input.fast ? FAST : WALK
      else { v = stickSpeed(mag); if (!input.run) v = Math.min(v, input.fast ? FAST : WALK) }
      if (this.legLen < 0.6) v = Math.min(v, JOG) // Momo's little legs top out at a scamper
      wantSpeed = v * this.paceK
      backpedal = !this.swimming && input.y < -0.4 && Math.abs(input.x) < 0.55
      if (backpedal) { wantSpeed = Math.min(wantSpeed * 0.7, WALK * 0.8 * this.paceK); faceDir = camYaw; this.speedDir = Math.atan2(d.x, d.z) } // a walk played backwards: never a backwards jog
      else { faceDir = Math.atan2(d.x, d.z); this.speedDir = faceDir }
      this.runT = paceOf(backpedal ? 0 : v)
    } else { this.shiftT = 0; if (!this.manual) this.runT = 0 }

    wantSpeed *= waterK
    // -- acceleration / deceleration
    // the velocity vector itself accelerates, so the heading can never jump: a turn bends the path instead of sliding sideways
    if (wantSpeed > 0 && !backpedal && !this.air) { // the body pivots toward the new heading before it picks up speed
      const off = Math.abs(angDiff(this.yaw, Math.atan2(Math.sin(this.speedDir), Math.cos(this.speedDir))))
      wantSpeed *= 1 - 0.7 * smooth(0.7, 2.5, off) * (this.speed < JOG * 0.8 ? 1 : 0.5)
    }
    if (wantSpeed > 0 && !this.air && !this.swimming) { // steep ground ahead slows a climb (and a little the way down)
      const ax = this.pos.x + Math.sin(this.speedDir) * 0.6, az = this.pos.z + Math.cos(this.speedDir) * 0.6, g = (height(ax, az) - this.pos.y) / 0.6
      wantSpeed *= 1 - 0.35 * smooth(0.12, 0.7, g) - 0.12 * smooth(0.25, 0.8, -g)
    }
    const dvx = Math.sin(this.speedDir) * wantSpeed, dvz = Math.cos(this.speedDir) * wantSpeed
    let ex = dvx - this.vx, ez = dvz - this.vz
    const slip = !this.air && this.ice?.(this.pos.x, this.pos.z) ? (wantSpeed > 0 ? 0.28 : 0.08) : 1 // skating: a push builds speed slowly and it carries
    const person = this.legLen >= 0.6 // the couple's bodies (clip or procedural) move like people; Momo darts
    const acc = this.air ? AIR_ACC : wantSpeed > this.speed ? (person ? ACCEL_H * (this.speed > JOG * this.paceK ? 0.6 : 1) : ACCEL) : person ? DECEL_H : DECEL // the last push to a sprint builds slower
    const el = Math.hypot(ex, ez), lim = acc * dt * slip
    if (el > lim && el > 1e-9) { ex *= lim / el; ez *= lim / el }
    this.vx += ex; this.vz += ez
    this.speed = Math.hypot(this.vx, this.vz)
    if (this.speed < 0.03 && wantSpeed === 0) { this.speed = 0; this.vx = this.vz = 0 }
    if (this.speed > 0.05) this.velDir = Math.atan2(this.vx, this.vz)
    this.run += (this.runT - this.run) * (1 - Math.exp(-dt * 4))

    if (faceDir !== null && this.posture === 'stand') this.faceYaw = faceDir
    {
      // a body turns quickly at a walk and in wide arcs at a sprint; standing, it steps round at a person's pace (feet planted, skinned.ts)
      const sk = smooth(JOG, SPRINT, this.speed / this.paceK)
      const d = angDiff(this.yaw, this.faceYaw), want = d * (1 - Math.exp(-dt * (this.swimming ? 4.5 : this.speed > 0.1 ? 9 - 4 * sk : 6)))
      const maxStep = (this.speed > 0.1 ? 520 - 250 * sk : 280) * Math.PI / 180 * dt // never snap, whatever the input does
      this.yaw += Math.max(-maxStep, Math.min(maxStep, want))
    }

    if (this.speed > 0.01 && (this.posture === 'stand' || this.swimming)) {
      const sd = this.velDir
      const mx = Math.sin(sd) * this.speed * dt, mz = Math.cos(sd) * this.speed * dt, moved = this.air ? this.airStep(mx, mz) : this.step(mx, mz)
      if (!moved && this.air) { this.vx *= 0.3; this.vz *= 0.3 } // bumped a wall in the air: drop down beside it
      this.stuck = moved || !this.cur ? 0 : this.stuck + dt
    }
    // on land the feet follow the ground; swimming, the body rides the water surface
    this.landT = Math.max(0, this.landT - dt)
    if (this.air) { // a jump: plain ballistics, landing on whatever is underneath (ground, a stone, a deck, the water)
      this.airT += dt; this.jvy -= GRAVITY * dt; this.pos.y += this.jvy * dt
      const g = height(this.pos.x, this.pos.z), wl = waterLevel(this.pos.x, this.pos.z), floor = Math.max(g, wl - 0.5)
      if (this.jvy < 0 && this.pos.y <= floor) {
        this.pos.y = floor; this.air = false; this.jvy = 0; this.landT = 0.32
        if (wl > g) this.ev.splash?.(this.pos.x, this.pos.z)
      }
    } else {
      if (this.swimming) { // diving: C (or the down pad) takes you under, Space brings you up; let go and you drift back up
        const room = Math.max(0, waterLevel(this.pos.x, this.pos.z) - height(this.pos.x, this.pos.z) - 0.8)
        this.dive += (this.diveIn < -0.3 ? 1.3 : this.diveIn > 0.3 ? -1.8 : -0.3) * dt
        this.dive = Math.max(0, Math.min(room, this.dive))
      } else this.dive = Math.max(0, this.dive - dt * 2)
      const gy = this.swimming ? waterLevel(this.pos.x, this.pos.z) - this.dive : height(this.pos.x, this.pos.z)
      const wet = this.swimming || this.swimW > 0.01
      if (!wet && Math.abs(gy - this.pos.y) < 0.25) this.pos.y = gy // the root stays on the slope with no lag (foot IK in skinned.ts then plants each foot)
      else this.pos.y += (gy - this.pos.y) * (1 - Math.exp(-dt * (wet ? 7 : 18)))
    }

    // -- on the swing: the body rides the seat (also while stepping on or off)
    if (this.seat || tw) { this.seatedStep(dt, mag); return this.finishFrame(dt) }
    this.tilt += (0 - this.tilt) * (1 - Math.exp(-dt * 8))

    const realSpeed = Math.hypot(this.pos.x - this.lastPos.x, this.pos.z - this.lastPos.z) / Math.max(dt, 1e-4)
    this.moving = this.speed > 0.15 && realSpeed > 0.3
    this.walkW += ((this.moving && !this.swimming ? 1 : 0) - this.walkW) * (1 - Math.exp(-dt * (this.moving ? 7 : 9)))
    if (this.walkW < 0.003) this.walkW = 0
    this.swimSpeed += (Math.min(1, realSpeed / 1.3) - this.swimSpeed) * (1 - Math.exp(-dt * 5))
    this.swimCycle += (0.28 + 0.7 * this.swimSpeed) * dt
    // gait is driven by the speed the body really moves at, so feet stay planted and stop at walls
    this.gaitSpeed += (realSpeed - this.gaitSpeed) * (1 - Math.exp(-dt * 40)) // tight: a lag of 1/18 s ran the feet 0.6 m/s ahead of the body while stopping
    this.backing = backpedal
    if (this.walkW > 0) {
      const p0 = this.phase
      this.phase += gait(this.gaitSpeed, this.legLen, this.run, this.human).rate * dt * (backpedal ? -1 : 1)
      const a = Math.floor(p0 / Math.PI), b = Math.floor(this.phase / Math.PI) // a foot lands every half cycle (the gait plants leg 0 at 0 and leg 1 at π)
      if (a !== b && this.walkW > 0.4 && !this.air && !this.swimming) this.ev.step?.(Math.abs(b) & 1, this.run, waterDepth(this.pos.x, this.pos.z) > 0.04)
    }
    this.inWater = waterDepth(this.pos.x, this.pos.z) > 0.04

    return this.finishFrame(dt)
  }

  private flyStep(dt: number, input: Input, camYaw: number): AvatarFrame {
    this.flyT += dt
    const ph = this.flyPhase, x = this.pos.x, z = this.pos.z
    const gy = Math.max(height(x, z), waterLevel(x, z)), alt = this.pos.y - gy
    const mag = Math.min(1, Math.hypot(input.x, input.y)); this.manual = mag > 0.12
    this.idle = 0; this.cur = null; this.queue.length = 0
    // crouch, then push off the ground
    if (ph === 'takeoff' && this.flyT >= 0.5) { this.flyPhase = 'air'; this.flyT = 0; this.posture = 'stand'; this.vy = 4.6 }
    if (!this.tow) this.towHas = false
    else if (this.flyPhase === 'air') return this.towStep(dt)
    const air = this.flyPhase === 'air', landing = this.flyPhase === 'landing', canGo = air || landing
    // horizontal: the velocity vector accelerates toward the camera-relative intent, the body turns after it
    let wantSpeed = 0
    if (canGo && this.manual) {
      const d = this.move.set(Math.sin(camYaw) * input.y - Math.cos(camYaw) * input.x, 0, Math.cos(camYaw) * input.y + Math.sin(camYaw) * input.x)
      if (d.lengthSq() > 1e-6) { this.speedDir = Math.atan2(d.x, d.z); this.faceYaw = this.speedDir }
      wantSpeed = (air && input.run ? FLY_FAST : FLY) * mag * (landing ? 0.35 : 1)
    }
    const dvx = Math.sin(this.speedDir) * wantSpeed, dvz = Math.cos(this.speedDir) * wantSpeed
    let ex = dvx - this.vx, ez = dvz - this.vz
    const turn = wantSpeed > 0 && this.speed > 1 ? Math.min(1, Math.abs(angDiff(this.velDir, this.speedDir)) / 1.2) : 0
    const el = Math.hypot(ex, ez), lim = (wantSpeed > this.speed ? FLY_ACC : FLY_DEC) * (1 + 1.4 * turn) * dt // turning bends the path quicker than speeding up
    if (el > lim && el > 1e-9) { ex *= lim / el; ez *= lim / el }
    this.vx += ex; this.vz += ez
    this.speed = Math.hypot(this.vx, this.vz)
    if (this.speed < 0.03 && wantSpeed === 0) { this.speed = 0; this.vx = this.vz = 0 }
    if (this.speed > 0.05) this.velDir = Math.atan2(this.vx, this.vz)
    if (canGo && this.speed > 1) this.faceYaw = this.velDir // the body points along its path, not ahead of it
    {
      const d = angDiff(this.yaw, this.faceYaw), want = d * (1 - Math.exp(-dt * 3.2)) // a wide, unhurried turn
      const maxStep = 190 * Math.PI / 180 * dt
      this.yaw += Math.max(-maxStep, Math.min(maxStep, want))
    }
    // vertical: Space / up climbs, C / down dives, nothing hovers; a first gentle climb after take-off; landing flares near the ground
    const lift = Math.max(-1, Math.min(1, input.lift ?? 0))
    let wantVy = lift * CLIMB
    if (this.flyPhase === 'takeoff') wantVy = 0
    else if (air && lift === 0 && this.flyT < 1.4) wantVy = 1.6
    else if (landing) wantVy = -Math.min(3.6, 0.7 + alt * 0.9)
    this.vy += (wantVy - this.vy) * (1 - Math.exp(-dt * (landing ? 2.6 : 3)))
    // horizontal move: trunks, boulders and the house stop us below tree-top height; the world has an edge
    if (this.speed > 0.01) {
      const sd = this.velDir
      let nx = x + Math.sin(sd) * this.speed * dt, nz = z + Math.cos(sd) * this.speed * dt
      if (alt < TREE_TOP) { const o = this.pushOut(nx, nz, 0.7); nx = o.x; nz = o.z }
      const r = edgeR(nx, nz), edge = WORLD.edge + 18 // the rounded-square edge scales like a radius
      if (r > edge && !this.airOK?.(nx, nz)) { // past the meadow: only over a pass or one of the places around it
        if (edgeR(x, z) <= edge) { nx *= edge / r; nz *= edge / r } else { nx = x; nz = z; this.vx *= -0.3; this.vz *= -0.3 }
      }
      if (this.noFly?.(nx, nz)) { nx = x; nz = z; this.vx *= -0.3; this.vz *= -0.3 } // the mountain's airspace: turned back at its edge
      this.pos.x = nx; this.pos.z = nz
    }
    // altitude: never under the ground ahead (it looks 3 m forward so a hillside is cleared, not clipped), never above the ceiling
    const ax = this.pos.x + Math.sin(this.velDir) * Math.min(3, this.speed * 0.5), az = this.pos.z + Math.cos(this.velDir) * Math.min(3, this.speed * 0.5)
    const g0 = Math.max(height(this.pos.x, this.pos.z), waterLevel(this.pos.x, this.pos.z)), g1 = Math.max(height(ax, az), waterLevel(ax, az))
    this.pos.y += this.vy * dt
    if (!landing && this.flyPhase !== 'takeoff') {
      const floor = Math.max(g0, g1) + MIN_ALT
      if (this.pos.y < floor) { this.pos.y += (floor - this.pos.y) * (1 - Math.exp(-dt * 10)); if (this.flyT > 0.6 && this.pos.y < g0 + MIN_ALT * 0.6) this.pos.y = g0 + MIN_ALT * 0.6; if (this.vy < 0) this.vy *= 0.5 } // the hard floor waits until the push-off has lifted us, or the body pops up
      if (this.pos.y > g0 + MAX_ALT) { this.pos.y = g0 + MAX_ALT; if (this.vy > 0) this.vy = 0 }
    } else if (this.pos.y < g0) this.pos.y = g0
    if (this.flyPhase === 'takeoff') this.pos.y += (g0 - this.pos.y) * (1 - Math.exp(-dt * 18))
    // touchdown: a soft crouch, then stand
    if (landing && this.pos.y - g0 < 0.1) {
      this.pos.y = g0; this.flyPhase = 'none'; this.vy = 0; this.posture = 'stand'; this.tilt *= 0.5 // standing at once, so walking works right away
      if (waterDepth(this.pos.x, this.pos.z) > 0.3) this.ev.splash?.(this.pos.x, this.pos.z)
    }
    return this.flyPose(dt, g0)
  }

  /** towed: their motion fed forward (so no lag at cruise speed), the gap to the spot at their side closed softly; the pose comes from our own motion */
  private towStep(dt: number): AvatarFrame {
    const t = this.tow!, p = this.pos, ox = p.x, oy = p.y, oz = p.z, k = 1 - Math.exp(-dt * 4)
    if (this.towHas) p.set(p.x + t.x - this.towLast.x, p.y + t.y - this.towLast.y, p.z + t.z - this.towLast.z)
    this.towLast.set(t.x, t.y, t.z); this.towHas = true
    p.set(p.x + (t.x - p.x) * k, p.y + (t.y - p.y) * k, p.z + (t.z - p.z) * k)
    const g0 = Math.max(height(p.x, p.z), waterLevel(p.x, p.z))
    if (p.y < g0 + MIN_ALT * 0.6) p.y = Math.max(g0, p.y + (g0 + MIN_ALT * 0.6 - p.y) * (1 - Math.exp(-dt * 8))) // eased up, never popped
    const id = 1 / Math.max(dt, 1e-3), kv = 1 - Math.exp(-dt * 8) // velocity from the motion, smoothed: the network steps are not even
    this.vx += ((p.x - ox) * id - this.vx) * kv; this.vz += ((p.z - oz) * id - this.vz) * kv; this.vy += ((p.y - oy) * id - this.vy) * kv
    this.speed = Math.hypot(this.vx, this.vz); if (this.speed > 0.05) this.velDir = Math.atan2(this.vx, this.vz)
    this.yaw += angDiff(this.yaw, t.yaw) * (1 - Math.exp(-dt * 5)); this.faceYaw = this.speedDir = this.yaw
    this.manual = false; this.idle = 0; this.cur = null; this.queue.length = 0
    return this.flyPose(dt, g0)
  }

  /** shared by flying and being towed: posture, wing weight, lean, and the walk fading out */
  private flyPose(dt: number, g0: number): AvatarFrame {
    if (this.flyPhase !== 'takeoff') this.posture = this.flyPhase === 'landing' && this.pos.y - g0 < 1.1 ? 'crouch' : 'stand' // knees take the landing
    // pose weights: a forward lean that grows with speed; the wings fold away as the ground comes near
    const a2 = this.pos.y - g0
    const wantW = this.flyPhase === 'air' ? 1 : this.flyPhase === 'landing' ? THREE.MathUtils.clamp(a2 / 1.6, 0, 1) : 0
    this.flyW += (wantW - this.flyW) * (1 - Math.exp(-dt * 3.5)); if (this.flyW < 0.003 && wantW === 0) this.flyW = 0
    const lean = Math.min(1.4, this.flyW * (0.3 + 1.0 * Math.min(1, this.speed / FLY)) - this.flyW * this.vy * 0.03) // climbing pitches the body up, diving tips it over
    this.tilt += (lean - this.tilt) * (1 - Math.exp(-dt * 5))
    this.walkW += (0 - this.walkW) * (1 - Math.exp(-dt * 9)); if (this.walkW < 0.003) this.walkW = 0
    this.gaitSpeed += (0 - this.gaitSpeed) * (1 - Math.exp(-dt * 10))
    this.swimW += (0 - this.swimW) * (1 - Math.exp(-dt * 4)); this.moving = false; this.inWater = false; this.backing = false
    return this.finishFrame(dt)
  }

  private seatedStep(dt: number, mag: number) {
    const c = this.cur, tw = c && (c.k === 'mount' || c.k === 'dismount') ? c : null
    const sw = tw ? tw.ride : this.seat!.ride, hd = this.legLen / 2, ease = (x: number) => x * x * (3 - 2 * x)
    this.speed = 0; this.vx = this.vz = 0; this.moving = false; this.walkW *= Math.exp(-dt * 8); this.gaitSpeed = 0; this.manual = mag > 0.12; this.idle = 0
    if (tw?.k !== 'dismount') { this.faceYaw = sw.yaw; this.yaw = sw.rigid && !tw ? sw.yaw : this.yaw + angDiff(this.yaw, sw.yaw) * (1 - Math.exp(-dt * 6)) }
    else this.yaw += angDiff(this.yaw, this.faceYaw) * (1 - Math.exp(-dt * 6))
    if (tw) {
      this.tt += dt
      const dur = tw.k === 'mount' ? 0.95 : 0.7, e = ease(Math.min(1, this.tt / dur))
      if (tw.k === 'mount') sw.rootPos(tw.slot, hd, this.to)
      this.pos.lerpVectors(this.from, this.to, e); this.pos.y += Math.sin(Math.PI * e) * (sw.hello ? 0.06 : 0.28) // a bench is sat on, not climbed
      this.tilt = tw.k === 'mount' ? sw.angle * e : sw.angle * (1 - e)
      if (this.tt >= dur) {
        this.cur = null
        if (tw.k === 'mount') { this.seat = { slot: tw.slot, ride: sw }; this.ev.message?.(sw.hello ?? (sw === this.swing ? 'Hold on. The ropes are strong.' : 'The water is calm. Row as slowly as you like.')) }
      }
    } else if (this.seat) {
      sw.rootPos(this.seat.slot, hd, this.pos); this.tilt = sw.angle
      if (mag > 0.5 && sw !== this.boat && sw !== this.car && sw !== this.bike && !(sw as { drives?: boolean }).drives) this.leaveSeat() // in the boat the stick rows, in the car or on the bike it drives
    }
    if (this.emote) { this.emote.t += dt; if (this.emote.t >= this.emote.d) this.emote = null }
  }

  private finishFrame(dt: number): AvatarFrame {
    // -- target pose (posture + emote + gaze) and spring-smoothing
    const tgt = Object.assign(this.tgt, POSTURES[this.posture])
    if (this.emote) applyEmote(tgt, this.emote.n, this.emote.t, this.emote.d)
    tgt.breathAmt = this.breathAmt
    if (this.breathAmt > 0 || this.cur?.k === 'breath') { tgt.arc = -1; tgt.shR -= 10 * this.breathAmt }
    if (this.onSwing) applySwingLegs(tgt, this.swing!.vel, this.swing!.angle)
    this.gaze(tgt, dt)

    this.blink.update(dt)

    springPose(this.pose, this.vel, tgt, this.posture, dt)

    const yawRate = angDiff(this.prevYaw, this.yaw) / Math.max(dt, 1e-4); this.prevYaw = this.yaw
    this.turnLean += (THREE.MathUtils.clamp(-yawRate * 0.02, -0.12, 0.12) * Math.min(1, this.speed) - this.turnLean) * (1 - Math.exp(-dt * 8))
    // lean into a start, rock back a little when stopping: the acceleration along the way we are going, smoothed
    this.accLean += (THREE.MathUtils.clamp((this.speed - this.lastSp) / Math.max(dt, 1e-3) / ACCEL, -0.8, 1) - this.accLean) * (1 - Math.exp(-dt * 7)); this.lastSp = this.speed
    this.speedLean += (THREE.MathUtils.clamp(Math.min(1, this.speed / 4) * 0.8 + this.accLean * 0.35, -0.3, 1) - this.speedLean) * (1 - Math.exp(-dt * 6))

    if (!this.quiet && this.t > this.msgAt && this.cur?.k !== 'breath') {
      this.msgAt = this.t + rnd(30, 48)
      let i: number; do i = Math.floor(Math.random() * MESSAGES.length); while (i === this.lastMsg)
      this.lastMsg = i; this.ev.message?.(MESSAGES[i])
    }
    return {
      p: this.pose, walkW: this.walkW, phase: this.phase, run: this.run, speed: this.gaitSpeed, swim: this.swimW, swimCycle: this.swimCycle, swimSpeed: this.swimSpeed, t: this.t, blink: this.blink.value,
      idleBreath: Math.sin(this.t * (this.breathAmt > 0 ? 0.6 : 1.7)) * 0.5 + 0.5,
      lookYaw: this.lookYaw, lookPitch: this.lookPitch, turnLean: this.turnLean, speedLean: this.speedLean,
      dt, post: this.posture, rev: this.backing, emote: this.emote, fly: this.flyW,
      jump: this.air || this.landT > 0 ? { air: this.air, vy: this.jvy, t: this.airT, land: this.landT } : null,
    }
  }
  private speedDir = 0; private velDir = 0; private vx = 0; private vz = 0
  private backing = false
  private gaitSpeed = 0; private shiftT = 0; private lastSp = 0; private accLean = 0
  private runT = 0

  private fidget() {
    if (this.seat) return
    this.idle = 0; this.idleLimit = rnd(5, 9)
    if (this.quiet && Math.random() < 0.4) return
    if (this.posture !== 'stand') { if (this.posture === 'sit') this.queue.push({ k: 'emote', n: Math.random() < 0.5 ? 'look' : 'gaze', d: rnd(3, 5) }); return }
    // look around or gaze into the distance; waving at nobody read as a glitch
    this.queue.push({ k: 'emote', n: Math.random() < 0.7 ? 'look' : 'gaze', d: rnd(3, 6) })
  }

  private gaze(tgt: Pose, dt: number) {
    let yaw = 0, pitch = 0
    const skip = this.posture === 'lie' || this.breathAmt > 0 || (this.emote && ['look', 'reach'].includes(this.emote.n)) || this.manual
    if (!skip) {
      for (const b of this.butterflies) {
        const dx = b.x - this.pos.x, dz = b.z - this.pos.z, d = Math.hypot(dx, dz)
        if (d < 8 && d > 0.5) {
          yaw = THREE.MathUtils.clamp(angDiff(this.yaw, Math.atan2(dx, dz)), -0.9, 0.9)
          pitch = THREE.MathUtils.clamp(Math.atan2(b.y - (this.pos.y + 1), d), -0.4, 0.5) * -1
          break
        }
      }
    }
    this.lookYaw += (yaw - this.lookYaw) * (1 - Math.exp(-dt * 5)); this.lookPitch += (pitch - this.lookPitch) * (1 - Math.exp(-dt * 5))
    void tgt
  }
}
