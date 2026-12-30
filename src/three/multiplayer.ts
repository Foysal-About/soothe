import * as THREE from 'three'
import { Blink, POSTURES, applyEmote, applySwingLegs, clone, springPose, swimNow, zeroPose, type Pose } from '../character/pose'
import type { Member, NetState, Presence, ServerMsg } from '../net/state'
import type { NetLike } from '../net/loopback'
import type { Game } from './game'
import { defaultLook, hipPivot, type AvatarFrame, type Rig } from '../character/rig'
import { makeRig } from './skinned'
import { CHAR_IDS, defaultChar, makeCharacter, type CharId } from '../character/proc/registry'
import { gait } from '../character/gait'
import { height as groundY, waterDepth } from './terrain'
import { SUN_YAW } from './sky'
import { Picnic } from './picnic'
import { clearJournal, journalHooks, partnerWrote } from '../net/journal'
import { farmHub } from '../farm/hub'
import { SEASONS, SKY_KINDS, WEATHERS, getSettings, setSettings, type SkyKind, type Weather } from '../settings'
import { sound } from '../audio/sound'
import { stepPower } from '../audio/world'
import { towSpot } from './adventure'
import { fromWire, toWire, wirePlace } from './atlas'
import type { Ride } from './boat'
import { VK } from './vehicles/vehicle'
import { remember } from '../progress'

const DELAY = 130 // ms: render the partner slightly in the past so there are always two samples to blend (room for ~60 ms of network jitter)
const SEND_MS = 1000 / 15
const MAX_EXTRAP = 250
const MOMENTS: Record<string, string> = {
  hug: 'A warm hug with {n}.', smooch: 'A kiss with {n}.', slowdance: 'A slow dance with {n}.', stars: 'Looking up at the stars with {n}.',
  sunset: 'Watching the sunset with {n}.', picnic: 'A picnic with {n}.', flower: 'A flower between you and {n}.', campfire: 'A campfire with {n}.', cook: 'Cooking in the cottage kitchen with {n}.',
}
const WEATHER_NOTE: Record<Weather, string> = { clear: 'cleared the sky', rain: 'brought a gentle rain', snow: 'made it snow', mist: 'let the mist roll in', storm: 'called up a thunderstorm' }
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))

function labelSprite(text: string) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64
  const x = c.getContext('2d')!
  x.font = '600 28px Gabarito, system-ui, sans-serif'
  const w = Math.min(244, x.measureText(text).width + 36)
  x.fillStyle = 'rgba(251,244,228,.92)'; x.beginPath(); x.roundRect((256 - w) / 2, 10, w, 44, 22); x.fill()
  x.fillStyle = '#2f4a36'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 128, 33)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, depthTest: false, fog: false }))
  s.scale.set(1.3, 0.325, 1); s.renderOrder = 10; return s
}

/** The partner's body: network snapshots in, a smooth, animated character out. */
export class RemotePlayer {
  rig!: Rig
  private lastFoot = -1
  member: Member
  status: Presence
  pos = new THREE.Vector3(); yaw = 0
  /** where their own screen says they are (before we draw them at our side, see towSpot) */
  netPos = new THREE.Vector3()
  private buf: { t: number; x: number; y: number; z: number; yaw: number; fl: number }[] = []
  /** flying at the moment being drawn: the flag travels with the buffered positions, so wings and legs change at the right height */
  private flNow = 0
  get flyFlag() { return this.flNow }
  private heard = 0
  /** online and their game is running: a hidden tab keeps its presence but stops sending (online sends at least 2 Hz) */
  /** the destination they are in (0 = the home meadow) */
  get realm() { return this.tgt.rg }
  /** in the same place as me (their body is only drawn then) */
  get here() { return this.game.travel.here(this.tgt.rg) }
  private elsewhere = false
  /** where an away partner was last (from their save) */
  setRealm(rg: number) { this.tgt.rg = rg }
  get live() { return this.status === 'online' && performance.now() - this.heard < 2500 }
  get flies() { return this.flNow === 1 && this.status === 'online' }
  private towK = 0; private towV = new THREE.Vector3()
  private pose: Pose = clone(POSTURES.stand); private vel = zeroPose(); private target: Pose = clone(POSTURES.stand)
  private tgt = { po: 'stand' as NetState['po'], em: null as string | null, ed: 0, ei: -1, br: 0, sp: 0, run: 0, sg: 0, sa: 0, sv: 0, bt: 0, bp: 0, bv: 0, bd: 1, fl: 0, bl: 0, ct: 0, yt: 0, rg: 0, vk: 0, vs: 0 }
  private emoteT = 99
  private walkW = 0; private phase = 0; private t = Math.random() * 10; private blink = new Blink()
  private label!: THREE.Sprite; private last = new THREE.Vector3()
  private breath = 0; private gs = 0; private rev = false
  /** what they are doing on the mountain (see adventure.ts) */
  adv = { am: 0, aq: 0, hh: 0, dg: 0, ac: 0, rd: 0 }
  /** their screen is closed and the chain took them along: this screen seats their body beside me */
  ghostSeat: { ride: Ride; slot: number; chain?: boolean } | null = null
  /** their end of the chain is locked */
  ch = 0
  get speed() { return this.gs }
  private swimming = false; private swimW = 0; private swimCycle = 0; private swimSpeed = 0; private ripT = 0

  /** flying (or being pulled through the air) */
  get flying() { return this.tgt.fl === 1 && this.status === 'online' }
  get seatSlot() { return this.tgt.sg - 1 }
  get seated() { return this.tgt.sg > 0 && this.status === 'online' }
  get inBoat() { return this.tgt.bt > 0 && this.status === 'online' }
  get boatSlot() { return this.tgt.bt - 1 }
  /** 0 not in the car, 1 at the wheel, 2 beside the driver */
  get carSeat() { return this.tgt.ct > 0 && this.status === 'online' ? this.tgt.ct : 0 }
  /** sitting on something with no state of its own (a bench): the sent position already is the seat */
  /** 0 not on the tandem, 1 in front, 2 behind */
  get bikeSeat() { return this.tgt.yt > 0 && this.status === 'online' ? this.tgt.yt : 0 }
  /** the other vehicle they sit in (helicopter, jeep, train...) and their seat (0-based), or null */
  get vehSeat() { return this.tgt.vk > 0 && this.status === 'online' ? { kind: this.tgt.vk, slot: this.tgt.vs - 1 } : null }
  /** their posture as last sent (stand, crouch, sit, lie, perch) */
  get posture() { return this.tgt.po }
  get perched() { return this.tgt.po === 'perch' && !this.tgt.sg && !this.tgt.bt && !this.tgt.ct && !this.tgt.yt && !this.tgt.vk && this.status === 'online' }
  private prevYaw = 0; private turnLean = 0; private speedLean = 0
  private tilt = 0; private flyW = 0; private tmpV = new THREE.Vector3()
  private vyEst = 0; private lastY = 0; private airT = 0; private landT = 0
  private game: Game
  /** the body they chose (from their messages); null until they say, then their role's own */
  private cid: CharId | null = null
  /** their Red look (packed), if they wear a Red body */
  private rl: number | null = null
  /** their Red outfit code, if they wear a Red body and run a build with the boutique */
  private rw: string | null = null
  /** the body they wear now */
  get charId(): CharId { return this.cid ?? defaultChar(this.member.role ?? 'gf') }
  constructor(game: Game, member: Member) {
    this.game = game; this.member = member; this.status = member.status; this.cid = member.state?.cid ?? null; this.rl = member.state?.rl ?? null; this.rw = member.state?.rw ?? null
    this.build()
    if (member.state) this.snap(member.state)
    this.applyStatus()
  }

