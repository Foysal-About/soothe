import * as THREE from 'three'
import { Goat } from '../character/proc/Goat'
import { LEGS, Puppy } from '../character/proc/Puppy'
import { sound } from '../audio/sound'
import type { NetState } from '../net/state'
import type { Ball } from './ball'
import { COTTAGE, COTTAGE_K, cottageLocal, cottageWorld, inCottage } from './landmarks'
import { WORLD, edgeR, height, slope, waterDepth } from './terrain'
import type { Solid } from './vegetation'

const clamp = THREE.MathUtils.clamp
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt))
const rr = (a: number, b: number) => a + Math.random() * (b - a)

/** what Paapie is doing, as sent to the other screen (a small integer) */
export const ACT = { STAND: 0, SIT: 1, LIE: 2, SLEEP: 3, SNIFF: 4, SCRATCH: 5, WATCH: 6, PLAY: 7, PET: 8, GREET: 9, PICKUP: 10, DROP: 11, ALERT: 12, CARRY: 13 } as const
/** what makes one pet differ from another on the same brain: its body, its wire keys, its voice, where it lives */
export interface PetKind {
  body: () => Puppy
  /** the NetState key prefix: 'p' (pt, px, pz, py, pa, pf) for Paapie, 'q' for Clover */
  key: 'p' | 'q'
  /** chases the ball */
  fetch: boolean
  voice: (kind: 'yip' | 'happy', dist: number) => void
  /** where it starts and where it curls up by the fire, in cottage-local units */
  spawn: [number, number]; hearth: [number, number]
}
export const PAAPIE: PetKind = { body: () => new Puppy(), key: 'p', fetch: true, voice: (k, d) => sound.pup(k, d), spawn: [3, 8], hearth: [0.15, -1.45] }
/** Clover the goat kid: no fetching, a high little bleat (the sheep's recording, sped up), naps beside Paapie at the fire */
export const CLOVER: PetKind = { body: () => new Goat(), key: 'q', fetch: false, voice: (k, d) => sound.baa(d, 0, k === 'happy' ? 1.6 : 1.45), spawn: [-3, 8], hearth: [0.9, -1.3] }
export interface Person { x: number; y?: number; z: number }
export interface Ctx {
  me: THREE.Vector3; meYaw: number; meMoving: boolean; mePosture: string
  other: THREE.Vector3 | null
  ball: Ball
  spots: THREE.Vector3[]; trees: Solid[]; butterflies: THREE.Vector3[]
  night: number
}

/**
 * Paapie. One screen (the authority: the first partner, or you when alone) runs the brain and tells the other the few
 * things it needs (position, heading, what it is doing, whether it is following). The other screen animates the same dog.
 * The body is a `Puppy` (src/character/proc/Puppy.ts), built like Pip and Prom; this class only decides what it is doing
 * and hands the animation a few weights each frame.
 */
export class Paapie {
  readonly group = new THREE.Group()
  readonly pos = new THREE.Vector3(0, 0, 0)
  solids: Solid[] = []
  onHeart?: (p: THREE.Vector3) => void
  authority = true
  private ok = false
  // ---- state shared by the brain and the animation
  act: number = ACT.STAND; private actT = 0
  private yaw = 0; private speed = 0; private moved = 0
  private followOn = false; private followBy: 'me' | 'remote' = 'me'
  // ---- brain
  private st: 'think' | 'walk' | 'do' | 'react' | 'come' | 'play' = 'think'
  private doT = 0; private after: (() => void) | null = null
  private goal: THREE.Vector3 | null = null; private goalSpeed = 0; private walkT = 0
  private lookRef: THREE.Vector3 | null = null
  private fph = 0; private fphT = 0; private seenSeq = 0
  private idleT = 0; private nextAsk = 40; private lastPick = ''
  private stuckT = 0; private stuckAt = new THREE.Vector3(); private stuckN = 0
  private playLeft = 0; private playAnchor = new THREE.Vector3()
  private reactT = 0; private yipT = 8; private stillT = 0; private joy = 0; private pantT = 0
  private target = new THREE.Vector3()
  // ---- the other screen's dog
  private net = { x: 0, z: 0, yaw: 0, vx: 0, vz: 0, t: 0, init: false }
  private sent = { t: -9, x: 1e9, z: 1e9, yaw: 0, act: -1, f: -1 }
  // ---- animation
  private pup!: Puppy
  private w = { sit: 0, lie: 0, sleep: 0, down: 0, scratch: 0, bow: 0, alert: 0, pet: 0, happy: 0 }
  private vS = 0; private clock = Math.random() * 20
  private lookYaw = 0; private lookPitch = 0
  private tmpV = new THREE.Vector3(); private prev = new THREE.Vector3(); private lookV = new THREE.Vector3(); private lookP = new THREE.Vector3()
  private gh = [0, 0, 0, 0]

