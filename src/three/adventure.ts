// Lumen Ridge, the couple's mountain expedition: six chapters, each one crossed together.
// This file is the gameplay (holding hands, climbing, the rope, checkpoints, progress); the land is ridge.ts and the
// meshes are ridgeScene.ts, loaded only when someone heads for the mountain.
import * as THREE from 'three'
import type { Game } from './game'
import type { RemotePlayer } from './multiplayer'
import type { AvatarFrame } from '../character/rig'
import { CHECKPOINTS, BASE_CAMP, ROPE, SUMMIT_SPOT, WALL, inRidge, ridgeDeck, ridgeZone, ropeAt, wallFaceX, type Zone } from './ridge'
import { height } from './terrain'
import { sound } from '../audio/sound'

/** what someone is doing on the mountain (sent as `am`) */
export const MODE = { none: 0, climb: 1, rope: 2, anchor: 3, boost: 4, pull: 5 } as const
export const CHAPTERS: { title: string; goal: string; solo: string }[] = [
  { title: 'The forest trail', goal: 'Walk the pine trail down to Silver Creek. Take each other’s hand on the way.', solo: 'Walk the pine trail down to Silver Creek.' },
  { title: 'Silver Creek', goal: 'Hop the stepping stones, then edge across the fallen log.', solo: 'Hop the stepping stones, then edge across the fallen log.' },
  { title: 'The swinging bridge', goal: 'Up the cliff path, then across the bridge over the gorge.', solo: 'Up the cliff path, then across the bridge over the gorge.' },
  { title: 'The granite wall', goal: 'One gives a boost; whoever is up first lowers the rope.', solo: 'Climb the granite wall by the old chain.' },
  { title: 'Above the falls', goal: 'One holds the rope while the other crosses, then swap.', solo: 'Cross the stream hand over hand on the rope.' },
  { title: 'Lumen Summit', goal: 'Walk up to the summit and take a photo together.', solo: 'Walk up to the summit and take a photo.' },
]
/** the zone both must reach to finish each chapter (the first one is the ford's east bank, checked by distance) */
const GOAL: Zone[] = ['valley', 'lower', 'north', 'upperN', 'upperS', 'summit']
const FORD = { x: -244.6, z: -39.2 }

/* the granite wall: a line of holds, and beside it the chain (alone) or the rope the first one up lowers */
export const HOLD_Z = 16.2, LINE_Z = 18.8
const BASE_Y = WALL.y0, TOP_H = WALL.y1 - WALL.y0 - 1.3 // feet height where the pull-up starts
const REACH = 1.95 // from the feet to the hands at full stretch
export const holdY = (k: number) => 14.7 + 0.5 * k // the lowest hold is out of reach from the ground: a boost, the rope or the chain
export const wallBase = (z: number) => ({ x: wallFaceX(BASE_Y) + 0.8, z })
const LIP = { x: WALL.x - 1.1, z: LINE_Z }
const POST_A = { x: ROPE.ax, z: ROPE.az + 1.5 }, POST_B = { x: ROPE.bx, z: ROPE.bz - 1.5 } // where you stand at each end
const ROPE_LEN = Math.hypot(ROPE.bx - ROPE.ax, ROPE.bz - ROPE.az)

/** where a climber's body is (feet height h above the wall's foot) and the two grips, the same maths on both screens */
export function climbPose(h: number, line: boolean, out: { pos: THREE.Vector3; grips: [THREE.Vector3, THREE.Vector3] }) {
  const y = BASE_Y + h, z = line ? LINE_Z : HOLD_Z, top = y + REACH
  out.pos.set(wallFaceX(Math.min(WALL.y1, y + 1)) + 0.42, y, z)
  const [gl, gr] = out.grips
  if (line) { // hand over hand on the rope: the hands take turns sliding up
    const fr = (h / 0.5) % 1
    gl.set(wallFaceX(top) + 0.12, top - 0.42 * fr, z); gr.set(wallFaceX(top) + 0.12, top - 0.42 * ((fr + 0.5) % 1), z)
  } else { // the left hand on the even holds, the right on the odd ones: each reaches up to the next as the body rises
    const kl = Math.floor((top - 14.7) / 1.0) * 2, kr = Math.floor((top - 15.2) / 1.0) * 2 + 1
    const yl = kl >= 0 ? Math.min(holdY(kl), WALL.y1 + 0.05) : top - 0.5, yr = kr >= 1 ? Math.min(holdY(kr), WALL.y1 + 0.05) : top - 0.5
    gl.set(wallFaceX(Math.min(WALL.y1, yl)) + 0.05, yl, z + 0.28); gr.set(wallFaceX(Math.min(WALL.y1, yr)) + 0.05, yr, z - 0.28)
  }
  return out
}
/** hanging under the stream rope at fraction t, travelling toward b (dir 1) or a (-1) */
export function ropePose(t: number, dir: number, out: { pos: THREE.Vector3; grips: [THREE.Vector3, THREE.Vector3] }) {
  const p = ropeAt(t); out.pos.set(p.x, p.y - 2.05, p.z)
  const step = 0.26 / ROPE_LEN, fr = ((t * ROPE_LEN) / 0.26) % 1, a = ropeAt(Math.min(1, Math.max(0, t + dir * step * (1 - fr)))), b = ropeAt(Math.min(1, Math.max(0, t - dir * step * fr)))
  out.grips[0].set(a.x + 0.05, a.y, a.z); out.grips[1].set(b.x - 0.05, b.y, b.z)
  return out
}

