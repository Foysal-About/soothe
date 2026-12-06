import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Ride } from './boat'
import { bedMesh, porchBenchMesh, sofaMesh } from './cottage'
import { gamingChairsMesh, kingBedMesh } from './gameroom'
import { G, GARDEN, gardenKind, gardenLocal, gardenWorld, inHeart, inKeepClear, type BenchSpot } from './landmarks'
import { rng } from './noise'
import { PATHS, WORLD, height, pathDist, slope, waterLevel } from './terrain'
import { windify, type Quality, type Solid } from './vegetation'

const lambert = (o: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial(o)
/** paint a geometry one flat colour (as vertex colours, so differently coloured parts can be merged) */
function paint(g: THREE.BufferGeometry, hex: string) {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g
}
const merged = (parts: [THREE.BufferGeometry, string][]) => mergeGeometries(parts.map(([g, c]) => paint(g.index ? g.toNonIndexed() : g, c)))!

/* ------------------------------------------------------------------ benches ------------------------------------------------------------------ */

const SEAT_TOP = 0.45, SEAT_X = [-0.42, 0.42], HALF = 0.93
let benchParts: { wood: THREE.BufferGeometry; iron: THREE.BufferGeometry; woodM: THREE.Material; ironM: THREE.Material } | null = null

/** a Stockholm park bench: green-painted wooden slats on curly black cast-iron ends */
function benchMeshes() {
  if (!benchParts) {
    const slats: THREE.BufferGeometry[] = []
    for (const z of [0.19, 0.095, 0, -0.095, -0.19]) { const g = new THREE.BoxGeometry(HALF * 2, 0.03, 0.078); g.translate(0, SEAT_TOP - 0.015 - (z > 0.15 ? 0.008 : 0), z); slats.push(g) }
    for (const y of [0.56, 0.69, 0.82]) { const g = new THREE.BoxGeometry(HALF * 2, 0.1, 0.03); g.rotateX(-0.2); g.translate(0, y, -0.25 - (y - SEAT_TOP) * 0.2); slats.push(g) }
    const ends: THREE.BufferGeometry[] = []
    const tube = (pts: [number, number][], r: number) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(([z, y]) => new THREE.Vector3(0, y, z))), 18, r, 6)
    for (const x of [-HALF + 0.07, 0, HALF - 0.07]) {
      const mid = x === 0
      const parts = [
        tube([[0.27, -0.25], [0.25, 0.05], [0.2, 0.25], [0.2, SEAT_TOP - 0.03]], 0.024), // front leg, splayed foot
        tube([[0.22, SEAT_TOP - 0.035], [0, SEAT_TOP - 0.045], [-0.22, SEAT_TOP - 0.04]], 0.02), // under the seat
        tube([[-0.32, -0.25], [-0.3, 0.05], [-0.22, SEAT_TOP - 0.04], [-0.28, 0.62], [-0.33, 0.88]], 0.024), // back leg into the back rest
      ]
      if (!mid) parts.push(tube([[-0.29, 0.64], [-0.05, 0.64], [0.17, 0.63], [0.26, 0.58], [0.23, 0.5], [0.2, SEAT_TOP - 0.02]], 0.02)) // the armrest's curl
      for (const p of parts) { p.translate(x, 0, 0); ends.push(p) }
    }
    benchParts = {
      wood: mergeGeometries(slats)!, iron: mergeGeometries(ends)!,
      woodM: lambert({ color: '#3f6e4b' }), ironM: lambert({ color: '#26282a' }),
    }
  }
  const g = new THREE.Group()
  for (const [geo, m] of [[benchParts.wood, benchParts.woodM], [benchParts.iron, benchParts.ironM]] as const) { const mesh = new THREE.Mesh(geo, m); mesh.castShadow = true; mesh.receiveShadow = true; g.add(mesh) }
  return g
}

