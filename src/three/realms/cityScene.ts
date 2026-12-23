// Harbourlight City meshes (lazy chunk). Everything is seeded, so both partners see the same city. The street surface is
// its own flat meshes (road plane, pavement slabs, markings); the ground mesh only shows in the park, on the promenade, the
// verges, the hills and the sea floor. Facades share one window texture whose lit panes glow at night.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { seasonal, type Solid } from '../vegetation'
import type { RealmQuality, RealmScene } from './types'
import { CITY, G, LOT, HALF_X, NORTH, QUAY, PARK, POND, FOUNTAIN, PIER, MOLE, TOWER, STAIR, CAFE, MARKET, WHEEL, COURT, ALLEY, isRoad, inPark } from './city'
import { ground, water, paint, box, cyl, cone, gable, merged, instanced, place, wall, roomWalls, sign, glow, rng, rgb, lerpRGB, fbm, type RGB } from './kit'

type Geo = THREE.BufferGeometry
interface Bld { x0: number; z0: number; x1: number; z1: number; h: number; c: string }

const UP = new THREE.Vector3(0, 1, 0)
/** a round rod from A to B */
function rod(ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number, hex: string, seg = 6): Geo {
  const A = new THREE.Vector3(ax, ay, az), B = new THREE.Vector3(bx, by, bz), d = B.clone().sub(A), len = d.length()
  const g = new THREE.CylinderGeometry(r, r, len, seg)
  g.applyMatrix4(new THREE.Matrix4().compose(A.add(B).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()), new THREE.Vector3(1, 1, 1)))
  return paint(g, hex)
}
/** move parts built around the origin (front = +z) to x,y,z turned by yaw */
function local(parts: Geo[], x: number, y: number, z: number, yaw: number): Geo[] {
  const m = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z)
  for (const p of parts) p.applyMatrix4(m)
  return parts
}
const ball = (r: number, hex: string, x: number, y: number, z: number, detail = 0) => paint(new THREE.IcosahedronGeometry(r, detail), hex, x, y, z)
/** a park bench, the sitter facing +z */
const bench = (): Geo[] => [
  box(1.7, 0.07, 0.5, '#5f7d4b', 0, 0.42, 0), box(1.7, 0.36, 0.06, '#5f7d4b', 0, 0.58, -0.27),
  box(0.08, 0.45, 0.5, '#2c2c2c', -0.75, 0, 0), box(0.08, 0.45, 0.5, '#2c2c2c', 0.75, 0, 0), box(0.08, 0.5, 0.06, '#2c2c2c', -0.75, 0.45, -0.27), box(0.08, 0.5, 0.06, '#2c2c2c', 0.75, 0.45, -0.27),
]
/** a café table with two chairs, around the origin */
const tableSet = (top = '#f2e8d8'): Geo[] => [
  cyl(0.45, 0.45, 0.04, top, 0, 0.74, 0, 14), cyl(0.04, 0.04, 0.74, '#333', 0, 0, 0, 6), cyl(0.25, 0.25, 0.03, '#333', 0, 0, 0, 8),
  ...[-1, 1].flatMap((s) => [box(0.42, 0.05, 0.42, '#6b4a33', s * 0.75, 0.45, 0), box(0.05, 0.45, 0.42, '#6b4a33', s * 0.96, 0.5, 0), cyl(0.03, 0.03, 0.45, '#333', s * 0.75, 0, 0, 5)]),
]
/** café tables inside, and the pendant lamps over them and the counter (café-local) */
const TABLES = [[-4.5, 0.5], [4.5, 0.5], [-4.5, 3.6], [4.5, 3.6]] as const
const PENDANTS = [...TABLES, [0, -3.4]] as const
const PASTELS = ['#e8d5b5', '#d9b8a0', '#c9d6d3', '#e6c3b8', '#d4cdb0', '#b8c7d9', '#ead9c6', '#c2b4a3', '#e3c9a0', '#cfd8c0', '#d8bfae']

/** 256 px window tile (4 bays × 4 floors = 16 m × 12.8 m): the facade map and the night glow map */
function windowTextures(R: () => number) {
  const S = 256, c = document.createElement('canvas'), e = document.createElement('canvas'); c.width = c.height = e.width = e.height = S
  const x = c.getContext('2d')!, y = e.getContext('2d')!
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, S, S); y.fillStyle = '#000000'; y.fillRect(0, 0, S, S)
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const px = i * 64, py = j * 64
    x.fillStyle = '#ddd6cc'; x.fillRect(px, py + 56, 64, 5)
    x.fillStyle = '#857b6e'; x.fillRect(px + 13, py + 12, 38, 38)
    x.fillStyle = '#41556a'; x.fillRect(px + 16, py + 15, 32, 32)
    x.fillStyle = 'rgba(255,255,255,0.16)'; x.fillRect(px + 16, py + 15, 12, 32)
    x.fillStyle = '#857b6e'; x.fillRect(px + 31, py + 15, 2, 32)
    if (R() < 0.48) { y.fillStyle = R() < 0.5 ? '#ffc87a' : '#ffe1ae'; y.fillRect(px + 16, py + 15, 32, 32); y.fillStyle = '#000'; y.fillRect(px + 31, py + 15, 2, 32) }
  }
  const t = (cv: HTMLCanvasElement, srgb: boolean) => { const tx = new THREE.CanvasTexture(cv); tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.anisotropy = 4; if (srgb) tx.colorSpace = THREE.SRGBColorSpace; return tx }
  return { map: t(c, true), glow: t(e, true) }
}

/** the walls of many buildings as one textured geometry (u = bays of 4 m, v = floors of 3.2 m) */
function facades(list: Bld[], R: () => number): Geo {
  const P: number[] = [], N: number[] = [], U: number[] = [], C: number[] = [], col = new THREE.Color()
  // a quad from a to b (a is the left end seen from outside), y0..y1, facing (nx, nz)
  const quad = (ax: number, az: number, bx: number, bz: number, y0: number, y1: number, nx: number, nz: number, u0: number, u1: number, v1: number) => {
    const v = [[ax, y0, az, u0, 0], [bx, y0, bz, u1, 0], [bx, y1, bz, u1, v1], [ax, y0, az, u0, 0], [bx, y1, bz, u1, v1], [ax, y1, az, u0, v1]]
    for (const p of v) { P.push(p[0], p[1], p[2]); N.push(nx, 0, nz); U.push(p[3], p[4]); C.push(col.r, col.g, col.b) }
  }
  for (const b of list) {
    col.set(b.c)
    const y0 = LOT, y1 = LOT + b.h, v1 = Math.max(1, Math.round(b.h / 3.2)) / 4, uo = Math.floor(R() * 4) / 4
    const bays = (len: number) => Math.max(1, Math.round(len / 4)) / 4
    const wx = bays(b.x1 - b.x0), wz = bays(b.z1 - b.z0)
    quad(b.x0, b.z1, b.x1, b.z1, y0, y1, 0, 1, uo, uo + wx, v1)
    quad(b.x1, b.z0, b.x0, b.z0, y0, y1, 0, -1, uo, uo + wx, v1)
    quad(b.x1, b.z1, b.x1, b.z0, y0, y1, 1, 0, uo, uo + wz, v1)
    quad(b.x0, b.z0, b.x0, b.z1, y0, y1, -1, 0, uo, uo + wz, v1)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3))
  g.computeBoundingSphere()
  return g
}

/** the mural for the hidden alley: sea, sun, a little boat, birds and hearts */
function muralTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const x = c.getContext('2d')!
  const sky = x.createLinearGradient(0, 0, 0, 160); sky.addColorStop(0, '#f6b7a0'); sky.addColorStop(1, '#fde3b0'); x.fillStyle = sky; x.fillRect(0, 0, 512, 256)
  x.fillStyle = '#ffd27a'; x.beginPath(); x.arc(360, 120, 46, 0, Math.PI * 2); x.fill()
  for (let i = 0; i < 6; i++) {
    x.fillStyle = ['#3f8fb0', '#4aa0bd', '#5bb0c6', '#2f7d9e', '#6cc0cf', '#2a6f8f'][i]
    x.beginPath(); x.moveTo(0, 256)
    for (let u = 0; u <= 512; u += 8) x.lineTo(u, 150 + i * 18 + 8 * Math.sin(u * 0.03 + i * 1.7))
    x.lineTo(512, 256); x.closePath(); x.fill()
  }
  x.fillStyle = '#f3efe6'; x.beginPath(); x.moveTo(130, 158); x.lineTo(200, 158); x.lineTo(188, 172); x.lineTo(142, 172); x.closePath(); x.fill()
  x.fillStyle = '#e46f5a'; x.beginPath(); x.moveTo(165, 156); x.lineTo(165, 104); x.lineTo(196, 150); x.closePath(); x.fill()
  x.strokeStyle = '#5a4a46'; x.lineWidth = 3
  for (const [bx, by] of [[90, 60], [120, 44], [250, 70], [280, 52]]) { x.beginPath(); x.moveTo(bx - 10, by); x.quadraticCurveTo(bx - 5, by - 7, bx, by); x.quadraticCurveTo(bx + 5, by - 7, bx + 10, by); x.stroke() }
  x.fillStyle = '#e8505b'
  for (const [hx, hy, s] of [[440, 40, 14], [470, 70, 9], [60, 110, 10]]) { x.beginPath(); x.moveTo(hx, hy + s); x.bezierCurveTo(hx - s * 1.6, hy - s * 0.2, hx - s * 0.5, hy - s * 1.3, hx, hy - s * 0.4); x.bezierCurveTo(hx + s * 0.5, hy - s * 1.3, hx + s * 1.6, hy - s * 0.2, hx, hy + s); x.fill() }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4
  return t
}

