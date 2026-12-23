// Frostcrown and Alpenrose meshes (a lazy chunk, streamed in near the north-east corner): the hamlet's chalets, barn, chapel and
// fountain, the observatory and its telescope, snowy firs and crags on the mountain, the ice of Glass Tarn and the hidden falls.
// Everything is seeded, so both partners see the same mountain. Static parts are merged per material; firs and rocks are
// instanced per 64 m cell and hidden by distance.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { seasonal, type Solid } from '../vegetation'
import type { Sphere } from '../camera'
import type { RealmQuality, RealmScene } from '../realms/types'
import { height, slope, roadDist, railDist, waterLevel, TARN_Y } from '../terrain'
import { ALPENROSE, FROST, OBSERVATORY, TARN, edgeR, snowK } from '../outer'
import { box, cyl, cone, gable, paint, merged, instanced, place, roomWalls, wall, glow, rng, vnoise } from '../realms/kit'
import { FOUNTAIN, FROST_HELIPAD, TELESCOPE, WATERFALL } from './frost'

type G = THREE.BufferGeometry
const TAU = Math.PI * 2
const CELL = 64, FAR = 170
const STONE = '#a39b8e', PLASTER = '#efe6d2', WOOD = '#8a5a34', WOOD_D = '#5e3a22', SHUTTER = '#3f6a4a', GLASS = '#ffffff'
const FLOWERS = ['#e8505b', '#f4a3b5', '#ffffff', '#f2c14e', '#c86ad8']

/** turn parts built round a local origin (front +z) and move them into place */
const at = (parts: G[], x: number, y: number, z: number, yaw = 0) => { for (const g of parts) { g.rotateY(yaw); g.translate(x, y, z) } return parts }
/** a box turned about z (roof slabs) */
const tilted = (w: number, h: number, d: number, hex: string, x: number, y: number, z: number, rz: number) => paint(new THREE.BoxGeometry(w, h, d).rotateZ(rz), hex, x, y, z)
/** two roof slabs over a w-wide house (ridge along local z), eaves at y, ridge `rise` higher, overhang o */
function roof(w: number, d: number, y: number, rise: number, o: number, hex: string): G[] {
  const half = w / 2, k = rise / half, a = Math.atan(k), run = half + o, len = run / Math.cos(a) + 0.2
  return [...[-1, 1].map((s) => tilted(len, 0.22, d + 2 * o, hex, (s * run) / 2, y + rise - (k * run) / 2 + 0.12, 0, -s * a)), box(0.36, 0.34, d + 2 * o, hex, 0, y + rise - 0.02, 0)] // ridge cap: covers the notch where the two slabs cross
}
/** a rough rock */
function rockGeo(seed: number): G {
  const g = new THREE.IcosahedronGeometry(1, 0), p = g.attributes.position
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 0.75 + 0.5 * vnoise(x * 3.1 + seed, z * 3.1 + y * 2.3); p.setXYZ(i, x * k, y * k * 0.75, z * k) }
  return paint(g, '#8c8a86')
}
/** a round rod from A to B */
function rod(ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number, hex: string, seg = 6): G {
  const A = new THREE.Vector3(ax, ay, az), B = new THREE.Vector3(bx, by, bz), d = B.clone().sub(A), len = d.length()
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1)
  g.applyMatrix4(new THREE.Matrix4().compose(A.add(B).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), new THREE.Vector3(1, 1, 1)))
  return paint(g, hex)
}
/** a fir: a trunk and four layered cones; snowy ones wear a white cap on every layer */
function firGeo(snowy: boolean): G {
  const P: G[] = [cyl(0.16, 0.26, 1.6, '#5a3f2a', 0, 0, 0, 6)]
  for (let i = 0; i < 4; i++) {
    const r = 1.9 - i * 0.42, y = 1.0 + i * 1.35, h = 2.3 - i * 0.2
    P.push(cone(r, h, i % 2 ? '#2f5d3c' : '#2a5236', 0, y, 0, 8, i * 0.4))
    if (snowy) P.push(cone(r * 0.72, h * 0.5, '#f2f5fa', 0, y + h * 0.52, 0, 8, i * 0.4))
  }
  const g = mergeGeometries(P)!; g.computeBoundingSphere(); return g
}
/** lowest ground under a footprint (w across, d deep, turned by yaw): a building stands there, its footing reaches down */
function foot(x: number, z: number, yaw: number, w: number, d: number) {
  const c = Math.cos(yaw), s = Math.sin(yaw); let y = height(x, z)
  for (const [lx, lz] of [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2]]) y = Math.min(y, height(x + lx * c + lz * s, z - lx * s + lz * c))
  return y
}

