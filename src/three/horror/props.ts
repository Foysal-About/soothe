import * as THREE from 'three'
import { ellipsoid, lathe, merge, place, rng, tintGeo, torus } from '../../character/proc/shapes'

/**
 * Nightfall props: procedural low-poly meshes for the jungle survival-horror mode. No files: vertex-coloured parts merged per
 * material, weathered and rotten. Everything is local (ground y = 0, front toward +Z, metres); the caller places the group and
 * turns the local collider circles into world space.
 */
export interface Circle { x: number; z: number; r: number }
export interface House { group: THREE.Group; door: THREE.Object3D; walls: Circle[]; doorway: { x: number; z: number; w: number }; hide: { x: number; z: number }; glow: THREE.MeshStandardMaterial }

type G = THREE.BufferGeometry
type C = THREE.ColorRepresentation
type R = () => number

const WOODS = ['#3a2c22', '#45342a', '#4f3c2e', '#5a4433'] as const
const RUSTS = ['#5a3a26', '#6a4228', '#7a4a2a'] as const
const MOSS = '#2e4a2a', DARKW = '#33271e'
const sm = (a: number, b: number, x: number) => { const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }
const pick = <T>(r: R, a: readonly T[]) => a[Math.floor(r() * a.length)]
const mossy = (c: C, k: number) => new THREE.Color(c).lerp(new THREE.Color(MOSS), k)
const tmp = new THREE.Color()

/** vertex colour from a (bottom) to b (top) over the part's own height, with positional noise so flat faces are not uniform */
function col(g: G, a: C, b: C = a): G {
  const ca = new THREE.Color(a), cb = new THREE.Color(b)
  g.computeBoundingBox(); const bb = g.boundingBox!, h = bb.max.y - bb.min.y || 1
  return tintGeo(g, (x, y, z) => tmp.copy(ca).lerp(cb, sm(0, 1, (y - bb.min.y) / h)).multiplyScalar(0.9 + 0.12 * Math.sin(x * 7.3 + z * 5.1 + y * 3.7)))
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, a: C, b: C = a, rx = 0, ry = 0, rz = 0) =>
  col(place(new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz), a, b)
const UP = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1)
/** a round rod from point A to point B */
function beam(ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number, a: C, b: C = a, seg = 5): G {
  const A = new THREE.Vector3(ax, ay, az), B = new THREE.Vector3(bx, by, bz), d = B.clone().sub(A), len = d.length()
  const g = new THREE.CylinderGeometry(r, r, len, seg)
  g.applyMatrix4(new THREE.Matrix4().compose(A.add(B).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()), ONE))
  return col(g, a, b)
}
/** a cone from its base at (x,y,z) pointing along (dx,dy,dz) */
function spike(x: number, y: number, z: number, dx: number, dy: number, dz: number, len: number, r: number, a: C, b: C = a): G {
  const g = new THREE.ConeGeometry(r, len, 5); g.translate(0, len / 2, 0)
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(dx, dy, dz).normalize()), ONE))
  return col(g, a, b)
}
const rock = (sx: number, sy: number, sz: number, x: number, y: number, z: number, ry: number, detail = 1) =>
  col(place(new THREE.IcosahedronGeometry(1, detail).scale(sx, sy, sz), x, y, z, 0, ry, 0), '#5f5a4c', mossy('#8f8a74', 0.45))
const ground = (g: G) => { g.computeBoundingBox(); g.translate(0, -g.boundingBox!.min.y, 0); return g }
function mesh(g: G, m: THREE.Material, shadow = true) { const o = new THREE.Mesh(g, m); o.castShadow = shadow; o.receiveShadow = true; return o }

const vc = (o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95, ...o })
const MAT = vc(), IRON = vc({ roughness: 0.85, metalness: 0.35 })
const DARK = new THREE.MeshBasicMaterial({ color: '#000000' })
const GLASS = new THREE.MeshStandardMaterial({ color: '#9fb0a8', roughness: 0.2, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false })

let glowTex: THREE.CanvasTexture | null = null
/** additive radial glow (one shared canvas texture) for pickups and flames */
export function glowSprite(color: string, size: number): THREE.Sprite {
  if (!glowTex) {
    const c = document.createElement('canvas'); c.width = c.height = 64
    const x = c.getContext('2d')!, g = x.createRadialGradient(32, 32, 0, 32, 32, 32)
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)')
    x.fillStyle = g; x.fillRect(0, 0, 64, 64); glowTex = new THREE.CanvasTexture(c); glowTex.colorSpace = THREE.SRGBColorSpace
  }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }))
  s.scale.set(size, size, 1); return s
}

// ---------- houses ----------

interface Hole { a: number; b: number; y0: number; y1: number }
/** vertical plank wall along local x (-len/2..len/2) in the plane z = 0; holes are cut out, planks beside a hole are trimmed to it */
function plankWall(len: number, h: number, holes: Hole[], r: R): G[] {
  const out: G[] = [], n = Math.round(len / 0.3), pw = len / n
  for (let i = 0; i < n; i++) {
    const u = -len / 2 + (i + 0.5) * pw, c = pick(r, WOODS), top = h - r() * 0.1
    let s0 = u - pw / 2 + 0.01 + r() * 0.02, s1 = u + pw / 2 - 0.01 - r() * 0.02, segs: [number, number][] = [[0, top]]
    for (const o of holes) {
      if (u > o.a && u < o.b) segs = [[0, o.y0], [o.y1, top]]
      else if (s1 > o.a && s0 < o.b) { if (u < o.a) s1 = o.a; else s0 = o.b }
    }
    if (s1 - s0 < 0.03) continue
    for (const [y0, y1] of segs) if (y1 - y0 > 0.05) out.push(box(s1 - s0, y1 - y0, 0.06, (s0 + s1) / 2, (y0 + y1) / 2, 0, mossy(c, 0.3 + r() * 0.3), c, 0, 0, (r() - 0.5) * 0.03))
  }
  return out
}

interface ShellOpt { w: number; d: number; h: number; rise: number; door: number; doorH: number; wins: [number, number][]; wy0: number; wy1: number; wh: number; sag: number; holes: number }

