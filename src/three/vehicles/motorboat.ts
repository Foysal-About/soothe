// A small wooden runabout with a windscreen and an outboard (an original design). Forward is +Z.
// Slot 0 (left) steers, slot 1 (right) rides. It only goes where the water is deeper than 0.9 m.
import * as THREE from 'three'
import { Vehicle, VK, part, type DriveIn } from './vehicle'
import { height, waterDepth, waterLevel } from '../terrain'
import { EDGE, edgeR } from '../outer'

const TOP = 12, ACCEL = 3.2, DEEP = 0.9
const M = {
  hull: new THREE.MeshStandardMaterial({ color: '#f4efe2', roughness: 0.5 }),
  wood: new THREE.MeshStandardMaterial({ color: '#9a5f36', roughness: 0.45, metalness: 0.05 }),
  stripe: new THREE.MeshStandardMaterial({ color: '#3f6e8a', roughness: 0.5 }),
  dark: new THREE.MeshStandardMaterial({ color: '#2b2a27', roughness: 0.6, metalness: 0.3 }),
  seat: new THREE.MeshStandardMaterial({ color: '#e9dcc0', roughness: 0.8 }),
  glass: new THREE.MeshStandardMaterial({ color: '#d4e8ee', transparent: true, opacity: 0.3, roughness: 0.05, depthWrite: false }),
}
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

/** a box whose front end narrows to a point (the hull and its deck) */
function bowBox(w: number, h: number, l: number) {
  const g = new THREE.BoxGeometry(w, h, l, 1, 1, 6), p = g.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < p.count; i++) { const t = Math.max(0, p.getZ(i) / (l / 2)); p.setX(i, p.getX(i) * (1 - 0.92 * t * t)) }
  g.computeVertexNormals(); return g
}

export class Motorboat extends Vehicle {
  readonly kind = VK.motorboat
  readonly name = 'Motorboat'
  hello = 'W for throttle, S to slow and back up, A/D to steer.'
  protected seatPos = [V(0.32, 0.5, -0.2), V(-0.32, 0.5, -0.2)]
  protected halfWidth = 0.85
  protected halfLength = 2.1
  onWake?: (x: number, z: number, s: number) => void
  onSplash?: (x: number, z: number, s: number) => void
  private wakeT = 0; private splashT = 0; private t = 0; private prop = new THREE.Group(); private spin = 0

  constructor() {
    super()
    const b = this.body
    part(bowBox(1.6, 0.6, 4.4), M.hull, 0, 0.1, 0, b)
    part(bowBox(1.64, 0.1, 4.45), M.stripe, 0, 0.3, 0, b)
    part(bowBox(1.5, 0.06, 4.3), M.wood, 0, 0.42, 0, b) // the varnished deck
    for (const s of this.seatPos) { part(new THREE.BoxGeometry(0.55, 0.12, 0.5), M.seat, s.x, s.y - 0.06, s.z, b); part(new THREE.BoxGeometry(0.55, 0.45, 0.1), M.seat, s.x, s.y + 0.18, s.z - 0.28, b) }
    part(new THREE.BoxGeometry(1.3, 0.38, 0.04), M.glass, 0, 0.66, 0.55, b).rotation.x = -0.45
    const sw = new THREE.Group(); sw.position.set(0.32, 0.78, 0.28); sw.rotation.x = -1.1; b.add(sw)
    part(new THREE.TorusGeometry(0.15, 0.02, 8, 18), M.dark, 0, 0, 0, sw)
    for (const s of [1, -1]) { const o = new THREE.Object3D(); o.position.set(s * 0.14, 0, 0); sw.add(o); this.gripObj.push(o) }
    part(new THREE.BoxGeometry(0.32, 0.5, 0.36), M.dark, 0, 0.5, -2.25, b) // the outboard
    part(new THREE.BoxGeometry(0.08, 0.6, 0.12), M.dark, 0, 0.0, -2.3, b)
    this.prop.position.set(0, -0.28, -2.35); b.add(this.prop)
    for (let i = 0; i < 3; i++) { const bl = part(new THREE.BoxGeometry(0.03, 0.18, 0.06), M.dark, 0, 0.09, 0); const a = new THREE.Group(); a.rotation.z = (i / 3) * Math.PI * 2; a.add(bl); this.prop.add(a) }
  }