  private build() {
    const m = this.member
    this.rig?.dispose?.(); if (this.rig) this.game.scene.remove(this.rig.root)
    const role = m.role ?? 'gf'
    this.rig = makeCharacter(this.cid ?? defaultChar(role), m.appearance ?? defaultLook(role), makeRig, this.rl, this.rw); this.rig.ground = groundY // feet on the slope, same as ours
    this.game.scene.add(this.rig.root)
    this.rig.root.visible = !!m.state || this.buf.length > 0 // a rebuilt rig stays shown once we have heard from them
  }
  /** a fresh copy of who they are (every reconnect sends one): rebuild the body only if their role or look changed */
  setMember(m: Member) {
    const old = this.member; this.member = m
    if (m.role !== old.role || JSON.stringify(m.appearance) !== JSON.stringify(old.appearance)) this.build()
    this.applyStatus()
  }
  private setLabel(text: string) {
    const old = this.label
    if (old?.userData.text === text) return
    this.label = labelSprite(text); this.label.userData.text = text; this.game.scene.add(this.label)
    if (old) { this.game.scene.remove(old); old.material.map?.dispose(); old.material.dispose() }
  }

  private snap(s: NetState, t = performance.now()) {
    this.buf = [{ t, x: s.x, y: s.y, z: s.z, yaw: s.yaw, fl: s.fl ?? 0 }]; this.flNow = s.fl ?? 0
    this.pos.set(s.x, s.y, s.z); this.yaw = s.yaw; this.last.copy(this.pos)
    this.tgt.po = s.po; this.tgt.em = null
    this.rig.root.visible = true
  }

  private off = NaN; private lastTm = -1
  /** when this snapshot was taken, on our clock: the sender's own clock plus the smallest delay seen, so packets that
   *  arrive bunched or late keep their real spacing (arrival times turned network jitter into speed jitter and stride pulsing) */
  private stamp(s: NetState, now: number) {
    if (s.tm === undefined) return now // an older build sends no clock
    if (this.lastTm < 0 || Math.abs(s.tm - this.lastTm) > 30000) this.off = NaN // first, wrapped or a long silence: start over
    this.lastTm = s.tm
    const o = now - s.tm
    this.off = Number.isNaN(this.off) || o < this.off ? o : this.off + Math.min(o - this.off, 0.4) // creep up slowly so clock drift is followed
    return Math.min(now, s.tm + this.off)
  }

  push(s: NetState) {
    { const rg = s.rg || ((s.kb ?? 0) >> 5) & 15; if (rg) { const w = fromWire(s.x, s.z, rg); s = { ...s, x: w.x, z: w.z } } } // sent relative to a place round the meadow
    const now = performance.now(); this.heard = now
    if (s.tm !== undefined && this.lastTm >= 0 && s.tm < this.lastTm && this.lastTm - s.tm < 30000) return // overtaken by a newer packet
    const prev = this.buf[this.buf.length - 1], t = this.stamp(s, now)
    if (!prev || Math.hypot(prev.x - s.x, prev.z - s.z) > 25) { this.snap(s, t) } // teleport-sized jump: don't slide across the meadow
    else {
      // standing still they send at 2 Hz: hold the old spot until one send interval before this sample, or the first steps smear over half a second
      if (t - prev.t > SEND_MS * 2.2) this.buf.push({ ...prev, t: t - SEND_MS })
      if (t > this.buf[this.buf.length - 1].t) this.buf.push({ t, x: s.x, y: s.y, z: s.z, yaw: s.yaw, fl: s.fl ?? 0 })
    }
    while (this.buf.length > 30) this.buf.shift()
    if (s.ei !== this.tgt.ei) { this.emoteT = 0 }
    Object.assign(this.tgt, { po: s.po, em: s.em, ed: s.ed, ei: s.ei, br: s.br, sp: s.sp, run: s.run, sg: s.sg, sa: s.sa, sv: s.sv, bt: s.bt, bp: s.bp, bv: s.bv, bd: s.bd, fl: s.fl ?? 0, bl: s.bl ?? 0, ct: s.ct ?? 0, yt: s.yt ?? 0, rg: s.rg ?? 0, vk: s.vk ?? 0, vs: s.vs ?? 0 })
    this.game.fleet.receive(s) // whoever drove a helicopter, jeep, tractor or motorboat last says where it is
    if (s.cx !== undefined && s.cz !== undefined && !this.game.driving) { // whoever runs the car says where it is
      this.game.car.receive({ x: s.cx, z: s.cz, yaw: s.cw ?? 0, v: s.cv ?? 0, steer: s.cs ?? 0, brake: s.cb ?? 0 })
      if (this.game.carOwner !== 'me' || s.ct === 1) this.game.carOwner = 'remote'
    }
    if (s.yx !== undefined && s.yz !== undefined && !this.game.pedaling) { // whoever rode in front last says where the tandem is
      this.game.bike.receive({ x: s.yx, z: s.yz, yaw: s.yw ?? 0, v: s.yv ?? 0, steer: s.ys ?? 0 })
      if (this.game.bikeOwner !== 'me' || s.yt === 1) this.game.bikeOwner = 'remote'
    }
    const restyled = (s.rl !== undefined && s.rl !== this.rl) || (s.rw !== undefined && s.rw !== this.rw); if (s.rl !== undefined) this.rl = s.rl; if (s.rw !== undefined) this.rw = s.rw
    if (s.cid && s.cid !== (this.cid ?? defaultChar(this.member.role ?? 'gf'))) { this.cid = s.cid; this.build(); this.applyStatus() } // they changed character: swap the body, keep everything else
    else if (restyled && s.cid && (s.cid === 'rb' || s.cid === 'rg')) { this.build(); this.applyStatus() } // same Red body, new hair or clothes
    if (s.jc) this.game.hollow.merge(s.jc)
    this.ch = s.ch ?? 0
    this.adv = { am: s.am ?? 0, aq: s.aq ?? 0, hh: s.hh ?? 0, dg: s.dg ?? 0, ac: s.ac ?? 0, rd: s.rd ?? 0 }
    this.member.state = s
  }