/** a sagging pitched roof, ridge along z, boards running down the slopes; `holes` boards are missing on one side */
function roof(o: ShellOpt, r: R): G[] {
  const out: G[] = [], ov = 0.35, hw = o.w / 2 + ov, k = o.rise / (o.w / 2), a = Math.atan(k), L = Math.hypot(hw, hw * k) + 0.06
  const D = o.d + 2 * ov, n = Math.round(D / 0.34), bw = D / n, side = r() < 0.5 ? -1 : 1, i0 = 2 + Math.floor(r() * (n - 4 - o.holes))
  const top = o.h + o.rise, dip = (t: number) => o.sag * Math.sin(Math.PI * t), zOf = (i: number) => -D / 2 + (i + 0.5) * bw
  for (const s of [-1, 1]) for (let i = 0; i < n; i++) {
    if (s === side && i >= i0 && i < i0 + o.holes) continue
    const c = pick(r, WOODS)
    out.push(box(L, 0.05, bw - 0.02, s * hw / 2, top - hw * k / 2 - dip((i + 0.5) / n) + (r() - 0.5) * 0.05, zOf(i), mossy(c, 0.7), c, (r() - 0.5) * 0.04, 0, -s * a))
  }
  // one board snapped and hanging into the hole
  out.push(box(L * 0.45, 0.05, bw - 0.02, side * hw * 0.3, top - hw * k * 0.3 - dip(0.5) - 0.35, zOf(i0), DARKW, '#45342a', 0, 0, -side * (a + 0.6)))
  for (let j = 0; j < 4; j++) { const t0 = j / 4, t1 = (j + 1) / 4; out.push(beam(0, top - dip(t0) + 0.03, -D / 2 + t0 * D, 0, top - dip(t1) + 0.03, -D / 2 + t1 * D, 0.08, DARKW)) }
  return out
}

function doorLeaf(width: number, height: number, r: R): THREE.Object3D {
  const p: G[] = [], n = Math.max(3, Math.round(width / 0.2)), pw = width / n
  for (let i = 0; i < n; i++) { const c = pick(r, WOODS); p.push(box(pw - 0.015, height - r() * 0.06, 0.05, (i + 0.5) * pw, height / 2, 0, mossy(c, 0.4), c)) }
  for (const y of [0.3, height - 0.3]) p.push(box(width - 0.08, 0.12, 0.04, width / 2, y, -0.045, DARKW))
  p.push(box(0.1, Math.hypot(width - 0.1, height - 0.6), 0.04, width / 2, height / 2, -0.045, DARKW, DARKW, 0, 0, Math.atan2(width - 0.1, height - 0.6)))
  p.push(col(place(new THREE.TorusGeometry(0.05, 0.012, 4, 8), width - 0.12, height * 0.5, 0.05), RUSTS[1]))
  const pivot = new THREE.Object3D(); pivot.add(mesh(merge(p), MAT)); return pivot
}

/** walls, corner posts, door frame, windows, gables, roof, floor and step; the door pivot sits on the left jamb */
function shell(o: ShellOpt, r: R) {
  const { w, d, h, door, doorH } = o, hw = w / 2, hd = d / 2, p: G[] = [], panes: G[] = []
  for (const g of plankWall(w, h, [{ a: -door / 2, b: door / 2, y0: 0, y1: doorH }], r)) p.push(place(g, 0, 0, hd))
  for (const g of plankWall(w, h, [], r)) p.push(place(g, 0, 0, -hd))
  for (const s of [-1, 1]) {
    // a side wall's local u maps to world z = -u after the quarter turn
    const holes = o.wins.filter(([ws]) => ws === s).map(([, z]) => ({ a: -z - o.wh, b: -z + o.wh, y0: o.wy0, y1: o.wy1 }))
    for (const g of plankWall(d, h, holes, r)) p.push(place(g, s * hw, 0, 0, 0, Math.PI / 2))
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.push(box(0.16, h + 0.05, 0.16, sx * hw, (h + 0.05) / 2, sz * hd, mossy(DARKW, 0.5), '#45342a'))
  p.push(box(w + 0.2, 0.12, 0.14, 0, h, hd, DARKW), box(w + 0.2, 0.12, 0.14, 0, h, -hd, DARKW), box(0.14, 0.12, d, -hw, h, 0, DARKW), box(0.14, 0.12, d, hw, h, 0, DARKW))
  p.push(box(0.1, doorH, 0.12, -door / 2 - 0.05, doorH / 2, hd, DARKW), box(0.1, doorH, 0.12, door / 2 + 0.05, doorH / 2, hd, DARKW), box(door + 0.3, 0.12, 0.12, 0, doorH + 0.06, hd, DARKW))
  o.wins.forEach(([s, z], i) => {
    const x = s * hw, ym = (o.wy0 + o.wy1) / 2, wl = 2 * o.wh, wy = o.wy1 - o.wy0
    p.push(box(0.12, 0.08, wl + 0.16, x, o.wy0 - 0.04, z, DARKW), box(0.12, 0.08, wl + 0.16, x, o.wy1 + 0.04, z, DARKW))
    p.push(box(0.12, wy, 0.06, x, ym, z - o.wh - 0.03, DARKW), box(0.12, wy, 0.06, x, ym, z + o.wh + 0.03, DARKW))
    p.push(box(0.09, wy, 0.04, x, ym, z, DARKW), box(0.09, 0.04, wl, x, ym, z, DARKW))
    if (i === 0) p.push(box(0.04, 0.14, wl + 0.3, x + s * 0.06, ym, z, '#4f3c2e', '#4f3c2e', 0.6 + r() * 0.3)) // a board nailed across
    panes.push(place(new THREE.BoxGeometry(0.02, wy, wl), x, ym, z))
  })
  const tri = new THREE.Shape([new THREE.Vector2(-hw, 0), new THREE.Vector2(hw, 0), new THREE.Vector2(0, o.rise)])
  for (const sz of [-1, 1]) p.push(col(place(new THREE.ExtrudeGeometry(tri, { depth: 0.06, bevelEnabled: false }), 0, h, sz * hd - 0.03), '#45342a', DARKW))
  p.push(...roof(o, r))
  const nf = Math.round(w / 0.4)
  for (let i = 0; i < nf; i++) { const c = pick(r, WOODS); p.push(box(w / nf - 0.02, 0.05, d - 0.1, -hw + (i + 0.5) * (w / nf), 0.025, 0, mossy(c, 0.25), c)) }
  p.push(box(door + 0.8, 0.16, 0.5, 0, 0.08, hd + 0.3, mossy('#4f3c2e', 0.4), '#5a4433'))
  const pivot = doorLeaf(door - 0.02, doorH - 0.02, r); pivot.position.set(-door / 2, 0, hd)
  return { p, panes, door: pivot }
}

/** collider circles (r 0.35, about 0.55 m apart) along all four walls, with the doorway left free */
function wallCircles(w: number, d: number, door: number): Circle[] {
  const out: Circle[] = [], hw = w / 2, hd = d / 2, e = door / 2 + 0.35
  const run = (x0: number, z0: number, x1: number, z1: number) => {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.55))
    for (let i = 0; i <= n; i++) out.push({ x: x0 + (x1 - x0) * (i / n), z: z0 + (z1 - z0) * (i / n), r: 0.35 })
  }
  run(-hw, -hd, hw, -hd); run(-hw, -hd, -hw, hd); run(hw, -hd, hw, hd); run(-hw, hd, -e, hd); run(e, hd, hw, hd)
  return out
}