/** what the adventure panel shows */
export interface AdventureView { inRegion: boolean; place: string; chapter: number; title: string; goal: string; partner: string | null; prompt: { key: string; text: string } | null; hand: string | null; drag: string | null; done: boolean }

type Act = { text: string; run: () => void } | null
const near = (a: { x: number; z: number }, b: { x: number; z: number }, r: number) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2 < r * r
/** near, and not far above or below (one of you may be flying) */
const close = (a: THREE.Vector3, b: THREE.Vector3, r: number) => near(a, b, r) && Math.abs(a.y - b.y) < r
/** in the air the one pulled along flies at the leader's side, a hand between you (behind them, they would meet the trailing legs).
 * Both screens use it: the towed one steers there, the leader draws them there. */
export function towSpot(lead: { x: number; y: number; z: number }, yaw: number, slot: number, out: THREE.Vector3) {
  const side = slot === 0 ? -0.8 : 0.8, fx = Math.sin(yaw), fz = Math.cos(yaw)
  return out.set(lead.x - fx * 0.25 - fz * side, lead.y - 0.1, lead.z - fz * 0.25 + fx * side)
}

export class Adventure {
  /** chapters finished, 0..6; only ever grows (merged with the partner's) */
  ac = 0
  /** the rope at the wall has been lowered (merged with the partner's) */
  ropeDown = false
  mode: number = MODE.none
  /** climb: feet height above the wall's foot; rope: fraction along it */
  q = 0
  /** offering or holding a hand */
  hh = false
  /** we were hand in hand and neither let go on purpose: saved with the position, so signing back in puts you side by side again */
  together = false
  /** pulling the partner along by the hand (they follow behind, whatever they press, until someone lets go) */
  dg = false
  private free = false // being dragged, I pulled free: ignore their pull until they let go
  private line = false; private dir = 1; private modeT = 0; private from = new THREE.Vector3()
  private zone: Zone = 'valley'; private lastZone: Zone = 'valley'; private wetT = 0; private heldOnce = false; private offerT = 0
  holding = false; private wasIn = false; private bal = 0
  private me = { pos: new THREE.Vector3(), grips: [new THREE.Vector3(), new THREE.Vector3()] as [THREE.Vector3, THREE.Vector3] }
  private them = { pos: new THREE.Vector3(), grips: [new THREE.Vector3(), new THREE.Vector3()] as [THREE.Vector3, THREE.Vector3] }
  private handAt = new THREE.Vector3(); private grips: [THREE.Vector3, THREE.Vector3] | null = null
  private act: Act = null
  /** set by the scene module once it has loaded */
  scene: { update(dt: number, t: number, a: Adventure): void } | null = null
  private game: Game
  constructor(game: Game) { this.game = game }

  /* ---------------- who is where ---------------- */
  private get r(): RemotePlayer | null { const r = this.game.mp?.remote; return r && r.status === 'online' ? r : null }
  get solo() { return !this.r }
  private get name() { return this.game.mp?.name ?? 'your person' }
  private zoneOf(x: number, y: number, z: number) { return inRidge(x, z) ? ridgeZone(x, y, z) : null }
  /** both (or, alone, you) have reached a chapter's goal */
  private atGoal(i: number) {
    const ok = (p: THREE.Vector3) => i === 0 ? near(p, FORD, 7) && this.zoneOf(p.x, p.y, p.z) === 'valley' : this.zoneOf(p.x, p.y, p.z) === GOAL[i]
    const r = this.r
    if (!ok(this.game.ctl.pos) || (r && !ok(r.pos))) return false
    return i !== 0 || !r || this.heldOnce
  }
  get taut() { const r = this.r; return !r || this.ac > 4 || (r.adv.am === MODE.anchor && (near(r.pos, POST_A, 2.4) || near(r.pos, POST_B, 2.4))) }