export function build(q: RealmQuality): RealmScene {
  const group = new THREE.Group(), solids: Solid[] = [], canopies: Sphere[] = []
  const S: G[] = [], WN: G[] = [], LEAF: G[] = [], lamps: THREE.Sprite[] = []
  const r = rng(5150), k = Math.max(0.3, Math.min(1, q.trees)) * (q.mobile ? 0.7 : 1)

  // ---------------- Alpenrose: chalets along the road, a barn, a chapel and the fountain ----------------
  function chalet(x: number, z: number, yaw: number, i: number) {
    const w = 7 + (i % 2), d = 6, P: G[] = [], W: G[] = [], roofC = i % 2 ? '#5b4636' : '#6e4a35', wood = i % 3 ? WOOD : '#9a6437', y0 = foot(x, z, yaw, w + 0.6, d + 2.4)
    P.push(box(w + 0.2, 2.6, d + 0.2, STONE, 0, -2.4, 0), box(w, 2.6, d, i % 2 ? PLASTER : '#e9dcc4', 0, 0.2, 0), box(w + 0.14, 2.3, d + 0.14, wood, 0, 2.8, 0), box(w + 0.3, 0.18, d + 0.3, WOOD_D, 0, 2.72, 0))
    P.push(gable(w + 0.14, d + 0.14, 2.3, wood, 0, 5.1, 0), ...roof(w + 0.14, d, 5.1, 2.3, 1.3, roofC), box(0.7, 1.8, 0.7, STONE, w / 4, 5.9, -d / 4))
    const fz = d / 2 + 0.08
    P.push(box(1.1, 2.1, 0.12, '#6a3d22', 0, 0.2, fz), box(1.6, 0.25, 0.9, STONE, 0, -0.05, fz + 0.4))
    for (const sx of [-1, 1]) {
      const wx = (sx * w) / 4 + sx * 0.4
      W.push(box(1.0, 1.2, 0.12, GLASS, wx, 1.1, fz), box(1.0, 1.1, 0.12, GLASS, wx, 3.4, fz + 0.05), box(0.12, 1.0, 1.0, GLASS, sx * (w / 2 + 0.08), 3.4, 0))
      P.push(box(0.42, 1.3, 0.1, SHUTTER, wx - 0.75, 1.05, fz + 0.03), box(0.42, 1.3, 0.1, SHUTTER, wx + 0.75, 1.05, fz + 0.03), box(1.3, 0.22, 0.32, WOOD_D, wx, 0.9, fz + 0.16))
      for (let f = 0; f < 5; f++) P.push(box(0.2, 0.2, 0.2, FLOWERS[(f + i) % 5], wx - 0.5 + f * 0.25, 1.1, fz + 0.18))
    }
    // balcony with a flower box all along it
    P.push(box(w - 0.8, 0.12, 1.1, WOOD_D, 0, 2.85, fz + 0.55), box(w - 0.8, 0.85, 0.08, wood, 0, 2.95, fz + 1.08), box(w - 1.2, 0.24, 0.3, WOOD_D, 0, 3.82, fz + 1.2))
    for (let f = 0; f < Math.floor(w * 2.4); f++) P.push(box(0.22, 0.22, 0.22, FLOWERS[(f * 7 + i) % 5], -w / 2 + 0.85 + f * 0.41, 4.03, fz + 1.2 + (f % 2) * 0.06))
    S.push(...at(P, x, y0, z, yaw)); WN.push(...at(W, x, y0, z, yaw))
    solids.push(...roomWalls(x, z, yaw, w, d, 0))
  }
  // north of the road, facing it; south of the road, facing it back
  ;[[212, -278, 0], [231, -280, 0], [252, -280, 0], [246, -249, Math.PI], [262, -247, Math.PI + 0.2]].forEach(([x, z, yaw], i) => chalet(x, z, yaw, i))
  { // the hay barn, east of the square
    const x = 279, z = -246, yaw = Math.PI - 0.35, w = 9, d = 7.5, y0 = foot(x, z, yaw, w, d), P: G[] = []
    P.push(box(w + 0.2, 2.2, d + 0.2, STONE, 0, -2.0, 0), box(w, 4.4, d, '#8f5531', 0, 0.2, 0), gable(w, d, 3.0, '#8f5531', 0, 4.6, 0), ...roof(w, d, 4.6, 3.0, 0.8, '#5d4a3c'))
    P.push(box(3.2, 3.2, 0.14, '#6b3e22', 0, 0.2, d / 2 + 0.05), box(3.4, 0.2, 0.2, '#f1e7d0', 0, 3.4, d / 2 + 0.1), box(1.4, 1.0, 0.14, '#3b2a1c', 0, 5.4, d / 2 + 0.05))
    for (const sx of [-1, 1]) P.push(rod(sx * 1.6, 0.25, d / 2 + 0.12, -sx * 1.6, 3.35, d / 2 + 0.12, 0.08, '#f1e7d0', 4))
    for (let i = 0; i < 4; i++) P.push(cyl(0.6, 0.6, 1.1, '#d8bd6a', -3 + i * 1.5, 0.2, d / 2 + 2.2 + (i % 2) * 0.4, 10)) // hay bales out front
    S.push(...at(P, x, y0, z, yaw)); solids.push(...roomWalls(x, z, yaw, w, d, 0))
  }
  { // the little white chapel west of the square, its tower toward the road
    const x = 207, z = -265, yaw = Math.PI / 2 + 0.55, w = 5.2, d = 8, y0 = foot(x, z, yaw, w, d + 3), P: G[] = []
    P.push(box(w + 0.2, 2.2, d + 0.2, STONE, 0, -2.0, 0), box(w, 4.2, d, '#f4f0e6', 0, 0.2, 0), gable(w, d, 3.2, '#f4f0e6', 0, 4.4, 0), ...roof(w, d, 4.4, 3.2, 0.5, '#4f5a66'))
    P.push(box(2.4, 7.4, 2.4, '#f4f0e6', 0, 0.2, d / 2 + 1.0), cone(1.95, 4.2, '#4f5a66', 0, 7.6, d / 2 + 1.0, 4, Math.PI / 4), box(0.12, 1.2, 0.12, '#d8b24a', 0, 11.7, d / 2 + 1.0), box(0.7, 0.12, 0.12, '#d8b24a', 0, 12.3, d / 2 + 1.0))
    P.push(box(1.1, 2.0, 0.12, '#6a3d22', 0, 0.2, d / 2 + 2.25))
    for (const sx of [-1, 1]) for (const lz of [-2, 1]) WN.push(box(0.12, 1.6, 0.7, GLASS, sx * (w / 2 + 0.06), 1.6, lz))
    WN.push(paint(new THREE.CircleGeometry(0.4, 12), GLASS, 0, 5.6, d / 2 + 2.22))
    S.push(...at(P, x, y0, z, yaw)); solids.push(...roomWalls(x, z, yaw, w, d, 0), { x: x + Math.sin(yaw) * (d / 2 + 1), z: z + Math.cos(yaw) * (d / 2 + 1), r: 1.5 })
  }
  { // the fountain on the square
    const { x, z } = FOUNTAIN, y = height(x, z)
    S.push(cyl(1.6, 1.7, 0.6, '#b8b0a2', x, y - 0.2, z, 16), cyl(1.35, 1.35, 0.05, '#6fa8c4', x, y + 0.36, z, 16), cyl(0.22, 0.28, 1.6, '#b8b0a2', x, y, z, 8), cyl(0.55, 0.35, 0.25, '#b8b0a2', x, y + 1.5, z, 10))
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; S.push(box(0.2, 0.2, 0.2, FLOWERS[i % 5], x + Math.cos(a) * 2.2, y, z + Math.sin(a) * 2.2)) }
    solids.push({ x, z, r: 1.75 })
    const sp = glow('#dff3ff', 1.1, 0.5); sp.position.set(x, y + 1.85, z); group.add(sp)
  }
  { // lamps along the road through the hamlet, lit at night
    for (const [x, z] of [[214, -264], [228, -270], [244, -273], [258, -270], [272, -267]]) {
      const y = height(x, z); S.push(cyl(0.06, 0.09, 3, '#2d2d33', x, y, z, 6), box(0.36, 0.4, 0.36, '#2d2d33', x, y + 3, z))
      const s = glow('#ffd18a', 1.6, 0); s.position.set(x, y + 3.2, z); group.add(s); lamps.push(s); solids.push({ x, z, r: 0.2 })
    }
  }
  { // a wayside shrine at the mountain's foot, and an old sled by the switchbacks
    const sx = 258.6, sz = -245.2, sy = height(sx, sz)
    S.push(box(0.9, 1.4, 0.7, '#9c958a', sx, sy - 0.2, sz), gable(1.2, 1.0, 0.5, '#5b4636', sx, sy + 1.2, sz), box(0.5, 0.5, 0.1, '#3a3530', sx, sy + 0.55, sz + 0.31))
    for (let i = 0; i < 5; i++) S.push(box(0.07, 0.07, 0.07, '#ffffff', sx - 0.12 + i * 0.06, sy + 0.8 + (i % 2) * 0.06, sz + 0.4))
    solids.push({ x: sx, z: sz, r: 0.6 })
    const lx = 291.4, lz = -265.6, ly = height(lx, lz), P: G[] = []
    for (const s of [-0.32, 0.32]) P.push(box(0.06, 0.12, 1.5, '#c9ccd2', s, 0, 0), box(0.06, 0.25, 0.06, '#6b4a30', s, 0.1, 0.4), box(0.06, 0.25, 0.06, '#6b4a30', s, 0.1, -0.4))
    for (let i = 0; i < 5; i++) P.push(box(0.76, 0.05, 0.22, '#8a5a34', 0, 0.35, -0.55 + i * 0.27))
    S.push(...at(P, lx, ly, lz, 0.4))
  }
  { // a fenced cow pasture east of the barn: rails, posts and three cows grazing
    const pts: [number, number][] = [[292, -258], [318, -252], [322, -226], [296, -228]]
    for (let i = 0; i < 4; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % 4], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 2.6)
      for (let j = 0; j <= n; j++) { const t = j / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t; S.push(box(0.12, 1.2, 0.12, '#7a5a3a', x, height(x, z) - 0.1, z)) }
      for (const hy of [0.5, 0.95]) for (let j = 0; j < n; j++) {
        const t0 = j / n, t1 = (j + 1) / n, x0 = ax + (bx - ax) * t0, z0 = az + (bz - az) * t0, x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1
        S.push(rod(x0, height(x0, z0) + hy, z0, x1, height(x1, z1) + hy, z1, 0.04, '#8a6a46', 4))
      }
      solids.push(...wall(ax, az, bx, bz, 0.2, 0.9))
    }
    for (const [x, z, yaw, c] of [[300, -248, 0.4, '#f4f1ea'], [310, -236, 2.2, '#6b4a33'], [314, -246, -1.2, '#f4f1ea']] as const) {
      const y = height(x, z), P: G[] = [box(0.8, 0.8, 1.7, c, 0, 0.75, 0), box(0.5, 0.5, 0.6, c, 0, 1.15, 1.05), box(0.4, 0.2, 0.1, '#e8b4a8', 0, 1.05, 1.38)]
      for (const [lx, lz] of [[-0.28, 0.6], [0.28, 0.6], [-0.28, -0.6], [0.28, -0.6]]) P.push(box(0.16, 0.8, 0.16, '#3a3530', lx, 0, lz))
      if (c !== '#6b4a33') P.push(box(0.82, 0.4, 0.5, '#3a3530', 0, 1.0, 0.2), box(0.82, 0.3, 0.4, '#3a3530', 0, 0.9, -0.5))
      S.push(...at(P, x, y, z, yaw)); solids.push({ x, z, r: 0.9 })
    }
  }
  { // round leafy trees round the hamlet (these follow the season)
    for (const [x, z] of [[200, -284], [222, -290], [244, -292], [268, -292], [238, -240], [270, -232], [196, -248], [222, -238]]) {
      const y = height(x, z), s = 0.9 + r() * 0.4
      S.push(cyl(0.18 * s, 0.28 * s, 2.4 * s, '#6a4a30', x, y, z, 6))
      LEAF.push(paint(new THREE.IcosahedronGeometry(1.7 * s, 1).scale(1, 0.9, 1), '#5c9a46', x, y + 3.2 * s, z), paint(new THREE.IcosahedronGeometry(1.2 * s, 1), '#4c8a3c', x + 0.9 * s, y + 2.7 * s, z + 0.4 * s))
      solids.push({ x, z, r: 0.35 }); canopies.push({ x, y: y + 3.2 * s, z, r: 2 * s })
    }
  }
  { // the landing pad: a pale ring with an H, laid on the grass
    const { x, z, yaw } = FROST_HELIPAD, y = height(x, z) + 0.06
    S.push(paint(new THREE.RingGeometry(4.4, 5, 40).rotateX(-Math.PI / 2), '#f2efe6', x, y, z), paint(new THREE.CircleGeometry(4.4, 40).rotateX(-Math.PI / 2), '#8f9390', x, y - 0.01, z))
    for (const g of [new THREE.PlaneGeometry(0.5, 3).rotateX(-Math.PI / 2).translate(-0.9, 0, 0), new THREE.PlaneGeometry(0.5, 3).rotateX(-Math.PI / 2).translate(0.9, 0, 0), new THREE.PlaneGeometry(1.4, 0.5).rotateX(-Math.PI / 2)]) S.push(paint(g.rotateY(yaw), '#f2efe6', x, y + 0.01, z))
  }

  // ---------------- the observatory: a white drum, a dome split by its open slot, and a telescope outside ----------------
  const OX = OBSERVATORY.x - 1, OZ = OBSERVATORY.z - 9, OY = height(OX, OZ)
  {
    const P: G[] = [cyl(4.7, 4.9, 1.2, STONE, 0, -1.0, 0, 28), cyl(4.5, 4.5, 4.2, '#f1efe9', 0, 0.2, 0, 28), cyl(4.65, 4.65, 0.25, '#c9ccd2', 0, 4.35, 0, 28)]
    P.push(paint(new THREE.SphereGeometry(4.3, 24, 10, 0, TAU, 0, Math.PI / 2), '#2a2f38', 0, 4.4, 0))
    for (const [a0, a1] of [[0.14, Math.PI - 0.14], [Math.PI + 0.14, TAU - 0.14]]) P.push(paint(new THREE.SphereGeometry(4.6, 24, 10, a0, a1 - a0, 0, Math.PI / 2), '#e4e8ee', 0, 4.4, 0))
    P.push(box(1.2, 2.2, 0.2, '#5a6470', 0, 0.2, 4.45), box(1.8, 0.3, 1.2, STONE, 0, -0.1, 5.1))
    S.push(...at(P, OX, OY, OZ, Math.atan2(TELESCOPE.x - OX, TELESCOPE.z - OZ)))
    for (const a of [1.2, 2.2, 4.1, 5.1]) WN.push(box(0.7, 0.9, 0.1, GLASS, OX + Math.sin(a) * 4.55, OY + 2.2, OZ + Math.cos(a) * 4.55, a))
    solids.push({ x: OX, z: OZ, r: 4.8 })
    // the telescope: tripod legs and a tube tilted up at the sky, along the eyepiece's heading
    const fx = Math.sin(TELESCOPE.yaw), fz = Math.cos(TELESCOPE.yaw), tx = TELESCOPE.x + fx, tz = TELESCOPE.z + fz, ty = height(tx, tz)
    for (let i = 0; i < 3; i++) { const a = (i / 3) * TAU; S.push(rod(tx + Math.cos(a) * 0.55, ty, tz + Math.sin(a) * 0.55, tx, ty + 1.65, tz, 0.035, '#3a3d44', 5)) }
    const tube = new THREE.CylinderGeometry(0.16, 0.12, 1.9, 14).rotateX(Math.PI / 2 - 0.7).rotateY(TELESCOPE.yaw)
    S.push(paint(tube, '#d9dde3', tx + fx * 0.25, ty + 1.95, tz + fz * 0.25), paint(new THREE.CylinderGeometry(0.09, 0.09, 0.16, 10).rotateX(Math.PI / 2 - 0.7).rotateY(TELESCOPE.yaw), '#b8864a', tx - fx * 0.47, ty + 1.34, tz - fz * 0.47)) // the eyepiece, at the low end by the one looking
    solids.push({ x: tx, z: tz, r: 0.45 })
    // a bench on the shoulder looking down the valley
    const bx = 273, bz = -287.6, by = height(bx, bz), B: G[] = [box(1.8, 0.08, 0.45, '#7b5536', 0, 0.42, 0), box(1.8, 0.4, 0.06, '#7b5536', 0, 0.55, -0.22)]
    for (const sx of [-0.8, 0.8]) B.push(box(0.08, 0.45, 0.42, '#2d2d33', sx, 0, 0))
    S.push(...at(B, bx, by, bz, -1.09)); solids.push({ x: bx - Math.sin(-1.09) * 0.2, z: bz - Math.cos(-1.09) * 0.2, r: 0.5 })
  }

  // ---------------- Glass Tarn: a glossy sheet of ice where the ground is painted frozen ----------------
  {
    const n = 72, pos = [TARN.x, TARN_Y + 0.02, TARN.z], idx: number[] = []
    for (let i = 0; i < n; i++) { const a = (i / n) * TAU, rr = Math.min(21.4, TARN.r * 1.08 + Math.sin(a * 3) * 1.5) - 0.2; pos.push(TARN.x + Math.cos(a) * rr, TARN_Y + 0.02, TARN.z + Math.sin(a) * rr) }
    for (let i = 0; i < n; i++) idx.push(0, 1 + ((i + 1) % n), 1 + i)
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals()
    const ice = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: '#d6ebf5', roughness: 0.06, metalness: 0.35, transparent: true, opacity: 0.88 })); ice.receiveShadow = true; group.add(ice)
    // a bench and a pair of skates on the western shore
    const bx = TARN.x - 21.2, bz = TARN.z + 1, by = height(bx, bz), B: G[] = [box(1.8, 0.08, 0.45, '#7b5536', 0, 0.42, 0), box(1.8, 0.4, 0.06, '#7b5536', 0, 0.55, -0.22)]
    for (const sx of [-0.8, 0.8]) B.push(box(0.08, 0.45, 0.42, '#2d2d33', sx, 0, 0))
    B.push(box(0.12, 0.18, 0.3, '#f4f1ea', 0.2, 0.5, 0.05), box(0.12, 0.18, 0.3, '#f4f1ea', 0.38, 0.5, 0.05), box(0.02, 0.05, 0.34, '#c9ccd2', 0.2, 0.46, 0.05), box(0.02, 0.05, 0.34, '#c9ccd2', 0.38, 0.46, 0.05))
    S.push(...at(B, bx, by, bz, Math.PI / 2)); solids.push({ x: bx, z: bz, r: 0.5 })
  }

  // ---------------- the hidden falls: meltwater down the cliff behind the observatory ----------------
  const fallTex = (() => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 256; const x = c.getContext('2d')!, fr = rng(78)
    x.fillStyle = 'rgba(220,240,250,0.5)'; x.fillRect(0, 0, 64, 256)
    for (let i = 0; i < 90; i++) { x.fillStyle = `rgba(255,255,255,${0.25 + fr() * 0.6})`; x.fillRect(fr() * 64, fr() * 256, 1 + fr() * 3, 20 + fr() * 70) }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t
  })()
  const mist: THREE.Sprite[] = []
  {
    const dx = 0.894, dz = -0.447, cx = dz, cz = -dx // up the cliff, and across it
    const bx = WATERFALL.x - dx * 2.6, bz = WATERFALL.z - dz * 2.6, len = 6.2, rows = 10, half = 1.7, pos: number[] = [], uv: number[] = [], idx: number[] = []
    let yB = 0, total = 0, prev: [number, number] | null = null
    for (let i = 0; i <= rows; i++) {
      const t = i / rows, px = bx + dx * len * t - dx * 0.7, pz = bz + dz * len * t - dz * 0.7, y = height(bx + dx * len * t, bz + dz * len * t) + 0.45
      if (i === 0) yB = y
      if (prev) total += Math.hypot(len / rows, y - prev[1]); prev = [0, y]
      for (const s of [-1, 1]) { pos.push(px + cx * half * s, y, pz + cz * half * s); uv.push(s > 0 ? 1 : 0, total / 9) }
      if (i < rows) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx)
    const falls = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: fallTex, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide })); falls.renderOrder = 3; group.add(falls)
    const px = bx - dx * 1.6, pz = bz - dz * 1.6, py = height(px, pz)
    const pool = new THREE.Mesh(new THREE.CircleGeometry(1.7, 24).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#6fb5cc', roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.85, depthWrite: false }))
    pool.position.set(px, py + 0.05, pz); pool.renderOrder = 2; group.add(pool)
    for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU, g2 = rockGeo(i).scale(0.45, 0.4, 0.45); S.push(g2.translate(px + Math.cos(a) * 1.9, py + 0.05, pz + Math.sin(a) * 1.9)) }
    for (let i = 0; i < 3; i++) { const s = glow('#ffffff', 2.4, 0.4); s.position.set(bx - dx * 0.4 + cx * (i - 1) * 1.1, yB + 0.3, bz - dz * 0.4 + cz * (i - 1) * 1.1); group.add(s); mist.push(s) }
  }

  // ---------------- snowy firs, green lower down, and crags (instanced per cell) ----------------
  const cells = new Map<string, { snow: THREE.Matrix4[]; green: THREE.Matrix4[]; rock: THREE.Matrix4[]; x: number; z: number }>()
  const cellOf = (x: number, z: number) => {
    const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`; let c = cells.get(key)
    if (!c) cells.set(key, (c = { snow: [], green: [], rock: [], x: (Math.floor(x / CELL) + 0.5) * CELL, z: (Math.floor(z / CELL) + 0.5) * CELL }))
    return c
  }
  const clear = (x: number, z: number, pad: number) =>
    Math.hypot(x - ALPENROSE.x, z - ALPENROSE.z) > 36 + pad && Math.hypot(x - OBSERVATORY.x, z - OBSERVATORY.z) > 16 + pad && Math.hypot(x - TARN.x, z - TARN.z) > 24 + pad &&
    Math.hypot(x - FROST_HELIPAD.x, z - FROST_HELIPAD.z) > 12 + pad && Math.hypot(x - WATERFALL.x, z - WATERFALL.z) > 7 + pad && Math.hypot(x - 307, z + 240) > 26 + pad &&
    roadDist(x, z) > 5 + pad && railDist(x, z) > 6 + pad && waterLevel(x, z) < -1e5
  const STEP = 5.2 / Math.sqrt(k)
  for (let gx = 160; gx < 420; gx += STEP) for (let gz = -420; gz < -160; gz += STEP) {
    const x = gx + (r() - 0.5) * STEP, z = gz + (r() - 0.5) * STEP, roll = r()
    if (edgeR(x, z) > 440 || Math.hypot(x - FROST.x, z - FROST.z) > FROST.r + 20) continue
    const y = height(x, z), sl = slope(x, z), sk = snowK(x, z, y)
    if (y < 2.5 || sl > 1.5 || !clear(x, z, 0)) continue // shortcut: firs stand on slopes up to 1.5 (most of the mountain is steeper than walking allows), not only < 1.0
    if (roll > 0.42 + 0.4 * sk) { if (roll > 0.95 && sl > 0.5) cellOf(x, z).rock.push(place(x, y - 0.3, z, r() * TAU, 0.6 + r() * 1.4)); continue }
    const s = (sk > 0.5 ? 0.75 : 0.9) + r() * 0.5, snowy = sk > 0.45 + (r() - 0.5) * 0.2
    ;(snowy ? cellOf(x, z).snow : cellOf(x, z).green).push(place(x, y - 0.15, z, r() * TAU, s))
    if (edgeR(x, z) < 385) solids.push({ x, z, r: 0.35 * s })
  }
  const firMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })
  const snowGeo = firGeo(true), greenGeo = firGeo(false), rGeo = rockGeo(3)
  const chunks: THREE.Object3D[] = []
  for (const c of cells.values()) {
    const g = new THREE.Group(); g.userData.c = c
    if (c.snow.length) g.add(instanced(snowGeo, firMat, c.snow))
    if (c.green.length) g.add(instanced(greenGeo, firMat, c.green))
    if (c.rock.length) g.add(instanced(rGeo, firMat, c.rock))
    group.add(g); chunks.push(g)
  }

  // ---------------- merge the static parts ----------------
  group.add(merged(S))
  const winMat = new THREE.MeshBasicMaterial({ color: '#8e9aa6' }), dayWin = new THREE.Color('#8e9aa6'), nightWin = new THREE.Color('#ffd38a')
  if (WN.length) group.add(merged(WN, winMat, false))
  if (LEAF.length) group.add(merged(LEAF, seasonal(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }))))

  const update = (dt: number, t: number, me: THREE.Vector3, night: number) => {
    for (const g of chunks) { const c = g.userData.c as { x: number; z: number }; g.visible = Math.hypot(c.x - me.x, c.z - me.z) < FAR + CELL * 0.71 }
    fallTex.offset.y = (fallTex.offset.y + dt * 1.4) % 1
    for (const [i, s] of mist.entries()) s.material.opacity = 0.3 + 0.12 * Math.sin(t * 2.3 + i * 2)
    winMat.color.copy(dayWin).lerp(nightWin, Math.min(1, night * 1.3))
    for (const l of lamps) l.material.opacity = night * 0.9
  }

  return {
    group, solids, canopies,
    actions: {
      telescope: (who) => (who === 'me' ? 'The sky leaps closer. Craters on the moon, and more stars than you can count.' : 'Your person is looking through the telescope. Wave at the sky.'),
    },
    update,
  }
}