function house(p: G[], panes: G[], door: THREE.Object3D, w: number, d: number, doorW: number, hide: { x: number; z: number }): House {
  const group = new THREE.Group(), glow = new THREE.MeshStandardMaterial({ color: '#1a1612', emissive: '#ffb860', emissiveIntensity: 0, roughness: 0.3 })
  group.add(mesh(merge(p), MAT), mesh(merge(panes), glow, false), door)
  return { group, door, walls: wallCircles(w, d, doorW), doorway: { x: 0, z: d / 2, w: doorW }, hide, glow }
}

function chairGeo(): G {
  const p = [box(0.45, 0.05, 0.45, 0, 0.45, 0, '#4f3c2e'), box(0.45, 0.5, 0.04, 0, 0.72, -0.21, '#45342a')]
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.push(box(0.04, sz < 0 ? 0.95 : 0.45, 0.04, sx * 0.2, sz < 0 ? 0.475 : 0.225, sz * 0.2, DARKW))
  return merge(p)
}

export function cabin(seed: number): House {
  const r = rng(seed), w = 5, d = 4
  const s = shell({ w, d, h: 2.5, rise: 1.25, door: 1.0, doorH: 2.0, wins: [[-1, 0], [1, 0]], wy0: 1.1, wy1: 1.75, wh: 0.35, sag: 0.2 + r() * 0.1, holes: 3 }, r)
  const p = s.p
  // broken table: three legs, one snapped, the top slumped toward it
  const tx = -0.9, tz = 0.6
  p.push(box(1.1, 0.06, 0.7, tx, 0.55, tz, '#5a4433', '#5a4433', 0.1, 0.2, 0.16))
  for (const [lx, lz, lh] of [[0.48, 0.28, 0.66], [0.48, -0.28, 0.62], [-0.48, 0.28, 0.5], [-0.48, -0.28, 0.22]]) p.push(box(0.06, lh, 0.06, tx + lx, lh / 2, tz + lz, DARKW))
  p.push(box(0.5, 0.04, 0.12, tx - 0.4, 0.02, tz + 0.7, '#4f3c2e', '#4f3c2e', 0, 0.7, 0))
  // toppled chair
  const ch = ground(place(chairGeo(), 0, 0, 0, 0, r() * 6.28, Math.PI / 2)); ch.translate(0.6, 0, 1.0); p.push(ch)
  // bed frame against the left wall, its rotten mattress sagging
  const bx0 = -1.8, bz0 = -0.95
  for (const sx of [-1, 1]) { p.push(box(0.06, 0.2, 1.9, bx0 + sx * 0.45, 0.32, bz0, DARKW)); for (const sz of [-1, 1]) p.push(box(0.08, sz < 0 ? 0.95 : 0.55, 0.08, bx0 + sx * 0.45, sz < 0 ? 0.475 : 0.275, bz0 + sz * 0.92, DARKW)) }
  p.push(box(0.9, 0.5, 0.05, bx0, 0.65, bz0 - 0.93, '#4f3c2e'), box(0.9, 0.25, 0.05, bx0, 0.38, bz0 + 0.93, '#4f3c2e'))
  for (let i = 0; i < 5; i++) if (i !== 2) p.push(box(0.86, 0.03, 0.1, bx0, 0.4, bz0 - 0.7 + i * 0.35, '#5a4433'))
  p.push(col(place(ellipsoid(0.42, 0.08, 0.78, 8), bx0, 0.43, bz0 + 0.05, 0.04, 0, -0.05), '#4d463a', '#6e6450'))
  // tall wardrobe on the back wall, one door hanging open
  const wx = 1.4, wz = -1.62
  p.push(box(0.04, 2.1, 0.6, wx - 0.5, 1.07, wz, '#45342a'), box(0.04, 2.1, 0.6, wx + 0.5, 1.07, wz, '#45342a'), box(1.0, 2.1, 0.03, wx, 1.07, wz - 0.29, '#1e1712'))
  p.push(box(1.1, 0.08, 0.66, wx, 2.15, wz, DARKW, '#45342a'), box(1.0, 0.04, 0.6, wx, 0.12, wz, '#2a2018'), box(1.04, 0.1, 0.62, wx, 0.05, wz, DARKW))
  p.push(box(0.48, 1.9, 0.03, wx - 0.25, 1.07, wz + 0.3, '#4f3c2e', '#5a4433'))
  const a = 0.6 + r() * 0.4; p.push(box(0.48, 1.9, 0.03, wx + 0.5 - 0.24 * Math.cos(a), 1.07, wz + 0.3 + 0.24 * Math.sin(a), '#4f3c2e', '#5a4433', 0, a, 0))
  return house(p, s.panes, s.door, w, d, 1.0, { x: wx, z: -1.0 })
}

function pewGeo(len: number, broken: boolean, r: R): G {
  const c = pick(r, WOODS), p = [box(broken ? len * 0.6 : len, 0.06, 0.42, broken ? -len * 0.2 : 0, 0.45, 0, c, '#5a4433')]
  if (!broken || r() < 0.5) p.push(box(len, 0.5, 0.05, 0, 0.75, -0.2, c, '#5a4433', 0.1))
  for (const s of [-1, 1]) p.push(box(0.06, 0.95, 0.5, s * len / 2, 0.475, 0, mossy(DARKW, 0.4), DARKW))
  return merge(p)
}

