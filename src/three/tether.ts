// "Drag partner" (a short, cute hop through the air to land at the caller's side) and "Chain up" (a soft
// rose-gold chain between the two of you that limits how far apart you can wander). Each screen moves only
// its own body; the partner's screen does the same for theirs, so the shared state is just the `ch` flag
// in NetState plus the `drag` and `chain` events.
import * as THREE from 'three'
import type { Game } from './game'
import type { AvatarFrame } from '../character/rig'
import { height } from './terrain'

type Inp = { x: number; y: number; run: boolean; fast?: boolean; kb?: boolean; lift: number }
export const CHAIN_LEN = 3.2 // metres of slack between the two hands
const LINKS = 30
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
const smoother = (k: number) => k * k * k * (k * (k * 6 - 15) + 10)

export class Tether {
  /** my end of the chain is locked (the chain shows once both ends are) */
  on = false
  private hop: { ax: number; ay: number; az: number; bx: number; by: number; bz: number; h: number; T: number; t: number; y0: number; yaw: number; trail: number } | null = null
  private towing = false // the chain set ctl.tow (the hand-drag in adventure.ts sets its own)
  private untow() { if (this.towing) { this.towing = false; this.game.ctl.tow = null } }
  private carried = false // this flight was started by the chain (my partner flew off), so it lands when they do
  private trail = 0 // the caller's screen: hearts follow the partner while they fly over
  private mesh: THREE.InstancedMesh | null = null
  private charm: THREE.Mesh | null = null
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private q2 = new THREE.Quaternion()
  private a = new THREE.Vector3(); private b = new THREE.Vector3(); private p = new THREE.Vector3(); private n = new THREE.Vector3(); private s = new THREE.Vector3()
  private pts = Array.from({ length: LINKS + 1 }, () => new THREE.Vector3())
  private game: Game
  constructor(game: Game) { this.game = game }

  get hopping() { return !!this.hop }
  /** both ends locked and the partner is here */
  get linked() { const r = this.game.mp?.remote; return this.on && !!r && r.rig.root.visible && (!r.live || r.ch === 1) }
  /** their body is shown but their screen is closed: this screen moves it (pulled close, led on the chain) */
  private away() { const r = this.game.mp?.remote; return r && !r.live && r.rig.root.visible ? r : null }
  private ghop: { ax: number; ay: number; az: number; t: number; T: number; h: number; yaw: number; trail: number } | null = null

  reset() { this.untow(); if (this.hop) this.game.ctl.held = null; this.on = false; this.hop = null; this.trail = 0; this.rode = ''; this.ridden = false; if (this.mesh) this.mesh.visible = this.charm!.visible = false }

  private rode = '' // what the partner sat on last frame
  private ridden = false // the chain put me on this ride, so I get off when they do
  /** on the chain, follow the partner onto (and off) whatever they sit on: car, tandem, boat, swing, bench */
  follow() {
    const g = this.game, c = g.ctl, r = g.mp?.remote
    const ride = !this.linked || !r || !r.live ? '' : r.carSeat ? 'car' : r.bikeSeat ? 'bike' : r.inBoat ? 'boat' : r.seated ? 'swing' : r.perched ? 'bench' : ''
    if (ride === this.rode) return
    this.rode = ride
    if (!ride) { if (this.ridden && c.seat) { c.leaveSeat(); g.mp?.sendNow() } this.ridden = false; return }
    if (c.seat || c.held || this.hop || g.adventure.mode || c.flying || !r) return
    if (ride === 'car') g.carBoard()
    else if (ride === 'bike') g.bikeBoard()
    else if (ride === 'boat') { c.boardBoat(1 - r.boatSlot); g.mp?.sendNow() }
    else if (ride === 'swing') { c.mountSwing(1 - r.seatSlot); g.mp?.sendNow() }
    else { const i = g.benches.findIndex((b) => b.distTo(r.pos.x, r.pos.z) < 1.5); if (i < 0) return; g.benchSit(i) }
    this.ridden = true; c.ev.message?.('The chain brings you along.')
  }

