// Frostfall Peaks' meshes: snowy ground, the frozen lake's ice, the steaming hot spring, the log lodge with its fire, the
// ice-fishing hut, the old cable-car station, Lantern Peak's cairn, the ice cave and its crystals, the frozen waterfall and
// the secret passage to a hidden hollow. Seeded, so both partners see the same mountains.
import * as THREE from 'three'
import type { Solid } from '../vegetation'
import type { Sphere } from '../camera'
import type { RealmQuality, RealmScene } from './types'
import { box, cone, cyl, fbm, gable, glow, ground, instanced, lerpRGB, merged, paint, place, rgb, rng, roomWalls, sign, smoothstep, vnoise, water, type RGB } from './kit'
import {
  CAVE, FALLS, FIRE, FIRESIDE, HUT, ICE, LAKE, LAKE_BENCH, LODGE, PASSAGE, PATHS, PEAK, PEAKS, PEAK_TH0, SPAWN, SPRING, STATION, STOVE, WS,
  cutAt, cutFloor, cutUV, edge, fromLot, lakeD, toLot, type Cut, type Lot,
} from './peaks'

type G = THREE.BufferGeometry
type Pt = readonly [number, number]

const at = (parts: G[], x: number, y: number, z: number, yaw = 0) => { for (const g of parts) { g.rotateY(yaw); g.translate(x, y, z) } return parts }
const onLot = (b: Lot, parts: G[]) => at(parts, b.x, b.y, b.z, b.yaw)
const tilted = (w: number, h: number, d: number, hex: string, x: number, y: number, z: number, rz: number) => paint(new THREE.BoxGeometry(w, h, d).rotateZ(rz), hex, x, y, z)
function roof(w: number, d: number, y: number, rise: number, o: number, hex: string, lift = 0): G[] {
  const half = w / 2, k = rise / half, a = Math.atan(k), run = half + o, len = run / Math.cos(a) + 0.2
  return [...[-1, 1].map((s) => tilted(len, 0.24, d + 2 * o, hex, (s * run) / 2, y + rise - (k * run) / 2 + 0.12 + lift, 0, -s * a)), box(0.36 + lift, 0.36, d + 2 * o, hex, 0, y + rise - 0.02 + lift, 0)] // ridge cap: covers the notch where the two slabs cross (a lifted snow layer gets a wider one, so the caps never share a face)
}
/** colour a geometry by height: `low` at its bottom to `high` above `from` (0..1 of its height) — snow on top */
function snowy(g: G, low: string, high: string, from = 0.55): G {
  const out = paint(g, low); out.computeBoundingBox()
  const bb = out.boundingBox!, p = out.attributes.position, c = out.attributes.color, a = new THREE.Color(low), b = new THREE.Color(high), t = new THREE.Color()
  for (let i = 0; i < p.count; i++) { t.copy(a).lerp(b, smoothstep(from, from + 0.2, (p.getY(i) - bb.min.y) / (bb.max.y - bb.min.y || 1))); c.setXYZ(i, t.r, t.g, t.b) }
  return out
}
function rockGeo(seed: number, detail = 0): G {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 0.75 + 0.5 * vnoise(x * 3.1 + seed, z * 3.1 + y * 2.3); p.setXYZ(i, x * k, y * k * 0.8, z * k) }
  g.computeVertexNormals(); return g
}
/** a round rod from a to b */
function rod(a: THREE.Vector3, b: THREE.Vector3, r: number, hex: string, seg = 5): G {
  const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r, r, d.length(), seg)
  g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), new THREE.Vector3(1, 1, 1)))
  return paint(g, hex)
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
  snow: rgb('#eef3f9'), snowB: rgb('#d9e4ef'), rock: rgb('#6e6b69'), rockD: rgb('#4d4b4c'), path: rgb('#c9d2dc'), wet: rgb('#5a4d45'),
  ice: rgb('#b9d7ea'), under: rgb('#355a76'),
}
const LOG = '#7a5234', LOG_D = '#5a3a24', STONE = '#8d8984', GLASS = '#3d5163', SNOW = '#f3f6fa', ROOF = '#4a3426'