export function chapel(): House {
  const r = rng(911), w = 7, d = 9, h = 3.4, rise = 3.0
  const s = shell({ w, d, h, rise, door: 1.4, doorH: 2.4, wins: [[-1, 1.6], [-1, -1.8], [1, 1.6], [1, -1.8]], wy0: 1.3, wy1: 2.7, wh: 0.35, sag: 0.3, holes: 4 }, r)
  const p = s.p, iron: G[] = []
  for (let row = 0; row < 5; row++) for (const sx of [-1, 1]) {
    if (r() < 0.12) continue
    const broken = r() < 0.35, g = pewGeo(2.0, broken, r)
    place(g, 0, 0, 0, 0, (r() - 0.5) * (broken ? 0.6 : 0.08), broken ? (r() - 0.5) * 0.5 : 0); ground(g); g.translate(sx * 1.75 + (r() - 0.5) * 0.15, 0, 2.6 - row * 1.1); p.push(g)
  }
  // altar on a raised step; hide behind it
  p.push(box(3.2, 0.18, 1.8, 0, 0.09, -3.5, '#5f5a4c', '#77715f'), box(1.7, 0.95, 0.75, 0, 0.655, -2.9, '#5f5a4c', mossy('#8f8a74', 0.3)))
  p.push(box(1.75, 0.02, 0.8, 0, 1.14, -2.9, '#6e6450'), box(1.1, 0.55, 0.02, 0.1, 0.85, -2.51, '#6e6450', '#5d5442', 0, 0, 0.04))
  p.push(rock(0.3, 0.2, 0.25, 1.1, 0.3, -2.4, 0.5, 0))
  for (const sx of [-1, 1]) iron.push(beam(sx * 0.65, 1.15, -2.9, sx * 0.65, 1.5, -2.9, 0.02, RUSTS[2]), col(place(new THREE.CylinderGeometry(0.06, 0.04, 0.04, 6), sx * 0.65, 1.52, -2.9), RUSTS[1]))
  p.push(box(0.12, 1.4, 0.06, 0, 2.4, -4.42, DARKW), box(0.7, 0.12, 0.06, 0, 2.7, -4.42, DARKW, DARKW, 0, 0, 0.12))
  // broken bell steeple on the ridge above the door
  const sz = d / 2 - 0.9, top = h + rise
  p.push(box(1.3, 1.6, 1.3, 0, top - 0.2, sz, mossy('#45342a', 0.3), '#4f3c2e'), box(1.45, 0.1, 1.45, 0, top + 0.6, sz, DARKW))
  for (const ax of [-1, 1]) for (const az of [-1, 1]) p.push(beam(ax * 0.6, top + 0.6, sz + az * 0.6, ax * 0.6, top + 1.7, sz + az * 0.6, 0.06, DARKW))
  p.push(box(1.45, 0.1, 1.45, 0, top + 1.7, sz, DARKW))
  p.push(col(place(new THREE.ConeGeometry(1.05, 1.5, 4).rotateY(Math.PI / 4), 0.1, top + 2.45, sz, -0.1, 0, 0.18), mossy('#45342a', 0.6), DARKW))
  iron.push(col(place(lathe([[0.02, 0.5], [0.12, 0.47], [0.18, 0.34], [0.22, 0.14], [0.3, 0]], 1, 1, 8), 0.05, top + 1.1, sz, 0, 0, 0.3), '#4a3a22', '#6a5a32'))
  return house([...p, ...iron], s.panes, s.door, w, d, 1.4, { x: 0, z: -3.72 })
}

// ---------- tower, jeep, cave ----------

export function watchtower(): { group: THREE.Group; lantern: THREE.MeshStandardMaterial; solids: Circle[] } {
  const p: G[] = [], iron: G[] = [], H = 6.6, B = 1.5, T = 0.95, top = H + 1.9, r = rng(8)
  const s = (y: number) => B + (T - B) * (y / H)
  const L = (sx: number, sz: number, y: number): [number, number, number] => [sx * s(y), y, sz * s(y)]
  const C4: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
  for (const [sx, sz] of C4) p.push(beam(...L(sx, sz, 0), ...L(sx, sz, top), 0.12, mossy(DARKW, 0.6), '#45342a', 6))
  // cross bracing on each side at two levels (one brace snapped and dangling)
  C4.forEach(([ax, az], i) => {
    const [bx, bz] = C4[(i + 1) % 4]
    for (const y0 of [0.3, H / 2]) {
      const y1 = y0 + H / 2 - 0.3
      p.push(beam(...L(ax, az, y0), ...L(bx, bz, y0), 0.05, '#4f3c2e'))
      if (i === 2 && y0 > 1) p.push(beam(...L(ax, az, y1), s(y1) * ax + 0.15, y1 - 1.6, az * s(y1) + 0.3, 0.05, '#4f3c2e'))
      else p.push(beam(...L(ax, az, y0), ...L(bx, bz, y1), 0.05, '#4f3c2e'), beam(...L(bx, bz, y0), ...L(ax, az, y1), 0.05, '#4f3c2e'))
    }
  })
  for (let i = 0; i < 7; i++) if (i !== 4) { const c = pick(r, WOODS); p.push(box(0.32, 0.08, 2.5, -1.05 + i * 0.35, H, 0, mossy(c, 0.4), c, 0, 0, (r() - 0.5) * 0.04)) }
  C4.forEach(([ax, az], i) => {
    const [bx, bz] = C4[(i + 1) % 4]
    for (const y of [H + 0.5, H + 1.0]) {
      if (az === 1 && bz === 1) { // front rail: leave room for the ladder
        p.push(beam(...L(ax, az, y), -0.35 * Math.sign(ax), y, s(y), 0.035, '#5a4433'), beam(...L(bx, bz, y), -0.35 * Math.sign(bx), y, s(y), 0.035, '#5a4433'))
      } else p.push(beam(...L(ax, az, y), ...L(bx, bz, y), 0.035, '#5a4433'))
    }
  })
  p.push(col(place(new THREE.ConeGeometry(1.6, 1.3, 4).rotateY(Math.PI / 4), 0.05, top + 0.6, 0, 0.06, 0, -0.05), mossy('#45342a', 0.5), DARKW))
  // ladder up the front
  const z0 = 2.1, z1 = s(H) + 0.08, rungs = Math.floor(Math.hypot(H, z0 - z1) / 0.33)
  for (const x of [-0.25, 0.25]) p.push(beam(x, 0, z0, x, H + 0.4, z1 - 0.04, 0.035, mossy('#4f3c2e', 0.5), '#5a4433'))
  for (let i = 1; i < rungs; i++) if (i !== 7) { const t = i / rungs; p.push(box(0.5, 0.04, 0.06, 0, t * H, z0 + (z1 - z0) * t, '#5a4433')) }
  // lantern hanging off the front-right leg
  const ly = 1.6, lp = s(ly) + 0.32, lantern = new THREE.MeshStandardMaterial({ color: '#4a3a20', emissive: '#ffcf70', emissiveIntensity: 0, roughness: 0.4 })
  iron.push(beam(s(ly + 0.4), ly + 0.4, s(ly + 0.4), lp, ly + 0.4, lp, 0.015, RUSTS[0]), beam(lp, ly + 0.4, lp, lp, ly + 0.17, lp, 0.008, RUSTS[0]))
  iron.push(col(place(new THREE.ConeGeometry(0.11, 0.08, 6), lp, ly + 0.14, lp), RUSTS[1]), col(place(new THREE.CylinderGeometry(0.1, 0.1, 0.03, 6), lp, ly - 0.12, lp), RUSTS[1]))
  const group = new THREE.Group(), glass = mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.2, 6), lantern, false); glass.position.set(lp, ly, lp)
  group.add(mesh(merge(p), MAT), mesh(merge(iron), IRON), glass)
  return { group, lantern, solids: C4.map(([sx, sz]) => ({ x: sx * B, z: sz * B, r: 0.3 })) }
}

