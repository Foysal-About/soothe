// A small two-seat helicopter (an original design: cream and sage, a glass bubble, a slim tail). Forward is +Z.
// Slot 0 (front left) flies it, slot 1 (front right) rides along. Same ownership as the other vehicles: the pilot's
// screen simulates it and sends its pose; the other screen follows (see vehicle.ts).
import * as THREE from 'three'
import { Vehicle, VK, part, tube, type DriveIn, type VehPose } from './vehicle'
import { height, waterDepth, waterLevel } from '../terrain'
import { EDGE, edgeR } from '../outer'
import { inRidge } from '../ridge'

const CRUISE = 16, BOOST = 26, CLIMB = 5, TURN = 1.1, SPOOL_UP = 2.5, SPOOL_DOWN = 5, LIFTOFF = 0.85
const AUTOROT = 2.5, TREE_CLEAR = 15, ROTOR_R = 4.6

const M = {
  cream: new THREE.MeshStandardMaterial({ color: '#f3ead6', roughness: 0.45, metalness: 0.1 }),
  sage: new THREE.MeshStandardMaterial({ color: '#7fa88a', roughness: 0.5, metalness: 0.15 }),
  dark: new THREE.MeshStandardMaterial({ color: '#2e3134', roughness: 0.6, metalness: 0.4 }),
  metal: new THREE.MeshStandardMaterial({ color: '#c9ccd0', roughness: 0.3, metalness: 0.8 }),
  seat: new THREE.MeshStandardMaterial({ color: '#8a5a36', roughness: 0.7 }),
  glass: new THREE.MeshStandardMaterial({ color: '#cfe6ee', roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }),
}
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

export class Heli extends Vehicle {
  readonly kind = VK.heli
  readonly name = 'Helicopter'
  hello = 'Space to lift off, W/S to fly forward and back, A/D to turn, C to come down.'
  busyLine = 'Land first.'
  protected seatPos = [V(0.38, 1.02, 0.35), V(-0.38, 1.02, 0.35)]
  protected halfWidth = 1.1
  protected halfLength = 1.8
  /** resting on the ground (only then can anyone step out) */
  grounded = true
  /** said when the helicopter is turned away (the ridge's airspace) */
  onRefuse?: (s: string) => void
  private vx = 0; private vz = 0; private vy = 0; private refuseT = 0; private t = 0; private load = 0
  private rotor = new THREE.Group(); private tail = new THREE.Group(); private disc: THREE.Mesh; private discMat: THREE.MeshBasicMaterial
  private wash: THREE.Mesh; private washMat: THREE.MeshBasicMaterial
  private spinA = 0

