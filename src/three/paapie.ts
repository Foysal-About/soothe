import * as THREE from 'three'
import { sound } from '../audio/sound'
import { COTTAGE, cottageWorld, inCottage } from './landmarks'
import { height, waterDepth } from './terrain'
import type { Solid } from './vegetation'

const lam = (c: string) => new THREE.MeshLambertMaterial({ color: c })
const sm = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt))

type Mode = 'follow' | 'chase' | 'carry' | 'pet' | 'greet'
export interface Person { x: number; z: number }

/**
 * Paapie, the puppy. Entirely local: each screen runs its own Paapie that follows the pair, and the choices that look
 * random (when to sit, when to ask for attention) come from the clock, so both screens agree without any traffic. Only a
 * thrown ball is sent (where it lands), so both dogs run for the same ball.
 */
export class Paapie {
  readonly group = new THREE.Group()
  readonly pos = new THREE.Vector3(0, 0, 0)
  solids: Solid[] = []
  /** a heart or a yip happened; the game decides how to show it */
  onHeart?: (p: THREE.Vector3) => void
  private yaw = 0; private speed = 0; private phase = 0
  private mode: Mode = 'follow'; private modeT = 0; private idleT = 0
  private sit = 0; private sleep = 0; private wag = 0.3; private happy = 0; private look = 0; private breath = 0
  private asked = -1
  private ball = { mesh: new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), lam('#e8644a')), v: new THREE.Vector3(), from: new THREE.Vector3(), to: new THREE.Vector3(), t: 1, rest: 0, on: false }
  private thrower: Person = { x: 0, z: 0 }
  private target = new THREE.Vector3()
  private yipT = 0; private stillT = 0; private beside = 0; private bear = 0; private heartT = 8; private atHearth = false; private joy = 0
  // body parts
  private body = new THREE.Group(); private head = new THREE.Group(); private tail = new THREE.Group()
  private legs: THREE.Group[] = []; private ears: THREE.Group[] = []; private lids: THREE.Mesh[] = []; private tongue: THREE.Mesh
  private chest: THREE.Mesh

  constructor() {
    const fur = lam('#f2dcb4'), light = lam('#fff4df'), ear = lam('#c98e56'), dark = lam('#2a1d18')
    const ball = (r: number, m: THREE.Material, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => {
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 9), m); mesh.position.set(x, y, z); mesh.scale.set(sx, sy, sz); mesh.castShadow = true; return mesh
    }
    const B = this.body; this.group.add(B)
    B.add(ball(0.17, fur, 0, 0.33, 0, 1, 0.95, 1.5))            // the round, fluffy body
    B.add(ball(0.15, fur, 0, 0.33, -0.19)); B.add(ball(0.14, light, 0, 0.3, 0.16))
    this.chest = ball(0.11, light, 0, 0.24, 0.22, 1, 0.9, 0.9); B.add(this.chest)
    B.add(ball(0.06, ear, 0, 0.45, -0.02, 2.2, 0.5, 2.4)) // a caramel saddle patch
    const H = this.head; H.position.set(0, 0.46, 0.24); B.add(H)
    H.add(ball(0.14, fur, 0, 0.08, 0.06)); H.add(ball(0.075, light, 0, 0.03, 0.19, 1, 0.8, 1.1))
    H.add(ball(0.032, dark, 0, 0.06, 0.265, 1.2, 0.9, 0.9))   // nose
    for (const sx of [-1, 1]) {
      H.add(ball(0.03, dark, sx * 0.068, 0.12, 0.165))      // eye
      H.add(ball(0.009, lam('#ffffff'), sx * 0.062, 0.13, 0.19))
      const lid = ball(0.034, fur, sx * 0.068, 0.12, 0.165, 1.05, 0.05, 1.05); this.lids.push(lid); H.add(lid) // a lid that closes the eye
      const e = new THREE.Group(); e.position.set(sx * 0.1, 0.17, 0.04); const flap = ball(0.05, ear, 0, -0.07, 0, 0.5, 1.6, 0.9); e.add(flap); e.rotation.z = sx * 0.45; H.add(e); this.ears.push(e)
    }
    this.tongue = ball(0.025, lam('#ee8f9a'), 0, -0.015, 0.21, 1, 0.4, 1.6); this.tongue.visible = false; H.add(this.tongue)
    for (const [x, z] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
      const g = new THREE.Group(); g.position.set(x * 0.095, 0.26, z * 0.17)
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 0.24, 7), fur); leg.position.y = -0.12; leg.castShadow = true; g.add(leg)
      g.add(ball(0.048, light, 0, -0.24, 0.015, 1, 0.7, 1.3)); B.add(g); this.legs.push(g)
    }
    this.tail.position.set(0, 0.4, -0.3); B.add(this.tail)
    const tl = ball(0.05, fur, 0, 0.03, -0.07, 1, 1, 2.4); tl.rotation.x = -0.5; this.tail.add(tl); this.tail.add(ball(0.045, light, 0, 0.1, -0.16, 1, 1, 1.4))
    this.ball.mesh.visible = false; this.ball.mesh.castShadow = true; this.group.add(this.ball.mesh)
    this.group.scale.setScalar(1.05)
    this.pos.set(COTTAGE.x + 3, 0, COTTAGE.z + 8); this.pos.y = height(this.pos.x, this.pos.z)
  }

  /* ---- what the people do to it ---- */
  /** a happy wiggle: it has been petted (by you, or a notice that your partner did) */
  pet(secs = 3.4) {
    this.mode = 'pet'; this.modeT = secs; this.idleT = 0; this.speed = 0
    sound.pup('happy', 0)
  }
  /** a ball thrown from `from` to land at x,z; `by` is who to bring it back to */
  throwBall(from: THREE.Vector3, x: number, z: number, by: Person) {
    const b = this.ball; b.from.copy(from); b.to.set(x, height(x, z) + 0.07, z); b.t = 0; b.on = true; b.mesh.visible = true; b.rest = 0
    this.thrower = by; this.mode = 'follow'; this.modeT = 0; this.idleT = 0
    this.look = 1; sound.pup('yip', 0)
    this.group.userData.pending = true
  }
  get near() { return this.pos }

  /* ---- the frame ---- */
  update(dt: number, now: number, me: Person, other: Person | null, myMoving: boolean, myYaw = 0, myPosture = 'stand') {
    const t = now
    // the leader point: between the two of you when you are together, else you
    const together = other && Math.hypot(other.x - me.x, other.z - me.z) < 30
    const lx = together ? (me.x + other!.x) / 2 : me.x, lz = together ? (me.z + other!.z) / 2 : me.z
    const toL = Math.hypot(lx - this.pos.x, lz - this.pos.z)
    const nearest = (together && Math.hypot(other!.x - this.pos.x, other!.z - this.pos.z) < Math.hypot(me.x - this.pos.x, me.z - this.pos.z)) ? other! : me
    const dNear = Math.hypot(nearest.x - this.pos.x, nearest.z - this.pos.z)

    // how long you have been standing still, and where Paapie would like to be: it notices when you stop and pay attention
    const dMe = Math.hypot(me.x - this.pos.x, me.z - this.pos.z)
    if (myMoving) this.stillT = 0; else this.stillT += dt
    const crouched = myPosture === 'crouch' || myPosture === 'sit'
    const attn = !myMoving && this.mode === 'follow' && dMe < 8 && (this.stillT > 1.6 || (crouched && this.stillT > 0.4))
    if (attn && this.joy === 0) { this.joy = 1; this.happy = 1; if (dMe < 6) sound.pup('yip', dMe) } // a little burst of delight when you stop for it
    if (!attn) this.joy = 0
    this.bear = Math.atan2(nearestOf(me, other, this.pos).x - this.pos.x, nearestOf(me, other, this.pos).z - this.pos.z)

    // far behind (a long walk, a boat ride): turn up beside you again
    if (toL > 40 && this.mode === 'follow') this.placeNear(lx, lz)

    // ---- the ball in the air
    const bl = this.ball
    if (bl.t < 1) {
      bl.t = Math.min(1, bl.t + dt / 1.0)
      const k = bl.t; bl.mesh.position.lerpVectors(bl.from, bl.to, k); bl.mesh.position.y += Math.sin(Math.PI * k) * 2.2
      if (bl.t >= 1) { this.mode = 'chase'; this.modeT = 14; this.idleT = 0; sound.pup('yip', Math.hypot(this.pos.x - me.x, this.pos.z - me.z)) }
    } else if (bl.on && this.mode !== 'carry' && this.mode !== 'chase') { bl.rest += dt; if (bl.rest > 8) { bl.on = false; bl.mesh.visible = false } }

    // ---- decide where to go and how fast
    let want = 0, goal: THREE.Vector3 | null = null, face: number | null = null
    this.modeT -= dt
    switch (this.mode) {
      case 'chase':
        goal = bl.to; want = 5.2
        if (Math.hypot(bl.to.x - this.pos.x, bl.to.z - this.pos.z) < 0.35) { this.mode = 'carry'; this.modeT = 16; bl.on = true; this.happy = 1 }
        else if (this.modeT <= 0) this.mode = 'follow'
        break
      case 'carry': {
        const th = this.thrower; this.target.set(th.x, 0, th.z)
        goal = this.target; want = 4.4
        if (Math.hypot(th.x - this.pos.x, th.z - this.pos.z) < 1.15 || this.modeT <= 0) { // drop it at their feet, sit, wag
          bl.on = true; bl.mesh.position.set(this.pos.x + Math.sin(this.yaw) * 0.5, height(this.pos.x, this.pos.z) + 0.07, this.pos.z + Math.cos(this.yaw) * 0.5); bl.rest = 0
          this.mode = 'greet'; this.modeT = 4; this.happy = 1; sound.pup('happy', 0)
          this.onHeart?.(new THREE.Vector3(this.pos.x, this.pos.y + 0.9, this.pos.z))
        }
        break
      }
      case 'pet': face = Math.atan2(nearest.x - this.pos.x, nearest.z - this.pos.z); this.idleT = 0; this.happy = 1; if (this.modeT <= 0) this.mode = 'follow'; break
      case 'greet': face = Math.atan2(nearest.x - this.pos.x, nearest.z - this.pos.z); this.idleT = 0; if (this.modeT <= 0) this.mode = 'follow'; break
      default: {
        // follow: keep about two metres off, on the side it is already on. Through the door if you went inside.
        const inL = inCottage(lx, lz), inD = inCottage(this.pos.x, this.pos.z)
        if (!attn) this.beside = 0
        if (inL !== inD) { const door = cottageWorld(1.0, inL ? 3.4 : 1.4); const inner = cottageWorld(1.0, 1.5); const w = inL ? (Math.hypot(this.pos.x - door.x, this.pos.z - door.z) > 1.1 ? door : inner) : (Math.hypot(this.pos.x - door.x, this.pos.z - door.z) > 1.0 ? door : cottageWorld(1.0, 3.4)); this.target.set(w.x, 0, w.z); goal = this.target; want = 2.6 }
        else if (toL > 3.4 || (myMoving && toL > 2.6)) {
          const a = Math.atan2(this.pos.x - lx, this.pos.z - lz)
          this.target.set(lx + Math.sin(a) * 1.9, 0, lz + Math.cos(a) * 1.9); goal = this.target
          want = Math.min(5.0, 0.9 + (toL - 2.6) * 0.75)
        } else if (inL && inD && this.stillT > 7 && toL < 6) {
          // you are settled indoors: go and curl up by the fire
          const h = cottageWorld(0.15, -1.45); this.atHearth = Math.hypot(h.x - this.pos.x, h.z - this.pos.z) < 0.45
          if (!this.atHearth) { goal = this.target.set(h.x, 0, h.z); want = 1.8 } else face = COTTAGE.yaw + Math.PI * 0.6
        } else if (attn) {
          // come and sit beside you (in front of you, close, if you have crouched down), looking the way you look
          const sx = Math.cos(myYaw), sz = -Math.sin(myYaw), fx = Math.sin(myYaw), fz = Math.cos(myYaw)
          const bx = crouched ? me.x + fx * 0.7 : me.x + sx * 0.85 - fx * 0.1, bz = crouched ? me.z + fz * 0.7 : me.z + sz * 0.85 - fz * 0.1
          if (Math.hypot(bx - this.pos.x, bz - this.pos.z) > 0.3) { goal = this.target.set(bx, 0, bz); want = Math.min(3.4, 0.8 + dMe * 0.8) }
          else face = crouched ? Math.atan2(me.x - this.pos.x, me.z - this.pos.z) : myYaw
          this.beside = 1
        }
        // every so often, ask for attention: trot over to the nearest of you and sit (the clock decides, so both screens agree)
        const slot = Math.floor(now / 55)
        if (slot !== this.asked) {
          if (this.asked >= 0 && this.speed < 0.3 && dNear > 1.6 && dNear < 22) { this.mode = 'greet'; this.modeT = 4.5; this.asked = slot; sound.pup('yip', dNear); break }
          this.asked = slot
        }
      }
    }
    if (this.mode === 'greet' && dNear > 1.6 && this.modeT > 0.5) { goal = this.target.set(nearest.x, 0, nearest.z); want = 3.2; if (dNear < 2.0) want = 0 }

    // ---- move
    const acc = want > this.speed ? 6 : 8
    this.speed = Math.abs(want - this.speed) < acc * dt ? want : this.speed + Math.sign(want - this.speed) * acc * dt
    if (goal && this.speed > 0.02) {
      const dx = goal.x - this.pos.x, dz = goal.z - this.pos.z, a = Math.atan2(dx, dz)
      this.yaw += angDiff(this.yaw, a) * (1 - Math.exp(-dt * (this.speed > 2 ? 9 : 6)))
      const step = Math.min(this.speed * dt, Math.hypot(dx, dz))
      const nx = this.pos.x + Math.sin(this.yaw) * step, nz = this.pos.z + Math.cos(this.yaw) * step
      const o = this.pushOut(nx, nz)
      if (waterDepth(o.x, o.z) < 0.22) { this.pos.x = o.x; this.pos.z = o.z; this.phase += step * 5.2 } else this.speed = 0
    } else if (face !== null) this.yaw += angDiff(this.yaw, face) * (1 - Math.exp(-dt * 4))
    this.pos.y = height(this.pos.x, this.pos.z)
    const moving = this.speed > 0.15
    if (moving) this.idleT = 0; else this.idleT += dt

    // ---- states that come from stillness: sit after a few seconds, sleep after a long calm
    const still = !moving && this.mode === 'follow'
    const wakeNear = myMoving && toL > 3
    this.sit = damp(this.sit, (still && this.idleT > 2.6 && !wakeNear) || this.mode === 'greet' || this.mode === 'pet' ? 1 : 0, 5, dt)
    const sleepy = still && this.idleT > (this.atHearth ? 5 : 26)
    this.sleep = damp(this.sleep, sleepy ? 1 : 0, 1.6, dt)
    if (this.sleep > 0.5 && !sleepy) this.sleep = 0.5
    this.happy = damp(this.happy, (dNear < 2.6 && this.mode === 'follow') ? 0.6 : this.mode === 'pet' || this.mode === 'greet' ? 1 : 0, 1.5, dt)
    this.wag = damp(this.wag, 0.25 + this.happy * 0.75 - this.sleep * 0.25, 4, dt)
    this.look = damp(this.look, 0, 1.2, dt)
    this.breath += dt * (this.sleep > 0.3 ? 1.6 : 4.2)

    // ---- the ball in its mouth, or lying where it dropped
    if (this.mode === 'carry') bl.mesh.position.set(this.pos.x + Math.sin(this.yaw) * 0.36, this.pos.y + 0.42, this.pos.z + Math.cos(this.yaw) * 0.36)

    // ---- sitting beside you it looks up now and then, and a heart floats up
    if (this.beside && this.sit > 0.8 && this.sleep < 0.3 && (this.heartT -= dt) <= 0) { this.heartT = 13 + (now % 5); this.onHeart?.(this.headPos()) }
    if (!this.beside) this.heartT = Math.min(this.heartT, 6)
    // ---- a soft yip now and then when it is excited and near you
    this.yipT -= dt
    if (this.yipT <= 0) { this.yipT = 6 + ((now * 7) % 5); if (this.mode === 'greet' || this.mode === 'pet') sound.pup('happy', Math.hypot(this.pos.x - me.x, this.pos.z - me.z)) }

    this.pose(t, moving)
  }

  private pushOut(x: number, z: number) {
    for (const s of this.solids) {
      const dx = x - s.x, dz = z - s.z, m = s.r + 0.22
      if (dx * dx + dz * dz < m * m) { const d = Math.hypot(dx, dz) || 0.001; x = s.x + (dx / d) * m; z = s.z + (dz / d) * m }
    }
    return { x, z }
  }
  private placeNear(lx: number, lz: number) {
    for (let i = 0; i < 12; i++) {
      const a = i * 0.9, x = lx + Math.sin(a) * 4, z = lz + Math.cos(a) * 4
      if (waterDepth(x, z) < 0.1 && !inCottage(x, z)) { this.pos.set(x, height(x, z), z); this.speed = 0; return }
    }
  }

  /** put the legs, tail, head and body where the state says */
  private pose(t: number, moving: boolean) {
    const g = this.group; g.position.copy(this.pos); g.rotation.y = this.yaw
    const run = sm(2.2, 4.5, this.speed), gait = this.phase
    const sit = this.sit * (1 - this.sleep), lie = this.sleep
    // legs: a diagonal trot; the swing grows with speed
    const sw = (moving ? 0.55 + run * 0.5 : 0) * (1 - sit) * (1 - lie)
    const ph = [0, Math.PI, Math.PI, 0]
    this.legs.forEach((l, i) => {
      const front = i < 2
      let a = Math.sin(gait + ph[i]) * sw
      if (sit > 0.01 && !front) a = a * (1 - sit) - 1.15 * sit // hind legs fold under
      if (lie > 0.01) a = front ? 1.35 * lie : -1.2 * lie       // paws tucked
      l.rotation.x = a
      l.position.y = 0.26 - lie * 0.12 - (front ? 0 : sit * 0.1)
    })
    // body: a little bounce, the rear drops to sit, the whole thing settles to sleep
    const bounce = moving ? Math.abs(Math.sin(gait)) * (0.012 + run * 0.02) : 0
    const br = Math.sin(this.breath) * (lie > 0.3 ? 0.012 : 0.004)
    this.body.position.y = bounce - lie * 0.12 - sit * 0.05 + br
    this.body.rotation.x = -sit * 0.42 + (moving ? Math.sin(gait * 2) * 0.02 * run : 0)
    this.body.position.z = -sit * 0.03
    this.body.scale.set(1 + br * 2, 1 + br * 3, 1)
    // head: up and alert, turns to the nearest person, down on the paws asleep
    this.head.position.y = 0.46 + sit * 0.08 - lie * 0.17; this.head.position.z = 0.24 - lie * 0.02
    this.head.rotation.x = lie * 0.75 - sit * 0.1 + (moving ? 0.1 + Math.sin(gait * 2) * 0.03 : 0) - this.look * 0.3
    const toward = Math.max(-0.9, Math.min(0.9, angDiff(this.yaw, this.bear))), nearP = this.group.userData.near ? 1 : 0
    this.head.rotation.y = (Math.sin(t * 0.7) * 0.12 + toward * (this.beside || this.happy > 0.4 || nearP ? 0.75 : 0.25)) * (1 - lie)
    if (this.beside) this.head.rotation.x -= 0.22 * this.sit // looking up at you
    this.head.rotation.z = this.happy * Math.sin(t * 5) * 0.08 * (1 - lie)
    // ears flop with the trot
    this.ears.forEach((e, i) => { const s = i === 0 ? -1 : 1; e.rotation.z = s * (0.45 - this.happy * 0.18 + (moving ? 0.35 * run + Math.sin(gait * 2 + i) * 0.12 : 0) + lie * 0.2); e.rotation.x = moving ? -Math.sin(gait * 2) * 0.12 : 0 })
    // eyes: closed asleep, a happy squint when petted
    const lid = Math.max(lie, this.mode === 'pet' ? 0.9 : 0, (Math.sin(t * 0.9) > 0.985 ? 1 : 0))
    this.lids.forEach((l) => { l.scale.y = 0.05 + lid * 1.0; l.position.y = 0.12 })
    // tail: a wag whose speed and sweep follow how happy it is; low and still when asleep
    const wg = this.wag
    this.tail.rotation.y = Math.sin(t * (8 + wg * 10)) * (0.25 + wg * 0.55) * (1 - lie * 0.7)
    this.tail.rotation.x = 0.35 + wg * 0.4 - lie * 0.6 + (moving ? 0.25 : 0)
    // tongue out when happy, panting after a run
    const pant = (this.happy > 0.55 || run > 0.6) && lie < 0.2
    this.tongue.visible = pant; if (pant) this.tongue.scale.set(1, 0.4 + 0.25 * Math.sin(t * 14), 1.6)
  }

  dispose() { /* meshes live and die with the scene */ }
  /** is x,z close enough to Paapie to pet it? */
  distTo(x: number, z: number) { return Math.hypot(x - this.pos.x, z - this.pos.z) }
  get fetching() { return this.mode === 'chase' || this.mode === 'carry' || this.ball.t < 1 }
  get sleeping() { return this.sleep > 0.5 }
  private tmpV = new THREE.Vector3()
  /** where the dog's head is, for a heart */
  headPos() { return this.tmpV.set(this.pos.x, this.pos.y + 0.85, this.pos.z) }
}

/** whichever of you is closer to p */
function nearestOf(a: Person, b: Person | null, p: THREE.Vector3): Person {
  return b && Math.hypot(b.x - p.x, b.z - p.z) < Math.hypot(a.x - p.x, a.z - p.z) ? b : a
}
