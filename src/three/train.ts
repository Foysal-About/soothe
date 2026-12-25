// The countryside train: a little push-pull steam train shuttling along the railway (terrain.ts: RAIL, STATIONS) from Hayfield
// to Alpenrose and back. It runs on the wall clock, so both screens see it in the same place with no network message: a rider
// only says which seat they are in (`vk` 8, `vs` slot + 1) and the other screen seats them on its own train.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RAIL_LEN, ROAD_W, height, railAt, roadDist, walkDist, waterDepth } from './terrain'
import { STATIONS } from './outer'
import { VK, type Seated } from './vehicles/vehicle'
import { paint, sign, wall } from './realms/kit'
import type { Solid } from './vegetation'

/* ---------------- timetable (pure: a function of the clock) ---------------- */
export const TRAIN = { cruise: 10, accel: 1, dwell: 28, gap: 7.5 }
type Seg = { stop: number; s0: number; s1: number; dur: number; t0: number; dir: 1 | -1 }
/** stations in order along the line */
const ORDER = [...STATIONS].sort((a, b) => a.s - b.s)
/** time for one leg of length L: accelerate, cruise, brake (a triangle profile on short legs) */
function legTime(L: number) {
  const { cruise: v, accel: a } = TRAIN, da = (v * v) / (2 * a)
  return L >= 2 * da ? L / v + v / a : 2 * Math.sqrt(L / a)
}
/** distance covered after tau seconds of a leg of length L (0..L, smooth start and stop) */
function legPos(L: number, tau: number) {
  const { cruise: v, accel: a } = TRAIN, T = legTime(L)
  tau = Math.max(0, Math.min(T, tau))
  if (L < (v * v) / a) { const h = T / 2; return tau < h ? 0.5 * a * tau * tau : L - 0.5 * a * (T - tau) ** 2 }
  const ta = v / a
  if (tau < ta) return 0.5 * a * tau * tau
  if (tau > T - ta) return L - 0.5 * a * (T - tau) ** 2
  return 0.5 * a * ta * ta + v * (tau - ta)
}
/** one round trip: dwell at each end once, at the middle stations once each way */
const SEGS: Seg[] = (() => {
  const out: Seg[] = [], n = ORDER.length, seq = [...Array(n).keys(), ...Array.from({ length: n - 2 }, (_, i) => n - 2 - i)]
  let t = 0
  seq.forEach((st, i) => {
    const nx = seq[(i + 1) % seq.length], dir: 1 | -1 = ORDER[nx].s >= ORDER[st].s ? 1 : -1
    out.push({ stop: st, s0: ORDER[st].s, s1: ORDER[st].s, dur: TRAIN.dwell, t0: t, dir }); t += TRAIN.dwell
    const L = Math.abs(ORDER[nx].s - ORDER[st].s), d = legTime(L)
    out.push({ stop: -1, s0: ORDER[st].s, s1: ORDER[nx].s, dur: d, t0: t, dir }); t += d
  })
  return out
})()
export const TRAIN_PERIOD = SEGS.reduce((a, s) => a + s.dur, 0)
export interface TrainState { s: number; dir: 1 | -1; stop: number; left: number; seg: number }
/** where the train is (the middle of its two carriages, metres along the line), whether it is stopped, and how long this stage lasts */
export function trainState(nowSec: number): TrainState {
  const t = ((nowSec % TRAIN_PERIOD) + TRAIN_PERIOD) % TRAIN_PERIOD
  let i = 0; while (i < SEGS.length - 1 && SEGS[i + 1].t0 <= t) i++
  const g = SEGS[i], tau = t - g.t0
  const s = g.stop >= 0 ? g.s0 : g.s0 + Math.sign(g.s1 - g.s0) * legPos(Math.abs(g.s1 - g.s0), tau)
  return { s, dir: g.dir, stop: g.stop, left: g.dur - tau, seg: i }
}
export const trainS = (nowSec: number) => trainState(nowSec).s