  /* ---------------- input ---------------- */
  /** E: the action on offer, if any */
  interact() { const a = this.act; if (!a) return false; a.run(); return true }
  /** Q: offer a hand, take the one offered, or let go */
  hand() {
    const r = this.r, c = this.game.ctl
    if (this.hh) { this.hh = false; this.together = false; if (this.holding) this.game.mp?.onNote?.('You let go.'); this.holding = false; return }
    if (!r) { this.game.mp?.onNote?.(`${this.name} isn't here right now.`); return }
    if (this.mode || c.seat || c.flying) return
    this.hh = true; this.offerT = 0
    if (!(r.adv.hh && near(r.pos, c.pos, 3))) { c.emote = { n: 'reach', t: 0, d: 1.4 }; c.emoteSeq++ }
  }

  /** being pulled along by the partner right now */
  private get dragged() { const r = this.r; return !!r && !!r.adv.dg && !this.free && close(r.pos, this.game.ctl.pos, 5) }
  /** I am pulling them through the air: my screen draws them at my side */
  get towing() { const r = this.r, c = this.game.ctl; return this.dg && c.flying && !!r && r.flies && close(r.netPos, c.pos, 5 + c.speed) }
  /** F while pulled along: let go of their hand first, then the wings do what they always do */
  beforeFlight() { if (this.dragged) { this.free = true; this.game.mp?.emit('letgo'); this.game.mp?.onNote?.('You let go.') } }
  private towAt = new THREE.Vector3(); private towed = false
  /** G: take their hand and pull them along, let go, or (when you are the one pulled) pull free */
  drag() {
    const r = this.r, c = this.game.ctl
    if (this.dg) { this.dg = false; this.game.mp?.onNote?.('You let go.'); return }
    if (this.dragged) { this.free = true; this.game.mp?.emit('letgo'); this.game.mp?.onNote?.('You pulled free.'); return } // tell the puller, or their screen keeps drawing your hand in theirs
    if (!r) { this.game.mp?.onNote?.(`${this.name} isn't here right now.`); return }
    if (this.mode || c.seat || r.adv.am) return
    if (!close(r.pos, c.pos, 2.5)) { this.game.mp?.onNote?.(`Get closer to ${this.name} first.`); return }
    this.dg = true; this.hh = false; this.holding = false
    c.emote = { n: 'reach', t: 0, d: 1 }; c.emoteSeq++
    this.game.mp?.onNote?.(`You take ${this.name}'s hand. Off you go.`)
  }

