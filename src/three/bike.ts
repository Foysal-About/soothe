import * as THREE from 'three'
import type { Ride } from './boat'
import { inCottage } from './landmarks'
import { ROAD_W, WORLD, edgeR, height, roadDist, slope, waterDepth } from './terrain'
import type { Solid } from './vegetation'

/**
 * A tandem bicycle for two, parked beside the cottage. Forward is +Z. Slot 0 (the captain, in front) pedals and steers;
 * slot 1 (the stoker, behind) rides along, and a second pair of legs makes it a little faster. Same ownership and
 * sync pattern as the car: whoever rides in front simulates it, the other screen follows what they send.
 */
const WB = 1.95, FZ = 0.98, RZ = FZ - WB, WR = 0.34
const SEAT_Z = [0.32, -0.5], SEAT_Y = 0.9, CRANK_Z = [0.12, -0.7], CRANK_Y = 0.3
const MAX = 6.2, DUO = 1.25, PEDAL = 2.2, BRAKE = 6, GRAV = 9.8

export interface BikeNet { x: number; z: number; yaw: number; v: number; steer: number }
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
const up = new THREE.Vector3(0, 1, 0)

/** a tube between two points */
function tube(a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material) {
  const d = b.clone().sub(a), m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 8), mat)
  m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(up, d.normalize()); m.castShadow = true
  return m
}
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