/* ---------------- meshes ---------------- */
const GAUGE = 0.55 // half the gap between the rails
const FLOOR = 0.92 // carriage floor above the rail bed
const SEAT_X = 0.42, SEAT_Z = [1.25, -1.15], SEAT_Y = FLOOR + 0.47
/** car offsets from the train's reference point (the middle of the two carriages): locomotive, carriage 1, carriage 2 */
const CAR_OFF = [11.6, TRAIN.gap / 2, -TRAIN.gap / 2]
const up = new THREE.Vector3(0, 1, 0)
const box = (w: number, h: number, d: number, col: string, x: number, y: number, z: number) => paint(new THREE.BoxGeometry(w, h, d), col, x, y, z)
const cylZ = (r: number, len: number, col: string, x: number, y: number, z: number, seg = 14) => paint(new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2), col, x, y, z)
const cylY = (r0: number, r1: number, h: number, col: string, x: number, y: number, z: number, seg = 12) => paint(new THREE.CylinderGeometry(r0, r1, h, seg), col, x, y + h / 2, z)

function wheelGeo(r: number, col: string) {
  const parts = [paint(new THREE.CylinderGeometry(r, r, 0.08, 16).rotateZ(Math.PI / 2), col)]
  for (let k = 0; k < 3; k++) parts.push(paint(new THREE.BoxGeometry(0.06, r * 1.8, 0.05).rotateX((k * Math.PI) / 3), '#e8d9b0', 0.04, 0, 0))
  return mergeGeometries(parts)!
}

function locomotive(): { geo: THREE.BufferGeometry; wheels: [number, number, number][]; chimney: THREE.Vector3 } {
  const G = '#2f6b4a', CREAM = '#efe4c8', BRASS = '#c9a24a', DARK = '#26231f', RED = '#a8402f', p: THREE.BufferGeometry[] = []
  p.push(box(1.5, 0.28, 6.0, DARK, 0, 0.62, 0)) // frame
  p.push(cylZ(0.62, 3.4, G, 0, 1.42, 0.9), cylZ(0.64, 0.12, BRASS, 0, 1.42, 2.62), cylZ(0.64, 0.6, DARK, 0, 1.42, 2.3)) // boiler, brass band, smokebox
  for (const z of [0.0, 1.2]) p.push(cylZ(0.645, 0.07, BRASS, 0, 1.42, z)) // boiler bands
  p.push(cylY(0.2, 0.15, 0.85, DARK, 0, 1.95, 2.2), cylY(0.27, 0.27, 0.1, BRASS, 0, 2.78, 2.2)) // chimney with a brass rim
  p.push(cylY(0.26, 0.3, 0.38, BRASS, 0, 1.95, 0.9), paint(new THREE.SphereGeometry(0.26, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), BRASS, 0, 2.33, 0.9)) // dome
  p.push(box(1.0, 0.04, 2.6, CREAM, 0, 2.04, 0.9)) // cream walkway stripe along the top
  // the cab: green walls with cream window frames, a cream roof
  p.push(box(1.6, 1.5, 0.1, G, 0, 1.52, -0.9), box(0.1, 1.5, 1.6, G, 0.75, 1.52, -1.65), box(0.1, 1.5, 1.6, G, -0.75, 1.52, -1.65))
  p.push(box(1.62, 0.12, 0.12, CREAM, 0, 1.75, -0.85), box(0.12, 0.6, 0.12, CREAM, 0.77, 1.95, -1.65), box(0.12, 0.6, 0.12, CREAM, -0.77, 1.95, -1.65))
  p.push(box(1.9, 0.1, 2.0, CREAM, 0, 2.62, -1.6), box(1.7, 0.06, 1.8, G, 0, 2.55, -1.6))
  for (const x of [-0.72, 0.72]) p.push(box(0.08, 0.6, 0.08, G, x, 2.3, -2.4))
  p.push(box(1.5, 0.9, 1.2, DARK, 0, 1.2, -2.6)) // coal bunker
  p.push(box(1.6, 0.12, 0.2, RED, 0, 0.68, 3.05), box(1.6, 0.12, 0.2, RED, 0, 0.68, -3.05)) // buffer beams
  for (const x of [-0.55, 0.55]) for (const z of [3.2, -3.2]) p.push(cylZ(0.09, 0.22, DARK, x, 0.68, z, 8))
  p.push(cylZ(0.13, 0.12, BRASS, 0, 1.0, 3.1, 10), cylZ(0.09, 0.02, '#fff3c4', 0, 1.0, 3.17, 10)) // headlamp
  for (const x of [-0.66, 0.66]) p.push(box(0.04, 0.24, 3.2, RED, x, 0.6, 0.2)) // red running board edge
  const wheels: [number, number, number][] = []
  for (const z of [1.9, 0.55, -0.8]) for (const x of [-GAUGE, GAUGE]) wheels.push([x, 0.42, z])
  for (const x of [-GAUGE, GAUGE]) wheels.push([x, 0.28, 2.75], [x, 0.28, -2.4])
  return { geo: mergeGeometries(p)!, wheels, chimney: new THREE.Vector3(0, 2.95, 2.2) }
}