export function jeep(): { group: THREE.Group; seats: { x: number; y: number; z: number }[]; solids: Circle[] } {
  const body: G[] = [], soft: G[] = [], rust = (a: number) => RUSTS[a % 3], tyre = '#1e1c1a'
  body.push(box(1.6, 0.08, 2.5, 0, 0.5, -0.6, RUSTS[0]))
  for (const s of [-1, 1]) body.push(box(0.06, 0.6, 2.5, s * 0.82, 0.8, -0.6, RUSTS[0], RUSTS[2]))
  body.push(box(1.7, 0.6, 0.06, 0, 0.8, -1.85, RUSTS[0], RUSTS[1]), box(1.7, 0.62, 0.1, 0, 0.82, 0.62, RUSTS[0], RUSTS[1]))
  body.push(box(1.6, 0.5, 1.25, 0, 0.9, 1.27, RUSTS[0], RUSTS[2], 0.04), box(1.4, 0.45, 0.06, 0, 0.85, 1.9, '#2a1e16'))
  for (let i = 0; i < 7; i++) body.push(box(0.05, 0.4, 0.04, -0.54 + i * 0.18, 0.85, 1.93, rust(i)))
  body.push(box(1.8, 0.14, 0.14, 0, 0.45, 1.98, RUSTS[1], RUSTS[1], 0, 0, 0.05), box(1.7, 0.12, 0.12, 0, 0.45, -1.92, RUSTS[1]))
  for (const s of [-1, 1]) {
    body.push(col(place(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 8).rotateX(Math.PI / 2), s * 0.55, 1.0, 1.91), s < 0 ? '#151515' : '#8a8670'))
    for (const z of [-1.2, 1.2]) body.push(box(0.36, 0.06, 0.95, s * 0.86, 0.8, z, RUSTS[2], RUSTS[2], 0, 0, s * 0.08))
    body.push(beam(s * 0.78, 1.1, -0.75, s * 0.78, 2.0, -0.75, 0.04, RUSTS[1], RUSTS[2]), beam(s * 0.78, 1.95, -0.75, s * 0.78, 1.1, -1.75, 0.035, RUSTS[1]))
    body.push(beam(s * 0.75, 1.1, 0.64, s * 0.72, 1.62, 0.54, 0.025, RUSTS[2]))
  }
  body.push(beam(-0.78, 2.0, -0.75, 0.78, 2.0, -0.75, 0.04, RUSTS[2]), beam(-0.72, 1.62, 0.54, 0.72, 1.62, 0.54, 0.025, RUSTS[2]))
  // flat tyres (squashed), rims, spare wheel on the back
  for (const sx of [-1, 1]) for (const z of [-1.2, 1.2]) {
    soft.push(col(new THREE.CylinderGeometry(0.4, 0.4, 0.26, 10).rotateZ(Math.PI / 2).scale(1, 0.82, 1).translate(sx * 0.78, 0.33, z), tyre))
    body.push(col(new THREE.CylinderGeometry(0.22, 0.22, 0.28, 8).rotateZ(Math.PI / 2).translate(sx * 0.78, 0.33, z), RUSTS[1]))
  }
  soft.push(col(new THREE.CylinderGeometry(0.38, 0.38, 0.24, 10).rotateX(Math.PI / 2).translate(0, 1.0, -2.02), tyre))
  body.push(col(new THREE.CylinderGeometry(0.2, 0.2, 0.26, 8).rotateX(Math.PI / 2).translate(0, 1.0, -2.02), RUSTS[2]))
  // seats, rear bench, steering wheel
  for (const s of [-1, 1]) soft.push(box(0.5, 0.12, 0.5, s * 0.4, 0.89, -0.1, '#3a2a1e', '#4a3426'), box(0.5, 0.6, 0.1, s * 0.4, 1.2, -0.38, '#3a2a1e', '#4a3426', -0.15))
  soft.push(box(1.5, 0.12, 0.45, 0, 0.89, -1.4, '#3a2a1e', '#4a3426'))
  body.push(col(place(torus(0.18, 0.02, 1, 1, 10), -0.4, 1.28, 0.38, -1.0), '#2a2420'), beam(-0.4, 1.0, 0.6, -0.4, 1.26, 0.4, 0.025, '#2a2420'))
  // moss creeping over bonnet, seat and fender
  for (const [x, y, z, rx, rz] of [[0.3, 1.16, 1.3, 0.5, 0.4], [-0.45, 0.96, -0.1, 0.3, 0.3], [0.86, 0.84, 1.3, 0.2, 0.25], [-0.5, 1.15, 1.6, 0.35, 0.3]]) soft.push(col(place(ellipsoid(rx, 0.04, rz, 6), x, y, z), MOSS, '#3d5a2c'))
  const crack = new THREE.Shape([[-0.7, 0], [0.7, 0], [0.7, 0.18], [0.35, 0.3], [0.1, 0.22], [-0.2, 0.42], [-0.7, 0.38]].map(([x, y]) => new THREE.Vector2(x, y)))
  const glass = mesh(place(new THREE.ShapeGeometry(crack), 0, 1.13, 0.6, -0.2), GLASS, false)
  const group = new THREE.Group(); group.add(mesh(merge(body), IRON), mesh(merge(soft), MAT), glass)
  return { group, seats: [{ x: -0.4, y: 0.95, z: -0.1 }, { x: 0.4, y: 0.95, z: -0.1 }], solids: [-1.2, 0, 1.2].map((z) => ({ x: 0, z, r: 1.0 })) }
}

