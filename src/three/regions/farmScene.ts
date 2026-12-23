// Hayfield's meshes (a lazy chunk): the farmstead (barn, silos, farmhouse, paddock and cows), the windmills on their hill,
// the scarecrow, an orchard on the pasture fields and the crops themselves, instanced over the patchwork cropAt() paints.
// Crops are chunked per 64 m cell and hidden beyond ~110 m; everything static is merged into one mesh per material.
import * as THREE from 'three'
import type { RealmQuality, RealmScene } from '../realms/types'
import type { Solid } from '../vegetation'
import type { Sphere } from '../camera'
import { seasonal } from '../vegetation'
import { CROPS, cropAt, height } from '../terrain'
import { FARM } from '../outer'
import { box, cone, cyl, gable, glow, instanced, merged, paint, place, rng, roomWalls, sign } from '../realms/kit'
import { BARN, BELL, FARMHOUSE, FARM_HELIPAD, HAY_SEAT, MILLS, PADDOCK, SCARECROW, SILOS } from './farm'

/* ---------------- small builders shared with mereScene.ts ---------------- */
const MX = new THREE.Matrix4()
/** move local parts (built round 0,0,0, forward +z) to a spot in the world, turned by yaw */
export function xf(parts: THREE.BufferGeometry[], x: number, y: number, z: number, yaw: number) {
  MX.makeRotationY(yaw).setPosition(x, y, z); for (const p of parts) p.applyMatrix4(MX); return parts
}
/** a painted geometry tilted about x and z first (kit.paint only turns about y) */
export function tilt(g: THREE.BufferGeometry, hex: string, x: number, y: number, z: number, rx = 0, rz = 0, ry = 0) { if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); return paint(g, hex, x, y, z, ry) }
/** the lowest ground under a w×d footprint (so a building never floats on a slope; its footing reaches down to it) */
export function footY(x: number, z: number, w: number, d: number, yaw: number) {
  const c = Math.cos(yaw), s = Math.sin(yaw); let lo = height(x, z)
  for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 1], [0, -1], [1, 0], [-1, 0]]) { const lx = (a * w) / 2, lz = (b * d) / 2; lo = Math.min(lo, height(x + lx * c + lz * s, z - lx * s + lz * c)) }
  return lo
}
/** a pitched roof over a span×len box whose eaves are at y: the attic triangles in the wall colour, two roof slabs with an overhang. Ridge along z. */
export function pitched(span: number, len: number, rise: number, y: number, wallHex: string, roofHex: string, over = 0.45): THREE.BufferGeometry[] {
  const th = Math.atan2(rise, span / 2), L = Math.hypot(span / 2, rise) + over, out = [gable(span, len, rise, wallHex, 0, y, 0)]
  for (const s of [1, -1]) {
    const cx = s * (span / 4 + Math.cos(th) * over / 2) + s * Math.sin(th) * 0.12, cy = y + rise / 2 - Math.sin(th) * over / 2 + Math.cos(th) * 0.12
    out.push(tilt(new THREE.BoxGeometry(L, 0.22, len + over * 2), roofHex, cx, cy, 0, 0, -s * th))
  }
  out.push(box(0.56, 0.24, len + over * 2, roofHex, 0, y + rise - 0.02, 0)) // ridge cap: the two slabs stop at the ridge line and leave a V gap between their tops
  return out
}
/** a window: the glass goes in the glow list (lit at night), a frame in the parts */
export function windowAt(parts: THREE.BufferGeometry[], glass: THREE.BufferGeometry[], w: number, h: number, x: number, y: number, z: number, ry = 0, frame = '#f4ecdc') {
  glass.push(box(w, h, 0.06, '#ffd8a0', x, y, z, ry))
  parts.push(box(w + 0.16, 0.1, 0.12, frame, x, y - 0.06, z, ry), box(w + 0.16, 0.1, 0.12, frame, x, y + h - 0.04, z, ry))
}
/** the glow material for windows and lanterns: dim grey by day, warm at night */
export function nightGlow() {
  const m = new THREE.MeshBasicMaterial({ color: '#8a8f99' }), day = new THREE.Color('#7d828a'), lit = new THREE.Color('#ffd27a')
  return { m, set: (n: number) => m.color.copy(day).lerp(lit, Math.min(1, n * 1.3)) }
}
/** a post-and-rail fence from a to b */
export function fence(parts: THREE.BufferGeometry[], ax: number, az: number, bx: number, bz: number, hex = '#8a6a48') {
  const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(len / 2.4)), yaw = Math.atan2(bx - ax, bz - az)
  for (let i = 0; i <= n; i++) { const x = ax + ((bx - ax) * i) / n, z = az + ((bz - az) * i) / n; parts.push(box(0.12, 1.25, 0.12, hex, x, height(x, z) - 0.25, z)) }
  for (let i = 0; i < n; i++) {
    const x0 = ax + ((bx - ax) * i) / n, z0 = az + ((bz - az) * i) / n, x1 = ax + ((bx - ax) * (i + 1)) / n, z1 = az + ((bz - az) * (i + 1)) / n
    const y0 = height(x0, z0), y1 = height(x1, z1), seg = Math.hypot(x1 - x0, z1 - z0), pitch = Math.atan2(y1 - y0, seg)
    for (const hh of [0.45, 0.85]) parts.push(tilt(new THREE.BoxGeometry(0.06, 0.1, seg + 0.1), hex, (x0 + x1) / 2, (y0 + y1) / 2 + hh, (z0 + z1) / 2, -pitch, 0, yaw))
  }
}