  /** the caller's side: hearts trail the partner for the length of their flight */
  called() { this.trail = 2.6 }
  /** they are away: fly the body this screen shows over to me */
  pullAway() {
    const r = this.away(), c = this.game.ctl; if (!r) return
    const d = Math.hypot(r.pos.x - c.pos.x, r.pos.z - c.pos.z)
    if (d < 1.3) return
    this.ghop = { ax: r.pos.x, ay: r.pos.y, az: r.pos.z, t: 0, T: Math.min(2.4, 0.75 + d / 26), h: Math.min(9, 0.9 + d * 0.16), yaw: r.yaw, trail: 0 }
  }

  /** the partner asked for me: fly over and land right beside them. Returns false (and why) when I can't. */
  pulled(px: number, pz: number): string | null {
    const c = this.game.ctl
    if (c.seat || c.held || this.game.adventure.mode) return 'busy'
    if (c.flying) c.endFlight()
    c.cancel(); c.posture = 'stand'
    const dx = c.pos.x - px, dz = c.pos.z - pz, d = Math.hypot(dx, dz)
    if (d < 1.3) { c.delight(); return null }
    const bx = px + (dx / d) * 0.85, bz = pz + (dz / d) * 0.85
    this.hop = { ax: c.pos.x, ay: c.pos.y, az: c.pos.z, bx, by: height(bx, bz), bz, h: Math.min(9, 0.9 + d * 0.16), T: Math.min(2.4, 0.75 + d / 26), t: 0, y0: c.yaw, yaw: Math.atan2(-dx, -dz), trail: 0 }
    return null
  }

  /** before the controller: at the end of the chain, you can't walk further away, and you follow when they lead */
  pre(inp: Inp, camYaw: number): Inp {
    const r = this.game.mp?.remote, c = this.game.ctl
    if (!this.linked || !r || !r.live || this.hop || c.seat || c.held || r.seated || r.inBoat || r.carSeat || r.bikeSeat || r.perched) { this.untow(); this.carried = false; return inp }
    const dx = r.pos.x - c.pos.x, dz = r.pos.z - c.pos.z, d = Math.hypot(dx, dz)
    // they flew off: the chain lifts me straight up after them (no crouch: they are already gone), and brings me down when they land
    const alt = r.pos.y - height(r.pos.x, r.pos.z)
    if (r.flying && alt > 2.5 && !c.flying && !c.noFly?.(c.pos.x, c.pos.z)) { c.liftOff(); this.carried = true }
    else if (this.carried && c.flyPhase === 'air' && (!r.flying || alt < 1.2)) { this.untow(); c.toggleFlight(); this.carried = false }
    if (!c.flying) { this.untow(); this.carried = false }
    if (this.carried && c.flyPhase === 'air') {
      if (c.tow && !this.towing) return inp // held by the hand as well: the hand-drag's tow already flies me at their side
      const lift = inp.lift ? inp.lift : Math.max(-1, Math.min(1, (r.pos.y - c.pos.y) / 1.5))
      if (Math.hypot(inp.x, inp.y) > 0.15 || inp.lift) { this.untow(); return { ...inp, lift, run: inp.run || r.speed > 10 } } // steering yourself, inside the chain's reach
      // hands off: towed on the chain like a kite, their motion fed forward (steering after them lagged and yo-yoed at 9 m/s)
      const k = Math.min(d, CHAIN_LEN - 0.9) / (d || 1)
      c.tow = { x: r.pos.x - dx * k, y: r.pos.y - 0.4, z: r.pos.z - dz * k, yaw: r.yaw }; this.towing = true
      return { x: 0, y: 0, run: false, lift: 0 }
    }
    this.untow()
    if (d < CHAIN_LEN - 0.35) return inp
    const ux = dx / d, uz = dz / d, sn = Math.sin(camYaw), cs = Math.cos(camYaw)
    let wx = sn * inp.y - cs * inp.x, wz = cs * inp.y + sn * inp.x
    const away = -(wx * ux + wz * uz)
    if (away > 0) { wx += ux * away; wz += uz * away } // keep the sideways part: you can circle round them
    let follow = false
    if (Math.hypot(inp.x, inp.y) < 0.15 && d > CHAIN_LEN - 0.1) { const k = Math.min(1, (d - CHAIN_LEN + 0.6) / 0.8); wx = ux * k; wz = uz * k; follow = true }
    return { ...inp, x: -wx * cs + wz * sn, y: wx * sn + wz * cs, ...(follow ? { run: r.speed > 3.7, fast: r.speed > 2.4 } : {}) }
  }