  /** while they are away, this screen may move their body (pulled close, led on the chain) */
  puppet(x: number, y: number, z: number, yaw: number, fl = this.flNow) { this.flNow = fl; this.buf = [{ t: performance.now(), x, y, z, yaw, fl }] }
  setStatus(s: Presence) { this.status = s; this.member.status = s; this.applyStatus() }
  private applyStatus() {
    // away or not, the body stays solid (a see-through body showed its inner layers); the top pill says where they are
    const n = this.member.display
    this.setLabel(n.charAt(0).toUpperCase() + n.slice(1))
  }

  update(dt: number) {
    this.t += dt
    // --- interpolate the buffered snapshots at (now - DELAY); extrapolate briefly if the stream stalls
    const rt = performance.now() - DELAY, b = this.buf
    if (b.length) {
      let i = b.length - 1
      while (i > 0 && b[i - 1].t > rt) i--
      const a = b[Math.max(0, i - 1)], c = b[i]
      if (rt <= c.t || b.length === 1) {
        const k = c.t === a.t ? 1 : Math.min(1, Math.max(0, (rt - a.t) / (c.t - a.t)))
        this.pos.set(a.x + (c.x - a.x) * k, a.y + (c.y - a.y) * k, a.z + (c.z - a.z) * k); this.yaw = a.yaw + angDiff(a.yaw, c.yaw) * k
        this.flNow = k < 0.5 ? a.fl : c.fl
      } else if (b.length > 1) {
        const p = b[b.length - 2], d = Math.max(1000 / 15, c.t - p.t), over = Math.min(MAX_EXTRAP, rt - c.t) / d // d never below the send interval: bunched packets would fling them forward
        this.pos.set(c.x + (c.x - p.x) * over, c.y + (c.y - p.y) * over, c.z + (c.z - p.z) * over); this.yaw = c.yaw; this.flNow = c.fl
      }
    }
    this.netPos.copy(this.pos)
    // pulling them through the air: drawn at my side, where their own screen steers them (eased in and out, never snapped)
    const ctl0 = this.game.ctl
    this.towK += ((this.game.adventure?.towing ? 1 : 0) - this.towK) * (1 - Math.exp(-dt * 4)); if (this.towK < 0.002) this.towK = 0
    if (this.towK > 0) { this.pos.lerp(towSpot(ctl0.pos, ctl0.yaw, 1 - this.game.mySlot, this.towV), this.towK); this.yaw += angDiff(this.yaw, ctl0.yaw) * this.towK }
    const sw = this.game.swing, seated = this.seated, boat = this.game.boat, inBoat = this.inBoat, ctl = this.game.ctl
    // one pendulum, shared: the lower seat leads (or the only rider); the other screen eases onto its angle and speed
    const local = ctl.onSwing ? ctl.seat : null
    if (seated && (!local || this.tgt.sg - 1 < local.slot)) { const k = 1 - Math.exp(-dt * 4); sw.angle += (this.tgt.sa - sw.angle) * k; sw.vel += (this.tgt.sv - sw.vel) * k }
    // the boat works the same way: the lower bench rows, the other screen follows where it says the boat is
    const myBench = ctl.inBoat ? ctl.seat : null
    if (inBoat && (!myBench || this.tgt.bt - 1 < myBench.slot)) boat.follow(this.tgt.bp, this.tgt.bv, this.tgt.bd, dt, this.tgt.bl)
    const car = this.game.car, vs = this.vehSeat, veh = vs ? this.game.fleet.byKind(vs.kind) : null, inCar = this.carSeat > 0 || !!veh, bike = this.game.bike, onBike = this.bikeSeat > 0
    const gs = !this.live ? this.ghostSeat : null
    const alt0 = this.pos.y - groundY(this.pos.x, this.pos.z)
    // also while away (the chain may carry their body), and while my screen already draws them towed at my side in the air but their flag is still on its way
    const flying = (this.flNow === 1 || (this.towK > 0.2 && alt0 > 0.6)) && !seated && !inBoat && !inCar && !onBike && !this.perched && !gs
    const sitting0 = onBike || inCar || seated || inBoat || !!gs
    if (onBike) { bike.rootPos(this.bikeSeat - 1, this.rig.legLen / 2, this.tmpV); this.pos.copy(this.tmpV); this.yaw = bike.yaw; this.tilt = bike.angle }
    else if (veh) { veh.rootPos(vs!.slot, this.rig.legLen / 2, this.tmpV); this.pos.copy(this.tmpV); this.yaw = veh.yaw; this.tilt = veh.angle } // drawn on this screen's vehicle, like the car
    else if (inCar) { car.rootPos(this.carSeat - 1, this.rig.legLen / 2, this.tmpV); this.pos.copy(this.tmpV); this.yaw = car.yaw; this.tilt = car.angle }
    else if (seated) { sw.rootPos(this.tgt.sg - 1, this.rig.legLen / 2, this.tmpV); this.pos.copy(this.tmpV); this.yaw = sw.yaw; this.tilt = sw.angle }
    else if (inBoat) { boat.rootPos(this.tgt.bt - 1, this.rig.legLen / 2, this.tmpV); this.pos.copy(this.tmpV); this.yaw = boat.yaw; this.tilt = boat.angle }
    else if (gs) { gs.ride.rootPos(gs.slot, this.rig.legLen / 2, this.tmpV); this.pos.copy(this.tmpV); this.yaw = gs.ride.yaw; this.tilt = gs.ride.angle }
    // wings: full in the air, folding away in the last metre or so above the ground, as on their own screen (none while crouched for take-off)
    const wingW = flying ? THREE.MathUtils.clamp((this.pos.y - groundY(this.pos.x, this.pos.z)) / 1.2, 0, 1) : 0
    this.flyW += (wingW - this.flyW) * (1 - Math.exp(-dt * 3.5)); if (this.flyW < 0.003 && wingW === 0) this.flyW = 0
    if (flying) this.tilt += (Math.min(1.4, this.flyW * (0.3 + 1.0 * Math.min(1, this.tgt.sp / 9))) - this.tilt) * (1 - Math.exp(-dt * 5))
    else if (!sitting0) this.tilt *= Math.exp(-dt * 8) // a ride already set it
    const mtn = this.adv.am > 0 && this.status === 'online' && !seated && !inBoat && !inCar && !onBike
    const sitting = seated || inBoat || inCar || onBike || this.perched || !!gs
    if (!sitting && !mtn) this.pos.y = this.pos.y * 0.5 + Math.max(this.pos.y, groundY(this.pos.x, this.pos.z)) * 0.5 // never sink into the hills
    const sp0 = Math.hypot(this.pos.x - this.last.x, this.pos.z - this.last.z) / Math.max(dt, 1e-4)
    this.rev = (this.pos.x - this.last.x) * Math.sin(this.yaw) + (this.pos.z - this.last.z) * Math.cos(this.yaw) < -1e-4 && sp0 > 0.3; this.last.copy(this.pos)
    this.gs += (sp0 - this.gs) * (1 - Math.exp(-dt * 20)); const sp = this.gs // the sender-clock timeline keeps sp0 even, so this can follow closely (a slow follow slid the feet on stops)
    // swimming is derived from the water depth at the partner's position, the same rule the partner's own client uses
    const depth = sitting || flying ? 0 : waterDepth(this.pos.x, this.pos.z)
    if (swimNow(this.swimming, depth) !== this.swimming) { this.swimming = !this.swimming; this.game.ripple(this.pos.x, this.pos.z, 1.6) }
    this.swimW += ((this.swimming ? 1 : 0) - this.swimW) * (1 - Math.exp(-dt * 4)); if (this.swimW < 0.002) this.swimW = 0
    this.swimSpeed += (Math.min(1, sp / 1.3) - this.swimSpeed) * (1 - Math.exp(-dt * 5)); this.swimCycle += (0.28 + 0.7 * this.swimSpeed) * dt
    this.ripT -= dt
    if (this.ripT <= 0 && (this.swimming || (depth > 0.04 && sp > 0.3))) { this.ripT = this.swimming ? (sp > 0.3 ? 0.28 : 0.9) : 0.33; this.game.ripple(this.pos.x, this.pos.z, this.swimming ? (sp > 0.3 ? 0.9 : 0.5) : 0.7) }
    // off the ground with no wings and no seat (a jump, a hop off a ledge): the jump pose, never legs walking in the air
    const alt = this.pos.y - groundY(this.pos.x, this.pos.z)
    this.vyEst += ((this.pos.y - this.lastY) / Math.max(dt, 1e-4) - this.vyEst) * (1 - Math.exp(-dt * 12)); this.lastY = this.pos.y
    const air = !flying && !sitting && !mtn && !this.swimming && alt > 0.3
    this.airT = air ? this.airT + dt : 0; this.landT = air ? 0.3 : Math.max(0, this.landT - dt)
    const moving = this.tgt.po === 'stand' && !sitting && sp > 0.25 && !this.swimming && !flying && !mtn && !air
    this.walkW += ((moving ? 1 : 0) - this.walkW) * (1 - Math.exp(-dt * (moving ? 7 : 9)))
    if (this.walkW < 0.003) this.walkW = 0
    const run = this.tgt.run
    if (this.walkW > 0) {
      const p0 = this.phase
      this.phase += gait(Math.min(sp, 6), this.rig.legLen, this.walkW * run, !!this.rig.human).rate * dt
      const a = Math.floor(p0 / Math.PI), b = Math.floor(this.phase / Math.PI)
      if (a !== b && this.walkW > 0.4 && this.status === 'online' && this.here && this.rig.footfall === undefined) { this.game.audio.palStep(this.pos, stepPower(this.gs)) }
    }
    const yawRate = angDiff(this.prevYaw, this.yaw) / Math.max(dt, 1e-4); this.prevYaw = this.yaw
    this.turnLean += (THREE.MathUtils.clamp(-yawRate * 0.02, -0.12, 0.12) * Math.min(1, sp) - this.turnLean) * (1 - Math.exp(-dt * 8))
    this.speedLean += (Math.min(1, sp / 4) * 0.8 - this.speedLean) * (1 - Math.exp(-dt * 6))

    // --- pose: posture + emote layer, spring-smoothed exactly like the local character
    this.emoteT += dt
    const post = sitting ? 'perch' : this.tgt.po === 'perch' ? 'stand' : this.tgt.po
    const t = Object.assign(this.target, POSTURES[post])
    if (this.tgt.em && this.emoteT < this.tgt.ed) applyEmote(t, this.tgt.em, this.emoteT, this.tgt.ed)
    this.breath += ((this.tgt.br ? 0.5 + 0.5 * Math.sin(this.t * 0.52 - 1.5) : 0) - this.breath) * (1 - Math.exp(-dt * 2))
    t.breathAmt = this.breath
    if (seated) applySwingLegs(t, sw.vel, sw.angle)
    if (this.breath > 0.02) { t.arc = -1 }
    springPose(this.pose, this.vel, t, post, dt)
    this.blink.update(dt)

    const rp = veh?.rider?.(vs!.slot) // a motorcycle: their hands, feet and lean come from this screen's bike
    this.rig.root.rotation.order = 'YXZ'; this.rig.root.position.copy(this.pos); this.rig.root.rotation.y = this.yaw; this.rig.root.rotation.x = this.tilt; this.rig.root.rotation.z = rp ? rp.roll : 0
    hipPivot(this.rig.root, this.rig.height * 0.52, this.flyW > 0 ? this.tilt : 0, this.yaw)
    const fr: AvatarFrame = {
      p: this.pose, walkW: this.walkW, phase: this.phase, run: this.walkW * run, speed: flying ? 0 : this.gs, swim: this.swimW, swimCycle: this.swimCycle, swimSpeed: this.swimSpeed, t: this.t, blink: this.blink.value,
      idleBreath: Math.sin(this.t * (this.breath > 0 ? 0.6 : 1.7)) * 0.5 + 0.5,
      lookYaw: 0, lookPitch: 0, turnLean: this.turnLean, speedLean: this.speedLean, fly: this.flyW, pegs: rp?.pegs ?? null, grips: rp?.grips ? rp.grips : onBike ? (this.bikeSeat === 1 ? bike.grips : bike.backGrips) : veh ? (vs!.slot === 0 && (veh as { grips?: [THREE.Vector3, THREE.Vector3] }).grips ? (veh as unknown as { grips: [THREE.Vector3, THREE.Vector3] }).grips : null) : inCar && this.carSeat === 1 ? car.grips : inBoat && (!myBench || this.tgt.bt - 1 < myBench.slot) ? boat.grips : null,
      dt, post, rev: this.rev, emote: this.tgt.em && this.emoteT < this.tgt.ed ? { n: this.tgt.em, t: this.emoteT, d: this.tgt.ed } : null,
      jump: air ? { air: true, vy: this.vyEst, t: this.airT, land: 0 } : this.landT > 0 && this.airT === 0 && this.landT < 0.3 ? { air: false, vy: 0, t: 0, land: this.landT } : null,
    }
    this.game.adventure?.remoteFrame(this, fr)
    this.rig.apply(fr)
    const ff = this.rig.footfall // a clip-driven body: steps follow its own feet
    if (ff !== undefined && ff !== this.lastFoot) { if (this.lastFoot >= 0 && this.walkW > 0.4 && this.status === 'online' && this.here) this.game.audio.palStep(this.pos, stepPower(this.gs)); this.lastFoot = ff }
    const away = !this.here; if (away) this.rig.root.visible = false; else if (this.elsewhere) this.rig.root.visible = true; this.elsewhere = away // in another place: not drawn here
    this.label.position.set(this.pos.x, this.rig.headWorld.y + 0.38, this.pos.z); this.label.visible = this.rig.root.visible
  }