/** a two-seat bench anyone can sit on. Slot 0 is the left seat (as you sit), slot 1 the right. */
export class Bench implements Ride {
  readonly group: THREE.Group
  readonly angle = 0
  readonly yaw: number
  readonly solids: Solid[]
  readonly spot: BenchSpot; readonly hello: string
  constructor(spot: BenchSpot, hello: string) {
    this.spot = spot; this.hello = hello
    this.yaw = spot.yaw
    this.group = spot.kind === 'porch' ? porchBenchMesh() : spot.kind === 'sofa' ? sofaMesh() : spot.kind === 'bed' ? bedMesh() : spot.kind === 'kbed' ? kingBedMesh() : spot.kind === 'chair' ? gamingChairsMesh() : benchMeshes()
    const c = Math.cos(spot.yaw), s = Math.sin(spot.yaw), w = (lx: number, lz: number) => ({ x: spot.x + lx * c + lz * s, z: spot.z - lx * s + lz * c })
    // sit on the lower corner, so neither end floats on a gentle slope (the iron feet reach a little into the ground)
    let y = 1e9; for (const [lx, lz] of [[-HALF, 0.25], [HALF, 0.25], [-HALF, -0.3], [HALF, -0.3]]) { const p = w(lx, lz); y = Math.min(y, height(p.x, p.z)) }
    this.group.position.set(spot.x, y, spot.z); this.group.rotation.y = spot.yaw; this.group.updateMatrixWorld(true)
    this.solids = spot.kind === 'kbed' ? [] : [-0.55, 0.55].map((lx) => ({ ...w(lx, -0.12), r: 0.36 }))
  }
  rootPos(slot: number, hipDrop: number, out: THREE.Vector3) { return this.group.localToWorld(out.set(SEAT_X[slot], SEAT_TOP + 0.085 - hipDrop, 0.04)) }
  standPoint(slot: number, out: THREE.Vector3) { this.group.localToWorld(out.set(SEAT_X[slot], 0, 0.85)); out.y = height(out.x, out.z); return out }
  /** a clear spot well in front, so nobody walks into the bench from behind */
  approachPoint(slot: number, out: THREE.Vector3) {
    const a = this.spot.approach; if (a) { out.set(a.x, 0, a.z); out.y = height(a.x, a.z); return out }
    this.group.localToWorld(out.set(SEAT_X[slot] * 1.4, 0, 2.1)); out.y = height(out.x, out.z); return out
  }
  distTo(x: number, z: number) { return Math.hypot(x - this.spot.x, z - this.spot.z) }
}

/* ------------------------------------------------------------------ the garden ------------------------------------------------------------------ */

const TULIPS = ['#e8344a', '#ff8fb3', '#ffd23f', '#fff4ea', '#9b5fc0', '#ff7a5c']
const ROSES = ['#c81d3a', '#e5486e', '#f7a1b5', '#ffd6dc', '#fff1dc', '#ff8a6b']
const SPIRES = ['#d46fbf', '#6f8fe6', '#b07ee0', '#f08fb8']

/** Everything in the flower garden. Deterministic (fixed seed), so both partners see the same beds. */
/** a tulip: a green stem and two leaves, and a cup that takes the instance colour */
let tulipGeo: { green: THREE.BufferGeometry; cup: THREE.BufferGeometry } | null = null
function tulipGeometry() {
  if (!tulipGeo) {
    const stem = new THREE.CylinderGeometry(0.008, 0.011, 0.4, 3, 1, true); stem.translate(0, 0.2, 0)
    const leaf = (a: number) => { const g = new THREE.SphereGeometry(0.06, 4, 3); g.scale(0.35, 2.2, 0.12); g.rotateZ(0.28 * a); g.translate(0.03 * a, 0.12, 0); return g }
    const cup = new THREE.LatheGeometry([[0, 0], [0.045, 0.025], [0.05, 0.07], [0.036, 0.1]].map(([x, y]) => new THREE.Vector2(x, y)), 6); cup.translate(0, 0.39, 0)
    tulipGeo = { green: merged([[stem, '#4f9a45'], [leaf(1), '#5aa24a'], [leaf(-1), '#5aa24a']]), cup }
  }
  return tulipGeo
}

/**
 * Drifts of wild tulips across the meadow, a little way off the paths where you walk past them. Fixed seed, so both
 * partners see the same patches. Returns the group and butterfly spots.
 */
