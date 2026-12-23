// Hanami Village meshes: the valley and its wooded rim, cherry trees in bloom with falling petals, the torii steps, shrine,
// bell, pagoda, tea house, koi pond and red bridge, village houses, the bamboo grove with its hidden path, the moss garden
// and its little waterfall, stone lanterns, and a snowy mountain far off. Seeded, so both partners see the same village.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { seasonal, type Solid } from '../vegetation'
import type { Sphere } from '../camera'
import type { RealmQuality, RealmScene } from './types'
import { SAKURA, HILL, STAIR, SHRINE, BELL, PAGODA, TEA, POND, BRIDGE, MOSS, MOSS_L, FALLS, FALLS_W, OLD_TREE, BAMBOO_PATH, GROVE, HOUSES, HOUSE } from './sakura'
import { ground, water, paint, box, cyl, cone, gable, merged, instanced, place, roomWalls, glow, rgb, lerpRGB, rng, vnoise, smoothstep, type RGB } from './kit'

type G = THREE.BufferGeometry
const TAU = Math.PI * 2
const H = SAKURA.height
const VERMILION = '#d2462c', BLACK = '#2b2522', STONE = '#b3aea2', DARKWOOD = '#4e3426', PLASTER = '#efe7d6'
const geo = (parts: G[]) => { const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)), false)!; g.computeBoundingSphere(); return g }
const blob = (r: number, sx: number, sy: number, sz: number, hex: string, x: number, y: number, z: number, detail = 1) => paint(new THREE.IcosahedronGeometry(r, detail).scale(sx, sy, sz), hex, x, y, z)
function rod(ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number, hex: string, seg = 6): G {
  const A = new THREE.Vector3(ax, ay, az), B = new THREE.Vector3(bx, by, bz), d = B.clone().sub(A), len = d.length()
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1, true)
  g.applyMatrix4(new THREE.Matrix4().compose(A.add(B).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), new THREE.Vector3(1, 1, 1)))
  return paint(g, hex)
}
function lineDist(x: number, z: number, pts: [number, number][]) {
  let best = Infinity
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], dx = bx - ax, dz = bz - az, u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)))
    best = Math.min(best, Math.hypot(x - ax - dx * u, z - az - dz * u))
  }
  return best
}
/** many soft glows in one draw call, coloured per point (the colour attribute is also the brightness) */
function dots(pts: number[], hex: string, size: number, petal = false): THREE.Points {
  const c = document.createElement('canvas'); c.width = c.height = 64
  const x = c.getContext('2d')!
  if (petal) { x.fillStyle = '#ffffff'; x.beginPath(); x.ellipse(32, 32, 26, 15, 0.5, 0, TAU); x.fill() }
  else { const gr = x.createRadialGradient(32, 32, 1, 32, 32, 31); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64) }
  const g = new THREE.BufferGeometry(), col = new Float32Array(pts.length), cc = new THREE.Color(hex)
  for (let i = 0; i < pts.length; i += 3) { col[i] = cc.r; col[i + 1] = cc.g; col[i + 2] = cc.b }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  const p = new THREE.Points(g, new THREE.PointsMaterial(petal
    ? { size, map: new THREE.CanvasTexture(c), vertexColors: true, transparent: true, alphaTest: 0.3, depthWrite: true }
    : { size, map: new THREE.CanvasTexture(c), vertexColors: true, transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending }))
  p.frustumCulled = false
  return p
}

// ---------- shapes ----------

function cherryGeo(): G {
  const parts: G[] = [rod(0, 0, 0, 0.3, 2.6, 0.1, 0.3, '#5a4036', 7), rod(0.3, 2.4, 0.1, 2.2, 4.2, 0.6, 0.16, '#5a4036'), rod(0.3, 2.4, 0.1, -1.8, 4.4, -0.4, 0.16, '#5a4036'), rod(0.3, 2.6, 0.1, 0.4, 4.8, -1.9, 0.14, '#5a4036')]
  const pinks = ['#f7c6d4', '#f4b3c6', '#fbd9e3', '#eea6bd', '#f9cbd8', '#f2bccd']
  const at: [number, number, number, number][] = [[2.2, 4.6, 0.6, 1.6], [-1.8, 4.8, -0.4, 1.6], [0.4, 5.2, -1.9, 1.5], [0.2, 5.6, 0.4, 1.9], [1.3, 4.3, -1.3, 1.2], [-0.9, 4.4, 1.4, 1.3]]
  at.forEach(([x, y, z, s], i) => parts.push(blob(1, s * 1.15, s * 0.8, s * 1.1, pinks[i], x, y, z)))
  return geo(parts)
}
function pineGeo(): G { return geo([cyl(0.15, 0.25, 2, '#5a4232', 0, 0, 0, 6), cone(2.2, 3.2, '#2f5a36', 0, 1.6, 0, 8), cone(1.7, 2.8, '#376540', 0, 3.2, 0, 8), cone(1.1, 2.4, '#3f7048', 0, 4.8, 0, 8)]) }
function mapleGeo(): G {
  return geo([rod(0, 0, 0, 0.1, 2, 0, 0.12, '#5a4036'), blob(1, 1.4, 0.9, 1.3, '#d0452c', 0, 2.5, 0), blob(1, 1, 0.8, 1, '#e0662e', 0.8, 2.2, 0.3), blob(1, 0.9, 0.7, 1, '#b8362a', -0.7, 2.3, -0.4)])
}
function bambooGeo(): G {
  const parts: G[] = [paint(new THREE.CylinderGeometry(0.07, 0.085, 9, 5, 1, true), '#8fae4c', 0, 4.5, 0)]
  for (let i = 1; i < 4; i++) parts.push(paint(new THREE.CylinderGeometry(0.095, 0.095, 0.08, 5, 1, true), '#6f8f38', 0, i * 2.1, 0))
  for (let k = 0; k < 5; k++) { const g = new THREE.ConeGeometry(0.5, 1.6, 4); g.scale(1, 1, 0.2); g.rotateZ(Math.PI / 2 + 0.5); parts.push(paint(g, k % 2 ? '#6fa040' : '#80b04a', 0, 6.4 + k * 0.6, 0, (k / 5) * TAU + 0.4)) }
  return geo(parts)
}
function torii(x: number, z: number, y: number, hs: number, ht: number): G[] {
  const k = ht / 4.4
  return [
    cyl(0.2 * k, 0.24 * k, ht, VERMILION, x - hs, y, z, 10), cyl(0.2 * k, 0.24 * k, ht, VERMILION, x + hs, y, z, 10),
    cyl(0.3 * k, 0.3 * k, 0.35 * k, BLACK, x - hs, y, z, 10), cyl(0.3 * k, 0.3 * k, 0.35 * k, BLACK, x + hs, y, z, 10),
    box(2 * hs + 0.8 * k, 0.24 * k, 0.2 * k, VERMILION, x, y + ht * 0.76, z),
    box(2 * hs + 1.3 * k, 0.26 * k, 0.32 * k, VERMILION, x, y + ht - 0.05 * k, z),
    box(2 * hs + 1.9 * k, 0.24 * k, 0.44 * k, BLACK, x, y + ht + 0.2 * k, z),
    paint(new THREE.BoxGeometry(0.9 * k, 0.2 * k, 0.44 * k).rotateZ(-0.35), BLACK, x - hs - 1.1 * k, y + ht + 0.42 * k, z),
    paint(new THREE.BoxGeometry(0.9 * k, 0.2 * k, 0.44 * k).rotateZ(0.35), BLACK, x + hs + 1.1 * k, y + ht + 0.42 * k, z),
    box(0.22 * k, ht * 0.2, 0.16 * k, VERMILION, x, y + ht * 0.78, z),
  ]
}
function stoneLantern(x: number, z: number, y: number): G[] {
  return [cyl(0.36, 0.42, 0.3, STONE, x, y, z, 8), cyl(0.13, 0.16, 0.95, STONE, x, y + 0.3, z, 8), box(0.62, 0.14, 0.62, STONE, x, y + 1.25, z), box(0.44, 0.42, 0.44, '#a59f92', x, y + 1.39, z),
    paint(new THREE.ConeGeometry(0.58, 0.38, 4).rotateY(Math.PI / 4), '#9e988b', x, y + 1.81 + 0.19, z), blob(0.1, 1, 1.3, 1, '#9e988b', x, y + 2.25, z, 0)]
}
/** a closed building's footprint as a few big circles (cheaper than a wall of small ones; nobody goes in) */
function block(x: number, z: number, yaw: number, w: number, d: number): Solid[] {
  const c = Math.cos(yaw), s = Math.sin(yaw), r = d / 4 + 0.25, nx = Math.max(2, Math.round(w / (d / 2))), out: Solid[] = []
  for (let i = 0; i < nx; i++) for (const lz of [-d / 4, d / 4]) { const lx = -w / 2 + r - 0.25 + (i * (w - 2 * r + 0.5)) / (nx - 1); out.push({ x: x + lx * c + lz * s, z: z - lx * s + lz * c, r }) }
  return out
}
/** a hip roof: four slopes over a w×d plan, eaves at y */
function hipRoof(w: number, d: number, h: number, hex: string, x: number, y: number, z: number, ry = 0): G {
  const g = new THREE.ConeGeometry(1, 1, 4, 1); g.rotateY(Math.PI / 4); g.scale(w / 1.414, h, d / 1.414)
  return paint(g, hex, x, y + h / 2, z, ry)
}