  dispose() { this.rig.dispose?.(); this.game.scene.remove(this.rig.root, this.label); this.label.material.map?.dispose(); this.label.material.dispose() }
}

/** Glue between the local controller, the network and the partner's avatar. */
export class Multiplayer {
  remote: RemotePlayer | null = null
  onNote?: (text: string) => void
  onPartner?: (m: Member | null, status: Presence) => void
  /** the partner chose a body for me (App equips it, so it is saved like my own choice) */
  onDress?: (id: CharId, from: string) => void
  private sendAcc = 0; private lastKey = ''

  private game: Game; readonly net: NetLike
  private origHeart: Game['ctl']['ev']['heart']
  constructor(game: Game, net: NetLike, partner: Member | null) {
    this.game = game; this.net = net
    if (partner) this.remote = new RemotePlayer(game, partner)
    net.onMsg = (m) => { try { this.onMsg(m) } catch (e) { console.error('[soothe] partner message failed', e) } } // one bad message must not break the channel's dispatch
    const ev = game.ctl.ev, orig = this.origHeart = ev.heart // every heart you make, by tap, hug or button, floats up for them too
    ev.heart = (p) => { orig?.(p); this.emit('heart') }
    journalHooks.wrote = () => this.emit('jnote')
    farmHub.send = (f) => this.net.send({ t: 'f', f }) // the dairy: snapshots and actions (only while the partner is here; see farmHub.authority)
  }

