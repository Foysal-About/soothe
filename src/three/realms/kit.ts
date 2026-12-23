// Building blocks for the realm scenes: the ground mesh from a height function, flat water, painted geometry merged into one
// draw call per material, instancing, walls as collider circles and canvas signs. Realm scene modules import this; it is in
// the lazy realm chunks only.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { seasonal, type Solid } from '../vegetation'
import type { RealmLand } from './types'

export { rng, fbm, vnoise, smoothstep, mix } from '../noise'
export type RGB = [number, number, number]
export const rgb = (hex: string): RGB => { const c = new THREE.Color(hex); return [c.r, c.g, c.b] }
export const lerpRGB = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

/** set while a place is built for the big map (travel.ts): eases the ground into the mountains at the tile edge and cuts the pass in */
export const GROUND: { shape: ((x: number, z: number, h: number) => number) | null } = { shape: null }

/**
 * The ground: a square grid `half` metres each way, finer near the middle (about 1.5 m cells there at seg 240), at the realm's
 * height, painted by `color(x, z, h)`. Lambert with vertex colours, receives shadows.
 */
export function ground(land: RealmLand, color: (x: number, z: number, h: number) => RGB, seg = 240, half = 350): THREE.Mesh {
  const n = seg + 1, pos = new Float32Array(n * n * 3), col = new Float32Array(n * n * 3), idx: number[] = [], shape = GROUND.shape
  const gx = (i: number) => { const u = (i / seg) * 2 - 1; return half * (0.5 * u + 0.5 * u * u * u) }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = gx(i), z = gx(j), h0 = land.height(x, z), h = shape ? shape(x, z, h0) : h0, k = (j * n + i) * 3, c = color(x, z, h)
    pos[k] = x; pos[k + 1] = h; pos[k + 2] = z; col[k] = c[0]; col[k + 1] = c[1]; col[k + 2] = c[2]
    if (i < seg && j < seg) { const a = j * n + i; idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1) }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals()
  const m = new THREE.Mesh(g, seasonal(new THREE.MeshLambertMaterial({ vertexColors: true }), true)); m.receiveShadow = true // the season shows only in places that follow it (`seasonal`)
  return m
}

/** a flat sheet of water at `level` (a disc of radius r, or a w×d rectangle), slightly see-through */
export function water(level: number, x: number, z: number, size: { r: number } | { w: number; d: number }, color = '#3f8fa6', opacity = 0.82): THREE.Mesh {
  const g = 'r' in size ? new THREE.CircleGeometry(size.r, 64) : new THREE.PlaneGeometry(size.w, size.d)
  g.rotateX(-Math.PI / 2)
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 0.12, metalness: 0.15, transparent: true, opacity, depthWrite: false }))
  m.position.set(x, level, z); m.renderOrder = 2
  return m
}

/** paint a geometry one colour (adds a `color` attribute) and move it into place; returns it for merging */
export function paint(g: THREE.BufferGeometry, hex: string, x = 0, y = 0, z = 0, ry = 0): THREE.BufferGeometry {
  const c = new THREE.Color(hex), out = g.index ? g.toNonIndexed() : g, n = out.attributes.position.count, a = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b }
  out.setAttribute('color', new THREE.BufferAttribute(a, 3))
  for (const k of Object.keys(out.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') out.deleteAttribute(k)
  if (!out.attributes.normal) out.computeVertexNormals()
  if (ry) out.rotateY(ry)
  out.translate(x, y, z)
  return out
}
/** a painted box, its base at y (not its centre) */
export const box = (w: number, h: number, d: number, hex: string, x: number, y: number, z: number, ry = 0) => paint(new THREE.BoxGeometry(w, h, d), hex, x, y + h / 2, z, ry)
/** a painted cylinder, its base at y */
export const cyl = (rt: number, rb: number, h: number, hex: string, x: number, y: number, z: number, seg = 10) => paint(new THREE.CylinderGeometry(rt, rb, h, seg), hex, x, y + h / 2, z)
/** a painted cone (roof, tree), its base at y */
export const cone = (r: number, h: number, hex: string, x: number, y: number, z: number, seg = 10, ry = 0) => paint(new THREE.ConeGeometry(r, h, seg), hex, x, y + h / 2, z, ry)
/** a pitched roof: a triangular prism `w` wide (across the ridge), `d` long, `h` tall, eaves at y */
export function gable(w: number, d: number, h: number, hex: string, x: number, y: number, z: number, ry = 0) {
  const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(0, h); s.closePath()
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }); g.translate(0, 0, -d / 2)
  return paint(g, hex, x, y, z, ry)
}

