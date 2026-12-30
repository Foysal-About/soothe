// The shared shape of every driven vehicle beyond the car and the tandem (helicopter, jeep, tractor, motorboat).
// Same ownership rule as the car: whoever sits in seat 0 simulates it and sends its pose; the other screen follows.
// One set of optional NetState fields carries any of them (`vk` kind, `vs` seat, `vq` + `vx..va` pose), see net/state.ts.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Ride } from '../boat'
import type { Solid } from '../vegetation'
import { height, waterDepth } from '../terrain'

/** wire ids (stable forever, never reuse one). 1..7 driven vehicles, 8..15 rides that run on a timetable */
export const VK = { heli: 1, jeep: 2, tractor: 3, motorboat: 4, moto: 5, train: 8, balloon: 9 } as const

/** what the owner sends: position, heading, speed, pitch, roll, and one spare channel (rotor spin, wheel steer, ...) */
export interface VehPose { x: number; y: number; z: number; yaw: number; v: number; p: number; r: number; a: number }
/** the driver's stick: x right +, y forward +, lift up + (Space) / down - (C), boost (Shift); `gas`/`brk` are separate pedals (touch buttons, gamepad triggers) 0..1 */
export interface DriveIn { x: number; y: number; lift: number; boost: boolean; gas?: number; brk?: number }
/** how someone sits on a vehicle that is not a plain seat: both hands, both feet (world points), and the body's roll (a motorcycle leans) */
export interface RiderPose { grips: [THREE.Vector3, THREE.Vector3] | null; pegs: [THREE.Vector3, THREE.Vector3] | null; roll: number }

const angDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))

/** Anything a person can sit in. The train and the balloon implement this too (they run on the clock, not on input). */
export interface Seated extends Ride {
  readonly kind: number
  readonly name: string
  readonly group: THREE.Group
  /** number of seats; slot 0 drives (for driven vehicles) */
  readonly slots: number
  /** may the rider in `slot` step out now (stopped, on the ground, over dry land) */
  canLeave(slot: number): boolean
  /** short line shown when someone asks to leave and cannot */
  readonly busyLine?: string
  /** metres from x,z to the nearest door (for "Get in" chips) */
  distTo(x: number, z: number): number
  /** the rider's hands, feet and roll in `slot`, for vehicles that place them (absent: the plain seated pose) */
  rider?(slot: number): RiderPose
}