  /** answering a hug or a kiss must not pull you off a seat, out of the sky or off the wall */
  private free() { const c = this.game.ctl; return !c.seat && !c.flying && !this.game.adventure?.mode }
  get status(): Presence { return this.remote?.status ?? 'offline' }
  get name() { return this.remote?.member.display ?? 'Your person' }

  onMsg(m: ServerMsg) {
    switch (m.t) {
      case 'welcome': // (re)connected: resync everything about the partner (their saved spot only if they are not live: their own stream is fresher)
        if (m.partner) { if (this.remote) { this.remote.setMember(m.partner); if (m.partner.state && m.partner.status !== 'online') this.remote.push(m.partner.state) } else this.remote = new RemotePlayer(this.game, m.partner); this.remote.setStatus(m.partner.status) }
        this.onPartner?.(this.remote?.member ?? null, this.status)
        if (this.status === 'online') farmHub.hello()
        this.lastKey = ''; break
      case 'presence':
        if (!this.remote) return
        if (m.status !== 'online' && m.state) this.remote.member.state = m.state
        this.remote.setStatus(m.status)
        if (m.status === 'online' && m.state) this.remote.push(m.state)
        this.onPartner?.(this.remote.member, m.status)
        if (m.status === 'online') { this.onNote?.(`${this.name} is here`); this.lastKey = ''; farmHub.hello() } // send at once so they see you straight away
        break
      case 'partner': if (this.remote) this.remote.setMember(m.partner); else this.remote = new RemotePlayer(this.game, m.partner); this.onPartner?.(m.partner, this.status); break
      case 's': this.remote?.push(m.s); this.takeSky(m.s); this.game.hunt.receive(m.s.ht); this.game.ghost.receive(m.s); this.game.horror.receive(m.s); if (m.s.pt) this.game.paapie.receive(m.s, performance.now() / 1000); if (m.s.qt) this.game.clover.receive(m.s, performance.now() / 1000); break
      case 'e': this.onEvent(m.n, m.d); break
      case 'f': farmHub.receive(m.f); break
    }
  }