  constructor() {
    super()
    const b = this.body
    // the cabin: a cream tub under a glass bubble, sage stripe, a nose light
    const tub = part(new THREE.SphereGeometry(1, 24, 16, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5), M.cream, 0, 1.25, 0.25, b); tub.scale.set(1.0, 0.75, 1.75)
    part(new THREE.CylinderGeometry(1.0, 1.0, 0.12, 24, 1, true), M.sage, 0, 1.2, 0.25, b).scale.set(1.0, 1, 1.75)
    const bub = part(new THREE.SphereGeometry(1, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), M.glass, 0, 1.24, 0.25, b); bub.scale.set(1.0, 1.0, 1.75); bub.castShadow = false
    part(new THREE.BoxGeometry(1.5, 0.08, 2.2), M.dark, 0, 0.66, 0.25, b) // floor
    for (const s of this.seatPos) { part(new THREE.BoxGeometry(0.5, 0.12, 0.5), M.seat, s.x, s.y - 0.12, s.z - 0.05, b); part(new THREE.BoxGeometry(0.5, 0.6, 0.1), M.seat, s.x, s.y + 0.2, s.z - 0.32, b) }
    part(new THREE.BoxGeometry(1.2, 0.3, 0.25), M.dark, 0, 1.05, 1.25, b) // the console
    // controls: the cyclic between the pilot's knees and the collective at the pilot's side (the hands hold these)
    tube(V(0.3, 0.7, 0.85), V(0.3, 1.05, 0.8), 0.02, M.dark, b); tube(V(0.68, 0.72, 0.5), V(0.66, 0.92, 0.72), 0.02, M.dark, b)
    for (const p of [V(0.3, 1.07, 0.79), V(0.66, 0.94, 0.73)]) { const g = new THREE.Object3D(); g.position.copy(p); b.add(g); this.gripObj.push(g) }
    // engine housing, mast, the main rotor and its blur disc
    part(new THREE.BoxGeometry(0.9, 0.5, 1.4), M.cream, 0, 2.1, -0.45, b)
    tube(V(0, 2.2, -0.1), V(0, 2.55, -0.1), 0.07, M.metal, b)
    this.rotor.position.set(0, 2.58, -0.1); b.add(this.rotor)
    part(new THREE.CylinderGeometry(0.16, 0.16, 0.12, 12), M.metal, 0, 0, 0, this.rotor)
    for (let i = 0; i < 3; i++) { const bl = part(new THREE.BoxGeometry(0.26, 0.035, ROTOR_R), M.dark, 0, 0, ROTOR_R / 2, undefined); const arm = new THREE.Group(); arm.rotation.y = (i / 3) * Math.PI * 2; arm.add(bl); this.rotor.add(arm) }
    this.discMat = new THREE.MeshBasicMaterial({ color: '#3a3d40', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide })
    this.disc = new THREE.Mesh(new THREE.CircleGeometry(ROTOR_R, 32).rotateX(-Math.PI / 2), this.discMat); this.disc.position.set(0, 2.58, -0.1); b.add(this.disc)
    // tail boom, fin, tail rotor
    const boom = part(new THREE.CylinderGeometry(0.12, 0.28, 4.4, 12), M.cream, 0, 1.55, -3.2, b); boom.rotation.x = Math.PI / 2 - 0.06
    part(new THREE.BoxGeometry(0.08, 1.0, 0.7), M.sage, 0, 2.05, -5.25, b).rotation.x = -0.35
    part(new THREE.BoxGeometry(1.2, 0.06, 0.35), M.sage, 0, 1.45, -4.6, b)
    this.tail.position.set(0.14, 1.8, -5.3); b.add(this.tail)
    for (let i = 0; i < 2; i++) { const bl = part(new THREE.BoxGeometry(0.03, 1.0, 0.12), M.dark); bl.rotation.x = i * Math.PI / 2; this.tail.add(bl) }
    // skids and struts
    for (const s of [1, -1]) {
      tube(V(s * 0.85, 0.06, -1.3), V(s * 0.85, 0.06, 1.6), 0.05, M.metal, b); tube(V(s * 0.85, 0.06, 1.6), V(s * 0.85, 0.22, 1.85), 0.05, M.metal, b)
      for (const z of [-0.7, 1.0]) tube(V(s * 0.85, 0.06, z), V(s * 0.45, 0.68, z), 0.04, M.metal, b)
    }
    // downwash: a pale ring of blown grass and dust on the ground under it
    this.washMat = new THREE.MeshBasicMaterial({ color: '#e8e2cc', transparent: true, opacity: 0, depthWrite: false })
    this.wash = new THREE.Mesh(new THREE.RingGeometry(2.2, 6.5, 32, 1).rotateX(-Math.PI / 2), this.washMat); this.wash.renderOrder = 3; this.group.add(this.wash)
  }