export function buildTulipPatches(q: Quality, solids: Solid[]) {
  const R = rng(19), group = new THREE.Group(), spots: THREE.Vector3[] = [], pts: [THREE.Vector3, string][] = []
  const garden = (x: number, z: number) => { const l = gardenLocal(x, z); return Math.hypot(l.lx, l.lz) < G.entrance + 3 }
  const ok = (x: number, z: number) => Math.hypot(x, z) < WORLD.walk - 4 && !inKeepClear(x, z) && !garden(x, z) && pathDist(x, z) > 1.4 && slope(x, z) < 0.35 &&
    !(waterLevel(x, z) > height(x, z) - 0.4) && !solids.some((s) => (s.x - x) ** 2 + (s.z - z) ** 2 < (s.r + 0.4) ** 2)
  const patches = Math.round(30 * Math.max(0.5, q.flowers))
  for (let i = 0, made = 0; i < 2000 && made < patches; i++) {
    // pick a point on a path, then step 3 to 14 m off it, so the patches line the walks
    const path = PATHS[Math.floor(R() * PATHS.length)], [px, pz] = path[Math.floor(R() * path.length)]
    const a = R() * Math.PI * 2, d = 3 + R() * 11, cx = px + Math.cos(a) * d, cz = pz + Math.sin(a) * d
    if (!ok(cx, cz)) continue
    made++
    const main = TULIPS[Math.floor(R() * TULIPS.length)], n = 22 + Math.floor(R() * 26), rad = 1.0 + R() * 1.2
    for (let k = 0; k < n; k++) {
      const r = Math.sqrt(R()) * rad, b = R() * Math.PI * 2, x = cx + Math.cos(b) * r * 1.3, z = cz + Math.sin(b) * r
      if (!ok(x, z)) continue
      pts.push([new THREE.Vector3(x, height(x, z), z), R() < 0.85 ? main : TULIPS[Math.floor(R() * TULIPS.length)]])
    }
    spots.push(new THREE.Vector3(cx, height(cx, cz) + 0.5, cz))
  }
  const { green, cup } = tulipGeometry()
  const tg = new THREE.InstancedMesh(green, windify(lambert({ vertexColors: true }), 0.18, 0.45), Math.max(1, pts.length))
  const tc = new THREE.InstancedMesh(cup, windify(lambert({ side: THREE.DoubleSide }), 0.18, 0.45), Math.max(1, pts.length))
  const m = new THREE.Matrix4(), qt = new THREE.Quaternion(), e = new THREE.Euler(), s3 = new THREE.Vector3(), C = new THREE.Color()
  pts.forEach(([p, c], i) => {
    const s = 1.0 + R() * 0.4; qt.setFromEuler(e.set((R() - 0.5) * 0.2, R() * 6.28, (R() - 0.5) * 0.2)); m.compose(p, qt, s3.set(s, s, s))
    tg.setMatrixAt(i, m); tc.setMatrixAt(i, m); tc.setColorAt(i, C.set(c).offsetHSL(0, 0, (R() - 0.5) * 0.06))
  })
  tg.count = tc.count = pts.length
  for (const mesh of [tg, tc]) { mesh.receiveShadow = true; mesh.computeBoundingSphere(); group.add(mesh) }
  return { group, spots }
}