  /** the nearest dry ground within 4 m round the hull, or null */
  private dry(slot: number, out: THREE.Vector3) {
    const side = (this.seatPos[slot] ?? this.seatPos[0]).x >= 0 ? 1 : -1, fx = Math.sin(this.yaw), fz = Math.cos(this.yaw)
    for (const r of [1.5, 2.1, 2.7, 3.3, 4]) for (let i = 0; i < 16; i++) {
      const a = (i % 2 ? -1 : 1) * Math.ceil(i / 2) * (Math.PI / 8) // fan out from the rider's own side
      const lx = Math.cos(a) * side * r, lz = Math.sin(a) * r, x = this.x + lx * fz + lz * fx, z = this.z - lx * fx + lz * fz
      if (waterDepth(x, z) < 0.3) return out.set(x, height(x, z), z)
    }
    return null
  }
  standPoint(slot: number, out: THREE.Vector3) { return this.dry(slot, out) ?? super.standPoint(slot, out) }
  canLeave(slot: number) { return this.speed < 1 && !!this.dry(slot, new THREE.Vector3()) }
  busyLine = 'Bring it in close to the shore first.'

  private ok(x: number, z: number) { return waterDepth(x, z) > DEEP && edgeR(x, z) < EDGE + 14 }

  protected sim(dt: number, input: DriveIn | null) {
    this.t += dt
    const th = input?.y ?? 0, st = input?.x ?? 0
    let a = th > 0.02 ? ACCEL * th * (1 - Math.max(0, this.v) / TOP) : th < -0.02 ? (this.v > 0.3 ? -ACCEL * 1.6 * -th : -ACCEL * 0.5 * -th * (1 + this.v / 2.5)) : 0
    a -= Math.sign(this.v) * (0.3 + 0.02 * this.v * this.v) // water drag
    const prev = this.v; this.v += a * dt
    if (Math.abs(th) < 0.02 && (Math.sign(prev) !== Math.sign(this.v) || Math.abs(this.v) < 0.05)) this.v = 0
    this.aux += (st - this.aux) * (1 - Math.exp(-dt * 4))
    this.yaw -= this.aux * 0.9 * Math.min(1, 0.25 + Math.abs(this.v) / 4) * Math.sign(this.v || 1) * dt
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), nx = this.x + fx * this.v * dt, nz = this.z + fz * this.v * dt
    const tip = Math.sign(this.v || 1) * 2.2
    if (this.ok(nx + fx * tip, nz + fz * tip)) { this.x = nx; this.z = nz }
    else { if (Math.abs(this.v) > 3) this.onBump?.(Math.min(1, Math.abs(this.v) / 12)); this.v *= Math.exp(-dt * 8); if (Math.abs(this.v) < 0.2) this.v = 0 } // shallows: it slows to a stop
    if (this.collide([-1.4, 0, 1.4], 0.8)) this.v *= 0.6
    const w = waterLevel(this.x, this.z)
    this.y = (w > -1e5 ? w : height(this.x, this.z)) + 0.02 + Math.sin(this.t * 1.7) * 0.03
    const k = 1 - Math.exp(-dt * 3), sp = Math.abs(this.v)
    this.pitch += (-Math.min(0.13, sp / TOP * 0.13) - this.pitch) * k // the bow lifts with speed
    this.roll += (this.aux * 0.14 * Math.min(1, sp / 6) - this.roll) * k
    if (sp > 1.5 && (this.wakeT -= dt) <= 0) { this.wakeT = 0.12; this.onWake?.(this.x - fx * 2.3, this.z - fz * 2.3, Math.min(1.4, 0.4 + sp / 10)) }
    if (sp > 6 && (this.splashT -= dt) <= 0) { this.splashT = 0.3; this.onSplash?.(this.x + fx * 1.9, this.z + fz * 1.9, Math.min(1, sp / 14)) }
  }

  protected draw(dt: number) {
    this.group.position.set(this.x, this.y, this.z); this.group.rotation.set(0, this.yaw, 0)
    this.body.rotation.set(this.pitch, 0, this.roll, 'YXZ')
    this.spin += (this.alive * 6 + this.v * 4) * dt; this.prop.rotation.z = this.spin
  }
  engine() { return { vol: this.alive, rate: Math.min(1, 0.15 + Math.abs(this.v) / TOP * 0.85) } }
}
