// A hot air balloon that lifts off from the Hayfield balloon field on a fixed timetable, drifts a slow loop over the farm, the
// south countryside and Brookside, and lands back on the field. Like the train it runs on the wall clock, so both screens agree
// with no network message: riders only say they are in the basket (`vk` 9, `vs` slot + 1).
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { height, spline } from './terrain'
import { VK, type Seated } from './vehicles/vehicle'
import { glow, paint } from './realms/kit'

export const BALLOON = { ground: 50, flight: 260, cruise: 68 }
export const BALLOON_PERIOD = BALLOON.ground + BALLOON.flight
export const BALLOON_FIELD = { x: -222, z: 322 } // clear of the railway (about 25 m south of it)

type P2 = [number, number]
interface Path { pts: P2[]; s: number[]; len: number; y: number[]; gy: number }
const paths = new Map<string, Path>()
/** the loop for a launch field: waypoints over the farm, the south, Brookside and the old meadow's edge, back to the field */
function pathFor(fx: number, fz: number): Path {
  const key = `${fx},${fz}`, hit = paths.get(key); if (hit) return hit
  const way: P2[] = [[fx, fz], [fx - 40, fz - 18], [-300, 250], [-262, 196], [-170, 232], [-80, 262], [0, 318], [82, 300], [104, 236], [40, 196], [-60, 214], [-150, 282], [fx + 18, fz + 10], [fx, fz]]
  const pts = spline(way, 14), s = [0]
  for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
  // cruise height: the highest ground within 40 m, smoothed along the loop, plus the cruise margin (so it never skims a hill)
  const top = pts.map(([x, z]) => { let m = height(x, z); for (let k = 0; k < 8; k++) { const a = k * 0.785; m = Math.max(m, height(x + Math.cos(a) * 40, z + Math.sin(a) * 40)) } return m })
  const y = top.map((_, i) => { let a = 0, w = 0, mx = -1e9; for (let j = 0; j < top.length; j++) { const d = s[j] - s[i]; if (Math.abs(d) < 120) { const k = Math.exp(-d * d / 3000); a += top[j] * k; w += k; if (Math.abs(d) < 40) mx = Math.max(mx, top[j]) } } return Math.max(a / w, mx - 20) + BALLOON.cruise })
  const p = { pts, s, len: s[s.length - 1], y, gy: height(fx, fz) }; paths.set(key, p); return p
}
const ease = (u: number) => u - Math.sin(2 * Math.PI * u) / (2 * Math.PI) // still at both ends
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

export interface BalloonState { x: number; y: number; z: number; yaw: number; grounded: boolean; t: number; climb: number }
/** where the balloon is at a time (basket floor), its heading, whether it is on the field and how far into the cycle */
export function balloonAt(nowSec: number, out: BalloonState = { x: 0, y: 0, z: 0, yaw: 0, grounded: true, t: 0, climb: 0 }, field = BALLOON_FIELD): BalloonState {
  const P = pathFor(field.x, field.z), t = ((nowSec % BALLOON_PERIOD) + BALLOON_PERIOD) % BALLOON_PERIOD
  out.t = t
  if (t < BALLOON.ground) {
    out.x = field.x; out.z = field.z; out.y = P.gy; out.grounded = true; out.climb = 0
    const a = P.pts[1], b = P.pts[0]; out.yaw = Math.atan2(a[0] - b[0], a[1] - b[1]); return out
  }
  const u = (t - BALLOON.ground) / BALLOON.flight, d = ease(u) * P.len
  let lo = 0, hi = P.s.length - 1
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P.s[m] <= d) lo = m; else hi = m }
  const k = (d - P.s[lo]) / (P.s[hi] - P.s[lo] || 1), a = P.pts[lo], b = P.pts[hi]
  out.x = a[0] + (b[0] - a[0]) * k; out.z = a[1] + (b[1] - a[1]) * k; out.yaw = Math.atan2(b[0] - a[0], b[1] - a[1])
  const cruise = P.y[lo] + (P.y[hi] - P.y[lo]) * k, up = smooth(0, 0.15, u) * (1 - smooth(0.85, 1, u))
  const ground = height(out.x, out.z)
  out.y = Math.max(ground, ground + (cruise - ground) * up)
  out.grounded = false; out.climb = u < 0.15 ? 1 : u > 0.85 ? -1 : 0
  return out
}

