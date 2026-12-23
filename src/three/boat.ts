import * as THREE from 'three'
import { BOAT_ROUTE, DOCK } from './landmarks'
import { height, slope, waterDepth, waterLevel } from './terrain'

/** Anything a character can sit on (the swing, the boat, a bench): where the seat is, and where to step off. */
export interface Ride {
  readonly yaw: number
  readonly angle: number // pitch of the seat, applied to the rider as tilt
  rootPos(slot: number, hipDrop: number, out: THREE.Vector3): THREE.Vector3
  standPoint(slot: number, out: THREE.Vector3): THREE.Vector3
  readonly hello?: string // said once you are seated
  /** the seat is bolted to something that turns quickly (the car): the rider's heading is copied, not eased */
  readonly rigid?: boolean
}

// the route is a fixed polyline on the level stretch of the river; the boat's whole state is one distance along it
const RS: number[] = [0]
for (let i = 1; i < BOAT_ROUTE.length; i++) RS.push(RS[i - 1] + Math.hypot(BOAT_ROUTE[i][0] - BOAT_ROUTE[i - 1][0], BOAT_ROUTE[i][1] - BOAT_ROUTE[i - 1][1]))
export const ROUTE_LEN = RS[RS.length - 1]

const L = 3.7, B = 1.42, SEAT_Y = 0.12, SEAT_Z = [-0.6, 0.72] // slot 0 rows from the back bench, slot 1 rides up front
const MAX_F = 3.6, MAX_B = 1.6, LAT_MAX = 2.6 // m/s: a brisk row; and how far from the middle of the river A/D can steer
const sm = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
const toon = (c: string, o: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color: c, ...o })

/** hull: pointed bow at +Z, small flat transom at -Z, rounded-V sections; u along the length, v around the section */
function hullPoint(u: number, v: number, out: THREE.Vector3) {
  const w = (B / 2) * Math.pow(Math.sin(Math.PI * (0.12 + 0.88 * u)), 0.55)
  const top = 0.2 + 0.2 * Math.pow(Math.max(0, u - 0.55) / 0.45, 2) // the sheer lifts toward the bow
  const bottom = -0.3 + 0.12 * Math.pow(Math.abs(2 * u - 1), 3)
  const th = v * Math.PI / 2
  return out.set(w * Math.sin(th), top - (top - bottom) * Math.pow(Math.cos(th), 0.7), -L / 2 + u * L)
}