/* ---------------- crops ---------------- */
function quad(w: number, h: number, ry: number, lo: string, hi: string, x = 0, y = 0, z = 0, tiltX = 0) {
  const g = new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0); if (tiltX) g.rotateX(tiltX); g.rotateY(ry); g.translate(x, y, z)
  const p = g.attributes.position, c = new Float32Array(p.count * 3), a = new THREE.Color(lo), b = new THREE.Color(hi), t = new THREE.Color()
  for (let i = 0; i < p.count; i++) { t.copy(a).lerp(b, Math.min(1, Math.max(0, (p.getY(i) - y) / (h || 1)))); c.set([t.r, t.g, t.b], i * 3) }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.deleteAttribute('uv'); return g.toNonIndexed()
}
const mergeAll = (gs: THREE.BufferGeometry[]) => { const m = merged(gs).geometry; return m }
function cropGeo(kind: string): THREE.BufferGeometry {
  if (kind === 'wheat') return mergeAll([0, 1, 2].map((k) => quad(0.95, 0.95, (k * Math.PI) / 3, '#8f7d3c', '#e8cf6c')))
  if (kind === 'corn') return mergeAll([
    quad(0.22, 2.2, 0, '#4b7f2e', '#7da545'), quad(0.22, 2.2, Math.PI / 2, '#4b7f2e', '#7da545'),
    ...[0, 1.6, 3.2, 4.8].map((a, i) => quad(0.26, 0.95, a, '#3f7a2a', '#6fa040', 0, 0.55 + i * 0.32, 0, 0.85)),
    quad(0.3, 0.35, 0.4, '#c9b45c', '#e7d27a', 0, 2.15, 0),
  ])
  if (kind === 'lavender') { const g = new THREE.OctahedronGeometry(0.42, 0).scale(1, 0.8, 1).translate(0, 0.34, 0); return paint(g, '#8f7cc8') }
  // sunflower: a stalk, a ring of petals and a brown face, all turned to the morning sun
  const petals = paint(new THREE.CircleGeometry(0.44, 9).translate(0, 0, -0.02), '#f2c230', 0, 1.78, 0), face = paint(new THREE.CylinderGeometry(0.22, 0.22, 0.08, 9).rotateX(Math.PI / 2), '#5a3a1e', 0, 1.78, 0.02)
  return mergeAll([quad(0.12, 1.75, 0, '#3f7a2a', '#5f9a3a'), quad(0.12, 1.75, Math.PI / 2, '#3f7a2a', '#5f9a3a'), quad(0.5, 0.3, 0.6, '#3f7a2a', '#5f9a3a', 0, 0.8, 0, 0.9), petals, face])
}
/** spacing along and across the rows (metres) and size jitter, per crop */
const PLANT: Record<string, { du: number; dv: number; s: number }> = { wheat: { du: 0.95, dv: 1.0, s: 0.18 }, corn: { du: 1.0, dv: 1.3, s: 0.15 }, lavender: { du: 1.3, dv: 1.45, s: 0.2 }, sunflower: { du: 1.1, dv: 1.4, s: 0.12 } }
const CELL = 64, CROP_FAR = 110