  /* ---------------- the frame ---------------- */
  /** runs before the controller: climbing and the rope move the body here; holding hands steers a follower. Returns the input to walk with. */
  pre(dt: number, inp: { x: number; y: number; run: boolean; fast?: boolean; kb?: boolean; lift: number }, camYaw: number) {
    const c = this.game.ctl, r = this.r
    this.modeT += dt
    if (this.mode === MODE.climb || this.mode === MODE.pull) this.climbStep(dt, inp.y)
    else if (this.mode === MODE.rope) this.ropeStep(dt, inp, camYaw)
    else if (this.mode === MODE.anchor) { const p = near(c.pos, POST_A, 3) ? POST_A : POST_B; c.held = { x: p.x, y: height(p.x, p.z), z: p.z, yaw: p === POST_A ? Math.PI : 0 }; if (Math.hypot(inp.x, inp.y) > 0.6) this.setMode(MODE.none) }
    else if (this.mode === MODE.boost && this.modeT > 1.6) { this.setMode(MODE.none); c.posture = 'stand' }
    // dragging: the puller lets go when apart or busy; the one pulled walks behind them, whatever they press
    if (r && !r.adv.dg) this.free = false
    // (flying keeps the hand: they are taken up with you. Measured from where their screen says they are, with room for the lag at speed)
    if (this.dg && (!r || this.mode || c.seat || r.adv.am || !close(r.netPos, c.pos, 5 + c.speed))) { this.dg = false; if (r) this.game.mp?.onNote?.(close(r.netPos, c.pos, 5 + c.speed) ? 'You let go.' : `${this.name} slipped free.`) }
    // pulled along by someone flying: up you go, towed at their side; when they land (or are gone) you glide down too
    const tow = this.dragged && !!r && r.flies && !this.mode && !c.seat && !c.held && !c.swimming
    if (tow && !c.flying) c.liftOff()
    if (tow && c.flyPhase === 'landing') c.flyPhase = 'air' // a late packet dropped the tow for a moment: back up beside them, no yo-yo
    if (tow && c.flyPhase === 'air') {
      const s = towSpot(r.pos, r.yaw, this.game.mySlot, this.towAt)
      c.tow = { x: s.x, y: s.y, z: s.z, yaw: r.yaw }; this.towed = true
      return { x: 0, y: 0, run: false, lift: 0 }
    }
    if (this.towed) { this.towed = false; c.tow = null; if (c.flyPhase === 'air' && !this.free) c.flyPhase = 'landing' } // only a tow I set (the chain sets its own)
    if (this.dragged && r && !this.mode && !c.seat && !c.flying) {
      this.hh = false; this.holding = false
      const back = 0.85, side = this.game.mySlot === 0 ? -0.3 : 0.3, fx = Math.sin(r.yaw), fz = Math.cos(r.yaw)
      const tx = r.pos.x - fx * back - fz * side, tz = r.pos.z - fz * back + fx * side
      const dx = tx - c.pos.x, dz = tz - c.pos.z, d = Math.hypot(dx, dz)
      if (d < 0.2) return { x: 0, y: 0, run: false, lift: 0 } // held: no wandering off
      const k = Math.min(1, d / 0.7), ux = dx / d, uz = dz / d, sn = Math.sin(camYaw), cs = Math.cos(camYaw)
      return { x: (-ux * cs + uz * sn) * k, y: (ux * sn + uz * cs) * k, run: r.speed > 2.6 || d > 2, fast: r.speed > 1.7 || d > 1.2, lift: 0 }
    }
    if (this.dg) inp = { ...inp, run: false } // pulling someone along: brisk at most
    // holding hands: let go when apart, jumping, sitting; follow when only the other one walks
    if (this.hh && r) {
      this.offerT += dt
      const was = this.holding
      this.holding = !!r.adv.hh && near(r.pos, c.pos, 3.4) && !this.mode && !r.adv.am && !c.seat && !c.air && !c.flying && !c.swimming
      if (this.holding && !was) { this.heldOnce = true; this.together = true; this.game.mp?.onNote?.(`Hand in hand with ${this.name}.`) }
      if (was && !this.holding) { this.hh = false; this.together = false; if (r.adv.hh) this.game.mp?.onNote?.('Your hands slipped apart.') }
      else if (!this.holding && this.offerT > 9) this.hh = false // nobody took it: lower the hand
      if (this.holding && Math.hypot(inp.x, inp.y) < 0.15 && r.speed > 0.4) { // they lead: walk at their side
        const side = this.game.mySlot === 0 ? -0.72 : 0.72, rx = -Math.cos(r.yaw), rz = Math.sin(r.yaw)
        const tx = r.pos.x + rx * side + Math.sin(r.yaw) * 0.25 * r.speed, tz = r.pos.z + rz * side + Math.cos(r.yaw) * 0.25 * r.speed
        const dx = tx - c.pos.x, dz = tz - c.pos.z, d = Math.hypot(dx, dz)
        if (d > 0.2) {
          const k = Math.min(1, d / 0.9), ux = dx / d, uz = dz / d, sn = Math.sin(camYaw), cs = Math.cos(camYaw)
          return { x: (-ux * cs + uz * sn) * k, y: (ux * sn + uz * cs) * k, run: r.speed > 2.8 || d > 2.5, fast: r.speed > 1.8 || d > 1.5, lift: 0 }
        }
      }
    } else if (r && this.together && !this.hh && !this.mode && near(r.pos, c.pos, 3)) { this.hh = true; this.offerT = 0 } // reunited: hold out a hand again
    else if (!r) { this.holding = false; if (this.hh && !this.mode) this.hh = false }
    if (this.mode) return { x: 0, y: 0, run: false, lift: 0 }
    if (this.holding) { const sp = r?.speed ?? 0; inp = { ...inp, run: inp.run && sp > 2.8, fast: (inp.run || !!inp.fast) && sp > 1.8 } } // hand in hand you keep their pace: a stroll, unless they hurry
    return inp
  }

