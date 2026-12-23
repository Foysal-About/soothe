// Edelweiss Valley's meshes: painted ground, the lake, pool, stream and waterfall, the village (chalets, church, café),
// the barn and pasture with its cows, the covered bridge, jetty, lookout and the grotto behind the falls. Everything is
// seeded, so both partners see the same valley.
import * as THREE from 'three'
import { seasonal, type Solid } from '../vegetation'
import type { Sphere } from '../camera'
import type { RealmQuality, RealmScene } from './types'
import { box, cone, cyl, fbm, gable, glow, ground, instanced, lerpRGB, merged, paint, place, rgb, rng, roomWalls, sign, smoothstep, vnoise, wall, water, type RGB } from './kit'
import {
  ALPS, BARN, BRIDGE, CAFE, CAFE_SEAT, CAT, CHALETS, CHURCH, COUNTER, CUCKOO, EDELWEISS, GATE, GROTTO, JETTY, LAKE, LOOK, LP,
  PASTURE, PATHS, POOL, SHRINE, SPAWN, STREAM, STREAM_L, STREAM_W, V, WL, WX, ZC, edge, fromLot, toLot, type Lot,
} from './alps'

type G = THREE.BufferGeometry
type Pt = readonly [number, number]

/** turn parts built around a local origin (front +z) and move them into place */
const at = (parts: G[], x: number, y: number, z: number, yaw = 0) => { for (const g of parts) { g.rotateY(yaw); g.translate(x, y, z) } return parts }
const onLot = (b: Lot, parts: G[]) => at(parts, b.x, b.y, b.z, b.yaw)
/** a box turned about z (roof slabs, rails) */
const tilted = (w: number, h: number, d: number, hex: string, x: number, y: number, z: number, rz: number, ry = 0) => {
  const g = new THREE.BoxGeometry(w, h, d).rotateZ(rz); if (ry) g.rotateY(ry); return paint(g, hex, x, y, z)
}
/** a pitched roof of two slabs over a w-wide house (ridge along z), eaves at y, ridge `rise` higher, overhang o */
function roof(w: number, d: number, y: number, rise: number, o: number, hex: string, x = 0, z = 0): G[] {
  const half = w / 2, k = rise / half, a = Math.atan(k), run = half + o, len = run / Math.cos(a) + 0.2
  return [...[-1, 1].map((s) => tilted(len, 0.22, d + 2 * o, hex, x + (s * run) / 2, y + rise - (k * run) / 2 + 0.12, z, -s * a)), box(0.36, 0.34, d + 2 * o, hex, x, y + rise - 0.02, z)] // ridge cap: covers the notch where the two slabs cross
}
/** a rough rock: an icosahedron pushed about by a hash of each corner (shared corners move together) */
function rockGeo(seed: number, detail = 0): G {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 0.75 + 0.5 * vnoise(x * 3.1 + seed, z * 3.1 + y * 2.3)
    p.setXYZ(i, x * k, y * k * 0.8, z * k)
  }
  g.computeVertexNormals(); return g
}
function polyDist(x: number, z: number, lines: readonly (readonly Pt[])[]) {
  let best = Infinity
  for (const l of lines) for (let i = 0; i < l.length - 1; i++) {
    const [ax, az] = l[i], [bx, bz] = l[i + 1], dx = bx - ax, dz = bz - az
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))), ex = ax + dx * t - x, ez = az + dz * t - z
    best = Math.min(best, ex * ex + ez * ez)
  }
  return Math.sqrt(best)
}
/** a finer piece of ground over a detailed spot (drawn over the main ground, which is sunk under it) */
function patch(h: (x: number, z: number) => number, color: (x: number, z: number, h: number) => RGB, cx: number, cz: number, half: number, cell: number) {
  const n = Math.round((2 * half) / cell) + 1, pos = new Float32Array(n * n * 3), col = new Float32Array(n * n * 3), idx: number[] = []
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = cx - half + i * cell, z = cz - half + j * cell, y = h(x, z), c = color(x, z, y), k = (j * n + i) * 3
    pos[k] = x; pos[k + 1] = y; pos[k + 2] = z; col[k] = c[0]; col[k + 1] = c[1]; col[k + 2] = c[2]
    if (i < n - 1 && j < n - 1) { const a = j * n + i; idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1) }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals()
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }))
  m.receiveShadow = true
  return m
}

const C = {
  grassA: rgb('#6a9838'), grassB: rgb('#9cbf4d'), rock: rgb('#8a867d'), rockD: rgb('#5f5c56'), moss: rgb('#5d7a3c'), snow: rgb('#f2f5fa'),
  path: rgb('#cfbb90'), cobble: rgb('#b4ab9d'), sand: rgb('#bfb193'), bed: rgb('#7c7866'), forest: rgb('#3e6630'),
}
const PLASTER = '#f3eee4', WOOD = '#8b5a33', WOOD_D = '#5f3c22', ROOF = '#5a3b28', SLATE = '#56606b', STONE = '#9c968c', SHUTTER = '#3f6b45', GLASS = '#3f5566'
const FLOWERS = ['#d8324a', '#e0577a', '#f2f2f2', '#e9b52c', '#a05ad0']

