import * as THREE from 'three'
import { getSettings } from '../settings'
import type { Posture } from '../character/pose'
import { height, waterLevel } from './terrain'
import type { Solid } from './vegetation'

export interface Sphere { x: number; y: number; z: number; r: number }
/** what the camera boom must stay out of: foliage spheres and tree trunks (vertical cylinders about 4.5 m tall), plus
 *  `walls` (the cottage and the garden hedge) that only count outdoors: indoors the walls go see-through instead */
export interface CamColliders { canopies: Sphere[]; trunks: Solid[]; walls?: Solid[] }

/**
 * How far a boom from `o` along the unit direction `u` can reach, up to `d`, before it enters foliage, a trunk or the
 * ground (or water). The caller keeps a little margin.
 */
export function boomReach(o: THREE.Vector3, u: THREE.Vector3, d: number, col: CamColliders, under = false, walls = true) {
  let hit = d
  const near = (x: number, z: number, r: number) => (x - o.x) ** 2 + (z - o.z) ** 2 < (d + r + 1) ** 2
  for (const c of col.canopies) {
    if (!near(c.x, c.z, c.r)) continue
    const ox = o.x - c.x, oy = o.y - c.y, oz = o.z - c.z, b = ox * u.x + oy * u.y + oz * u.z, cc = ox * ox + oy * oy + oz * oz - c.r * c.r
    if (cc < 0) continue // the player is already inside this foliage: nothing to avoid
    const disc = b * b - cc; if (disc < 0) continue
    const t = -b - Math.sqrt(disc); if (t > 0 && t < hit) hit = t
  }
  for (const s of walls && col.walls ? [...col.trunks, ...col.walls] : col.trunks) { // 2D segment-circle test
    if (!near(s.x, s.z, s.r)) continue
    const ux = u.x, uz = u.z, a = ux * ux + uz * uz; if (a < 1e-6) continue
    const ox = o.x - s.x, oz = o.z - s.z, b = ox * ux + oz * uz, cc = ox * ox + oz * oz - (s.r + 0.2) ** 2
    if (cc < 0) continue
    const disc = b * b - a * cc; if (disc < 0) continue
    const t = (-b - Math.sqrt(disc)) / a
    if (t > 0 && t < hit && o.y + u.y * t < height(s.x, s.z) + 4.5) hit = t
  }
  for (let i = 1; i <= 10; i++) { // terrain along the boom
    const t = (d * i) / 10, px = o.x + u.x * t, pz = o.z + u.z * t
    if (o.y + u.y * t < Math.max(height(px, pz), under ? -Infinity : waterLevel(px, pz)) + 0.3) { hit = Math.min(hit, t - d / 10); break }
  }
  return hit
}

/**
 * Third-person orbit camera over the right shoulder. Input turns `yaw`/`pitch`/`dist`; the rendered angles ease after them.
 * Positive pitch puts the camera above the pivot. The boom shortens fast against obstacles and lets out slowly.
 * People get a close, shoulder-height follow camera (pivot at the upper back, boom about 2.7 m, framed a little left of
 * centre); vehicles blend to their own longer boom by `boost`, so zooming on foot never changes the chase camera.
 */
/** on-foot boom (m): desktop and phone defaults, the zoom limits, and the chase boom vehicles blend to at boost 1 */
export const BOOM = { desk: 2.7, phone: 3.1, min: 1.4, max: 7, vehicle: 8.5 }
export class OrbitCamera {
  yaw = 2.1; pitch = 0.1; dist: number = BOOM.desk
  /** the player has zoomed: a resize no longer resets the boom */
  zoomed = false
  /** swimming at the surface: the pivot rides just above the water, so the view sits low over it */
  swim = false
  camYaw = 2.1; camPitch = 0.3
  /** 0..1: riding in a vehicle (the boom lets out, the shoulder offset closes, the pivot keeps up) */
  boost = 0
  /** 1 while inside the house: the boom pulls in close so the rooms fill the view */
  indoor = 0; private ik = 0
  /** a zoom of its own indoors (closer and lower limits), kept apart from the outdoor one */
  distIn = 2.0
  /** diving: the boom may follow you under the water */
  under = false
  /** true while the player is mid-jump: the view then rises only a little with them, so the screen doesn't bounce */
  jumping = false; private baseY = NaN
  /** 0..1: lying on your back, the camera at your eyes looking up at the sky (drag to look around) */
  sky = 0
  readonly pivot = new THREE.Vector3()
  /** 1..0 after a cinematic arrival: the view starts high, wide and swung round, then cranes down to the shoulder */
  cine = 0; private cineSnap = false
  reveal() { this.cine = 1; this.cineSnap = true }
  private camD = 5
  /** 0..1, eased: sprinting (the boom lets out a little) */
  private run = 0
  private o = new THREE.Vector3(); private u = new THREE.Vector3(); private right = new THREE.Vector3(); private target = new THREE.Vector3()
  readonly camera: THREE.PerspectiveCamera
  /** swapped while you are in a destination (Travel) */
  col: CamColliders
  constructor(camera: THREE.PerspectiveCamera, col: CamColliders) { this.camera = camera; this.col = col }

  rotate(dx: number, dy: number) { const k = getSettings().look; this.yaw -= dx * 0.0042 * k; this.pitch = THREE.MathUtils.clamp(this.pitch + dy * 0.0036 * k, -1.3, 1.1) }
  zoom(dy: number) {
    if (this.indoor) this.distIn = THREE.MathUtils.clamp(this.distIn + dy * 0.003, 1.1, 5)
    else { this.dist = THREE.MathUtils.clamp(this.dist + dy * 0.004, BOOM.min, BOOM.max); this.zoomed = true }
  }
  /** jump straight to looking along yaw from behind (x, y, z) */
  snap(x: number, y: number, z: number, yaw: number) { this.yaw = this.camYaw = yaw; this.pivot.set(x, y + 1, z) }