export class Bike implements Ride {
  readonly group = new THREE.Group()
  private body = new THREE.Group() // leans into turns and pitches with the ground
  readonly hello = 'A bicycle made for two. The front rider pedals and steers.'
  readonly rigid = true
  x = 0; z = 0; yaw = 0; v = 0; steer = 0
  angle = 0
  /** the stoker is aboard: more power */
  duo = false
  solids: Solid[] = []
  onBump?: (s: number) => void
  /** hands: front bar ends, then the stoker's bar */
  readonly grips: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()]
  readonly backGrips: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()]
  private gripObj: THREE.Object3D[] = []
  private wheels: THREE.Object3D[] = []; private fork = new THREE.Group(); private cranks: THREE.Object3D[] = []
  private spin = 0; private crank = 0; private lean = 0; private pitch = 0
  private tgt: BikeNet | null = null; private tgtAge = 0

  constructor() {
    const frame = new THREE.MeshStandardMaterial({ color: '#7fa88a', roughness: 0.35, metalness: 0.4 })
    const chrome = new THREE.MeshStandardMaterial({ color: '#d9d9d4', roughness: 0.2, metalness: 0.9 })
    const dark = new THREE.MeshStandardMaterial({ color: '#2b2622', roughness: 0.8 })
    const leather = new THREE.MeshStandardMaterial({ color: '#8a5a36', roughness: 0.6 })
    const wicker = new THREE.MeshStandardMaterial({ color: '#c9a46a', roughness: 0.9 })
    const b = this.body; this.group.add(b)
    // frame: two seat tubes, top and bottom tubes, chain stays to the back wheel
    const h0 = V(0, CRANK_Y, CRANK_Z[0]), h1 = V(0, CRANK_Y, CRANK_Z[1]), s0 = V(0, SEAT_Y - 0.08, SEAT_Z[0] - 0.08), s1 = V(0, SEAT_Y - 0.08, SEAT_Z[1] - 0.08)
    const head = V(0, 0.82, FZ - 0.2), headLo = V(0, 0.58, FZ - 0.14), rear = V(0, WR, RZ)
    for (const [a, c] of [[h0, s0], [h1, s1], [s0, head], [s1, s0], [h0, headLo], [h1, h0], [h1, s0], [h1, rear], [s1, rear]] as const) b.add(tube(a, c, 0.022, frame))
    for (const s of [-0.06, 0.06]) b.add(tube(V(s, WR, RZ), V(0, CRANK_Y, CRANK_Z[1]), 0.012, frame))
    b.add(tube(head, headLo, 0.03, frame))
    // saddles and posts
    SEAT_Z.forEach((z) => {
      b.add(tube(V(0, SEAT_Y - 0.12, z - 0.1), V(0, SEAT_Y - 0.02, z - 0.06), 0.014, chrome))
      const sd = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 8), leather); sd.scale.set(0.9, 0.35, 1.4); sd.position.set(0, SEAT_Y, z - 0.04); sd.castShadow = true; b.add(sd)
    })
    // the stoker's bar is fixed to the captain's seat post
    const sb = new THREE.Group(); sb.position.set(0, SEAT_Y - 0.02, SEAT_Z[0] - 0.14); b.add(sb)
    sb.add(tube(V(-0.2, 0.03, -0.1), V(0.2, 0.03, -0.1), 0.012, chrome), tube(V(0, -0.05, 0.04), V(0, 0.03, -0.1), 0.012, chrome))
    for (const s of [0.2, -0.2]) { const g = new THREE.Object3D(); g.position.set(s, 0.03, -0.1); sb.add(g); this.gripObj.push(g) }
    // fork, front wheel, handlebar and basket turn together
    this.fork.position.set(0, 0.82, FZ - 0.2); b.add(this.fork)
    const fwd = V(0, WR - 0.82, 0.2)
    for (const s of [-0.05, 0.05]) this.fork.add(tube(V(s, 0, 0), V(s, fwd.y, fwd.z), 0.014, chrome))
    this.fork.add(tube(V(0, 0, 0), V(0, 0.2, -0.06), 0.016, chrome), tube(V(-0.26, 0.22, -0.12), V(0.26, 0.22, -0.12), 0.013, chrome))
    for (const s of [0.26, -0.26]) {
      const g = new THREE.Object3D(); g.position.set(s, 0.22, -0.12); this.fork.add(g); this.gripObj.push(g)
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.1, 8), dark); grip.rotation.z = Math.PI / 2; grip.position.set(s, 0.22, -0.12); this.fork.add(grip)
    }
    const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.14, 0.2, 12, 1, true), wicker); basket.position.set(0, 0.08, 0.2); basket.castShadow = true; this.fork.add(basket)
    const bloom = ['#e86a7a', '#f2c14e', '#ffffff', '#c86ad8']
    for (let i = 0; i < 7; i++) { const f = new THREE.Mesh(new THREE.SphereGeometry(0.04, 6, 5), new THREE.MeshStandardMaterial({ color: bloom[i % 4], roughness: 0.7 })); f.position.set(Math.cos(i * 2.4) * 0.09, 0.2 + (i % 3) * 0.02, 0.2 + Math.sin(i * 2.4) * 0.09); this.fork.add(f) }
    // wheels: tyre, rim, spokes
    const wheel = () => {
      const w = new THREE.Group(), s = new THREE.Group(); w.add(s); w.userData.spin = s
      const tyre = new THREE.Mesh(new THREE.TorusGeometry(WR - 0.02, 0.025, 8, 32), dark); tyre.rotation.y = Math.PI / 2; tyre.castShadow = true; s.add(tyre)
      const rim = new THREE.Mesh(new THREE.TorusGeometry(WR - 0.05, 0.008, 6, 32), chrome); rim.rotation.y = Math.PI / 2; s.add(rim)
      for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; s.add(tube(V(0, 0, 0), V(0, Math.sin(a) * (WR - 0.05), Math.cos(a) * (WR - 0.05)), 0.003, chrome)) }
      return w
    }
    const fw = wheel(); fw.position.set(0, fwd.y, fwd.z); this.fork.add(fw)
    const rw = wheel(); rw.position.set(0, WR, RZ); b.add(rw)
    this.wheels = [fw, rw]
    // cranks and pedals, with a chain between them
    CRANK_Z.forEach((z) => {
      const c = new THREE.Group(); c.position.set(0, CRANK_Y, z); b.add(c); this.cranks.push(c)
      c.add(new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.01, 16), chrome).rotateZ(Math.PI / 2))
      for (const s of [1, -1]) { c.add(tube(V(0.07 * s, 0, 0), V(0.07 * s, 0.16 * s, 0), 0.01, chrome)); const p = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.02, 0.06), dark); p.position.set(0.12 * s, 0.16 * s, 0); c.add(p) }
    })
    b.add(tube(V(0.05, CRANK_Y + 0.08, CRANK_Z[0]), V(0.05, CRANK_Y + 0.08, CRANK_Z[1]), 0.006, dark), tube(V(0.05, CRANK_Y - 0.08, CRANK_Z[0]), V(0.05, CRANK_Y - 0.08, CRANK_Z[1]), 0.006, dark))
  }

  /* ---- ride interface ---- */
  rootPos(slot: number, hipDrop: number, out: THREE.Vector3) { return this.body.localToWorld(out.set(0, SEAT_Y + 0.06 - hipDrop * 0.6, SEAT_Z[slot] ?? 0)) }
  /** step off to the left, beside your own seat */
  standPoint(slot: number, out: THREE.Vector3) {
    for (const s of [1, -1]) { this.group.localToWorld(out.set(s * 0.85, 0, SEAT_Z[slot] ?? 0)); out.y = height(out.x, out.z); if (waterDepth(out.x, out.z) < 0.4) break }
    return out
  }
  distTo(x: number, z: number) {
    const dx = x - this.x, dz = z - this.z, fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), a = Math.max(-1, Math.min(1, dx * fx + dz * fz))
    return Math.hypot(dx - fx * a, dz - fz * a)
  }
  get speed() { return Math.abs(this.v) }
  get kmh() { return Math.round(Math.abs(this.v) * 3.6) }

  place(x: number, z: number, yaw: number) { this.x = x; this.z = z; this.yaw = yaw; this.v = 0; this.steer = 0; this.tgt = null; this.pose(0.016) }
  receive(s: BikeNet) { this.tgt = s; this.tgtAge = 0 }
  private follow(dt: number) {
    const s = this.tgt; if (!s) return
    this.tgtAge += dt
    const age = Math.min(0.25, this.tgtAge + 0.07), k = 1 - Math.exp(-dt * 9)
    this.x += (s.x + Math.sin(s.yaw) * s.v * age - this.x) * k; this.z += (s.z + Math.cos(s.yaw) * s.v * age - this.z) * k
    this.yaw += angDiff(this.yaw, s.yaw) * k; this.v += (s.v - this.v) * k; this.steer += (s.steer - this.steer) * k
  }

  private blocked(x: number, z: number) { return edgeR(x, z) > WORLD.edge + 14 || waterDepth(x, z) > 0.45 || slope(x, z) > 0.62 || inCottage(x, z) }

  /** throttle: W pedals, S brakes (and walks it back slowly); steer: A/D. Null input: it rolls to a stop */
  update(dt: number, input: { throttle: number; steer: number } | null, riding: boolean) {
    if (!riding) this.follow(dt)
    else this.ride(dt, input)
    this.pose(dt)
  }

  private ride(dt: number, input: { throttle: number; steer: number } | null) {
    const th = input?.throttle ?? 0, st = input?.steer ?? 0, fx = Math.sin(this.yaw), fz = Math.cos(this.yaw)
    const road = roadDist(this.x, this.z) < ROAD_W + 0.5, top = MAX * (this.duo ? DUO : 1) * (road ? 1 : 0.75)
    let a = 0
    if (th > 0.02) a = this.v > -0.2 ? PEDAL * th * (1 - Math.max(0, this.v) / top) * (this.duo ? DUO : 1) : BRAKE
    else if (th < -0.02) a = this.v > 0.3 ? -BRAKE * -th : -0.8 * -th * (1 + this.v / 1.2) // back it up at a walking pace
    a -= Math.sign(this.v) * (0.12 + (road ? 0 : 0.35))
    a -= GRAV * Math.max(-0.4, Math.min(0.4, (height(this.x + fx, this.z + fz) - height(this.x - fx, this.z - fz)) / 2)) * 0.6
    const prev = this.v; this.v += a * dt
    if (Math.abs(th) < 0.02 && (Math.sign(prev) !== Math.sign(this.v) || Math.abs(this.v) < 0.08)) this.v = 0
    const maxSt = 0.6 / (1 + (this.v / 4) ** 2)
    this.steer += (-st * maxSt / 0.6 - this.steer) * (1 - Math.exp(-dt * 6))
    if (Math.abs(this.v) > 0.1) this.yaw += (this.v / WB) * Math.tan(this.steer * 0.6) * dt
    const nfx = Math.sin(this.yaw), nfz = Math.cos(this.yaw), nx = this.x + nfx * this.v * dt, nz = this.z + nfz * this.v * dt
    if (this.blocked(nx + nfx * 1.1, nz + nfz * 1.1) || this.blocked(nx - nfx * 1.1, nz - nfz * 1.1)) { if (Math.abs(this.v) > 1.5) this.onBump?.(Math.min(1, Math.abs(this.v) / 8)); this.v *= -0.15 }
    else { this.x = nx; this.z = nz }
    for (const off of [-0.8, 0, 0.8]) { // trunks, rocks, the house walls: three small circles along the bike
      const cx = this.x + nfx * off, cz = this.z + nfz * off
      for (const so of this.solids) {
        const dx = cx - so.x, dz = cz - so.z, m = so.r + 0.35; if (dx > m || dx < -m || dz > m || dz < -m) continue
        const d = Math.hypot(dx, dz); if (d >= m) continue
        this.x += (dx / (d || 1)) * (m - d); this.z += (dz / (d || 1)) * (m - d)
        if (Math.abs(this.v) > 2) this.onBump?.(Math.min(1, Math.abs(this.v) / 10)); this.v *= 0.6
      }
    }
  }

  private pose(dt: number) {
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), d = Math.min(dt, 0.05)
    const hf = height(this.x + fx * FZ, this.z + fz * FZ), hr = height(this.x + fx * RZ, this.z + fz * RZ)
    this.pitch = -Math.atan2(hf - hr, WB); this.angle = this.pitch
    const leanT = THREE.MathUtils.clamp(-(this.v * this.v / WB) * Math.tan(this.steer * 0.6) * 0.08, -0.35, 0.35) // into the turn
    this.lean += (leanT - this.lean) * (1 - Math.exp(-d * 6))
    this.group.position.set(this.x, (hf + hr) / 2, this.z); this.group.rotation.y = this.yaw
    this.body.rotation.set(this.pitch, 0, this.lean)
    this.fork.rotation.y = this.steer * 0.6
    this.spin += (this.v * d) / WR; this.crank += (Math.max(0, this.v) * d) / 0.55
    for (const w of this.wheels) (w.userData.spin as THREE.Object3D).rotation.x = this.spin
    for (const c of this.cranks) c.rotation.x = this.crank
    this.group.updateMatrixWorld(true)
    this.gripObj[2].getWorldPosition(this.grips[0]); this.gripObj[3].getWorldPosition(this.grips[1])
    this.gripObj[0].getWorldPosition(this.backGrips[0]); this.gripObj[1].getWorldPosition(this.backGrips[1])
  }
}