export abstract class Vehicle implements Seated {
  abstract readonly kind: number
  abstract readonly name: string
  readonly group = new THREE.Group()
  /** the part that pitches and rolls (wheels and skids may live outside it) */
  protected body = new THREE.Group()
  readonly rigid = true
  /** the stick drives it (the controller does not stand you up when you push it) */
  readonly drives = true
  /** seat hip positions in the vehicle's local frame (forward is +Z), slot 0 is the driver */
  protected abstract seatPos: THREE.Vector3[]
  get slots() { return this.seatPos.length }
  hello?: string
  busyLine = 'Stop first.'
  x = 0; y = 0; z = 0; yaw = 0; v = 0; pitch = 0; roll = 0; aux = 0
  get angle() { return this.pitch }
  get speed() { return Math.abs(this.v) }
  /** where it waits when nobody has moved it yet (its pad, its barn, its jetty) */
  home = { x: 0, z: 0, yaw: 0 }
  /** colliders it bumps into (the game hands it the same list people collide with) */
  solids: Solid[] = []
  /** both hands of the driver (on the wheel or the stick), world space, refreshed each frame */
  readonly grips: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()]
  protected gripObj: THREE.Object3D[] = []
  onBump?: (s: number) => void
  private tgt: VehPose | null = null; private tgtAge = 0
  /** 1 while someone drives it (on this screen or the partner's), fading over 2 s after: the engine is running */
  protected alive = 0

  constructor() { this.group.add(this.body) }

  rootPos(slot: number, hipDrop: number, out: THREE.Vector3) {
    const s = this.seatPos[slot] ?? this.seatPos[0]
    return this.body.localToWorld(out.set(s.x, s.y - hipDrop * 0.6, s.z))
  }
  /** step out beside your own seat, on whichever side is dry */
  standPoint(slot: number, out: THREE.Vector3) {
    const s = this.seatPos[slot] ?? this.seatPos[0], side = s.x >= 0 ? 1 : -1
    for (const k of [side, -side]) {
      this.group.localToWorld(out.set(k * (this.halfWidth + 0.7), 0, s.z))
      out.y = height(out.x, out.z); if (waterDepth(out.x, out.z) < 0.4) break
    }
    return out
  }
  /** half the vehicle's width, for the step-out point */
  protected halfWidth = 1
  /** half the vehicle's length, for "close enough to get in" */
  protected halfLength = 2
  distTo(x: number, z: number) {
    const dx = x - this.x, dz = z - this.z, fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), L = this.halfLength
    const a = Math.max(-L, Math.min(L, dx * fx + dz * fz))
    return Math.max(0, Math.hypot(dx - fx * a, dz - fz * a) - this.halfWidth)
  }
  canLeave(_slot: number) { return this.speed < 1.5 }

  place(x: number, z: number, yaw: number, y = height(x, z)) { this.x = x; this.z = z; this.y = y; this.yaw = yaw; this.v = 0; this.pitch = 0; this.roll = 0; this.tgt = null; this.reset(); this.draw(0.016) }
  goHome() { this.place(this.home.x, this.home.z, this.home.yaw) }
  /** clear any motion state a subclass keeps (velocity vectors, spin) */
  protected reset() {}

  /** extra state the owner sends beside the pose (NetState.vm), if this kind has any */
  extra(): number | undefined { return undefined }
  takeExtra(_n: number) {}

  pose(): VehPose { return { x: this.x, y: this.y, z: this.z, yaw: Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw)), v: this.v, p: this.pitch, r: this.roll, a: this.aux } }
  receive(p: VehPose) {
    if (!this.tgt && Math.hypot(p.x - this.x, p.z - this.z) > 40) { this.x = p.x; this.y = p.y; this.z = p.z; this.yaw = p.yaw } // first word, far away: just be there
    this.tgt = p; this.tgtAge = 0
  }
  /** the other screen drives: ease onto what it sent, a little ahead along its heading (packets arrive about 15 a second) */
  private follow(dt: number) {
    const s = this.tgt; if (!s) return
    this.tgtAge += dt
    const age = Math.min(0.25, this.tgtAge + 0.07), k = 1 - Math.exp(-dt * 9), mv = this.fwdOf(s)
    if (Math.hypot(s.x - this.x, s.z - this.z) > 60) { this.x = s.x; this.y = s.y; this.z = s.z } // a big jump (a respawn): no sliding across the world
    this.x += (s.x + mv.x * age - this.x) * k; this.z += (s.z + mv.z * age - this.z) * k; this.y += (s.y + mv.y * age - this.y) * k
    this.yaw += angDiff(this.yaw, s.yaw) * k; this.v += (s.v - this.v) * k
    this.pitch += (s.p - this.pitch) * k; this.roll += (s.r - this.roll) * k; this.aux += (s.a - this.aux) * k
  }
  /** velocity implied by a pose (forward along the heading by default; the helicopter overrides it) */
  protected fwdOf(s: VehPose) { return { x: Math.sin(s.yaw) * s.v, y: 0, z: Math.cos(s.yaw) * s.v } }

  /**
   * One frame. `simulate`: this screen runs it (its driver is me, or nobody is driving and I own it).
   * `input`: the driver's stick, or null when nobody is at the controls on this screen.
   */
  update(dt: number, input: DriveIn | null, simulate: boolean) {
    this.alive = input || (!simulate && this.speed > 0.3) ? 1 : Math.max(0, this.alive - dt * 0.5)
    if (simulate) this.sim(Math.min(dt, 0.05), input)
    else this.follow(dt)
    this.draw(dt)
    this.group.updateMatrixWorld(true)
    for (let i = 0; i < this.gripObj.length && i < 2; i++) this.gripObj[i].getWorldPosition(this.grips[i])
  }
  protected abstract sim(dt: number, input: DriveIn | null): void
  /** place the group and animate the parts (wheels, rotors, propeller) from the state */
  protected abstract draw(dt: number): void
  /** engine sound: loudness 0..1 and a rate 0..1, read by the game each frame */
  engine(): { vol: number; rate: number } { return { vol: 0, rate: 0 } }
  /** the eye point for a first-person (cockpit) view, world space; null if the vehicle has none */
  cockpit(_slot: number, _out: THREE.Vector3): THREE.Vector3 | null { return null }
  /** push out of the circles in `solids` at the given points (local z offsets along the vehicle); returns true if it hit */
  protected collide(offsets: number[], r: number) {
    let hit = false; const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw)
    for (const off of offsets) {
      const cx = this.x + fx * off, cz = this.z + fz * off
      for (const so of this.solids) {
        const dx = cx - so.x, dz = cz - so.z, m = so.r + r; if (dx > m || dx < -m || dz > m || dz < -m) continue
        const d = Math.hypot(dx, dz); if (d >= m) continue
        this.x += (dx / (d || 1)) * (m - d); this.z += (dz / (d || 1)) * (m - d); hit = true
      }
    }
    return hit
  }
  /**
   * Merge the body's fixed meshes into one mesh per material (a jeep is ~80 small parts: ~80 draw calls, twice with shadows).
   * Only direct mesh children of `body` are merged; anything animated lives in its own group, and a mesh a field points at
   * (so the class may move or hide it) is left alone.
   */
  bake() {
    const keep = new Set<unknown>(Object.values(this).flatMap((v) => (Array.isArray(v) ? v : [v])).filter((v) => v instanceof THREE.Object3D))
    const nodes: THREE.Object3D[] = []; this.body.traverse((o) => { if (!(o as THREE.Mesh).isMesh) nodes.push(o) })
    for (const n of nodes) this.bakeNode(n, keep)
  }
  private bakeNode(node: THREE.Object3D, keep: Set<unknown>) {
    const byMat = new Map<THREE.Material, THREE.Mesh[]>()
    for (const o of node.children) {
      const m = o as THREE.Mesh
      if (!m.isMesh || keep.has(m) || Array.isArray(m.material) || m.children.length || !m.visible) continue
      const l = byMat.get(m.material as THREE.Material); if (l) l.push(m); else byMat.set(m.material as THREE.Material, [m])
    }
    for (const [mat, list] of byMat) {
      if (list.length < 2) continue
      const geos = list.map((m) => { m.updateMatrix(); const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrix); for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k); if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); return g })
      const merged = mergeGeometries(geos, false); if (!merged) continue
      const mesh = new THREE.Mesh(merged, mat); mesh.castShadow = list.some((m) => m.castShadow); mesh.receiveShadow = list.some((m) => m.receiveShadow)
      for (const m of list) { node.remove(m); m.geometry.dispose() }
      geos.forEach((g) => g.dispose()); node.add(mesh)
    }
  }
  dispose() { this.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose() }) }
}