export function build(q: RealmQuality): RealmScene {
  const group = new THREE.Group(), solids: Solid[] = [], canopies: Sphere[] = []
  const S: G[] = [], W: G[] = [], lamps: THREE.Sprite[] = [], glows: THREE.Sprite[] = [], roofs: { b: Lot; m: THREE.Mesh }[] = []
  const xz = (b: Lot, lx: number, lz: number) => { const [x, z] = fromLot(b, lx, lz); return { x, z } }
  const xzA = (b: Lot, lx: number, lz: number) => fromLot(b, lx, lz) as [number, number]
  const r = rng(1101), k = Math.max(0.3, Math.min(1, q.trees)) * (q.mobile ? 0.7 : 1)
  const H = ALPS.height

  // ---------------- ground ----------------
  const pathLines = PATHS
  const grot = { x: WX, z: ZC - 5, half: 24 }
  function color(x: number, z: number, h: number): RGB {
    const e = 1.2, sl = Math.hypot(H(x + e, z) - H(x - e, z), H(x, z + e) - H(x, z - e)) / (2 * e)
    const n = fbm(x / 30, z / 30, 2), dr = edge(x, z)
    let c = lerpRGB(C.grassA, C.grassB, smoothstep(0.3, 0.7, n))
    if (dr > -12 && dr < 3) c = lerpRGB(c, C.forest, 0.55 * smoothstep(-12, -2, dr))
    c = lerpRGB(c, lerpRGB(lerpRGB(C.rock, C.rockD, vnoise(x / 7, z / 7)), C.moss, 0.35 * smoothstep(0.55, 0.8, fbm(x / 18, z / 18, 2))), smoothstep(0.8, 1.3, sl))
    c = lerpRGB(c, C.snow, smoothstep(110, 135, h + 40 * (fbm(x / 40 + 5, z / 40, 2) - 0.5)) * (1 - 0.6 * smoothstep(1.8, 3, sl)))
    const ld = Math.hypot(x - LAKE.x, z - LAKE.z)
    if (ld < LAKE.r * 1.3 && h < WL + 0.6) c = lerpRGB(C.sand, C.bed, smoothstep(WL, WL - 1.2, h))
    if (Math.hypot(x - POOL.x, z - POOL.z) < POOL.r + 2) c = lerpRGB(c, C.bed, smoothstep(LP + 0.6, LP - 0.3, h))
    if (h < WL + 30) { const sd = polyDist(x, z, [STREAM]); if (sd < STREAM_W + 1.5) c = lerpRGB(c, C.bed, 1 - smoothstep(STREAM_W - 1, STREAM_W + 1.5, sd)) }
    const pd = polyDist(x, z, pathLines)
    if (pd < 2) c = lerpRGB(c, C.path, (1 - smoothstep(1.0, 2, pd)) * 0.9)
    const dv = Math.hypot(x - V.x, z - V.z)
    if (dv < 16) c = lerpRGB(c, C.cobble, 1 - smoothstep(13, 16, dv))
    if (Math.abs(x - WX) < 3 && z < ZC + 1.5 && z > ZC - 19) c = lerpRGB(C.rockD, C.moss, 0.5 * vnoise(x * 2, z * 2))
    return c
  }
  const sunk = (x: number, z: number) => Math.abs(x - grot.x) < grot.half - 4 && Math.abs(z - grot.z) < grot.half - 4
  group.add(ground({ height: (x, z) => H(x, z) - (sunk(x, z) ? 3 : 0), water: ALPS.water }, color, q.mobile ? 200 : 240))
  group.add(patch(H, color, grot.x, grot.z, grot.half, q.mobile ? 0.9 : 0.6))

  // ---------------- water ----------------
  const lake = water(WL, LAKE.x, LAKE.z, { r: LAKE.r }, '#4a8fa3')
  group.add(lake, water(LP, POOL.x, POOL.z, { r: POOL.r }, '#4f98aa'))
  {
    // the stream: one continuous ribbon (overlapping water looks darker), not over the pool or lake
    const pts: { x: number; z: number; y: number }[] = []
    for (let i = 0; i < STREAM.length - 1; i++) {
      const [ax, az] = STREAM[i], [bx, bz] = STREAM[i + 1], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 2)
      for (let s = 0; s < n; s++) { const t = s / n; pts.push({ x: ax + (bx - ax) * t, z: az + (bz - az) * t, y: STREAM_L[i] + (STREAM_L[i + 1] - STREAM_L[i]) * t }) }
    }
    const keep = pts.filter((p) => Math.hypot(p.x - POOL.x, p.z - POOL.z) > POOL.r - 1 && Math.hypot(p.x - LAKE.x, p.z - LAKE.z) > LAKE.r - 1)
    const pos: number[] = [], idx: number[] = []
    keep.forEach((p, i) => {
      const a = keep[Math.max(0, i - 1)], b = keep[Math.min(keep.length - 1, i + 1)], tx = b.x - a.x, tz = b.z - a.z, l = Math.hypot(tx, tz) || 1
      const nx = -tz / l, nz = tx / l
      pos.push(p.x + nx * STREAM_W, p.y, p.z + nz * STREAM_W, p.x - nx * STREAM_W, p.y, p.z - nz * STREAM_W)
      if (i < keep.length - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    })
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals()
    const m = new THREE.Mesh(g, lake.material); m.renderOrder = 2; group.add(m)
  }

  // ---------------- waterfall ----------------
  const lipY = H(WX + 8, ZC - 5), fallH = lipY - LP
  const fallTex = (() => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 256; const x = c.getContext('2d')!, fr = rng(77)
    x.fillStyle = 'rgba(220,240,250,0.55)'; x.fillRect(0, 0, 64, 256)
    for (let i = 0; i < 90; i++) { x.fillStyle = `rgba(255,255,255,${0.25 + fr() * 0.6})`; x.fillRect(fr() * 64, fr() * 256, 1 + fr() * 3, 20 + fr() * 70) }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1.5, fallH / 14); return t
  })()
  const falls = new THREE.Mesh(new THREE.PlaneGeometry(6, fallH), new THREE.MeshBasicMaterial({ map: fallTex, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }))
  falls.position.set(WX, LP + fallH / 2, ZC + 5.2); falls.renderOrder = 3; group.add(falls)
  const foam = [0, 1, 2].map((i) => { const s = glow('#ffffff', 3.5, 0.5); s.position.set(WX - 1.8 + i * 1.8, LP + 0.6, ZC + 5.6); group.add(s); return s })
  S.push(paint(rockGeo(3).scale(5.2, 1.4, 4.6), '#77736b', WX, lipY - 0.6, ZC + 1.6))

  // ---------------- the grotto behind the falls ----------------
  {
    const F = GROTTO.y, z0 = ZC + 1
    for (let u = -0.5; u < GROTTO.room + GROTTO.rr + 1; u += 2.5) {
      const z = z0 - u - 1.25, top = Math.max(H(WX - 6.5, z), H(WX + 6.5, z), F + 6) + 0.5, h = top - (F + 4.2)
      const g = new THREE.BoxGeometry(13, h, 2.7, 3, 2, 1), p = g.attributes.position
      for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setY(i, y + (y < 0 ? 0.5 * (vnoise(p.getX(i) + u, u * 0.7) - 0.5) : 0)) }
      S.push(paint(g, '#5e5b55', WX, F + 4.2 + h / 2, z))
      canopies.push({ x: WX, y: F + 4.2 + 2.2, z, r: 2.3 })
    }
    // moss, pebbles and a few glowing stones in the round room
    const rz = z0 - GROTTO.room
    for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; S.push(paint(rockGeo(i).scale(0.9, 0.7, 0.9), i % 2 ? '#56704a' : '#6b6862', WX + Math.cos(a) * 3.9, F + 0.2, rz + Math.sin(a) * 3.9)) }
    S.push(cyl(1.2, 1.2, 0.06, '#3f7f8f', WX + 1.4, F, rz - 1.2, 16))
    for (let i = 0; i < 5; i++) { const s = glow(i % 2 ? '#9fe8ff' : '#c8ffd8', 0.7, 0.8); s.position.set(WX - 2 + i, F + 0.35 + (i % 3) * 0.6, rz - 2.4 + (i % 2)); group.add(s); glows.push(s) }
  }

  // ---------------- buildings ----------------
  function chalet(b: Lot, i: number) {
    const w = b.w, d = b.d, P: G[] = [], WN: G[] = [], roofC = i % 2 ? ROOF : '#6b4631', wood = i % 3 ? WOOD : '#9a6437'
    P.push(box(w, 4.2, d, PLASTER, 0, -1.2, 0), box(w + 0.14, 2.6, d + 0.14, wood, 0, 3, 0), box(w + 0.3, 0.18, d + 0.3, WOOD_D, 0, 2.92, 0))
    P.push(gable(w + 0.14, d + 0.14, 2.4, wood, 0, 5.6, 0), ...roof(w, d, 5.6, 2.4, 1.4, roofC))
    P.push(box(0.7, 1.8, 0.7, STONE, w / 4, 6.4, -d / 4))
    const fz = d / 2 + 0.08
    P.push(box(1.1, 2.1, 0.12, '#6a3d22', 0, 0, fz))
    for (const sx of [-1, 1]) {
      const x = (sx * w) / 4 + sx * 0.4
      WN.push(box(1.0, 1.2, 0.12, GLASS, x, 1.0, fz), box(1.0, 1.1, 0.12, GLASS, x, 3.55, fz + 0.05))
      P.push(box(0.42, 1.3, 0.1, SHUTTER, x - 0.75, 0.95, fz + 0.03), box(0.42, 1.3, 0.1, SHUTTER, x + 0.75, 0.95, fz + 0.03))
      P.push(box(1.3, 0.22, 0.32, WOOD_D, x, 0.82, fz + 0.16))
      for (let f = 0; f < 5; f++) P.push(box(0.2, 0.2, 0.2, FLOWERS[(f + i) % 4], x - 0.5 + f * 0.25, 1.02, fz + 0.18))
      WN.push(box(0.12, 1.0, 1.0, GLASS, sx * (w / 2 + 0.08), 3.6, 0))
    }
    // balcony with a flower box all along it
    P.push(box(w - 0.8, 0.12, 1.1, WOOD_D, 0, 2.95, fz + 0.55), box(w - 0.8, 0.85, 0.08, wood, 0, 3.05, fz + 1.08))
    P.push(box(w - 1.2, 0.24, 0.3, WOOD_D, 0, 3.92, fz + 1.2))
    for (let f = 0; f < Math.floor(w * 2.4); f++) P.push(box(0.22, 0.22, 0.22, FLOWERS[(f * 7 + i) % 5], -w / 2 + 0.85 + f * 0.41, 4.13, fz + 1.2 + (f % 2) * 0.06))
    S.push(...onLot(b, P)); W.push(...onLot(b, WN))
    solids.push(...roomWalls(b.x, b.z, b.yaw, w, d, 0))
  }
  CHALETS.forEach(chalet)

  // church: a white nave, a bell tower behind it with an open belfry, and a slate spire
  let bell: THREE.Mesh
  {
    const b = CHURCH, P: G[] = [], WN: G[] = [], nz = 2.5, nl = 15, tz = -7
    P.push(box(9, 8.2, nl, PLASTER, 0, -1.2, nz), gable(9, nl, 3.6, PLASTER, 0, 7, nz), ...roof(9, nl, 7, 3.6, 0.6, SLATE, 0, nz))
    P.push(box(4, 16.2, 4, PLASTER, 0, -1.2, tz), box(4.3, 0.35, 4.3, STONE, 0, 15, tz))
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) P.push(box(0.6, 3.2, 0.6, PLASTER, sx * 1.7, 15.3, tz + sz * 1.7))
    P.push(box(4.4, 0.5, 4.4, STONE, 0, 18.5, tz), paint(new THREE.ConeGeometry(3.1, 8, 4).rotateY(Math.PI / 4), SLATE, 0, 23, tz))
    P.push(cyl(0.05, 0.05, 1.6, '#c9a548', 0, 27, tz), box(0.8, 0.08, 0.08, '#c9a548', 0, 28.1, tz))
    for (const ry of [0, Math.PI / 2, -Math.PI / 2]) {
      const g = [paint(new THREE.CylinderGeometry(0.85, 0.85, 0.12, 20).rotateX(Math.PI / 2), '#2c3b52', 0, 12.4, 2.06), box(0.08, 0.6, 0.05, '#d9b54a', 0, 12.4, 2.14), box(0.45, 0.08, 0.05, '#d9b54a', 0.2, 12.4, 2.14)]
      P.push(...at(g, 0, 0, tz, ry))
    }
    P.push(box(1.9, 3, 0.16, '#6b4226', 0, 0, nz + nl / 2 + 0.06), paint(new THREE.CylinderGeometry(0.95, 0.95, 0.16, 12, 1, false, 0, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI / 2), '#6b4226', 0, 3, nz + nl / 2 + 0.06))
    P.push(box(4, 0.25, 1.6, STONE, 0, -0.05, nz + nl / 2 + 0.8), paint(new THREE.CircleGeometry(0.8, 16), '#5d7fa3', 0, 5.6, nz + nl / 2 + 0.03))
    for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) WN.push(box(0.14, 2.6, 1, '#6f8aa8', sx * 4.55, 2.2, nz - 4.5 + i * 4.5))
    S.push(...onLot(b, P)); W.push(...onLot(b, WN))
    const [nx, nzW] = fromLot(b, 0, nz), [tx, tzW] = fromLot(b, 0, tz)
    solids.push(...roomWalls(nx, nzW, b.yaw, 9, nl, 0), ...roomWalls(tx, tzW, b.yaw, 4, 4, 0))
    const bg = [cyl(0.3, 0.68, 0.95, '#b08a3a', 0, -1.15, 0, 16), cyl(0.32, 0.32, 0.25, '#9c7a30', 0, -0.25, 0, 12), box(1.6, 0.18, 0.18, '#4a3322', 0, -0.05, 0)]
    bell = merged(bg, undefined, false); bell.position.set(tx, b.y + 17.9, tzW); bell.rotation.set(0, b.yaw, 0, 'YXZ'); group.add(bell)
  }

  // the cheese café: walk in, sit at the table, wind the cuckoo clock, order a hot chocolate
  let cuckoo: THREE.Mesh, cuckooBase: THREE.Vector3, cuckooOut: THREE.Vector3
  const steam: THREE.Sprite[] = []
  {
    const b = CAFE, w = b.w, d = b.d, P: G[] = [], WN: G[] = [], R: G[] = [], h = 3.4, t = 0.25
    P.push(box(w, 0.06, d, '#a87a4e', 0, -0.03, 0), box(w + 0.4, 1.2, d + 0.4, STONE, 0, -1.2, 0))
    P.push(box(w, h, t, PLASTER, 0, 0, -d / 2 + t / 2), box(t, h, d, PLASTER, -w / 2 + t / 2, 0, 0), box(t, h, d, PLASTER, w / 2 - t / 2, 0, 0))
    const dw = 0.8
    P.push(box(w / 2 - dw, h, t, PLASTER, -(w / 2 + dw) / 2, 0, d / 2 - t / 2), box(w / 2 - dw, h, t, PLASTER, (w / 2 + dw) / 2, 0, d / 2 - t / 2), box(2 * dw, h - 2.3, t, PLASTER, 0, 2.3, d / 2 - t / 2))
    P.push(box(w + 0.1, 0.4, d + 0.1, WOOD, 0, h, 0), gable(w + 0.1, d + 0.1, 2.4, WOOD, 0, h + 0.4, 0))
    R.push(...roof(w, d, h + 0.4, 2.4, 1.2, ROOF))
    for (const sx of [-1, 1]) {
      WN.push(box(1.6, 1.3, t + 0.08, GLASS, sx * 3.2, 1.0, d / 2 - t / 2), box(t + 0.08, 1.3, 1.6, GLASS, sx * (w / 2 - t / 2), 1.0, -1.5))
      P.push(box(1.8, 0.2, 0.35, WOOD_D, sx * 3.2, 0.82, d / 2 + 0.12))
      for (let f = 0; f < 6; f++) P.push(box(0.2, 0.2, 0.2, FLOWERS[f % 4], sx * 3.2 - 0.75 + f * 0.3, 1.02, d / 2 + 0.14))
    }
    // inside: counter, shelves of cheese wheels, a bench and tables, a rug
    const [cx, cz] = [COUNTER.lx, COUNTER.lz]
    P.push(box(4.2, 1.05, 0.8, '#7a4d2c', cx, 0, cz), box(4.4, 0.06, 0.9, '#c8a479', cx, 1.05, cz))
    for (let s = 0; s < 3; s++) {
      P.push(box(4, 0.06, 0.4, WOOD_D, cx, 1.3 + s * 0.6, -d / 2 + t + 0.2))
      for (let c = 0; c < 6; c++) P.push(cyl(0.24, 0.24, 0.16, c % 3 ? '#f0c35a' : '#e7a93c', cx - 1.6 + c * 0.64, 1.36 + s * 0.6, -d / 2 + t + 0.2, 12))
    }
    P.push(cyl(0.07, 0.06, 0.12, '#f4efe6', cx - 0.8, 1.11, cz + 0.1, 8), paint(new THREE.SphereGeometry(0.22, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), '#e8d6c0', cx + 1.2, 1.11, cz))
    const [sx0, sz0] = [CAFE_SEAT.lx, CAFE_SEAT.lz]
    P.push(box(2, 0.08, 0.5, WOOD, sx0, 0.41, sz0 - 0.1), box(2, 0.7, 0.08, WOOD, sx0, 0.45, sz0 - 0.38), box(0.08, 0.41, 0.45, WOOD_D, sx0 - 0.9, 0, sz0 - 0.1), box(0.08, 0.41, 0.45, WOOD_D, sx0 + 0.9, 0, sz0 - 0.1))
    P.push(box(1.7, 0.06, 0.8, '#a06a3e', sx0, 0.74, sz0 + 0.95), cyl(0.07, 0.07, 0.74, WOOD_D, sx0, 0, sz0 + 0.95, 6), box(1.5, 0.01, 0.4, '#d9534f', sx0, 0.78, sz0 + 0.95))
    for (const [tx, tz] of [[-2.6, 1.6], [1.4, 1.4]]) {
      P.push(cyl(0.55, 0.55, 0.06, '#a06a3e', tx, 0.72, tz, 14), cyl(0.06, 0.06, 0.72, WOOD_D, tx, 0, tz, 6))
      for (const o of [-1, 1]) P.push(box(0.42, 0.06, 0.42, WOOD, tx + o * 0.85, 0.44, tz), box(0.06, 0.5, 0.42, WOOD, tx + o * 1.05, 0.44, tz))
      solids.push({ ...xz(b, tx, tz), r: 0.6 })
    }
    P.push(box(3.2, 0.015, 2.2, '#b8443a', -0.6, 0.03, 0.4))
    // the cuckoo clock on the left wall
    const ix = -w / 2 + t
    P.push(box(0.22, 0.8, 0.6, '#5a361e', ix + 0.11, 1.6, CUCKOO.lz), ...at([gable(0.75, 0.3, 0.32, '#3e2414', 0, 0, 0)], ix + 0.14, 2.4, CUCKOO.lz, Math.PI / 2))
    P.push(paint(new THREE.CylinderGeometry(0.2, 0.2, 0.04, 16).rotateZ(Math.PI / 2), '#f3ead8', ix + 0.24, 1.75, CUCKOO.lz), box(0.04, 0.32, 0.18, '#2a170c', ix + 0.24, 2.05, CUCKOO.lz))
    for (const o of [-0.12, 0.12]) P.push(cyl(0.004, 0.004, 0.6, '#3a2a1a', ix + 0.15, 0.85, CUCKOO.lz + o, 3), cone(0.05, 0.18, '#6b4a2a', ix + 0.15, 0.7, CUCKOO.lz + o, 6))
    const sg = sign('Käserei Café', 2.6, 0.55, '#3d5a3a', '#f6ecd6')
    const [sx, sz] = fromLot(b, 0, d / 2 + 0.16); sg.position.set(sx, b.y + 2.75, sz); sg.rotation.y = b.yaw; group.add(sg)
    S.push(...onLot(b, P)); W.push(...onLot(b, WN))
    const cafeRoof = merged(onLot(b, R)); group.add(cafeRoof); roofs.push({ b, m: cafeRoof })
    solids.push(...roomWalls(b.x, b.z, b.yaw, w, d, 1.6), ...wall(...xzA(b, cx - 2, cz), ...xzA(b, cx + 2, cz), 0.45, 0.6))
    // the bird (pops out) and the steam over the counter
    const bird = [paint(new THREE.SphereGeometry(0.08, 8, 6).scale(1.3, 1, 1), '#e7c13d', 0, 0, 0), paint(new THREE.ConeGeometry(0.025, 0.08, 6).rotateZ(-Math.PI / 2), '#e86a2c', 0.12, 0.01, 0), box(0.04, 0.12, 0.1, '#7a4ab0', -0.1, -0.01, 0)]
    cuckoo = merged(bird, undefined, false)
    const [bx, bz] = fromLot(b, ix + 0.12, CUCKOO.lz), [ox, oz] = fromLot(b, ix + 0.42, CUCKOO.lz)
    cuckooBase = new THREE.Vector3(bx, b.y + 2.05, bz); cuckooOut = new THREE.Vector3(ox, b.y + 2.05, oz)
    cuckoo.position.copy(cuckooBase); cuckoo.rotation.y = b.yaw; cuckoo.visible = false; group.add(cuckoo)
    const [mx, mz] = fromLot(b, cx - 0.8, cz + 0.1)
    for (let i = 0; i < 3; i++) { const s = glow('#ffffff', 0.35, 0); s.position.set(mx, b.y + 1.3, mz); s.userData.base = s.position.clone(); group.add(s); steam.push(s) }
  }

  // the hay barn: open the big door and walk in; a cat sleeps on the bales
  {
    const b = BARN, w = b.w, d = b.d, P: G[] = [], R: G[] = [], h = 4.5, t = 0.3, bw = '#7a4f2e'
    P.push(box(w + 0.4, 1.4, d + 0.4, STONE, 0, -1.4, 0), box(w, 0.05, d, '#a08458', 0, -0.02, 0))
    P.push(box(w, h, t, bw, 0, 0, -d / 2 + t / 2), box(t, h, d, bw, -w / 2 + t / 2, 0, 0), box(t, h, d, bw, w / 2 - t / 2, 0, 0))
    P.push(box(w / 2 - 2, h, t, bw, -(w / 2 + 2) / 2, 0, d / 2 - t / 2), box(w / 2 - 2, h, t, bw, (w / 2 + 2) / 2, 0, d / 2 - t / 2), box(4, h - 3.6, t, bw, 0, 3.6, d / 2 - t / 2))
    for (let i = 0; i < 7; i++) P.push(box(0.08, h, 0.06, '#5a3820', -w / 2 + 1 + i * ((w - 2) / 6), 0, d / 2 + 0.02))
    P.push(gable(w, d, 3.2, bw, 0, h, 0), box(2.8, 3.4, 0.12, '#8e5a33', -3.6, 0, d / 2 + 0.6))
    R.push(...roof(w, d, h, 3.2, 1.2, '#6a4430'))
    for (let i = 0; i < 9; i++) { const x = -w / 2 + 1.2 + (i % 5) * 1.25, y = Math.floor(i / 5) * 0.6; P.push(box(1.2, 0.6, 0.8, i % 2 ? '#d8b75e' : '#cfae55', x, y, -d / 2 + 1)) }
    for (let i = 0; i < 4; i++) P.push(paint(new THREE.CylinderGeometry(0.7, 0.7, 1.2, 14).rotateZ(Math.PI / 2), '#d6b45c', w / 2 - 1.6, 0.7, -3 + i * 1.6))
    P.push(box(2.2, 0.9, 1.6, '#d8b75e', CAT.lx, 0, CAT.lz), cone(1.4, 1.2, '#dcbd66', -2, 0, 2.2, 10))
    // the cat: curled orange tabby
    const cy = 0.9
    P.push(paint(new THREE.SphereGeometry(0.22, 10, 8).scale(1.4, 0.7, 1.1), '#d9893b', CAT.lx, cy + 0.13, CAT.lz), paint(new THREE.SphereGeometry(0.12, 10, 8), '#e09447', CAT.lx + 0.26, cy + 0.16, CAT.lz + 0.08))
    P.push(cone(0.05, 0.09, '#c0742c', CAT.lx + 0.24, cy + 0.25, CAT.lz + 0.02, 4), cone(0.05, 0.09, '#c0742c', CAT.lx + 0.3, cy + 0.25, CAT.lz + 0.14, 4))
    P.push(paint(new THREE.TorusGeometry(0.22, 0.04, 6, 12, Math.PI).rotateX(Math.PI / 2), '#c0742c', CAT.lx - 0.05, cy + 0.06, CAT.lz + 0.05))
    S.push(...onLot(b, P))
    const barnRoof = merged(onLot(b, R)); group.add(barnRoof); roofs.push({ b, m: barnRoof })
    solids.push(...roomWalls(b.x, b.z, b.yaw, w, d, 4), ...wall(...xzA(b, -w / 2 + 1, -d / 2 + 1), ...xzA(b, 0, -d / 2 + 1), 0.5, 0.7), ...wall(...xzA(b, w / 2 - 1.6, -3), ...xzA(b, w / 2 - 1.6, 1.8), 0.7, 0.7), { ...xz(b, CAT.lx, CAT.lz), r: 1.1 }, { ...xz(b, -2, 2.2), r: 1.1 })
  }

  // village fountain, lamps, the shrine, signposts
  {
    const y = H(V.x, V.z)
    S.push(cyl(1.9, 2, 0.7, STONE, V.x, y - 0.1, V.z, 8), cyl(1.7, 1.7, 0.66, '#5aa0b8', V.x, y - 0.1, V.z, 8), cyl(0.25, 0.32, 2, STONE, V.x, y, V.z, 8), cyl(0.4, 0.3, 0.3, STONE, V.x, y + 2, V.z, 8))
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; S.push(box(0.22, 0.22, 0.22, FLOWERS[i % 4], V.x + Math.cos(a) * 1.95, y + 0.62, V.z + Math.sin(a) * 1.95)) }
    solids.push({ x: V.x, z: V.z, r: 2.1 })
    const lampAt: Pt[] = [[V.x + 13, V.z + 5], [V.x - 12, V.z - 6], [V.x + 4, V.z - 14], [V.x - 4, V.z + 14], [22, 50], [-6, -30], [40, 4]]
    for (const [x, z] of lampAt) {
      const ly = H(x, z); S.push(cyl(0.06, 0.08, 3, '#2a2a2a', x, ly, z, 6), box(0.32, 0.4, 0.32, '#2a2a2a', x, ly + 3, z), cone(0.3, 0.25, '#2a2a2a', x, ly + 3.4, z, 4))
      W.push(box(0.26, 0.3, 0.26, '#f3dca0', x, ly + 3.05, z)); solids.push({ x, z, r: 0.2 })
      const s = glow('#ffd58a', 2.2, 0); s.position.set(x, ly + 3.2, z); group.add(s); lamps.push(s)
    }
    const sy = H(SHRINE.x, SHRINE.z)
    S.push(box(0.35, 1.6, 0.35, WOOD_D, SHRINE.x, sy, SHRINE.z), box(0.8, 0.8, 0.5, WOOD, SHRINE.x, sy + 1.6, SHRINE.z), gable(1.1, 0.8, 0.45, ROOF, SHRINE.x, sy + 2.4, SHRINE.z, Math.PI / 2))
    S.push(box(0.5, 0.5, 0.06, '#e9dcbf', SHRINE.x, sy + 1.75, SHRINE.z + 0.26), box(0.08, 0.2, 0.08, '#d8324a', SHRINE.x + 0.25, sy + 1.62, SHRINE.z + 0.2))
    const cand = glow('#ffcf7a', 0.6, 0); cand.position.set(SHRINE.x, sy + 1.9, SHRINE.z + 0.35); group.add(cand); lamps.push(cand)
    solids.push({ x: SHRINE.x, z: SHRINE.z, r: 0.45 })
    // yellow hiking signposts
    for (const [x, z, a] of [[V.x + 15, V.z - 2, 0.4], [LOOK.x + 2, LOOK.z - 3, 2.2], [WX - 12, ZC + 12, -0.5]] as const) {
      const py = H(x, z); S.push(cyl(0.07, 0.07, 2.4, '#8a6a42', x, py, z, 6), ...at([box(0.9, 0.22, 0.04, '#f0c419', 0.4, 1.95, 0), box(0.9, 0.22, 0.04, '#f0c419', -0.35, 1.65, 0)], x, py, z, a))
    }
    const welcome = sign('Edelweiss Valley', 2.2, 0.6, '#f6ecd6', '#3a2a1c'), wy = H(SPAWN.x - 3, SPAWN.z - 3)
    welcome.position.set(SPAWN.x - 3, wy + 1.4, SPAWN.z - 3); welcome.rotation.y = Math.PI / 4; group.add(welcome)
    S.push(cyl(0.07, 0.07, 1.5, WOOD_D, SPAWN.x - 3.9, wy, SPAWN.z - 3, 6), cyl(0.07, 0.07, 1.5, WOOD_D, SPAWN.x - 2.1, wy, SPAWN.z - 3, 6))
  }

  // covered bridge over the stream
  {
    const { x, z, len, w, y } = BRIDGE, P: G[] = []
    P.push(box(len + 1, 0.3, w + 0.4, '#7a5534', 0, -0.3, 0), box(1.6, 1.8, w + 1.4, STONE, -len / 2 - 0.6, -2, 0), box(1.6, 1.8, w + 1.4, STONE, len / 2 + 0.6, -2, 0))
    for (const s of [-1, 1]) {
      P.push(box(len, 1.0, 0.12, WOOD, 0, 0, s * (w / 2 + 0.06)), box(len, 0.25, 0.2, WOOD_D, 0, 2.5, s * (w / 2 + 0.06)))
      for (let i = 0; i <= 6; i++) P.push(box(0.2, 2.6, 0.2, WOOD_D, -len / 2 + (i * len) / 6, 0, s * (w / 2 + 0.06)))
    }
    const rf = roof(w + 0.4, len + 0.6, 2.7, 1.6, 0.5, '#6a4632').map((g) => g.rotateY(Math.PI / 2))
    P.push(...rf, gable(w + 0.4, 0.15, 1.6, WOOD, -len / 2 - 0.2, 2.7, 0, Math.PI / 2), gable(w + 0.4, 0.15, 1.6, WOOD, len / 2 + 0.2, 2.7, 0, Math.PI / 2))
    S.push(...at(P, x, y, z))
    solids.push(...wall(x - len / 2, z - w / 2 - 0.1, x + len / 2, z - w / 2 - 0.1, 0.25), ...wall(x - len / 2, z + w / 2 + 0.1, x + len / 2, z + w / 2 + 0.1, 0.25))
  }

  // jetty with a bench at its end, and the lookout bench, rail and telescope
  function bench(x: number, y: number, z: number, yaw: number) {
    S.push(...at([box(1.9, 0.08, 0.48, WOOD, 0, 0.42, 0), box(1.9, 0.42, 0.06, WOOD, 0, 0.62, -0.26), box(0.08, 0.42, 0.42, WOOD_D, -0.85, 0, 0), box(0.08, 0.42, 0.42, WOOD_D, 0.85, 0, 0), box(0.08, 0.6, 0.06, WOOD_D, -0.85, 0.42, -0.26), box(0.08, 0.6, 0.06, WOOD_D, 0.85, 0.42, -0.26)], x, y, z, yaw))
  }
  {
    const { x0, z0, yaw, len, w, y } = JETTY, P: G[] = []
    P.push(box(w, 0.18, len + 2, '#8a6440', 0, -0.18, len / 2 - 1))
    for (let u = 0; u <= len; u += 3) for (const s of [-1, 1]) P.push(cyl(0.12, 0.12, 3.4, WOOD_D, (s * w) / 2, -3.2, u, 6))
    S.push(...at(P, x0, y, z0, yaw))
    const e = len - 2.4; bench(x0 + Math.sin(yaw) * e, y, z0 + Math.cos(yaw) * e, yaw)
    const sp = ALPS.spots.find((s) => s.key === 'lookoutBench')!, by = H(sp.x, sp.z)
    bench(sp.x, by, sp.z, sp.yaw!)
    const fx = Math.sin(sp.yaw!), fz = Math.cos(sp.yaw!), rx = fz, rz = -fx
    for (let i = -3; i <= 3; i++) { const px = sp.x + fx * 2.6 + rx * i, pz = sp.z + fz * 2.6 + rz * i; S.push(box(0.12, 1.0, 0.12, WOOD_D, px, H(px, pz), pz)) }
    S.push(...at([box(6.2, 0.1, 0.1, WOOD, 0, 0.95, 0), box(6.2, 0.08, 0.08, WOOD, 0, 0.55, 0)], sp.x + fx * 2.6, by, sp.z + fz * 2.6, sp.yaw!))
    const tx = sp.x + rx * 2.2, tz = sp.z + rz * 2.2, ty = H(tx, tz)
    S.push(cyl(0.05, 0.08, 1.2, '#3a3a3a', tx, ty, tz, 6), ...at([paint(new THREE.CylinderGeometry(0.07, 0.11, 0.7, 10).rotateX(Math.PI / 2 - 0.15), '#b08a3a', 0, 0, 0)], tx, ty + 1.3, tz, sp.yaw!))
  }

  // pasture fence (gate on the east side, toward the barn) and its cowbell
  let cowbell: THREE.Mesh
  {
    const n = 52, pts: [number, number, number][] = []
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, x = PASTURE.x + Math.cos(a) * PASTURE.rx, z = PASTURE.z + Math.sin(a) * PASTURE.rz; pts.push([x, H(x, z), z]) }
    for (let i = 0; i < n; i++) {
      const [x, y, z] = pts[i], [x2, y2, z2] = pts[(i + 1) % n]
      S.push(box(0.14, 1.15, 0.14, WOOD_D, x, y - 0.1, z))
      if (i === 0 || i === n - 1) continue // the gate gap
      const len = Math.hypot(x2 - x, z2 - z), ry = Math.atan2(-(z2 - z), x2 - x), rz = Math.atan2(y2 - y, len)
      for (const hh of [0.45, 0.9]) S.push(tilted(Math.hypot(len, y2 - y) + 0.1, 0.07, 0.05, '#a0794c', (x + x2) / 2, (y + y2) / 2 + hh, (z + z2) / 2, rz, ry))
    }
    const gy = H(GATE.x, GATE.z + 2)
    S.push(box(0.22, 1.8, 0.22, WOOD_D, GATE.x, gy, GATE.z + 2), box(0.6, 0.08, 0.08, WOOD_D, GATE.x + 0.3, gy + 1.7, GATE.z + 2))
    cowbell = merged([cyl(0.1, 0.17, 0.26, '#c9a548', 0, -0.36, 0, 10), box(0.04, 0.12, 0.04, '#5a3a22', 0, -0.12, 0)], undefined, false)
    cowbell.position.set(GATE.x + 0.55, gy + 1.66, GATE.z + 2); group.add(cowbell)
  }

  // cows: brown body and a head that grazes (two instanced meshes)
  const COWS = 7, cowM: THREE.Matrix4[] = [], cowYaw: number[] = []
  const headPivot = new THREE.Vector3(0, 1.3, 0.95)
  let cowHeads: THREE.InstancedMesh
  {
    const body: G[] = [box(0.9, 0.8, 1.9, '#7b5a42', 0, 0.75, 0), box(0.5, 0.18, 0.4, '#e9b7a8', 0, 0.62, -0.3), box(0.1, 0.7, 0.1, '#5a4030', 0, 0.75, -1)]
    for (const [lx, lz] of [[-0.3, -0.7], [0.3, -0.7], [-0.3, 0.7], [0.3, 0.7]]) body.push(box(0.2, 0.78, 0.2, '#6b4c38', lx, 0, lz), box(0.22, 0.1, 0.22, '#2e2520', lx, 0, lz))
    body.push(cyl(0.12, 0.16, 0.22, '#c9a548', 0, 0.72, 1.0, 8))
    const head: G[] = [box(0.46, 0.46, 0.55, '#7b5a42', 0, -0.2, 0.28), box(0.42, 0.26, 0.24, '#efe3cf', 0, -0.32, 0.62), box(0.42, 0.1, 0.1, '#2e2520', 0, -0.33, 0.75)]
    head.push(paint(new THREE.ConeGeometry(0.05, 0.22, 6).rotateZ(1.2), '#efe6d2', -0.3, 0.12, 0.15), paint(new THREE.ConeGeometry(0.05, 0.22, 6).rotateZ(-1.2), '#efe6d2', 0.3, 0.12, 0.15))
    head.push(box(0.2, 0.1, 0.12, '#6b4c38', -0.32, -0.05, 0.12), box(0.2, 0.1, 0.12, '#6b4c38', 0.32, -0.05, 0.12))
    const cr = rng(31)
    for (let i = 0; i < COWS; i++) {
      let x = 0, z = 0
      do { const a = cr() * Math.PI * 2, d = Math.sqrt(cr()) * 0.72; x = PASTURE.x + Math.cos(a) * PASTURE.rx * d; z = PASTURE.z + Math.sin(a) * PASTURE.rz * d } while (cowM.some((m) => Math.hypot(m.elements[12] - x, m.elements[14] - z) < 3.5))
      const yaw = cr() * Math.PI * 2; cowYaw.push(yaw); cowM.push(place(x, H(x, z), z, yaw)); solids.push({ x, z, r: 1 })
    }
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true })
    cowHeads = instanced(merged(head, mat).geometry, mat, cowM); cowHeads.frustumCulled = false
    group.add(instanced(merged(body, mat).geometry, mat, cowM), cowHeads)
  }

  // ---------------- trees, rocks, flowers ----------------
  const blocked: { x: number; z: number; r: number }[] = [
    { x: V.x, z: V.z, r: 48 }, { x: LAKE.x, z: LAKE.z, r: LAKE.r * 1.25 }, { x: WX, z: ZC + 6, r: 24 }, { x: LOOK.x, z: LOOK.z, r: 12 },
    { x: SPAWN.x, z: SPAWN.z, r: 10 }, { x: BRIDGE.x, z: BRIDGE.z, r: 12 }, { x: PASTURE.x, z: PASTURE.z, r: 30 }, { x: BARN.x, z: BARN.z, r: 14 },
    { x: SHRINE.x, z: SHRINE.z, r: 5 }, { x: EDELWEISS.x, z: EDELWEISS.z, r: 6 }, { x: JETTY.x0, z: JETTY.z0, r: 8 },
  ]
  const clear = (x: number, z: number, pad: number) => !blocked.some((b) => Math.hypot(x - b.x, z - b.z) < b.r + pad) && polyDist(x, z, PATHS) > 3 + pad && polyDist(x, z, [STREAM]) > STREAM_W + 3 + pad
  const spruce: THREE.Matrix4[] = [], leafy: THREE.Matrix4[] = []
  const tryTree = (x: number, z: number, collide: boolean) => {
    const s = 0.8 + r() * 0.9, m = place(x, H(x, z) - 0.2, z, r() * 6.28, s)
    if (r() < 0.78) spruce.push(m); else leafy.push(m)
    if (collide) solids.push({ x, z, r: 0.35 * s })
  }
  for (let i = 0, n = Math.round(260 * k); i < n * 6 && spruce.length + leafy.length < n; i++) { // a forest belt at the foot of the cliffs
    const x = (r() - 0.5) * 440, z = (r() - 0.5) * 400 + 40, dr = edge(x, z)
    if (dr > -12 && dr < 1 && clear(x, z, 0)) tryTree(x, z, true)
  }
  for (let i = 0, n = Math.round(70 * k), c = 0; i < n * 10 && c < n; i++) { // scattered over the meadows, a few in small clumps
    const x = (r() - 0.5) * 400, z = (r() - 0.5) * 360 + 40
    if (edge(x, z) < -12 && clear(x, z, 2)) { tryTree(x, z, true); c++ }
  }
  for (let i = 0, n = Math.round(420 * k), c = 0; i < n * 8 && c < n; i++) { // up on the high shoulders, beyond the cliffs (no colliders)
    const a = r() * Math.PI * 2, d = 230 + r() * 160, x = Math.cos(a) * d, z = Math.sin(a) * d * 0.9 + 40, dr = edge(x, z)
    if (dr < 45 || dr > 120) continue
    const sl = Math.hypot(H(x + 1, z) - H(x - 1, z), H(x, z + 1) - H(x, z - 1)) / 2, y = H(x, z)
    if (sl < 1.1 && y < 150) { spruce.push(place(x, y - 0.3, z, r() * 6.28, 1 + r())); c++ }
  }
  const treeMat = seasonal(new THREE.MeshLambertMaterial({ vertexColors: true }))
  const spruceG = merged([cyl(0.14, 0.24, 1.6, '#5a3d28', 0, 0, 0, 6), cone(1.7, 3.2, '#2d5733', 0, 1.2, 0, 8), cone(1.35, 2.8, '#336238', 0, 2.8, 0, 8), cone(0.95, 2.4, '#3a6d3f', 0, 4.3, 0, 8), cone(0.5, 1.6, '#3f7442', 0, 5.8, 0, 7)], treeMat).geometry
  const leafyG = merged([cyl(0.15, 0.25, 2.4, '#6a4a30', 0, 0, 0, 6), paint(rockGeo(9, 1).scale(1.9, 1.6, 1.9), '#5f8f3a', 0, 3.4, 0), paint(rockGeo(4, 1).scale(1.3, 1.2, 1.3), '#6d9c40', 0.6, 4.4, 0.3)], treeMat).geometry
  group.add(instanced(spruceG, treeMat, spruce), instanced(leafyG, treeMat, leafy))

  const rocks: THREE.Matrix4[] = []
  for (let i = 0, c = 0; i < 2000 && c < Math.round(90 * k); i++) {
    const x = (r() - 0.5) * 440, z = (r() - 0.5) * 400 + 40, dr = edge(x, z)
    if (dr < -14 || dr > 30 || !clear(x, z, -1)) continue
    const s = 0.5 + r() * (dr > 0 ? 3 : 1.4); rocks.push(place(x, H(x, z) - s * 0.3, z, r() * 6, [s * (0.8 + r() * 0.6), s, s * (0.8 + r() * 0.6)])); c++
    if (dr < 1.5 && s > 0.8) solids.push({ x, z, r: s * 0.85 })
  }
  for (let i = 0; i < 6; i++) { // rocks around the edelweiss
    const a = i * 1.1, x = EDELWEISS.x + Math.cos(a) * 3.2, z = EDELWEISS.z + Math.sin(a) * 3.2, s = 0.7 + (i % 3) * 0.35
    rocks.push(place(x, H(x, z) - 0.2, z, a, s)); solids.push({ x, z, r: s * 0.8 })
  }
  group.add(instanced(paint(rockGeo(5), '#8b877e'), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), rocks))
  for (let i = 0; i < 12; i++) { const a = i * 2.39, d = 0.4 + (i % 4) * 0.4, x = EDELWEISS.x + Math.cos(a) * d, z = EDELWEISS.z + Math.sin(a) * d; S.push(paint(new THREE.OctahedronGeometry(0.09).scale(1, 0.4, 1), '#f7f7f2', x, H(x, z) + 0.14, z), cyl(0.012, 0.012, 0.14, '#8fa07a', x, H(x, z), z, 3)) }

  const fl: THREE.Matrix4[] = [], flc: THREE.Color[] = [], flowers: THREE.Vector3[] = []
  for (let i = 0, c = 0, n = Math.round(2400 * k); i < n * 4 && c < n; i++) {
    const cxp = (r() - 0.5) * 400, czp = (r() - 0.5) * 360 + 40
    if (edge(cxp, czp) > -4 || !clear(cxp, czp, -2)) continue
    const tone = new THREE.Color(FLOWERS[Math.floor(r() * FLOWERS.length)])
    for (let j = 0; j < 8; j++) { const x = cxp + (r() - 0.5) * 3, z = czp + (r() - 0.5) * 3; fl.push(place(x, H(x, z) + 0.12, z, r() * 6, 0.7 + r() * 0.6)); flc.push(tone); c++ }
    if (flowers.length < 30 && r() < 0.2) flowers.push(new THREE.Vector3(cxp, H(cxp, czp) + 0.6, czp))
  }
  const flowerMesh = instanced(paint(new THREE.OctahedronGeometry(0.08).scale(1, 0.5, 1), '#ffffff'), new THREE.MeshLambertMaterial({ vertexColors: true }), fl, false)
  flc.forEach((c, i) => flowerMesh.setColorAt(i, c)); if (flowerMesh.instanceColor) flowerMesh.instanceColor.needsUpdate = true
  group.add(flowerMesh)
  flowers.push(new THREE.Vector3(EDELWEISS.x, H(EDELWEISS.x, EDELWEISS.z) + 0.6, EDELWEISS.z))

  // ---------------- merge the static village ----------------
  const MAT = new THREE.MeshLambertMaterial({ vertexColors: true })
  group.add(merged(S, MAT))
  const WIN = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#ffcf86', emissiveIntensity: 0 })
  group.add(merged(W, WIN, false))

  // ---------------- actions and the clock ----------------
  let now = 0, bellAt = -99, cuckooAt = -99, cocoaAt = -99, cowAt = -99
  const pal = (who: 'me' | 'pal', mine: string, theirs: string) => (who === 'me' ? mine : theirs)
  const actions: RealmScene['actions'] = {
    bell: (who) => { bellAt = now; return pal(who, 'The bell rings out across the valley, slow and bright.', 'Your partner rings the church bell. It carries all the way to the lake.') },
    cuckoo: (who) => { cuckooAt = now; return pal(who, 'Cuckoo! The little bird pops out to say hello.', 'Your partner wound the cuckoo clock. Cuckoo!') },
    cocoa: (who) => { cocoaAt = now; return pal(who, 'A hot chocolate with a swirl of cream. Careful, it is warm.', 'Your partner ordered a hot chocolate.') },
    cowbell: (who) => { cowAt = now; return pal(who, 'Clang, clang. The cows lift their heads and amble closer.', 'Your partner rang the cowbell. The cows look up.') },
  }
  const tmp = new THREE.Matrix4(), rot = new THREE.Matrix4(), rx = new THREE.Matrix4(), pivot = new THREE.Matrix4().makeTranslation(headPivot.x, headPivot.y, headPivot.z)
  const pitch = new Float32Array(COWS).fill(0.6), turn = new Float32Array(COWS)
  const update = (dt: number, t: number, me: THREE.Vector3, night: number) => {
    now = t
    fallTex.offset.y = (fallTex.offset.y + dt * 1.6) % 1
    foam.forEach((s, i) => { s.material.opacity = 0.35 + 0.2 * Math.sin(t * 3 + i * 2); s.scale.setScalar(3.2 + 0.5 * Math.sin(t * 2.3 + i)) })
    const kb = t - bellAt; bell.rotation.x = kb < 10 ? 0.55 * Math.sin(kb * 3.1) * Math.exp(-kb * 0.33) : 0
    const kc = t - cowAt; cowbell.rotation.z = kc < 6 ? 0.6 * Math.sin(kc * 9) * Math.exp(-kc * 0.6) : 0
    const ku = t - cuckooAt, out = ku < 4 ? smoothstep(0, 0.3, ku) * (1 - smoothstep(3.4, 4, ku)) : 0
    cuckoo.visible = out > 0.01; if (cuckoo.visible) { cuckoo.position.lerpVectors(cuckooBase, cuckooOut, out); cuckoo.position.y += 0.03 * Math.abs(Math.sin(ku * 6)) }
    const kk = t - cocoaAt
    steam.forEach((s, i) => { const ph = (t * 0.5 + i / 3) % 1; s.position.copy(s.userData.base as THREE.Vector3); s.position.y += ph * 0.5; s.material.opacity = kk < 14 ? 0.35 * Math.sin(ph * Math.PI) * (1 - smoothstep(11, 14, kk)) : 0 })
    for (let i = 0; i < COWS; i++) {
      const called = t - cowAt < 9, e = 1 - Math.exp(-dt * 1.5)
      pitch[i] += ((called ? -0.15 : 0.45 + 0.4 * Math.sin(t * 0.35 + i * 1.7)) - pitch[i]) * e
      const m = cowM[i], want = called ? Math.max(-0.6, Math.min(0.6, wrap(Math.atan2(GATE.x - m.elements[12], GATE.z - m.elements[14]) - cowYaw[i]))) : 0.25 * Math.sin(t * 0.2 + i)
      turn[i] += (want - turn[i]) * e
      tmp.copy(m).multiply(pivot).multiply(rot.makeRotationY(turn[i])).multiply(rx.makeRotationX(Math.max(0, pitch[i])))
      cowHeads.setMatrixAt(i, tmp)
    }
    cowHeads.instanceMatrix.needsUpdate = true
    for (const { b, m } of roofs) { const [lx, lz] = toLot(b, me.x, me.z); m.visible = !(Math.abs(lx) < b.w / 2 && Math.abs(lz) < b.d / 2 && me.y < b.y + 3) }
    WIN.emissiveIntensity = 0.05 + night * 1.1
    for (const s of lamps) s.material.opacity = night * 0.85
    for (const s of glows) s.material.opacity = 0.45 + 0.35 * night + 0.1 * Math.sin(t * 2 + s.position.x)
  }
  return { group, solids, canopies, flowers, actions, update }
}
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