  readonly kind: PetKind
  constructor(_shells = 5, kind: PetKind = PAAPIE) {
    this.kind = kind
    try { this.build(); this.ok = true } catch (e) { console.warn('Pet model failed', e) }
    this.pos.set(COTTAGE.x + kind.spawn[0], 0, COTTAGE.z + kind.spawn[1]); this.pos.y = height(this.pos.x, this.pos.z)
    if (!this.valid(this.pos.x, this.pos.z)) this.placeNear({ x: this.pos.x, z: this.pos.z })
    this.group.position.copy(this.pos)
  }

  /* ================================================================== the model ================================================================== */

  private build() {
    this.pup = this.kind.body(); this.group.add(this.pup.root)
    this.group.updateMatrixWorld(true)
  }

  /* ================================================================== what happens to it ================================================================== */

  get fetching() { return this.fph > 0 }
  get following() { return this.followOn }
  get sleeping() { return this.act === ACT.SLEEP }
  distTo(x: number, z: number) { return Math.hypot(x - this.pos.x, z - this.pos.z) }
  headPos() { return this.tmpV.set(this.pos.x, this.pos.y + 0.5, this.pos.z) }
  mouthWorld(out: THREE.Vector3) { this.pup.mouth.getWorldPosition(out); return out }
  setAuthority(a: boolean) { if (a !== this.authority) { this.authority = a; this.st = 'think'; this.goal = null; this.net.init = false } }