export function build(q: RealmQuality): RealmScene {
  const group = new THREE.Group(), solids: Solid[] = [], canopies: Sphere[] = [], flowers: THREE.Vector3[] = []
  const MAT = new THREE.MeshLambertMaterial({ vertexColors: true })
  const SHOJI = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#ffc27a', emissiveIntensity: 0 })
  const r = rng(4401)
  const slope = (x: number, z: number) => Math.hypot(H(x + 0.7, z) - H(x - 0.7, z), H(x, z + 0.7) - H(x, z - 0.7)) / 1.4

  // ---------- paths ----------
  const AVENUE: [number, number][] = [[0, 118], [0, STAIR.z1]]
  const LANE: [number, number][] = [[-110, 75.5], [110, 75.5]]
  const PATHS: [number, number][][] = [
    AVENUE, LANE,
    [[1, -8], [TEA.x - 4, TEA.z + 7], [TEA.x, TEA.z + TEA.d / 2 + 1.2]],
    [[TEA.x + 2, TEA.z + TEA.d / 2 + 1], [BRIDGE.x, BRIDGE.z0 - 1]], [[BRIDGE.x, BRIDGE.z1 + 1], [24, 44], [1, 50]],
    [[-2, STAIR.z1 + 2], [-18, -92], [PAGODA.x + 7, PAGODA.z + 8]],
    [[-1, -10], [-40, -12], [...BAMBOO_PATH[0]]], BAMBOO_PATH,
    [[TEA.x + TEA.w / 2 + 1, TEA.z - 2], [72, -44], [OLD_TREE.x - 5, OLD_TREE.z + 4]],
    [[-2, -136], [SHRINE.x, SHRINE.z + 6]], [[2, -134], [BELL.x - 2, BELL.z]], [[-3, -130], [-13, -133]],
  ]
  const pathD = (x: number, z: number) => { let b = Infinity; for (const p of PATHS) b = Math.min(b, lineDist(x, z, p)); return b }
  const onStairs = (x: number, z: number) => Math.abs(x) < STAIR.w / 2 + 0.3 && z > STAIR.z0 - 1 && z < STAIR.z1 + 0.5
  const plateau = (x: number, z: number) => Math.hypot(x - HILL.x, z - HILL.z) < HILL.top - 1

  // ---------- cherry trees (placed first: the ground under them is pink with fallen petals) ----------
  const cherries: THREE.Matrix4[] = [], cherryXZ: [number, number, number][] = []
  const addCherry = (x: number, z: number, s: number) => {
    const y = H(x, z); cherries.push(place(x, y - 0.1, z, r() * TAU, s)); cherryXZ.push([x, z, s]); solids.push({ x, z, r: 0.32 * s })
    if (canopies.length < 70) canopies.push({ x, y: y + 4.8 * s, z, r: 2.4 * s })
  }
  for (let z = 104; z > STAIR.z1 + 4; z -= 9) for (const s of [-1, 1]) addCherry(s * (7 + r() * 1.2), z + (r() - 0.5) * 2, 0.95 + r() * 0.25)
  addCherry(OLD_TREE.x, OLD_TREE.z, 2.1)
  const keep = (x: number, z: number, pad = 0) => {
    if (pathD(x, z) < 3 + pad || onStairs(x, z) || Math.abs(x) < 10 && z > STAIR.z1 - 4) return false
    if (Math.abs(x - TEA.x) < TEA.w / 2 + 3 + pad && Math.abs(z - TEA.z) < TEA.d / 2 + 3 + pad) return false
    const ex = (x - POND.x) / (POND.rx + 4), ez = (z - POND.z) / (POND.rz + 4); if (ex * ex + ez * ez < 1) return false
    if (Math.hypot(x - PAGODA.x, z - PAGODA.z) < 10 + pad || Math.hypot(x - MOSS.x, z - MOSS.z) < MOSS.r + 3 || Math.hypot(x - FALLS.x, z - FALLS.z) < 8) return false
    if (Math.hypot(x - SHRINE.x, z - SHRINE.z) < 14 || Math.hypot(x - BELL.x, z - BELL.z) < 5 || Math.hypot(x - OLD_TREE.x, z - OLD_TREE.z) < 8) return false
    if (z > 52 && z < 99 && Math.abs(x) > 30 && Math.abs(x) < 104) return false
    if (Math.hypot(x - SAKURA.spawn.x, z - SAKURA.spawn.z) < 6) return false
    return true
  }
  const nCherry = Math.round(110 * q.trees)
  for (let i = 0, made = 0; i < nCherry * 10 && made < nCherry; i++) {
    const a = r() * TAU, rr = 20 + Math.sqrt(r()) * 150, x = Math.cos(a) * rr, z = Math.sin(a) * rr
    if (!keep(x, z, 1) || slope(x, z) > 0.5 || H(x, z) > 12 || Math.hypot(x - GROVE.x, z - GROVE.z) < GROVE.r + 4) continue
    addCherry(x, z, 0.85 + r() * 0.4); made++
  }
  const CELL = 10, petalGrid = new Map<string, [number, number, number][]>()
  for (const c of cherryXZ) { const k = `${Math.floor(c[0] / CELL)},${Math.floor(c[1] / CELL)}`; let a = petalGrid.get(k); if (!a) petalGrid.set(k, (a = [])); a.push(c) }
  const pinkAt = (x: number, z: number) => {
    let b = 0; const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL)
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const c of petalGrid.get(`${cx + i},${cz + j}`) ?? []) b = Math.max(b, smoothstep(4.5 * c[2], 1.5, Math.hypot(x - c[0], z - c[1])))
    return b
  }

  // ---------- ground ----------
  const GRASS = rgb('#8db45a'), GRASS2 = rgb('#6f9a48'), FOREST = rgb('#4a6b3c'), ROCK = rgb('#857f74'), HAZE = rgb('#7e8f86'), GRAVEL = rgb('#d6cfbe'), DIRT = rgb('#b09a74'), PINK = rgb('#f2c4d0'), MOSSC = rgb('#5d8a3a'), BED = rgb('#56624a'), STEP = rgb('#a8a49a')
  const color = (x: number, z: number, h: number): RGB => {
    const n = vnoise(x * 0.08, z * 0.08), sl = slope(x, z), d = Math.hypot(x, z)
    const wl = SAKURA.water(x, z); if (wl > h) return lerpRGB(BED, ROCK, n * 0.3)
    if (d > 175 && (sl > 0.9 || h > 14)) { const hi = smoothstep(20, 140, h); return lerpRGB(lerpRGB(FOREST, ROCK, smoothstep(1.2, 2.6, sl) * 0.6 + n * 0.2), HAZE, hi * 0.6) }
    if (onStairs(x, z)) return STEP
    const dm = Math.hypot(x - MOSS.x, z - MOSS.z)
    if (dm < MOSS.r + 1) { const ring = Math.abs(dm - 7) < 3.2; return ring ? (Math.sin(dm * 9) > 0.2 ? GRAVEL : lerpRGB(GRAVEL, ROCK, 0.3)) : lerpRGB(MOSSC, GRASS2, n * 0.4) }
    if (plateau(x, z)) return lerpRGB(GRAVEL, rgb('#c8c0ae'), n)
    let c = lerpRGB(GRASS, GRASS2, n * 0.8 + smoothstep(2, 14, h) * 0.3)
    if (sl > 0.7) c = lerpRGB(c, ROCK, Math.min(1, (sl - 0.7) * 1.5))
    if (Math.hypot(x - GROVE.x, z - GROVE.z) < GROVE.r) c = lerpRGB(c, rgb('#7d8c4a'), 0.5)
    const p = pathD(x, z)
    if (p < 2.6) c = lerpRGB(c, lineDist(x, z, BAMBOO_PATH) < 2.6 ? DIRT : GRAVEL, smoothstep(2.6, 1.6, p))
    const pk = pinkAt(x, z); if (pk > 0) c = lerpRGB(c, PINK, pk * (0.45 + 0.4 * n))
    return c
  }
  group.add(ground(SAKURA, color, q.mobile ? 170 : 240))
  const pond = water(POND.y, POND.x, POND.z, { r: 1 }, '#5b8a86', 0.78); pond.scale.set(POND.rx * 1.06, 1, POND.rz * 1.06); group.add(pond)
  group.add(water(FALLS_W, FALLS.x, FALLS.z, { r: FALLS.r + 0.6 }, '#6a9a92', 0.8))

  // ---------- static, merged ----------
  const S: G[] = [], P: G[] = [] // P: paper screens and windows (glow at night)
  const lampPts: number[] = []
  const lantern = (x: number, z: number) => { const y = H(x, z); S.push(...stoneLantern(x, z, y)); lampPts.push(x, y + 1.6, z); solids.push({ x, z, r: 0.38 }) }
  // stone steps, their kerbs, and the gates that climb them
  {
    let last = H(0, STAIR.z1 + 0.2), zEdge = STAIR.z1
    for (let z = STAIR.z1; z > STAIR.z0 - 0.1; z -= 0.1) {
      const y = H(0, z)
      if (y !== last || z <= STAIR.z0) { const z0 = zEdge, z1 = z; if (z0 - z1 > 0.05) S.push(box(STAIR.w + 0.3, 0.9, z0 - z1, (Math.round(last / STAIR.rise) % 2) ? '#aaa69c' : '#9e9a90', 0, last - 0.9, (z0 + z1) / 2)); last = y; zEdge = z }
    }
    for (let z = STAIR.z1; z > STAIR.z0; z -= 2) for (const s of [-1, 1]) { const x = s * (STAIR.w / 2 + 0.25); S.push(box(0.4, 0.5, 2.05, '#8e8a80', x, Math.min(H(x, z), H(x, z - 2)) - 0.1, z - 1)) }
    for (let z = STAIR.z1 - 3; z > STAIR.z0 + 2; z -= 6.5) { const y = H(0, z); S.push(...torii(0, z, y, 2.75, 4.2)); solids.push({ x: -2.75, z, r: 0.3 }, { x: 2.75, z, r: 0.3 }) }
    const y = H(0, STAIR.z1 + 6); S.push(...torii(0, STAIR.z1 + 6, y, 3.6, 6.4)); solids.push({ x: -3.6, z: STAIR.z1 + 6, r: 0.4 }, { x: 3.6, z: STAIR.z1 + 6, r: 0.4 })
    for (const z of [100, 40]) { const yy = H(0, z); S.push(...torii(0, z, yy, 3.2, 5.4)); solids.push({ x: -3.2, z, r: 0.35 }, { x: 3.2, z, r: 0.35 }) }
  }
  // the shrine: stone base, white walls, vermilion posts, a deep roof with crossed ridge beams, the offering box and rope
  const SY = H(SHRINE.x, SHRINE.z)
  {
    const { x, z } = SHRINE
    S.push(box(15, 0.5, 11, '#a39e92', x, SY - 0.45, z), box(11, 4.45, 7, PLASTER, x, SY + 0.05, z))
    for (let i = 0; i <= 5; i++) for (const s of [-1, 1]) S.push(cyl(0.2, 0.2, 4.45, VERMILION, x - 5.5 + i * 2.2, SY + 0.05, z + s * 3.5, 8))
    S.push(box(11.4, 0.35, 7.4, VERMILION, x, SY + 4.35, z), gable(10, 14.4, 3.6, '#3f5a52', x, SY + 4.6, z, Math.PI / 2), box(14.6, 0.3, 0.5, '#33463f', x, SY + 8.15, z))
    for (const s of [-1, 1]) { S.push(paint(new THREE.BoxGeometry(0.16, 2, 0.2).rotateZ(0.5), '#33463f', x + s * 7.1, SY + 8.6, z), paint(new THREE.BoxGeometry(0.16, 2, 0.2).rotateZ(-0.5), '#33463f', x + s * 7.1, SY + 8.6, z)) }
    S.push(box(1.8, 0.9, 0.9, '#7a4a2e', x, SY + 0.05, z + 4.6))
    for (let i = 0; i < 6; i++) S.push(box(0.12, 0.06, 0.95, '#5a3420', x - 0.75 + i * 0.3, SY + 0.95, z + 4.6))
    const rope = new THREE.CylinderGeometry(0.16, 0.16, 6, 8); rope.rotateZ(Math.PI / 2); S.push(paint(rope, '#d8c48a', x, SY + 3.6, z + 3.75))
    for (let i = 0; i < 5; i++) S.push(box(0.12, 0.5, 0.02, '#ffffff', x - 2 + i, SY + 3.15, z + 3.82))
    S.push(rod(x, SY + 3.5, z + 3.9, x, SY + 1.4, z + 4.1, 0.05, '#c8443a', 5), blob(0.22, 1, 1, 1, '#d8b24a', x, SY + 3.35, z + 3.9, 1))
    solids.push(...block(x, z, 0, 11.4, 7.4), { x, z: z + 4.6, r: 0.9 })
    // fox guardians on their pedestals
    for (const s of [-1, 1]) {
      const fx = x + s * 4.2, fz = z + 10, fy = H(fx, fz)
      S.push(box(1.2, 1.4, 1.2, '#a39e92', fx, fy, fz), blob(1, 0.32, 0.5, 0.45, '#ece8e0', fx, fy + 1.85, fz), blob(1, 0.24, 0.24, 0.3, '#ece8e0', fx, fy + 2.45, fz + 0.15), box(0.5, 0.14, 0.1, '#c8443a', fx, fy + 2.12, fz + 0.32))
      S.push(cone(0.08, 0.22, '#ece8e0', fx - 0.12, fy + 2.62, fz + 0.1, 4), cone(0.08, 0.22, '#ece8e0', fx + 0.12, fy + 2.62, fz + 0.1, 4), paint(new THREE.ConeGeometry(0.16, 0.8, 6).rotateX(-0.9), '#ece8e0', fx + s * 0.2, fy + 2.1, fz - 0.45))
      solids.push({ x: fx, z: fz, r: 0.85 })
    }
    for (const s of [-1, 1]) lantern(x + s * 3, z + 15)
    lantern(-3, -129); lantern(3, -129)
  }
  // the omikuji rack where wishes are tied (the knots appear when you leave one)
  const RACK = { x: SHRINE.x + 6.5, z: SHRINE.z + 12 }, RY = H(RACK.x, RACK.z)
  S.push(cyl(0.08, 0.08, 1.7, DARKWOOD, RACK.x - 1.2, RY, RACK.z, 6), cyl(0.08, 0.08, 1.7, DARKWOOD, RACK.x + 1.2, RY, RACK.z, 6))
  for (const y of [1.0, 1.4]) { const g = new THREE.CylinderGeometry(0.02, 0.02, 2.4, 4); g.rotateZ(Math.PI / 2); S.push(paint(g, '#d8c48a', RACK.x, RY + y, RACK.z)) }
  solids.push({ x: RACK.x - 1.2, z: RACK.z, r: 0.25 }, { x: RACK.x + 1.2, z: RACK.z, r: 0.25 })
  // the bell tower
  const BY = H(BELL.x, BELL.z)
  {
    S.push(box(4.4, 0.5, 4.4, '#a39e92', BELL.x, BY - 0.35, BELL.z))
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { S.push(cyl(0.16, 0.2, 4.2, DARKWOOD, BELL.x + sx * 1.7, BY + 0.15, BELL.z + sz * 1.7, 8)); solids.push({ x: BELL.x + sx * 1.7, z: BELL.z + sz * 1.7, r: 0.3 }) }
    S.push(box(4, 0.25, 0.3, DARKWOOD, BELL.x, BY + 4.2, BELL.z), hipRoof(5.6, 5.6, 1.9, '#3a3d44', BELL.x, BY + 4.5, BELL.z), box(5.6, 0.12, 5.6, '#4a3020', BELL.x, BY + 4.38, BELL.z))
  }
  const bellPivot = new THREE.Group(); bellPivot.position.set(BELL.x, BY + 4.1, BELL.z); group.add(bellPivot)
  const prof: THREE.Vector2[] = [[0.05, 0], [0.5, -0.1], [0.62, -0.6], [0.7, -1.3], [0.82, -1.65], [0.8, -1.72], [0.05, -1.72]].map(([a, b]) => new THREE.Vector2(a, b))
  const bell = new THREE.Mesh(geo([paint(new THREE.LatheGeometry(prof, 20), '#7a6a3a'), cyl(0.08, 0.08, 0.2, '#5a4a2a', 0, -0.05, 0, 6)]), new THREE.MeshLambertMaterial({ vertexColors: true }))
  bell.castShadow = true; bellPivot.add(bell)
  const strikerPivot = new THREE.Group(); strikerPivot.position.set(BELL.x - 1.25, BY + 4.1, BELL.z); group.add(strikerPivot)
  const lg = new THREE.CylinderGeometry(0.17, 0.17, 1.7, 8); lg.rotateZ(Math.PI / 2)
  const striker = new THREE.Mesh(geo([paint(lg, '#8a6a48', -0.4, -1.0, 0), rod(-0.9, -1.0, 0, -0.9, 0, 0, 0.02, '#d8c48a', 3), rod(0.1, -1.0, 0, 0.1, 0, 0, 0.02, '#d8c48a', 3), rod(-1.25, -1.0, 0, -2.4, -1.6, 0, 0.025, '#e8d8a8', 3)]), bell.material)
  strikerPivot.add(striker)

  // the pagoda: five storeys narrowing, deep roofs, and a bronze spire
  {
    const y0 = H(PAGODA.x, PAGODA.z), { x, z } = PAGODA
    S.push(box(10, 0.5, 10, '#a39e92', x, y0 - 0.35, z))
    let y = y0 + 0.15
    for (let i = 0; i < 5; i++) {
      const s = 6 - i * 0.75, hh = i ? 2.4 : 3.2
      S.push(box(s, hh, s, i ? '#b8402a' : PLASTER, x, y, z))
      if (!i) { S.push(box(1.4, 2.3, 0.1, DARKWOOD, x, y, z + s / 2)); for (const sx of [-1, 1]) for (const sz of [-1, 1]) S.push(cyl(0.18, 0.18, hh, VERMILION, x + sx * s / 2, y, z + sz * s / 2, 8)) }
      else S.push(box(s + 0.1, 0.5, s + 0.1, PLASTER, x, y + 0.9, z))
      S.push(box(s + 0.6, 0.35, s + 0.6, '#5a3a26', x, y + hh, z), hipRoof(s + 3.4, s + 3.4, 1.05, '#3a3d44', x, y + hh + 0.3, z), box(s + 3.4, 0.14, s + 3.4, '#2e3036', x, y + hh + 0.25, z))
      y += hh + 1.2
    }
    S.push(cyl(0.12, 0.12, 6, '#9a8a5a', x, y - 0.2, z, 8))
    for (let i = 0; i < 9; i++) S.push(cyl(0.4 - i * 0.02, 0.4 - i * 0.02, 0.1, '#a89a62', x, y + 0.6 + i * 0.5, z, 10))
    S.push(blob(0.28, 1, 1.4, 1, '#b8a868', x, y + 5.8, z, 1))
    solids.push({ x, z, r: 4.2 })
  }
  // the tea house: raised floor, tatami, low tables, cushions, sliding paper screens, a hip roof
  {
    const { x, z, w, d, y } = TEA
    S.push(box(w + 1, y + 0.4, d + 1, '#5a3c2a', x, -0.4, z))
    for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) { const mx = x - w / 2 + 1 + i * ((w - 2) / 5), mz = z - d / 2 + 1.3 + j * ((d - 2.4) / 3); S.push(box(1.82, 0.04, 1.6, '#2f3a26', mx, y, mz), box(1.7, 0.06, 1.48, (i + j) % 2 ? '#cfc88e' : '#c6bf84', mx, y, mz)) }
    const posts: number[] = []; for (let i = 0; i <= 6; i++) posts.push(x - w / 2 + (i * w) / 6)
    for (const px of posts) for (const s of [-1, 1]) S.push(box(0.2, 2.9, 0.2, DARKWOOD, px, y, z + s * d / 2))
    for (let j = 1; j < 4; j++) for (const s of [-1, 1]) S.push(box(0.2, 2.9, 0.2, DARKWOOD, x + s * w / 2, y, z - d / 2 + (j * d) / 4))
    // screens: back and sides closed, the front's middle pair slid open
    const screen = (ax: number, az: number, bx: number, bz: number) => {
      const len = Math.hypot(bx - ax, bz - az), mx = (ax + bx) / 2, mz = (az + bz) / 2, ry = Math.atan2(-(bz - az), bx - ax)
      P.push(box(len - 0.2, 2.1, 0.05, '#f5eedc', mx, y + 0.15, mz, ry))
      for (let k = 1; k < 4; k++) S.push(box(len - 0.2, 0.04, 0.08, DARKWOOD, mx, y + 0.15 + k * 0.52, mz, ry))
      for (let k = 1; k < 3; k++) { const t = k / 3 - 0.5; S.push(box(0.04, 2.1, 0.08, DARKWOOD, mx + Math.cos(ry) * t * (len - 0.2), y + 0.15, mz - Math.sin(ry) * t * (len - 0.2), ry)) }
    }
    for (let i = 0; i < 6; i++) { screen(posts[i], z - d / 2, posts[i + 1], z - d / 2); if (i !== 2 && i !== 3) screen(posts[i], z + d / 2, posts[i + 1], z + d / 2) }
    for (let j = 0; j < 4; j++) for (const s of [-1, 1]) screen(x + s * w / 2, z - d / 2 + (j * d) / 4, x + s * w / 2, z - d / 2 + ((j + 1) * d) / 4)
    S.push(box(w + 0.4, 0.35, 0.3, DARKWOOD, x, y + 2.9, z + d / 2), box(w + 0.4, 0.35, 0.3, DARKWOOD, x, y + 2.9, z - d / 2))
    S.push(hipRoof(w + 3.4, d + 3.4, 3.2, '#4a4d55', x, y + 3.1, z), box(w + 3.4, 0.15, d + 3.4, '#3a2a20', x, y + 3.05, z))
    // tables, cushions, tea things, the alcove with a vase of blossom
    for (const [tx, tz] of [[x - 2, z + 1.6], [x + 2.5, z + 1.2]]) {
      S.push(box(1.6, 0.32, 0.85, '#3e2418', tx, y, tz))
      S.push(box(0.62, 0.1, 0.62, '#3a5a7a', tx - 0.35, y + 0.04, tz + 0.85), box(0.62, 0.1, 0.62, '#8a3a4a', tx + 0.35, y + 0.04, tz + 0.85))
      S.push(cyl(0.05, 0.04, 0.07, '#e8e0cc', tx - 0.3, y + 0.32, tz, 8), cyl(0.05, 0.04, 0.07, '#e8e0cc', tx + 0.3, y + 0.32, tz, 8), blob(0.11, 1, 0.8, 1, '#5a4a3a', tx, y + 0.42, tz, 1))
      solids.push({ x: tx, z: tz, r: 0.55 })
    }
    for (const [cx, cz] of [[x - 2.4, z + 0.5], [x - 1.6, z + 0.5]]) S.push(box(0.62, 0.1, 0.62, '#7a4a5a', cx, y + 0.04, cz))
    S.push(box(2.4, 0.2, 0.9, '#5a3c2a', x - 3.5, y, z - d / 2 + 0.6), box(0.7, 1.4, 0.04, '#e8dcc0', x - 3.5, y + 0.9, z - d / 2 + 0.2), box(0.5, 0.06, 0.05, '#3a2a20', x - 3.5, y + 2.3, z - d / 2 + 0.2))
    S.push(cyl(0.1, 0.14, 0.4, '#4a5a6a', x - 3.0, y + 0.2, z - d / 2 + 0.6, 8), blob(0.4, 1, 0.8, 1, '#f4b8c8', x - 3.0, y + 0.85, z - d / 2 + 0.6, 1))
    S.push(box(1.6, 0.5, 0.7, '#5a3c2a', x + 3, y, z - d / 2 + 0.75), cyl(0.22, 0.25, 0.3, '#3a3a3a', x + 2.7, y + 0.5, z - d / 2 + 0.75, 10), blob(0.2, 1, 0.8, 1, '#2a2a2a', x + 2.7, y + 0.95, z - d / 2 + 0.75, 1))
    solids.push(...roomWalls(x, z, 0, w, d, 3.6), { x: x + 3, z: z - d / 2 + 0.75, r: 0.5 })
    lampPts.push(x - 4.5, y + 0.7, z - 2, x + 4.5, y + 0.7, z - 2)
    S.push(box(0.4, 0.6, 0.4, '#f5eedc', x - 4.5, y, z - 2), box(0.4, 0.6, 0.4, '#f5eedc', x + 4.5, y, z - 2))
    for (const s of [-1, 1]) lantern(x + s * 3.5, z + d / 2 + 3)
    // stepping stones from the path to the door
    for (let i = 0; i < 4; i++) { const sx = x + Math.sin(i * 1.7) * 0.5, sz = z + d / 2 + 2.2 + i * 1.1; S.push(cyl(0.45, 0.5, 0.12, '#a8a498', sx, H(sx, sz) - 0.04, sz, 9)) }
  }
  // the koi pond: the arched red bridge, its rails and posts, rocks round the edge
  {
    const { x, z0, z1, w } = BRIDGE, n = 24
    for (let i = 0; i < n; i++) {
      const za = z0 + ((z1 - z0) * i) / n, zb = z0 + ((z1 - z0) * (i + 1)) / n, ya = H(x, za + 0.01), yb = H(x, zb - 0.01)
      const g = new THREE.BoxGeometry(w, 0.16, Math.hypot(zb - za, yb - ya) + 0.04); g.rotateX(-Math.atan2(yb - ya, zb - za))
      S.push(paint(g, i % 2 ? '#a0522d' : '#94492a', x, (ya + yb) / 2 - 0.08, (za + zb) / 2))
    }
    for (const s of [-1, 1]) {
      let px = 0, py = 0, pz = 0
      for (let i = 0; i <= 12; i++) {
        const zz = z0 + 0.3 + ((z1 - z0 - 0.6) * i) / 12, yy = H(x, zz), xx = x + s * (w / 2 - 0.08)
        S.push(cyl(0.07, 0.07, 0.95, VERMILION, xx, yy - 0.05, zz, 6))
        if (i) S.push(rod(px, py, pz, xx, yy + 0.9, zz, 0.06, VERMILION, 6), rod(px, py - 0.45, pz, xx, yy + 0.45, zz, 0.035, VERMILION, 5))
        px = xx; py = yy + 0.9; pz = zz
        if (i === 0 || i === 12) S.push(blob(0.12, 1, 1.4, 1, '#c8a040', xx, yy + 1.0, zz, 1))
      }
    }
    for (let i = 0; i <= 4; i++) for (const s of [-1, 1]) { const zz = z0 + 3 + ((z1 - z0 - 6) * i) / 4; S.push(cyl(0.12, 0.12, H(x, zz) + 0.6, '#7a3a22', x + s * 0.9, -0.6, zz, 6)) }
    for (const s of [-1, 1]) lantern(POND.x + s * (POND.rx + 3), POND.z + 4)
    lantern(BRIDGE.x - 3, BRIDGE.z0 - 2); lantern(BRIDGE.x + 3, BRIDGE.z1 + 2)
  }
  // the avenue's lanterns
  for (let z = 96; z > STAIR.z1 + 4; z -= 17) for (const s of [-1, 1]) lantern(s * 4.2, z)
  // village houses: plaster and dark boards, latticed fronts, lit paper windows, tiled roofs
  {
    const TILES = ['#4a4f5c', '#5a4d48', '#3f4a52', '#55505a']
    HOUSES.forEach((o, i) => {
      const y = H(o.x, o.z), c = Math.cos(o.yaw), s = Math.sin(o.yaw), Wd = (lx: number, lz: number) => [o.x + lx * c + lz * s, o.z - lx * s + lz * c] as const
      const { w, d } = HOUSE
      S.push(box(w + 0.4, 0.5, d + 0.4, '#8e8a80', o.x, y - 0.5, o.z), box(w, 1.2, d, '#5a3a28', o.x, y, o.z), box(w, 1.6, d, PLASTER, o.x, y + 1.2, o.z))
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const [px, pz] = Wd(sx * w / 2, sz * d / 2); S.push(box(0.22, 2.9, 0.22, DARKWOOD, px, y, pz)) }
      const [fx, fz] = Wd(0, d / 2 + 0.04), [lx1, lz1] = Wd(-2.4, d / 2 + 0.06), [lx2, lz2] = Wd(2.4, d / 2 + 0.06), [bx, bz] = Wd(0, -d / 2 - 0.04)
      S.push(box(1.2, 2.0, 0.08, DARKWOOD, fx, y, fz, o.yaw), box(1.3, 0.6, 0.1, i % 2 ? '#2e4a7a' : '#7a2e3a', fx, y + 1.45, fz + (o.yaw ? -0.02 : 0.02), o.yaw))
      for (const [wx, wz] of [[lx1, lz1], [lx2, lz2]]) { P.push(box(1.6, 0.9, 0.06, '#f5eedc', wx, y + 1.3, wz, o.yaw)); for (let k = 0; k < 5; k++) { const t = (k / 4 - 0.5) * 1.5; S.push(box(0.05, 0.95, 0.1, DARKWOOD, wx + c * t, y + 1.28, wz - s * t, o.yaw)) } }
      P.push(box(1.4, 0.7, 0.06, '#f5eedc', bx, y + 1.5, bz, o.yaw))
      S.push(gable(d + 1.8, w + 1.4, 2.0, TILES[i % 4], o.x, y + 2.8, o.z, o.yaw + Math.PI / 2), box(w + 1.6, 0.22, 0.3, '#2e3036', o.x, y + 4.8, o.z, o.yaw))
      solids.push(...block(o.x, o.z, o.yaw, w, d))
      if (i % 2 === 0) { const [qx, qz] = Wd(4.6, d / 2 + 1.2); S.push(cyl(0.3, 0.35, 0.5, '#7a6a5a', qx, H(qx, qz), qz, 8), blob(0.35, 1, 0.8, 1, '#5a8a3a', qx, H(qx, qz) + 0.7, qz, 1)) }
    })
    for (let x = -100; x <= 100; x += 25) if (Math.abs(x) > 20) for (const s of [-1, 1]) lantern(x, 75.5 + s * 4.5)
  }
  // the moss garden: standing stones, a stone basin with a bamboo spout, the falls' lip rocks
  {
    const { x, z } = MOSS, y = MOSS_L
    for (const [a, rr, sx, sy] of [[0.4, 5, 0.9, 1.6], [2.2, 6, 0.7, 1.1], [4.1, 4.5, 1.2, 0.8]]) { const px = x + Math.cos(a) * rr, pz = z + Math.sin(a) * rr; S.push(blob(1, sx, sy, sx * 0.8, '#7f7a70', px, y + sy * 0.6, pz)); solids.push({ x: px, z: pz, r: sx * 0.9 }) }
    const bx = x - 6, bz = z + 6; S.push(cyl(0.5, 0.6, 0.6, '#8f8a80', bx, y, bz, 10), cyl(0.38, 0.38, 0.02, '#5a8a86', bx, y + 0.6, bz, 10), rod(bx - 1.2, y + 0.9, bz, bx - 0.2, y + 0.75, bz, 0.05, '#8fae4c', 6))
    lantern(x + 5, z - 7)
    for (const s of [-1, 1]) S.push(blob(1, 1.6, 1.1, 1.2, '#6f6a60', FALLS.x + FALLS.ux * 4.8 - FALLS.uz * s * 1.8, MOSS_L + 9, FALLS.z + FALLS.uz * 4.8 + FALLS.ux * s * 1.8))
    for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU, px = FALLS.x + Math.cos(a) * (FALLS.r + 0.6), pz = FALLS.z + Math.sin(a) * (FALLS.r + 0.6); S.push(blob(1, 0.8 + r() * 0.5, 0.5 + r() * 0.3, 0.8, '#7a766a', px, H(px, pz), pz)) }
  }
  group.add(merged(S, MAT), merged(P, SHOJI))

  // ---------- plants, rocks (instanced, seeded) ----------
  const TREE_MAT = seasonal(new THREE.MeshLambertMaterial({ vertexColors: true }))
  group.add(instanced(cherryGeo(), TREE_MAT, cherries))
  const pines: THREE.Matrix4[] = []
  const nPine = Math.round(380 * q.trees)
  for (let i = 0, made = 0; i < nPine * 6 && made < nPine; i++) {
    const a = r() * TAU, d = 180 + r() * 120, x = Math.cos(a) * d, z = Math.sin(a) * d, h = H(x, z)
    if (h < 4 || h > 150) continue
    pines.push(place(x, h - 0.3, z, r() * TAU, 1.2 + r() * 1.3)); made++
  }
  for (let i = 0; i < 40; i++) { const a = r() * TAU, d = HILL.top + 6 + r() * 30, x = HILL.x + Math.cos(a) * d, z = HILL.z + Math.sin(a) * d; if (!keep(x, z, 1) || z > -110 && Math.abs(x) < 14) continue; pines.push(place(x, H(x, z) - 0.2, z, r() * TAU, 0.9 + r() * 0.5)); solids.push({ x, z, r: 0.3 }) }
  group.add(instanced(pineGeo(), TREE_MAT, pines))
  const maples: THREE.Matrix4[] = []
  for (const [x, z, s] of [[MOSS.x - 9, MOSS.z - 4, 1.1], [MOSS.x + 8, MOSS.z + 7, 0.9], [MOSS.x - 4, MOSS.z + 11, 1], [TEA.x + 9, TEA.z - 6, 1.2], [TEA.x - 9, TEA.z + 2, 1], [PAGODA.x - 8, PAGODA.z - 6, 1.1], [POND.x + POND.rx + 5, POND.z - 6, 1.2]]) { maples.push(place(x, H(x, z) - 0.1, z, r() * TAU, s)); solids.push({ x, z, r: 0.2 }); flowers.push(new THREE.Vector3(x, H(x, z) + 2.5, z)) }
  group.add(instanced(mapleGeo(), TREE_MAT, maples))
  // bamboo: clumps everywhere in the grove except on the hidden path, which they crowd on both sides
  const bamboo: THREE.Matrix4[] = []
  const clump = (cx: number, cz: number, n: number) => {
    for (let k = 0; k < n; k++) { const x = cx + (r() - 0.5) * 1.6, z = cz + (r() - 0.5) * 1.6; bamboo.push(place(x, H(x, z) - 0.1, z, r() * TAU, [1, 0.8 + r() * 0.45, 1])) }
    solids.push({ x: cx, z: cz, r: 0.8 })
  }
  const nClump = Math.round(110 * q.trees)
  for (let i = 0, made = 0; i < nClump * 8 && made < nClump; i++) {
    const a = r() * TAU, rr = Math.sqrt(r()) * GROVE.r, x = GROVE.x + Math.cos(a) * rr, z = GROVE.z + Math.sin(a) * rr
    if (lineDist(x, z, BAMBOO_PATH) < 3 || pathD(x, z) < 3 || Math.hypot(x - MOSS.x, z - MOSS.z) < MOSS.r + 4 || slope(x, z) > 0.8) continue
    clump(x, z, q.mobile ? 4 : 6); made++
  }
  for (let i = 1; i < BAMBOO_PATH.length; i++) {
    const [ax, az] = BAMBOO_PATH[i - 1], [bx, bz] = BAMBOO_PATH[i], len = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / len, nz = (bx - ax) / len
    for (let t = 0; t < len; t += 3) for (const s of [-1, 1]) { const x = ax + ((bx - ax) * t) / len + nx * s * (3.2 + r()), z = az + ((bz - az) * t) / len + nz * s * (3.2 + r()); if (Math.hypot(x - MOSS.x, z - MOSS.z) > MOSS.r + 2) clump(x, z, 4) }
  }
  group.add(instanced(bambooGeo(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), bamboo))
  // moss mounds, pond rocks, irises, lily pads
  const mounds: THREE.Matrix4[] = [], rocks: THREE.Matrix4[] = [], iris: THREE.Matrix4[] = [], pads: THREE.Matrix4[] = []
  for (let k = 0; k < 46; k++) { const a = r() * TAU, rr = r() < 0.5 ? 1 + r() * 3.2 : 10.5 + r() * 5, x = MOSS.x + Math.cos(a) * rr, z = MOSS.z + Math.sin(a) * rr; mounds.push(place(x, MOSS_L - 0.15, z, r() * TAU, [0.6 + r() * 1.4, 0.3 + r() * 0.5, 0.6 + r() * 1.4])) }
  for (let k = 0; k < 64; k++) { const a = (k / 64) * TAU + r() * 0.05, x = POND.x + Math.cos(a) * POND.rx * 1.06, z = POND.z + Math.sin(a) * POND.rz * 1.08; if (Math.abs(x - BRIDGE.x) < 2) continue; rocks.push(place(x, H(x, z) - 0.15, z, r() * TAU, [0.5 + r() * 0.6, 0.3 + r() * 0.3, 0.5 + r() * 0.6])) }
  for (let k = 0; k < 50; k++) { const a = r() * TAU, x = MOSS.x + Math.cos(a) * (MOSS.r + 2 + r() * 10), z = MOSS.z + Math.sin(a) * (MOSS.r + 2 + r() * 10); if (H(x, z) < MOSS_L + 6) rocks.push(place(x, H(x, z) - 0.3, z, r() * TAU, [0.8 + r() * 1.5, 0.5 + r(), 0.8 + r() * 1.5])) }
  for (let k = 0; k < 36; k++) { const a = r() * TAU, x = POND.x + Math.cos(a) * POND.rx * (1.12 + r() * 0.1), z = POND.z + Math.sin(a) * POND.rz * (1.15 + r() * 0.1); if (Math.abs(x - BRIDGE.x) < 3) continue; iris.push(place(x, H(x, z), z, r() * TAU, 0.8 + r() * 0.4)); if (k % 3 === 0) flowers.push(new THREE.Vector3(x, H(x, z) + 0.8, z)) }
  for (let k = 0; k < 26; k++) { const a = r() * TAU, rr = 0.3 + r() * 0.6, x = POND.x + Math.cos(a) * POND.rx * rr, z = POND.z + Math.sin(a) * POND.rz * rr; if (Math.abs(x - BRIDGE.x) < 2.5) continue; pads.push(place(x, POND.y + 0.02, z, r() * TAU, 0.4 + r() * 0.4)) }
  const MOSS_MAT = seasonal(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }))
  const moundGeo = blob(1, 1, 1, 1, '#4f7d34', 0, 0, 0, 1), rockGeo = blob(1, 1, 1, 1, '#8a857a', 0, 0, 0, 1)
  const irisGeo = geo([...[0, 1, 2, 3, 4].map((k) => { const g = new THREE.ConeGeometry(0.05, 0.9, 3); g.translate(0, 0.45, 0); g.rotateZ((k - 2) * 0.12); return paint(g, '#4f8a3a', 0, 0, 0, k * 1.3) }), blob(0.09, 1, 0.7, 1, '#6a4ab8', 0.05, 0.85, 0, 0), blob(0.08, 1, 0.7, 1, '#7a5ac8', -0.08, 0.75, 0.06, 0)])
  const padGeo = geo([paint(new THREE.CircleGeometry(1, 10, 0.3, TAU - 0.3).rotateX(-Math.PI / 2), '#4f8a3a')])
  group.add(instanced(moundGeo, MOSS_MAT, mounds, false), instanced(rockGeo, MOSS_MAT, rocks), instanced(irisGeo, TREE_MAT, iris, false), instanced(padGeo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), pads, false))
  for (const c of cherryXZ) if (flowers.length < 40 && r() < 0.3) flowers.push(new THREE.Vector3(c[0], H(c[0], c[1]) + 3.5, c[1]))

  // ---------- far off: a snowy cone above the northern ridge (a backdrop: only drawn while you are in the valley, since on the big map that spot is another place) ----------
  let fuji: THREE.Mesh
  {
    const g = new THREE.ConeGeometry(330, 420, 56, 8), p = g.attributes.position as THREE.BufferAttribute, col = new Float32Array(p.count * 3)
    const lo = new THREE.Color('#9fb0c4'), hi = new THREE.Color('#f5f7fb'), c = new THREE.Color()
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), u = (y + 210) / 420
      if (u < 0.99) { const k = 1 + (vnoise(x * 0.02, z * 0.02) - 0.5) * 0.25 * (1 - u); p.setX(i, x * k); p.setZ(i, z * k) }
      const snow = smoothstep(0.52, 0.6, u + (vnoise(x * 0.03 + 3, z * 0.03) - 0.5) * 0.18)
      c.copy(lo).lerp(hi, snow).multiplyScalar(0.86 + 0.14 * (x / 330)); col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    fuji = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }))
    fuji.position.set(-90, 190, -700); group.add(fuji)
  }

  // ---------- living parts ----------
  // the little waterfall
  const wc = document.createElement('canvas'); wc.width = 64; wc.height = 256
  { const x = wc.getContext('2d')!; x.fillStyle = 'rgba(220,240,245,0.5)'; x.fillRect(0, 0, 64, 256); for (let i = 0; i < 60; i++) { x.fillStyle = `rgba(255,255,255,${0.25 + r() * 0.6})`; x.fillRect(r() * 64, r() * 256, 1 + r() * 3, 20 + r() * 70) } }
  const wtex = new THREE.CanvasTexture(wc); wtex.wrapS = wtex.wrapT = THREE.RepeatWrapping; wtex.repeat.set(1, 2)
  const fallH = MOSS_L + 9 - FALLS_W
  const falls = new THREE.Mesh(new THREE.PlaneGeometry(2.2, fallH), new THREE.MeshBasicMaterial({ map: wtex, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }))
  falls.position.set(FALLS.x + FALLS.ux * 4.4, FALLS_W + fallH / 2, FALLS.z + FALLS.uz * 4.4); falls.rotation.y = Math.atan2(-FALLS.ux, -FALLS.uz); group.add(falls)
  const foam = new THREE.Mesh(new THREE.CircleGeometry(1.5, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5, depthWrite: false }))
  foam.position.set(FALLS.x + FALLS.ux * 3.4, FALLS_W + 0.03, FALLS.z + FALLS.uz * 3.4); foam.renderOrder = 3; group.add(foam)

  // stone lantern glows: their brightness is the colour, so each lantern can light on its own
  const lamps = dots(lampPts, '#ffb862', 1.5); group.add(lamps)
  const NL = lampPts.length / 3, lampCol = lamps.geometry.attributes.color as THREE.BufferAttribute, lampBase = new THREE.Color('#ffb862')
  const lampDist = Array.from({ length: NL }, (_, i) => Math.hypot(lampPts[i * 3] - 3, lampPts[i * 3 + 2] - 94))
  let litAt = -1

  // falling petals, a box of them that travels with you
  const NP = q.mobile ? 700 : 1600, BOX = 36, petalPts = new Float32Array(NP * 3), petalV = new Float32Array(NP * 2)
  for (let i = 0; i < NP; i++) { petalPts[i * 3] = SAKURA.spawn.x + (r() - 0.5) * BOX * 2; petalPts[i * 3 + 1] = r() * 22; petalPts[i * 3 + 2] = SAKURA.spawn.z + (r() - 0.5) * BOX * 2; petalV[i * 2] = 0.5 + r() * 0.6; petalV[i * 2 + 1] = r() * TAU }
  const petals = dots(Array.from(petalPts), '#ffd0dc', 0.16, true); group.add(petals)
  const pp = petals.geometry.attributes.position as THREE.BufferAttribute

  // koi: they wander the pond until fed, then gather under the bridge
  const KOI = 14, koiGeo = geo([blob(1, 0.16, 0.12, 0.45, '#ffffff', 0, 0, 0, 1), paint(new THREE.ConeGeometry(0.16, 0.3, 4).rotateX(-Math.PI / 2).scale(0.25, 1, 1), '#ffffff', 0, 0, -0.55), paint(new THREE.ConeGeometry(0.08, 0.2, 3).rotateZ(Math.PI / 2).scale(1, 1, 0.3), '#ffffff', 0.14, -0.03, 0.1)])
  const koi = new THREE.InstancedMesh(koiGeo, new THREE.MeshLambertMaterial({ vertexColors: true }), KOI); koi.frustumCulled = false; group.add(koi)
  const KC = ['#ff7a2a', '#f4f0ea', '#d8342a', '#ffc23a', '#ff9a5a', '#2a2a2a', '#f4f0ea']
  for (let i = 0; i < KOI; i++) koi.setColorAt(i, new THREE.Color(KC[i % KC.length]))
  const kp = Array.from({ length: KOI }, (_, i) => ({ p: new THREE.Vector3(POND.x + (r() - 0.5) * 20, POND.y - 0.3, POND.z + (r() - 0.5) * 10), ph: r() * TAU, sp: 0.6 + r() * 0.6, a: 0.4 + r() * 0.45, yaw: 0, i }))
  const feed = new THREE.Vector3(BRIDGE.x + 1.8, POND.y - 0.08, (BRIDGE.z0 + BRIDGE.z1) / 2 + 2)
  const ripple = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false }))
  ripple.position.set(feed.x, POND.y + 0.03, feed.z); ripple.renderOrder = 3; group.add(ripple)
  let feedT = 0

  // the bell and the striker: they swing when you ring it
  let ringT = -1
  // wishes tied on the rack
  const KNOTS = 24, knots = new THREE.InstancedMesh(geo([box(0.06, 0.16, 0.04, '#ffffff', 0, -0.08, 0), blob(0.05, 1, 0.6, 1, '#f8f4ec', 0, 0, 0, 0)]), new THREE.MeshLambertMaterial({ vertexColors: true }), KNOTS)
  for (let i = 0; i < KNOTS; i++) knots.setMatrixAt(i, place(RACK.x - 1.05 + (i % 12) * 0.19, RY + (i < 12 ? 1.4 : 1.0), RACK.z, (i * 0.7) % 1, 1))
  knots.count = 3; knots.frustumCulled = false; group.add(knots)
  // matcha: a bowl appears on each table and steam rises from the kettle
  const bowls = new THREE.Mesh(geo([[TEA.x - 2, TEA.z + 1.6], [TEA.x + 2.5, TEA.z + 1.2]].flatMap(([x, z]) => [cyl(0.11, 0.07, 0.09, '#3a3a34', x - 0.15, TEA.y + 0.32, z + 0.1, 10), cyl(0.09, 0.09, 0.01, '#7aa83a', x - 0.15, TEA.y + 0.4, z + 0.1, 10)])), MAT)
  bowls.visible = false; group.add(bowls)
  const steam = glow('#ffffff', 0.8, 0); steam.position.set(TEA.x + 2.7, TEA.y + 1.2, TEA.z - TEA.d / 2 + 0.75); group.add(steam)
  let brewT = 0

  // paper lanterns released from the lookout: up and out over the village
  const LAN = 6
  const lanterns = new THREE.InstancedMesh(geo([cyl(0.28, 0.22, 0.6, '#ffdca8', 0, 0, 0, 8), cyl(0.22, 0.22, 0.03, '#8a5a36', 0, 0, 0, 8)]), new THREE.MeshBasicMaterial({ vertexColors: true }), LAN)
  lanterns.frustumCulled = false; group.add(lanterns)
  const lanGlow = dots(new Array(LAN * 3).fill(0), '#ffb35c', 2.2); group.add(lanGlow)
  const lan = Array.from({ length: LAN }, () => ({ t: -1, x: 0, y: 0, z: 0, s: 0 }))
  const hide = new THREE.Matrix4().makeScale(0, 0, 0)
  for (let i = 0; i < LAN; i++) lanterns.setMatrixAt(i, hide)
  let lanNext = 0, clock = 0

  const m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), sc = new THREE.Vector3()
  const actions: Record<string, (who: 'me' | 'pal') => string> = {
    bell: (who) => { ringT = 0; return who === 'me' ? 'A deep, slow note rolls out over the valley.' : 'The shrine bell rings out across the valley.' },
    offering: (who) => {
      if (knots.count < KNOTS) knots.count++
      return who === 'me' ? 'You tie a little paper wish to the rack. It flutters in the breeze.' : 'Your partner tied a wish at the shrine.'
    },
    lanterns: (who) => { if (litAt < 0) litAt = clock; return litAt === clock ? (who === 'me' ? 'One by one, the stone lanterns wake up.' : 'The stone lanterns are glowing along the avenue.') : 'The lanterns are already glowing, warm and steady.' },
    koi: (who) => { feedT = 15; return who === 'me' ? 'Orange and white and gold, they all come to say hello.' : 'Your partner is feeding the koi from the bridge.' },
    matcha: (who) => { brewT = 8; bowls.visible = true; return who === 'me' ? 'A few slow whisks, and two bowls of bright green tea.' : 'Your partner whisked matcha for you both.' },
    'sky-lantern': (who) => {
      const L = lan[lanNext]; lanNext = (lanNext + 1) % LAN
      L.t = 0; L.x = -9 + (who === 'me' ? 0.8 : -0.8); L.z = -132; L.y = H(-9, -132) + 1.6; L.s = clock
      return who === 'me' ? 'Your paper lantern lifts away over the blossom.' : 'A paper lantern rises from the shrine hill.'
    },
  }

  const update = (dt: number, t: number, me: THREE.Vector3, night: number) => {
    fuji.visible = Math.abs(me.x) < 340 && Math.abs(me.z) < 340
    clock = t
    wtex.offset.y = (t * 0.8) % 1
    ;(foam.material as THREE.MeshBasicMaterial).opacity = 0.42 + 0.1 * Math.sin(t * 3.3)
    SHOJI.emissiveIntensity = smoothstep(0.2, 0.8, night) * 0.75

    // lanterns: night lights them all; "light the lanterns" runs a wave of light out from the avenue
    const flick = 0.9 + 0.1 * Math.sin(t * 9)
    for (let i = 0; i < NL; i++) {
      const wave = litAt >= 0 ? smoothstep(0, 1.2, (t - litAt) - lampDist[i] / 14) : 0
      const k = Math.max(smoothstep(0.3, 0.8, night), wave) * flick * (0.95 + 0.05 * Math.sin(t * 5 + i))
      lampCol.setXYZ(i, lampBase.r * k, lampBase.g * k, lampBase.b * k)
    }
    lampCol.needsUpdate = true

    // petals drift down and sideways and wrap round you
    const wind = 0.5 + 0.3 * Math.sin(t * 0.13)
    for (let i = 0; i < NP; i++) {
      const fall = petalV[i * 2], ph = petalV[i * 2 + 1]
      let x = pp.getX(i) + (wind + Math.sin(t * 1.3 + ph) * 0.5) * dt, y = pp.getY(i) - fall * dt, z = pp.getZ(i) + Math.cos(t * 1.1 + ph) * 0.35 * dt
      if (x - me.x > BOX) x -= BOX * 2; else if (me.x - x > BOX) x += BOX * 2
      if (z - me.z > BOX) z -= BOX * 2; else if (me.z - z > BOX) z += BOX * 2
      if (y < me.y - 4) y += 24; else if (y > me.y + 22) y -= 24
      pp.setXYZ(i, x, y, z)
    }
    pp.needsUpdate = true

    // koi
    if (feedT > 0) feedT -= dt
    for (const f of kp) {
      const fed = feedT > 0
      const tx = fed ? feed.x + Math.cos(t * 1.4 + f.ph) * (0.5 + (f.i % 4) * 0.35) : POND.x + Math.cos(t * 0.11 * f.sp + f.ph) * POND.rx * f.a
      const tz = fed ? feed.z + Math.sin(t * 1.4 + f.ph) * (0.5 + (f.i % 4) * 0.3) : POND.z + Math.sin(t * 0.15 * f.sp + f.ph * 1.7) * POND.rz * f.a
      const ty = fed ? POND.y - 0.1 : POND.y - 0.28 - (f.i % 3) * 0.08
      const k = Math.min(1, dt * (fed ? 1.4 : 0.5)), dx = tx - f.p.x, dz = tz - f.p.z
      f.p.x += dx * k; f.p.z += dz * k; f.p.y += (ty - f.p.y) * k
      if (dx * dx + dz * dz > 1e-4) f.yaw = Math.atan2(dx, dz)
      m4.compose(f.p, qq.setFromEuler(e.set(0, f.yaw + Math.sin(t * 5 + f.ph) * 0.15, 0)), one); koi.setMatrixAt(f.i, m4)
    }
    koi.instanceMatrix.needsUpdate = true
    const rp = feedT > 0 ? ((15 - feedT) % 1.5) / 1.5 : 1
    ripple.scale.setScalar(0.3 + rp * 2.2); (ripple.material as THREE.MeshBasicMaterial).opacity = feedT > 0 ? 0.5 * (1 - rp) : 0

    // bell
    if (ringT >= 0) {
      ringT += dt
      const T = ringT // the striker draws back, swings into the bell and settles; the bell sways after the hit
      strikerPivot.rotation.z = T < 0.45 ? -0.45 * Math.sin((T / 0.45) * Math.PI / 2) : T < 0.65 ? -0.45 + 0.53 * ((T - 0.45) / 0.2) : 0.08 * Math.exp(-(T - 0.65) * 2.5) * Math.cos((T - 0.65) * 5)
      bellPivot.rotation.z = T > 0.65 ? 0.05 * Math.exp(-(T - 0.65) * 0.8) * Math.sin((T - 0.65) * 3.2) : 0
      if (ringT > 8) { ringT = -1; strikerPivot.rotation.z = 0; bellPivot.rotation.z = 0 }
    }
    // matcha steam
    if (brewT > 0) { brewT -= dt; const u = (t * 0.6) % 1; steam.position.y = TEA.y + 1.2 + u * 0.9; steam.material.opacity = 0.35 * (1 - u) * Math.min(1, brewT) }
    else steam.material.opacity = 0

    // paper lanterns
    const gp = lanGlow.geometry.attributes.position as THREE.BufferAttribute, gc = lanGlow.geometry.attributes.color as THREE.BufferAttribute
    for (let i = 0; i < LAN; i++) {
      const L = lan[i]
      if (L.t < 0) { gp.setXYZ(i, 0, -999, 0); continue }
      L.t += dt
      const age = L.t
      if (age > 75) { L.t = -1; lanterns.setMatrixAt(i, hide); gp.setXYZ(i, 0, -999, 0); continue }
      const fade = smoothstep(75, 60, age)
      v.set(L.x + Math.sin(age * 0.5 + L.s) * 1.2 + age * 0.15, L.y + age * 0.65, L.z + age * 0.55)
      m4.compose(v, qq.setFromEuler(e.set(Math.sin(age) * 0.08, age * 0.2, 0)), sc.set(fade, fade, fade)); lanterns.setMatrixAt(i, m4)
      gp.setXYZ(i, v.x, v.y, v.z); gc.setXYZ(i, fade, 0.7 * fade, 0.36 * fade)
    }
    lanterns.instanceMatrix.needsUpdate = true; gp.needsUpdate = true; gc.needsUpdate = true
  }
  return { group, solids, canopies, flowers, actions, update }
}
