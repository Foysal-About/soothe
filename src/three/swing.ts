import * as THREE from 'three'
import { SWING } from './landmarks'
import { height } from './terrain'

// Tree-local frame: +Y up, the branch runs along +X, the swing travels along +Z (toward the pond).
const BRANCH_Y = 4.3, PIVOT_X = 2.15, ROPE = 3.7, PLANK_W = 1.5, PLANK_T = 0.075
export const SEAT_X = [-0.34, 0.34]
const toon = (c: string, o: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color: c, ...o })
const blob = (r: number, x: number, y: number, z: number, c: string, seed: number) => {
  const g = new THREE.IcosahedronGeometry(r, 1), p = g.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < p.count; i++) { const n = Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453; p.setXYZ(i, p.getX(i) * (1 + 0.14 * (n - Math.floor(n) - 0.5)), p.getY(i) * 0.86, p.getZ(i) * (1 + 0.14 * (n * 3 - Math.floor(n * 3) - 0.5))) }
  g.computeVertexNormals()
  const m = new THREE.Mesh(g, toon(c, { flatShading: true })); m.position.set(x, y, z); return m
}

const CANOPY = [[-0.4, 5.6, 0, 2.0], [1.2, 5.3, -0.6, 1.5], [-1.5, 5.0, 0.8, 1.5], [0.2, 6.5, 0.4, 1.5], [-0.9, 5.9, -1.1, 1.4], [1.7, 5.9, 0.9, 1.1], [3.0, 5.0, 0.2, 0.9]]

/** A big oak with a thick branch and a two-person plank swing hung from it by ropes that end on the branch. */
export class Swing {
  readonly group = new THREE.Group()
  readonly solid = { x: SWING.x, z: SWING.z, r: 0.8 }
  angle = 0; vel = 0; riders = 0
  private seat = new THREE.Group()
  private canopy = new THREE.Group()