  /** petted: a happy wiggle, eyes closed (the brain's screen decides; the other one sees the activity) */
  pet(secs = 3.4) {
    if (!this.authority || this.fph > 0) return
    this.beginDo(ACT.PET, secs); this.kind.voice('happy', 0)
  }
  get heading() { return this.yaw }
  /** curl up where it is and fall asleep (a player is lying down beside it); only the screen that runs the brain acts */
  snooze(secs = 300) {
    if (!this.authority || this.fph > 0) return
    this.followOn = false; this.goal = null
    this.beginDo(ACT.LIE, 3.5, null, () => this.beginDo(ACT.SLEEP, secs))
  }
  /** a whistle from 'me' or the 'remote' player: Paapie looks up, gets excited and comes; a second whistle sends it off to play */
  hear(by: 'me' | 'remote') {
    if (!this.authority) return
    if (this.followOn) { this.followOn = false; this.fph = 0; this.beginDo(ACT.PLAY, 1.8); this.kind.voice('yip', 0); return }
    this.followBy = by; this.fph = 0; this.st = 'react'; this.reactT = this.act === ACT.SLEEP || this.act === ACT.LIE ? 0.6 : 0.3; this.goal = null; this.setAct(ACT.ALERT)
  }
  /** what the other screen's dog sent */
  receive(s: NetState, now: number) {
    const k = this.kind.key, v = (f: string) => (s as unknown as Record<string, number | undefined>)[k + f]
    if (this.authority || !v('t')) return
    const n = this.net, x = v('x') ?? 0, z = v('z') ?? 0
    if (!n.init || Math.hypot(x - this.pos.x, z - this.pos.z) > 8) { this.pos.set(x, height(x, z), z); this.yaw = v('y') ?? 0; n.vx = n.vz = 0; n.init = true }
    else if (n.t > 0 && now - n.t > 0.02) { n.vx = (x - n.x) / (now - n.t); n.vz = (z - n.z) / (now - n.t) }
    n.x = x; n.z = z; n.yaw = v('y') ?? 0; n.t = now
    if ((v('a') ?? 0) !== this.act) this.setAct(v('a') ?? 0)
    this.followOn = !!v('f')
  }
  /** what to send this frame (only when something changed, plus a slow heartbeat), or null */
  payload(now: number): Partial<NetState> | null {
    if (!this.authority) return null
    const s = this.sent, moved = Math.hypot(this.pos.x - s.x, this.pos.z - s.z), f = this.followOn ? 1 : 0
    const due = now - s.t > 1.5 || (now - s.t > 0.15 && (moved > 0.07 || this.act !== s.act || f !== s.f || Math.abs(angDiff(this.yaw, s.yaw)) > 0.1))
    if (!due) return null
    s.t = now; s.x = this.pos.x; s.z = this.pos.z; s.yaw = this.yaw; s.act = this.act; s.f = f
    const k = this.kind.key
    return { [k + 't']: 1, [k + 'x']: this.pos.x, [k + 'z']: this.pos.z, [k + 'y']: Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw)), /* wrapped: the wire clamps to ±10 */ [k + 'a']: this.act, [k + 'f']: f } as Partial<NetState>
  }

  private setAct(a: number) { if (a !== this.act) { this.act = a; this.actT = 0 } }
  private beginDo(act: number, secs: number, look: THREE.Vector3 | null = null, then: (() => void) | null = null) {
    this.st = 'do'; this.doT = secs; this.after = then; this.lookRef = look; this.goal = null; this.setAct(act); this.stuckN = 0
  }

  /* ================================================================== the frame ================================================================== */

  update(dt: number, now: number, c: Ctx) {
    this.clock += dt; this.actT += dt
    this.prev.copy(this.pos)
    if (this.authority) this.brain(dt, now, c); else this.puppet(dt, now)
    this.moved = Math.hypot(this.pos.x - this.prev.x, this.pos.z - this.prev.z)
    this.pos.y = height(this.pos.x, this.pos.z)
    this.vS = damp(this.vS, this.moved / Math.max(dt, 1e-4), 9, dt)
    if (this.vS > 3) this.pantT = 7
    this.pantT = Math.max(0, this.pantT - dt)
    this.ballLogic(c.ball)
    if (this.ok) this.animate(dt, c)
  }

  /** the ball is in the mouth after a pickup and let go at the drop: the same rule on both screens, from the activity alone */
  private ballLogic(ball: Ball) {
    if (!this.kind.fetch) return
    const holding = this.act === ACT.CARRY || (this.act === ACT.PICKUP && this.actT > 0.42) || (this.act === ACT.DROP && this.actT < 0.34)
    if (holding && ball.state !== 'mouth') ball.toMouth()
    else if (!holding && ball.state === 'mouth') ball.dropAt(this.pos.x + Math.sin(this.yaw) * 0.55, this.pos.z + Math.cos(this.yaw) * 0.55)
  }

  /* ---------------------------------------------------------------- the other screen's dog ---------------------------------------------------------------- */
  private puppet(dt: number, now: number) {
    const n = this.net; if (!n.init) return
    const age = Math.min(0.35, Math.max(0, now - n.t)) // carry on at the last speed until the next packet
    const k = 1 - Math.exp(-dt * 9)
    this.pos.x += (n.x + n.vx * age - this.pos.x) * k; this.pos.z += (n.z + n.vz * age - this.pos.z) * k
    this.yaw += angDiff(this.yaw, n.yaw) * (1 - Math.exp(-dt * 8))
  }

  /* ---------------------------------------------------------------- the brain ---------------------------------------------------------------- */
  private valid(x: number, z: number) {
    if (edgeR(x, z) > WORLD.edge - 8) return false
    if (waterDepth(x, z) > 0.12 || slope(x, z) > 0.5 || inCottage(x, z)) return false
    const l = cottageLocal(x, z); if (l.lx > -9.4 && l.lx < 4 && l.lz > -12.7 && l.lz < 3.4 && (l.lx < -2 || l.lz < -2)) return false // the annex and back wing
    return Math.hypot(x - COTTAGE.x, z - COTTAGE.z) / COTTAGE_K >= 5.4 // the house is for following into
  }
  private randomGoal(around: Person, minR: number, maxR: number) {
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * 6.283, r = rr(minR, maxR), x = around.x + Math.sin(a) * r, z = around.z + Math.cos(a) * r
      if (this.valid(x, z)) return this.tmpV.set(x, 0, z)
    }
    return null
  }
  private brain(dt: number, now: number, c: Ctx) {
    const me = c.me, other = c.other, ball = c.ball
    const dMe = Math.hypot(me.x - this.pos.x, me.z - this.pos.z), dOt = other ? Math.hypot(other.x - this.pos.x, other.z - this.pos.z) : 1e9
    const near: Person = other && dOt < dMe ? other : me, dNear = Math.min(dMe, dOt)
    if (c.meMoving) this.stillT = 0; else this.stillT += dt
    this.yipT -= dt

    // a ball was thrown: Paapie notices it (once per throw)
    if (this.kind.fetch && ball.seq !== this.seenSeq && this.fph === 0 && (ball.state === 'air' || ball.state === 'rest') && this.st !== 'react') {
      this.seenSeq = ball.seq; this.fph = 1; this.fphT = this.act === ACT.SLEEP ? 0.9 : 0.5; this.goal = null; this.st = 'think'; this.setAct(ACT.ALERT); this.lookRef = ball.mesh.position
    }

    if (this.fph > 0) {
      const thrower: Person = ball.thrower === 'remote' && other ? other : me
      this.fphT -= dt
      let goal: THREE.Vector3 | null = null, want = 0
      if (this.fph === 1) { if (this.fphT <= 0) { this.fph = 2; this.fphT = 16 } }
      else if (this.fph === 2) { // run to the ball
        const bp = ball.mesh.position, d = Math.hypot(bp.x - this.pos.x, bp.z - this.pos.z)
        if (ball.state === 'hand' || ball.state === 'none' || ball.state === 'mouth') { this.fph = 0; this.lookRef = null }
        else if (d < 0.45 && ball.speed < 1) { this.fph = 3; this.fphT = 0.85; this.setAct(ACT.PICKUP); this.lookRef = null }
        else { goal = this.target.set(bp.x, 0, bp.z); want = d > 10 ? 6.2 : d > 3 ? 5.0 : 2.6; this.setAct(ACT.STAND); this.lookRef = bp; if (this.fphT <= 0) { this.fph = 0; this.lookRef = null } }
      } else if (this.fph === 3) { if (this.fphT <= 0) { this.fph = 4; this.fphT = 22; this.setAct(ACT.CARRY) } }
      else if (this.fph === 4) { // bring it back and stop a comfortable way off
        const d = Math.hypot(thrower.x - this.pos.x, thrower.z - this.pos.z)
        if (d < 2.1 || this.fphT <= 0) { this.fph = 5; this.fphT = 0.95; this.setAct(ACT.DROP) }
        else { goal = this.target.set(thrower.x, 0, thrower.z); want = d > 8 ? 4.6 : d > 3.5 ? 3.0 : 1.7 }
      } else if (this.fph === 5) { // lower the head and let go
        this.faceTo(thrower.x, thrower.z, dt)
        if (this.fphT <= 0) { this.fph = 6; this.fphT = 3.4; this.setAct(ACT.GREET); this.kind.voice('happy', dMe); this.onHeart?.(this.headPos()) }
      } else if (this.fph === 6) { this.faceTo(thrower.x, thrower.z, dt); if (this.fphT <= 0) { this.fph = 0; this.st = 'think'; this.setAct(ACT.STAND); this.idleT = 0; this.nextAsk = now + rr(30, 60) } }
      this.drive(dt, goal, want)
      return
    }

    if (this.st === 'react') { // the whistle: look toward them, perk up, then run
      this.reactT -= dt
      const by: Person = this.followBy === 'remote' && other ? other : me
      this.faceTo(by.x, by.z, dt); this.lookRef = this.lookV.set(by.x, (by.y ?? 0) + 1.3, by.z)
      if (this.reactT <= 0) { this.st = 'come'; this.walkT = 0; this.lookRef = null; this.kind.voice('yip', dMe) }
      this.drive(dt, null, 0); return
    }
    if (this.st === 'come') {
      const by: Person = this.followBy === 'remote' && other ? other : me, d = Math.hypot(by.x - this.pos.x, by.z - this.pos.z)
      this.walkT += dt; this.setAct(ACT.STAND)
      if (d > 45) { // far away: it bursts in from the edge of view
        const ux = (this.pos.x - by.x) / d, uz = (this.pos.z - by.z) / d, x = by.x + ux * 28, z = by.z + uz * 28
        if (this.valid(x, z)) { this.pos.set(x, height(x, z), z); this.speed = 0 }
      }
      if (d < 3.8 || this.walkT > 30) { this.followOn = true; this.beginDo(ACT.GREET, 2.2); this.kind.voice('happy', d); this.onHeart?.(this.headPos()) }
      else { this.drive(dt, this.target.set(by.x, 0, by.z), d > 14 ? 11 : d > 6 ? 7.5 : 4.5); return }
    }

    if (this.st === 'do') {
      this.doT -= dt
      if (this.act === ACT.PET || this.act === ACT.GREET) this.faceTo(near.x, near.z, dt)
      if (this.act === ACT.WATCH && !this.lookRef) this.faceTo(near.x, near.z, dt * 0.3)
      if (this.doT <= 0) { const a = this.after; this.after = null; this.st = 'think'; this.lookRef = null; a?.() }
      this.drive(dt, null, 0); return
    }

    if (this.followOn) this.follow(dt, c); else this.wild(dt, now, c, near, dNear)
  }

  private follow(dt: number, c: Ctx) {
    const lead: Person = this.followBy === 'remote' && c.other ? c.other : c.me
    const lx = lead.x, lz = lead.z, d = Math.hypot(lx - this.pos.x, lz - this.pos.z)
    const leaderMoving = lead === c.me ? c.meMoving : true
    let goal: THREE.Vector3 | null = null, want = 0
    const inL = inCottage(lx, lz), inD = inCottage(this.pos.x, this.pos.z)
    if (d > 60) this.placeNear(lead)
    if (inL !== inD) { // through the door, whichever way you went
      const door = cottageWorld(1.0, inL ? 3.4 : 1.4), inner = cottageWorld(1.0, 1.5), porch = cottageWorld(1.0, 3.4)
      const w = inL ? (Math.hypot(this.pos.x - door.x, this.pos.z - door.z) > 1.1 ? door : inner) : (Math.hypot(this.pos.x - door.x, this.pos.z - door.z) > 1.0 ? door : porch)
      goal = this.target.set(w.x, 0, w.z); want = 2.4; this.idleT = 0
    } else if (inL && inD && lead === c.me && this.stillT > 7 && d < 6) { // you have settled indoors: curl up by the fire
      const h = cottageWorld(this.kind.hearth[0], this.kind.hearth[1])
      if (Math.hypot(h.x - this.pos.x, h.z - this.pos.z) > 0.4) { goal = this.target.set(h.x, 0, h.z); want = 1.6; this.idleT = 0 }
      else { this.hold(dt, 5, ACT.LIE, ACT.SLEEP); return }
    } else if (d > 5.0 || (leaderMoving && d > 3.9)) {
      // trail about three metres behind, on the side it is already on: not at heel
      const a = Math.atan2(this.pos.x - lx, this.pos.z - lz)
      goal = this.target.set(lx + Math.sin(a) * 3.1, 0, lz + Math.cos(a) * 3.1); want = clamp(0.9 + (d - 3.8) * 0.65, 0.9, 5.4); this.idleT = 0
      this.setAct(ACT.STAND); this.lookRef = null
    } else {
      // near enough: it settles, watches you, sits, and lies down if you stay put; it comes in close if you crouch to it
      const crouched = lead === c.me && (c.mePosture === 'crouch' || c.mePosture === 'sit') && d < 6
      if (crouched && this.stillT > 0.6 && d > 1.5) { goal = this.target.set(lx + Math.sin(c.meYaw) * 0.9, 0, lz + Math.cos(c.meYaw) * 0.9); want = 2.2; this.idleT = 0 }
      else if (crouched && this.stillT > 0.6) { this.drive(dt, null, 0); this.setAct(ACT.GREET); this.faceTo(lx, lz, dt); return }
      else { this.hold(dt, 3, ACT.SIT, ACT.LIE, lead); return }
    }
    this.drive(dt, goal, want)
  }

  /** stay put: stand, sit after `sitAfter` s, lie down (or sleep) a while later; looks at `look` */
  private hold(dt: number, sitAfter: number, sitAct: number, lieAct: number, look?: Person) {
    this.idleT += dt; this.goal = null
    this.drive(dt, null, 0)
    if (look) { this.faceTo(look.x, look.z, dt * 0.35); this.lookRef = this.lookV.set(look.x, (look.y ?? 0) + 1.3, look.z) } else this.lookRef = null
    const a = this.idleT > sitAfter + 22 ? lieAct : this.idleT > sitAfter ? sitAct : ACT.STAND
    if (a !== this.act) this.setAct(a)
    if (lieAct === ACT.SLEEP && this.idleT > 6) this.setAct(ACT.SLEEP)
  }

  /** the independent life: wander, sniff, watch, rest, scratch, play, now and then come over */
  private wild(dt: number, now: number, c: Ctx, near: Person, dNear: number) {
    if (this.st === 'walk') {
      this.walkT += dt
      const g = this.goal, arrived = !g || Math.hypot(g.x - this.pos.x, g.z - this.pos.z) < 0.55
      if (arrived || this.walkT > 30 || this.stuckN >= 1) {
        const a = this.after; this.after = null; this.st = 'think'; this.goal = null
        if (a && arrived) { a(); return }
        this.stuckN = 0
      } else { this.drive(dt, g, this.goalSpeed); return }
    }
    if (this.st === 'play') { // zoomies: a few quick laps close by
      this.playLeft -= dt
      if (this.playLeft <= 0 || this.stuckN >= 1) { this.stuckN = 0; this.beginDo(ACT.STAND, 2.0); return }
      if (!this.goal || Math.hypot(this.goal.x - this.pos.x, this.goal.z - this.pos.z) < 0.7) { const g = this.randomGoal(this.playAnchor, 1.5, 4.5); this.goal = (g ?? this.playAnchor).clone() }
      this.drive(dt, this.goal, 5.4); return
    }
    // ---- decide something new
    this.idleT = 0; this.stuckN = 0; this.goal = null; this.lookRef = null
    if (dNear > 95) { this.placeNear(near); return }
    if (dNear > 52) { const g = this.randomGoal(near, 8, 20); if (g) { this.go(g, 2.8, null); return } } // never lose you
    const opts: [number, string, () => void][] = []
    const W = (w: number, name: string, fn: () => void) => { if (name !== this.lastPick) opts.push([w, name, fn]) }
    const night = c.night
    W(26, 'wander', () => { const g = this.randomGoal(this.pos, 6, 20); if (g) this.go(g, Math.random() < 0.25 ? 2.3 : 1.1, null); else this.beginDo(ACT.STAND, 2) })
    W(14, 'sniff', () => this.beginDo(ACT.SNIFF, rr(3, 6)))
    W(12, 'flower', () => { const s = this.pickNear(c.spots, 30); if (s) this.go(new THREE.Vector3(s.x, 0, s.z), 1.2, () => this.beginDo(ACT.SNIFF, rr(3, 5), s)); else this.beginDo(ACT.SNIFF, 3) })
    W(9, 'tree', () => {
      const t = this.pickTree(c.trees)
      if (!t) { this.beginDo(ACT.SNIFF, 3); return }
      const a = Math.atan2(this.pos.x - t.x, this.pos.z - t.z), look = new THREE.Vector3(t.x, 0.3, t.z)
      this.go(new THREE.Vector3(t.x + Math.sin(a) * (t.r + 0.6), 0, t.z + Math.cos(a) * (t.r + 0.6)), 1.3, () => this.beginDo(ACT.SNIFF, rr(3, 5), look))
    })
    W(15, 'watch', () => this.beginDo(ACT.WATCH, rr(6, 14), new THREE.Vector3(this.pos.x + rr(-8, 8), 1.0, this.pos.z + rr(-8, 8))))
    W(10 + night * 30, 'rest', () => this.beginDo(ACT.LIE, rr(12, 30), null, Math.random() < 0.35 + night * 0.5 ? () => this.beginDo(ACT.SLEEP, rr(25, 60)) : null))
    W(7, 'scratch', () => this.beginDo(ACT.SCRATCH, rr(2.6, 4)))
    W(8, 'play', () => { if (Math.random() < 0.5) { this.st = 'play'; this.playLeft = rr(4, 6); this.playAnchor.copy(this.pos); this.setAct(ACT.STAND) } else this.beginDo(ACT.PLAY, rr(2.5, 4)) })
    const bug = this.pickNear(c.butterflies, 14); if (bug) W(11, 'bugs', () => this.beginDo(ACT.WATCH, rr(5, 9), bug))
    if (now > this.nextAsk && dNear < 45) W(40, 'ask', () => { // come over and ask for attention
      this.nextAsk = now + rr(45, 90)
      const a = Math.atan2(this.pos.x - near.x, this.pos.z - near.z), look = new THREE.Vector3(near.x, (near.y ?? 0) + 1.2, near.z)
      this.go(new THREE.Vector3(near.x + Math.sin(a) * 1.9, 0, near.z + Math.cos(a) * 1.9), 3.0, () => { this.beginDo(ACT.GREET, rr(5, 8), look); this.kind.voice('yip', dNear); this.joy = 1 })
    })
    if (!opts.length) { this.lastPick = ''; this.beginDo(ACT.STAND, 2); return }
    let sum = 0; for (const o of opts) sum += o[0]
    let r = Math.random() * sum, pick = opts[0]
    for (const o of opts) { r -= o[0]; if (r <= 0) { pick = o; break } }
    this.lastPick = pick[1]; pick[2]()
  }
  private go(g: THREE.Vector3, speed: number, after: (() => void) | null) { this.goal = g.clone(); this.goalSpeed = speed; this.after = after; this.st = 'walk'; this.walkT = 0; this.setAct(ACT.STAND); this.stuckAt.copy(this.pos); this.stuckT = 0; this.stuckN = 0 }
  private pickNear(list: THREE.Vector3[], r: number): THREE.Vector3 | null {
    let best: THREE.Vector3 | null = null, n = 0
    for (const v of list) if (Math.hypot(v.x - this.pos.x, v.z - this.pos.z) < r && this.valid(v.x, v.z) && Math.random() < 1 / ++n) best = v
    return best
  }
  private pickTree(list: Solid[]): Solid | null {
    let best: Solid | null = null, n = 0
    for (const t of list) if (t.r > 0.3 && Math.hypot(t.x - this.pos.x, t.z - this.pos.z) < 30 && this.valid(t.x, t.z) && Math.random() < 1 / ++n) best = t
    return best
  }
  private placeNear(p: Person) {
    for (let i = 0; i < 14; i++) { const a = i * 0.9, x = p.x + Math.sin(a) * 6, z = p.z + Math.cos(a) * 6; if (this.valid(x, z)) { this.pos.set(x, height(x, z), z); this.speed = 0; this.goal = null; this.st = 'think'; return } }
  }
  private faceTo(x: number, z: number, dt: number) { this.yaw += angDiff(this.yaw, Math.atan2(x - this.pos.x, z - this.pos.z)) * (1 - Math.exp(-dt * 4)) }

  /** the one place the dog moves: head for `goal` at `want` m/s (or stop), turning first, around the solids, never into water */
  private drive(dt: number, goal: THREE.Vector3 | null, want: number) {
    let sp = want
    if (goal && want > 0) {
      const dx = goal.x - this.pos.x, dz = goal.z - this.pos.z, dist = Math.hypot(dx, dz), a = Math.atan2(dx, dz), err = Math.abs(angDiff(this.yaw, a))
      if (dist < 0.4) sp = 0
      this.yaw += angDiff(this.yaw, a) * (1 - Math.exp(-dt * (sp > 2.5 ? 7 : 5)))
      if (err > 1.0) sp *= 0.25
      sp = Math.min(sp, dist * 4 + 0.3)
    } else sp = 0
    const k = sp > this.speed ? (this.st === 'come' ? 16 : 5) : 8
    this.speed = Math.abs(sp - this.speed) < k * dt ? sp : this.speed + Math.sign(sp - this.speed) * k * dt
    if (this.speed > 0.03) {
      const step = this.speed * dt
      let nx = this.pos.x + Math.sin(this.yaw) * step, nz = this.pos.z + Math.cos(this.yaw) * step
      for (const s of this.solids) { const dx = nx - s.x, dz = nz - s.z, m = s.r + 0.24; if (dx * dx + dz * dz < m * m) { const d = Math.hypot(dx, dz) || 0.001; nx = s.x + (dx / d) * m; nz = s.z + (dz / d) * m } }
      if (waterDepth(nx, nz) < 0.2 && edgeR(nx, nz) < WORLD.edge && Math.abs(height(nx, nz) - this.pos.y) < Math.max(step, 0.01) * 1.2) { this.pos.x = nx; this.pos.z = nz } else this.speed = 0
    }
    // stuck (a hedge, a fence line, the far side of the water)? count it, so the brain can give up on the goal
    if (goal && want > 0.5) {
      this.stuckT += dt
      if (this.stuckT > 1.6) { this.stuckN = Math.hypot(this.pos.x - this.stuckAt.x, this.pos.z - this.stuckAt.z) < 0.25 ? this.stuckN + 1 : 0; this.stuckAt.copy(this.pos); this.stuckT = 0 }
    } else { this.stuckT = 0; this.stuckAt.copy(this.pos) }
  }

  /* ================================================================== animation ================================================================== */

  private animate(dt: number, c: Ctx) {
    const w = this.w, t = this.clock, a = this.act
    this.group.position.copy(this.pos); this.group.rotation.y = this.yaw
    // ---- weights from the activity
    const still = this.vS < 0.2
    const tSit = (a === ACT.SIT || a === ACT.WATCH || a === ACT.SCRATCH || a === ACT.PET || (a === ACT.GREET && still)) ? 1 : 0
    const tLie = (a === ACT.LIE || a === ACT.SLEEP) ? 1 : 0
    w.sit = damp(w.sit, tSit * (1 - tLie), 5.5, dt); w.lie = damp(w.lie, tLie, 3.2, dt); w.sleep = damp(w.sleep, a === ACT.SLEEP ? 1 : 0, 1.4, dt)
    w.down = damp(w.down, (a === ACT.SNIFF || a === ACT.PICKUP || a === ACT.DROP) ? 1 : a === ACT.SLEEP ? 0.8 : a === ACT.LIE ? 0.15 : 0, a === ACT.PICKUP || a === ACT.DROP ? 9 : 5, dt)
    w.scratch = damp(w.scratch, a === ACT.SCRATCH ? 1 : 0, 6, dt)
    w.bow = damp(w.bow, a === ACT.PLAY ? 1 : 0, 6, dt)
    w.alert = damp(w.alert, (a === ACT.ALERT || a === ACT.WATCH || this.st === 'react') ? 1 : 0, 7, dt)
    w.pet = damp(w.pet, a === ACT.PET ? 1 : 0, 5, dt)
    const excite = (a === ACT.GREET || a === ACT.PET || a === ACT.PLAY || a === ACT.DROP || a === ACT.CARRY || this.joy > 0) ? 1 : (this.followOn && this.vS > 0.5 ? 0.5 : 0)
    w.happy = damp(w.happy, Math.max(excite, c.me.distanceTo(this.pos) < 2.4 ? 0.55 : 0), 3, dt)
    this.joy = Math.max(0, this.joy - dt * 0.3)
    const pant = this.pantT > 0 || a === ACT.GREET || a === ACT.PLAY || a === ACT.PET ? 1 : 0

    // ---- the ground under each paw
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw)
    LEGS.forEach((l, i) => {
      const x = this.pos.x + l.x * cy + l.z * sy, z = this.pos.z - l.x * sy + l.z * cy
      this.gh[i] = damp(this.gh[i], clamp(height(x, z) - this.pos.y, -0.25, 0.25), 14, dt)
    })
    this.look(dt, c)
    const yip = this.yipT > 7.7 ? 1 : 0
    this.pup.apply({
      dt, t, speed: this.vS, moved: this.moved, gh: this.gh, sit: w.sit, lie: w.lie, sleep: w.sleep, down: w.down, scratch: w.scratch, bow: w.bow, alert: w.alert,
      pet: w.pet, happy: w.happy, pant, yip, carry: a === ACT.CARRY || a === ACT.PICKUP, lookYaw: this.lookYaw, lookPitch: this.lookPitch,
    })
    this.group.updateMatrixWorld(true)
  }

  /** where the head and eyes point (you, the ball, a butterfly), in the dog's own frame */
  private look(dt: number, c: Ctx) {
    let tgt: THREE.Vector3 | null = this.lookRef
    if (!tgt && this.act !== ACT.SLEEP && this.act !== ACT.PICKUP && this.act !== ACT.DROP) {
      const dm = Math.hypot(c.me.x - this.pos.x, c.me.z - this.pos.z), dO = c.other ? Math.hypot(c.other.x - this.pos.x, c.other.z - this.pos.z) : 1e9
      const n = dO < dm ? c.other! : c.me
      if (Math.min(dm, dO) < 9 && this.vS < 1.5) tgt = this.lookP.set(n.x, n.y + 1.3, n.z)
    }
    let ty = 0, tp = 0
    if (tgt) {
      const dx = tgt.x - this.pos.x, dz = tgt.z - this.pos.z, dy = tgt.y - (this.pos.y + 0.55)
      ty = angDiff(this.yaw, Math.atan2(dx, dz)); tp = clamp(-Math.atan2(dy, Math.max(0.3, Math.hypot(dx, dz))), -0.6, 0.5)
      if (Math.abs(ty) > 2.2) ty = 0
    }
    if (this.act === ACT.SNIFF) { ty += Math.sin(this.clock * 0.9) * 0.4; tp = 0 }
    if (this.act === ACT.PICKUP || this.act === ACT.DROP) tp = 0
    this.lookYaw = damp(this.lookYaw, ty, 8, dt); this.lookPitch = damp(this.lookPitch, tp, 8, dt)
  }
}