export function caveMouth(): { group: THREE.Group; solids: Circle[] } {
  const p = [
    rock(3.4, 3.4, 2.4, 0, 0.4, -2.2, 0.3), rock(1.5, 2.2, 1.6, -1.9, 0.2, -1.4, 1.1), rock(1.5, 2.0, 1.7, 1.9, 0.1, -1.3, 2.0),
    rock(0.75, 1.3, 0.9, -1.75, 0.9, 0.5, 0.4), rock(0.8, 1.2, 0.85, 1.75, 0.8, 0.45, 1.7), rock(1.9, 0.55, 0.75, 0, 2.9, 0.45, 0.1),
    rock(0.6, 0.45, 0.6, -2.7, 0.25, 0.6, 0.2, 0), rock(0.5, 0.4, 0.55, 2.7, 0.2, 0.8, 0.9, 0), rock(0.8, 0.6, 0.8, -0.6, 3.5, -1.8, 0.5, 0),
    rock(0.7, 0.5, 0.7, 0.9, 3.3, -2.6, 1.3, 0), rock(0.35, 0.25, 0.35, -1.45, 0.12, 1.4, 0.3, 0),
  ]
  const arch = new THREE.Shape(); arch.moveTo(-1.1, 0); arch.lineTo(-1.1, 1.3); arch.absarc(0, 1.3, 1.1, Math.PI, 0, true); arch.lineTo(1.1, 0); arch.closePath()
  const hole = mesh(place(new THREE.ShapeGeometry(arch, 8), 0, 0, 0.24), DARK, false)
  const group = new THREE.Group(); group.add(mesh(merge(p), MAT), hole)
  const solids: Circle[] = [{ x: 0, z: -2.2, r: 2.3 }, { x: -1.9, z: -1.4, r: 1.4 }, { x: 1.9, z: -1.4, r: 1.4 }, { x: -1.75, z: 0.5, r: 0.7 }, { x: 1.75, z: 0.5, r: 0.7 }, { x: -2.7, z: 0.6, r: 0.55 }, { x: 2.7, z: 0.8, r: 0.5 }]
  return { group, solids }
}

// ---------- puzzle pieces ----------

export function brazier(): { group: THREE.Group; fire: THREE.Object3D } {
  const st = [box(0.8, 0.12, 0.8, 0, 0.06, 0, mossy('#5f5a4c', 0.4), '#77715f'), col(place(new THREE.CylinderGeometry(0.26, 0.32, 0.78, 6), 0, 0.51, 0), '#5f5a4c', '#8f8a74'), col(place(new THREE.CylinderGeometry(0.34, 0.3, 0.1, 6), 0, 0.95, 0), '#77715f')]
  const ir = [col(place(new THREE.CylinderGeometry(0.42, 0.18, 0.22, 8), 0, 1.11, 0), RUSTS[0], '#221c18'), col(place(torus(0.42, 0.025, 1, 1, 10), 0, 1.22, 0), RUSTS[2])]
  for (let i = 0; i < 3; i++) { const a = (i / 3) * 6.28; ir.push(beam(Math.cos(a) * 0.15, 1.0, Math.sin(a) * 0.15, Math.cos(a) * 0.3, 1.2, Math.sin(a) * 0.3, 0.02, RUSTS[1])) }
  const fire = new THREE.Group(); fire.visible = false
  const flame = (c: string, r: number, h: number, x: number, z: number) => { const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 6), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending })); m.position.set(x, 1.22 + h / 2, z); fire.add(m) }
  flame('#ff7a20', 0.24, 0.65, 0, 0); flame('#ffd040', 0.13, 0.48, 0.06, 0.04)
  const glow = glowSprite('#ff9a40', 2.4); glow.position.y = 1.45; fire.add(glow)
  const group = new THREE.Group(); group.add(mesh(merge(st), MAT), mesh(merge(ir), IRON), fire)
  return { group, fire }
}

export function lever(): { group: THREE.Group; handle: THREE.Object3D } {
  const base = merge([box(0.5, 0.3, 0.4, 0, 0.15, 0, mossy('#5f5a4c', 0.5), '#8f8a74')])
  const ir = merge([box(0.04, 0.2, 0.2, -0.08, 0.38, 0, RUSTS[0], RUSTS[1]), box(0.04, 0.2, 0.2, 0.08, 0.38, 0, RUSTS[0], RUSTS[1]), beam(-0.12, 0.38, 0, 0.12, 0.38, 0, 0.025, RUSTS[2])])
  const handle = new THREE.Object3D(); handle.position.y = 0.38; handle.rotation.x = -0.6
  handle.add(mesh(merge([beam(0, 0, 0, 0, 0.72, 0, 0.03, RUSTS[1], RUSTS[2], 6), beam(-0.1, 0.72, 0, 0.1, 0.72, 0, 0.045, '#2a2018', DARKW, 6)]), IRON))
  const group = new THREE.Group(); group.add(mesh(base, MAT), mesh(ir, IRON), handle)
  return { group, handle }
}

function leafGeo(): G {
  const p: G[] = []
  for (let i = 0; i < 10; i++) { const x = 0.1 + i * 0.2; p.push(box(0.04, 2.5, 0.04, x, 1.35, 0, RUSTS[0], RUSTS[i % 3]), spike(x, 2.6, 0, 0, 1, 0, 0.16, 0.035, RUSTS[2])) }
  for (const y of [0.3, 1.4, 2.4]) p.push(box(1.95, 0.06, 0.05, 1.0, y, 0, RUSTS[1]))
  p.push(box(0.05, Math.hypot(1.8, 1.0), 0.04, 1.0, 0.85, 0, RUSTS[0], RUSTS[0], 0, 0, Math.atan2(1.8, 1.0)), box(0.1, 0.18, 0.1, 1.95, 1.2, 0.04, '#3a2418'))
  for (const y of [0.5, 2.2]) p.push(box(0.14, 0.08, 0.08, 0.02, y, 0, '#3a2418'))
  return merge(p)
}

export function gate(): { group: THREE.Group; leaves: [THREE.Object3D, THREE.Object3D]; solids: Circle[] } {
  const st: G[] = [], r = rng(44)
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) st.push(box(0.9 - i * 0.04, 0.95, 0.9 - i * 0.04, s * 2.4 + (r() - 0.5) * 0.06, 0.48 + i * 0.96, (r() - 0.5) * 0.06, mossy('#5f5a4c', 0.5 - i * 0.15), pick(r, ['#77715f', '#8f8a74']), 0, (r() - 0.5) * 0.1))
    st.push(box(1.05, 0.2, 1.05, s * 2.4, 3.0, 0, '#77715f', mossy('#8f8a74', 0.55)), rock(0.3, 0.25, 0.3, s * 2.4, 3.2, 0, r() * 3, 0))
  }
  const geo = leafGeo(), L = new THREE.Object3D(), Rt = new THREE.Object3D()
  L.position.x = -2; L.add(mesh(geo, IRON)); Rt.position.x = 2; Rt.add(mesh(geo.clone().rotateY(Math.PI), IRON))
  const group = new THREE.Group(); group.add(mesh(merge(st), MAT), L, Rt)
  // the first 2 circles are the posts; the 5 after them close the opening and are removed when the gate opens
  const solids: Circle[] = [{ x: -2.4, z: 0, r: 0.6 }, { x: 2.4, z: 0, r: 0.6 }, ...[-1.6, -0.8, 0, 0.8, 1.6].map((x) => ({ x, z: 0, r: 0.45 }))]
  return { group, leaves: [L, Rt], solids }
}