export function build(q: RealmQuality): RealmScene {
  const R = rng(51077)
  const group = new THREE.Group(), solids: Solid[] = [], flowers: THREE.Vector3[] = []
  const stat: Geo[] = [], small: Geo[] = [], marks: Geo[] = [], glass: Geo[] = []
  const blds: Bld[] = []
  const tk = Math.max(0.4, q.trees)
  const y0 = (x: number, z: number) => CITY.height(x, z)

  /** a solid rectangle as collider circles just inside its edges */
  const rectSolid = (x0: number, z0: number, x1: number, z1: number, r = 1.2) => {
    const i = r * 0.85, a = x0 + i, b = x1 - i, c = z0 + i, d = z1 - i, st = r * 1.35
    solids.push(...wall(a, c, b, c, r, st), ...wall(a, d, b, d, r, st), ...wall(a, c, a, d, r, st), ...wall(b, c, b, d, r, st))
  }
  const addBld = (x0: number, z0: number, x1: number, z1: number, floors: number, c = PASTELS[Math.floor(R() * PASTELS.length)], solid = true) => {
    const h = floors * 3.2 + 0.6
    blds.push({ x0, z0, x1, z1, h, c })
    if (solid) rectSolid(x0, z0, x1, z1)
    // roof, parapet and a few rooftop units
    const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, top = LOT + h
    stat.push(box(w, 0.25, d, '#8d877e', cx, top - 0.25, cz), box(w, 0.5, 0.3, '#b9b1a5', cx, top, z0 + 0.15), box(w, 0.5, 0.3, '#b9b1a5', cx, top, z1 - 0.15), box(0.3, 0.5, d, '#b9b1a5', x0 + 0.15, top, cz), box(0.3, 0.5, d, '#b9b1a5', x1 - 0.15, top, cz))
    if (R() < 0.6) small.push(box(1.6, 1.0, 1.2, '#9fa3a6', cx + (R() - 0.5) * w * 0.5, top, cz + (R() - 0.5) * d * 0.5))
    if (R() < 0.3) small.push(cyl(1.0, 1.0, 1.8, '#7b5a42', cx + (R() - 0.5) * w * 0.4, top + 1.2, cz + (R() - 0.5) * d * 0.4, 10), cone(1.15, 0.7, '#5a4232', cx, top + 3.0, cz, 10))
    return blds[blds.length - 1]
  }

  // ---------- ground, roads, pavements ----------
  const parkIn = (x: number, z: number) => x > PARK.x0 + 2.5 && x < PARK.x1 - 2.5 && z > PARK.z0 + 2.5 && z < PARK.z1 - 2.5
  const under = (x: number, z: number) => ((Math.abs(x) <= 123 && z >= -103 && z <= 63 && !parkIn(x, z)) || isRoad(x, z))
  const C = { grass: rgb('#6b9a4b'), grass2: rgb('#86b05a'), path: rgb('#d8c9a3'), pave: rgb('#d9cdb7'), pave2: rgb('#c7b9a2'), asph: rgb('#55585e'), sand: rgb('#a39a78'), deep: rgb('#4f6b66'), rock: rgb('#8b8576'), hill: rgb('#5d8a42'), hill2: rgb('#73994b'), mud: rgb('#5b6b42') }
  const parkPath = (x: number, z: number) => { const f = Math.hypot(x - FOUNTAIN.x, z - FOUNTAIN.z); return Math.abs(x) < 1.8 || Math.abs(z - FOUNTAIN.z) < 1.8 || Math.abs(f - 15) < 1.8 || f < 8 }
  const groundCol = (x: number, z: number, h: number): RGB => {
    if (z > QUAY + 0.3 && h < 1) return lerpRGB(C.sand, C.deep, Math.min(1, -h / 6))
    if (Math.abs(x) <= HALF_X && z >= NORTH && z <= QUAY) {
      if (inPark(x, z)) {
        if (Math.hypot(x - POND.x, z - POND.z) < POND.r + 1) return C.mud
        if (parkPath(x, z)) return C.path
        return lerpRGB(C.grass, C.grass2, fbm(x * 0.08, z * 0.08, 2))
      }
      if (z > 63) return (Math.floor(x / 4) + Math.floor(z / 4)) % 2 ? C.pave : C.pave2
      if (under(x, z)) return C.asph
      return lerpRGB(C.grass, C.grass2, fbm(x * 0.08, z * 0.08, 2))
    }
    const s = Math.hypot(y0(x + 1, z) - y0(x - 1, z), y0(x, z + 1) - y0(x, z - 1)) / 2
    return lerpRGB(lerpRGB(C.hill, C.hill2, fbm(x * 0.03, z * 0.03, 2)), C.rock, Math.min(1, Math.max(0, (s - 0.9) * 1.5)))
  }
  group.add(ground({ height: (x, z) => (under(x, z) ? G - 0.3 : y0(x, z)), water: CITY.water }, groundCol, q.mobile ? 200 : 240))
  const road = new THREE.Mesh(new THREE.PlaneGeometry(2 * HALF_X, 166).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#55585e' }))
  road.position.set(0, G, -20); road.receiveShadow = true; group.add(road)
  group.add(water(0, 0, QUAY + 166, { w: 900, d: 332 }, '#3a8bab', 0.86))
  group.add(water(POND.y, POND.x, POND.z, { r: POND.r + 0.4 }, '#4f8f8a', 0.85))

  const slabTop = LOT + 0.03, slab = (w: number, d: number, x: number, z: number, hex = '#d6cab4') => stat.push(box(w, slabTop - (G - 0.3), d, hex, x, G - 0.3, z))
  // park ring path, verge kerbs, promenade kerb
  slab(74, 2.5, 0, PARK.z0 + 1.25); slab(74, 2.5, 0, PARK.z1 - 1.25); slab(2.5, 69, PARK.x0 + 1.25, 20); slab(2.5, 69, PARK.x1 - 1.25, 20)
  for (const s of [-1, 1]) { slab(2.2, 162.2, s * 124.1, -24.1); slab(15, 2.2, s * 130.5, 55.9) }
  slab(250.4, 2.2, 0, -104.1); slab(2 * HALF_X, 2.2, 0, 64.1)

  // markings: lane dashes and zebra crossings (flat, no shadows)
  const mark = (w: number, d: number, x: number, z: number, hex = '#efece4') => marks.push(paint(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), hex, x, G + 0.015, z))
  for (let k = -3; k <= 3; k++) for (let z = -97; z <= 57; z += 5) {
    const m = Math.abs(((z + 100) % 40 + 40) % 40 - 20) // distance to the middle of the block
    if (m < 14 && isRoad(k * 40, z)) mark(0.15, 2.2, k * 40, z, '#e9d27a')
  }
  for (let mz = 0; mz <= 4; mz++) for (let x = -135; x <= 135; x += 5) {
    const zz = -100 + mz * 40, m = Math.abs((((x % 40) + 40) % 40) - 20)
    if (m < 14 && isRoad(x, zz)) mark(2.2, 0.15, x, zz, '#e9d27a')
  }
  for (let k = -3; k <= 3; k++) for (let mz = 0; mz <= 4; mz++) {
    const cx = k * 40, cz = -100 + mz * 40
    if (!isRoad(cx, cz)) continue
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (!isRoad(cx + dx * 8, cz + dz * 8)) continue
      const ox = cx + dx * 5.2, oz = cz + dz * 5.2
      for (let i = -2.5; i <= 2.5; i += 1) { if (dx) mark(2.2, 0.5, ox, oz + i); else mark(0.5, 2.2, ox + i, oz) }
    }
  }

  // ---------- blocks ----------
  const special = (bx: number, bz: number) => `${bx},${bz}`
  for (const bx of [-100, -60, -20, 20, 60, 100]) for (const bz of [-80, -40, 0, 40]) {
    if (Math.abs(bx) === 20 && (bz === 0 || bz === 40)) continue
    slab(34, 34, bx, bz)
    const x0 = bx - 15, x1 = bx + 15, z0 = bz - 15, z1 = bz + 15
    switch (special(bx, bz)) {
      case '-60,40': // café corner
        addBld(x0, z0, -62, z1, 5); addBld(-62, z0, x1, 33, 4); addBld(-62, 47, x1, z1, 6); continue
      case '60,40': // the market
        addBld(62, z0, x1, z1, 5); addBld(x0, z0, 62, 33, 6); addBld(x0, 47, 62, z1, 4); continue
      case '100,0': // the rooftop-garden house (its walls are part of the land) and a little plaza
        blds.push({ x0: TOWER.x0, z0: TOWER.z0, x1: TOWER.x1, z1: TOWER.z1, h: TOWER.y - LOT, c: '#e7c9a6' }); continue
      case '-100,-40': // the hidden courtyard, ringed by houses, reached by the mural alley
        addBld(x0, ALLEY.z0, ALLEY.x0, z1, 4); addBld(ALLEY.x1, ALLEY.z0, x1, z1, 5)
        addBld(x0, z0, COURT.x0, COURT.z1, 6); addBld(COURT.x1, z0, x1, COURT.z1, 5); addBld(COURT.x0, z0, COURT.x1, COURT.z0, 4); continue
      case '20,-40': case '-20,-40': // shopfronts facing the park
        addBld(x0, z0, x1, -37, 6); addBld(x0, -37, bx - 8, z1, 4); addBld(bx + 8, -37, x1, z1, 5); addBld(bx - 8, -37, bx + 8, z1, 3, bx > 0 ? '#e9d6c4' : '#cdd6c6'); continue
    }
    // an ordinary block: four terraced houses of different heights, one solid footprint
    const sx = bx + (R() - 0.5) * 8, sz = bz + (R() - 0.5) * 8
    addBld(x0, z0, sx, sz, 3 + Math.floor(R() * 5), undefined, false); addBld(sx, z0, x1, sz, 3 + Math.floor(R() * 5), undefined, false)
    addBld(x0, sz, sx, z1, 3 + Math.floor(R() * 5), undefined, false); addBld(sx, sz, x1, z1, 3 + Math.floor(R() * 5), undefined, false)
    rectSolid(x0, z0, x1, z1, 2.5)
  }

  // ---------- facades with lit windows ----------
  const wt = windowTextures(R)
  const winMat = new THREE.MeshLambertMaterial({ vertexColors: true, map: wt.map, emissiveMap: wt.glow, emissive: new THREE.Color('#ffd49a'), emissiveIntensity: 0 })
  const fac = new THREE.Mesh(facades(blds, R), winMat); fac.castShadow = true; fac.receiveShadow = true; group.add(fac)
  // the tower roof garden
  {
    const top = TOWER.y, cx = (TOWER.x0 + TOWER.x1) / 2, cz = (TOWER.z0 + TOWER.z1) / 2
    stat.push(box(20, 0.3, 20, '#a89f92', cx, top - 0.28, cz))
    stat.push(box(20, 0.9, 0.3, '#d9c3a6', cx, top, TOWER.z1 - 0.15), box(20, 0.9, 0.3, '#d9c3a6', cx, top, TOWER.z0 + 0.15), box(0.3, 0.9, 20, '#d9c3a6', TOWER.x1 - 0.15, top, cz), box(0.3, 0.9, 12, '#d9c3a6', TOWER.x0 + 0.15, top, 2))
    for (const [px, pz, w, d] of [[96, -9, 3, 3], [108, -9, 3, 3], [110, 0, 2, 6], [96, 4, 3, 3], [102, -9, 4, 2]] as const) {
      solids.push({ x: px, z: pz, r: Math.min(w, d) / 2 + 0.1 })
      stat.push(box(w, 0.6, d, '#8a6d55', px, top, pz), box(w - 0.2, 0.05, d - 0.2, '#4a3a2c', px, top + 0.6, pz))
      for (let i = 0; i < 10; i++) small.push(ball(0.16, ['#e8667a', '#f4c04e', '#b98ad8', '#ffffff', '#f08a4b'][i % 5], px + (R() - 0.5) * (w - 0.5), top + 0.8, pz + (R() - 0.5) * (d - 0.5)))
      flowers.push(new THREE.Vector3(px, top + 1, pz))
    }
    // pergola over the bench
    for (const [px, pz] of [[101, 3.5], [107, 3.5], [101, 7.2], [107, 7.2]]) stat.push(box(0.15, 2.6, 0.15, '#7a5a40', px, top, pz))
    for (let i = 0; i < 6; i++) stat.push(box(6.4, 0.1, 0.12, '#7a5a40', 104, top + 2.6, 3.5 + i * 0.74))
    stat.push(...local(bench(), 104, top, 5.5 - 0.15, 0))
    // the outdoor stair: solid steps up the west side, a landing, a railing
    const n = 36, run = (STAIR.zBot - STAIR.zTop) / n
    for (let i = 0; i < n; i++) {
      const zc = STAIR.zBot - (i + 0.5) * run, tread = LOT + 10 * ((i + 0.5) / n)
      stat.push(box(STAIR.x1 - STAIR.x0, tread - LOT, run, i % 2 ? '#bfae98' : '#c7b7a1', (STAIR.x0 + STAIR.x1) / 2, LOT, zc))
    }
    stat.push(box(STAIR.x1 - STAIR.x0, top - LOT, STAIR.zTop - TOWER.z0, '#bfae98', (STAIR.x0 + STAIR.x1) / 2, LOT, (STAIR.zTop + TOWER.z0) / 2))
    small.push(rod(STAIR.x0 + 0.1, LOT + 1.0, STAIR.zBot, STAIR.x0 + 0.1, top + 1.0, STAIR.zTop, 0.05, '#2f3a33'), rod(STAIR.x0 + 0.1, top + 1.0, STAIR.zTop, STAIR.x0 + 0.1, top + 1.0, TOWER.z0, 0.05, '#2f3a33'))
    for (let i = 0; i <= 8; i++) { const z = STAIR.zBot - i * (STAIR.zBot - STAIR.zTop) / 8, y = LOT + 10 * (i / 8); small.push(box(0.06, 1.0, 0.06, '#2f3a33', STAIR.x0 + 0.1, y, z)) }
  }

  // ---------- the café (enterable) ----------
  const cafeRoof: Geo[] = [], cafe: Geo[] = []
  {
    const hw = CAFE.w / 2, hd = CAFE.d / 2, H = 4
    cafe.push(box(CAFE.w, 0.05, CAFE.d, '#a77b55', 0, 0, 0))
    cafe.push(box(CAFE.w, H, 0.3, '#efe2cc', 0, 0, -hd + 0.15), box(0.3, H, CAFE.d, '#efe2cc', -hw + 0.15, 0, 0), box(0.3, H, CAFE.d, '#efe2cc', hw - 0.15, 0, 0))
    for (const s of [-1, 1]) {
      const a = 0.8, b = hw, w = b - a, cx = s * (a + b) / 2
      cafe.push(box(w, 0.9, 0.3, '#3f5a4a', cx, 0, hd - 0.15), box(w, H - 2.6, 0.3, '#3f5a4a', cx, 2.6, hd - 0.15), box(0.2, 1.7, 0.3, '#3f5a4a', s * a, 0.9, hd - 0.15), box(0.2, 1.7, 0.3, '#3f5a4a', s * (hw - 0.1), 0.9, hd - 0.15))
      glass.push(box(w, 1.7, 0.05, '#cfe3ea', cx, 0.9, hd - 0.15))
    }
    cafe.push(box(1.6, H - 2.4, 0.3, '#3f5a4a', 0, 2.4, hd - 0.15))
    // awning stripes
    for (let i = 0; i < 14; i++) cafeRoof.push(paint(new THREE.BoxGeometry(1, 0.06, 1.6).rotateX(0.35), i % 2 ? '#f3ede2' : '#2f6b57', -hw + 0.5 + i, 2.95, hd + 0.75))
    cafeRoof.push(box(CAFE.w + 0.6, 0.35, CAFE.d + 0.6, '#5a4d43', 0, H, 0))
    // counter, espresso machine, pastry case, shelves
    cafe.push(box(8, 1.05, 0.8, '#7a5236', 0, 0, -3.4), box(8.2, 0.06, 0.9, '#e9e1d4', 0, 1.05, -3.4))
    cafe.push(box(9, 0.9, 0.6, '#7a5236', 0, 0, -5.5), box(9.2, 0.05, 0.65, '#e9e1d4', 0, 0.9, -5.5))
    cafe.push(box(1.2, 0.55, 0.5, '#c9ccd0', -1.2, 0.95, -5.5), box(1.2, 0.08, 0.52, '#9ea3a8', -1.2, 1.5, -5.5), cyl(0.06, 0.06, 0.15, '#3a3a3a', -1.5, 0.85, -5.18), cyl(0.06, 0.06, 0.15, '#3a3a3a', -0.9, 0.85, -5.18))
    cafe.push(box(0.3, 0.5, 0.3, '#2e2e2e', 0.2, 0.95, -5.5), cone(0.14, 0.2, '#3a3a3a', 0.2, 1.45, -5.5, 8))
    for (let i = 0; i < 4; i++) cafe.push(cyl(0.05, 0.04, 0.09, '#f4f1ea', -1.6 + i * 0.25, 1.58, -5.5, 8))
    glass.push(box(1.6, 0.45, 0.6, '#dfeef0', 2.2, 1.11, -3.4))
    for (let i = 0; i < 8; i++) cafe.push(ball(0.08, ['#d9a05b', '#b8743a', '#f0d29a', '#e48f9a'][i % 4], 1.6 + (i % 4) * 0.4, 1.2, -3.3 + Math.floor(i / 4) * 0.2))
    for (let r = 0; r < 3; r++) {
      cafe.push(box(5, 0.05, 0.3, '#7a5236', 2.5, 1.8 + r * 0.45, -5.8))
      for (let i = 0; i < 8; i++) cafe.push(cyl(0.09, 0.09, 0.28, ['#c98f5b', '#9fb88a', '#e6c27a', '#b07b9c'][(i + r) % 4], 0.5 + i * 0.55, 1.85 + r * 0.45, -5.78, 8))
    }
    // tables inside and on the terrace
    for (const [tx, tz] of TABLES) cafe.push(...local(tableSet(), tx, 0, tz, 0))
    for (const [tx, tz] of [[-3, 9.4], [3, 10.0]]) cafe.push(...local(tableSet('#2f6b57'), tx, 0, tz, Math.PI / 2))
    cafe.push(cyl(0.03, 0.03, 2.2, '#333', 3, 0, 10.0, 6), cone(1.4, 0.6, '#f3ede2', 3, 2.1, 10.0, 12))
    // pendant lamps
    for (const [lx, lz] of PENDANTS) cafe.push(cyl(0.01, 0.01, 1.2, '#222', lx, 2.8, lz, 4))
  }
  local(cafe, CAFE.x, LOT, CAFE.z, CAFE.yaw); local(cafeRoof, CAFE.x, LOT, CAFE.z, CAFE.yaw)
  solids.push(...roomWalls(CAFE.x, CAFE.z, CAFE.yaw, CAFE.w, CAFE.d, 1.6))
  { const c = Math.cos(CAFE.yaw), s = Math.sin(CAFE.yaw), W = (lx: number, lz: number) => [CAFE.x + lx * c + lz * s, CAFE.z - lx * s + lz * c]
    for (const [lx, lz] of [[0, -3.4], [2.4, -3.4], [-2.4, -3.4]]) { const [x, z] = W(lx, lz); solids.push({ x, z, r: 0.6 }) }
    for (const [lx, lz] of TABLES) { const [x, z] = W(lx, lz); solids.push({ x, z, r: 0.9 }) } }

  // ---------- the market (enterable) ----------
  const marketRoof: Geo[] = [], market: Geo[] = []
  const bag = new THREE.Group()
  {
    const hw = MARKET.w / 2, hd = MARKET.d / 2, H = 4.2
    market.push(box(MARKET.w, 0.05, MARKET.d, '#cbbca3', 0, 0, 0))
    market.push(box(MARKET.w, H, 0.3, '#f1ebe0', 0, 0, -hd + 0.15), box(0.3, H, MARKET.d, '#f1ebe0', -hw + 0.15, 0, 0), box(0.3, H, MARKET.d, '#f1ebe0', hw - 0.15, 0, 0))
    for (const s of [-1, 1]) {
      const a = 0.8, b = hw, w = b - a, cx = s * (a + b) / 2
      market.push(box(w, 0.8, 0.3, '#7d3b33', cx, 0, hd - 0.15), box(w, H - 2.6, 0.3, '#7d3b33', cx, 2.6, hd - 0.15))
      glass.push(box(w, 1.8, 0.05, '#cfe3ea', cx, 0.8, hd - 0.15))
    }
    market.push(box(1.6, H - 2.4, 0.3, '#7d3b33', 0, 2.4, hd - 0.15))
    for (let i = 0; i < 14; i++) marketRoof.push(paint(new THREE.BoxGeometry(1, 0.06, 1.6).rotateX(0.35), i % 2 ? '#f3ede2' : '#b5483e', -hw + 0.5 + i, 3.0, hd + 0.75))
    marketRoof.push(box(MARKET.w + 0.6, 0.35, MARKET.d + 0.6, '#5e554c', 0, H, 0))
    const PRODUCE = ['#d8443a', '#f29a2e', '#f2d14b', '#7fb04a', '#4f8a3a', '#8e4b8a', '#e86f6f', '#c9d35a']
    const crate = (x: number, y: number, z: number, ry: number) => {
      market.push(...local([box(0.6, 0.28, 0.45, '#b48a5c', 0, 0, 0)], x, y, z, ry))
      const c = PRODUCE[Math.floor(R() * PRODUCE.length)]
      for (let i = 0; i < 6; i++) market.push(ball(0.085, c, x + (i % 3 - 1) * 0.17, y + 0.32, z + (Math.floor(i / 3) - 0.5) * 0.17))
    }
    // tiered shelves along the back and the sides, and an island in the middle
    for (let t = 0; t < 3; t++) {
      market.push(box(12, 0.06, 0.7, '#8b6a4a', 0, 0.35 + t * 0.55, -5.4 + t * 0.12))
      for (let i = 0; i < 16; i++) crate(-5.6 + i * 0.75, 0.41 + t * 0.55, -5.4 + t * 0.12, 0)
    }
    for (const s of [-1, 1]) for (let t = 0; t < 2; t++) {
      market.push(box(0.7, 0.06, 6, '#8b6a4a', s * 6.2, 0.4 + t * 0.6, -0.5))
      for (let i = 0; i < 8; i++) crate(s * 6.2, 0.46 + t * 0.6, -3.3 + i * 0.75, Math.PI / 2)
    }
    market.push(box(4, 0.7, 1.6, '#8b6a4a', -1.5, 0, -0.5))
    for (let i = 0; i < 10; i++) crate(-3.1 + (i % 5) * 0.75, 0.7, -0.9 + Math.floor(i / 5) * 0.8, 0)
    // the till, by the door
    market.push(box(1.0, 0.95, 2.2, '#5a4433', 4.6, 0, 3), box(1.1, 0.05, 2.3, '#e2d8c6', 4.6, 0.95, 3), box(0.45, 0.3, 0.4, '#3a3a3a', 4.6, 1.0, 2.5), box(0.4, 0.2, 0.05, '#7fe0a0', 4.6, 1.3, 2.35))
    for (let i = 0; i < 4; i++) market.push(cyl(0.18, 0.15, 0.4, '#d9c39a', 4.3, 1.0, 3.6 + (i % 2) * 0.01, 8))
    // the stall outside
    market.push(box(3.6, 0.8, 1.2, '#8b6a4a', 0, 0, 8.6), cyl(0.04, 0.04, 2.4, '#333', -1.7, 0, 8.6, 5), cyl(0.04, 0.04, 2.4, '#333', 1.7, 0, 8.6, 5))
    for (let i = 0; i < 8; i++) crate(-1.3 + (i % 4) * 0.85, 0.8, 8.35 + Math.floor(i / 4) * 0.5, 0)
    for (let i = 0; i < 6; i++) marketRoof.push(paint(new THREE.BoxGeometry(0.66, 0.05, 1.8).rotateX(0.25), i % 2 ? '#f3ede2' : '#b5483e', -1.65 + i * 0.66, 2.35, 8.6))
    // a paper bag of fruit that appears on the till when someone buys
    const bg = merged([cyl(0.16, 0.14, 0.32, '#c9a87a', 0, 0, 0, 10), ball(0.08, '#d8443a', 0.05, 0.34, 0), ball(0.08, '#f29a2e', -0.06, 0.33, 0.04), ball(0.07, '#7fb04a', 0, 0.36, -0.06)], undefined, false)
    bag.add(bg); bag.visible = false
    const c = Math.cos(MARKET.yaw), s = Math.sin(MARKET.yaw)
    bag.position.set(MARKET.x + 4.6 * c + 3.6 * s, LOT + 1.0, MARKET.z - 4.6 * s + 3.6 * c)
    group.add(bag)
  }
  local(market, MARKET.x, LOT, MARKET.z, MARKET.yaw); local(marketRoof, MARKET.x, LOT, MARKET.z, MARKET.yaw)
  solids.push(...roomWalls(MARKET.x, MARKET.z, MARKET.yaw, MARKET.w, MARKET.d, 1.6))
  { const c = Math.cos(MARKET.yaw), s = Math.sin(MARKET.yaw), W = (lx: number, lz: number) => [MARKET.x + lx * c + lz * s, MARKET.z - lx * s + lz * c]
    for (const [lx, lz] of [[-2.5, -0.5], [-0.5, -0.5], [4.6, 2.4], [4.6, 3.6], [-1.2, 8.6], [1.2, 8.6]]) { const [x, z] = W(lx, lz); solids.push({ x, z, r: 0.75 }) } }

  // ---------- shopfronts: Petal & Pine (flowers) and Tidewater Books ----------
  const signs: THREE.Mesh[] = []
  const putSign = (m: THREE.Mesh, x: number, y: number, z: number, ry: number) => { m.position.set(x, y, z); m.rotation.y = ry; signs.push(m) }
  {
    const ff = -25 + 0.02
    for (const bx of [20, -20]) {
      glass.push(box(10, 2.2, 0.05, '#cfe3ea', bx, LOT + 0.6, ff + 0.05))
      stat.push(box(16, 0.6, 0.3, '#4c3a2c', bx, LOT, ff + 0.1), box(16, 0.5, 0.3, '#4c3a2c', bx, LOT + 2.8, ff + 0.1))
      for (let i = 0; i < 10; i++) stat.push(paint(new THREE.BoxGeometry(1, 0.06, 1.4).rotateX(0.35), i % 2 ? '#f6efe2' : bx > 0 ? '#c75b7a' : '#3f5f8a', bx - 4.5 + i, LOT + 3.3, ff + 0.7))
    }
    // flower buckets on the pavement
    const FL = ['#e8667a', '#f4c04e', '#b98ad8', '#ffffff', '#f08a4b', '#e23d4f', '#f7a8c4']
    for (let i = 0; i < 9; i++) {
      const x = 14.5 + i * 1.3, z = -24.1
      stat.push(cyl(0.22, 0.18, 0.4, '#9aa4a8', x, LOT, z, 8))
      for (let j = 0; j < 7; j++) small.push(ball(0.12, FL[(i + j) % FL.length], x + (R() - 0.5) * 0.35, LOT + 0.55 + R() * 0.25, z + (R() - 0.5) * 0.3))
      flowers.push(new THREE.Vector3(x, LOT + 0.8, z))
    }
    // the bookshop window: book spines and a sleeping cat
    for (let i = 0; i < 26; i++) small.push(box(0.12 + R() * 0.08, 0.35 + R() * 0.2, 0.3, ['#7a3b3b', '#365a7a', '#c9a35a', '#3f6b4a', '#8a5a8a', '#e0d6c2'][i % 6], -24.5 + i * 0.35, LOT + 0.6, -25.4))
    small.push(paint(new THREE.SphereGeometry(0.28, 10, 8).scale(1.4, 0.75, 1), '#e39a52', -20, LOT + 1.15, -25.35), ball(0.15, '#e39a52', -19.62, LOT + 1.26, -25.3, 1), cone(0.05, 0.1, '#e39a52', -19.55, LOT + 1.36, -25.3, 4), cone(0.05, 0.1, '#e39a52', -19.7, LOT + 1.36, -25.32, 4))
    putSign(sign('Petal & Pine', 6, 0.9, '#f6efe2', '#8a3552'), 20, LOT + 3.9, ff + 0.2, 0)
    putSign(sign('Tidewater Books', 6, 0.9, '#2f4a6a', '#f6efe2'), -20, LOT + 3.9, ff + 0.2, 0)
    putSign(sign('Little Lantern Café', 6, 0.9, '#2f6b57', '#f6efe2'), CAFE.x + CAFE.d / 2 + 0.2, LOT + 3.5, CAFE.z, Math.PI / 2)
    putSign(sign('Harbour Greens', 6, 0.9, '#f3ede2', '#b5483e'), MARKET.x - MARKET.d / 2 - 0.2, LOT + 3.6, MARKET.z, -Math.PI / 2)
    const menu = sign('Coffee  ·  Tea  ·  Cocoa', 3, 0.8, '#2b2b2b', '#f3ede2', '500 64px Lora, Georgia, serif')
    putSign(menu, CAFE.x - CAFE.d / 2 + 0.33, LOT + 2.9, CAFE.z - 2, Math.PI / 2)
    for (const m of signs) group.add(m)
  }

  // ---------- the mural alley and the secret courtyard ----------
  {
    const tex = muralTexture(), len = ALLEY.z1 - ALLEY.z0
    const a = new THREE.PlaneGeometry(len, 4.2).rotateY(Math.PI / 2).translate(ALLEY.x0 + 0.03, LOT + 2.5, (ALLEY.z0 + ALLEY.z1) / 2)
    const b = new THREE.PlaneGeometry(len, 4.2).rotateY(-Math.PI / 2).translate(ALLEY.x1 - 0.03, LOT + 2.5, (ALLEY.z0 + ALLEY.z1) / 2)
    const mural = new THREE.Mesh(mergeGeometries([a, b])!, new THREE.MeshLambertMaterial({ map: tex })); mural.receiveShadow = true; group.add(mural)
    // a lawn, beds, a birdbath and the bench
    const cx = (COURT.x0 + COURT.x1) / 2, cz = (COURT.z0 + COURT.z1) / 2
    stat.push(box(9, 0.06, 7, '#6f9f4e', cx, slabTop, cz + 1))
    for (const [bx, bz, w, d] of [[COURT.x0 + 1, cz, 1.4, 12], [COURT.x1 - 1, cz, 1.4, 12], [cx, COURT.z1 - 1, 6, 1.4]] as const) {
      stat.push(box(w, 0.35, d, '#7a6250', bx, slabTop, bz))
      for (let i = 0; i < w * d * 3; i++) small.push(ball(0.13, ['#e8667a', '#f4c04e', '#b98ad8', '#ffffff', '#7aa7e0'][i % 5], bx + (R() - 0.5) * (w - 0.3), slabTop + 0.5, bz + (R() - 0.5) * (d - 0.3)))
      flowers.push(new THREE.Vector3(bx, slabTop + 0.6, bz))
    }
    stat.push(cyl(0.18, 0.25, 0.8, '#c7c0b4', cx, slabTop, cz + 1), cyl(0.6, 0.4, 0.15, '#c7c0b4', cx, slabTop + 0.8, cz + 1))
    stat.push(...local(bench(), -100, slabTop, -45 - 0.1, 0))
    solids.push({ x: cx, z: cz + 1, r: 0.5 })
  }

  // ---------- the park: fountain, pond, benches, library ----------
  const jets = new THREE.Group()
  {
    const fy = LOT
    stat.push(cyl(FOUNTAIN.r, FOUNTAIN.r + 0.2, 0.55, '#cfc6b6', FOUNTAIN.x, fy, FOUNTAIN.z, 32), cyl(0.5, 0.7, 1.6, '#cfc6b6', FOUNTAIN.x, fy, FOUNTAIN.z, 12), cyl(1.4, 0.6, 0.35, '#cfc6b6', FOUNTAIN.x, fy + 1.6, FOUNTAIN.z, 16))
    const fw = water(fy + 0.45, FOUNTAIN.x, FOUNTAIN.z, { r: FOUNTAIN.r - 0.25 }, '#6fb3c4', 0.8); group.add(fw)
    solids.push({ x: FOUNTAIN.x, z: FOUNTAIN.z, r: FOUNTAIN.r + 0.1 })
    const jg: Geo[] = [paint(new THREE.ConeGeometry(0.16, 1.6, 8, 1, true).translate(0, 0.8, 0), '#e8f6fb')]
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; jg.push(paint(new THREE.ConeGeometry(0.08, 1.0, 6, 1, true).translate(0, 0.5, 0).rotateX(0.35).rotateY(a), '#e8f6fb', Math.cos(a) * 2.6, 0, Math.sin(a) * 2.6)) }
    const jm = new THREE.Mesh(mergeGeometries(jg)!, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }))
    jets.add(jm); jets.position.set(FOUNTAIN.x, fy + 1.9, FOUNTAIN.z); group.add(jets)
    // benches round the fountain, facing it
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + i * Math.PI / 2, x = FOUNTAIN.x + Math.cos(a) * 12.7, z = FOUNTAIN.z + Math.sin(a) * 12.7
      stat.push(...local(bench(), x, LOT, z, Math.atan2(FOUNTAIN.x - x, FOUNTAIN.z - z)))
    }
    for (const [x, z, yaw] of [[-25, 2, Math.PI / 2], [25, 6, -Math.PI / 2], [-12, 48, Math.PI], [8, 48, Math.PI]]) stat.push(...local(bench(), x, LOT, z, yaw))
    // flower beds around the fountain plaza
    for (let i = 0; i < 8; i++) {
      const a = (i + 0.5) / 8 * Math.PI * 2, x = Math.cos(a) * 9.5, z = FOUNTAIN.z + Math.sin(a) * 9.5
      stat.push(cyl(1.3, 1.4, 0.3, '#7a6250', x, LOT, z, 12))
      for (let j = 0; j < 14; j++) small.push(ball(0.13, ['#e8667a', '#f4c04e', '#b98ad8', '#ffffff', '#f08a4b'][(i + j) % 5], x + (R() - 0.5) * 2, LOT + 0.45, z + (R() - 0.5) * 2))
      flowers.push(new THREE.Vector3(x, LOT + 0.6, z))
    }
    // little free library
    stat.push(box(0.12, 1.2, 0.12, '#6b4a33', -28, LOT, 51.5), box(0.8, 0.7, 0.5, '#c8553d', -28, LOT + 1.2, 51.5), gable(1.0, 0.6, 0.35, '#3f5a4a', -28, LOT + 1.9, 51.5, Math.PI / 2))
    for (let i = 0; i < 5; i++) small.push(box(0.1, 0.3, 0.25, ['#365a7a', '#c9a35a', '#7a3b3b', '#3f6b4a', '#e0d6c2'][i], -28.25 + i * 0.12, LOT + 1.3, 51.7))
    solids.push({ x: -28, z: 51.5, r: 0.4 })
  }
  // ducks on the pond (one merged flock turning slowly round the middle)
  const ducks = new THREE.Group()
  {
    const parts: Geo[] = []
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + R() * 0.4, r = 3 + R() * 3, x = Math.cos(a) * r, z = Math.sin(a) * r, yaw = a + Math.PI
      parts.push(...local([paint(new THREE.SphereGeometry(0.22, 8, 6).scale(1, 0.7, 1.5), i % 2 ? '#8a6a4a' : '#f2efe6'), ball(0.12, i % 2 ? '#2f6b4a' : '#f2efe6', 0, 0.2, 0.25, 1), cone(0.05, 0.12, '#f0a030', 0, 0.18, 0.38, 6)], x, 0.05, z, yaw))
    }
    const dm = merged(parts, undefined, false); ducks.add(dm); ducks.position.set(POND.x, POND.y, POND.z); group.add(ducks)
  }

  // ---------- trees ----------
  const hillMat = new THREE.MeshLambertMaterial({ emissive: new THREE.Color('#ffd49a'), emissiveIntensity: 0 })
  const trunkM: THREE.Matrix4[] = [], crownM: THREE.Matrix4[] = [], crownC: THREE.Color[] = []
  const GREENS = ['#4f8a3a', '#5d9a44', '#3f7a35', '#6aa04c', '#7aa84f']
  const tree = (x: number, z: number, s: number, solid = true) => {
    const y = y0(x, z), yaw = R() * 6.28
    trunkM.push(place(x, y, z, yaw, [s, 2.6 * s, s])); crownM.push(place(x, y + 3.4 * s, z, yaw, [1.7 * s, 1.5 * s, 1.7 * s]))
    crownC.push(new THREE.Color(GREENS[Math.floor(R() * GREENS.length)]))
    if (solid) solids.push({ x, z, r: 0.3 * s })
  }
  {
    let n = 0
    for (let tries = 0; n < 46 * tk && tries < 2000; tries++) {
      const x = PARK.x0 + 4 + R() * (PARK.x1 - PARK.x0 - 8), z = PARK.z0 + 4 + R() * (PARK.z1 - PARK.z0 - 8)
      if (parkPath(x, z) || Math.hypot(x - FOUNTAIN.x, z - FOUNTAIN.z) < 11 || Math.hypot(x - POND.x, z - POND.z) < POND.r + 2.5 || Math.hypot(x + 28, z - 51.5) < 3) continue
      tree(x, z, 0.9 + R() * 0.6); n++
    }
    // verges, the promenade, the courtyard, the tower plaza
    for (let z = -100; z <= 50; z += 9) for (const s of [-1, 1]) if (R() < 0.8 * tk + 0.2) tree(s * (131 + R() * 3), z + R() * 4, 1 + R() * 0.5)
    for (let x = -120; x <= 120; x += 9) if (R() < 0.8 * tk + 0.2) tree(x + R() * 3, -115 + R() * 3, 1 + R() * 0.5)
    for (let x = -126; x <= 126; x += 14) if (Math.abs(x - WHEEL.x) > 14 && Math.abs(x - 18) > 6 && Math.abs(x) > 8) { tree(x, 67.5, 0.9); stat.push(box(1.6, 0.5, 1.6, '#b9ad98', x, LOT, 67.5)); solids.push({ x, z: 67.5, r: 0.85 }) }
    tree(-104.5, -36, 0.7); tree(-95.5, -36, 0.7); tree(-95.5, -44, 0.6)
    for (const [x, z] of [[86, -12], [114, -8], [114, 12], [113, 14]]) tree(x, z, 0.8)
    for (const [x, z] of [[96, -9], [108, -9], [110, 0], [96, 4]]) { trunkM.push(place(x, TOWER.y + 0.6, z, 0, [0.5, 1.0, 0.5])); crownM.push(place(x, TOWER.y + 2.0, z, 0, [0.9, 0.9, 0.9])); crownC.push(new THREE.Color('#6aa04c')) }
    // the hills: trees and little houses on the gentler tops
    const hillTrees = Math.round((q.mobile ? 160 : 320) * tk)
    const houseM: THREE.Matrix4[] = [], roofM: THREE.Matrix4[] = [], houseC: THREE.Color[] = []
    let nh = 0, nt = 0
    for (let tries = 0; tries < 12000 && (nt < hillTrees || nh < 60); tries++) {
      const a = R() * Math.PI * 2, r = 150 + R() * 250, x = Math.cos(a) * r, z = Math.sin(a) * r
      if (Math.abs(x) <= HALF_X + 6 && z >= NORTH - 6) continue
      const y = y0(x, z); if (y < G + 6) continue
      const s = Math.hypot(y0(x + 2, z) - y0(x - 2, z), y0(x, z + 2) - y0(x, z - 2)) / 4
      if (s < 0.35 && nh < 60 && y > G + 20 && R() < 0.4) {
        const w = 5 + R() * 4, d = 5 + R() * 3, h = 4 + R() * 4, yaw = R() * 6.28
        houseM.push(place(x, y - 0.5, z, yaw, [w, h + 0.5, d])); roofM.push(place(x, y + h, z, yaw, [w + 0.6, 2.4, d + 0.6]))
        houseC.push(new THREE.Color(PASTELS[Math.floor(R() * PASTELS.length)])); nh++
      } else if (s < 1.0 && nt < hillTrees) {
        const sc = 1.2 + R() * 1.0, yaw = R() * 6.28
        trunkM.push(place(x, y - 0.3, z, yaw, [sc, 2.6 * sc, sc])); crownM.push(place(x, y + 3.2 * sc, z, yaw, [1.8 * sc, 1.7 * sc, 1.8 * sc])); crownC.push(new THREE.Color(GREENS[nt % 3 + 2 * (nt % 2)])); nt++
      }
    }
    const hb = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
    hillMat.map = wt.map; hillMat.emissiveMap = wt.glow
    const houses = instanced(hb, hillMat, houseM, false); houseC.forEach((c, i) => houses.setColorAt(i, c)); group.add(houses)
    const roofs = instanced(new THREE.ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0), /* a unit square pyramid, so the scale lines up with the walls */ new THREE.MeshLambertMaterial({ color: '#b5603f' }), roofM, false); group.add(roofs)
  }
  const trunks = instanced(new THREE.CylinderGeometry(0.12, 0.2, 1, 6).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ color: '#6b4f3a' }), trunkM)
  const crowns = instanced(new THREE.IcosahedronGeometry(1, 1), seasonal(new THREE.MeshLambertMaterial({ color: '#ffffff' })), crownM)
  crownC.forEach((c, i) => crowns.setColorAt(i, c)); group.add(trunks, crowns)

  // ---------- street lamps (poles instanced, heads glow, halos as one Points) ----------
  const lampPos: THREE.Vector3[] = []
  for (const bx of [-100, -60, -20, 20, 60, 100]) for (const bz of [-80, -40, 0, 40]) for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const x = bx + sx * 16.3, z = bz + sz * 16.3
    if (Math.abs(bx) === 20 && (bz === 0 || bz === 40)) continue
    lampPos.push(new THREE.Vector3(x, LOT, z))
  }
  for (let x = -130; x <= 130; x += 20) lampPos.push(new THREE.Vector3(x, LOT, 106.6))
  for (const [x, z] of [[-35.8, -15.8], [35.8, -15.8], [-35.8, 55.8], [35.8, 55.8], [2.3, 0], [2.3, 40], [-20, 22.3], [20, 22.3]]) lampPos.push(new THREE.Vector3(x, LOT, z))
  for (let z = 112; z <= 158; z += 12) lampPos.push(new THREE.Vector3(PIER.x0 + 0.25, PIER.y, z), new THREE.Vector3(PIER.x1 - 0.25, PIER.y, z + 6))
  for (let z = 112; z <= 166; z += 14) lampPos.push(new THREE.Vector3(MOLE.x0 + 0.4, MOLE.y, z))
  const poleM = lampPos.map((p) => place(p.x, p.y, p.z, 0)), headM = lampPos.map((p) => place(p.x, p.y + 4.3, p.z, 0))
  const poleG = mergeGeometries([new THREE.CylinderGeometry(0.06, 0.09, 4.3, 6).translate(0, 2.15, 0), new THREE.CylinderGeometry(0.16, 0.2, 0.3, 8).translate(0, 4.55, 0), new THREE.ConeGeometry(0.28, 0.25, 8).translate(0, 4.82, 0)].map((g) => { g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g }))!
  group.add(instanced(poleG, new THREE.MeshLambertMaterial({ color: '#2f3a33' }), poleM, false))
  const headMat = new THREE.MeshLambertMaterial({ color: '#fff2d0', emissive: new THREE.Color('#ffd58a'), emissiveIntensity: 0.1 })
  group.add(instanced(new THREE.SphereGeometry(0.17, 6, 4), headMat, headM, false))
  for (const p of lampPos) solids.push({ x: p.x, z: p.z, r: 0.18 })

  const glowMap = (() => { const s = glow('#ffffff', 1), m = s.material as THREE.SpriteMaterial, t = m.map; m.dispose(); return t })()
  const haloP: number[] = [], haloC: number[] = []
  const halo = (x: number, y: number, z: number, hex: string) => { const c = new THREE.Color(hex); haloP.push(x, y, z); haloC.push(c.r, c.g, c.b) }
  for (const p of lampPos) halo(p.x, p.y + 4.35, p.z, '#ffd58a')
  { // café and market pendants, courtyard and rooftop string lights
    const c = Math.cos(CAFE.yaw), s = Math.sin(CAFE.yaw)
    for (const [lx, lz] of PENDANTS) halo(CAFE.x + lx * c + lz * s, LOT + 2.75, CAFE.z - lx * s + lz * c, '#ffcf80')
    for (let i = 0; i <= 14; i++) { const t = i / 14; halo(COURT.x0 + t * (COURT.x1 - COURT.x0), LOT + 3.6 - Math.sin(t * Math.PI) * 0.8, (COURT.z0 + COURT.z1) / 2, ['#ffd58a', '#ffb3a0', '#c8e6ff'][i % 3]) }
    for (let i = 0; i <= 12; i++) { const t = i / 12; halo(TOWER.x0 + 1 + t * 18, TOWER.y + 2.7 - Math.sin(t * Math.PI) * 0.5, 3.5 + (i % 2) * 3.7, ['#ffd58a', '#ffb3a0', '#c8e6ff'][i % 3]) }
    small.push(rod(COURT.x0, LOT + 3.6, (COURT.z0 + COURT.z1) / 2, COURT.x1, LOT + 3.6, (COURT.z0 + COURT.z1) / 2, 0.01, '#333', 3))
  }
  const haloGeo = new THREE.BufferGeometry()
  const haloMat = new THREE.PointsMaterial({ size: 1.3, map: glowMap, vertexColors: true, transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending })
  group.add(new THREE.Points(haloGeo, haloMat))

  // ---------- the promenade, the quay, the pier and the breakwater ----------
  stat.push(box(2 * HALF_X, LOT + 4, 0.8, '#a59a88', 0, -4, QUAY + 0.4))
  for (let x = -137; x <= 137; x += 2) {
    if ((x > PIER.x0 - 1 && x < PIER.x1 + 1) || (x > MOLE.x0 - 1 && x < MOLE.x1 + 1)) continue
    small.push(box(0.07, 1.0, 0.07, '#2f3a33', x, LOT, QUAY - 0.3))
  }
  for (const [a, b] of [[-137, PIER.x0 - 1], [PIER.x1 + 1, MOLE.x0 - 1], [MOLE.x1 + 1, 137]]) small.push(rod(a, LOT + 1.0, QUAY - 0.3, b, LOT + 1.0, QUAY - 0.3, 0.04, '#2f3a33'), rod(a, LOT + 0.55, QUAY - 0.3, b, LOT + 0.55, QUAY - 0.3, 0.025, '#2f3a33'))
  for (const x of [-120, -95, -30, -5, 40, 60, 125]) stat.push(...local(bench(), x, LOT, 104.8, 0))
  // the pier
  {
    const len = PIER.z1 - PIER.z0, cx = (PIER.x0 + PIER.x1) / 2
    stat.push(box(PIER.x1 - PIER.x0, 0.25, len, '#9b7a58', cx, PIER.y - 0.25, (PIER.z0 + PIER.z1) / 2))
    for (let z = PIER.z0 + 4; z <= PIER.z1; z += 4) for (const x of [PIER.x0 + 0.2, PIER.x1 - 0.2]) stat.push(cyl(0.18, 0.2, PIER.y + 7, '#6b5442', x, -7, z, 8))
    for (const x of [PIER.x0 + 0.1, PIER.x1 - 0.1]) {
      small.push(rod(x, PIER.y + 1.0, QUAY, x, PIER.y + 1.0, PIER.z1, 0.04, '#e9e2d4'))
      for (let z = QUAY; z <= PIER.z1; z += 3) small.push(box(0.08, 1.0, 0.08, '#e9e2d4', x, PIER.y, z))
    }
    small.push(rod(PIER.x0 + 0.1, PIER.y + 1.0, PIER.z1, PIER.x1 - 0.1, PIER.y + 1.0, PIER.z1, 0.04, '#e9e2d4'))
    for (let i = 0; i < 40; i++) small.push(box(0.09, 0.12, 0.04, ['#e8505b', '#f4c04e', '#5ba3d9', '#f08ab0', '#9ad07a'][i % 5], PIER.x0 + (i % 2 ? 0.14 : -0.02) + (i % 4 > 1 ? 4.8 : 0), PIER.y + 0.8 + (R() - 0.5) * 0.2, 128 + (i / 40) * 8))
    stat.push(...local(bench(), 18, PIER.y, 157 - 0.1, 0))
    // bollards
    for (const z of [116, 128, 140, 152]) for (const x of [PIER.x0 + 0.3, PIER.x1 - 0.3]) small.push(cyl(0.14, 0.16, 0.45, '#2b2b2b', x, PIER.y, z, 8))
  }
  // moored boats (one merged mesh that bobs)
  const boats = new THREE.Group()
  {
    const parts: Geo[] = []
    const boat = (x: number, z: number, yaw: number, c: string, sail: boolean) => {
      const hull: Geo[] = [box(2.2, 0.9, 5.2, c, 0, -0.5, 0), paint(new THREE.ConeGeometry(1.1, 1.8, 4, 1).rotateY(Math.PI / 4).rotateX(Math.PI / 2).scale(1, 0.62, 1), c, 0, -0.05, 3.5), box(2.25, 0.12, 5.25, '#f3efe6', 0, 0.38, 0), box(1.9, 0.05, 4.8, '#b08a62', 0, 0.36, 0)]
      if (sail) hull.push(cyl(0.06, 0.07, 7, '#e9e2d4', 0, 0.4, 0.5, 6), paint(new THREE.ConeGeometry(1.6, 5.5, 3).scale(0.05, 1, 1), '#f6f2ea', 0, 3.6, -0.6))
      else hull.push(box(1.4, 1.0, 1.6, '#f3efe6', 0, 0.4, -0.8), box(1.5, 0.08, 1.7, c, 0, 1.4, -0.8))
      parts.push(...local(hull, x, 0, z, yaw))
    }
    boat(11.5, 120, 0.05, '#2f6b8a', true); boat(11.5, 134, -0.04, '#c8553d', false); boat(24.5, 126, 0.03, '#f3efe6', true); boat(24.5, 142, 0, '#3f6b4a', false)
    boat(90, 130, 0.2, '#e3b04b', false); boat(110, 150, -0.3, '#2f4a6a', true); boat(-40, 140, 1.2, '#c8553d', true)
    const bm = merged(parts, undefined, true); boats.add(bm); group.add(boats)
  }
  // breakwater and lighthouse
  const beam = new THREE.Group()
  const lampMat = new THREE.MeshLambertMaterial({ color: '#fff6d8', emissive: new THREE.Color('#ffe3a0'), emissiveIntensity: 0.3 })
  {
    const len = MOLE.z1 - MOLE.z0
    stat.push(box(MOLE.x1 - MOLE.x0, MOLE.y + 6, len, '#b3aa9a', (MOLE.x0 + MOLE.x1) / 2, -6, (MOLE.z0 + MOLE.z1) / 2), cyl(MOLE.er, MOLE.er, MOLE.y + 6, '#b3aa9a', MOLE.ex, -6, MOLE.ez, 24))
    const rockM: THREE.Matrix4[] = []
    for (let z = MOLE.z0 + 4; z < MOLE.z1; z += 2.2) for (const s of [-1, 1]) rockM.push(place(100 + s * (5.2 + R() * 0.6), -1 + R(), z, R() * 6, [1.4 + R() * 0.6, 1.2 + R() * 0.8, 1.4 + R() * 0.6]))
    for (let i = 0; i < 22; i++) { const a = (i / 22) * Math.PI * 2; if (Math.sin(a) < -0.6) continue; rockM.push(place(MOLE.ex + Math.cos(a) * 8.2, -1 + R(), MOLE.ez + Math.sin(a) * 8.2, R() * 6, 1.4 + R() * 0.6)) }
    group.add(instanced(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ color: '#9a9284', flatShading: true }), rockM, false))
    const by = MOLE.y
    for (let i = 0; i < 6; i++) stat.push(cyl(2.2 - (i + 1) * 0.1, 2.2 - i * 0.1, 3, i % 2 ? '#c8453b' : '#f4f0e8', MOLE.ex, by + i * 3, MOLE.ez, 20))
    stat.push(cyl(2.4, 2.4, 0.25, '#2f3a33', MOLE.ex, by + 18, MOLE.ez, 20), cone(1.6, 1.6, '#c8453b', MOLE.ex, by + 20.4, MOLE.ez, 16))
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; small.push(box(0.05, 0.9, 0.05, '#2f3a33', MOLE.ex + Math.cos(a) * 2.3, by + 18.2, MOLE.ez + Math.sin(a) * 2.3)) }
    stat.push(box(1.0, 2.0, 0.1, '#3f5a4a', MOLE.ex, by, MOLE.ez - 2.05))
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 2.2, 16).translate(0, 1.1, 0), lampMat); lamp.position.set(MOLE.ex, by + 18.2, MOLE.ez); group.add(lamp)
    const cg = new THREE.ConeGeometry(3.5, 30, 16, 1, true).translate(0, -15, 0).rotateX(Math.PI / 2)
    const bmat = new THREE.MeshBasicMaterial({ color: '#fff3c4', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false })
    const b1 = new THREE.Mesh(cg, bmat), b2 = new THREE.Mesh(cg, bmat); b2.rotation.y = Math.PI
    beam.add(b1, b2); beam.position.set(MOLE.ex, by + 19.3, MOLE.ez); group.add(beam)
    halo(MOLE.ex, by + 19.3, MOLE.ez, '#ffe3a0')
    solids.push({ x: MOLE.ex, z: MOLE.ez, r: 2.4 })
    stat.push(...local(bench(), 97, by, 160, -Math.PI / 2))
  }
  haloGeo.setAttribute('position', new THREE.Float32BufferAttribute(haloP, 3)); haloGeo.setAttribute('color', new THREE.Float32BufferAttribute(haloC, 3))

  // ---------- the Ferris wheel ----------
  const wheel = new THREE.Group(), wheelLights: THREE.Points[] = []
  const NG = 16, gondolaM: THREE.Matrix4[] = []
  let gondolas: THREE.InstancedMesh
  const litCols: THREE.BufferAttribute[] = []
  {
    const { x, z, r, hub } = WHEEL
    for (const sz of [-2.4, 2.4]) {
      stat.push(rod(x - 8, LOT, z + sz, x, hub, z + sz * 0.4, 0.22, '#e9e2d4', 8), rod(x + 8, LOT, z + sz, x, hub, z + sz * 0.4, 0.22, '#e9e2d4', 8))
      solids.push({ x: x - 8, z: z + sz, r: 0.5 }, { x: x + 8, z: z + sz, r: 0.5 })
    }
    stat.push(rod(x, hub, z - 1.2, x, hub, z + 1.2, 0.5, '#c9ccd0', 12))
    stat.push(box(3, 2.4, 2, '#c8453b', x + 3, LOT, z - 7), box(3.4, 0.2, 2.4, '#f4f0e8', x + 3, LOT + 2.4, z - 7))
    solids.push({ x: x + 3, z: z - 7, r: 1.6 })
    const wg: Geo[] = []
    for (const sz of [-0.9, 0.9]) {
      wg.push(paint(new THREE.TorusGeometry(r, 0.14, 6, 64), '#f4f0e8', 0, 0, sz), paint(new THREE.TorusGeometry(r * 0.55, 0.08, 5, 40), '#f4f0e8', 0, 0, sz))
      for (let i = 0; i < NG; i++) { const a = (i / NG) * Math.PI * 2; wg.push(rod(0, 0, sz * 0.5, Math.cos(a) * r, Math.sin(a) * r, sz, 0.05, '#f4f0e8', 4)) }
    }
    for (let i = 0; i < NG; i++) { const a = (i / NG) * Math.PI * 2; wg.push(rod(Math.cos(a) * r, Math.sin(a) * r, -0.9, Math.cos(a) * r, Math.sin(a) * r, 0.9, 0.05, '#f4f0e8', 4)) }
    const wm = merged(wg, undefined, true); wheel.add(wm)
    for (const sz of [-0.95, 0.95]) {
      const n = 64, p = new Float32Array(n * 3), c = new Float32Array(n * 3)
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; p[i * 3] = Math.cos(a) * r; p[i * 3 + 1] = Math.sin(a) * r; p[i * 3 + 2] = sz; c[i * 3] = 1; c[i * 3 + 1] = 0.85; c[i * 3 + 2] = 0.6 }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); const ca = new THREE.BufferAttribute(c, 3); g.setAttribute('color', ca); litCols.push(ca)
      const pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.9, map: glowMap, vertexColors: true, transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending }))
      wheel.add(pts); wheelLights.push(pts)
    }
    wheel.position.set(x, hub, z); group.add(wheel)
    const gg = mergeGeometries([paint(new THREE.CylinderGeometry(0.9, 0.9, 1.3, 10).translate(0, -0.65, 0), '#ffffff'), paint(new THREE.ConeGeometry(1.0, 0.5, 10).translate(0, 0.25, 0), '#ffffff'), paint(new THREE.CylinderGeometry(0.05, 0.05, 0.9, 4).translate(0, 0.9, 0), '#ffffff')])!
    for (let i = 0; i < NG; i++) gondolaM.push(new THREE.Matrix4())
    gondolas = instanced(gg, new THREE.MeshLambertMaterial({ vertexColors: true }), gondolaM, false)
    const GC = ['#e8667a', '#f4c04e', '#5ba3d9', '#9ad07a', '#b98ad8', '#f08a4b']
    for (let i = 0; i < NG; i++) gondolas.setColorAt(i, new THREE.Color(GC[i % GC.length]))
    gondolas.frustumCulled = false
    group.add(gondolas)
  }

  // ---------- parked cars ----------
  {
    const parts: Geo[] = [], CARS = ['#c8453b', '#2f6b8a', '#f4f0e8', '#3f6b4a', '#e3b04b', '#5a5f66', '#9ab7c9', '#b98ad8']
    const car = (x: number, z: number, yaw: number, c: string) => {
      const p: Geo[] = [box(1.8, 0.65, 4.2, c, 0, 0.3, 0), box(1.6, 0.6, 2.2, c, 0, 0.95, -0.2), box(1.62, 0.45, 2.0, '#3a4652', 0, 1.0, -0.2)]
      for (const [wx, wz] of [[-0.85, 1.3], [0.85, 1.3], [-0.85, -1.3], [0.85, -1.3]]) p.push(paint(new THREE.CylinderGeometry(0.34, 0.34, 0.25, 10).rotateZ(Math.PI / 2), '#222', wx, 0.34, wz))
      parts.push(...local(p, x, G, z, yaw))
      solids.push({ x: x + Math.sin(yaw) * 1.1, z: z + Math.cos(yaw) * 1.1, r: 1.0 }, { x: x - Math.sin(yaw) * 1.1, z: z - Math.cos(yaw) * 1.1, r: 1.0 })
    }
    let n = 0
    const BX = [-100, -60, -20, 20, 60, 100], BZ = [-80, -40, 0, 40]
    for (let tries = 0; tries < 300 && n < 14; tries++) {
      const vertical = R() < 0.5, side = R() < 0.5 ? -1 : 1, off = (R() - 0.5) * 16
      const x = vertical ? (Math.floor(R() * 7) - 3) * 40 + side * 2 : BX[Math.floor(R() * 6)] + off
      const z = vertical ? BZ[Math.floor(R() * 4)] + off : -100 + Math.floor(R() * 5) * 40 + side * 2
      if (!isRoad(x, z)) continue
      car(x, z, vertical ? (side > 0 ? 0 : Math.PI) : (side > 0 ? Math.PI / 2 : -Math.PI / 2), CARS[n % CARS.length]); n++
    }
    group.add(merged(parts, undefined, true))
  }

  // ---------- merge the statics ----------
  group.add(merged(stat, undefined, true))
  group.add(merged(small, undefined, false))
  const cafeMesh = merged(cafe, undefined, true), marketMesh = merged(market, undefined, true)
  const cafeRoofMesh = merged(cafeRoof, undefined, true), marketRoofMesh = merged(marketRoof, undefined, true)
  group.add(cafeMesh, marketMesh, cafeRoofMesh, marketRoofMesh)
  group.add(merged(glass, new THREE.MeshStandardMaterial({ color: '#cfe3ea', roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.25, depthWrite: false }), false))
  const mm = merged(marks, new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), false); mm.receiveShadow = true; group.add(mm)
  // café pendants (always warm inside)
  {
    const c = Math.cos(CAFE.yaw), s = Math.sin(CAFE.yaw), pm: THREE.Matrix4[] = []
    for (const [lx, lz] of PENDANTS) pm.push(place(CAFE.x + lx * c + lz * s, LOT + 2.7, CAFE.z - lx * s + lz * c))
    group.add(instanced(new THREE.SphereGeometry(0.16, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI), lampMat, pm, false))
  }

  // ---------- particle bursts (coins, petals, steam) ----------
  const NB = 120, bp = new Float32Array(NB * 3), bc = new Float32Array(NB * 3), bv = new Float32Array(NB * 3), bl = new Float32Array(NB), bb = new Float32Array(NB * 3)
  const bGeo = new THREE.BufferGeometry(); bGeo.setAttribute('position', new THREE.BufferAttribute(bp, 3)); bGeo.setAttribute('color', new THREE.BufferAttribute(bc, 3))
  const bPts = new THREE.Points(bGeo, new THREE.PointsMaterial({ size: 0.35, map: glowMap, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }))
  bPts.frustumCulled = false; group.add(bPts)
  let bNext = 0
  const BR = rng(9)
  const burst = (x: number, y: number, z: number, cols: string[], n: number, spread: number, up: number, life = 2.5) => {
    const col = new THREE.Color()
    for (let k = 0; k < n; k++) {
      const i = bNext; bNext = (bNext + 1) % NB
      col.set(cols[k % cols.length]); bb[i * 3] = col.r; bb[i * 3 + 1] = col.g; bb[i * 3 + 2] = col.b
      bp[i * 3] = x + (BR() - 0.5) * 0.3; bp[i * 3 + 1] = y; bp[i * 3 + 2] = z + (BR() - 0.5) * 0.3
      bv[i * 3] = (BR() - 0.5) * spread; bv[i * 3 + 1] = up * (0.6 + BR() * 0.6); bv[i * 3 + 2] = (BR() - 0.5) * spread; bl[i] = life * (0.7 + BR() * 0.3)
    }
  }

  // ---------- state, actions, per frame ----------
  let jet = 0, jetT = 0, lightsT = 0, bagT = 0, rot = 0, beamA = 0
  const wc = (x: number, z: number, yaw: number, lx: number, lz: number) => [x + lx * Math.cos(yaw) + lz * Math.sin(yaw), z - lx * Math.sin(yaw) + lz * Math.cos(yaw)] as const
  const inside = (me: THREE.Vector3, o: { x: number; z: number; yaw: number; w: number; d: number }) => {
    const dx = me.x - o.x, dz = me.z - o.z, c = Math.cos(o.yaw), s = Math.sin(o.yaw), lx = dx * c - dz * s, lz = dx * s + dz * c
    return Math.abs(lx) < o.w / 2 + 0.3 && Math.abs(lz) < o.d / 2 + 0.3 && me.y < LOT + 3.5
  }
  const actions: Record<string, (who: 'me' | 'pal') => string> = {
    coffee: (who) => { const [x, z] = wc(CAFE.x, CAFE.z, CAFE.yaw, -1.2, -5.2); burst(x, LOT + 1.6, z, ['#ffffff', '#f2ece2'], 24, 0.25, 0.7, 3); return who === 'me' ? 'A warm coffee, made just for you.' : 'Your partner ordered a coffee.' },
    flowers: (who) => { burst(20, LOT + 1.0, -24, ['#e8667a', '#f4c04e', '#b98ad8', '#ffffff', '#f7a8c4'], 40, 2.2, 2.2, 3); return who === 'me' ? 'A bunch of fresh flowers, wrapped in paper.' : 'Your partner bought you flowers.' },
    coin: (who) => { jetT = 12; burst(FOUNTAIN.x, LOT + 2.5, FOUNTAIN.z, ['#ffe08a', '#bfefff', '#ffffff'], 36, 2.5, 4, 2.5); return who === 'me' ? 'Plink. The fountain leaps up. Make a wish.' : 'Your partner tossed a coin and made a wish.' },
    wheel: (who) => { lightsT = 45; return who === 'me' ? 'The wheel lights up, one colour after another.' : 'Your partner lit up the wheel for you.' },
    fruit: (who) => { bagT = 40; bag.visible = true; return who === 'me' ? 'A paper bag of ripe fruit. Thank you, come again.' : 'Your partner picked up some fruit.' },
  }

  const hsl = new THREE.Color()
  const update = (dt: number, t: number, me: THREE.Vector3, night: number) => {
    winMat.emissiveIntensity = hillMat.emissiveIntensity = night * 1.1
    headMat.emissiveIntensity = 0.1 + night * 1.6; haloMat.opacity = 0.08 + night * 0.85
    lampMat.emissiveIntensity = 0.3 + night * 1.2
    // fountain
    jetT = Math.max(0, jetT - dt); jet += ((jetT > 0 ? 2.6 : 1) - jet) * Math.min(1, dt * 2)
    jets.scale.set(1, jet * (1 + 0.04 * Math.sin(t * 9)), 1)
    // the wheel turns slowly, gondolas hang level
    rot += dt * 0.045; wheel.rotation.z = rot
    const m = new THREE.Matrix4()
    for (let i = 0; i < NG; i++) { const a = (i / NG) * Math.PI * 2 + rot; m.makeTranslation(WHEEL.x + Math.cos(a) * WHEEL.r, WHEEL.hub + Math.sin(a) * WHEEL.r - 0.15, WHEEL.z); gondolas.setMatrixAt(i, m) }
    gondolas.instanceMatrix.needsUpdate = true
    lightsT = Math.max(0, lightsT - dt)
    const lit = lightsT > 0
    for (const p of wheelLights) (p.material as THREE.PointsMaterial).opacity = lit ? 1 : 0.08 + night * 0.6
    if (lit || (t % 1) < dt) for (const ca of litCols) {
      for (let i = 0; i < ca.count; i++) { if (lit) hsl.setHSL(((i / ca.count) * 2 + t * 0.25) % 1, 0.85, 0.62); else hsl.setRGB(1, 0.85, 0.6); ca.setXYZ(i, hsl.r, hsl.g, hsl.b) }
      ca.needsUpdate = true
    }
    // ducks, boats, lighthouse
    ducks.rotation.y = t * 0.04
    boats.position.y = Math.sin(t * 0.8) * 0.12; boats.rotation.z = Math.sin(t * 0.6) * 0.008
    beamA += dt * 0.5; beam.rotation.y = beamA
    for (const b of beam.children) ((b as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.16 * Math.max(0, night - 0.2)
    // shop roofs lift away while you are inside
    cafeRoofMesh.visible = !inside(me, CAFE); marketRoofMesh.visible = !inside(me, MARKET)
    bagT = Math.max(0, bagT - dt); if (bagT === 0) bag.visible = false
    // bursts
    for (let i = 0; i < NB; i++) {
      if (bl[i] <= 0) { if (bc[i * 3] + bc[i * 3 + 1] + bc[i * 3 + 2] > 0) bc[i * 3] = bc[i * 3 + 1] = bc[i * 3 + 2] = 0; continue }
      bl[i] -= dt; bv[i * 3 + 1] -= 2.2 * dt
      bp[i * 3] += bv[i * 3] * dt; bp[i * 3 + 1] += bv[i * 3 + 1] * dt; bp[i * 3 + 2] += bv[i * 3 + 2] * dt
      const k = Math.max(0, Math.min(1, bl[i])); bc[i * 3] = bb[i * 3] * k; bc[i * 3 + 1] = bb[i * 3 + 1] * k; bc[i * 3 + 2] = bb[i * 3 + 2] * k
    }
    bGeo.attributes.position.needsUpdate = true; bGeo.attributes.color.needsUpdate = true
  }
  update(0, 0, new THREE.Vector3(0, 0, 0), 0)

  return { group, solids, flowers, actions, update, canopies: crownM.slice(0, 60).map((mx) => { const p = new THREE.Vector3().setFromMatrixPosition(mx); return { x: p.x, y: p.y, z: p.z, r: 2 } }) }
}