  private onEvent(n: string, d: { x?: number; z?: number }) {
    this.moment(n)
    if (this.game.horror.onEvent(n, d)) return
    if (n === 'ruse') { this.game.travel.remoteUse(Math.round(d.x ?? -1), Math.round(d.z ?? 0), this.name); return }
    const r = this.remote; if (!r) return
    const hp = new THREE.Vector3(r.pos.x, r.rig.headWorld.y + 0.4, r.pos.z)
    if (n === 'heart') this.game.spawnHeart(hp)
    else if (n === 'wave') this.onNote?.(`${this.name} waves at you`)
    else if (n === 'hug') { this.game.spawnHeart(hp); if (Math.hypot(this.game.ctl.pos.x - r.pos.x, this.game.ctl.pos.z - r.pos.z) < 7 && this.free()) this.game.ctl.hugBack(d.x ?? r.pos.x, d.z ?? r.pos.z); this.onNote?.(`${this.name} gave you a hug`) }
    else if (n === 'slowdance') {
      if (Math.hypot(this.game.ctl.pos.x - r.pos.x, this.game.ctl.pos.z - r.pos.z) < 2.5 && this.free()) this.game.ctl.slowDanceBack(r.pos.x, r.pos.z)
      this.onNote?.(`${this.name} is dancing with you`)
    }
    else if (n === 'smooch') { // they leaned in for a kiss: turn to them and kiss back if close
      if (Math.hypot(this.game.ctl.pos.x - r.pos.x, this.game.ctl.pos.z - r.pos.z) < 2.5 && this.free()) this.game.ctl.smoochBack(r.pos.x, r.pos.z)
      this.game.spawnHeart(hp); this.onNote?.(`${this.name} kissed you`)
    }
    else if (n === 'breathe') { this.game.ctl.startBreath(); this.onNote?.(`Breathing with ${this.name}`) }
    else if (n === 'push') { const me = this.game.ctl.onSwing ? this.game.ctl.seat : null; if (me && (!r.seated || me.slot < r.seatSlot)) this.game.swing.push(0.9); this.onNote?.(`${this.name} gave the swing a push`) }
    else if (n === 'sunset') { this.skyFrom('sunset', getSettings().weather); this.onNote?.(`${this.name} is watching the sunset`) }
    else if (n === 'stars') { this.skyFrom('night', getSettings().weather); this.onNote?.(`${this.name} is looking at the stars`) }
    else if (n === 'weather') {
      const w = WEATHERS[Math.round(d.x ?? 0)] ?? 'clear', sky = SKY_KINDS[Math.round(d.z ?? 0)] ?? 'day'
      if (w !== getSettings().weather) this.onNote?.(`${this.name} ${WEATHER_NOTE[w]}`)
      this.skyFrom(sky, w)
    }
    else if (n === 'kiss') { // the kiss flies over and lands on us if we are near
      if (Math.hypot(this.game.ctl.pos.x - r.pos.x, this.game.ctl.pos.z - r.pos.z) < 14) {
        const from = hp.clone(), to = this.ownHead(); this.game.flyHeart(from, to)
        setTimeout(() => { this.game.spawnHeart(this.ownHead()); this.game.ctl.delight() }, 1250)
      } else this.game.spawnHeart(hp)
      this.onNote?.(`${this.name} blew you a kiss`)
    } else if (n === 'flower') { // arrives as the giver's arm comes out
      const from = new THREE.Vector3(r.pos.x, r.pos.y + 1.3, r.pos.z)
      setTimeout(() => { this.game.flyFlower(from, this.ownHead()); this.game.ctl.delight() }, 800)
      this.onNote?.(`${this.name} gave you a flower`)
    }
    else if (n === 'boost' || n === 'rope' || n === 'photo' || n === 'letgo') this.game.adventure?.onEvent(n, d)
    else if (n === 'coffee') this.game.partnerCoffee()
    else if (n === 'cook') this.game.partnerCook(Math.round(d.x ?? 0))
    else if (n === 'cave') this.game.partnerPassage(Math.round(d.x ?? 0))
    else if (n === 'npc') this.game.crowd.remoteTalk(Math.round(d.x ?? -1), (d.z ?? 0) > 0.5, r.pos)
    else if (n === 'dress') { const id = CHAR_IDS[Math.round(d.x ?? -1)]; if (id) this.onDress?.(id, this.name) }
    else if (n === 'jnote') { partnerWrote(); this.onNote?.(`${this.name} wrote in your journal.`) }
    else if (n === 'bell') { if (Math.hypot(this.game.ctl.pos.x - r.pos.x, this.game.ctl.pos.z - r.pos.z) < 40) sound.chime('bell', { x: r.pos.x, y: r.pos.y + 1, z: r.pos.z }) }
    else if (n === 'horn') { if (r.vehSeat?.kind === VK.moto) sound.mhorn({ x: r.pos.x, y: r.pos.y + 0.4, z: r.pos.z }); else sound.horn(1, { x: r.pos.x, y: r.pos.y + 0.8, z: r.pos.z }) }
    else if (n === 'drag') { // they called me over: fly to their side
      if (d.x === undefined || d.z === undefined) return
      const at = this.fromPal(d.x, d.z)
      if (this.game.tether.pulled(at.x, at.z)) this.onNote?.(`${this.name} wants you close. Hop off first, then come over.`)
      else { this.onNote?.(`${this.name} pulled you close`); this.sendNow() }
    }
    else if (n === 'chain') { this.game.tether.on = !!d.x; this.onNote?.(d.x ? `${this.name} chained you together. Stay close.` : `${this.name} unlocked the chain`); this.sendNow() }
    else if (n === 'snooze') this.game.paapie.snooze()
    else if (n === 'pet') { const p = d.x === 1 ? this.game.clover : this.game.paapie; p.pet(2.6); this.game.spawnHeart(p.headPos()) } // x 1: the goat
    else if (n === 'whistle') { // they whistled: we hear it, and Paapie (if this screen runs it) answers them
      const far = Math.hypot(this.game.ctl.pos.x - r.pos.x, this.game.ctl.pos.z - r.pos.z)
      if (far < 80) sound.whistle(1, { x: r.pos.x, y: r.pos.y + 1.6, z: r.pos.z }); this.game.paapie.hear('remote'); this.game.clover.hear('remote'); this.onNote?.(`${this.name} whistled for Paapie`)
    } else if (n === 'ball') { const b = this.game.ball; if (d.x) { if (b.state !== 'mouth') b.hold('remote') } else if (b.state === 'hand' && b.owner === 'remote') b.hide() }
    else if (n === 'throw') { // their ball flies from their hand to the spot; Paapie brings it back to them
      if (d.x !== undefined && d.z !== undefined) { const hand = r.rig.handWorld ? r.rig.handWorld(new THREE.Vector3()) : new THREE.Vector3(r.pos.x, r.pos.y + 1.4, r.pos.z); this.game.ball.throw(hand, d.x, d.z, 'remote') }
    }
    else if (n === 'campfire') { if (d.x !== undefined && d.z !== undefined) { this.game.acts.lightAt(d.x, d.z); this.onNote?.(`${this.name} lit a campfire.`) } }
    else if (n === 'fireout') this.game.acts.putOut()
    else if (n === 'picnic') { if (d.x !== undefined && d.z !== undefined) { const at = this.fromPal(d.x, d.z); this.game.picnic.place(at.x, at.z); this.onNote?.(`${this.name} laid out a picnic. Tap Have a picnic to join.`) } }
  }

  get remoteSeated() { return !!this.remote?.seated }
  get remoteInBoat() { return !!this.remote?.inBoat }
  sendNow() { this.lastKey = '' }
  /** the partner picked this sky: show it, and do not send it back to them */
  private skyFrom(sky: SkyKind, weather: Weather, cycle = getSettings().cycle, season = getSettings().season) { this.game.netSky = `${sky}|${weather}|${cycle}|${season}`; setSettings({ sky, weather, cycle, season }) }
  /** the partner's sky rides in every state message: take it when their change is newer (a tie goes to bf), so a late join or a dropped event still matches */
  /** far out on the big map the position goes as local coordinates of a place (atlas.ts toWire): its id rides as rg, and
   *  packed into the saved kb field (bits 5..8), so a reload knows what the saved x/z are relative to (no migration) */
  private realmFields(id: number) {
    if (!id) return {}
    return { rg: id, kb: (this.game.adventure?.pack() ?? 0) | (id << 5) }
  }
  private takeSky(s: NetState) {
    const g = this.game; if (s.sn === undefined || s.sn < g.skySeq || (s.sn === g.skySeq && g.mySlot === 0)) return
    g.skySeq = s.sn
    const sky = SKY_KINDS[s.sk ?? 0] ?? 'day', weather = WEATHERS[s.wx ?? 0] ?? 'clear', cycle = s.cy === 1, cur = getSettings()
    const season = s.ss === undefined ? cur.season : SEASONS[s.ss] ?? cur.season // an older partner sends no season: keep ours
    if (cur.sky !== sky || cur.weather !== weather || cur.cycle !== cycle || cur.season !== season) this.skyFrom(sky, weather, cycle, season)
  }
  private skyFields() { const s = getSettings(); return { sk: SKY_KINDS.indexOf(s.sky), wx: WEATHERS.indexOf(s.weather), cy: s.cycle ? 1 : 0, ss: SEASONS.indexOf(s.season), sn: this.game.skySeq } }
  emit(n: string, d: Record<string, number> = {}) { this.net.send({ t: 'e', n, d }); this.moment(n) }
  /** shared moments go into the journal on both screens: the sender's emit and the receiver's onEvent see the same event */
  private moment(n: string) { const m = MOMENTS[n]; if (m && this.status === 'online') remember(m.replace('{n}', this.name)) }