  /** after the controller: fly the hop, hold the chain length, draw the chain */
  post(dt: number, frame: AvatarFrame) {
    const g = this.game, c = g.ctl, r = g.mp?.remote
    const h = this.hop
    if (h) {
      h.t += dt
      const k = Math.min(1, h.t / h.T), e = smoother(k), arc = Math.sin(Math.PI * k)
      const x = h.ax + (h.bx - h.ax) * e, z = h.az + (h.bz - h.az) * e
      const y = Math.max(h.ay + (h.by - h.ay) * e + h.h * arc, height(x, z) + 0.35 * arc)
      c.held = { x, y, z, yaw: h.y0 + angDiff(h.y0, h.yaw) * Math.min(1, k * 3) }
      c.pos.set(x, y, z); c.yaw = c.held.yaw
      c.tilt = 0.55 * arc; c.flyW = 0.85 * arc; frame.fly = c.flyW // a little superhero lean, arms out
      if ((h.trail -= dt) <= 0) { h.trail = 0.16; g.spawnHeart(this.p.set(x, y + 1.2, z)) }
      if (k >= 1) {
        this.hop = null; c.held = null; c.tilt = 0; c.flyW = 0; c.pos.set(h.bx, h.by, h.bz); c.faceYaw = h.yaw; c.posture = 'stand'
        g.spawnHeart(this.p.set(h.bx, h.by + 2, h.bz)); c.delight()
      }
    }
    if (this.trail > 0 && r) { this.trail -= dt; if ((this.trail * 6) % 1 < dt * 6) g.spawnHeart(this.p.set(r.pos.x, r.pos.y + 1.6, r.pos.z)) }
    const gr = this.away()
    if (!gr) { this.ghop = null; if (r) r.ghostSeat = null }
    else if (gr.ghostSeat && !gr.ghostSeat.chain && !this.on) { /* the seat they were saved in: stay there until the chain leads them off */ }
    else if (this.on && c.seat) { if (!gr.ghostSeat) { this.ghop = null; gr.ghostSeat = { ride: c.seat.ride, slot: 1 - c.seat.slot, chain: true } } } // I got on: their body takes the other seat
    else if (gr.ghostSeat) { const { ride, slot } = gr.ghostSeat; gr.ghostSeat = null; ride.standPoint(slot, this.p); gr.puppet(this.p.x, height(this.p.x, this.p.z), this.p.z, ride.yaw, 0) } // I got off: so do they
    else if (this.ghop) { // their away body flies to land in front of me, facing me
      const q = this.ghop; q.t += dt
      const k = Math.min(1, q.t / q.T), e = smoother(k), arc = Math.sin(Math.PI * k)
      const dx = q.ax - c.pos.x, dz = q.az - c.pos.z, d = Math.hypot(dx, dz) || 1
      const bx = c.pos.x + (dx / d) * 0.85, bz = c.pos.z + (dz / d) * 0.85, by = height(bx, bz), face = Math.atan2(-dx, -dz)
      const x = q.ax + (bx - q.ax) * e, z = q.az + (bz - q.az) * e, y = Math.max(q.ay + (by - q.ay) * e + q.h * arc, height(x, z) + 0.35 * arc)
      gr.puppet(x, y, z, q.yaw + angDiff(q.yaw, face) * Math.min(1, k * 3), k < 1 ? 1 : 0)
      if ((q.trail -= dt) <= 0) { q.trail = 0.16; g.spawnHeart(this.p.set(x, y + 1.2, z)) }
      if (k >= 1) { this.ghop = null; g.spawnHeart(this.p.set(bx, by + 2, bz)) }
    } else if (this.on) { // on the chain, their away body follows me at the chain's length
      const dx = gr.pos.x - c.pos.x, dz = gr.pos.z - c.pos.z, d = Math.hypot(dx, dz), over = d - CHAIN_LEN
      const step = over <= 0 ? 0 : over > 4 ? over : Math.min(over, Math.max(c.speed, 1) * dt * 1.15), x = gr.pos.x - (dx / d) * step, z = gr.pos.z - (dz / d) * step
      const ground = height(x, z), gy = c.flying ? Math.max(ground, c.pos.y - 0.3) : ground, y = gr.pos.y + (gy - gr.pos.y) * Math.min(1, dt * 4)
      const fl = c.flying && y - ground > 0.6 ? 1 : 0
      if (step > 0 || Math.abs(y - gr.pos.y) > 0.01 || fl !== gr.flyFlag) gr.puppet(x, Math.max(ground, y), z, step > 0 ? Math.atan2(-dx, -dz) : gr.yaw, fl) // in the air with me when I fly, wings out
    }

    const linked = this.linked && !!r
    if (linked && r.live && !h && !c.seat && !c.held && !r.seated && !r.inBoat && !r.carSeat && !r.bikeSeat && !r.perched && !r.adv.am) { // the chain is taut: hold me at its length
      const dx = c.pos.x - r.pos.x, dz = c.pos.z - r.pos.z, d = Math.hypot(dx, dz), over = d - CHAIN_LEN
      if (over > 0) {
        const pull = over > 2.5 ? over - 2.5 + over * 0.25 : over * Math.min(1, dt * 12)
        if (!c.nudge(-(dx / d) * pull, -(dz / d) * pull) && over > 2.5) { c.pos.x -= (dx / d) * pull; c.pos.z -= (dz / d) * pull } // blocked and far: never let it stretch for ever
      }
    }
    this.draw(linked)
  }