const SEAT_X = [-0.33, 0.33], SEAT_Y = 0.48
const STRIPES = ['#d8553f', '#f2c14e', '#efe4c8', '#d8553f', '#3f7f8c', '#efe4c8']

function envelope(): THREE.BufferGeometry {
  // a teardrop: narrow throat at the bottom, widest about two thirds up, a rounded crown
  const prof: THREE.Vector2[] = []
  for (let i = 0; i <= 18; i++) { const t = i / 18, y = t * 15.5, r = t < 0.62 ? 0.9 + 6.1 * Math.sin((t / 0.62) * Math.PI / 2) ** 1.3 : 7 * Math.cos(((t - 0.62) / 0.38) * Math.PI / 2) ** 0.7; prof.push(new THREE.Vector2(Math.max(0.01, r), y)) }
  const g = new THREE.LatheGeometry(prof, 24).toNonIndexed(), p = g.attributes.position as THREE.BufferAttribute, col = new Float32Array(p.count * 3), c = new THREE.Color()
  for (let i = 0; i < p.count; i += 3) { // one colour per triangle by the gore it sits in: crisp stripes
    const x = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3
    c.set(STRIPES[Math.floor(((Math.atan2(z, x) + Math.PI) / (Math.PI * 2)) * 12) % STRIPES.length])
    for (let k = 0; k < 3; k++) col.set([c.r, c.g, c.b], (i + k) * 3)
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.deleteAttribute('uv'); g.computeVertexNormals(); g.translate(0, 4.6, 0); return g
}
function basket(): THREE.BufferGeometry {
  const W = '#b98d55', D = '#7a5a3a', p: THREE.BufferGeometry[] = []
  p.push(paint(new THREE.BoxGeometry(1.4, 0.08, 1.4), D, 0, 0.04, 0))
  for (const [x, z, w, d] of [[0, 0.68, 1.4, 0.08], [0, -0.68, 1.4, 0.08], [0.68, 0, 0.08, 1.4], [-0.68, 0, 0.08, 1.4]]) p.push(paint(new THREE.BoxGeometry(w, 1.05, d), W, x, 0.55, z))
  for (const [x, z] of [[0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) p.push(paint(new THREE.BoxGeometry(0.1, 1.1, 0.1), D, x, 0.56, z))
  for (const [x, z, w, d] of [[0, 0.7, 1.5, 0.12], [0, -0.7, 1.5, 0.12], [0.7, 0, 0.12, 1.5], [-0.7, 0, 0.12, 1.5]]) p.push(paint(new THREE.BoxGeometry(w, 0.1, d), D, x, 1.1, z)) // padded rim
  p.push(paint(new THREE.BoxGeometry(1.1, 0.08, 0.36), D, 0, SEAT_Y - 0.06, -0.38)) // a bench inside, along the back
  // burner frame and the burner itself
  for (const [x, z] of [[0.62, 0.62], [-0.62, 0.62], [0.62, -0.62], [-0.62, -0.62]]) { const a = new THREE.Vector3(x, 1.15, z), b = new THREE.Vector3(x * 0.4, 3.3, z * 0.4), d = b.clone().sub(a); p.push(paint(new THREE.CylinderGeometry(0.02, 0.02, d.length(), 5).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())), '#3a3a3a', (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2)) }
  p.push(paint(new THREE.CylinderGeometry(0.22, 0.18, 0.35, 10), '#8b8f94', 0, 3.3, 0))
  // ropes from the frame up to the envelope's throat
  for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2, A = new THREE.Vector3(Math.cos(a) * 0.3, 3.4, Math.sin(a) * 0.3), B = new THREE.Vector3(Math.cos(a) * 0.95, 4.7, Math.sin(a) * 0.95), d = B.clone().sub(A); p.push(paint(new THREE.CylinderGeometry(0.012, 0.012, d.length(), 4).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())), '#d8cdb0', (A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2)) }
  return mergeGeometries(p)!
}

