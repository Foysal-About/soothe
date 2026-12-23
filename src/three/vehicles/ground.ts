// Wheeled vehicles that drive anywhere the land lets them (the jeep, the tractor): a bicycle model on four wheels with a
// suspension pose read from the ground under each wheel. Subclasses build the mesh and pick the numbers.
import * as THREE from 'three'
import { Vehicle, type DriveIn } from './vehicle'
import { ROAD_W, height, roadDist, slope, waterDepth } from '../terrain'
import { EDGE, edgeR } from '../outer'
import { inRidge } from '../ridge'
import { inCottage } from '../landmarks'

export interface GroundSpec {
  /** wheelbase and track (metres) */
  wb: number; track: number
  /** wheel radii, front and rear */
  rf: number; rr: number
  /** top speed off-road and on a road (m/s), pulling power and braking (m/s²) */
  top: number; roadTop: number; accel: number; brake: number
  /** steepest slope it climbs, deepest water it wades */
  climb: number; wade: number
  /** full steering lock (radians) */
  lock: number
}
const GRAV = 9.8

export abstract class GroundVehicle extends Vehicle {
  protected abstract spec: GroundSpec
  /** spinning wheel groups (front pair first), front steer pivots */
  protected wheelsF: THREE.Object3D[] = []; protected wheelsR: THREE.Object3D[] = []; protected steerF: THREE.Object3D[] = []
  /** the height of the body's origin above the ground line through the wheel contacts */
  protected ride = 0
  private spinF = 0; private spinR = 0

  protected blocked(x: number, z: number) {
    return edgeR(x, z) > EDGE + 14 || waterDepth(x, z) > this.spec.wade || inRidge(x, z) || inCottage(x, z) || slope(x, z) > this.spec.climb
  }

  protected sim(dt: number, input: DriveIn | null) {
    const S = this.spec, th = input?.y ?? 0, st = input?.x ?? 0, fx = Math.sin(this.yaw), fz = Math.cos(this.yaw)
    const road = roadDist(this.x, this.z) < ROAD_W + 0.5, top = road ? S.roadTop : S.top
    let a = 0
    if (th > 0.02) a = this.v > -0.3 ? S.accel * th * (1 - Math.max(0, this.v) / top) : S.brake
    else if (th < -0.02) a = this.v > 0.3 ? -S.brake * -th : -S.accel * 0.6 * -th * (1 + this.v / 3) // reverse, about 3 m/s at most
    a -= Math.sign(this.v) * (0.25 + (road ? 0 : 0.35) + 0.012 * this.v * this.v)
    a -= GRAV * THREE.MathUtils.clamp((height(this.x + fx, this.z + fz) - height(this.x - fx, this.z - fz)) / 2, -0.5, 0.5) * 0.7
    const prev = this.v; this.v += a * dt
    if (Math.abs(th) < 0.02 && (Math.sign(prev) !== Math.sign(this.v) || Math.abs(this.v) < 0.1)) this.v = 0
    const want = -st * S.lock / (1 + (this.v / 9) ** 2)
    this.aux += (want - this.aux) * (1 - Math.exp(-dt * 5))
    if (Math.abs(this.v) > 0.05) this.yaw += (this.v / S.wb) * Math.tan(this.aux) * dt
    const nfx = Math.sin(this.yaw), nfz = Math.cos(this.yaw), nx = this.x + nfx * this.v * dt, nz = this.z + nfz * this.v * dt, h = this.halfLength
    if (this.blocked(nx + nfx * h, nz + nfz * h) || this.blocked(nx - nfx * h, nz - nfz * h)) { if (Math.abs(this.v) > 2) this.onBump?.(Math.min(1, Math.abs(this.v) / 12)); this.v *= -0.2 }
    else { this.x = nx; this.z = nz }
    if (this.collide([-S.wb / 2, 0, S.wb / 2], this.halfWidth * 0.8)) { if (Math.abs(this.v) > 2) this.onBump?.(Math.min(1, Math.abs(this.v) / 12)); this.v *= 0.6 }
  }

  protected draw(dt: number) {
    const S = this.spec, fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), rx = fz, rz = -fx, hw = S.track / 2, d = Math.min(dt, 0.05)
    const g = (f: number, s: number) => height(this.x + fx * f + rx * s, this.z + fz * f + rz * s)
    const fl = g(S.wb / 2, hw), fr = g(S.wb / 2, -hw), bl = g(-S.wb / 2, hw), br = g(-S.wb / 2, -hw)
    const k = 1 - Math.exp(-d * 10)
    this.pitch += (Math.atan2((bl + br) - (fl + fr), 2 * S.wb) - this.pitch) * k
    this.roll += (Math.atan2((fl + bl) - (fr + br), 2 * S.track) - this.roll) * k
    this.y = (fl + fr + bl + br) / 4
    this.group.position.set(this.x, this.y, this.z); this.group.rotation.set(0, this.yaw, 0)
    this.body.rotation.set(this.pitch, 0, this.roll, 'YXZ'); this.body.position.y = this.ride
    this.spinF += (this.v * d) / S.rf; this.spinR += (this.v * d) / S.rr
    for (const w of this.wheelsF) w.rotation.x = this.spinF
    for (const w of this.wheelsR) w.rotation.x = this.spinR
    for (const p of this.steerF) p.rotation.y = this.aux
  }
  engine() { return { vol: this.alive, rate: Math.min(1, 0.15 + Math.abs(this.v) / this.spec.roadTop * 0.85) } }
}