export function build(q: RealmQuality): RealmScene {
  const group = new THREE.Group(), solids: Solid[] = [], canopies: Sphere[] = []
  const S: G[] = [], W: G[] = [], L: G[] = [], I: G[] = [], X: G[] = []
  const flames: THREE.Sprite[] = [], smoke: THREE.Sprite[] = [], steam: THREE.Sprite[] = [], kettle: THREE.Sprite[] = [], lanterns: THREE.Sprite[] = [], nightGlow: THREE.Sprite[] = [], crystalGlow: THREE.Sprite[] = []
  const r = rng(2202), k = Math.max(0.3, Math.min(1, q.trees)) * (q.mobile ? 0.7 : 1)
  const H = PEAKS.height
  const pathLines = PATHS

  // ---------------- ground ----------------
  function color(x: number, z: number, h: number): RGB {
    const e = 1, sl = Math.hypot(H(x + e, z) - H(x - e, z), H(x, z + e) - H(x, z - e)) / (2 * e)
    let c = lerpRGB(C.snow, C.snowB, smoothstep(0.35, 0.75, fbm(x / 25, z / 25, 2)))
    const rock = smoothstep(0.95, 1.5, sl) * (0.6 + 0.4 * smoothstep(0.3, 0.6, fbm(x / 9 + 3, z / 9, 2)))
    c = lerpRGB(c, lerpRGB(C.rock, C.rockD, vnoise(x / 6, z / 6)), rock)
    if (lakeD(x, z) < 1) c = C.under
    const sd = Math.hypot(x - SPRING.x, z - SPRING.z) / SPRING.r
    if (sd < 1.7) c = lerpRGB(C.wet, c, smoothstep(1.1, 1.7, sd))
    const pd = polyDist(x, z, pathLines)
    if (pd < 1.8) c = lerpRGB(c, C.path, 1 - smoothstep(1.0, 1.8, pd))
    for (const cu of [CAVE, PASSAGE]) {
      const { u, v } = cutUV(cu, x, z)
      if (u > -0.5 && u < cu.room + cu.rr && (Math.abs(v) < cu.hw + 1 || Math.hypot(v, u - cu.room) < cu.rr + 1) && Math.abs(h - cutFloor(cu, u)) < 0.3) c = cu === CAVE ? C.ice : C.snow
    }
    return c
  }
  const pk = { x: PEAK.x, z: PEAK.z, half: PEAK.r0 + 6 }, cv = { ...cutAt(CAVE, 14), half: 24 }, ps = { ...cutAt(PASSAGE, 16), half: 26 }
  const patches = [pk, cv, ps]
  const sunk = (x: number, z: number) => patches.some((p) => Math.abs(x - p.x) < p.half - 4 && Math.abs(z - p.z) < p.half - 4)
  group.add(ground({ height: (x, z) => (lakeD(x, z) < 1 ? ICE - 0.4 : H(x, z) - (sunk(x, z) ? 3 : 0)), water: PEAKS.water }, color, q.mobile ? 200 : 240))
  for (const p of patches) group.add(patch(H, color, p.x, p.z, p.half, q.mobile ? 1 : p === pk ? 0.7 : 0.6))

  // ---------------- the frozen lake ----------------
  {
    const shape = new THREE.Shape()
    for (let i = 0; i < 120; i++) {
      const t = (i / 120) * Math.PI * 2, cx = Math.cos(t) * LAKE.rx, cz = Math.sin(t) * LAKE.rz
      let lo = 0.5, hi = 1.6; for (let it = 0; it < 22; it++) { const m = (lo + hi) / 2; if (lakeD(LAKE.x + cx * m, LAKE.z + cz * m) < 1) lo = m; else hi = m }
      const x = LAKE.x + cx * lo, z = LAKE.z + cz * lo; if (i) shape.lineTo(x, -z); else shape.moveTo(x, -z)
    }
    const g = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2)
    const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d')!, cr = rng(5)
    x.fillStyle = '#cfe6f3'; x.fillRect(0, 0, 512, 512)
    for (let i = 0; i < 60; i++) { x.fillStyle = `rgba(${cr() < 0.5 ? '255,255,255' : '150,195,220'},${0.08 + cr() * 0.12})`; x.beginPath(); x.ellipse(cr() * 512, cr() * 512, 20 + cr() * 70, 8 + cr() * 30, cr() * 3, 0, Math.PI * 2); x.fill() }
    x.strokeStyle = 'rgba(255,255,255,0.55)'; x.lineWidth = 1.2
    for (let i = 0; i < 26; i++) { let px = cr() * 512, py = cr() * 512, a = cr() * 6.28; x.beginPath(); x.moveTo(px, py); for (let s = 0; s < 8; s++) { a += (cr() - 0.5) * 1.2; px += Math.cos(a) * 18; py += Math.sin(a) * 18; x.lineTo(px, py) } x.stroke() }
    const tex = new THREE.CanvasTexture(c); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(1 / 26, 1 / 26); tex.colorSpace = THREE.SRGBColorSpace
    const ice = new THREE.Mesh(g, new THREE.MeshPhongMaterial({ map: tex, color: '#e4f2fa', specular: '#ffffff', shininess: 90 }))
    ice.position.y = ICE + 0.01; ice.receiveShadow = true; group.add(ice)
  }

  // ---------------- the hot spring ----------------
  group.add(water(WS, SPRING.x, SPRING.z, { r: SPRING.r }, '#5fb7b3'))
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + r() * 0.2, d = SPRING.r + 0.6 + r() * 0.8, x = SPRING.x + Math.cos(a) * d, z = SPRING.z + Math.sin(a) * d, s = 0.5 + r() * 0.6
    S.push(paint(rockGeo(i).scale(s * 1.3, s, s), i % 3 ? '#5e534c' : '#6b6560', x, H(x, z) + 0.1, z))
  }
  for (let i = 0; i < 8; i++) { const s = glow('#ffffff', 3, 0); s.userData.p = [SPRING.x + (r() - 0.5) * 10, SPRING.z + (r() - 0.5) * 10, r()]; group.add(s); steam.push(s) }

  // ---------------- the lodge ----------------
  let lodgeRoof: THREE.Mesh, fireLight: THREE.PointLight
  {
    const b = LODGE, w = b.w, d = b.d, P: G[] = [], R: G[] = [], WN: G[] = [], h = 3.6, lr = 0.22
    P.push(box(w + 0.6, 1.2, d + 0.6, STONE, 0, -1.2, 0), box(w - 0.3, 0.05, d - 0.3, '#9a6e45', 0, -0.02, 0))
    // log walls: logs run past the corners; the front leaves a door
    const logX = (y: number, z: number, x0: number, x1: number) => paint(new THREE.CylinderGeometry(lr, lr, x1 - x0, 7).rotateZ(Math.PI / 2), y % 0.84 < 0.42 ? LOG : LOG_D, (x0 + x1) / 2, y, z)
    const logZ = (y: number, x: number) => paint(new THREE.CylinderGeometry(lr, lr, d + 0.6, 7).rotateX(Math.PI / 2), y % 0.84 < 0.42 ? LOG_D : LOG, x, y + 0.21, 0)
    for (let y = lr; y < h; y += 0.42) {
      P.push(logX(y, -d / 2 + lr, -w / 2 - 0.3, w / 2 + 0.3), logZ(y, -w / 2 + lr), logZ(y, w / 2 - lr))
      if (y < 2.4) P.push(logX(y, d / 2 - lr, -w / 2 - 0.3, -0.9), logX(y, d / 2 - lr, 0.9, w / 2 + 0.3))
      else P.push(logX(y, d / 2 - lr, -w / 2 - 0.3, w / 2 + 0.3))
    }
    P.push(gable(w, 0.4, 2.8, LOG, 0, h, d / 2 - 0.2), gable(w, 0.4, 2.8, LOG, 0, h, -d / 2 + 0.2))
    R.push(...roof(w, d, h, 2.8, 1.1, ROOF), ...roof(w, d, h, 2.8, 1.15, SNOW, 0.2))
    P.push(box(1.6, h + 4.4, 1.1, STONE, 0, -0.5, -d / 2 - 0.2), box(1.8, 0.25, 1.3, '#6d6a66', 0, h + 3.9, -d / 2 - 0.2))
    // windows (front pair, two each side) and the door
    for (const sx of [-1, 1]) {
      WN.push(box(1.3, 1.1, 0.6, GLASS, sx * 3.6, 1.1, d / 2 - lr))
      for (const z of [-2.2, 1.8]) WN.push(box(0.6, 1.1, 1.2, GLASS, sx * (w / 2 - lr), 1.1, z))
      P.push(box(1.5, 0.12, 0.3, LOG_D, sx * 3.6, 1.0, d / 2 + 0.05), box(1.5, 0.12, 0.3, LOG_D, sx * 3.6, 2.25, d / 2 + 0.05))
    }
    P.push(box(1.7, 0.12, 2, '#8d6a48', 0, -0.06, d / 2 + 0.9), box(w + 0.6, 0.2, 1.8, '#8d6a48', 0, -0.2, d / 2 + 1.1))
    P.push(box(0.1, 1.7, 0.08, '#c7473b', 2.2, 0, d / 2 + 0.25), box(0.1, 1.7, 0.08, '#c7473b', 2.4, 0, d / 2 + 0.28))
    for (const sx of [-1, 1]) { P.push(box(0.3, 0.42, 0.3, '#2b2b2b', sx * 1.4, 2.2, d / 2 + 0.25)); WN.push(box(0.22, 0.3, 0.22, '#f3dca0', sx * 1.4, 2.25, d / 2 + 0.25)) }
    // inside: the fireplace, a rug, a bench facing the fire, two tables, the stove and its kettle
    const fz = FIRE.lz
    P.push(box(0.75, 1.9, 1.1, STONE, -1.025, 0, -d / 2 + 0.75), box(0.75, 1.9, 1.1, STONE, 1.025, 0, -d / 2 + 0.75), box(1.3, 0.9, 1.1, STONE, 0, 1.0, -d / 2 + 0.75))
    P.push(box(3.0, 0.2, 1.3, LOG_D, 0, 1.9, -d / 2 + 0.75), box(1.3, 1.0, 0.1, '#17110d', 0, 0, -d / 2 + 0.3), box(1.3, 0.05, 1.1, '#2a2420', 0, 0, -d / 2 + 0.75))
    P.push(box(3, 0.08, 1.2, '#7d7a75', 0, 0, fz + 1.0), paint(new THREE.CylinderGeometry(0.08, 0.08, 0.8, 6).rotateZ(Math.PI / 2), '#5a3a24', 0, 0.28, fz - 0.05), paint(new THREE.CylinderGeometry(0.08, 0.08, 0.8, 6).rotateZ(Math.PI / 2).rotateY(0.5), '#4a2f1d', 0, 0.36, fz - 0.05))
    P.push(box(3.6, 0.02, 2.4, '#a33b35', 0, 0.02, FIRESIDE.lz + 0.3), box(3, 0.03, 1.8, '#e6d5b5', 0, 0.02, FIRESIDE.lz + 0.3))
    P.push(...at([box(2, 0.08, 0.5, LOG, 0, 0.42, 0), box(2, 0.5, 0.08, LOG, 0, 0.5, -0.26), box(0.1, 0.42, 0.42, LOG_D, -0.9, 0, 0), box(0.1, 0.42, 0.42, LOG_D, 0.9, 0, 0)], FIRESIDE.lx, 0, FIRESIDE.lz, Math.PI))
    for (const [tx, tz] of [[-3.8, 1.6], [3.4, 1.8]]) {
      P.push(box(1.8, 0.08, 0.9, '#8a5c38', tx, 0.72, tz), box(0.12, 0.72, 0.7, LOG_D, tx - 0.7, 0, tz), box(0.12, 0.72, 0.7, LOG_D, tx + 0.7, 0, tz))
      for (const o of [-1, 1]) P.push(box(1.8, 0.08, 0.35, LOG, tx, 0.42, tz + o * 0.85), box(1.6, 0.42, 0.1, LOG_D, tx, 0, tz + o * 0.85))
      solids.push({ ...xz(b, tx, tz), r: 0.9 }, { ...xz(b, tx - 0.8, tz), r: 0.6 }, { ...xz(b, tx + 0.8, tz), r: 0.6 })
    }
    P.push(box(0.9, 0.85, 0.7, '#2a2a2c', STOVE.lx, 0, STOVE.lz), cyl(0.09, 0.09, 3.2, '#2a2a2c', STOVE.lx, 0.85, STOVE.lz - 0.2, 8))
    P.push(paint(new THREE.SphereGeometry(0.17, 10, 8).scale(1, 0.8, 1), '#b8463d', STOVE.lx + 0.1, 1.0, STOVE.lz + 0.1), paint(new THREE.CylinderGeometry(0.02, 0.04, 0.22, 6).rotateZ(-0.9), '#b8463d', STOVE.lx + 0.3, 1.06, STOVE.lz + 0.1))
    P.push(box(2.2, 0.06, 0.32, LOG_D, STOVE.lx - 0.6, 1.6, -d / 2 + 0.5))
    for (let i = 0; i < 5; i++) P.push(cyl(0.06, 0.055, 0.12, ['#e9e2d4', '#c7473b', '#3f6b8a'][i % 3], STOVE.lx - 1.4 + i * 0.4, 1.66, -d / 2 + 0.5, 8))
    S.push(...onLot(b, P)); W.push(...onLot(b, WN))
    lodgeRoof = merged(onLot(b, R)); group.add(lodgeRoof)
    solids.push(...roomWalls(b.x, b.z, b.yaw, w, d, 1.8), { ...xz(b, -0.9, -d / 2 + 0.8), r: 0.6 }, { ...xz(b, 0.9, -d / 2 + 0.8), r: 0.6 }, { ...xz(b, STOVE.lx, STOVE.lz), r: 0.55 })
    const [fx, fzW] = fromLot(b, FIRE.lx, FIRE.lz + 0.15)
    for (let i = 0; i < 3; i++) { const s = glow(i === 1 ? '#ffd27a' : '#ff8a3a', 0.9, 0); s.position.set(fx + (i - 1) * 0.22, b.y + 0.55, fzW); group.add(s); flames.push(s) }
    fireLight = new THREE.PointLight('#ff9a4a', 0, 13, 1.6); fireLight.position.set(fx, b.y + 1.1, fzW); group.add(fireLight)
    const [cx, cz] = fromLot(b, 0, -d / 2 - 0.2)
    for (let i = 0; i < 4; i++) { const s = glow('#d9dde2', 1.6, 0); s.userData.base = new THREE.Vector3(cx, b.y + h + 4.2, cz); group.add(s); smoke.push(s) }
    const [kx, kz] = fromLot(b, STOVE.lx + 0.3, STOVE.lz + 0.1)
    for (let i = 0; i < 3; i++) { const s = glow('#ffffff', 0.35, 0); s.userData.base = new THREE.Vector3(kx, b.y + 1.15, kz); group.add(s); kettle.push(s) }
    for (const sx of [-1, 1]) { const [lx, lz] = fromLot(b, sx * 1.4, d / 2 + 0.25); const s = glow('#ffcf7a', 1.4, 0); s.position.set(lx, b.y + 2.4, lz); group.add(s); nightGlow.push(s) }
    const sg = sign('Frostfall Lodge', 2.6, 0.55, '#4a3426', '#f6ecd6'), [sx, sz] = fromLot(b, 0, d / 2 + 0.08)
    sg.position.set(sx, b.y + 2.95, sz); sg.rotation.y = b.yaw; group.add(sg)
  }
  function xz(b: Lot, lx: number, lz: number) { const [x, z] = fromLot(b, lx, lz); return { x, z } }

  // ---------------- ice-fishing hut, out on the ice ----------------
  {
    const b = HUT, P: G[] = []
    P.push(box(b.w, 2.1, b.d, '#a8433a', 0, 0, 0), box(0.8, 1.7, 0.06, '#6b2a24', 0, 0, b.d / 2 + 0.02), ...roof(b.w, b.d, 2.1, 0.9, 0.3, SNOW))
    P.push(gable(b.w, b.d, 0.9, '#a8433a', 0, 2.1, 0), box(0.5, 0.4, 0.06, GLASS, 0.75, 1.2, b.d / 2 + 0.03))
    P.push(paint(new THREE.CircleGeometry(0.4, 16).rotateX(-Math.PI / 2), '#1e3a52', 0.9, 0.025, b.d / 2 + 1.4), cyl(0.18, 0.2, 0.45, LOG, -0.3, 0, b.d / 2 + 1.5, 8), cyl(0.015, 0.015, 1.2, '#5a3a24', 0.7, 0.4, b.d / 2 + 1.2, 4))
    S.push(...onLot(b, P)); solids.push(...roomWalls(b.x, b.z, b.yaw, b.w, b.d, 0))
  }

  // ---------------- the old cable-car station, its cable up into the mountains ----------------
  {
    const b = STATION, P: G[] = [], w = b.w, d = b.d
    P.push(box(w, 3, d, '#a6a29b', 0, -1.2, 0), box(w + 0.1, 2.4, d + 0.1, LOG, 0, 1.8, 0), ...roof(w, d, 4.2, 1.6, 0.6, SNOW), gable(w, d, 1.6, LOG, 0, 4.2, 0))
    P.push(box(2.2, 2.4, 0.12, '#3f5a6b', 0, 0, d / 2 + 0.02), box(3, 0.5, 0.06, '#c7473b', 0, 2.6, d / 2 + 0.08))
    for (const sx of [-1, 1]) W.push(box(1.2, 0.9, 0.14, GLASS, sx * 2.8, 2.4, d / 2 + 0.02))
    P.push(paint(new THREE.TorusGeometry(1.4, 0.12, 6, 20).rotateX(Math.PI / 2), '#3a3a3a', 0, 4.8, -d / 2 - 0.9), box(0.3, 4.8, 0.3, '#3a3a3a', 0, 0, -d / 2 - 0.9))
    S.push(...onLot(b, P)); solids.push(...roomWalls(b.x, b.z, b.yaw, w, d, 0))
    const [px, pz] = fromLot(b, 0, -75), py = H(px, pz)
    const top = new THREE.Vector3(px, py + 16, pz)
    S.push(...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, c]) => { const [lx, lz] = fromLot(b, a * 1.4, -75 + c * 1.4); return rod(new THREE.Vector3(lx, H(lx, lz) - 1, lz), top, 0.12, '#3a3a3a', 4) }))
    S.push(...at([box(3.4, 0.3, 0.4, '#3a3a3a', 0, 0, 0)], px, py + 16, pz, b.yaw))
    for (const sx of [-1, 1]) {
      const [ax, az] = fromLot(b, sx * 1.3, -d / 2 - 0.9), [bx, bz] = fromLot(b, sx * 1.5, -75)
      S.push(rod(new THREE.Vector3(ax, b.y + 4.8, az), new THREE.Vector3(bx, py + 16, bz), 0.04, '#2a2a2a', 4))
    }
    const [mx, mz] = fromLot(b, 1.4, -28), my = b.y + 4.8 + ((py + 16 - (b.y + 4.8)) * (28 - d / 2 - 0.9)) / (75 - d / 2 - 0.9)
    S.push(...at([cyl(0.04, 0.04, 1.4, '#2a2a2a', 0, -1.4, 0, 4), box(2.2, 1.9, 1.6, '#c7473b', 0, -3.3, 0), box(2.3, 0.2, 1.7, SNOW, 0, -1.42, 0)], mx, my, mz, b.yaw))
    W.push(...at([box(2.24, 0.7, 1.3, GLASS, 0, -2.4, 0)], mx, my, mz, b.yaw))
  }

  // ---------------- Lantern Peak: the cairn, a lantern on a post, a flat rock to rest on ----------------
  const cairnBase = 11, cairnMax = 10
  let cairn: THREE.InstancedMesh
  {
    const dx = Math.cos(PEAK_TH0), dz = Math.sin(PEAK_TH0), cx = PEAK.x - dx * 3.9, cz = PEAK.z - dz * 3.9, y0 = H(cx, cz), cr = rng(9), mats: THREE.Matrix4[] = []
    let y = y0
    for (let i = 0; i < cairnBase + cairnMax; i++) {
      const layer = i < 6 ? 0 : i < 10 ? 1 : 2 + Math.floor((i - 10) / 2), rad = Math.max(0, 0.75 - layer * 0.18), a = i * 2.3, s = Math.max(0.16, 0.42 - layer * 0.04)
      y = y0 + layer * 0.32 + 0.12
      mats.push(place(cx + Math.cos(a) * rad * cr(), y, cz + Math.sin(a) * rad * cr(), cr() * 6, [s * 1.3, s * 0.7, s]))
    }
    cairn = instanced(paint(rockGeo(2), '#77736f'), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), mats)
    cairn.count = cairnBase; cairn.frustumCulled = false; group.add(cairn); solids.push({ x: cx, z: cz, r: 0.9 })
    const sx = PEAK.x - dz * 2.6, sz = PEAK.z + dx * 2.6, sy = H(sx, sz)
    S.push(cyl(0.07, 0.08, 2.4, LOG_D, sx, sy, sz, 6), box(0.36, 0.42, 0.36, '#2b2b2b', sx, sy + 2.4, sz), cone(0.3, 0.25, '#2b2b2b', sx, sy + 2.82, sz, 4))
    L.push(box(0.26, 0.3, 0.26, '#f3dca0', sx, sy + 2.46, sz)); solids.push({ x: sx, z: sz, r: 0.2 })
    const lg = glow('#ffcf7a', 2.4, 0); lg.position.set(sx, sy + 2.6, sz); group.add(lg); nightGlow.push(lg)
    const ps = sign('Lantern Peak', 1.4, 0.4, '#f6ecd6', '#3a2a1c'), qx = PEAK.x + dz * 2.6, qz = PEAK.z - dx * 2.6, qy = H(qx, qz)
    ps.position.set(qx, qy + 1.5, qz); ps.rotation.y = Math.atan2(dx, dz); group.add(ps)
    S.push(cyl(0.06, 0.06, 1.3, LOG_D, qx, qy, qz, 6))
    const rs = PEAKS.spots.find((s) => s.key === 'summitRock')!
    S.push(paint(rockGeo(7).scale(1.2, 0.35, 0.7), '#7a7672', rs.x, H(rs.x, rs.z) + 0.1, rs.z))
  }

  // ---------------- cuts: the ice cave roof and its crystals; the passage's snow arches and the hollow ----------------
  function roofOver(c: Cut, y: number, hw: number, wide: number, hex: string, sphere: number) {
    const sx = -c.dz, sz = c.dx
    for (let u = -0.5; u < c.room + c.rr + 1; u += 2.5) {
      const p = cutAt(c, u + 1.25), inRoom = u > c.room - c.rr - 2, half = inRoom ? wide : hw
      const top = Math.max(H(p.x + sx * (half + 0.5), p.z + sz * (half + 0.5)), H(p.x - sx * (half + 0.5), p.z - sz * (half + 0.5)), y + 3) + 0.5, h = top - y
      const g = new THREE.BoxGeometry(2 * half, h, 2.8, 4, 2, 1), pp = g.attributes.position
      for (let i = 0; i < pp.count; i++) { const yy = pp.getY(i); if (yy < 0) pp.setY(i, yy + 0.6 * (vnoise(pp.getX(i) * 0.7 + u, u * 0.5) - 0.5)) }
      S.push(...at([paint(g, hex)], p.x, y + h / 2, p.z, Math.atan2(c.dx, c.dz)))
      if (!inRoom) canopies.push({ x: p.x, y: y + sphere, z: p.z, r: sphere })
    }
    const m = cutAt(c, c.room)
    canopies.push({ x: m.x, y: y + 4, z: m.z, r: 4 })
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; canopies.push({ x: m.x + Math.cos(a) * (c.rr - 2), y: y + 3, z: m.z + Math.sin(a) * (c.rr - 2), r: 3 }) }
  }
  {
    const F = CAVE.y, roofY = F + 5.2
    roofOver(CAVE, roofY, CAVE.hw + 3.5, CAVE.rr + 3, '#76838f', 2.6)
    const cr = rng(41), sx = -CAVE.dz, sz = CAVE.dx
    for (let i = 0; i < 40; i++) { // icicles under the roof
      const u = cr() * (CAVE.room + 4), p = cutAt(CAVE, u), v = (cr() - 0.5) * (u > CAVE.room - CAVE.rr ? 10 : 5), len = 0.4 + cr() * 1.3
      I.push(paint(new THREE.ConeGeometry(0.1 + cr() * 0.1, len, 5).rotateX(Math.PI), '#dff1fb', p.x + sx * v, roofY - 0.2 - len / 2, p.z + sz * v))
    }
    const ch = cutAt(CAVE, CAVE.room)
    for (let i = 0; i < 30; i++) { // crystal clusters around the chamber wall
      const a = cr() * Math.PI * 2, d = CAVE.rr - 0.6 - cr() * 1.2, x = ch.x + Math.cos(a) * d, z = ch.z + Math.sin(a) * d, len = 0.6 + cr() * 1.6
      const g = new THREE.CylinderGeometry(0.02, 0.16 + cr() * 0.1, len, 6).translate(0, len / 2, 0).rotateZ((cr() - 0.5) * 0.9).rotateX((cr() - 0.5) * 0.9)
      X.push(paint(g, cr() < 0.7 ? '#9fe6ff' : '#c9b8ff', x, F - 0.05, z))
    }
    for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2, s = glow('#8fdcff', 2.6, 0.5); s.position.set(ch.x + Math.cos(a) * 3.5, F + 1, ch.z + Math.sin(a) * 3.5); group.add(s); crystalGlow.push(s) }
    for (const side of [-1, 1]) { const p = cutAt(CAVE, -0.5); S.push(paint(rockGeo(side + 4).scale(2.2, 3.2, 2), '#6e6b69', p.x + sx * side * (CAVE.hw + 1.8), F + 1.6, p.z + sz * side * (CAVE.hw + 1.8))) }
  }
  {
    // the frozen waterfall: columns of ice hugging the cliff above the falls spot, and a pool of ice at its foot
    const dx = CAVE.dx, dz = CAVE.dz, sx = -dz, sz = dx, base = H(FALLS.x, FALLS.z), cr = rng(13)
    for (let o = -3; o <= 3; o += 0.75) {
      let u = 0
      for (let y = 0.5; y < 26; y += 1.6) {
        while (u < 40 && H(FALLS.x + dx * u + sx * o, FALLS.z + dz * u + sz * o) < base + y) u += 0.25
        const x = FALLS.x + dx * (u - 0.3) + sx * o, z = FALLS.z + dz * (u - 0.3) + sz * o, len = 1.8 + cr() * 1.2
        I.push(paint(new THREE.CylinderGeometry(0.35 + cr() * 0.25, 0.12, len, 6), cr() < 0.5 ? '#d8eef9' : '#bfe0f2', x, base + y + len / 2 - 0.6, z))
      }
    }
    I.push(cyl(4.2, 4.2, 0.08, '#cde6f4', FALLS.x + dx * 1.5, base - 0.02, FALLS.z + dz * 1.5, 20))
  }
  {
    const sx = -PASSAGE.dz, sz = PASSAGE.dx, cr = rng(55)
    for (const u of [6, 13]) { // snow arches across the passage
      const p = cutAt(PASSAGE, u), y = cutFloor(PASSAGE, u)
      S.push(...at([paint(new THREE.TorusGeometry(PASSAGE.hw + 0.9, 0.55, 6, 12, Math.PI), SNOW)], p.x, y + 1.6, p.z, Math.atan2(-sz, sx)))
      for (let i = 0; i < 6; i++) I.push(paint(new THREE.ConeGeometry(0.06, 0.5 + cr() * 0.5, 5).rotateX(Math.PI), '#dff1fb', p.x + sx * (i - 2.5) * 0.7, y + PASSAGE.hw + 2.1 - 0.5, p.z + sz * (i - 2.5) * 0.7))
    }
    const m = cutAt(PASSAGE, -2)
    for (const side of [-1, 1]) { S.push(snowy(rockGeo(side + 8).scale(2.4, 2.6, 2.2), '#6e6b69', SNOW, 0.5).translate(m.x + sx * side * (PASSAGE.hw + 2.2), cutFloor(PASSAGE, -2) + 1.2, m.z + sz * side * (PASSAGE.hw + 2.2))) }
    // the hollow: a snowman, a sled, a lantern and a pond of ice
    const hc = cutAt(PASSAGE, PASSAGE.room), hy = cutFloor(PASSAGE, PASSAGE.room), sm = { x: hc.x + sx * 3, z: hc.z + sz * 3 }
    S.push(paint(new THREE.SphereGeometry(0.55, 12, 10), SNOW, sm.x, hy + 0.5, sm.z), paint(new THREE.SphereGeometry(0.4, 12, 10), SNOW, sm.x, hy + 1.3, sm.z), paint(new THREE.SphereGeometry(0.28, 12, 10), SNOW, sm.x, hy + 1.88, sm.z))
    const face = Math.atan2(-PASSAGE.dx, -PASSAGE.dz)
    S.push(...at([paint(new THREE.ConeGeometry(0.05, 0.28, 6).rotateX(Math.PI / 2), '#e8742c', 0, 1.88, 0.38), box(0.06, 0.06, 0.04, '#1c1c1c', -0.1, 1.95, 0.25), box(0.06, 0.06, 0.04, '#1c1c1c', 0.1, 1.95, 0.25), paint(new THREE.TorusGeometry(0.3, 0.07, 6, 14).rotateX(Math.PI / 2), '#c7473b', 0, 1.62, 0), box(0.12, 0.5, 0.05, '#c7473b', 0.15, 1.15, 0.3)], sm.x, hy, sm.z, face))
    solids.push({ ...sm, r: 0.6 })
    const sl = { x: hc.x - sx * 2.5 + PASSAGE.dx * 2, z: hc.z - sz * 2.5 + PASSAGE.dz * 2 }
    S.push(...at([box(0.6, 0.08, 1.3, '#b8463d', 0, 0.22, 0), box(0.05, 0.05, 1.5, '#5a3a24', -0.28, 0.06, 0.05), box(0.05, 0.05, 1.5, '#5a3a24', 0.28, 0.06, 0.05), box(0.05, 0.2, 0.05, '#5a3a24', -0.28, 0.06, -0.5), box(0.05, 0.2, 0.05, '#5a3a24', 0.28, 0.06, -0.5)], sl.x, hy, sl.z, face + 0.6))
    const lx = hc.x + PASSAGE.dx * 5, lz = hc.z + PASSAGE.dz * 5
    S.push(cyl(0.06, 0.07, 1.6, LOG_D, lx, hy, lz, 6), box(0.3, 0.36, 0.3, '#2b2b2b', lx, hy + 1.6, lz)); L.push(box(0.22, 0.26, 0.22, '#f3dca0', lx, hy + 1.65, lz))
    const hg = glow('#ffcf7a', 1.8, 0.4); hg.position.set(lx, hy + 1.8, lz); group.add(hg); nightGlow.push(hg)
    I.push(cyl(2.2, 2.2, 0.06, '#cde6f4', hc.x - sx * 2 - PASSAGE.dx * 3, hy - 0.02, hc.z - sz * 2 - PASSAGE.dz * 3, 18))
  }

  // ---------------- lake lanterns and the lakeside bench ----------------
  {
    const by = H(LAKE_BENCH.x, LAKE_BENCH.z)
    S.push(...at([box(1.9, 0.08, 0.48, LOG, 0, 0.42, 0), box(1.9, 0.42, 0.06, LOG, 0, 0.62, -0.26), box(0.08, 0.42, 0.42, LOG_D, -0.85, 0, 0), box(0.08, 0.42, 0.42, LOG_D, 0.85, 0, 0), box(1.9, 0.06, 0.5, SNOW, 0, 0.5, 0)], LAKE_BENCH.x, by, LAKE_BENCH.z, 0))
    for (let i = 0; i < 10; i++) {
      const t = (i / 10) * Math.PI * 2 - Math.PI / 2 + 0.3, cx = Math.cos(t) * LAKE.rx, cz = Math.sin(t) * LAKE.rz
      let s = 1; while (lakeD(LAKE.x + cx * s, LAKE.z + cz * s) < 1.06 && s < 2) s += 0.01
      const x = LAKE.x + cx * s, z = LAKE.z + cz * s, y = H(x, z)
      S.push(cyl(0.06, 0.08, 1.7, LOG_D, x, y, z, 6), box(0.32, 0.38, 0.32, '#2b2b2b', x, y + 1.7, z), cone(0.28, 0.22, '#2b2b2b', x, y + 2.08, z, 4))
      L.push(box(0.24, 0.28, 0.24, '#f3dca0', x, y + 1.75, z)); solids.push({ x, z, r: 0.2 })
      const g = glow('#ffcf7a', 2, 0); g.position.set(x, y + 1.9, z); group.add(g); lanterns.push(g)
    }
  }

  // ---------------- pines and rocks ----------------
  const blocked: { x: number; z: number; r: number }[] = [
    { x: LODGE.x, z: LODGE.z, r: 16 }, { x: SPRING.x, z: SPRING.z, r: 16 }, { x: PEAK.x, z: PEAK.z, r: PEAK.r0 + 5 }, { x: SPAWN.x, z: SPAWN.z, r: 10 },
    { x: STATION.x, z: STATION.z, r: 14 }, { ...cutAt(CAVE, 0), r: 14 }, { ...cutAt(PASSAGE, 0), r: 10 }, { x: FALLS.x, z: FALLS.z, r: 10 }, { ...LAKE_BENCH, r: 6 },
  ]
  const clear = (x: number, z: number, pad: number) => lakeD(x, z) > 1.25 && !blocked.some((b) => Math.hypot(x - b.x, z - b.z) < b.r + pad) && polyDist(x, z, PATHS) > 3 + pad
  const pines: THREE.Matrix4[] = []
  const pine = (x: number, z: number, collide: boolean) => { const s = 0.8 + r() * 1.0; pines.push(place(x, H(x, z) - 0.2, z, r() * 6.28, s)); if (collide) solids.push({ x, z, r: 0.35 * s }) }
  for (let i = 0, n = Math.round(240 * k), c = 0; i < n * 8 && c < n; i++) { const x = (r() - 0.5) * 460, z = (r() - 0.5) * 430 + 10, dr = edge(x, z); if (dr > -14 && dr < 1 && clear(x, z, 0)) { pine(x, z, true); c++ } }
  for (let i = 0, n = Math.round(110 * k), c = 0; i < n * 12 && c < n; i++) { // little groves over the bowl
    const gx = (r() - 0.5) * 400, gz = (r() - 0.5) * 380 + 10
    if (edge(gx, gz) > -16 || !clear(gx, gz, 3)) continue
    for (let j = 0; j < 4 && c < n; j++) { const x = gx + (r() - 0.5) * 10, z = gz + (r() - 0.5) * 10; if (clear(x, z, 0) && edge(x, z) < -10) { pine(x, z, true); c++ } }
  }
  for (let i = 0, n = Math.round(420 * k), c = 0; i < n * 8 && c < n; i++) { // high shoulders past the cliffs, no colliders
    const a = r() * Math.PI * 2, d = 240 + r() * 160, x = Math.cos(a) * d, z = Math.sin(a) * d + 10, dr = edge(x, z)
    if (dr < 45 || dr > 120) continue
    const sl = Math.hypot(H(x + 1, z) - H(x - 1, z), H(x, z + 1) - H(x, z - 1)) / 2
    if (sl < 1.1 && H(x, z) < 170) { pines.push(place(x, H(x, z) - 0.3, z, r() * 6.28, 1 + r())); c++ }
  }
  const pineG = merged([cyl(0.13, 0.22, 1.4, '#4a3426', 0, 0, 0, 6), snowy(new THREE.ConeGeometry(1.7, 3, 8).translate(0, 2.7, 0), '#24432f', SNOW, 0.6), snowy(new THREE.ConeGeometry(1.3, 2.6, 8).translate(0, 4.1, 0), '#284a33', SNOW, 0.6), snowy(new THREE.ConeGeometry(0.85, 2.2, 8).translate(0, 5.4, 0), '#2c5037', SNOW, 0.55), snowy(new THREE.ConeGeometry(0.42, 1.5, 7).translate(0, 6.6, 0), '#2f5439', SNOW, 0.45)]).geometry
  group.add(instanced(pineG, new THREE.MeshLambertMaterial({ vertexColors: true }), pines))
  const rocks: THREE.Matrix4[] = []
  for (let i = 0, c = 0; i < 2500 && c < Math.round(110 * k); i++) {
    const x = (r() - 0.5) * 460, z = (r() - 0.5) * 430 + 10, dr = edge(x, z)
    if (dr < -16 || dr > 30 || !clear(x, z, -1)) continue
    const s = 0.5 + r() * (dr > 0 ? 3 : 1.4); rocks.push(place(x, H(x, z) - s * 0.3, z, r() * 6, [s * (0.8 + r() * 0.6), s, s * (0.8 + r() * 0.6)])); c++
    if (dr < 1.5 && s > 0.8) solids.push({ x, z, r: s * 0.85 })
  }
  for (let i = 0, c = 0; i < 800 && c < 40; i++) { // boulders on the peak's steep flanks, never on the path
    const a = r() * Math.PI * 2, d = 8 + r() * (PEAK.r0 - 8), x = PEAK.x + Math.cos(a) * d, z = PEAK.z + Math.sin(a) * d
    const sl = Math.hypot(H(x + 0.7, z) - H(x - 0.7, z), H(x, z + 0.7) - H(x, z - 0.7)) / 1.4
    if (sl < 1.4) continue
    const s = 0.5 + r() * 0.9; rocks.push(place(x, H(x, z) - s * 0.2, z, r() * 6, s)); c++
  }
  group.add(instanced(snowy(rockGeo(5), '#76726e', SNOW, 0.6), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), rocks))

  // ---------------- merge ----------------
  group.add(merged(S, new THREE.MeshLambertMaterial({ vertexColors: true })))
  const WIN = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#ffc878', emissiveIntensity: 0 })
  group.add(merged(W, WIN, false))
  const LANT = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#ffc878', emissiveIntensity: 0 })
  group.add(merged(L, LANT, false))
  group.add(merged(I, new THREE.MeshPhongMaterial({ vertexColors: true, specular: '#ffffff', shininess: 80, emissive: '#16303e' }), false))
  const CRY = new THREE.MeshStandardMaterial({ vertexColors: true, emissive: '#5fcfff', emissiveIntensity: 0.6, roughness: 0.2, metalness: 0.1, flatShading: true })
  group.add(merged(X, CRY, false))

  // ---------------- actions and the clock ----------------
  let now = 0, fireOn = false, fireAt = -99, teaAt = -99, lanternsOn = false, crystalAt = -99, stones = 0
  const pal = (who: 'me' | 'pal', mine: string, theirs: string) => (who === 'me' ? mine : theirs)
  const actions: RealmScene['actions'] = {
    fire: (who) => {
      const was = fireOn; fireOn = true; fireAt = now
      return was ? pal(who, 'You add another log. The fire settles into a happy crackle.', 'Your partner adds a log to the fire.') : pal(who, 'The fire crackles to life. Warm hands, warm hearts.', 'Your partner lit the lodge fire. It glows through the windows.')
    },
    tea: (who) => { teaAt = now; return pal(who, 'A mug of mountain tea, with honey. Hold it close.', 'Your partner is brewing mountain tea.') },
    lanterns: (who) => {
      const was = lanternsOn; lanternsOn = true
      return was ? pal(who, 'The lanterns are already glowing around the lake.', 'Your partner checks on the lake lanterns.') : pal(who, 'One by one, the lanterns glow all around the frozen lake.', 'Your partner lit the lanterns around the lake.')
    },
    cairn: (who) => {
      if (stones >= cairnMax) return pal(who, 'The cairn is as tall as it can be. You rest a hand on it.', 'Your partner rests a hand on the cairn.')
      stones++; cairn.count = cairnBase + stones
      return pal(who, 'You add a stone to the summit cairn. A little mark that you were here.', 'Your partner added a stone to the cairn.')
    },
    crystals: (who) => { crystalAt = now; return pal(who, 'The crystals hum with a soft blue light.', 'Your partner touched the crystals. They glow brighter.') },
  }
  const update = (_dt: number, t: number, me: THREE.Vector3, night: number) => {
    now = t
    const [lx, lz] = toLot(LODGE, me.x, me.z)
    lodgeRoof.visible = !(Math.abs(lx) < LODGE.w / 2 && Math.abs(lz) < LODGE.d / 2 && me.y < LODGE.y + 3.2)
    const flick = 0.85 + 0.1 * Math.sin(t * 13) + 0.05 * Math.sin(t * 29), flare = 1 + 0.6 * Math.exp(-(t - fireAt) * 1.5)
    fireLight.intensity = fireOn ? (3.2 + night * 2.2) * flick * flare : night * 0.5 * flick
    flames.forEach((s, i) => { s.material.opacity = fireOn ? 0.75 * flick : night * 0.25; s.scale.setScalar((fireOn ? 0.9 : 0.4) * (0.85 + 0.25 * Math.sin(t * 9 + i * 2))) })
    smoke.forEach((s, i) => { const ph = (t * 0.12 + i / 4) % 1, b = s.userData.base as THREE.Vector3; s.position.set(b.x + ph * 1.5, b.y + ph * 6, b.z + ph * 0.8); s.material.opacity = fireOn ? 0.35 * Math.sin(ph * Math.PI) : 0; s.scale.setScalar(1.2 + ph * 2.5) })
    steam.forEach((s) => { const [x, z, o] = s.userData.p as number[], ph = (t * 0.15 + o) % 1; s.position.set(x, WS + 0.3 + ph * 4, z + ph * 0.6); s.material.opacity = 0.32 * Math.sin(ph * Math.PI); s.scale.setScalar(2 + ph * 3) })
    const kt = t - teaAt
    kettle.forEach((s, i) => { const ph = (t * 0.6 + i / 3) % 1, b = s.userData.base as THREE.Vector3; s.position.set(b.x, b.y + ph * 0.5, b.z); s.material.opacity = kt < 12 ? 0.4 * Math.sin(ph * Math.PI) * (1 - smoothstep(9, 12, kt)) : 0 })
    WIN.emissiveIntensity = 0.05 + night * 1.0 + (fireOn ? 0.25 : 0)
    LANT.emissiveIntensity = (lanternsOn ? 0.6 : 0) + night * 0.8
    for (const s of lanterns) s.material.opacity = lanternsOn ? 0.45 + 0.45 * night : 0
    for (const s of nightGlow) s.material.opacity = 0.1 + night * 0.8
    const boost = Math.exp(-Math.max(0, t - crystalAt) * 0.35) * (t >= crystalAt ? 1 : 0)
    CRY.emissiveIntensity = 0.5 + 0.5 * night + 1.6 * boost + 0.1 * Math.sin(t * 1.7)
    crystalGlow.forEach((s, i) => { s.material.opacity = 0.35 + 0.25 * night + 0.5 * boost + 0.08 * Math.sin(t * 2 + i); s.scale.setScalar(2.6 + 1.6 * boost) })
  }
  return { group, solids, canopies, actions, update }
}