export function fallenTree(len: number): { group: THREE.Group; solids: Circle[] } {
  const r = rng(Math.round(len * 13)), bark = new THREE.Color('#4a3426'), mo = new THREE.Color(MOSS), c = new THREE.Color(), x0 = -len / 2
  const trunk = new THREE.CylinderGeometry(0.36, 0.46, len, 8, 4).rotateZ(-Math.PI / 2).translate(0, 0.4, 0)
  const p: G[] = [tintGeo(trunk, (x, y, z) => c.copy(bark).lerp(mo, sm(0.55, 0.8, y) * (0.6 + 0.4 * Math.sin(x * 1.7))).multiplyScalar(0.88 + 0.12 * Math.sin(x * 9 + z * 5)))]
  p.push(col(new THREE.CylinderGeometry(1.3, 1.1, 0.35, 9).rotateZ(Math.PI / 2).translate(x0 - 0.1, 0.9, 0), '#2e241b', '#3b2e22'))
  for (let i = 0; i < 7; i++) { const a = (i / 7) * 6.28 + r() * 0.4; p.push(spike(x0 - 0.2, 0.9 + Math.sin(a) * 0.6, Math.cos(a) * 0.6, -0.4, Math.sin(a), Math.cos(a), 0.9 + r() * 0.6, 0.1, '#3b2e22', '#2a2018')) }
  for (let i = 0; i < 4; i++) {
    const x = x0 + len * (0.3 + 0.17 * i), s = i % 2 ? 1 : -1, dy = 0.6 + r() * 0.5, l = 1.0 + r() * 1.2
    p.push(spike(x, 0.6, s * 0.25, 0.3, dy, s * (1 - dy * 0.5), l, 0.1, '#4a3426', '#5a4433'))
    if (i > 1) p.push(col(place(new THREE.IcosahedronGeometry(0.5 + r() * 0.3, 0), x + 0.3 * l, 0.6 + dy * l * 0.8, s * (0.25 + l * 0.6)), pick(r, [MOSS, '#3d5a2c', '#4a4a26']), '#3d5a2c'))
  }
  for (let i = 0; i < 3; i++) p.push(col(place(new THREE.IcosahedronGeometry(0.7, 0).scale(1, 0.6, 1), len / 2 - 0.3 - i * 0.5, 0.75 + r() * 0.3, (r() - 0.5) * 1.2), pick(r, [MOSS, '#3d5a2c', '#4a4a26'])))
  const group = new THREE.Group(); group.add(mesh(merge(p), MAT))
  const solids: Circle[] = []
  for (let x = x0 + 0.45; x <= len / 2; x += 0.9) solids.push({ x, z: 0, r: 0.6 })
  return { group, solids }
}

export function footbridge(len: number, w: number, deckY: (t: number) => number): { group: THREE.Group; gap: THREE.Object3D } {
  const main: G[] = [], gapP: G[] = [], r = rng(31), n = Math.max(2, Math.round(len / 0.3)), zAt = (t: number) => -len / 2 + t * len
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, dt = 0.5 / n, a = Math.atan2(deckY(t + dt) - deckY(t - dt), 2 * dt * len), c = pick(r, WOODS)
    const g = box(w - r() * 0.12, 0.05, len / n - 0.06, (r() - 0.5) * 0.06, deckY(t) - 0.025, zAt(t), mossy(c, 0.3), c, -a, (r() - 0.5) * 0.06, 0);
    (t > 0.4 && t < 0.6 ? gapP : main).push(g)
  }
  for (const t of [0.395, 0.605]) for (const s of [-1, 1]) main.push(box(w * 0.4, 0.04, 0.2, s * w * 0.25, deckY(t) - 0.3, zAt(t), DARKW, '#4f3c2e', 1.2 * s, 0.3, 0.2))
  const rope = (f: (t: number) => [number, number, number]) => {
    const pts: THREE.Vector3[] = []; for (let i = 0; i <= 24; i++) pts.push(new THREE.Vector3(...f(i / 24)))
    return col(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.025, 4), '#6a5638', '#8a7350')
  }
  for (const s of [-1, 1]) {
    const xe = s * w / 2, xr = s * (w / 2 + 0.08)
    main.push(rope((t) => [xe, deckY(t) - 0.04, zAt(t)]), rope((t) => [xr, deckY(t) + 0.95, zAt(t)]))
    for (const t of [0, 1]) main.push(beam(xr, deckY(t) - 0.5, zAt(t) + (t ? 0.1 : -0.1), xr, deckY(t) + 1.15, zAt(t) + (t ? 0.1 : -0.1), 0.07, mossy(DARKW, 0.6), '#45342a', 6))
    const nv = Math.max(2, Math.round(len / 0.8))
    for (let i = 1; i < nv; i++) { const t = i / nv; main.push(beam(xe, deckY(t) - 0.04, zAt(t), xr, deckY(t) + 0.95, zAt(t), 0.012, '#6a5638', '#8a7350', 3)) }
  }
  const group = new THREE.Group(), gap = new THREE.Group()
  group.add(mesh(merge(main), MAT)); gap.add(mesh(merge(gapP), MAT)); group.add(gap)
  return { group, gap }
}

// ---------- pickups ----------

const pmats = new Map<string, THREE.MeshStandardMaterial>()
/** a small findable item: one vertex-coloured mesh tinted by its glow colour, plus a soft additive halo */
function item(parts: G[], glow: string, size = 0.9, gy = 0.12): THREE.Group {
  let m = pmats.get(glow); if (!m) pmats.set(glow, (m = vc({ roughness: 0.6, emissive: glow, emissiveIntensity: 0.25 })))
  const g = new THREE.Group(), s = glowSprite(glow, size); s.position.y = gy; g.add(mesh(merge(parts), m, false), s); return g
}
const rod = (r: number, len: number, x: number, y: number, z: number, c: C, seg = 8) => col(new THREE.CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2).translate(x, y, z), c)