  protected reset() { this.vx = this.vz = this.vy = 0; this.grounded = true }
  private simulating = true
  update(dt: number, input: DriveIn | null, simulate: boolean) {
    if (simulate && !this.simulating) { this.vx = Math.sin(this.yaw) * this.v; this.vz = Math.cos(this.yaw) * this.v; this.vy = 0 } // taking over from the other screen (its pilot left): carry on from what it showed
    this.simulating = simulate
    super.update(dt, input, simulate)
    if (!simulate) this.grounded = this.y - this.floorAt(this.x, this.z) < 0.2 && waterDepth(this.x, this.z) < 0.05 && this.speed < 0.6
  }
  canLeave(slot: number) {
    if (!this.grounded || this.speed > 1) return false
    const p = this.standPoint(slot, new THREE.Vector3())
    return waterDepth(p.x, p.z) < 0.4
  }
  /** extrapolate along the heading by the sent speed (vertical motion is eased, not predicted) */
  protected fwdOf(s: VehPose) { return { x: Math.sin(s.yaw) * s.v, y: 0, z: Math.cos(s.yaw) * s.v } }

  /** the lowest the skids may go at x,z: the ground, or just over the water */
  private floorAt(x: number, z: number) { const w = waterLevel(x, z); return Math.max(height(x, z), w > -1e5 ? w + 0.6 : -Infinity) }