  /** called every frame by the game */
  update(dt: number) {
    this.remote?.update(dt)
    // never overwrite the saved position before the server has said hello, nor after another window took over; while reconnecting
    // the position is still handed to Net, which keeps saving it over HTTP
    if (this.net.status === 'connecting' || this.net.status === 'offline') return
    const c = this.game.ctl
    this.sendAcc += dt
    const sg = c.onSwing ? c.seat!.slot + 1 : 0, bt = c.inBoat ? c.seat!.slot + 1 : 0, b = this.game.boat, ct = c.inCar ? c.seat!.slot + 1 : 0, car = this.game.car, yt = c.onBike ? c.seat!.slot + 1 : 0
    const vme = this.game.vehMe, key = `${this.game.fleet.sendKey(vme)}|${sg}|${bt}|${ct}|${yt}|${this.game.adventure?.mode ?? 0}|${this.game.adventure?.hh ? 1 : 0}|${this.game.adventure?.dg ? 1 : 0}|${this.game.adventure?.ac ?? 0}|${c.flying ? 1 : 0}|${c.posture}|${c.emote?.n ?? ''}|${c.emoteSeq}|${c.breathing ? 1 : 0}|${this.game.tether.on ? 1 : 0}|${this.game.tether.hopping ? 1 : 0}|${this.game.skySeq}|${this.game.ghost.state}${this.game.ghost.target}|${this.game.horror.sendKey}|${this.game.travel.id}|${this.game.hunt.stage}`
    // 15 Hz while anything moves, 2 Hz while you stand still, 1 Hz with nobody to see it; instantly on any posture/emote change.
    // (Supabase's free tier counts messages, and a couple resting by the pond needs almost none.)
    const now = performance.now() / 1000, pup = this.game.paapie.payload(now), kid = this.game.clover.payload(now), boo = this.game.ghost.payload(now), sent = this.sent
    const moving = !!pup || !!kid || !!boo || !!c.seat || this.game.fleet.driven.some((v) => v.speed > 0.05 && this.game.fleet.ownerOf(v) === 'me') || c.flying || this.game.tether.on || Math.abs(c.pos.x - sent.x) + Math.abs(c.pos.y - sent.y) + Math.abs(c.pos.z - sent.z) > 0.01 || Math.abs(angDiff(c.yaw, sent.yaw)) > 0.01
    const every = this.status !== 'online' ? 1 : moving ? 1 / 15 : 0.5
    if (this.sendAcc >= every || key !== this.lastKey) {
      this.sendAcc = 0; this.lastKey = key; sent.x = c.pos.x; sent.y = c.pos.y; sent.z = c.pos.z; sent.yaw = c.yaw
      const w = toWire(c.pos.x, c.pos.z)
      this.net.send({ t: 's', s: { tm: Math.round(performance.now()) % 1e7, x: w.x, y: c.pos.y, z: w.z, yaw: Math.atan2(Math.sin(c.yaw), Math.cos(c.yaw)), sp: c.speed, run: c.run, po: c.posture, em: c.emote?.n ?? null, ed: c.emote?.d ?? 0, ei: c.emoteSeq, br: c.breathing ? 1 : 0, sg, sa: sg ? c.swing!.angle : 0, sv: sg ? c.swing!.vel : 0, bt, bp: b.p, bv: b.v, bd: b.dir, bl: b.lat, fl: c.flying || this.game.tether.hopping ? 1 : 0, ch: this.game.tether.on ? 1 : 0, ...(this.game.charId ? { cid: this.game.charId } : {}), ...(this.game.redCode != null ? { rl: this.game.redCode } : {}), ...(this.game.wearCode != null ? { rw: this.game.wearCode } : {}), ...this.carFields(ct, car), ...this.bikeFields(yt), ...this.game.fleet.payload(vme), ...(this.game.hollow.mask ? { jc: this.game.hollow.mask } : {}), ...this.game.adventure?.payload(), ...this.skyFields(), ...this.game.horror.payload(), ...pup, ...kid, ...boo, ...this.realmFields(w.rg), ...this.game.hunt.payload() } })
    }
  }

  private sent = { x: 0, y: 0, z: 0, yaw: 0 }
  /** a spot my partner sent about themselves (a picnic, a pull): far out it is relative to the place they are in (atlas.ts) */
  private fromPal(x: number, z: number) { const r = this.remote; return fromWire(x, z, r ? wirePlace(r.pos.x, r.pos.z)?.id : 0) }
  /** the tandem, like the car: only from whoever runs it, in every message (parked too, so a partner who just arrived sees it and the saved state keeps it) */
  private bikeFields(yt: number) {
    const k = this.game.bike
    if (this.game.bikeOwner !== 'me') return yt ? { yt } : {}
    return { ...(yt ? { yt } : {}), yx: k.x, yz: k.z, yw: k.yaw, yv: k.v, ys: k.steer }
  }
  /** the car goes out only from whoever runs it, in every message (parked too: the saved state keeps where it is) */
  private carFields(ct: number, car: Game['car']) {
    if (this.game.carOwner !== 'me') return ct ? { ct } : {}
    return { ct, cx: car.x, cz: car.z, cw: car.yaw, cv: car.v, cs: car.steer, cb: car.brake > 0.5 ? 1 : 0 }
  }