export function buildGarden(q: Quality) {
  const group = new THREE.Group(), R = rng(7), solids: Solid[] = [], spots: THREE.Vector3[] = []
  const dens = Math.max(0.45, Math.min(1, q.flowers)), mm = new THREE.Matrix4(), qt = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3()
  const at = (lx: number, lz: number, lift = 0) => { const p = gardenWorld(lx, lz); return v.set(p.x, height(p.x, p.z) + lift, p.z) }

  /* -- ground: gravel walks, dark soil in the beds; cells follow the analytic layout -- */
  const pos: number[] = [], col: number[] = [], C = new THREE.Color(), S = 0.25, E = G.entrance + 0.3
  const tint: Record<number, string> = { 1: '#d8c8a2', 2: '#6b4a35', 3: '#5c3a2c', 4: '#4c5f33' }
  for (let lx = -E; lx < E; lx += S) for (let lz = -E; lz < E; lz += S) {
    const k = gardenKind(lx + S / 2, lz + S / 2); if (!k) continue
    C.set(tint[k]).multiplyScalar(0.95 + R() * 0.08)
    for (const [ax, az] of [[0, 0], [0, S], [S, 0], [S, 0], [0, S], [S, S]]) {
      const p = gardenWorld(lx + ax, lz + az); pos.push(p.x, height(p.x, p.z) + 0.035, p.z); col.push(C.r, C.g, C.b)
    }
  }
  const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); gg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); gg.computeVertexNormals()
  const ground = new THREE.Mesh(gg, lambert({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); ground.receiveShadow = true; group.add(ground)

  /* -- collect where each plant goes, then build one instanced mesh per kind -- */
  const tulips: [number, number, string][] = [], roses: [number, number][] = [], lavender: [number, number][] = [], spires: [number, number, string][] = []
  // the heart: red tulips, a rim of pink ones
  for (let lx = -3.2; lx < 3.2; lx += 0.2) for (let lz = -3.2; lz < 3.2; lz += 0.2) {
    const x = lx + (R() - 0.5) * 0.12, z = lz + (R() - 0.5) * 0.12
    if (!inHeart(x, z) || R() > dens + 0.25) continue
    const rim = [[0.32, 0], [-0.32, 0], [0, 0.32], [0, -0.32]].some(([a, b]) => !inHeart(x + a, z + b))
    tulips.push([x, z, rim ? (R() < 0.5 ? '#ff8fb3' : '#ffc2d4') : R() < 0.85 ? '#e8344a' : '#c81d3a'])
  }
  // the beds between the walks: lavender in front, tulips in drifts, then roses and tall spires against the hedge
  for (let lx = -G.bedOut; lx < G.bedOut; lx += 0.27) for (let lz = -G.bedOut; lz < G.bedOut; lz += 0.27) {
    const x = lx + (R() - 0.5) * 0.18, z = lz + (R() - 0.5) * 0.18
    if (gardenKind(x, z) !== 2) continue
    const r = Math.hypot(x, z), drift = Math.floor((Math.atan2(z, x) + Math.PI) / (Math.PI / 10))
    if (r < 6.45) { if (R() < 0.28) lavender.push([x, z]) }
    else if (r < 7.85) { if (R() < dens) tulips.push([x, z, TULIPS[(drift + (R() < 0.15 ? 1 : 0)) % TULIPS.length]]) }
    else if (R() < 0.1) roses.push([x, z])
    else if (r > 8.5 && R() < 0.09 * dens) spires.push([x, z, SPIRES[drift % SPIRES.length]])
  }
  // dedupe roses so bushes don't sit inside each other
  const bushes: [number, number][] = []
  for (const p of roses) if (!bushes.some((b) => (b[0] - p[0]) ** 2 + (b[1] - p[1]) ** 2 < 0.62 ** 2)) bushes.push(p)

  const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, n: number, shadow = false) => {
    const m = new THREE.InstancedMesh(geo, mat, Math.max(1, n)); m.count = n; m.castShadow = shadow; m.receiveShadow = true; group.add(m); return m
  }
  const place = (m: THREE.InstancedMesh, i: number, p: THREE.Vector3, yaw: number, s: number, tilt = 0.12, colour?: string) => {
    qt.setFromEuler(e.set((R() - 0.5) * tilt, yaw, (R() - 0.5) * tilt)); mm.compose(p, qt, sc.set(s, s, s)); m.setMatrixAt(i, mm)
    if (colour) m.setColorAt(i, C.set(colour).offsetHSL(0, 0, (R() - 0.5) * 0.06))
  }

  const { green: tulipGreen, cup } = tulipGeometry()
  const tg = inst(tulipGreen, windify(lambert({ vertexColors: true }), 0.18, 0.45), tulips.length)
  const tc = inst(cup, windify(lambert({ side: THREE.DoubleSide }), 0.18, 0.45), tulips.length)
  tulips.forEach(([x, z, c], i) => { const s = 0.85 + R() * 0.35, yaw = R() * 6.28, p = at(x, z); place(tg, i, p, yaw, s, 0.2); tg.getMatrixAt(i, mm); tc.setMatrixAt(i, mm); tc.setColorAt(i, C.set(c).offsetHSL(0, 0, (R() - 0.5) * 0.06)); if (i % 9 === 0) spots.push(p.clone().setY(p.y + 0.5)) })

  // rose bushes: a leafy mound with blooms on its surface
  const bushG = mergeGeometries([0, 1, 2].map((k) => { const g = new THREE.IcosahedronGeometry(0.26, 1); g.translate(Math.cos(k * 2.1) * 0.13, 0.3 + k * 0.06, Math.sin(k * 2.1) * 0.13); return g }))!
  const bm = inst(bushG, windify(lambert({ color: '#3d7a3a' }), 0.05, 0.7), bushes.length, true)
  const bloomG = merged([[new THREE.LatheGeometry([[0, 0], [0.045, 0.01], [0.062, 0.04], [0.055, 0.07]].map(([x, y]) => new THREE.Vector2(x, y)), 7), '#ffffff'], [new THREE.SphereGeometry(0.04, 5, 3).translate(0, 0.045, 0), '#f2f2f2']])
  const blooms: [THREE.Vector3, string][] = []
  bushes.forEach(([x, z], i) => {
    const s = 0.85 + R() * 0.4, p = at(x, z), hue = ROSES[Math.floor(R() * ROSES.length)]
    place(bm, i, p, R() * 6.28, s, 0.1)
    for (let k = 0; k < 8; k++) { const a = R() * 6.28, el = -0.1 + R() * 1.3, rr = 0.41 * s; blooms.push([new THREE.Vector3(p.x + Math.cos(a) * Math.cos(el) * rr, p.y + 0.36 * s + Math.sin(el) * rr * 0.85, p.z + Math.sin(a) * Math.cos(el) * rr), R() < 0.8 ? hue : ROSES[Math.floor(R() * ROSES.length)]]) } // on the surface of the mound
    if (i % 2 === 0) spots.push(p.clone().setY(p.y + 0.8))
  })

  /* -- the rose arch over the entrance and the arbour over the far bench -- */
  const white = lambert({ color: '#f4efe6' }), archParts: THREE.BufferGeometry[] = [], leafAt: THREE.Vector3[] = []
  const arch = (lr: number, lz0: number) => { // posts either side of a walk, a semicircle across the top
    for (const off of [-0.22, 0.22]) {
      for (const side of [-1, 1]) {
        const g = new THREE.BoxGeometry(0.07, 2.1, 0.07); g.translate(0, 1.05, 0)
        const lx = side * lr, lz = lz0 + off
        const p = at(lx, lz); const w = gardenWorld(lx, lz); g.rotateY(GARDEN.yaw); g.translate(w.x, p.y - 0.1, w.z); archParts.push(g)
      }
      const top = new THREE.TorusGeometry(lr, 0.035, 5, 18, Math.PI)
      const cz = lz0 + off, w = gardenWorld(0, cz), base = at(0, cz).y + 2.0
      top.rotateY(GARDEN.yaw); top.translate(w.x, base, w.z); archParts.push(top)
      for (let k = 0; k <= 16; k++) { // leaves and roses climb the posts and cover the top
        const a = (k / 16) * Math.PI, ox = Math.cos(a) * lr, oy = Math.sin(a) * lr
        const q2 = gardenWorld(ox, cz); leafAt.push(new THREE.Vector3(q2.x, base + oy, q2.z))
      }
      for (const side of [-1, 1]) for (let y = 0.2; y < 2; y += 0.35) {
        const q2 = gardenWorld(side * lr, cz); leafAt.push(new THREE.Vector3(q2.x, at(side * lr, cz).y + y, q2.z))
      }
    }
    for (const side of [-1, 1]) solids.push({ ...gardenWorld(side * lr, lz0), r: 0.18 })
  }
  arch(1.0, G.hedge + 0.35) // entrance
  arch(1.2, -(G.hedge - 0.65)) // over the far bench
  const am = new THREE.Mesh(mergeGeometries(archParts)!, white); am.castShadow = true; group.add(am)
  const leafG = new THREE.IcosahedronGeometry(0.17, 0)
  const lm = inst(leafG, windify(lambert({ color: '#3f8040' }), 0.04, 3), leafAt.length, true)
  leafAt.forEach((p, i) => {
    place(lm, i, v.copy(p).add(sc.set((R() - 0.5) * 0.12, (R() - 0.5) * 0.12, (R() - 0.5) * 0.12)), R() * 6.28, 0.45 + R() * 0.35, 3)
    for (let k = 0; k < 2; k++) if (R() < 0.9) blooms.push([p.clone().add(new THREE.Vector3((R() - 0.5) * 0.32, (R() - 0.3) * 0.22, (R() - 0.5) * 0.32)), R() < 0.55 ? '#f7a1b5' : R() < 0.5 ? '#fff1dc' : '#e5486e'])
  })
  const rm = inst(bloomG, windify(lambert({ vertexColors: true }), 0.04, 3), blooms.length)
  blooms.forEach(([p, c], i) => { qt.setFromEuler(e.set((R() - 0.5) * 1.2, R() * 6.28, (R() - 0.5) * 1.2)); const s = 0.75 + R() * 0.45; mm.compose(p, qt, sc.set(s, s, s)); rm.setMatrixAt(i, mm); rm.setColorAt(i, C.set(c)) })

  // lavender: grey-green tuft with purple spikes
  const spikes: [THREE.BufferGeometry, string][] = [[new THREE.SphereGeometry(0.16, 6, 4).scale(1, 0.5, 1).translate(0, 0.06, 0), '#7f9a72']]
  for (let k = 0; k < 9; k++) {
    const a = k * 2.4, t = 0.12 + (k % 3) * 0.1, st = new THREE.CylinderGeometry(0.005, 0.006, 0.36, 3, 1, true).translate(0, 0.18, 0), hd = new THREE.ConeGeometry(0.02, 0.14, 4).translate(0, 0.42, 0)
    for (const g of [st, hd]) { g.rotateZ(Math.cos(a) * t); g.rotateX(Math.sin(a) * t) }
    spikes.push([st, '#7f9a72'], [hd, '#9d84d6'])
  }
  const lv = inst(merged(spikes), windify(lambert({ vertexColors: true }), 0.12, 0.5), lavender.length)
  lavender.forEach(([x, z], i) => { place(lv, i, at(x, z), R() * 6.28, 0.9 + R() * 0.4); if (i % 4 === 0) spots.push(at(x, z, 0.5).clone()) })

  // tall spires (foxglove, delphinium) at the back of the beds
  const spireParts: [THREE.BufferGeometry, string][] = [[new THREE.CylinderGeometry(0.01, 0.014, 1.05, 4).translate(0, 0.52, 0), '#4f9a45']]
  const bells: THREE.BufferGeometry[] = []
  for (let k = 0; k < 9; k++) { const y = 0.5 + k * 0.065, r = 0.06 - k * 0.005, a = k * 2.2; bells.push(new THREE.ConeGeometry(r * 0.75, 0.08, 6).rotateZ(Math.PI).translate(Math.cos(a) * r * 0.8, y, Math.sin(a) * r * 0.8)) }
  const sg = inst(merged(spireParts), windify(lambert({ vertexColors: true }), 0.22, 1.1), spires.length)
  const sb = inst(mergeGeometries(bells)!, windify(lambert(), 0.22, 1.1), spires.length)
  spires.forEach(([x, z, c], i) => { place(sg, i, at(x, z), R() * 6.28, 0.85 + R() * 0.35, 0.1); sg.getMatrixAt(i, mm); sb.setMatrixAt(i, mm); sb.setColorAt(i, C.set(c)) })

  /* -- a low clipped hedge all round, open only at the entrance -- */
  const hedge: THREE.Vector3[] = [], hr = (G.hedge + G.hedgeOut) / 2
  for (let a = 0; a < Math.PI * 2; a += 0.42 / hr) {
    const lx = Math.sin(a) * hr, lz = Math.cos(a) * hr
    if (gardenKind(lx, lz) !== 4) continue
    hedge.push(at(lx, lz).clone())
  }
  const hm = inst(new THREE.IcosahedronGeometry(0.42, 1).scale(1, 0.85, 1).translate(0, 0.28, 0), lambert({ color: '#3b6f36' }), hedge.length, true)
  hedge.forEach((p, i) => { place(hm, i, p, R() * 6.28, 0.9 + R() * 0.2, 0.05); hm.setColorAt(i, C.set('#3b6f36').offsetHSL(0, 0, (R() - 0.5) * 0.05)); if (i % 2 === 0) solids.push({ x: p.x, z: p.z, r: 0.45 }) })

  /* -- white pebbles outline the heart so it reads from a distance -- */
  const peb: THREE.Vector3[] = []
  for (let a = 0; a < Math.PI * 2; a += 0.045) {
    let lo = 0, hi = 4; const cx = 0, cz = 0.3
    for (let k = 0; k < 18; k++) { const m = (lo + hi) / 2; if (inHeart(cx + Math.sin(a) * m, cz + Math.cos(a) * m)) lo = m; else hi = m }
    const r = lo + 0.09; peb.push(at(cx + Math.sin(a) * r, cz + Math.cos(a) * r, 0.02).clone())
  }
  const pm = inst(new THREE.IcosahedronGeometry(0.07, 0).scale(1, 0.6, 1), lambert({ color: '#f3efe6' }), peb.length)
  peb.forEach((p, i) => place(pm, i, p, R() * 6.28, 0.8 + R() * 0.5, 0.6))

  for (const m of [tc, rm, sb, hm]) if (m.instanceColor) m.instanceColor.needsUpdate = true
  group.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).computeBoundingSphere() }) // cull the garden when it is off screen
  return { group, solids, spots }
}