  private build() {
    const geo = new THREE.TorusGeometry(0.042, 0.011, 6, 12); geo.scale(1, 1.35, 1)
    const mat = new THREE.MeshStandardMaterial({ color: '#f0b9a8', metalness: 0.85, roughness: 0.28, emissive: '#5a2a2a', emissiveIntensity: 0.25 })
    this.mesh = new THREE.InstancedMesh(geo, mat, LINKS); this.mesh.frustumCulled = false; this.mesh.castShadow = true
    const s = new THREE.Shape() // a little heart padlock in the middle of the chain
    s.moveTo(0, -0.07); s.bezierCurveTo(-0.1, 0, -0.07, 0.07, 0, 0.035); s.bezierCurveTo(0.07, 0.07, 0.1, 0, 0, -0.07)
    const hg = new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2 }); hg.center()
    this.charm = new THREE.Mesh(hg, new THREE.MeshStandardMaterial({ color: '#ff7ea4', metalness: 0.4, roughness: 0.35, emissive: '#ff5a8a', emissiveIntensity: 0.35 }))
    this.game.scene.add(this.mesh, this.charm)
  }

  private draw(show: boolean) {
    if (!show) { if (this.mesh) this.mesh.visible = this.charm!.visible = false; return }
    if (!this.mesh) this.build()
    const g = this.game, r = g.mp!.remote!, mesh = this.mesh!, charm = this.charm!
    const a = g.avatar.handWorld ? g.avatar.handWorld(this.a) : this.a.set(g.ctl.pos.x, g.ctl.pos.y + 0.9, g.ctl.pos.z)
    const b = r.rig.handWorld ? r.rig.handWorld(this.b) : this.b.set(r.pos.x, r.pos.y + 0.9, r.pos.z)
    const sag = Math.max(0.04, (CHAIN_LEN + 0.6 - a.distanceTo(b)) * 0.4)
    for (let i = 0; i <= LINKS; i++) {
      const t = i / LINKS, p = this.pts[i].lerpVectors(a, b, t)
      p.y -= sag * 4 * t * (1 - t); p.y = Math.max(p.y, height(p.x, p.z) + 0.03)
    }
    for (let i = 0; i < LINKS; i++) {
      const p0 = this.pts[i], p1 = this.pts[i + 1], dir = this.n.subVectors(p1, p0), len = dir.length() || 1e-4
      dir.divideScalar(len)
      this.q.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, dir).multiply(this.q2.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, i & 1 ? Math.PI / 2 : 0))
      this.m.compose(this.p.addVectors(p0, p1).multiplyScalar(0.5), this.q, this.s.set(1, Math.min(2.2, Math.max(0.6, len / 0.085)), 1))
      mesh.setMatrixAt(i, this.m)
    }
    mesh.instanceMatrix.needsUpdate = true; mesh.visible = true
    charm.position.copy(this.pts[LINKS >> 1]); charm.position.y -= 0.06; charm.lookAt(g.camera.position); charm.visible = true
  }
}