  constructor() {
    const root = this.group; root.position.set(SWING.x, SWING.y, SWING.z); root.rotation.y = SWING.yaw
    const bark = toon('#7a5a44')
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.8, 5.0, 10, 4), bark); trunk.position.y = 2.5
    const tp = trunk.geometry.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < tp.count; i++) { const y = tp.getY(i); tp.setX(i, tp.getX(i) + Math.sin(y * 1.3) * 0.07); tp.setZ(i, tp.getZ(i) + Math.cos(y * 1.1) * 0.06) }
    trunk.geometry.computeVertexNormals()
    for (let i = 0; i < 5; i++) { // root flare
      const a = (i / 5) * 6.28 + 0.4, r = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.24, 0.9, 6), bark)
      r.position.set(Math.cos(a) * 0.72, 0.18, Math.sin(a) * 0.72); r.rotation.set(Math.sin(a) * 1.15, 0, -Math.cos(a) * 1.15); root.add(r)
    }
    const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.27, 3.7, 8, 3), bark) // tapers away from the trunk
    branch.rotation.z = Math.PI / 2 + 0.05; branch.position.set(1.6, BRANCH_Y + 0.08, 0)
    const stub = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 6), bark); stub.position.set(-0.05, BRANCH_Y, 0); stub.scale.set(1, 0.9, 1.1)
    root.add(trunk, branch, stub)
    const greens = ['#3f8a3c', '#4d9a40', '#5fae48', '#79bf4c', '#3a7d3a']
    CANOPY.forEach(([x, y, z, r], i) => this.canopy.add(blob(r, x, y, z, greens[i % greens.length], i + 1)))
    root.add(this.canopy)

    // the seat hangs from the branch: its origin IS the branch line, so ropes physically start on the branch
    this.seat.position.set(PIVOT_X, BRANCH_Y, 0)
    const rope = toon('#c9b48a'), wood = toon('#b98757')
    for (const sx of [-0.7, 0.7]) {
      const r = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, ROPE, 6), rope); r.position.set(sx, -ROPE / 2, 0)
      const wrap = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.03, 6, 12), rope); wrap.rotation.y = Math.PI / 2; wrap.position.set(sx, 0, 0) // loop around the branch
      const knot = new THREE.Mesh(new THREE.SphereGeometry(0.04, 6, 6), rope); knot.position.set(sx, -ROPE + PLANK_T, 0)
      this.seat.add(r, wrap, knot)
    }
    const plank = new THREE.Mesh(new THREE.BoxGeometry(PLANK_W, PLANK_T, 0.36), wood); plank.position.set(0, -ROPE + PLANK_T / 2, 0)
    for (const sx of [-1, 1]) { const cap = new THREE.Mesh(new THREE.CylinderGeometry(PLANK_T / 2, PLANK_T / 2, 0.36, 8), wood); cap.rotation.x = Math.PI / 2; cap.position.set(sx * PLANK_W / 2, -ROPE + PLANK_T / 2, 0); this.seat.add(cap) }
    this.seat.add(plank)
    root.add(this.seat)
    root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true } })
  }

  /** gravity pendulum; riders pump it up gently, an empty swing settles */
  /** foliage spheres in world space, so the camera never ends up inside the leaves */
  canopySpheres() {
    const p = this.group.position
    return CANOPY.map(([x, y, z, r]) => { const c = Math.cos(SWING.yaw), s = Math.sin(SWING.yaw); return { x: p.x + x * c + z * s, y: p.y + y, z: p.z - x * s + z * c, r: r * 1.05 } })
  }

  update(dt: number, t: number) {
    const d = Math.min(dt, 1 / 30)
    this.vel += (-(9.81 / ROPE) * Math.sin(this.angle) - (this.riders ? 0.05 : 0.28) * this.vel) * d
    if (this.riders > 0) {
      const target = this.riders > 1 ? 0.6 : 0.46, amp = Math.abs(this.angle)
      if (amp < target) this.vel += (Math.abs(this.vel) > 0.04 ? Math.sign(this.vel) : -1) * 0.85 * d * (1 - amp / target)
    }
    if (Math.abs(this.angle) > 0.62) this.vel -= Math.sign(this.angle) * 0.9 * (Math.abs(this.angle) - 0.62) * d * 6 // a big push settles back to a calm arc
    const lim = 0.78
    this.angle += this.vel * d
    if (Math.abs(this.angle) > lim) { this.angle = Math.sign(this.angle) * lim; if (this.vel * this.angle > 0) this.vel = 0 }
    this.seat.rotation.x = this.angle
    this.canopy.rotation.z = Math.sin(t * 0.5) * 0.008; this.canopy.rotation.x = Math.sin(t * 0.37 + 1) * 0.006
  }
  /** a push in the direction the swing is already going (or forward from rest) */
  push(power = 0.9) { this.vel += (this.vel > 0.05 ? 1 : -1) * power }
  /** the point where a rider's root (feet origin) must be so their pelvis sits on the plank. hipDrop = leg length / 2 */
  rootPos(slot: number, hipDrop: number, out: THREE.Vector3) {
    out.set(SEAT_X[slot], -ROPE + PLANK_T + 0.085 - hipDrop, 0)
    return this.seat.localToWorld(out)
  }
  /** where to stand before stepping onto the swing, beside the plank */
  standPoint(slot: number, out: THREE.Vector3) {
    // slot 0's side faces the trunk, so step in from just in front of the branch; slot 1 steps in from the open end
    if (slot === 0) out.set(1.05, 0, 0.9); else out.set(PIVOT_X + SEAT_X[1] + 1.05, 0, 0.15)
    this.group.localToWorld(out); out.y = height(out.x, out.z); return out
  }
  /** a clear spot in front of the tree to head for first, so nobody walks into the trunk on the way to the plank */
  approachPoint(slot: number, out: THREE.Vector3) {
    out.set(slot === 0 ? 1.1 : PIVOT_X + SEAT_X[1] + 1.2, 0, 2.6)
    this.group.localToWorld(out); out.y = height(out.x, out.z); return out
  }
  get yaw() { return SWING.yaw }
}