export function build(q: RealmQuality): RealmScene {
  const group = new THREE.Group(), solids: Solid[] = [], canopies: Sphere[] = [], parts: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = []
  const R = rng(9137), glowM = nightGlow()
  const dens = q.mobile ? 0.6 : 1

  /* ---- the barn: red walls, white trim, the gable end with big open doors facing the yard ---- */
  {
    const { w, d, yaw } = BARN, H = 5.4, rise = 3.6, y0 = footY(BARN.x, BARN.z, w, d, yaw), p: THREE.BufferGeometry[] = [], red = '#a8352b', white = '#f2ece0'
    p.push(box(w + 0.5, 2.0, d + 0.5, '#8d8678', 0, -1.8, 0), box(w - 0.3, 0.12, d - 0.3, '#6e5a42', 0, 0.2, 0)) // stone footing, a plank floor
    p.push(box(w, H, 0.3, red, 0, 0.2, -d / 2), box(0.3, H, d, red, -w / 2, 0.2, 0), box(0.3, H, d, red, w / 2, 0.2, 0))
    const door = 5.2, side = (w - door) / 2
    p.push(box(side, H, 0.3, red, -(door / 2 + side / 2), 0.2, d / 2), box(side, H, 0.3, red, door / 2 + side / 2, 0.2, d / 2), box(door, 1.25, 0.3, red, 0, 0.2 + H - 1.25, d / 2))
    p.push(...pitched(w + 0.3, d + 0.3, rise, H + 0.2, red, '#4f4a48', 0.6))
    for (const s of [-1, 1]) { // corner trim, the two doors swung open against the wall, their white X bracing
      p.push(box(0.36, H, 0.36, white, s * w / 2, 0.2, d / 2), box(0.36, H, 0.36, white, s * w / 2, 0.2, -d / 2))
      const hx = s * (door / 2 + 0.05), lz = d / 2 + 1.3
      p.push(box(0.12, 4.0, 2.6, red, hx + s * 0.15, 0.2, lz))
      for (const k of [1, -1]) p.push(tilt(new THREE.BoxGeometry(0.06, 0.16, 4.6), white, hx + s * 0.23, 2.2, lz, k * Math.atan2(4.0, 2.6)))
    }
    p.push(box(door + 0.4, 0.2, 0.36, white, 0, 0.2 + H - 1.3, d / 2 + 0.02))
    p.push(box(1.8, 1.6, 0.1, '#3a2a20', 0, H + 0.8, d / 2 + 0.17), box(2.0, 0.12, 0.14, white, 0, H + 2.45, d / 2 + 0.2)) // the hayloft door
    p.push(box(1.6, 1.3, 1.6, white, 0, H + 0.2 + rise - 0.2, 0), cone(1.3, 1.1, '#4f4a48', 0, H + 0.2 + rise + 1.1, 0, 4, Math.PI / 4)) // the cupola
    for (const [x, z] of [[-4, -3], [-3, -1.6], [4.5, -3.2], [3, 0.5]]) p.push(tilt(new THREE.CylinderGeometry(0.75, 0.75, 1.3, 12), '#d7b45a', x, 0.95, z, 0, Math.PI / 2)) // hay inside
    parts.push(...xf(p, BARN.x, y0, BARN.z, yaw)); solids.push(...roomWalls(BARN.x, BARN.z, yaw, w, d, door))
  }
  /* ---- silos ---- */
  for (const s of SILOS) {
    const y0 = footY(s.x, s.z, s.r * 2, s.r * 2, 0), p: THREE.BufferGeometry[] = []
    p.push(cyl(s.r + 0.3, s.r + 0.3, 2, '#8d8678', 0, -1.8, 0, 14), cyl(s.r, s.r, s.h, '#c9ccd0', 0, 0, 0, 14), paint(new THREE.SphereGeometry(s.r, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), '#9aa3ab', 0, s.h, 0))
    for (let k = 1; k < 5; k++) p.push(cyl(s.r + 0.04, s.r + 0.04, 0.12, '#8f969c', 0, (s.h * k) / 5, 0, 14))
    p.push(box(0.5, s.h, 0.1, '#7d848a', 0, 0, s.r + 0.02)) // the ladder strip
    parts.push(...xf(p, s.x, y0, s.z, 0)); solids.push({ x: s.x, z: s.z, r: s.r + 0.3 })
  }
  /* ---- the farmhouse: cream walls, a green door, a porch and a chimney ---- */
  {
    const { w, d, yaw } = FARMHOUSE, H = 3.0, y0 = footY(FARMHOUSE.x, FARMHOUSE.z, w, d, yaw), p: THREE.BufferGeometry[] = [], gl: THREE.BufferGeometry[] = []
    p.push(box(w + 0.4, 2.0, d + 0.4, '#8d8678', 0, -1.8, 0), box(w, H, d, '#f1e6cc', 0, 0.2, 0))
    const roof = pitched(d, w, 2.2, H + 0.2, '#f1e6cc', '#6f3f32', 0.5); xf(roof, 0, 0, 0, Math.PI / 2); p.push(...roof)
    p.push(box(0.7, 1.8, 0.7, '#a79684', w * 0.25, H + 1.2, -0.8), box(1.0, 1.9, 0.1, '#3f6a52', -1.2, 0.2, d / 2 + 0.03))
    for (const x of [1.0, 3.0, -3.3]) windowAt(p, gl, 0.9, 0.9, x, 1.4, d / 2 + 0.03)
    for (const z of [-1.5, 1.5]) { windowAt(p, gl, 0.9, 0.9, w / 2 + 0.03, 1.4, z, Math.PI / 2); windowAt(p, gl, 0.9, 0.9, -w / 2 - 0.03, 1.4, z, Math.PI / 2) }
    p.push(box(w, 0.18, 2.2, '#9a7a56', 0, 0.2, d / 2 + 1.1), box(w + 0.4, 0.14, 2.6, '#6f3f32', 0, 2.75, d / 2 + 1.2))
    for (const x of [-w / 2 + 0.3, 0, w / 2 - 0.3]) p.push(box(0.14, 2.55, 0.14, '#f4ecdc', x, 0.2, d / 2 + 2.1))
    parts.push(...xf(p, FARMHOUSE.x, y0, FARMHOUSE.z, yaw)); glass.push(...xf(gl, FARMHOUSE.x, y0, FARMHOUSE.z, yaw))
    solids.push(...roomWalls(FARMHOUSE.x, FARMHOUSE.z, yaw, w, d, 0))
  }
  /* ---- the paddock and its fence ---- */
  { const { x, z, w, d } = PADDOCK, a = [x - w / 2, z - d / 2], b = [x + w / 2, z - d / 2], c = [x + w / 2, z + d / 2], e = [x - w / 2, z + d / 2]
    fence(parts, a[0], a[1], b[0], b[1]); fence(parts, b[0], b[1], c[0], c[1]); fence(parts, c[0], c[1], e[0], e[1]); fence(parts, e[0], e[1], a[0], a[1])
    parts.push(box(2.2, 0.6, 0.8, '#7a8a96', x - w / 2 + 2, height(x - w / 2 + 2, z) - 0.05, z)) } // a water trough
  /* ---- hay bales: a row to sit on by the yard, more scattered on the pasture fields ---- */
  const bale = (x: number, z: number, yaw: number) => parts.push(tilt(new THREE.CylinderGeometry(0.75, 0.75, 1.25, 12), '#d4b25c', x, height(x, z) + 0.7, z, 0, Math.PI / 2, yaw))
  for (const o of [-1.4, 0, 1.4]) bale(HAY_SEAT.x + Math.cos(HAY_SEAT.yaw) * o, HAY_SEAT.z - Math.sin(HAY_SEAT.yaw) * o, HAY_SEAT.yaw)
  solids.push({ x: HAY_SEAT.x, z: HAY_SEAT.z - Math.cos(HAY_SEAT.yaw) * 0.6, r: 0.6 })
  /* ---- the farm bell on its post (the bell itself swings, see actions) ---- */
  const bellY = height(BELL.x, BELL.z)
  parts.push(box(0.16, 2.9, 0.16, '#6a4a2e', BELL.x - 0.5, bellY - 0.2, BELL.z), box(0.16, 2.9, 0.16, '#6a4a2e', BELL.x + 0.5, bellY - 0.2, BELL.z), box(1.3, 0.16, 0.2, '#6a4a2e', BELL.x, bellY + 2.7, BELL.z))
  const bell = new THREE.Mesh(paint(new THREE.CylinderGeometry(0.12, 0.3, 0.42, 10).translate(0, -0.3, 0), '#c9a246'), new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.7, roughness: 0.35 }))
  bell.position.set(BELL.x, bellY + 2.68, BELL.z); bell.castShadow = true; group.add(bell); solids.push({ x: BELL.x, z: BELL.z, r: 0.7 })
  /* ---- the scarecrow ---- */
  { const y = height(SCARECROW.x, SCARECROW.z), p: THREE.BufferGeometry[] = []
    p.push(box(0.1, 2.4, 0.1, '#6a4a2e', 0, -0.4, 0), box(1.7, 0.08, 0.08, '#6a4a2e', 0, 1.45, 0), box(0.6, 0.75, 0.32, '#5b7fb0', 0, 1.0, 0), box(0.22, 0.5, 0.18, '#7a5a3a', -0.2, 0.55, 0), box(0.22, 0.5, 0.18, '#7a5a3a', 0.2, 0.55, 0))
    p.push(paint(new THREE.SphereGeometry(0.24, 10, 8), '#e4cf8f', 0, 1.95, 0), cyl(0.5, 0.5, 0.05, '#c9a24a', 0, 2.1, 0, 12), cone(0.25, 0.32, '#c9a24a', 0, 2.12, 0, 10))
    for (const s of [-1, 1]) p.push(box(0.18, 0.18, 0.12, '#d6c07a', s * 0.9, 1.45, 0))
    parts.push(...xf(p, SCARECROW.x, y, SCARECROW.z, 0.6)); solids.push({ x: SCARECROW.x, z: SCARECROW.z, r: 0.3 }) }
  /* ---- the windmills: white towers, thatch caps, sails that turn (one mesh per mill, shared geometry) ---- */
  const sailGeo = (() => {
    const p: THREE.BufferGeometry[] = [cyl(0.32, 0.32, 0.5, '#5a4a3a', 0, -0.25, 0, 10).rotateX(Math.PI / 2)]
    for (let k = 0; k < 4; k++) {
      const arm = [box(0.2, 5.6, 0.14, '#6a4a2e', 0, 0.2, 0), box(1.25, 4.4, 0.05, '#f3ede0', 0.78, 1.3, -0.04)]
      for (let r = 0; r < 6; r++) arm.push(box(1.35, 0.06, 0.07, '#6a4a2e', 0.72, 1.3 + r * 0.82, 0.02))
      for (const g of arm) { g.rotateZ((k * Math.PI) / 2); p.push(g) }
    }
    return merged(p).geometry
  })()
  const sailMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), sails: THREE.Mesh[] = []
  for (const m of MILLS) {
    const y0 = footY(m.x, m.z, 4.8, 4.8, m.face), top = 9.5, p: THREE.BufferGeometry[] = [], gl: THREE.BufferGeometry[] = []
    // the tower is turned a half segment so a flat face (not an edge) looks forward; the door and windows sit on that tapering face
    const face = (y: number) => Math.cos(Math.PI / 10) * (2.4 - (0.8 * y) / top)
    p.push(cyl(2.8, 2.8, 2.6, '#8d8678', 0, -2.4, 0, 10), paint(new THREE.CylinderGeometry(1.6, 2.4, top, 10), '#efe7d6', 0, top / 2, 0, Math.PI / 10), cone(2.15, 2.6, '#8a6a42', 0, top, 0, 10), box(0.9, 1.8, 0.12, '#5a4030', 0, 0.1, face(1.0) + 0.04))
    windowAt(p, gl, 0.5, 0.6, 0, 4.2, face(4.5) + 0.01); windowAt(p, gl, 0.45, 0.55, 0, 7.0, face(7.28) + 0.01)
    parts.push(...xf(p, m.x, y0, m.z, m.face)); glass.push(...xf(gl, m.x, y0, m.z, m.face)); solids.push({ x: m.x, z: m.z, r: 2.5 })
    const s = new THREE.Mesh(sailGeo, sailMat); s.castShadow = true
    const hub = new THREE.Group(); hub.position.set(m.x + Math.sin(m.face) * 2.25, y0 + top + 0.4, m.z + Math.cos(m.face) * 2.25); hub.rotation.y = m.face; hub.add(s); group.add(hub)
    s.rotation.z = R() * 6; sails.push(s)
  }
  /* ---- a farm sign by the yard ---- */
  { const sx = FARMHOUSE.x + 6, sz = FARMHOUSE.z + 11, y = height(sx, sz), sg = sign('Hayfield Farm', 2.2, 0.7, '#f3e7c8', '#4a3b28', 'italic 600 64px Lora, Georgia, serif')
    sg.position.set(sx, y + 1.5, sz); sg.rotation.y = 0.3; group.add(sg); parts.push(box(0.12, 1.6, 0.12, '#6a4a2e', sx - 0.9, y - 0.2, sz), box(0.12, 1.6, 0.12, '#6a4a2e', sx + 0.9, y - 0.2, sz)) }

  /* ---- crops, the orchard and bales on the fields, by walking every field of the patchwork ---- */
  const cells = new Map<string, THREE.Matrix4[]>(), trunks: THREE.Matrix4[] = [], crowns: THREE.Matrix4[] = [], ang = 0.35, ca = Math.cos(ang), sa = Math.sin(ang)
  const clear = (x: number, z: number, r: number) => MILLS.some((m) => (x - m.x) ** 2 + (z - m.z) ** 2 < r * r) || (x - SCARECROW.x) ** 2 + (z - SCARECROW.z) ** 2 < 1.5 || (x - FARM_HELIPAD.x) ** 2 + (z - FARM_HELIPAD.z) ** 2 < 100
  const u0 = Math.floor(((FARM.x * ca - FARM.z * sa) - FARM.r) / 28), u1 = Math.ceil(((FARM.x * ca - FARM.z * sa) + FARM.r) / 28)
  const v0 = Math.floor(((FARM.x * sa + FARM.z * ca) - FARM.r) / 19), v1 = Math.ceil(((FARM.x * sa + FARM.z * ca) + FARM.r) / 19)
  for (let cu = u0; cu <= u1; cu++) for (let cv = v0; cv <= v1; cv++) {
    const uc = (cu + 0.5) * 28, vc = (cv + 0.5) * 19, xc = uc * ca + vc * sa, zc = -uc * sa + vc * ca, f = cropAt(xc, zc)
    if (!f) continue
    const kind = CROPS[f.kind]
    if (kind === 'plowed') continue
    if (kind === 'pasture') { // a few apple trees and bales out on the grass
      for (let i = 0; i < 3; i++) {
        const x = xc + (R() - 0.5) * 20, z = zc + (R() - 0.5) * 12; if (cropAt(x, z)?.kind !== 5 || clear(x, z, 8)) continue
        if (i === 2) { bale(x, z, R() * 3); continue }
        const y = height(x, z), s = 0.85 + R() * 0.4; trunks.push(place(x, y, z, R() * 6, s)); crowns.push(place(x, y + 2.2 * s, z, R() * 6, s))
        solids.push({ x, z, r: 0.3 }); canopies.push({ x, y: y + 2.6 * s, z, r: 1.7 * s })
      }
      continue
    }
    const P = PLANT[kind], du = P.du / dens ** 0.5, dv = P.dv / dens ** 0.5
    for (let u = cu * 28 + du / 2; u < (cu + 1) * 28; u += du) for (let v = cv * 19 + dv / 2; v < (cv + 1) * 19; v += dv) {
      const jx = u + (R() - 0.5) * du * 0.4, jz = v + (R() - 0.5) * dv * 0.3, x = jx * ca + jz * sa, z = -jx * sa + jz * ca
      const c = cropAt(x, z); if (!c || c.kind !== f.kind || clear(x, z, 13)) continue
      const key = `${kind}:${Math.floor(x / CELL)},${Math.floor(z / CELL)}`; let l = cells.get(key); if (!l) cells.set(key, (l = []))
      l.push(place(x, height(x, z) - 0.04, z, kind === 'sunflower' ? 0.8 + (R() - 0.5) * 0.4 : R() * 6, 1 + (R() - 0.5) * 2 * P.s))
    }
  }
  const cropMat = seasonal(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })), geos: Record<string, THREE.BufferGeometry> = {}
  const chunks: { m: THREE.InstancedMesh; x: number; z: number }[] = []
  for (const [key, mats] of cells) {
    const kind = key.split(':')[0]; geos[kind] ??= cropGeo(kind)
    const m = instanced(geos[kind], cropMat, mats, false); group.add(m)
    chunks.push({ m, x: m.boundingSphere!.center.x, z: m.boundingSphere!.center.z })
  }
  if (trunks.length) {
    group.add(instanced(paint(new THREE.CylinderGeometry(0.16, 0.24, 2.4, 6).translate(0, 1.2, 0), '#6b4a30'), new THREE.MeshLambertMaterial({ vertexColors: true }), trunks))
    const crown = paint(new THREE.IcosahedronGeometry(1.7, 0).scale(1, 0.85, 1).translate(0, 0.4, 0), '#4f8f3e')
    group.add(instanced(crown, seasonal(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })), crowns))
  }

  /* ---- cows: one instanced mesh, a slow graze and bob ---- */
  const cowGeo = merged([
    box(0.85, 0.75, 1.7, '#f4f1ea', 0, 0.75, 0), box(0.87, 0.4, 0.6, '#2a2624', 0, 1.0, -0.2), box(0.6, 0.35, 0.5, '#2a2624', 0.14, 0.9, 0.55),
    box(0.44, 0.44, 0.55, '#f4f1ea', 0, 1.18, 1.05), box(0.4, 0.22, 0.2, '#e8b8a8', 0, 1.02, 1.36), box(0.6, 0.06, 0.06, '#e9e2cc', 0, 1.45, 0.95),
    ...[[-0.3, -0.62], [0.3, -0.62], [-0.3, 0.62], [0.3, 0.62]].map(([x, z]) => box(0.16, 0.78, 0.16, '#3a3430', x, 0, z)), box(0.06, 0.6, 0.06, '#2a2624', 0, 0.55, -0.88),
  ]).geometry
  const cowState = Array.from({ length: q.mobile ? 4 : 6 }, (_, i) => ({ x: PADDOCK.x + (R() - 0.5) * (PADDOCK.w - 3), z: PADDOCK.z + (R() - 0.5) * (PADDOCK.d - 3), yaw: R() * 6.28, ph: i * 1.3 }))
  const cows = instanced(cowGeo, new THREE.MeshLambertMaterial({ vertexColors: true }), cowState.map((c) => place(c.x, height(c.x, c.z), c.z, c.yaw)))
  group.add(cows)
  let moo = 0

  /* ---- the merged static meshes ---- */
  const statics = merged(parts); group.add(statics)
  const win = merged(glass, glowM.m, false); group.add(win)
  const lamp = glow('#ffcf8a', 2.2, 0); lamp.position.set(FARMHOUSE.x - 1.2, footY(FARMHOUSE.x, FARMHOUSE.z, FARMHOUSE.w, FARMHOUSE.d, 0) + 2.6, FARMHOUSE.z + FARMHOUSE.d / 2 + 0.6); group.add(lamp)

  let bellA = 0, bellV = 0
  return {
    group, solids, canopies,
    flowers: [...cells.entries()].filter(([k]) => k.startsWith('lavender') || k.startsWith('sunflower')).slice(0, 12).map(([, l]) => new THREE.Vector3().setFromMatrixPosition(l[Math.floor(l.length / 2)]).add(new THREE.Vector3(0, 1.2, 0))),
    actions: {
      'farm-bell': () => { bellV += 3.2; return 'Ding… ding. The sound rolls out over the fields.' },
      'farm-cows': () => { moo = 4; return 'The cows look up, still chewing. One of them moos, very softly.' },
    },
    update(dt, t, me, night) {
      for (const s of sails) s.rotation.z -= dt * 0.55
      bellV += (-bellA * 9 - bellV * 1.2) * dt; bellA += bellV * dt; bell.rotation.x = bellA * 0.5
      moo = Math.max(0, moo - dt)
      cowState.forEach((c, i) => { // grazing heads dip and rise; a hello lifts them all
        const lift = moo > 0 ? 0.04 : 0.02 * Math.sin(t * 0.7 + c.ph), y = height(c.x, c.z)
        cows.setMatrixAt(i, place(c.x, y + lift, c.z, c.yaw + 0.05 * Math.sin(t * 0.13 + c.ph)))
      })
      cows.instanceMatrix.needsUpdate = true
      for (const c of chunks) c.m.visible = Math.hypot(c.x - me.x, c.z - me.z) < CROP_FAR + CELL * 0.5
      glowM.set(night); lamp.material.opacity = night * 0.85
    },
  }
}