  protected sim(dt: number, input: DriveIn | null) {
    this.t += dt; this.refuseT -= dt
    this.aux = Math.max(0, Math.min(1, this.aux + (input ? dt / SPOOL_UP : -dt / SPOOL_DOWN)))
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw)
    if (this.grounded) {
      this.vx = this.vz = this.vy = 0; this.v = 0; this.load = 0.2
      this.y = this.floorAt(this.x, this.z)
      if (input && this.aux > LIFTOFF && input.lift > 0.1) { this.grounded = false; this.vy = 1.2 }
      this.settle(dt); return
    }
    const flying = !!input && this.aux > LIFTOFF
    let fwd = this.vx * fx + this.vz * fz, side = this.vx * fz - this.vz * fx, tf = 0
    if (flying) {
      const turn = TURN / (1 + Math.abs(fwd) / 18)
      this.yaw -= input.x * turn * dt
      tf = input.y * (input.boost ? BOOST : CRUISE)
      fwd += (tf - fwd) * (1 - Math.exp(-dt * (Math.abs(tf) > Math.abs(fwd) ? 0.8 : 0.6)))
      side *= Math.exp(-dt * 1.6)
      const ty = input.lift * CLIMB + Math.sin(this.t * 1.3) * 0.08 // a tiny idle bob in the hover
      this.vy += (ty - this.vy) * (1 - Math.exp(-dt * 2.2))
    } else { // nobody at the controls (or the rotor is winding down): autorotate gently to the ground
      fwd *= Math.exp(-dt * 0.5); side *= Math.exp(-dt * 0.8)
      this.vy += (-AUTOROT - this.vy) * (1 - Math.exp(-dt * 1.5))
    }
    const nfx = Math.sin(this.yaw), nfz = Math.cos(this.yaw)
    this.vx = nfx * fwd + nfz * side; this.vz = nfz * fwd - nfx * side
    // the edge of the world: the push turns it back inward
    const er = edgeR(this.x, this.z)
    if (er > EDGE + 10) { const l = Math.hypot(this.x, this.z) || 1, ox = this.x / l, oz = this.z / l, out = this.vx * ox + this.vz * oz; if (out > -3) { this.vx -= (out + 3) * ox; this.vz -= (out + 3) * oz } }
    let nx = this.x + this.vx * dt, nz = this.z + this.vz * dt
    if (inRidge(nx, nz) && !inRidge(this.x, this.z)) { // Lumen Ridge is climbed, not flown over
      nx = this.x; nz = this.z; this.vx *= -0.5; this.vz *= -0.5
      if (this.refuseT <= 0) { this.refuseT = 4; this.onRefuse?.('The winds over the ridge are too strong.') }
    }
    this.x = nx; this.z = nz
    const fl = Math.max(this.floorAt(this.x, this.z), this.floorAt(this.x + this.vx * 0.8, this.z + this.vz * 0.8), this.floorAt(this.x + this.vx * 1.6, this.z + this.vz * 1.6)) // looks ahead so a hillside is cleared
    if (this.y < fl + TREE_CLEAR) { // trunks, houses: the rotor disc keeps clear
      const sp = Math.hypot(this.vx, this.vz)
      if (this.collide([0], ROTOR_R * 0.85)) { this.vx *= 0.5; this.vz *= 0.5; if (sp > 3) this.onBump?.(Math.min(1, sp / 15)) }
    }
    this.y += this.vy * dt
    const ground = this.floorAt(this.x, this.z), ceil = Math.min(ground + 110, 190)
    if (this.y > ceil) { this.y = ceil; this.vy = Math.min(0, this.vy) }
    if (this.y <= fl) {
      const dry = waterDepth(this.x, this.z) < 0.05, descending = !flying || (input!.lift < -0.1) || this.vy < -0.5
      if (dry && descending && this.y <= ground + 0.02) { // touchdown
        const sp = Math.hypot(this.vx, this.vz); if (sp > 6 || this.vy < -4) this.onBump?.(Math.min(1, (sp + Math.max(0, -this.vy)) / 12))
        this.y = ground; this.grounded = true; this.vx = this.vz = this.vy = 0; this.v = 0; this.settle(dt); return
      }
      this.y = fl; this.vy = Math.max(0, this.vy)
    }
    this.v = this.vx * nfx + this.vz * nfz
    this.load = Math.min(1, 0.35 + Math.abs(this.vy) / CLIMB * 0.4 + Math.hypot(this.vx, this.vz) / BOOST * 0.5)
    // tilt: nose down with speed and while speeding up, a bank into turns
    const pt = THREE.MathUtils.clamp(this.v / BOOST * 0.22 + (tf - this.v) * 0.012, -0.3, 0.35), rt = flying ? THREE.MathUtils.clamp(input!.x * 0.28 * Math.min(1, Math.abs(this.v) / 8 + 0.3), -0.35, 0.35) : 0
    const k = 1 - Math.exp(-dt * 3); this.pitch += (pt - this.pitch) * k; this.roll += (rt - this.roll) * k
  }
  /** on the ground the body follows the slope under its skids */
  private settle(dt: number) {
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw)
    const hf = height(this.x + fx * 1.4, this.z + fz * 1.4), hb = height(this.x - fx * 1.2, this.z - fz * 1.2), hl = height(this.x + fz * 0.85, this.z - fx * 0.85), hr = height(this.x - fz * 0.85, this.z + fx * 0.85)
    const k = 1 - Math.exp(-dt * 6)
    this.pitch += (Math.atan2(hb - hf, 2.6) - this.pitch) * k; this.roll += (Math.atan2(hl - hr, 1.7) - this.roll) * k
  }

  protected draw(dt: number) {
    this.group.position.set(this.x, this.y, this.z); this.group.rotation.set(0, this.yaw, 0)
    this.body.rotation.set(this.pitch, 0, this.roll, 'YXZ')
    this.spinA += this.aux * 42 * dt
    this.rotor.rotation.y = this.spinA; this.tail.rotation.x = this.spinA * 1.7
    this.discMat.opacity = Math.max(0, (this.aux - 0.55) / 0.45) ** 2 * 0.22
    const ground = height(this.x, this.z), w = waterLevel(this.x, this.z), gy = Math.max(ground, w > -1e5 ? w : -Infinity), alt = this.y - gy
    this.washMat.opacity = this.aux > 0.6 ? (this.aux - 0.6) / 0.4 * Math.max(0, 1 - alt / 6) * 0.35 : 0
    this.wash.visible = this.washMat.opacity > 0.01
    this.wash.position.set(0, gy - this.y + 0.08, 0); this.wash.rotation.y = -this.spinA * 0.05
  }

  engine() { return { vol: this.aux, rate: 0.4 + 0.6 * this.load * Math.min(1, this.aux / LIFTOFF) } }
  cockpit(slot: number, out: THREE.Vector3) { const s = this.seatPos[slot] ?? this.seatPos[0]; return this.body.localToWorld(out.set(s.x, s.y + 0.75, s.z + 0.05)) }
}