function carriage(): THREE.BufferGeometry {
  const G = '#3b7a55', CREAM = '#efe4c8', WOOD = '#9a6a3e', DARK = '#26231f', p: THREE.BufferGeometry[] = []
  p.push(box(1.5, 0.22, 6.4, DARK, 0, 0.66, 0), box(1.9, 0.12, 6.0, WOOD, 0, FLOOR - 0.06, 0)) // frame, plank floor
  p.push(box(1.92, 0.36, 6.02, G, 0, FLOOR - 0.24, 0), box(1.94, 0.06, 6.04, CREAM, 0, FLOOR - 0.04, 0)) // green skirt, cream lining
  for (const z of [-2.95, 0.05, 2.95]) for (const x of [-0.92, 0.92]) p.push(box(0.08, 1.9, 0.08, CREAM, x, FLOOR + 0.95, z)) // posts
  p.push(box(2.1, 0.1, 6.4, CREAM, 0, FLOOR + 1.95, 0), box(1.7, 0.08, 6.2, G, 0, FLOOR + 2.03, 0)) // roof
  for (const x of [-0.92, 0.92]) p.push(box(0.05, 0.05, 5.9, WOOD, x, FLOOR + 0.62, 0)) // side rail (open sides)
  for (const z of [-3.0, 3.0]) p.push(box(1.84, 0.7, 0.06, G, 0, FLOOR + 0.35, z)) // end walls (low)
  for (const z of SEAT_Z) { // a bench for two, facing forward
    p.push(box(1.5, 0.08, 0.46, WOOD, 0, FLOOR + 0.43, z), box(1.5, 0.5, 0.06, WOOD, 0, FLOOR + 0.72, z - 0.24))
    for (const x of [-0.68, 0.68]) p.push(box(0.06, 0.4, 0.4, DARK, x, FLOOR + 0.2, z))
  }
  for (const z of [3.25, -3.25]) for (const x of [-0.55, 0.55]) p.push(cylZ(0.08, 0.2, DARK, x, 0.68, z, 8))
  return mergeGeometries(p)!
}

let smokeTex: THREE.Texture | null = null
function smokeTexture() {
  if (smokeTex) return smokeTex
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d')!, g = x.createRadialGradient(32, 32, 2, 32, 32, 31)
  g.addColorStop(0, 'rgba(255,255,255,.95)'); g.addColorStop(0.5, 'rgba(240,240,240,.5)'); g.addColorStop(1, 'rgba(230,230,230,0)')
  x.fillStyle = g; x.fillRect(0, 0, 64, 64); smokeTex = new THREE.CanvasTexture(c); return smokeTex
}

