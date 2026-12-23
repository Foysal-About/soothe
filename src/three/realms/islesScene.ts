// Coral Isles meshes: painted ground and seabed, the lagoon, palms, jungle, the beach café, pier, lighthouse, wreck, sea cave,
// waterfall, hammocks and the hidden cove. Everything is seeded, so both partners see the same island. Static parts are
// merged per material; plants, rocks, coral and fish are instanced.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Solid } from '../vegetation'
import type { Sphere } from '../camera'
import type { RealmQuality, RealmScene } from './types'
import { ISLES, HILL, CAVE, COVE, COVE_IN, LIGHT, ISLETS, WRECK, POOL, POOL_L, POOL_W, PIER, CAFE, HAMMOCK, HAMMOCK_TH, shoreR, reefR } from './isles'
import { ground, water, paint, box, cyl, cone, gable, merged, instanced, place, roomWalls, wall, sign, glow, rgb, lerpRGB, rng, vnoise, smoothstep, type RGB } from './kit'

type G = THREE.BufferGeometry
const TAU = Math.PI * 2
const H = ISLES.height
const geo = (parts: G[]) => { const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)), false)!; g.computeBoundingSphere(); return g }
const blob = (r: number, sx: number, sy: number, sz: number, hex: string, x: number, y: number, z: number, detail = 1) => paint(new THREE.IcosahedronGeometry(r, detail).scale(sx, sy, sz), hex, x, y, z)
/** a round rod from A to B */
function rod(ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number, hex: string, seg = 6): G {
  const A = new THREE.Vector3(ax, ay, az), B = new THREE.Vector3(bx, by, bz), d = B.clone().sub(A), len = d.length()
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1, true)
  g.applyMatrix4(new THREE.Matrix4().compose(A.add(B).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), new THREE.Vector3(1, 1, 1)))
  return paint(g, hex)
}
/** distance from p to the polyline */
function lineDist(x: number, z: number, pts: [number, number][]) {
  let best = Infinity
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], dx = bx - ax, dz = bz - az, u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)))
    best = Math.min(best, Math.hypot(x - ax - dx * u, z - az - dz * u))
  }
  return best
}
/** many soft glows in one draw call (lamps, torches, cave glow), coloured per point */
function dots(pts: number[], hex: string[], size: number): THREE.Points {
  const c = document.createElement('canvas'); c.width = c.height = 64
  const x = c.getContext('2d')!, gr = x.createRadialGradient(32, 32, 1, 32, 32, 31)
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64)
  const g = new THREE.BufferGeometry(), col: number[] = []
  for (let i = 0; i < pts.length / 3; i++) { const c = new THREE.Color(hex[i % hex.length]); col.push(c.r, c.g, c.b) }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  const p = new THREE.Points(g, new THREE.PointsMaterial({ size, map: new THREE.CanvasTexture(c), vertexColors: true, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }))
  p.frustumCulled = false
  return p
}

// ---------- plant and prop shapes ----------

function palmGeo(bend: number, tall: number): G {
  const parts: G[] = [], n = 8
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n
    parts.push(rod(bend * t0 * t0, tall * t0, 0, bend * t1 * t1, tall * t1 + 0.05, 0, 0.19 - 0.07 * t0, i % 2 ? '#8a6c4a' : '#73573a', 6))
  }
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * TAU + (k % 2) * 0.25, hue = k % 3 === 0 ? '#5aa640' : k % 3 === 1 ? '#4c9638' : '#62ad48'
    const g1 = new THREE.PlaneGeometry(0.5, 1.6).rotateX(-Math.PI / 2); g1.translate(0, 0, 0.8); g1.rotateX(-0.35)
    const g2 = new THREE.PlaneGeometry(0.38, 1.9).rotateX(-Math.PI / 2); g2.translate(0, 0, 0.95); g2.rotateX(0.8); g2.translate(0, 0.55, 1.5)
    parts.push(paint(g1, hue, bend, tall, 0, a), paint(g2, hue, bend, tall, 0, a))
  }
  for (let k = 0; k < 3; k++) parts.push(blob(0.15, 1, 1.1, 1, '#6b4f2a', bend + Math.cos(k * 2.1) * 0.22, tall - 0.25, Math.sin(k * 2.1) * 0.22, 0))
  return geo(parts)
}
function jungleTreeGeo(): G {
  const parts: G[] = [cyl(0.22, 0.42, 6.5, '#6a5440', 0, 0, 0, 7)]
  const greens = ['#3d7a34', '#4a8a3c', '#356b2e', '#457f36']
  for (let k = 0; k < 4; k++) { const a = k * 1.7; parts.push(blob(1, 2.1 - k * 0.15, 1.3, 2.0 - k * 0.1, greens[k], Math.cos(a) * 1.2 * (k ? 1 : 0), 6.2 + k * 0.5, Math.sin(a) * 1.2 * (k ? 1 : 0))) }
  return geo(parts)
}
function bushGeo(): G {
  return geo([blob(0.8, 1.1, 0.8, 1, '#3f8a3a', 0, 0.45, 0), blob(0.6, 1, 0.9, 1, '#4b9a42', 0.6, 0.4, 0.3), blob(0.55, 1, 0.8, 1, '#367a33', -0.5, 0.35, -0.2)])
}
function fernGeo(): G {
  const parts: G[] = []
  for (let k = 0; k < 7; k++) { const g = new THREE.ConeGeometry(0.22, 1.5, 4); g.scale(1, 1, 0.15); g.translate(0, 0.75, 0); g.rotateX(0.9); parts.push(paint(g, k % 2 ? '#3f8f3a' : '#4fa043', 0, 0.1, 0, (k / 7) * TAU)) }
  return geo(parts)
}
function hammockGeo(len: number, sag: number): G {
  const parts: G[] = [], n = 9, stripes = ['#e2674a', '#f3d6a0', '#3f9fb0', '#f3d6a0']
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, x = -len / 2 + t * len, y = -sag * 4 * t * (1 - t)
    parts.push(box(len / n + 0.02, 0.05, 0.95, stripes[i % 4], x, y, 0))
  }
  parts.push(rod(-len / 2, 0, 0, -len / 2 - 0.5, 0.35, 0, 0.02, '#d8c8a0', 3), rod(len / 2, 0, 0, len / 2 + 0.5, 0.35, 0, 0.02, '#d8c8a0', 3))
  return geo(parts)
}