  /** ease the rendered angles toward the input; run before moving the player, whose movement is camera-relative */
  smooth(dt: number) {
    this.camYaw += (this.yaw - this.camYaw) * (1 - Math.exp(-dt * 16)); this.camPitch += (this.pitch - this.camPitch) * (1 - Math.exp(-dt * 16))
  }

  /** follow the player at `pos`; a person-sized body (Red, Pip and Prom, the GLB couple) gets the close shoulder camera */
  update(dt: number, pos: THREE.Vector3, posture: Posture, bodyHeight: number, fly = 0, speed = 0) {
    const human = bodyHeight > 1.3, H = human ? bodyHeight : 1
    this.ik += (this.indoor - this.ik) * (1 - Math.exp(-dt * 3))
    if (!this.jumping || Number.isNaN(this.baseY)) this.baseY = pos.y
    const py = this.jumping ? this.baseY + Math.max(0, pos.y - this.baseY) * 0.2 : pos.y // a jump lifts the view by a fifth of its height
    // the pivot: the upper back standing, lower seated or crouched, at the chest lying down; Momo keeps the old height
    const low = posture === 'sit' || posture === 'perch' ? 0.62 : posture === 'crouch' ? 0.6 : 1
    const ph = posture === 'lie' ? (human ? 0.45 : 0.5) : human ? 0.8 * H * low : 1.05 * low
    let ty = py + ph + 0.55 * this.boost
    if (this.swim && !this.under) ty = Math.max(height(pos.x, pos.z), waterLevel(pos.x, pos.z)) + 0.45 + 0.55 * this.boost
    this.target.set(pos.x, ty, pos.z)
    // the pivot trails the body in proportion to speed (a sprint pulls ahead of the view by about half a metre, which reads as
    // speed) and follows height a little softer, so footfalls and bumps in the ground do not shake the view
    const kf = (human ? 10 : 9) - 4.5 * fly + 16 * this.boost, kxz = 1 - Math.exp(-dt * kf), ky = 1 - Math.exp(-dt * kf * (this.boost > 0.5 ? 1 : 0.65))
    this.pivot.x += (this.target.x - this.pivot.x) * kxz; this.pivot.z += (this.target.z - this.pivot.z) * kxz; this.pivot.y += (this.target.y - this.pivot.y) * ky
    this.run += (THREE.MathUtils.smoothstep(speed, 2.0, 5.2) - this.run) * (1 - Math.exp(-dt * 1.5)) // eased: from a brisk walk up the boom lets out a little
    const e = this.cine * this.cine * (3 - 2 * this.cine); this.cine = Math.max(0, this.cine - dt / 3.2)
    const yw = this.camYaw + 0.9 * e, pp = Math.min(1.05, Math.max(this.camPitch, -0.05) + 0.5 * e), cy = Math.cos(pp), right = this.right.set(-Math.cos(yw), 0, Math.sin(yw))
    // seated or lying (often side by side with a partner) the framing centres and stands back a little
    const seated = posture === 'sit' || posture === 'perch' || posture === 'lie' ? 1 : 0
    const foot = this.dist * (1 + 0.18 * this.run * (1 - this.ik)) * (1 + 0.15 * seated) * (1 + 0.9 * fly) * (1 + (this.distIn / this.dist - 1) * this.ik)
    const d = (1 + 2.2 * e) * (foot + (Math.max(BOOM.vehicle, this.dist * 1.6) - foot) * Math.min(1, this.boost))
    const side = (human ? 0.38 : 0.45) * (1 - 0.6 * seated) * (1 - this.boost)
    const o = this.o.copy(this.pivot).addScaledVector(right, -side)
    const u = this.u.set(-Math.sin(yw) * cy, Math.sin(pp), -Math.cos(yw) * cy) // from the pivot back toward the camera
    const want = Math.max((human ? 0.8 : 1.0) - 0.2 * this.ik, Math.min(d, boomReach(o, u, d, this.col, this.under, this.ik < 0.5) - 0.3))
    if (this.cineSnap) { this.cineSnap = false; this.camD = want } // start the swoop out there, not by letting the boom out
    this.camD += (want - this.camD) * (1 - Math.exp(-dt * (want < this.camD ? (e > 0 ? 4 : 14) : 1.8)))
    const c = this.camera.position.copy(o).addScaledVector(u, this.camD)
    const floor = Math.max(height(c.x, c.z), this.under ? -Infinity : waterLevel(c.x, c.z)) + 0.45 // never dips under the water (unless you dived)
    if (c.y < floor) c.y = floor
    // aim just under the pivot (the upper body fills the middle of the frame); looking further up tilts the view up
    const lx = this.pivot.x - right.x * side, ly = this.pivot.y + (human ? -0.04 : 0.1) + Math.max(0, -0.05 - this.camPitch) * 9,
       lz = this.pivot.z - right.z * side
    if (this.sky > 0.001) {
      const e = THREE.MathUtils.clamp(1.4 - this.camPitch * 1.1, 0.35, 1.45), ce = Math.cos(e), sy = Math.sin(this.camYaw), cyw = Math.cos(this.camYaw)
      const k = this.sky, ex = pos.x - sy * 0.12, ey = pos.y + 0.32, ez = pos.z - cyw * 0.12
      c.set(c.x + (ex - c.x) * k, c.y + (ey - c.y) * k, c.z + (ez - c.z) * k)
      this.camera.lookAt(lx + (c.x + sy * ce - lx) * k, ly + (c.y + Math.sin(e) - ly) * k, lz + (c.z + cyw * ce - lz) * k)
      return
    }
    this.camera.lookAt(lx, ly, lz)
  }
}