/** two steel rails and a gravel strip as one vertex-coloured ribbon mesh over [s0, s1] */
function trackChunk(s0: number, s1: number): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], idx: number[] = []
  const steel = new THREE.Color('#8b8f94'), gravel = new THREE.Color('#857a6b'), p = { x: 0, y: 0, z: 0, yaw: 0 }
  // each strip: a list of [lateral offset, height] corners across the line, joined lengthwise
  const strips: { prof: [number, number][]; c: THREE.Color }[] = [{ prof: [[-1.7, 0.03], [1.7, 0.03]], c: gravel }]
  for (const g of [-GAUGE, GAUGE]) strips.push({ prof: [[g - 0.04, 0.1], [g - 0.04, 0.22], [g + 0.04, 0.22], [g + 0.04, 0.1]], c: steel })
  const n = Math.max(2, Math.ceil((s1 - s0) / 2))
  for (const st of strips) {
    const base = pos.length / 3, w = st.prof.length
    for (let i = 0; i <= n; i++) {
      railAt(s0 + ((s1 - s0) * i) / n, p); const rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw)
      for (const [o, h] of st.prof) { pos.push(p.x + rx * o, p.y + h, p.z + rz * o); col.push(st.c.r, st.c.g, st.c.b) }
      if (i) for (let k = 0; k < w - 1; k++) { const a = base + (i - 1) * w + k, b = a + w; idx.push(a, b, a + 1, a + 1, b, b + 1) }
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx)
  g.computeVertexNormals(); g.computeBoundingSphere(); return g
}

export class Train implements Seated {
  readonly kind = VK.train
  readonly name = 'the train'
  readonly group = new THREE.Group()
  readonly slots = 8
  readonly rigid = true
  readonly hello = 'All aboard. The countryside line, stopping at every station.'
  readonly busyLine = 'Wait for the next station.'
  /** platforms, shelters, lamps and signs (static colliders; the platform itself is walkable) */
  readonly stationSolids: Solid[] = []
  /** the latest timetable state (read by the HUD) */
  st: TrainState = trainState(Date.now() / 1000)
  private cars: THREE.Group[] = []
  private wheels: THREE.Mesh[][] = []
  private puffs: { s: THREE.Sprite; age: number; vx: number; vz: number }[] = []
  private puffT = 0; private spin = 0; private lastS = NaN; private speedNow = 0
  private chimney = new THREE.Vector3()
  private tmp = new THREE.Vector3()
  private pa = { x: 0, y: 0, z: 0, yaw: 0 }; private pb = { x: 0, y: 0, z: 0, yaw: 0 }