export function build(q: RealmQuality): RealmScene {
  const group = new THREE.Group(), solids: Solid[] = [], canopies: Sphere[] = [], flowers: THREE.Vector3[] = []
  const MAT = new THREE.MeshLambertMaterial({ vertexColors: true })
  const r = rng(3301)

  // ---------- paths (painted, and kept clear of plants) ----------
  const coveGap = { x: COVE.x + Math.cos(COVE_IN) * 21, z: COVE.z + Math.sin(COVE_IN) * 21 }
  const secret: [number, number][] = [[COVE.x + Math.cos(COVE_IN) * 15, COVE.z + Math.sin(COVE_IN) * 15], [coveGap.x, coveGap.z], [COVE.x + Math.cos(COVE_IN + 0.12) * 34, COVE.z + Math.sin(COVE_IN + 0.12) * 34], [COVE.x + Math.cos(COVE_IN - 0.08) * 48, COVE.z + Math.sin(COVE_IN - 0.08) * 48]]
  const TRAILS: [number, number][][] = [
    [[-2, PIER.z0 + 4], [-6, 50], [-4, 22], [POOL.x + 4, POOL.z + 12]],
    [[-2, PIER.z0 + 4], [28, 62], [58, 34], [82, 8], [LIGHT.x - 6, LIGHT.z + 4]],
    [[POOL.x - 16, POOL.z + 8], [-30, -14], [-22, -32], [HILL.x, HILL.z]],
    [[-6, 50], [-40, 56], [HAMMOCK.x + 4, HAMMOCK.z - 4]],
  ]
  const onTrail = (x: number, z: number) => Math.min(...TRAILS.map((t) => lineDist(x, z, t)))

  // ---------- ground and water ----------
  const SAND = rgb('#efe2c2'), WET = rgb('#d6c399'), SHALLOW = rgb('#c2e8d8'), LAG = rgb('#4fbcc0'), DEEP = rgb('#1b5470'), GRASS = rgb('#76aa4c'), JUNGLE = rgb('#3c7634'), ROCK = rgb('#8b8172'), DIRT = rgb('#c4a676'), POOLB = rgb('#5d8a74')
  const color = (x: number, z: number, h: number): RGB => {
    const n = vnoise(x * 0.09, z * 0.09), sl = Math.hypot(H(x + 0.7, z) - H(x - 0.7, z), H(x, z + 0.7) - H(x, z - 0.7)) / 1.4
    const pw = ISLES.water(x, z)
    if (pw > h && pw > 1) return lerpRGB(POOLB, ROCK, n * 0.4)
    if (h < 0) {
      const d = -h, th = Math.atan2(z, x), reef = smoothstep(14, 2, Math.abs(Math.hypot(x, z) - reefR(th)))
      let c = d < 0.6 ? lerpRGB(WET, SHALLOW, d / 0.6) : d < 2.4 ? lerpRGB(SHALLOW, LAG, (d - 0.6) / 1.8) : lerpRGB(LAG, DEEP, Math.min(1, (d - 2.4) / 5))
      if (reef > 0 && d < 3) c = lerpRGB(c, n > 0.55 ? rgb('#d98a7a') : rgb('#b9a06a'), reef * 0.55)
      return lerpRGB(c, SAND, (n - 0.5) * 0.15)
    }
    if (sl > 0.95) return lerpRGB(ROCK, rgb('#6f675c'), n)
    const sand = smoothstep(2.1, 1.3, h + (n - 0.5) * 0.8)
    const inland = smoothstep(2, 9, h) * 0.7 + n * 0.3
    let c = lerpRGB(lerpRGB(GRASS, JUNGLE, inland), sand > 0.99 && h < 0.3 ? WET : SAND, sand)
    if (sl > 0.6) c = lerpRGB(c, ROCK, (sl - 0.6) / 0.35)
    const tr = Math.min(onTrail(x, z), lineDist(x, z, secret) + 0.6)
    if (tr < 1.8 && sand < 0.9) c = lerpRGB(c, DIRT, smoothstep(1.8, 0.8, tr) * 0.85)
    return c
  }
  group.add(ground(ISLES, color, q.mobile ? 170 : 240))
  const sea = water(0, 0, 0, { r: 350 }, '#3cb4c2', 0.62); group.add(sea) // the tile's size on the big map (atlas.ts): no further, or it would flood the meadow's side of the pass
  const pool = water(POOL_W, POOL.x, POOL.z, { r: 9.8 }, '#4fb4b0', 0.8); group.add(pool)

  // ---------- static, merged ----------
  const S: G[] = []
  // the beach café: a stilted floor, bamboo half walls, a thatched hip roof, a bar counter and stools
  {
    const { x: cx, z: cz, w, d, y } = CAFE
    S.push(box(w + 0.6, 0.3, d + 0.6, '#a5794e', cx, y - 0.3, cz))
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) S.push(cyl(0.16, 0.16, y + 0.5, '#7a5a3a', cx + sx * (w / 2 + 0.1), -0.5, cz + sz * (d / 2 + 0.1), 6))
    const poles = (ax: number, az: number, bx: number, bz: number, hh: number) => { const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.2); for (let i = 0; i <= n; i++) { const t = i / n; S.push(cyl(0.085, 0.09, hh, i % 3 ? '#c8a964' : '#b39452', ax + (bx - ax) * t, y, az + (bz - az) * t, 5)) } }
    poles(cx - w / 2, cz - d / 2, cx + w / 2, cz - d / 2, 2.7)
    poles(cx - w / 2, cz - d / 2, cx - w / 2, cz + d / 2, 1.05)
    poles(cx + w / 2, cz - d / 2, cx + w / 2, cz + d / 2, 1.05)
    poles(cx - w / 2, cz + d / 2, cx - 1.1, cz + d / 2, 1.05)
    poles(cx + 1.1, cz + d / 2, cx + w / 2, cz + d / 2, 1.05)
    S.push(box(w + 0.3, 0.08, 0.3, '#8a6a44', cx, y + 1.05, cz + d / 2), box(0.3, 0.08, d, '#8a6a44', cx - w / 2, y + 1.05, cz), box(0.3, 0.08, d, '#8a6a44', cx + w / 2, y + 1.05, cz))
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [-0.25, 1], [0.25, 1]]) S.push(cyl(0.13, 0.15, 2.75, '#6e5034', cx + sx * w / 2, y, cz + sz * d / 2, 7))
    const roof = new THREE.ConeGeometry(1, 1, 4, 1); roof.rotateY(Math.PI / 4); roof.scale((w + 2.6) / 1.414, 3.3, (d + 2.6) / 1.414)
    S.push(paint(roof, '#c9a464', cx, y + 2.7 + 1.65, cz))
    for (let i = 0; i < 4; i++) { const fr = new THREE.ConeGeometry(1, 1, 4, 1, true); fr.rotateY(Math.PI / 4); fr.scale((w + 2.9 + i * 0.01) / 1.414, 0.5, (d + 2.9) / 1.414); S.push(paint(fr, i % 2 ? '#b8924f' : '#d4b070', cx, y + 2.55 + 0.25, cz)) }
    S.push(cone(0.35, 0.6, '#8a6a3a', cx, y + 2.7 + 3.2, cz, 6))
    // counter, shelves, bottles, stools
    S.push(box(5.6, 1.0, 0.75, '#8a5a36', cx, y, cz - 1.8), box(5.9, 0.08, 0.95, '#d0a368', cx, y + 1.0, cz - 1.8))
    for (let i = 0; i < 2; i++) S.push(box(6, 0.06, 0.4, '#a07448', cx, y + 1.35 + i * 0.5, cz - d / 2 + 0.3))
    const bottle = ['#2f8a6a', '#c9792e', '#e8e0c8', '#a8383a', '#3a6fb0']
    for (let i = 0; i < 18; i++) S.push(cyl(0.05, 0.06, 0.28, bottle[i % 5], cx - 2.7 + (i % 9) * 0.66, y + 1.41 + Math.floor(i / 9) * 0.5, cz - d / 2 + 0.3, 6))
    for (let i = 0; i < 4; i++) { const sx = cx - 1.9 + i * 1.25; S.push(cyl(0.05, 0.07, 0.72, '#6e5034', sx, y, cz - 0.95, 5), cyl(0.26, 0.24, 0.1, '#e2674a', sx, y + 0.72, cz - 0.95, 10)) }
    // two tables with parasols on the sand
    for (const [tx, tz, pc] of [[cx - 7, cz + 5, '#e2674a'], [cx + 7.5, cz + 4, '#3f9fb0']] as const) {
      const ty = H(tx, tz)
      S.push(cyl(0.05, 0.05, 2.4, '#e9e2d0', tx, ty, tz, 5), cone(1.5, 0.6, pc, tx, ty + 2.2, tz, 8), cyl(0.6, 0.6, 0.06, '#d0a368', tx, ty + 0.72, tz, 10), cyl(0.05, 0.05, 0.72, '#8a6a44', tx, ty, tz, 5))
      for (let k = 0; k < 2; k++) S.push(cyl(0.22, 0.2, 0.45, '#c8a964', tx + (k ? 1 : -1), ty, tz, 8))
      solids.push({ x: tx, z: tz, r: 0.7 })
    }
    solids.push(...roomWalls(cx, cz, 0, w, d, 1.8), ...wall(cx - 2.7, cz - 1.8, cx + 2.7, cz - 1.8, 0.4))
    const s = sign('Coral Café', 3.2, 0.7, '#f3e3bd', '#a8452e'); s.position.set(cx, y + 2.35, cz + d / 2 + 0.75); group.add(s)
  }
  // the pier: planks, posts and a low rope rail, a wider landing at the end with two lanterns
  {
    const { x: px, z0, z1, w, y } = PIER
    for (let z = z0; z < z1 - 4; z += 0.45) S.push(box(w, 0.08, 0.4, Math.floor(z / 0.45) % 3 ? '#b08a5e' : '#a07a50', px, y - 0.08, z + 0.2))
    for (let z = z1 - 4; z < z1 + 4; z += 0.45) S.push(box(8, 0.08, 0.4, Math.floor(z / 0.45) % 3 ? '#b08a5e' : '#a07a50', px, y - 0.08, z + 0.2))
    for (let z = z0 + 1; z < z1 - 4; z += 3) for (const s of [-1, 1]) { const x = px + s * (w / 2 - 0.1); S.push(cyl(0.12, 0.13, y + 3.2, '#6e5236', x, -2.6, z, 6)); if (z > z0 + 8) S.push(box(0.04, 0.04, 3, '#d8c8a0', x, y + 0.62, z + 1.5)) }
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) S.push(cyl(0.15, 0.15, y + 3.4, '#6e5236', px + sx * 3.9, -2.6, z1 + sz * 3.9, 6))
    for (const s of [-1, 1]) S.push(cyl(0.06, 0.06, 1.6, '#3a3a3a', px + s * 3.7, y, z1 + 3.7, 5), box(0.3, 0.35, 0.3, '#f2c46a', px + s * 3.7, y + 1.6, z1 + 3.7))
  }
  // the lighthouse: banded tower, gallery, glass lamp room and a small store hut
  const LY = H(LIGHT.x, LIGHT.z)
  {
    const bands = 8, tall = 15
    for (let i = 0; i < bands; i++) { const t0 = i / bands, t1 = (i + 1) / bands; S.push(cyl(2.4 - 0.7 * t1, 2.4 - 0.7 * t0, tall / bands, i % 2 ? '#c8443a' : '#f4f1ea', LIGHT.x, LY + t0 * tall, LIGHT.z, 18)) }
    S.push(cyl(2.3, 2.3, 0.25, '#3a3a3a', LIGHT.x, LY + tall, LIGHT.z, 18))
    for (let k = 0; k < 16; k++) { const a = (k / 16) * TAU; S.push(cyl(0.04, 0.04, 0.9, '#3a3a3a', LIGHT.x + Math.cos(a) * 2.15, LY + tall + 0.25, LIGHT.z + Math.sin(a) * 2.15, 4)) }
    S.push(cyl(2.2, 2.2, 0.06, '#3a3a3a', LIGHT.x, LY + tall + 1.1, LIGHT.z, 18), cone(1.6, 1.4, '#c8443a', LIGHT.x, LY + tall + 2.05, LIGHT.z, 14), blob(0.25, 1, 1, 1, '#3a3a3a', LIGHT.x, LY + tall + 3.5, LIGHT.z, 0))
    const dx = -0.6, dz = 0.8, dl = Math.hypot(dx, dz)
    S.push(box(1.0, 2.0, 0.2, '#5a3e2a', LIGHT.x + (dx / dl) * 2.32, LY, LIGHT.z + (dz / dl) * 2.32, Math.atan2(dx, dz)))
    const hx = LIGHT.x + 5.5, hz = LIGHT.z + 3, hy = H(hx, hz)
    S.push(box(3, 2.2, 2.6, '#f4f1ea', hx, hy - 0.3, hz), gable(3, 2.6, 1.0, '#f4f1ea', hx, hy + 1.9, hz)) // walls and the gable ends
    { // a red pitched roof: two slabs from the ridge (along z) out past the walls, and a ridge cap
      const a = Math.atan(1.0 / 1.5), L = Math.hypot(1.5, 1.0) + 0.35, m = L / 2 - 0.05
      for (const s of [-1, 1]) S.push(paint(new THREE.BoxGeometry(L, 0.12, 3.1).rotateZ(-s * a), '#c8443a', hx + s * m * Math.cos(a), hy + 2.9 - m * Math.sin(a) + 0.07, hz))
      S.push(box(0.3, 0.2, 3.1, '#a83a32', hx, hy + 2.88, hz))
    }
    solids.push({ x: LIGHT.x, z: LIGHT.z, r: 2.7 }, ...wall(hx - 1.4, hz, hx + 1.4, hz, 1.3, 1))
  }
  // the shipwreck, heeled over in the shallows
  {
    const W: G[] = [], len = 14
    W.push(box(0.4, 0.4, len, '#4f3c2a', 0, 0, 0))
    for (let i = 0; i < 9; i++) {
      const z = -len / 2 + 1 + i * 1.5, k = 1 - Math.abs(z / (len / 2)) * 0.6
      for (let j = 0; j < 6; j++) { const a0 = (j / 6) * Math.PI * 0.5, a1 = ((j + 1) / 6) * Math.PI * 0.5; for (const s of j < 4 || i % 3 ? [-1, 1] : [1]) W.push(rod(s * Math.sin(a0) * 2.4 * k, 2.6 - Math.cos(a0) * 2.4, z, s * Math.sin(a1) * 2.4 * k, 2.6 - Math.cos(a1) * 2.4, z, 0.1, '#5a4632', 4)) }
    }
    for (let p = 0; p < 5; p++) { const a = (p / 5) * Math.PI * 0.5 + 0.15; W.push(box(0.12, 0.3, len * (p % 2 ? 0.7 : 0.9), p % 2 ? '#6b543c' : '#5f4a34', Math.sin(a) * 2.25 * 0.8, 2.6 - Math.cos(a) * 2.25, p * 0.3)) }
    W.push(box(3.4, 0.12, 3, '#6b543c', 0, 2.5, -3), rod(0, 2.5, 1, 1.6, 8, 2, 0.18, '#4f3c2a'), rod(1.6, 8, 2, 2.0, 9.5, 2.3, 0.14, '#4f3c2a'))
    const m = new THREE.Matrix4().compose(new THREE.Vector3(WRECK.x, -1.4, WRECK.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.08, 0.7, 0.42)), new THREE.Vector3(1, 1, 1))
    for (const g of W) { g.applyMatrix4(m); S.push(g) }
    for (let i = -2; i <= 2; i++) solids.push({ x: WRECK.x + Math.sin(0.7) * i * 2.8, z: WRECK.z + Math.cos(0.7) * i * 2.8, r: 1.7 })
  }
  // the sea cave: rock roof blobs over the channel, and the cliff boulders around its mouth
  {
    const ux = CAVE.ux, uz = CAVE.uz, vx = -uz, vz = ux, R0 = Math.hypot(CAVE.x, CAVE.z)
    const at = (t: number, l: number) => ({ x: (R0 - t) * ux + l * vx, z: (R0 - t) * uz + l * vz })
    for (let t = -2; t <= 18; t += 3.2) { const p = at(t, (r() - 0.5) * 0.8); S.push(blob(1, 5.2, 2.2 + r() * 0.8, 3.2, t < 2 ? '#7b7366' : '#5f584e', p.x, 7.6 + r() * 0.8, p.z)) }
    for (const s of [-1, 1]) for (let t = -4; t <= 16; t += 4) { const p = at(t, s * (4.3 + r())); S.push(blob(1, 2.2, 3 + r() * 2, 2.4, '#7d7468', p.x, 2 + r() * 2, p.z)) }
    for (let t = 2; t <= 14; t += 4) for (const s of [-1, 1]) { const p = at(t, s * 3.6); solids.push({ x: p.x, z: p.z, r: 0.6 }) }
  }
  // the waterfall's lip rocks and the glen's boulders
  for (let k = 0; k < 9; k++) { const a = (k / 9) * TAU; const x = POOL.x + Math.cos(a) * (9.8 + r()), z = POOL.z + Math.sin(a) * (9.8 + r()); if (z < POOL.z - 7) continue; S.push(blob(1, 1.1 + r(), 0.7 + r() * 0.5, 1 + r(), '#7a7468', x, H(x, z) + 0.2, z)) }
  for (const s of [-1, 1]) S.push(blob(1, 1.8, 1.2, 1.4, '#6f685c', POOL.x + s * 2.8, POOL_L + 8.1, POOL.z - 9.6))
  // hammocks: three palms in a row, two hammocks slung between them
  const tan = { x: -Math.sin(HAMMOCK_TH), z: Math.cos(HAMMOCK_TH) }, out = { x: Math.cos(HAMMOCK_TH), z: Math.sin(HAMMOCK_TH) }
  const hPalms: [number, number][] = [-1, 0, 1].map((i) => [HAMMOCK.x - out.x * 2.4 + tan.x * i * 3.8, HAMMOCK.z - out.z * 2.4 + tan.z * i * 3.8])
  for (const i of [0, 1]) {
    const a = hPalms[i], b = hPalms[i + 1], mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2
    S.push(hammockGeo(2.6, 0.45).rotateY(Math.atan2(-(b[1] - a[1]), b[0] - a[0])).translate(mx, H(mx, mz) + 1.05, mz))
  }
  // the hidden cove: a driftwood log, a bottle, the ring's boulders
  {
    const lx = COVE.x + Math.cos(COVE_IN) * 12.6, lz = COVE.z + Math.sin(COVE_IN) * 12.6, ly = H(lx, lz)
    const g = new THREE.CylinderGeometry(0.28, 0.34, 3.2, 8); g.rotateZ(Math.PI / 2)
    S.push(paint(g, '#b8a48a', lx, ly + 0.25, lz, -COVE_IN + Math.PI / 2))
    const bx = COVE.x + Math.cos(COVE_IN + 1.2) * 10, bz = COVE.z + Math.sin(COVE_IN + 1.2) * 10
    S.push(cyl(0.08, 0.1, 0.3, '#5fa08a', bx, H(bx, bz) + 0.05, bz, 6), box(0.1, 0.06, 0.18, '#f3ead0', bx, H(bx, bz) + 0.37, bz))
    for (let k = 0; k < 22; k++) { const a = COVE_IN + 0.4 + (k / 22) * (TAU - 0.8), rr = 20.5 + r() * 2.5, x = COVE.x + Math.cos(a) * rr, z = COVE.z + Math.sin(a) * rr; S.push(blob(1, 2 + r() * 1.5, 1.6 + r() * 1.8, 2 + r() * 1.5, k % 2 ? '#857b6c' : '#9a8f7c', x, H(x, z) - 0.3, z)) }
  }
  // turtle rock on the far islet, the great shell on the small one
  {
    const t = ISLETS[1], ty = H(t.x, t.z)
    S.push(blob(1, 2.2, 0.9, 2.8, '#6f7a5a', t.x, ty + 0.3, t.z), blob(1, 0.6, 0.5, 0.8, '#7f8668', t.x, ty + 0.4, t.z + 3))
    for (const [fx, fz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) S.push(blob(1, 0.9, 0.25, 0.5, '#7f8668', t.x + fx * 2.1, ty + 0.15, t.z + fz * 1.5))
    solids.push({ x: t.x, z: t.z, r: 2.4 })
    const c = ISLETS[2], cy = H(c.x, c.z), prof: THREE.Vector2[] = []
    for (let i = 0; i <= 10; i++) { const u = i / 10; prof.push(new THREE.Vector2(Math.sin(u * Math.PI) * (0.25 + 0.9 * u * (1 - u) * 2.2) + 0.02, u * 2.4)) }
    const sh = new THREE.LatheGeometry(prof, 12); sh.rotateZ(Math.PI / 2 - 0.25)
    S.push(paint(sh, '#f2cdb4', c.x - 1.5, cy + 0.45, c.z - 1.5, 0.6), blob(0.5, 1.3, 0.5, 1, '#f6dccb', c.x - 1.4, cy + 0.3, c.z - 1.4))
  }
  // beach torches along Palm Beach, lit at night
  const glowPts: number[] = [], glowCol: string[] = []
  for (let k = 0; k < 9; k++) {
    const th = Math.PI / 2 - 0.55 + k * 0.14, rr = shoreR(th) - 7, x = Math.cos(th) * rr, z = Math.sin(th) * rr
    if (Math.abs(x - PIER.x) < 3 || (Math.abs(x - CAFE.x) < 6 && Math.abs(z - CAFE.z) < 5)) continue
    const y = H(x, z); S.push(cyl(0.05, 0.07, 1.7, '#6e5034', x, y, z, 5), cyl(0.13, 0.08, 0.25, '#4a3624', x, y + 1.7, z, 6)); glowPts.push(x, y + 2.05, z); glowCol.push('#ffb35c')
  }
  for (let i = 0; i < 12; i++) { glowPts.push(CAFE.x - CAFE.w / 2 + 0.4 + i * ((CAFE.w - 0.8) / 11), CAFE.y + 2.45 - Math.sin((i / 11) * Math.PI) * 0.2, CAFE.z + CAFE.d / 2 + 0.6); glowCol.push(['#ffd27a', '#ff9a8a', '#9ae0ff'][i % 3]) }
  for (const s of [-1, 1]) { glowPts.push(PIER.x + s * 3.7, PIER.y + 1.8, PIER.z1 + 3.7); glowCol.push('#ffd27a') }
  glowPts.push(LIGHT.x + 5.5, H(LIGHT.x + 5.5, LIGHT.z + 3) + 1.4, LIGHT.z + 4.35); glowCol.push('#ffd27a')
  const nightGlow = dots(glowPts, glowCol, 1.4); group.add(nightGlow)
  // a few lights deep in the sea cave that are always faintly there
  const cavePts: number[] = []
  for (let k = 0; k < 40; k++) { const t = 4 + r() * 13, s = r() < 0.5 ? -1 : 1, R0 = Math.hypot(CAVE.x, CAVE.z) - t; cavePts.push(CAVE.ux * R0 + -CAVE.uz * s * (3 + r() * 0.4), 0.6 + r() * 4, CAVE.uz * R0 + CAVE.ux * s * (3 + r() * 0.4)) }
  const caveGlow = dots(cavePts, ['#7ff0e0', '#9fd8ff'], 0.35); group.add(caveGlow)

  group.add(merged(S, MAT))

  // ---------- plants, rocks, coral (instanced, seeded) ----------
  const clear = (x: number, z: number, pad = 0) => {
    if (Math.abs(x - CAFE.x) < CAFE.w / 2 + 3 + pad && Math.abs(z - CAFE.z) < CAFE.d / 2 + 5 + pad) return false
    if (Math.abs(x - PIER.x) < 4 + pad && z > PIER.z0 - 4) return false
    if (Math.hypot(x - POOL.x, z - POOL.z) < 12 + pad || Math.hypot(x - LIGHT.x, z - LIGHT.z) < 9 + pad) return false
    if (Math.hypot(x - ISLES.spawn.x, z - ISLES.spawn.z) < 7 || Math.hypot(x - HILL.x, z - HILL.z) < 6 || Math.hypot(x - HAMMOCK.x, z - HAMMOCK.z) < 6) return false
    if (onTrail(x, z) < 2.2 + pad || lineDist(x, z, secret) < 1.6) return false
    if (Math.hypot(x - COVE.x, z - COVE.z) < 18) return false
    return true
  }
  const slope = (x: number, z: number) => Math.hypot(H(x + 0.7, z) - H(x - 0.7, z), H(x, z + 0.7) - H(x, z - 0.7)) / 1.4
  const palms: THREE.Matrix4[][] = [[], []]
  const addPalm = (x: number, z: number, s: number) => {
    const th = Math.atan2(z, x), k = r() < 0.5 ? 0 : 1
    palms[k].push(place(x, H(x, z) - 0.1, z, -th + (r() - 0.5) * 1.4, s)); solids.push({ x, z, r: 0.3 })
  }
  for (const [x, z] of hPalms) { palms[0].push(place(x, H(x, z) - 0.1, z, -HAMMOCK_TH + Math.PI / 2, 1)); solids.push({ x, z, r: 0.3 }) }
  const nPalm = Math.round(300 * q.trees)
  for (let i = 0, made = 0; i < nPalm * 6 && made < nPalm; i++) {
    const isl = r() < 0.12 ? ISLETS[Math.floor(r() * 3)] : null
    const a = r() * TAU, rr = isl ? Math.sqrt(r()) * isl.r * 0.6 : Math.sqrt(r()) * 135
    const x = (isl?.x ?? 0) + Math.cos(a) * rr, z = (isl?.z ?? 0) + Math.sin(a) * rr, h = H(x, z)
    if (h < 0.45 || h > 9 || slope(x, z) > 0.45 || !clear(x, z)) continue
    if (!isl && h > 4 && r() < 0.7) continue
    addPalm(x, z, 0.8 + r() * 0.5); made++
  }
  // the secret path: palms crowd in on both sides so it only shows once you are on it
  for (let i = 1; i < secret.length; i++) {
    const [ax, az] = secret[i - 1], [bx, bz] = secret[i], len = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / len, nz = (bx - ax) / len
    for (let t = 0; t < len; t += 2.6) for (const s of [-1, 1]) {
      const o = s * (2.6 + r() * 2.2), x = ax + ((bx - ax) * t) / len + nx * o, z = az + ((bz - az) * t) / len + nz * o
      if (H(x, z) > 0.4 && slope(x, z) < 0.8 && Math.hypot(x - COVE.x, z - COVE.z) > 24) addPalm(x, z, 0.75 + r() * 0.4)
    }
  }
  const PALM_MAT = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })
  group.add(instanced(palmGeo(0.9, 6.5), PALM_MAT, palms[0]), instanced(palmGeo(1.6, 8), PALM_MAT, palms[1]))

  const trees: THREE.Matrix4[] = [], bushes: THREE.Matrix4[] = [], ferns: THREE.Matrix4[] = [], blooms: THREE.Matrix4[] = [], bloomC: THREE.Color[] = []
  const nTree = Math.round(110 * q.trees)
  for (let i = 0, made = 0; i < nTree * 8 && made < nTree; i++) {
    const x = HILL.x + (r() - 0.5) * 140, z = HILL.z + (r() - 0.5) * 120, h = H(x, z)
    if (h < 4 || slope(x, z) > 0.8 || !clear(x, z, 1) || Math.hypot(x, z) > 108) continue
    const s = 0.8 + r() * 0.5; trees.push(place(x, h - 0.2, z, r() * TAU, s)); solids.push({ x, z, r: 0.45 * s })
    if (made % 2 === 0) canopies.push({ x, y: h + 6.6 * s, z, r: 2.2 * s })
    made++
  }
  const nBush = Math.round(320 * q.trees)
  for (let i = 0, made = 0; i < nBush * 6 && made < nBush; i++) {
    const glen = r() < 0.25, a = r() * TAU, rr = glen ? 10 + r() * 14 : Math.sqrt(r()) * 110
    const x = (glen ? POOL.x : 0) + Math.cos(a) * rr, z = (glen ? POOL.z : 0) + Math.sin(a) * rr, h = H(x, z)
    if (h < 1.5 || slope(x, z) > 0.9 || (!glen && !clear(x, z)) || ISLES.water(x, z) > h || Math.hypot(x - POOL.x, z - POOL.z) < 10.5) continue
    const fern = r() < 0.5
    ;(fern ? ferns : bushes).push(place(x, h - 0.05, z, r() * TAU, 0.7 + r() * 0.7))
    if (!fern && r() < 0.45) {
      blooms.push(place(x, h + 0.75, z, r() * TAU, 0.9)); bloomC.push(new THREE.Color(['#ff5a6e', '#ffb0c0', '#ff8a3c', '#ffd65a'][Math.floor(r() * 4)]))
      if (flowers.length < 40) flowers.push(new THREE.Vector3(x, h + 1, z))
    }
    made++
  }
  const TREE_MAT = new THREE.MeshLambertMaterial({ vertexColors: true })
  group.add(instanced(jungleTreeGeo(), TREE_MAT, trees), instanced(bushGeo(), TREE_MAT, bushes, false), instanced(fernGeo(), TREE_MAT, ferns, false))
  const bloomGeo = geo([0, 1, 2, 3, 4].map((k) => blob(0.11, 1, 0.6, 1, '#ffffff', Math.cos(k * 1.26) * 0.22, Math.sin(k * 2.1) * 0.12, Math.sin(k * 1.26) * 0.22, 0)))
  const bloomMesh = instanced(bloomGeo, new THREE.MeshLambertMaterial({ vertexColors: true }), blooms, false)
  bloomC.forEach((c, i) => bloomMesh.setColorAt(i, c)); if (bloomMesh.instanceColor) bloomMesh.instanceColor.needsUpdate = true
  group.add(bloomMesh)

  const rocks: THREE.Matrix4[] = []
  for (let k = 0; k < 70; k++) { const th = -Math.PI / 2 + (r() - 0.5) * 1.2, rr = shoreR(th) + (r() - 0.3) * 4, x = Math.cos(th) * rr, z = Math.sin(th) * rr; if (Math.abs((x - CAVE.x) * -CAVE.uz + (z - CAVE.z) * CAVE.ux) < 6) continue; rocks.push(place(x, H(x, z) - 0.3, z, r() * TAU, [1 + r() * 2, 0.8 + r() * 1.6, 1 + r() * 2])) }
  for (let k = 0; k < 26; k++) { const th = r() * TAU, rr = reefR(th) + (r() - 0.5) * 3, x = Math.cos(th) * rr, z = Math.sin(th) * rr; rocks.push(place(x, -0.9, z, r() * TAU, [1 + r() * 1.5, 0.6 + r() * 0.5, 1 + r() * 1.5])) }
  for (let k = 0; k < 18; k++) { const a = r() * TAU, rr = 30 + r() * 12, x = LIGHT.x + Math.cos(a) * rr, z = LIGHT.z + Math.sin(a) * rr; if (H(x, z) < 1) rocks.push(place(x, H(x, z) - 0.2, z, r() * TAU, [1 + r(), 0.7 + r(), 1 + r()])) }
  const rockGeo = new THREE.IcosahedronGeometry(1, 1), rc = new Float32Array(rockGeo.attributes.position.count * 3)
  for (let i = 0; i < rc.length / 3; i++) { const v = 0.48 + 0.12 * Math.sin(i * 1.7); rc[i * 3] = v * 1.05; rc[i * 3 + 1] = v; rc[i * 3 + 2] = v * 0.92 }
  rockGeo.setAttribute('color', new THREE.BufferAttribute(rc, 3))
  group.add(instanced(rockGeo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), rocks))

  const coral: THREE.Matrix4[] = [], coralC: THREE.Color[] = [], CORAL = ['#ff7f6e', '#ffb35c', '#c77dff', '#ffd65a', '#6fe0c8', '#ff9ec7']
  const nCoral = q.mobile ? 220 : 420
  for (let i = 0, made = 0; i < nCoral * 4 && made < nCoral; i++) {
    const near = r(), th = r() * TAU
    const [x, z] = near < 0.55 ? [Math.cos(th) * (reefR(th) - 3 - r() * 26), Math.sin(th) * (reefR(th) - 3 - r() * 26)] : near < 0.8 ? [WRECK.x + (r() - 0.5) * 30, WRECK.z + (r() - 0.5) * 30] : [PIER.x + (r() - 0.5) * 24, PIER.z1 + (r() - 0.5) * 30]
    const h = H(x, z); if (h > -0.5 || h < -2.6) continue
    coral.push(place(x, h, z, r() * TAU, [0.4 + r() * 0.7, 0.3 + r() * 0.8, 0.4 + r() * 0.7])); coralC.push(new THREE.Color(CORAL[Math.floor(r() * CORAL.length)])); made++
  }
  const coralGeo = geo([blob(1, 1, 0.7, 1, '#ffffff', 0, 0.2, 0, 0), blob(0.6, 1, 1.4, 1, '#f0f0f0', 0.5, 0.5, 0.2, 0), blob(0.5, 1, 1.6, 1, '#e8e8e8', -0.4, 0.55, -0.3, 0)])
  const coralMesh = instanced(coralGeo, new THREE.MeshLambertMaterial({ vertexColors: true }), coral, false)
  coralC.forEach((c, i) => coralMesh.setColorAt(i, c)); if (coralMesh.instanceColor) coralMesh.instanceColor.needsUpdate = true
  group.add(coralMesh)

  // ---------- living parts ----------
  // the waterfall: a streaked sheet that scrolls, foam at its foot and a soft mist
  const wc = document.createElement('canvas'); wc.width = 64; wc.height = 256
  { const x = wc.getContext('2d')!; x.fillStyle = 'rgba(220,245,250,0.55)'; x.fillRect(0, 0, 64, 256); for (let i = 0; i < 70; i++) { x.fillStyle = `rgba(255,255,255,${0.25 + r() * 0.6})`; x.fillRect(r() * 64, r() * 256, 1 + r() * 3, 20 + r() * 70) } }
  const wtex = new THREE.CanvasTexture(wc); wtex.wrapS = wtex.wrapT = THREE.RepeatWrapping; wtex.repeat.set(1.5, 2)
  const fallH = POOL_L + 8.1 - POOL_W
  const falls = new THREE.Mesh(new THREE.PlaneGeometry(4.2, fallH, 1, 6), new THREE.MeshBasicMaterial({ map: wtex, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }))
  falls.position.set(POOL.x, POOL_W + fallH / 2, POOL.z - 8.9); falls.rotation.x = -0.12; group.add(falls)
  const foam = new THREE.Mesh(new THREE.CircleGeometry(2.6, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55, depthWrite: false }))
  foam.position.set(POOL.x, POOL_W + 0.03, POOL.z - 7.4); foam.renderOrder = 3; group.add(foam)
  const mist = glow('#e8fbff', 5, 0.35); mist.position.set(POOL.x, POOL_W + 1.4, POOL.z - 7.6); group.add(mist)

  // the lighthouse lamp: glass that glows and two beams that sweep round once lit
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 1.6, 14, 1, true), new THREE.MeshLambertMaterial({ color: '#cfe6ea', emissive: '#ffd88a', emissiveIntensity: 0.1, transparent: true, opacity: 0.75 }))
  glass.position.set(LIGHT.x, LY + 15 + 0.25 + 0.8, LIGHT.z); group.add(glass)
  const lampGlow = glow('#ffe7a8', 7, 0); lampGlow.position.copy(glass.position); group.add(lampGlow)
  const beamGeo = new THREE.ConeGeometry(4, 46, 16, 1, true); beamGeo.translate(0, -23, 0); beamGeo.rotateZ(Math.PI / 2)
  const beamGeo2 = beamGeo.clone().rotateY(Math.PI)
  const beam = new THREE.Mesh(mergeGeometries([beamGeo, beamGeo2]), new THREE.MeshBasicMaterial({ color: '#fff3c4', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }))
  beam.position.copy(glass.position); beam.visible = false; group.add(beam)

  // fish around the pier: they wander until fed, then crowd in where the food fell
  const FISH = 16, fishGeo = geo([blob(1, 0.12, 0.1, 0.3, '#ffffff', 0, 0, 0, 1), paint(new THREE.ConeGeometry(0.1, 0.18, 4).rotateX(-Math.PI / 2).scale(0.3, 1, 1), '#ffffff', 0, 0, -0.34)])
  const fish = new THREE.InstancedMesh(fishGeo, new THREE.MeshLambertMaterial({ vertexColors: true }), FISH)
  const FCOL = ['#ffd23f', '#3fa7ff', '#ff7a3f', '#f4f4f4', '#7affd8']
  for (let i = 0; i < FISH; i++) fish.setColorAt(i, new THREE.Color(FCOL[i % FCOL.length]))
  fish.frustumCulled = false; group.add(fish)
  const feedAt = new THREE.Vector3(PIER.x - 5.5, -0.35, PIER.z1 - 2), home = new THREE.Vector3(PIER.x - 2, -0.9, PIER.z1 - 6)
  const fp = Array.from({ length: FISH }, (_, i) => ({ p: home.clone().add(new THREE.Vector3((r() - 0.5) * 12, -r() * 0.6, (r() - 0.5) * 14)), ph: r() * TAU, sp: 0.5 + r() * 0.5, yaw: 0, i }))
  let feedT = 0

  // sky lanterns released from the pier: up and out over the sea
  const LAN = 6
  const lanGeo = geo([cyl(0.28, 0.2, 0.55, '#ffd9a0', 0, 0, 0, 8), cyl(0.21, 0.21, 0.03, '#8a5a36', 0, 0, 0, 8)])
  const lanterns = new THREE.InstancedMesh(lanGeo, new THREE.MeshBasicMaterial({ vertexColors: true }), LAN); lanterns.frustumCulled = false; group.add(lanterns)
  const lanGlow = dots(new Array(LAN * 3).fill(0), ['#ffb35c'], 2.2); group.add(lanGlow)
  const lan = Array.from({ length: LAN }, () => ({ t: -1, x: 0, z: 0, s: 0 }))
  const hide = new THREE.Matrix4().makeScale(0, 0, 0)
  for (let i = 0; i < LAN; i++) lanterns.setMatrixAt(i, hide)
  let lanNext = 0

  // coconut drinks appear on the counter
  const drinks = new THREE.Mesh(geo([0, 1].flatMap((k) => { const x = CAFE.x - 0.5 + k * 1.0, z = CAFE.z - 1.6, y = CAFE.y + 1.04; return [blob(0.17, 1, 0.95, 1, '#7a5a34', x, y + 0.15, z, 1), cyl(0.012, 0.012, 0.35, k ? '#ff6a7a' : '#5ad0ff', x + 0.05, y + 0.25, z, 4), cone(0.14, 0.06, k ? '#ffd23f' : '#ff7a9a', x + 0.08, y + 0.48, z, 8)] })), MAT)
  drinks.visible = false; group.add(drinks)
  let drinkT = 0, lit = false

  const m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1)
  let clock = 0
  const actions: Record<string, (who: 'me' | 'pal') => string> = {
    drinks: (who) => { drinkT = 90; drinks.visible = true; return who === 'me' ? 'Two coconuts, two straws, one little umbrella each.' : 'Your partner ordered coconut drinks for you both.' },
    lamp: (who) => {
      if (lit) return 'The lamp is already turning, slow and steady.'
      lit = true; beam.visible = true
      return who === 'me' ? 'The lamp turns slowly. Anyone out at sea would know the way home.' : 'The lighthouse lamp is lit. Look up at the point.'
    },
    lantern: (who) => {
      const L = lan[lanNext]; lanNext = (lanNext + 1) % LAN
      L.t = 0; L.x = PIER.x + (who === 'me' ? 1.2 : -1.2); L.z = PIER.z1 + 2; L.s = clock
      return who === 'me' ? 'Your lantern drifts up and out over the sea.' : 'A lantern rises from the end of the pier.'
    },
    fish: (who) => { feedT = 14; return who === 'me' ? 'A scatter of crumbs, and the fish come from everywhere.' : 'Your partner is feeding the fish at the pier.' },
  }

  const update = (dt: number, t: number, _me: THREE.Vector3, night: number) => {
    clock = t
    wtex.offset.y = (t * 0.9) % 1
    ;(foam.material as THREE.MeshBasicMaterial).opacity = 0.45 + 0.12 * Math.sin(t * 3.1)
    mist.material.opacity = 0.25 + 0.1 * Math.sin(t * 1.7)
    ;(nightGlow.material as THREE.PointsMaterial).opacity = smoothstep(0.25, 0.75, night) * (0.85 + 0.15 * Math.sin(t * 7))
    ;(caveGlow.material as THREE.PointsMaterial).opacity = 0.45 + 0.35 * night + 0.1 * Math.sin(t * 0.8)
    const lampK = lit ? 1 : smoothstep(0.4, 0.9, night) * 0.5
    ;(glass.material as THREE.MeshLambertMaterial).emissiveIntensity = 0.1 + lampK * 1.4
    lampGlow.material.opacity = lampK * 0.9
    if (lit) { beam.rotation.y = t * 0.45; (beam.material as THREE.MeshBasicMaterial).opacity = 0.07 + 0.13 * night }
    if (drinkT > 0 && (drinkT -= dt) <= 0) drinks.visible = false

    // fish
    if (feedT > 0) feedT -= dt
    for (const f of fp) {
      const tx = feedT > 0 ? feedAt.x + Math.cos(t * 1.3 + f.ph) * (0.6 + (f.i % 4) * 0.35) : home.x + Math.cos(t * 0.2 * f.sp + f.ph) * 7
      const tz = feedT > 0 ? feedAt.z + Math.sin(t * 1.3 + f.ph) * (0.6 + (f.i % 4) * 0.35) : home.z + Math.sin(t * 0.27 * f.sp + f.ph * 1.3) * 8
      const ty = feedT > 0 ? -0.2 : -0.6 - (f.i % 3) * 0.25
      const k = Math.min(1, dt * (feedT > 0 ? 1.6 : 0.6)), dx = tx - f.p.x, dz = tz - f.p.z
      f.p.x += dx * k; f.p.z += dz * k; f.p.y += (ty - f.p.y) * k
      if (dx * dx + dz * dz > 1e-4) f.yaw = Math.atan2(dx, dz)
      m4.compose(f.p, qq.setFromEuler(e.set(0, f.yaw + Math.sin(t * 8 + f.ph) * 0.2, 0)), one); fish.setMatrixAt(f.i, m4)
    }
    fish.instanceMatrix.needsUpdate = true

    // lanterns
    const gp = lanGlow.geometry.attributes.position as THREE.BufferAttribute
    let any = false
    for (let i = 0; i < LAN; i++) {
      const L = lan[i]
      if (L.t < 0) { gp.setXYZ(i, 0, -999, 0); continue }
      L.t += dt; any = true
      const age = L.t, y = PIER.y + 1.6 + age * 0.7 + Math.min(age, 4) * 0.2
      v.set(L.x + age * 0.35 + Math.sin(age * 0.6 + L.s) * 0.8, y, L.z + age * 0.6)
      const fade = smoothstep(70, 55, age)
      if (age > 70) { L.t = -1; lanterns.setMatrixAt(i, hide); gp.setXYZ(i, 0, -999, 0); continue }
      m4.compose(v, qq.setFromEuler(e.set(Math.sin(age) * 0.08, age * 0.2, 0)), one.set(fade, fade, fade)); lanterns.setMatrixAt(i, m4); one.set(1, 1, 1)
      gp.setXYZ(i, v.x, v.y, v.z)
    }
    lanterns.instanceMatrix.needsUpdate = true; gp.needsUpdate = true
    ;(lanGlow.material as THREE.PointsMaterial).opacity = any ? 0.75 + 0.2 * night : 0
  }

  return { group, solids, canopies, flowers, actions, update }
}