/** a mesh placed in its parent's frame (shadows on) */
export function part(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, parent?: THREE.Object3D) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent?.add(m); return m
}
const UP = new THREE.Vector3(0, 1, 0)
/** a cylinder from a to b */
export function tube(a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material, parent?: THREE.Object3D) {
  const d = b.clone().sub(a), m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 8), mat)
  m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(UP, d.normalize()); m.castShadow = true; parent?.add(m)
  return m
}
/** a wheel turning about its local x axis: tyre, hub and a few lugs; returns the spinning group */
export function wheel(r: number, w: number, tyre: THREE.Material, hub: THREE.Material, lugs = 0) {
  const g = new THREE.Group()
  const t = part(new THREE.CylinderGeometry(r, r, w, 18), tyre); t.rotation.z = Math.PI / 2; g.add(t)
  const h = part(new THREE.CylinderGeometry(r * 0.55, r * 0.55, w + 0.02, 12), hub); h.rotation.z = Math.PI / 2; g.add(h)
  for (let i = 0; i < lugs; i++) { const a = (i / lugs) * Math.PI * 2, l = part(new THREE.BoxGeometry(w + 0.04, r * 0.16, r * 0.3), tyre, 0, Math.sin(a) * r, Math.cos(a) * r); l.rotation.x = -a; g.add(l) }
  return g
}