export class Balloon implements Seated {
  readonly kind = VK.balloon
  readonly name = 'the balloon'
  readonly group = new THREE.Group()
  readonly slots = 2
  readonly rigid = true
  readonly hello = 'Up we go, slow and quiet. The burner roars now and then.'
  readonly busyLine = 'Not up here! Wait until we land.'
  readonly field: { x: number; z: number }
  /** 0..1 how hard the burner is roaring (for the sound) */
  burner = 0
  st: BalloonState = { x: 0, y: 0, z: 0, yaw: 0, grounded: true, t: 0, climb: 0 }
  private body = new THREE.Group()
  private flame: THREE.Sprite
  private tethers: THREE.LineSegments
  private sway = 0; private t = 0

  constructor(field: { x: number; z: number } = BALLOON_FIELD) {
    this.field = { x: field.x, z: field.z }
    const lit = new THREE.MeshLambertMaterial({ vertexColors: true })
    const env = new THREE.Mesh(envelope(), lit), bk = new THREE.Mesh(basket(), lit)
    env.castShadow = bk.castShadow = true; bk.receiveShadow = true
    this.body.add(env, bk); this.group.add(this.body)
    this.flame = glow('#ffb347', 1.1, 0.9); this.flame.position.set(0, 3.7, 0); this.body.add(this.flame)
    const tg = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0.7, 0.3, 0.7), new THREE.Vector3(3, 0, 3), new THREE.Vector3(-0.7, 0.3, -0.7), new THREE.Vector3(-3, 0, -3)])
    this.tethers = new THREE.LineSegments(tg, new THREE.LineBasicMaterial({ color: '#d8cdb0' })); this.group.add(this.tethers)
    this.update(Date.now() / 1000, 0)
  }

  get grounded() { return this.st.grounded }
  /** seconds until it lifts off (0 while flying) */
  liftsIn() { return this.st.grounded ? BALLOON.ground - this.st.t : 0 }
  /** seconds until you can board: 0 on the field, otherwise until it lands */
  boardsIn() { return this.st.grounded ? 0 : BALLOON_PERIOD - this.st.t }
  /** seconds until it lands (0 while on the field) */
  landsIn() { return this.st.grounded ? 0 : BALLOON_PERIOD - this.st.t }

  get yaw() { return this.group.rotation.y }
  get angle() { return this.body.rotation.x }
  rootPos(slot: number, hipDrop: number, out: THREE.Vector3) { return this.body.localToWorld(out.set(SEAT_X[slot] ?? 0, SEAT_Y + 0.06 - hipDrop * 0.6, -0.38)) }
  standPoint(slot: number, out: THREE.Vector3) { this.group.localToWorld(out.set((slot ? 1 : -1) * 1.5, 0, 0.4)); out.y = height(out.x, out.z); return out }
  canLeave() { return this.st.grounded }
  distTo(x: number, z: number) { return Math.max(0, Math.hypot(x - this.st.x, z - this.st.z) - 0.8) }

  update(nowSec: number, dt: number) {
    balloonAt(nowSec, this.st, this.field); this.t += dt
    this.group.position.set(this.st.x, this.st.y, this.st.z); this.group.rotation.y = this.st.yaw
    const air = this.st.grounded ? 0 : 1
    this.sway += ((air ? 0.035 : 0.005) - this.sway) * (1 - Math.exp(-dt * 0.5))
    this.body.rotation.x = Math.sin(this.t * 0.6) * this.sway; this.body.rotation.z = Math.sin(this.t * 0.45 + 1) * this.sway
    // the burner: hard while climbing, a burst every so often in flight, a pilot flicker on the ground
    const burst = air && nowSec % 9 < 1.6 ? 1 : 0
    const want = this.st.climb > 0 ? 1 : this.st.grounded ? (this.st.t > BALLOON.ground - 6 ? 0.8 : 0.08) : burst * 0.9
    this.burner += (want - this.burner) * (1 - Math.exp(-dt * 6))
    this.flame.scale.setScalar(0.4 + this.burner * 1.4); (this.flame.material as THREE.SpriteMaterial).opacity = 0.35 + this.burner * 0.6
    this.tethers.visible = this.st.grounded
    this.group.updateMatrixWorld(true)
  }

  dispose() { this.group.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose?.() }) }
}