export function key(): THREE.Group {
  return item([col(place(torus(0.05, 0.012, 1, 1, 10), -0.12, 0.015, 0), '#7a5a3a'), rod(0.012, 0.22, 0.02, 0.015, 0, '#7a5a3a', 6),
    box(0.04, 0.024, 0.05, 0.11, 0.015, 0.03, '#6a4a2a'), box(0.015, 0.024, 0.03, 0.07, 0.015, 0.035, '#6a4a2a'), col(place(torus(0.07, 0.008, 1, 1, 10), -0.22, 0.008, 0.02), RUSTS[2])], '#ffb860', 0.7, 0.08)
}
export function plank(): THREE.Group {
  return item([box(0.22, 0.04, 0.8, 0, 0.16, 0, mossy('#5a4433', 0.4), '#5a4433', -0.38), rock(0.14, 0.12, 0.14, 0, 0.1, 0.36, 0.4, 0), box(0.02, 0.05, 0.02, 0.06, 0.2, -0.1, RUSTS[1])], '#ffcf70', 1.1, 0.2)
}
export function fuelCan(): THREE.Group {
  return item([box(0.34, 0.42, 0.16, 0, 0.21, 0, '#7a1a12', '#b0281a'), box(0.26, 0.04, 0.05, -0.02, 0.47, 0, '#8a1e14'), box(0.03, 0.06, 0.05, -0.13, 0.44, 0, '#8a1e14'), box(0.03, 0.06, 0.05, 0.09, 0.44, 0, '#8a1e14'),
    col(place(new THREE.CylinderGeometry(0.025, 0.03, 0.09, 6), 0.14, 0.46, 0, 0, 0, -0.4), '#5a3a26'), box(0.3, 0.02, 0.17, 0, 0.12, 0, '#5a1410')], '#ff6a40', 1.0, 0.25)
}
export function sparkPlug(): THREE.Group {
  return item([box(0.3, 0.015, 0.24, 0, 0.008, 0, '#8a7a60', '#b9a888', 0, 0.3), rod(0.022, 0.09, -0.03, 0.04, 0, '#e8e2d4'), rod(0.035, 0.035, 0.035, 0.04, 0, '#8a8a86', 6),
    rod(0.016, 0.05, 0.08, 0.04, 0, '#6a6a66', 6), rod(0.01, 0.04, -0.095, 0.04, 0, '#9a9a96', 6)], '#9fd8ff', 0.6, 0.06)
}
export function battery(): THREE.Group {
  return item([box(0.22, 0.14, 0.15, 0, 0.07, 0, '#1e1e1e', '#2a2a2a'), box(0.225, 0.05, 0.155, 0, 0.07, 0, '#d8a820'), col(place(new THREE.CylinderGeometry(0.018, 0.018, 0.04, 6), -0.06, 0.16, 0), '#a82018'),
    col(place(new THREE.CylinderGeometry(0.018, 0.018, 0.04, 6), 0.06, 0.16, 0), '#202020'), box(0.14, 0.02, 0.03, 0, 0.18, 0, '#3a3a3a')], '#ffe080', 0.7, 0.1)
}
export function flareItem(): THREE.Group {
  return item([rod(0.03, 0.32, 0, 0.03, 0, '#c0281c'), rod(0.032, 0.05, 0.16, 0.03, 0, '#1a1a1a'), rod(0.031, 0.02, -0.12, 0.03, 0, '#e8e0d0')], '#ff4030', 0.8, 0.05)
}
export function diary(): THREE.Group {
  return item([box(0.16, 0.015, 0.22, -0.085, 0.02, 0, '#4a2a1a', '#4a2a1a', 0, 0, 0.12), box(0.16, 0.015, 0.22, 0.085, 0.02, 0, '#4a2a1a', '#4a2a1a', 0, 0, -0.12),
    box(0.15, 0.025, 0.2, -0.08, 0.04, 0, '#d8ceb0', '#e8dec0', 0, 0, 0.1), box(0.15, 0.025, 0.2, 0.08, 0.04, 0, '#d8ceb0', '#e8dec0', 0, 0, -0.1), box(0.012, 0.004, 0.26, 0.02, 0.055, 0.02, '#7a1a1a')], '#ffd890', 0.7, 0.08)
}
export function mapFragment(): THREE.Group {
  const r = rng(5), pts: THREE.Vector2[] = []
  for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283, k = 0.8 + r() * 0.25; pts.push(new THREE.Vector2(Math.cos(a) * 0.18 * k, Math.sin(a) * 0.13 * k)) }
  const paper = tintGeo(new THREE.ShapeGeometry(new THREE.Shape(pts)).rotateX(-Math.PI / 2).translate(0, 0.01, 0), (x, _y, z) => tmp.set('#d9c08a').lerp(new THREE.Color('#a8885a'), 0.5 + 0.5 * Math.sin(x * 40 + z * 31)))
  return item([paper, box(0.14, 0.004, 0.008, -0.02, 0.014, -0.03, '#4a3020', '#4a3020', 0, 0.4), box(0.09, 0.004, 0.008, 0.04, 0.014, 0.04, '#4a3020', '#4a3020', 0, -0.7), box(0.02, 0.004, 0.02, 0.07, 0.014, -0.02, '#8a1a1a')], '#ffe7b0', 0.7, 0.06)
}
export function locket(): THREE.Group {
  const h = new THREE.Shape(); h.moveTo(0, -0.06); h.bezierCurveTo(-0.09, 0, -0.05, 0.07, 0, 0.035); h.bezierCurveTo(0.05, 0.07, 0.09, 0, 0, -0.06)
  const heart = col(new THREE.ExtrudeGeometry(h, { depth: 0.018, bevelEnabled: false, curveSegments: 6 }).rotateX(-Math.PI / 2).translate(0, 0.002, 0), '#c89a3a', '#e8c060')
  const pts: THREE.Vector3[] = []; for (let i = 0; i <= 8; i++) { const t = i / 8; pts.push(new THREE.Vector3(Math.sin(t * 5) * 0.08, 0.006, -0.05 - t * 0.2)) }
  return item([heart, col(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.004, 3), '#c89a3a')], '#ffd060', 0.6, 0.05)
}
export function decoy(): THREE.Group {
  const a = -1.1
  return item([box(0.2, 0.1, 0.14, 0, 0.05, 0, '#5a2e1a', '#6a3a22'), box(0.205, 0.015, 0.145, 0, 0.09, 0, '#c89a3a'), box(0.2, 0.015, 0.14, 0, 0.1 - 0.07 * Math.sin(a), -0.07 + 0.07 * Math.cos(a), '#6a3a22', '#6a3a22', a),
    rod(0.008, 0.05, 0.125, 0.05, 0, '#c89a3a', 5), box(0.01, 0.05, 0.03, 0.15, 0.05, 0, '#c89a3a'), col(place(new THREE.ConeGeometry(0.025, 0.06, 6), 0, 0.13, 0.01), '#e8a0c0'), col(place(new THREE.SphereGeometry(0.012, 6, 4), 0, 0.17, 0.01), '#f0d8c8')], '#ffc0e0', 0.7, 0.1)
}