  constructor() {
    const lit = new THREE.MeshLambertMaterial({ vertexColors: true })
    this.buildTrack(lit)
    this.buildStations(lit)
    // the train: a locomotive and two carriages, each its own group placed on the line every frame
    const loco = locomotive(), wheelMat = new THREE.MeshLambertMaterial({ vertexColors: true })
    const bigW = wheelGeo(0.42, '#a8402f'), smallW = wheelGeo(0.28, '#26231f'), carW = wheelGeo(0.34, '#26231f'), carG = carriage()
    for (let c = 0; c < 3; c++) {
      const g = new THREE.Group(), m = new THREE.Mesh(c ? carG : loco.geo, lit); m.castShadow = true; m.receiveShadow = true; g.add(m)
      const ws: THREE.Mesh[] = []
      const spots: [number, number, number][] = c ? [[-GAUGE, 0.34, 2.2], [GAUGE, 0.34, 2.2], [-GAUGE, 0.34, -2.2], [GAUGE, 0.34, -2.2]] : loco.wheels
      for (const [x, y, z] of spots) { const w = new THREE.Mesh(c ? carW : y > 0.4 ? bigW : smallW, wheelMat); w.position.set(x + Math.sign(x) * 0.06, y, z); g.add(w); ws.push(w) }
      this.group.add(g); this.cars.push(g); this.wheels.push(ws)
    }
    this.chimney.copy(loco.chimney)
    const tex = smokeTexture()
    for (let i = 0; i < 14; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: '#f4f1ea', transparent: true, opacity: 0, depthWrite: false })); s.visible = false; this.group.add(s); this.puffs.push({ s, age: 99, vx: 0, vz: 0 }) }
    this.update(Date.now() / 1000, 0)
  }

  private buildTrack(lit: THREE.Material) {
    const sleeper = paint(new THREE.BoxGeometry(1.7, 0.1, 0.22), '#6b4a30', 0, 0.06, 0), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = { x: 0, y: 0, z: 0, yaw: 0 }
    const CH = 150
    for (let s0 = 0; s0 < RAIL_LEN; s0 += CH) {
      const s1 = Math.min(RAIL_LEN, s0 + CH), rails = new THREE.Mesh(trackChunk(s0, s1), lit); rails.receiveShadow = true; this.group.add(rails)
      const n = Math.floor((s1 - s0) / 0.9), sl = new THREE.InstancedMesh(sleeper, lit, n)
      for (let i = 0; i < n; i++) { railAt(s0 + i * 0.9 + 0.45, p); q.setFromAxisAngle(up, p.yaw); m4.compose(this.tmp.set(p.x, p.y, p.z), q, new THREE.Vector3(1, 1, 1)); sl.setMatrixAt(i, m4) }
      sl.computeBoundingSphere(); sl.receiveShadow = true; this.group.add(sl)
    }
    // level crossings: a crossbuck either side wherever a road or footpath meets the line
    const marks: number[] = []
    for (let s = 4; s < RAIL_LEN - 4; s += 2) { railAt(s, p); if ((roadDist(p.x, p.z) < ROAD_W || walkDist(p.x, p.z) < 1.4) && !marks.some((m) => Math.abs(m - s) < 25)) marks.push(s) }
    const buck = mergeGeometries([paint(new THREE.CylinderGeometry(0.05, 0.05, 2.4, 6), '#f2f0ea', 0, 1.2, 0), paint(new THREE.BoxGeometry(1.1, 0.14, 0.03).rotateZ(0.6), '#c8382e', 0, 2.1, 0), paint(new THREE.BoxGeometry(1.1, 0.14, 0.03).rotateZ(-0.6), '#c8382e', 0, 2.1, 0)])!
    for (const s of marks) {
      railAt(s, p); const rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw)
      for (const k of [-1, 1]) { const m = new THREE.Mesh(buck, lit), x = p.x + rx * k * 3.2 + Math.sin(p.yaw) * k * 4, z = p.z + rz * k * 3.2 + Math.cos(p.yaw) * k * 4; m.position.set(x, height(x, z), z); m.rotation.y = p.yaw; m.castShadow = true; this.group.add(m); this.stationSolids.push({ x, z, r: 0.2 }) }
    }
  }

  /** the side of the line nearer the middle of the world (platforms stand there) */
  private static inner(x: number, z: number, yaw: number) { const rx = Math.cos(yaw), rz = -Math.sin(yaw); return rx * -x + rz * -z > 0 ? 1 : -1 }

  private buildStations(lit: THREE.Material) {
    const p = { x: 0, y: 0, z: 0, yaw: 0 }
    for (const st of ORDER) {
      railAt(st.s, p)
      const side = Train.inner(p.x, p.z, p.yaw), g = new THREE.Group(), parts: THREE.BufferGeometry[] = []
      // in the station's frame: +z along the line, +x * side toward the platform (every part is symmetric, so x just flips)
      const bx = (w: number, h: number, d: number, col: string, x: number, y: number, z: number) => box(w, h, d, col, x * side, y, z)
      const post = (r0: number, r1: number, h: number, col: string, x: number, y: number, z: number) => paint(new THREE.CylinderGeometry(r0, r1, h, 6), col, x * side, y, z)
      parts.push(bx(3.0, 0.9, 18, '#b9b1a3', 3.05, -0.35, 0), bx(0.25, 0.04, 18, '#f0e6b8', 1.67, 0.11, 0)) // platform and its painted edge
      parts.push(bx(0.12, 2.6, 4.2, '#7a5a3a', 4.4, 1.4, 2), bx(1.8, 0.1, 4.6, '#3f6a4e', 3.75, 2.75, 2)) // shelter: back wall and roof
      for (const z of [0.05, 3.95]) parts.push(bx(0.1, 2.6, 0.1, '#7a5a3a', 3.0, 1.4, z))
      parts.push(bx(0.45, 0.08, 2.4, '#9a6a3e', 4.05, 0.55, 2), bx(0.06, 0.45, 2.4, '#9a6a3e', 4.3, 0.82, 2)) // bench
      for (const z of [1.0, 3.0]) parts.push(bx(0.36, 0.45, 0.06, '#26231f', 4.05, 0.32, z))
      parts.push(post(0.05, 0.07, 2.8, '#2d2d33', 3.6, 1.5, -5), bx(0.3, 0.36, 0.3, '#fff0c0', 3.6, 3.0, -5), bx(0.36, 0.06, 0.36, '#2d2d33', 3.6, 3.21, -5)) // lamp
      for (const z of [-1.4, 1.4]) parts.push(post(0.05, 0.05, 2.4, '#4a3a2a', 4.3, 1.2, z - 4)) // sign posts
      const geo = mergeGeometries(parts)!
      const m = new THREE.Mesh(geo, lit); m.castShadow = true; m.receiveShadow = true; g.add(m)
      const label = sign(st.name, 2.6, 0.55, '#f6ecd6', '#2f4a36'); label.position.set(4.3 * side, 2.2, -4); label.rotation.y = Math.PI / 2; g.add(label)
      g.position.set(p.x, p.y, p.z); g.rotation.y = p.yaw; this.group.add(g)
      g.updateMatrixWorld(true)
      const W = (lx: number, lz: number) => this.tmp.set(lx * side, 0, lz).applyMatrix4(g.matrixWorld).clone()
      const a = W(4.4, 0), b = W(4.4, 4); this.stationSolids.push(...wall(a.x, a.z, b.x, b.z, 0.3))
      for (const [lx, lz] of [[3.6, -5], [4.3, -5.4], [4.3, -2.6]]) { const c = W(lx, lz); this.stationSolids.push({ x: c.x, z: c.z, r: 0.2 }) }
    }
  }

  /* ---- timetable views ---- */
  /** the station it is standing at, or null while moving */
  stoppedAt() { return this.st.stop >= 0 ? ORDER[this.st.stop] : null }
  /** seconds left at this station, or -1 while moving */
  departsIn() { return this.st.stop >= 0 ? this.st.left : -1 }
  /** the next station it will stand at and in how many seconds */
  nextStop() {
    const i = this.st.seg, g = SEGS[i]
    if (g.stop >= 0) { const nx = SEGS[(i + 2) % SEGS.length]; return { name: ORDER[nx.stop].name, inSec: this.st.left + SEGS[(i + 1) % SEGS.length].dur } }
    return { name: ORDER[SEGS[(i + 1) % SEGS.length].stop].name, inSec: this.st.left }
  }

  /* ---- seats ---- */
  private carOf(slot: number) { return this.cars[1 + (slot >= 4 ? 1 : 0)] }
  private seatLocal(slot: number, out: THREE.Vector3) { const k = slot % 4; return out.set(k % 2 ? SEAT_X : -SEAT_X, SEAT_Y, SEAT_Z[k >> 1]) }
  get yaw() { return this.cars[1].rotation.y }
  get angle() { return this.cars[1].rotation.x }
  seatYaw(slot: number) { return this.carOf(slot).rotation.y }
  rootPos(slot: number, hipDrop: number, out: THREE.Vector3) {
    this.seatLocal(slot, out); out.y += 0.06 - hipDrop * 0.6
    return this.carOf(slot).localToWorld(out)
  }
  /** the platform side of the carriage, beside the seat (on the platform when stopped) */
  standPoint(slot: number, out: THREE.Vector3) {
    const car = this.carOf(slot), side = Train.inner(car.position.x, car.position.z, car.rotation.y)
    this.seatLocal(slot, out); out.set(side * 2.3, 0, out.z); car.localToWorld(out)
    if (waterDepth(out.x, out.z) > 0.4) { this.seatLocal(slot, out); out.set(-side * 2.3, 0, out.z); car.localToWorld(out) }
    out.y = this.st.stop >= 0 ? Math.max(height(out.x, out.z), car.position.y + 0.1) : height(out.x, out.z)
    return out
  }
  /** the nearest seat's door from x,z (seats `taken` says are full are skipped) */
  doorNear(x: number, z: number, taken?: (slot: number) => boolean) {
    let best: { slot: number; d: number } | null = null
    for (let s = 0; s < this.slots; s++) { if (taken?.(s)) continue; const p = this.standPoint(s, this.tmp), d = Math.hypot(p.x - x, p.z - z); if (!best || d < best.d) best = { slot: s, d } }
    return best
  }
  canLeave() { return this.st.stop >= 0 }
  distTo(x: number, z: number) {
    let best = 1e9
    for (let c = 1; c < 3; c++) {
      const g = this.cars[c], fx = Math.sin(g.rotation.y), fz = Math.cos(g.rotation.y), dx = x - g.position.x, dz = z - g.position.z, a = Math.max(-3.2, Math.min(3.2, dx * fx + dz * fz))
      best = Math.min(best, Math.max(0, Math.hypot(dx - fx * a, dz - fz * a) - 1))
    }
    return best
  }
  /** where the locomotive is (for its sounds) */
  locoAt(out: THREE.Vector3) { return this.cars[0].getWorldPosition(out) }
  /** metres per second right now (for sound and the HUD) */
  get speed() { return this.speedNow }

  /** place everything from the clock; dt only drives the wheels and the smoke */
  update(nowSec: number, dt: number) {
    this.st = trainState(nowSec)
    const s = this.st.s
    if (dt > 0 && !Number.isNaN(this.lastS)) this.speedNow += (Math.abs(s - this.lastS) / dt - this.speedNow) * (1 - Math.exp(-dt * 6))
    const ds = Number.isNaN(this.lastS) ? 0 : s - this.lastS; this.lastS = s
    this.spin += ds
    for (let c = 0; c < 3; c++) {
      const g = this.cars[c], sc = s + CAR_OFF[c], a = railAt(sc + 2.4, this.pa), b = railAt(sc - 2.4, this.pb)
      g.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2)
      g.rotation.order = 'YXZ'; g.rotation.y = Math.atan2(a.x - b.x, a.z - b.z); g.rotation.x = -Math.atan2(a.y - b.y, 4.8)
      for (const w of this.wheels[c]) w.rotation.x = this.spin / (w.position.y || 0.3)
    }
    this.group.updateMatrixWorld(true)
    // smoke: puffs from the chimney while it runs, a lazy wisp while it waits
    this.puffT -= dt
    if (dt > 0 && this.puffT <= 0) {
      const moving = this.speedNow > 0.5; this.puffT = moving ? Math.max(0.18, 0.9 - this.speedNow * 0.07) : 1.6
      const p = this.puffs.find((q) => q.age > 2.6)
      if (p) { const L = this.cars[0]; p.s.position.copy(this.chimney).applyMatrix4(L.matrixWorld); p.age = 0; p.vx = (Math.random() - 0.5) * 0.4; p.vz = (Math.random() - 0.5) * 0.4; p.s.visible = true; p.s.userData.big = moving ? 1 : 0.6 }
    }
    for (const p of this.puffs) {
      if (p.age > 2.6) continue
      p.age += dt; const k = p.age / 2.6, m = p.s.material as THREE.SpriteMaterial
      p.s.position.x += p.vx * dt; p.s.position.y += (1.4 - k) * dt; p.s.position.z += p.vz * dt
      p.s.scale.setScalar((0.5 + k * 2.2) * (p.s.userData.big as number)); m.opacity = 0.6 * (1 - k)
      if (p.age > 2.6) p.s.visible = false
    }
  }

  dispose() { this.group.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose?.() }) }
}