  /* ---- couple actions ---- */
  private partnerPos() { const r = this.remote; return r ? r.pos : null }
  wave() { this.game.ctl.wave(); this.emit('wave') }
  /** choose a body for the partner: their screen equips it and their next state message shows it here */
  dress(id: CharId) { this.emit('dress', { x: CHAR_IDS.indexOf(id) }) }
  dance() { this.game.ctl.dance() }
  /** walk up and slow dance together; their screen turns them toward you and joins in when they are close */
  slowDance() {
    const p = this.partnerPos(); if (!p) return
    if (this.status !== 'online') { this.onNote?.(`${this.name} isn't here right now. Maybe a little dance on your own?`); return this.dance() }
    this.game.ctl.slowDanceTo(p.x, p.z, () => this.emit('slowdance', { x: this.game.ctl.pos.x, z: this.game.ctl.pos.z }))
  }
  heart() { this.game.ctl.sendHeart() }
  hug() {
    const p = this.partnerPos(); if (!p) return
    if (this.status !== 'online') { this.onNote?.(`${this.name} isn't here right now. A heart will have to do.`); return this.game.ctl.sendHeart() }
    this.game.ctl.hugTo(p.x, p.z, () => this.emit('hug', { x: this.game.ctl.pos.x, z: this.game.ctl.pos.z }))
  }
  /** walk up face to face and kiss */
  smooch() {
    const p = this.partnerPos(); if (!p) return
    if (this.status !== 'online') { this.onNote?.(`${this.name} isn't here right now. Blow a kiss instead.`); return this.kiss() }
    this.game.ctl.smoochTo(p.x, p.z, () => this.emit('smooch', { x: this.game.ctl.pos.x, z: this.game.ctl.pos.z }))
  }
  /** take their hand, offer yours, or let go */
  hand() { this.game.hand() }
  drag() { this.game.adventure?.drag() }
  /** fly them over to my side (their own screen moves them, so it looks the same on both) */
  pullClose() {
    if (!this.remote?.rig.root.visible) { this.onNote?.(`${this.name} isn't here right now.`); return }
    const c = this.game.ctl
    if (!this.remote.live) { if (!c.seat && c.posture === 'stand') { c.emote = { n: 'reach', t: 0, d: 1.4 }; c.emoteSeq++ } this.game.tether.pullAway(); this.onNote?.(`Pulling ${this.name} close…`); return }
    if (!c.seat && c.posture === 'stand') { c.emote = { n: 'reach', t: 0, d: 1.4 }; c.emoteSeq++ }
    { const w = toWire(c.pos.x, c.pos.z); this.emit('drag', { x: w.x, z: w.z }) } this.game.tether.called(); this.onNote?.(`Pulling ${this.name} close…`)
  }
  /** lock or unlock the chain between us */
  chain() {
    const t = this.game.tether
    if (!t.on && !this.remote?.rig.root.visible) { this.onNote?.(`${this.name} isn't here right now.`); return }
    t.on = !t.on; if (this.status === 'online') { this.emit('chain', { x: t.on ? 1 : 0 }); this.sendNow() }
    this.onNote?.(t.on ? `Chained to ${this.name}. Walk together.` : 'Chain unlocked.')
  }
  goTo() { const p = this.partnerPos(); if (p) this.game.ctl.goToPartner(p.x, p.z) }
  sitBeside() { const r = this.remote; if (r) this.game.ctl.sitBeside(r.pos.x, r.pos.z, r.yaw) }
  breathe() { const c = this.game.ctl; const was = c.breathing; c.breathe(); if (!was) this.emit('breathe') }
  /** the sky is local, so the event only asks the other screen to pick the same one */
  sunset() { setSettings({ sky: 'sunset' }); this.game.ctl.sunset(SUN_YAW); this.emit('sunset') }
  /** night sky, then lie back; when they are near, lie down at their side (your own side by seat) so you look up together */
  stargaze() {
    setSettings({ sky: 'night' }); this.emit('stars')
    const r = this.remote, c = this.game.ctl
    if (r && r.status === 'online' && Math.hypot(r.pos.x - c.pos.x, r.pos.z - c.pos.z) < 25 && !c.seat) {
      const side = this.game.mySlot ? 1 : -1, x = r.pos.x + Math.cos(r.yaw) * 0.85 * side, z = r.pos.z - Math.sin(r.yaw) * 0.85 * side
      if (waterDepth(x, z) <= 0) { c.lieAt(x, z, r.yaw, 'So many of them. Take your time.'); this.game.lookUp(); return }
    }
    c.stargaze(); this.game.lookUp()
  }
  private ownHead() { const c = this.game.ctl; return new THREE.Vector3(c.pos.x, c.pos.y + 2, c.pos.z) }
  kiss() {
    const r = this.remote, near = r && r.status === 'online' && Math.hypot(r.pos.x - this.game.ctl.pos.x, r.pos.z - this.game.ctl.pos.z) < 14
    this.game.ctl.kiss(() => { if (near) this.game.flyHeart(this.ownHead(), new THREE.Vector3(r!.pos.x, r!.rig.headWorld.y + 0.4, r!.pos.z)); else this.game.spawnHeart(this.ownHead()); this.emit('kiss') }, near ? r!.pos : undefined)
  }
  flower() {
    const p = this.partnerPos(); if (!p) return
    if (this.status !== 'online') { this.onNote?.(`${this.name} isn't here right now. Maybe later.`); return }
    this.game.ctl.flowerTo(p.x, p.z, () => { this.emit('flower'); setTimeout(() => { const q = this.partnerPos(); if (q) this.game.flyFlower(new THREE.Vector3(this.game.ctl.pos.x, this.game.ctl.pos.y + 1.3, this.game.ctl.pos.z), new THREE.Vector3(q.x, q.y + 1.6, q.z)) }, 800) })
  }
  /** join the blanket if one is nearby (each of you has your own side), otherwise lay one in front of you and tell the other screen where */
  picnic() {
    const g = this.game, c = g.ctl, pk = g.picnic
    if (!(pk.visible && Math.hypot(c.pos.x - pk.x, c.pos.z - pk.z) < 15)) {
      const x = c.pos.x + Math.sin(c.yaw) * 2.6, z = c.pos.z + Math.cos(c.yaw) * 2.6
      if (!Picnic.ok(x, z)) { this.onNote?.('Find a flat, dry spot for the picnic.'); return }
      pk.place(x, z); { const w = toWire(x, z); this.emit('picnic', { x: w.x, z: w.z }) } g.spawnHeart(new THREE.Vector3(x, c.pos.y + 1, z))
    }
    const s = pk.seat(g.mySlot); c.picnicAt(s.x, s.z, s.yaw)
  }

  dispose() { journalHooks.wrote = () => {}; farmHub.send = null; clearJournal(); this.game.ctl.ev.heart = this.origHeart; this.net.onMsg = undefined; this.net.onStatus = undefined; this.remote?.dispose(); this.net.close() }
}