  /** after the controller: zones, checkpoints, chapters, the balancing arms, hand IK, and what E offers next */
  post(dt: number, frame: AvatarFrame) {
    const g = this.game, c = g.ctl, p = c.pos, r = this.r
    const inn = inRidge(p.x, p.z)
    if (inn !== this.wasIn) { this.wasIn = inn; if (inn && !this.scene) g.loadRidge() }
    c.canJump = !this.mode
    if (inn) {
      const z = ridgeZone(p.x, p.y, p.z); this.zone = z
      if (!c.swimming && !c.air && !this.mode && height(p.x, p.z) > -2.3) this.lastZone = z
      // a slip into the creek, the gorge or the stream: back to the last safe spot after a moment
      if (c.swimming) { if ((this.wetT += dt) > 1.1) this.recover('Back on the trail. The water up here is cold.') } else this.wetT = 0
    }
    // a chapter is done when you are both through it
    if (this.ac < 6 && this.ac !== 5 && this.atGoal(this.ac)) this.finish()
    if (r && r.adv.ac > this.ac) { this.ac = Math.min(6, r.adv.ac); g.onAdventure?.() }
    if (r && r.adv.rd) this.ropeDown = true
    // pose overlays: grips on the wall, the rope, the bridge rails or out wide on the log; one hand in theirs
    this.grips = null; frame.hang = 0
    if (this.mode === MODE.climb || this.mode === MODE.pull || this.mode === MODE.rope) { this.grips = this.me.grips; frame.hang = this.mode === MODE.pull ? Math.max(0, 1 - this.modeT * 1.4) : 1; frame.phase = this.q * (this.mode === MODE.rope ? ROPE_LEN * 2.4 : 2.6) }
    else if (this.mode === MODE.anchor) { const a = ropeAt(near(p, POST_A, 3) ? 0.03 : 0.97); this.me.grips[0].set(a.x + 0.08, a.y - 0.6, a.z); this.me.grips[1].set(a.x - 0.08, a.y - 0.75, a.z + (a.z > p.z ? -0.35 : 0.35)); this.grips = this.me.grips }
    else if (this.mode === MODE.boost) { const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw); this.me.grips[0].set(p.x + fx * 0.45 - fz * 0.1, p.y + 0.55, p.z + fz * 0.45 + fx * 0.1); this.me.grips[1].set(p.x + fx * 0.45 + fz * 0.1, p.y + 0.55, p.z + fz * 0.45 - fx * 0.1); this.grips = this.me.grips }
    else if (inn && !c.air) this.deckArms(dt, frame)
    if (this.grips) frame.grips = this.grips
    if (this.holding && r) {
      this.handAt.set((p.x + r.pos.x) / 2, Math.max(p.y, r.pos.y) + g.avatar.height * 0.47, (p.z + r.pos.z) / 2)
      frame.hand = { side: g.mySlot === 0 ? 'r' : 'l', at: this.handAt }
    } else if (r && (this.dg || this.dragged)) { // one arm stretched between you (in the air, level between two bodies lying flat)
      this.handAt.set((p.x + r.pos.x) / 2, (c.flying ? (p.y + r.pos.y) / 2 : Math.max(p.y, r.pos.y)) + g.avatar.height * 0.5, (p.z + r.pos.z) / 2)
      frame.hand = { side: g.mySlot === 0 ? 'r' : 'l', at: this.handAt }
    }
    this.act = this.findAct()
  }

  /** the log wobbles under you, more the faster you go (too fast and you slip in); on the bridge the hands run along the rails */
  private deckArms(dt: number, frame: AvatarFrame) {
    const c = this.game.ctl, p = c.pos, d = ridgeDeck(p.x, p.z), g = this.me.grips
    const rx = -Math.cos(c.yaw), rz = Math.sin(c.yaw)
    if (d?.kind === 'log') {
      const sp = c.speed, t = c.t
      this.bal += (Math.sin(t * 2.3) * 0.5 + Math.sin(t * 5.1) * 0.25) * dt * (0.4 + sp * 0.9) - this.bal * dt * (sp < 1.4 ? 1.2 : 0.2)
      if (sp > 3) this.bal += Math.sign(this.bal || 1) * dt * 1.6
      if (Math.abs(this.bal) > 1) { this.bal = 0; c.ev.splash?.(p.x, p.z); this.recover('Splash! Slow steps on the log.'); return }
      const s = this.bal * 0.35
      g[0].set(p.x - rx * 0.78, p.y + 1.32 + s, p.z - rz * 0.78); g[1].set(p.x + rx * 0.78, p.y + 1.32 - s, p.z + rz * 0.78); frame.grips = g
    } else if (d?.kind === 'bridge') {
      const fz = Math.cos(c.yaw) >= 0 ? 0.25 : -0.25
      g[0].set(-300.78, p.y + 1.02, p.z + fz); g[1].set(-299.22, p.y + 1.02, p.z + fz); frame.grips = g
    } else this.bal *= Math.exp(-dt * 3)
  }

  /* ---------------- climbing ---------------- */
  private climbStep(dt: number, up: number) {
    const c = this.game.ctl
    if (this.mode === MODE.pull) { // over the lip: hands on top, a heave, a knee, then standing
      const k = Math.min(1, this.modeT / 1.05), e = k * k * (3 - 2 * k)
      const x = this.from.x + (LIP.x - this.from.x) * e, y = this.from.y + (WALL.y1 - this.from.y) * Math.min(1, e * 1.4) + Math.sin(Math.PI * e) * 0.15
      c.held = { x, y, z: this.from.z, yaw: -Math.PI / 2 }
      if (k >= 1) { c.held = null; c.pos.set(LIP.x, WALL.y1, this.from.z); this.setMode(MODE.none); c.posture = 'stand'; c.ev.message?.(this.solo ? 'Up. Catch your breath and enjoy the view.' : this.r && this.zoneOf(this.r.pos.x, this.r.pos.y, this.r.pos.z) === 'north' ? `You're up. Lower the rope for ${this.name}.` : `Together at the top of the wall.`) }
      return
    }
    const boosting = this.modeT < 0.7 && this.q < 1.1 && !this.line
    if (boosting) this.q = Math.min(1.1, this.q + dt * 1.8) // lifted by their hands
    else this.q = Math.max(0, Math.min(TOP_H, this.q + up * dt * (up > 0 ? 0.62 : 0.95)))
    climbPose(this.q, this.line, this.me)
    c.held = { x: this.me.pos.x, y: this.me.pos.y, z: this.me.pos.z, yaw: -Math.PI / 2 }
    if (this.q >= TOP_H - 1e-3) { this.from.copy(this.me.pos); this.setMode(MODE.pull) }
    else if (this.q <= 0 && up < -0.3 && this.modeT > 0.5) { const b = wallBase(this.me.pos.z); c.held = null; c.pos.set(b.x, height(b.x, b.z), b.z); this.setMode(MODE.none) }
    else if (!this.line && this.q < 1.0 && !boosting && up < -0.3) { const b = wallBase(this.me.pos.z); c.held = null; c.pos.set(b.x, height(b.x, b.z), b.z); this.setMode(MODE.none); c.ev.message?.('Down you hop.') }
  }
  private startClimb(line: boolean) {
    this.line = line; this.q = 0; this.hh = false; this.game.ctl.cancel(); this.setMode(MODE.climb)
  }

  /* ---------------- the stream rope ---------------- */
  private ropeStep(dt: number, inp: { x: number; y: number }, camYaw: number) {
    const c = this.game.ctl
    // W carries you the way the camera looks along the rope; S back
    const along = (ROPE.bz - ROPE.az) / ROPE_LEN, fz = Math.cos(camYaw), want = inp.y * Math.sign(fz * along || 1) * (Math.abs(fz) > 0.25 ? 1 : this.dir)
    if (!this.taut) { this.q += (this.dir > 0 ? -1 : 1) * dt * 0.12; if (this.modeT % 3 < dt) c.ev.message?.(`The rope sags. ${this.name} needs to hold it.`) }
    else this.q += want * dt * 0.55 / ROPE_LEN
    this.q = Math.max(0.03, Math.min(0.97, this.q))
    if (Math.abs(want) > 0.2) this.dir = Math.sign(want)
    ropePose(this.q, this.dir, this.me)
    c.held = { x: this.me.pos.x, y: this.me.pos.y, z: this.me.pos.z, yaw: this.dir > 0 ? Math.PI : 0 }
    const end = this.q >= 0.97 ? POST_B : this.q <= 0.03 ? POST_A : null
    if (end && this.modeT > 0.8) {
      c.held = null; c.pos.set(end.x, height(end.x, end.z), end.z); this.setMode(MODE.none)
      c.ev.message?.(end === POST_B && this.r && this.zoneOf(this.r.pos.x, this.r.pos.y, this.r.pos.z) === 'upperN' ? `Across. Hold the rope for ${this.name} now.` : 'Across, feet dry.')
    }
  }

  private setMode(m: number) {
    if (m === this.mode) return
    if (this.mode && !m) this.game.ctl.held = null
    this.mode = m; this.modeT = 0; this.game.mp?.sendNow()
  }
  /** a slip: back to the nearest checkpoint of the last zone you stood in */
  recover(text: string) {
    const c = this.game.ctl, p = c.pos; let best = CHECKPOINTS[0], bd = 1e9
    for (const k of CHECKPOINTS) if (k.zone === this.lastZone) { const d = Math.hypot(k.x - p.x, k.z - p.z); if (d < bd) { bd = d; best = k } }
    this.setMode(MODE.none); c.held = null; this.wetT = 0; this.bal = 0
    this.game.teleport(best.x, best.z, best.yaw); c.ev.message?.(text)
  }
  /** a saved spot on the mountain (maybe mid-climb or by a cliff) becomes the nearest checkpoint of its zone */
  static safeSpot(x: number, z: number, yaw: number) {
    if (!inRidge(x, z)) return { x, z, yaw }
    const zone = ridgeZone(x, height(x, z), z); let best = CHECKPOINTS[0], bd = 1e9
    for (const k of CHECKPOINTS) if (k.zone === zone) { const d = Math.hypot(k.x - x, k.z - z); if (d < bd) { bd = d; best = k } }
    return { x: best.x, z: best.z, yaw: best.yaw }
  }

  private finish() {
    const i = this.ac; this.ac = i + 1
    sound.chime(i === 5 ? 'bell' : 'soft')
    const c = this.game.ctl
    this.game.spawnHeart(new THREE.Vector3(c.pos.x, c.pos.y + 2, c.pos.z))
    const next = CHAPTERS[i + 1]
    c.ev.message?.(i === 5 ? 'The whole ridge, together. The summit is yours.' : `${CHAPTERS[i].title}: done. Next, ${next.title.toLowerCase()}.`)
    this.game.onAdventure?.()
    this.game.mp?.sendNow()
  }
  /** the photo button: at the summit, with both of you there, it closes the last chapter */
  onPhoto(fromPartner = false) {
    if (this.ac !== 5) return
    const r = this.r, c = this.game.ctl, here = (p: THREE.Vector3) => this.zoneOf(p.x, p.y, p.z) === 'summit'
    if (!here(c.pos) || (r && (!here(r.pos) || !near(r.pos, c.pos, 8)))) { if (!fromPartner) c.ev.message?.(r ? `Stand together at the summit for this one.` : 'Walk up to the summit first.'); return }
    this.finish()
    if (!fromPartner) this.game.mp?.emit('photo')
  }

  /* ---------------- what E offers ---------------- */
  private findAct(): Act {
    const g = this.game, c = g.ctl, p = c.pos, r = this.r, n = this.name
    if (this.mode === MODE.anchor) return { text: 'Let go of the rope', run: () => this.setMode(MODE.none) }
    if (this.mode || c.seat || c.flying || c.air || !inRidge(p.x, p.z)) return null
    const z = this.zone
    if (z === 'north') { // the foot of the wall
      const atHolds = near(p, wallBase(HOLD_Z), 1.8), atLine = near(p, wallBase(LINE_Z), 1.8)
      if (!r && (atHolds || atLine)) return { text: 'Climb the old chain', run: () => this.startClimb(true) }
      if (this.ropeDown && atLine) return { text: 'Climb the rope', run: () => this.startClimb(true) }
      if (r && (atHolds || atLine) && this.zoneOf(r.pos.x, r.pos.y, r.pos.z) === 'north' && near(r.pos, wallBase(HOLD_Z), 2.6) && !r.adv.am)
        return { text: `Give ${n} a boost`, run: () => { this.setMode(MODE.boost); c.cancel(); c.posture = 'crouch'; c.faceYaw = c.yaw = Math.atan2(r.pos.x - p.x, r.pos.z - p.z); g.mp?.emit('boost', { x: 1 }) } }
      if (r && atHolds) return { text: `Ask ${n} for a boost`, run: () => g.mp?.emit('boost', { x: 0 }) }
    }
    if (z === 'upperN' && r && !this.ropeDown && near(p, LIP, 2.2) && this.zoneOf(r.pos.x, r.pos.y, r.pos.z) === 'north')
      return { text: `Lower the rope for ${n}`, run: () => { this.ropeDown = true; g.mp?.emit('rope'); c.emote = { n: 'reach', t: 0, d: 1.6 }; c.emoteSeq++; sound.chime('soft') } }
    const atA = near(p, POST_A, 1.8), atB = near(p, POST_B, 1.8)
    if (atA || atB) {
      if (this.taut && (r ? !(r.adv.am === MODE.anchor && near(r.pos, p, 2)) : true)) return { text: 'Cross on the rope', run: () => { this.q = atA ? 0.03 : 0.97; this.dir = atA ? 1 : -1; this.hh = false; c.cancel(); this.setMode(MODE.rope) } }
      if (r) return { text: `Hold the rope for ${n}`, run: () => { c.cancel(); this.setMode(MODE.anchor) } }
    }
    return null
  }

  /** a partner's message about the mountain */
  onEvent(n: string, d: { x?: number }) {
    const r = this.r, c = this.game.ctl
    if (n === 'boost') {
      if (!d.x) { this.game.mp?.onNote?.(`${this.name} would like a boost up the wall.`); return }
      if (r && !this.mode && this.zone === 'north' && near(c.pos, wallBase(HOLD_Z), 2.8)) { // their hands make a step: up you go
        const b = wallBase(HOLD_Z); c.pos.set(b.x, height(b.x, b.z), b.z); this.startClimb(false); this.game.mp?.onNote?.(`${this.name} boosts you up. Hold on with W.`)
      }
    } else if (n === 'rope') { this.ropeDown = true; this.game.mp?.onNote?.(`${this.name} lowered the rope. Climb it at the wall's left side.`) }
    else if (n === 'photo') this.onPhoto(true)
    else if (n === 'letgo' && this.dg) { this.dg = false; this.game.mp?.onNote?.(`${this.name} pulled free.`) }
  }

  /** the partner's mountain pose: grips and hanging from what they send, the same maths as ours */
  remoteFrame(r: RemotePlayer, f: AvatarFrame) {
    const a = r.adv, t = this.them
    if (a.am === MODE.climb) { climbPose(a.aq, Math.abs(r.pos.z - LINE_Z) < Math.abs(r.pos.z - HOLD_Z), t); f.grips = t.grips; f.hang = 1; f.phase = a.aq * 2.6 }
    else if (a.am === MODE.rope) { ropePose(a.aq, Math.cos(r.yaw) < 0 ? 1 : -1, t); f.grips = t.grips; f.hang = 1; f.phase = a.aq * ROPE_LEN * 2.4 }
    else if (a.am === MODE.pull) { f.hang = 0.4 }
    else if (a.am === MODE.anchor) { const q = ropeAt(near(r.pos, POST_A, 3) ? 0.03 : 0.97); t.grips[0].set(q.x + 0.08, q.y - 0.6, q.z); t.grips[1].set(q.x - 0.08, q.y - 0.75, q.z + (q.z > r.pos.z ? -0.35 : 0.35)); f.grips = t.grips }
    if ((a.hh && this.holding) || (a.dg && this.dragged) || (this.dg && close(r.pos, this.game.ctl.pos, 5))) f.hand = { side: this.game.mySlot === 0 ? 'l' : 'r', at: this.handAt }
  }

  /** the optional fields this screen adds to its state message */
  /** saved with the position (rides in the retired kb field): chapters 0..6 | rope down | together */
  pack() { return this.ac | (this.ropeDown ? 8 : 0) | (this.together ? 16 : 0) }
  /** sign-in: pick up the saved chapters (mine and theirs, the higher one) and, if we were together, stand beside them */
  load(mine: { kb?: number } | null | undefined, other: { x: number; z: number; kb?: number } | null | undefined) {
    const a = mine?.kb ?? 0, b = other?.kb ?? 0
    this.ac = Math.min(6, Math.max(a & 7, b & 7)); this.ropeDown = !!((a | b) & 8)
    if (a & 16 && other) { this.together = true; const c = this.game.ctl; this.game.teleport(other.x + (this.game.mySlot === 0 ? -0.8 : 0.8), other.z + 0.2, c.yaw) }
  }
  payload() { return { kb: this.pack(), am: this.mode, aq: this.q, hh: this.hh ? 1 : 0, ac: this.ac, ...(this.dg ? { dg: 1 } : {}), ...(this.ropeDown ? { rd: 1 } : {}) } }

  /** the adventure panel */
  view(): AdventureView {
    const c = this.game.ctl, p = c.pos, inn = inRidge(p.x, p.z), r = this.game.mp?.remote, ch = Math.min(5, this.ac)
    const place = !inn ? '' : this.zone === 'valley' ? (p.x > -226 ? 'Base Camp' : p.x > -243 ? 'Pine Trail' : 'Silver Creek') : this.zone === 'lower' ? (p.y < 11 ? 'Cliff Path' : 'Gorge Rim') : this.zone === 'north' ? 'Granite Wall' : this.zone === 'upperN' ? 'Falls Trail' : this.zone === 'upperS' ? 'Upper Falls' : 'Lumen Summit'
    let partner: string | null = null
    if (r) {
      if (r.status !== 'online') partner = `${r.member.display} · away`
      else {
        const d = Math.hypot(r.pos.x - p.x, r.pos.z - p.z), a = r.adv
        partner = `${r.member.display} · ${this.holding ? 'hand in hand' : a.am === MODE.climb ? 'climbing' : a.am === MODE.rope ? 'on the rope' : a.am === MODE.anchor ? 'holding the rope' : d < 4 ? 'beside you' : d > 400 ? 'far away' : `${Math.round(d)} m away`}`
      }
    }
    const a = this.act, rr = this.r
    const hand = !rr || c.seat || this.mode ? null : this.holding ? 'Let go' : rr.adv.hh && near(rr.pos, p, 3) ? `Take ${this.name}'s hand` : this.hh ? 'Hand offered' : near(rr.pos, p, 6) ? 'Offer your hand' : null
    const drag = !rr || c.seat || this.mode ? null : this.dg ? 'Let go' : this.dragged ? 'Pull free' : near(rr.pos, p, 2.5) && !rr.adv.am ? `Drag ${this.name}` : null
    let prompt = a ? { key: 'E', text: a.text } : null
    if (!prompt && this.mode === MODE.climb) prompt = { key: 'W', text: this.q < 0.05 ? 'Climb (S to step down)' : 'Climb' }
    else if (!prompt && this.mode === MODE.rope) prompt = { key: 'W', text: 'Hand over hand' }
    else if (!prompt && inn && ridgeDeck(p.x, p.z)?.kind === 'log') prompt = { key: '', text: 'Slow steps. Running wobbles the log.' }
    else if (!prompt && inn && this.zone === 'valley' && near(p, FORD, 4)) prompt = { key: 'Space', text: 'Jump from stone to stone' }
    return { inRegion: inn, place, chapter: ch, title: CHAPTERS[ch].title, goal: this.solo ? CHAPTERS[ch].solo : CHAPTERS[ch].goal, partner, prompt, hand, drag, done: this.ac >= 6 }
  }
  /** the mountain chip: to base camp */
  static camp = { x: BASE_CAMP.x - 3, z: BASE_CAMP.z - 3, yaw: -2.2 }
  static summit = SUMMIT_SPOT
}