export class Boat implements Ride {
  readonly group = new THREE.Group()
  readonly dock = new THREE.Group()
  p = 0; v = 0; dir = 1 // distance along the route, speed along it, and which way the bow points (+1 downstream)
  yaw = 0; angle = 0; riders = 0
  onWake?: (x: number, z: number, s: number) => void
  /** an oar blade dips in (once per stroke, each side): a little splash there */
  onOar?: (x: number, z: number, s: number) => void
  private catchN = 0; private tv = new THREE.Vector3()
  private body = new THREE.Group()
  /** sideways offset from the route's middle (route frame: + is toward (-tz, tx)); A/D steer it */
  lat = 0
  /** which bench the rower sits on: the oars move to its rowlocks */
  rowSlot = 0
  /** world positions of the two oar handles, valid after update() */
  readonly grips: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()]
  private gripObj: THREE.Object3D[] = []; private locks: THREE.Vector3[][] = []
  private oars: THREE.Group[] = []
  private stroke = 0; private idle = 0; private wakeT = 0; private t = 0

  constructor() {
    this.build(); this.buildDock()
    const a = this.at(0); this.yaw = Math.atan2(a.tx, a.tz)
    this.place()
  }

  private build() {
    const U = 32, V = 48, pos: number[] = [], idx: number[] = [], col: number[] = [], v3 = new THREE.Vector3()
    // clinker look: painted strakes with a darker seam between them, a sage sheer strake, terracotta below the waterline
    const cream = new THREE.Color('#f4ead6'), cream2 = new THREE.Color('#ebdfc6'), sage = new THREE.Color('#6f9a86'), under = new THREE.Color('#c46f4e'), seam = new THREE.Color('#a89478'), tmp = new THREE.Color()
    for (let i = 0; i <= U; i++) for (let j = 0; j <= V; j++) {
      hullPoint(i / U, (j / V) * 2 - 1, v3); pos.push(v3.x, v3.y, v3.z)
      const k = Math.abs((j / V) * 2 - 1), band = Math.floor(k * 7), f = k * 7 - band
      tmp.copy(band >= 6 ? sage : band <= 2 ? under : band % 2 ? cream : cream2)
      if (f < 0.12 && band > 0) tmp.lerp(seam, 0.55)
      col.push(tmp.r, tmp.g, tmp.b)
    }
    for (let i = 0; i < U; i++) for (let j = 0; j < V; j++) { const a = i * (V + 1) + j, b = a + V + 1; idx.push(a, a + 1, b, b, a + 1, b + 1) }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals()
    // one surface, two sides: painted outside, varnished wood inside
    const outer = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.FrontSide }))
    const inner = new THREE.Mesh(g, toon('#c08d5c', { side: THREE.BackSide }))
    const wood = toon('#b98757'), dark = toon('#7d5536'), brass = toon('#c9a24a')
    // transom: a flat board closing the stern
    const ts: THREE.Vector2[] = []; for (let j = 0; j <= V; j++) { hullPoint(0, (j / V) * 2 - 1, v3); ts.push(new THREE.Vector2(v3.x, v3.y)) }
    const transom = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(ts)), toon('#a8774b', { side: THREE.DoubleSide })); transom.position.z = -L / 2 + 0.001
    const edge = (v: number, lift = 0) => { const a: THREE.Vector3[] = []; for (let i = 0; i <= U; i++) a.push(hullPoint(i / U, v, new THREE.Vector3()).setY(hullPoint(i / U, v, v3).y + lift)); return a }
    // gunwale rail along the top edge, bow to stern on both sides
    const rim = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([...edge(-1), ...edge(1).reverse()]), 120, 0.038, 6), dark)
    // keel along the bottom that sweeps up into a stem post at the bow
    const keelPts = edge(0, -0.02); keelPts.push(new THREE.Vector3(0, 0.1, L / 2 + 0.05), new THREE.Vector3(0, 0.5, L / 2 + 0.09))
    const keel = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(keelPts), 60, 0.035, 6), dark)
    // ribs inside, following the hull section
    const ribs = [0.2, 0.33, 0.46, 0.59, 0.72, 0.84].map((u) => {
      const pts: THREE.Vector3[] = []; for (let j = 0; j <= 12; j++) { hullPoint(u, (j / 12) * 1.9 - 0.95, v3); pts.push(new THREE.Vector3(v3.x * 0.95, v3.y + 0.02, v3.z)) }
      return new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.016, 4), dark)
    })
    const bench = (z: number, cushion?: string) => {
      const u = (z + L / 2) / L, w = hullPoint(u, 1, v3).x * 2 - 0.05, gr = new THREE.Group(); gr.position.set(0, SEAT_Y, z)
      gr.add(new THREE.Mesh(new THREE.BoxGeometry(w, 0.05, 0.28), wood))
      if (cushion) { const c = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.38, 4, 10), toon(cushion)); c.rotation.z = Math.PI / 2; c.scale.set(0.55, 1, 1.9); c.position.y = 0.045; gr.add(c) }
      return gr
    }
    const floor = new THREE.Group()
    for (const [i, x] of [-0.24, -0.08, 0.08, 0.24].entries()) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.025, 2.5), i % 2 ? wood : dark); b.position.set(x, -0.2, 0.05); floor.add(b) }
    // a coil of rope in the bow and a little lantern on a crook, for evenings on the water
    const rope = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.03, 6, 16), toon('#d8c49a')); rope.rotation.x = Math.PI / 2; rope.position.set(0.05, -0.15, 1.35)
    const rope2 = rope.clone(); rope2.scale.setScalar(0.75); rope2.position.y = -0.11
    const crook = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.36, L / 2 - 0.02), new THREE.Vector3(0, 0.9, L / 2 - 0.05), new THREE.Vector3(0, 1.02, L / 2 + 0.08), new THREE.Vector3(0, 0.96, L / 2 + 0.2)]), 20, 0.015, 5), dark)
    const lamp = new THREE.Group(); lamp.position.set(0, 0.84, L / 2 + 0.2)
    lamp.add(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.13, 8, 1, true), toon('#fff1c9', { transparent: true, opacity: 0.55, side: THREE.DoubleSide })))
    lamp.add(new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffd27a' })))
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.07, 8), brass); cap.position.y = 0.1; lamp.add(cap)
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.02, 8), brass); base.position.y = -0.07; lamp.add(base)
    this.body.add(outer, inner, transom, rim, keel, ...ribs, bench(SEAT_Z[0], '#9fbf8a'), bench(SEAT_Z[1], '#e3a9a2'), bench(-1.45), floor, rope, rope2, crook, lamp)
    // oars rest in rowlocks beside the rowing bench; the left one is the right one mirrored
    for (const s of [1, -1]) {
      const side = new THREE.Group(); side.scale.x = s
      const lock = hullPoint((SEAT_Z[0] + 0.32 + L / 2) / L, 1, new THREE.Vector3())
      this.locks.push([lock.clone().add(new THREE.Vector3(0, 0.05, 0)), hullPoint((SEAT_Z[1] + 0.32 + L / 2) / L, 1, new THREE.Vector3()).add(new THREE.Vector3(0, 0.05, 0))])
      const pivot = new THREE.Group(); pivot.position.copy(lock).add(new THREE.Vector3(0, 0.05, 0))
      const gripPt = new THREE.Object3D(); gripPt.position.set(-0.4, 0, 0); pivot.add(gripPt); this.gripObj.push(gripPt)
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 2.5, 6), wood); shaft.rotation.z = Math.PI / 2; shaft.position.x = 0.75
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.22, 6), dark); grip.rotation.z = Math.PI / 2; grip.position.x = -0.4
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.02, 0.15), wood); blade.position.x = 1.95
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.022, 0.155), toon('#6f9a86')); tip.position.x = 2.18
      const lockM = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.012, 5, 10), brass); lockM.rotation.x = Math.PI / 2
      pivot.add(shaft, grip, blade, tip, lockM); side.add(pivot); this.body.add(side); this.oars.push(pivot)
    }
    this.body.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true } })
    // The hull dips below the water line, and the see-through water would be drawn over the inside of the boat.
    // An invisible lid across the gunwales writes depth only, after the boat and before the water, so no water shows inside.
    const L1 = edge(-1, -0.03), R1 = edge(1, -0.03), mp: number[] = [], mi: number[] = []
    for (let i = 0; i <= U; i++) mp.push(L1[i].x * 0.96, L1[i].y, L1[i].z, R1[i].x * 0.96, R1[i].y, R1[i].z)
    for (let i = 0; i < U; i++) { const a = i * 2; mi.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
    const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.Float32BufferAttribute(mp, 3)); mg.setIndex(mi)
    const mask = new THREE.Mesh(mg, new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true, side: THREE.DoubleSide }))
    mask.renderOrder = 1 // water is 2
    this.body.add(mask)
    this.group.add(this.body)
  }

  private buildDock() {
    // a short jetty from the bank out over the water, its far end beside where the boat waits
    const { x, z, nx, nz, water } = DOCK, len = 4.2, deckY = Math.max(water + 0.14, DOCK.y + 0.06) // level with the bank, so feet stay on top of it
    const wood = toon('#a7784f'), post = toon('#6f4e36')
    const root = this.dock; root.position.set(x - nx * (len / 2 - 0.8), deckY, z - nz * (len / 2 - 0.8)); root.rotation.y = Math.atan2(nx, nz)
    for (let i = 0; i < 9; i++) { const pl = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.06, len / 9 - 0.04), wood); pl.position.set(0, 0, -len / 2 + (i + 0.5) * (len / 9)); pl.rotation.y = (i % 3 - 1) * 0.01; root.add(pl) }
    for (const px of [-0.62, 0.62]) for (const pz of [-len / 2 + 0.15, 0, len / 2 - 0.15]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 2.2, 7), post); p.position.set(px, -1.05, pz); root.add(p) }
    const bollard = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.32, 8), post); bollard.position.set(0.55, 0.19, -len / 2 + 0.3); root.add(bollard)
    root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true } })
  }

  /** world position + direction of the route at distance p; near the dock the boat sits toward the jetty */
  at(p: number) {
    let i = 0; while (i < RS.length - 2 && RS[i + 1] < p) i++
    const k = Math.max(0, Math.min(1, (p - RS[i]) / (RS[i + 1] - RS[i] || 1)))
    const [ax, az] = BOAT_ROUTE[i], [bx, bz] = BOAT_ROUTE[i + 1], l = Math.hypot(bx - ax, bz - az) || 1
    const moor = 1 - sm(0, 12, p), lat = DOCK.lat * moor, along = 1.7 * moor // moored alongside the jetty, not under it
    const tx = (bx - ax) / l, tz = (bz - az) / l
    return { x: ax + (bx - ax) * k + DOCK.nx * lat + tx * along, z: az + (bz - az) * k + DOCK.nz * lat + tz * along, tx, tz }
  }

  /** local rower: forward = where the bow points; a sideways push asks to turn around (the boat eases to a stop first) */
  row(fwd: number, side: number) {
    this.input = fwd
    this.steer = Math.abs(side) > 0.15 ? Math.max(-1, Math.min(1, side)) : 0 // D / stick right steers to the rower's right
  }
  private input = 0; private turning = false; private steer = 0; private backHold = 0
  /** a partner is rowing: ease onto what they send */
  follow(p: number, v: number, dir: number, dt: number, lat = 0) {
    const k = 1 - Math.exp(-dt * 5); this.p += (p - this.p) * k; this.v += (v - this.v) * k; this.lat += (lat - this.lat) * k; this.dir = dir < 0 ? -1 : 1; this.input = 0; this.followed = true
  }
  private followed = false

  private wantYaw() { const a = this.at(this.p); return Math.atan2(a.tx, a.tz) + (this.dir < 0 ? Math.PI : 0) + this.yawBias }
  private yawBias = 0

  update(dt: number, t: number) {
    this.t = t
    if (this.riders === 0) { // empty: after a while it drifts home to the jetty, the same way on both screens
      this.idle += dt
      this.input = 0
      if (this.idle > 25 && this.p > 0.05) { this.dir = -1; this.input = 0.55 } else if (this.p <= 0.05) this.dir = 1
    } else this.idle = 0
    if (!this.followed) {
      // holding S while stopped turns the boat around
      this.backHold = this.input < -0.3 && Math.abs(this.v) < 0.3 && !this.turning ? this.backHold + dt : 0
      if (this.backHold > 0.7) { this.turning = true; this.backHold = 0 }
      if (this.turning && Math.abs(this.v) < 0.2) { this.dir = -this.dir; this.lat = -this.lat; this.turning = false }
      const inp = this.turning ? 0 : this.input
      const want = inp * this.dir * (inp > 0 ? MAX_F : MAX_B)
      this.v += (want - this.v) * (1 - Math.exp(-dt * (inp || this.turning ? 1.5 : 0.5)))
      // steering: slide across the river toward the side asked for, the bow swinging that way as it goes
      const goal = this.steer * this.dir * LAT_MAX * (this.riders ? 1 : 0), rate = 0.6 + Math.min(1, Math.abs(this.v) / 2) * 1.4
      this.lat += (goal - this.lat) * (1 - Math.exp(-dt * rate)) * (this.steer || Math.abs(this.lat) > 0.01 ? 1 : 0)
      this.yawBias = Math.max(-0.3, Math.min(0.3, -(goal - this.lat) * this.dir * 0.22))
    } else { this.turning = false; this.yawBias = 0 }
    this.followed = false
    this.p += this.v * dt
    if (this.p < 0 || this.p > ROUTE_LEN) { this.p = Math.max(0, Math.min(ROUTE_LEN, this.p)); this.v = 0; if (this.riders && this.p > 0) this.dir = this.p >= ROUTE_LEN ? -1 : 1 } // the end of the stretch: turn around
    const turn = angDiff(this.yaw, this.wantYaw())
    this.yaw += Math.sign(turn) * Math.min(Math.abs(turn), dt * 1.2)
    // oars: steady strokes while moving, shipped along the sides at rest
    const sp = Math.abs(this.v), rowing = sp > 0.06 && this.riders > 0
    this.stroke += dt * (rowing ? 2.4 + sp * 1.2 : 0)
    const held = this.riders > 0 // someone is sitting: the oars are out in their hands, otherwise shipped along the sides
    const sweep = rowing ? Math.sin(this.stroke) * 0.5 * Math.sign(this.v * this.dir || 1) : held ? 0.1 : 1.25
    const lift = rowing ? 0.2 + 0.18 * Math.cos(this.stroke) : held ? 0.15 : 0.25
    this.oars.forEach((o, i) => {
      o.rotation.y += (sweep - o.rotation.y) * (1 - Math.exp(-dt * 8)); o.rotation.z += (-lift - o.rotation.z) * (1 - Math.exp(-dt * 8))
      o.position.lerp(this.locks[i][this.rowSlot === 1 ? 1 : 0], 1 - Math.exp(-dt * 6))
    })
    this.angle = 0.022 * Math.sin(t * 1.1) - this.v * 0.012 - (rowing ? 0.014 * Math.cos(this.stroke) : 0) // the bow lifts a touch with each pull
    if (rowing && Math.floor(this.stroke / (Math.PI * 2)) !== this.catchN) { // the catch: both blades go in
      this.catchN = Math.floor(this.stroke / (Math.PI * 2))
      const lz = this.locks[0]?.[this.rowSlot === 1 ? 1 : 0]?.z ?? 0
      for (const sx of [-1, 1]) { const p = this.group.localToWorld(this.tv.set(sx * 1.55, 0, lz)); this.onOar?.(p.x, p.z, 0.45 + sp * 0.2) }
    }
    this.place()
    this.gripObj.forEach((g, i) => g.getWorldPosition(this.grips[i]))
    this.wakeT -= dt
    if (sp > 0.25 && this.wakeT <= 0) {
      this.wakeT = 0.45
      const back = -Math.sign(this.v * this.dir || 1) * L * 0.45
      this.onWake?.(this.group.position.x + Math.sin(this.yaw) * back, this.group.position.z + Math.cos(this.yaw) * back, 0.6 + sp * 0.4)
    }
  }

  private place() {
    const a = this.at(this.p), w = waterLevel(a.x, a.z), off = this.lat * sm(2, 12, this.p) // no sideways drift while still at the jetty
    this.group.position.set(a.x - a.tz * off, (w > -1e5 ? w : DOCK.water) + 0.03 * Math.sin(this.t * 1.4), a.z + a.tx * off)
    this.group.rotation.order = 'YXZ'; this.group.rotation.set(this.angle, this.yaw, 0.03 * Math.sin(this.t * 0.8 + 1))
    this.group.updateMatrixWorld(true)
  }

  rootPos(slot: number, hipDrop: number, out: THREE.Vector3) { return this.group.localToWorld(out.set(0, SEAT_Y + 0.15 - hipDrop, SEAT_Z[slot] ?? 0)) }
  /** the dry bank nearest the boat (the jetty while it is moored); if there is none close, beside the boat in the water */
  standPoint(_slot: number, out: THREE.Vector3) { return this.bank(out) }
  distTo(x: number, z: number) { return Math.hypot(x - this.group.position.x, z - this.group.position.z) }

  private bank(out: THREE.Vector3) {
    const c = this.group.position
    if (this.p < 0.5) return out.set(DOCK.x, DOCK.y, DOCK.z)
    let best = 1e9
    for (let k = 0; k < 24; k++) {
      const dx = Math.cos(k * 0.2618), dz = Math.sin(k * 0.2618)
      for (let r = 1.2; r < 11; r += 0.35) {
        const x = c.x + dx * r, z = c.z + dz * r
        if (waterDepth(x, z) < 0.03 && slope(x, z) < 0.8) { if (r < best) { best = r; out.set(x + dx * 0.6, 0, z + dz * 0.6) } break }
      }
    }
    if (best > 1e8) { out.set(c.x + Math.cos(this.yaw) * 1.6, c.y, c.z - Math.sin(this.yaw) * 1.6); return out }
    out.y = height(out.x, out.z); return out
  }
}