/** merge painted geometries into one mesh (one draw call); pass a material or get a Lambert with vertex colours */
export function merged(parts: THREE.BufferGeometry[], mat?: THREE.Material, shadows = true): THREE.Mesh {
  const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)), false)!
  g.computeBoundingSphere()
  const m = new THREE.Mesh(g, mat ?? new THREE.MeshLambertMaterial({ vertexColors: true }))
  m.castShadow = shadows; m.receiveShadow = true
  return m
}

/** one InstancedMesh for many copies (matrices from `place`); bounding sphere computed so it frustum-culls as a whole */
export function instanced(geo: THREE.BufferGeometry, mat: THREE.Material, mats: THREE.Matrix4[], shadows = true): THREE.InstancedMesh {
  const m = new THREE.InstancedMesh(geo, mat, Math.max(1, mats.length))
  mats.forEach((x, i) => m.setMatrixAt(i, x)); m.count = mats.length
  m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere()
  m.castShadow = shadows; m.receiveShadow = true
  return m
}
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3()
/** a placement matrix: position, yaw, uniform or per-axis scale */
export function place(x: number, y: number, z: number, yaw = 0, s: number | [number, number, number] = 1): THREE.Matrix4 {
  _q.setFromEuler(_e.set(0, yaw, 0)); _p.set(x, y, z)
  if (typeof s === 'number') _s.set(s, s, s); else _s.set(...s)
  return new THREE.Matrix4().compose(_p, _q, _s)
}

/** colliders along a wall from a to b: circles of radius r every `step` metres (people are about 0.35 m wide) */
export function wall(ax: number, az: number, bx: number, bz: number, r = 0.35, step = 0.55): Solid[] {
  const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(len / step)), out: Solid[] = []
  for (let i = 0; i <= n; i++) { const t = i / n; out.push({ x: ax + (bx - ax) * t, z: az + (bz - az) * t, r }) }
  return out
}
/**
 * The walls of a rectangular building (w along local x, d along local z, centred on x,z, turned by yaw) with a doorway
 * `door` metres wide in the middle of the +z (front) wall. Returns the collider circles in world space.
 */
export function roomWalls(x: number, z: number, yaw: number, w: number, d: number, door = 1.4): Solid[] {
  const c = Math.cos(yaw), s = Math.sin(yaw), W = (lx: number, lz: number) => [x + lx * c + lz * s, z - lx * s + lz * c] as const
  const seg = (a: readonly [number, number], b: readonly [number, number]) => wall(a[0], a[1], b[0], b[1])
  const hw = w / 2, hd = d / 2, dw = door / 2
  return [
    ...seg(W(-hw, -hd), W(hw, -hd)), ...seg(W(-hw, -hd), W(-hw, hd)), ...seg(W(hw, -hd), W(hw, hd)),
    ...(door > 0 ? [...seg(W(-hw, hd), W(-dw - 0.2, hd)), ...seg(W(dw + 0.2, hd), W(hw, hd))] : seg(W(-hw, hd), W(hw, hd))),
  ]
}

/** a sign or label: text on a canvas texture on a plane w×h metres (double sided) */
export function sign(text: string, w: number, h: number, bg = '#f6ecd6', fg = '#3a2a1c', font = '600 64px Gabarito, system-ui, sans-serif'): THREE.Mesh {
  const c = document.createElement('canvas'); c.width = 512; c.height = Math.max(64, Math.round(512 * (h / w)))
  const x = c.getContext('2d')!; x.fillStyle = bg; x.fillRect(0, 0, c.width, c.height)
  x.fillStyle = fg; x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle'
  let size = 64; while (size > 14 && x.measureText(text).width > c.width * 0.9) { size -= 4; x.font = font.replace(/\d+px/, `${size}px`) }
  x.fillText(text, c.width / 2, c.height / 2)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide }))
}

/** a soft glowing sprite (lamps, lanterns, windows at night, fireflies) */
let glowTex: THREE.Texture | null = null
export function glow(color: string, size: number, opacity = 0.9): THREE.Sprite {
  if (!glowTex) {
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d')!, g = x.createRadialGradient(32, 32, 1, 32, 32, 31)
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,.45)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64)
    glowTex = new THREE.CanvasTexture(c)
  }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending }))
  s.scale.setScalar(size)
  return s
}

/** free every geometry, material and texture under a group (called when you leave the realm) */
export function disposeGroup(g: THREE.Object3D) {
  g.traverse((o) => {
    const m = o as THREE.Mesh; m.geometry?.dispose?.()
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : []
    for (const x of mats) { for (const v of Object.values(x)) if (v instanceof THREE.Texture && v !== glowTex) v.dispose(); x.dispose() }
  })
}
