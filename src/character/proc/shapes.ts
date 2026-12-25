import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

// Geometry helpers: rounded primitives and a merger, so a part made of many shapes is one draw call per material.

/** tessellation scale for everything built here (1 = full); the NPC crowd builds its bodies at a lower setting */
let detail = 1
export const setDetail = (k: number) => { detail = k }
const seg_ = (n: number, min: number) => Math.max(min, Math.round(n * detail))

export const ellipsoid = (rx: number, ry: number, rz: number, seg = 18): THREE.BufferGeometry => {
  seg = seg_(seg, 6); const g = new THREE.SphereGeometry(1, seg, Math.max(5, Math.round(seg * 0.7))); g.scale(rx, ry, rz); return g
}
/** limb segment hanging down from its pivot at y=0; radius tapers from rt (top) to rb (bottom) with rounded ends */
export function limb(len: number, rt: number, rb: number, seg = 14): THREE.BufferGeometry {
  const cap = 6, P = [new THREE.Vector2(0, rt)]
  for (let i = 1; i <= cap; i++) { const a = (i / cap) * Math.PI / 2; P.push(new THREE.Vector2(Math.sin(a) * rt, Math.cos(a) * rt)) }
  for (let i = 1; i <= 4; i++) { const t = i / 4; P.push(new THREE.Vector2(rt + (rb - rt) * t, -len * t)) }
  for (let i = 1; i <= cap; i++) { const a = (i / cap) * Math.PI / 2; P.push(new THREE.Vector2(Math.cos(a) * rb, -len - Math.sin(a) * rb)) }
  return new THREE.LatheGeometry(P.reverse(), seg_(seg, 6))   // lathe wants the profile bottom-to-top for outward faces
}
/** rounded box (a pill with flat-ish faces): a box whose vertices are pushed onto a superellipse */
export function roundBox(w: number, h: number, d: number, r: number, seg = 5): THREE.BufferGeometry {
  seg = seg_(seg, 2); const g = new THREE.BoxGeometry(w, h, d, seg, seg, seg)
  const p = g.attributes.position, v = new THREE.Vector3(), inner = new THREE.Vector3(w / 2 - r, h / 2 - r, d / 2 - r)
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    const c = new THREE.Vector3(Math.max(-inner.x, Math.min(inner.x, v.x)), Math.max(-inner.y, Math.min(inner.y, v.y)), Math.max(-inner.z, Math.min(inner.z, v.z)))
    const dir = v.clone().sub(c); if (dir.lengthSq() > 1e-9) dir.normalize().multiplyScalar(r)
    p.setXYZ(i, c.x + dir.x, c.y + dir.y, c.z + dir.z)
  }
  g.computeVertexNormals(); return g
}
/** lathe from [radius, y] pairs, optionally squashed into an ellipse (sx, sz) */
export function lathe(profile: [number, number][], sx = 1, sz = 1, seg = 28): THREE.BufferGeometry {
  const pts = profile.map(([r, y]) => new THREE.Vector2(r, y))
  if (pts[0].y > pts[pts.length - 1].y) pts.reverse()
  const g = new THREE.LatheGeometry(pts, seg_(seg, 8)); g.scale(sx, 1, sz); return g
}
export function torus(R: number, r: number, sx = 1, sz = 1, seg = 28): THREE.BufferGeometry {
  const g = new THREE.TorusGeometry(R, r, seg_(10, 5), seg_(seg, 8)); g.rotateX(Math.PI / 2); g.scale(sx, 1, sz); return g
}
export const place = (g: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry => {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1))
  g.applyMatrix4(m); return g
}
/** paint one colour on every vertex (used by hair, to fade root to tip) */
export function tintGeo(g: THREE.BufferGeometry, fn: (x: number, y: number, z: number) => THREE.Color): THREE.BufferGeometry {
  const p = g.attributes.position, c = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) { const col = fn(p.getX(i), p.getY(i), p.getZ(i)); c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g
}
export const merge = (gs: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  const flat = gs.map((g) => (g.index ? g.toNonIndexed() : g))
  for (const g of flat) for (const n of Object.keys(g.attributes)) if (n !== 'position' && n !== 'normal' && n !== 'uv' && n !== 'color') g.deleteAttribute(n)
  const all = flat.some((g) => g.attributes.color)
  for (const g of flat) { if (all && !g.attributes.color) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3)) }
  return mergeGeometries(flat, false)!
}
/** mulberry32: fixed seeds keep hair and fur identical on both partners' screens */
export const rng = (seed: number) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
