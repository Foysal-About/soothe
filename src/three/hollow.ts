import * as THREE from 'three'
import { ellipsoid, merge, rng, tintGeo } from '../character/proc/shapes'
import { DEEP_TRAIL, HOLLOW, HOLLOW_TRAIL, JUNGLE, POOL, anyPathDist, height, jungleK, roadDist, slope, waterDepth } from './terrain'
import { inKeepClearAll } from './landmarks'
import type { Quality, Solid } from './vegetation'

/**
 * Emerald Hollow: a jungle valley for two. Dense procedural trees (hanging vines, buttress roots), ferns, broad-leaf plants and
 * bushes close in on a red-brown dirt trail; light shafts, drifting motes, a mossy cliff with a small waterfall over a pool
 * you cross by footbridge. Cooperative tasks: find the glowing orchids, find the hidden idols, cross the bridge together, and
 * stand on both stone plates at once. All progress is one bitmask (`mask`, sent as `jc`, merged with OR), so both screens agree.
 * The jungle now spans the whole east side (`jungleK`): a deep trail runs on past old ruins and round a giant tree, mushrooms glow
 * and fireflies come out at night. Plants are instanced per 40 m cell, so only nearby cells in view are drawn.
 */
const ORCH = 0xff, IDOL = 0x700, BR0 = 1 << 11, BR1 = 1 << 12, PLATES = 1 << 13, FINALE = 1 << 14
const N_ORCH = 8, N_IDOL = 3
const sm = (a: number, b: number, x: number) => { const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }
const T = HOLLOW_TRAIL, nT = T.length
const at = (i: number, t = T) => t[Math.max(0, Math.min(t.length - 1, Math.round(i)))]
const dry = (x: number, z: number) => waterDepth(x, z) < 0.05 && slope(x, z) < 0.7
/** a point beside the trail (off metres to the left), and the trail's direction there */
function beside(i: number, off: number, t = T) {
  const a = at(i - 2, t), b = at(i + 2, t), dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, p = at(i, t)
  return { x: p[0] - (dz / l) * off, z: p[1] + (dx / l) * off, dx: dx / l, dz: dz / l }
}
const END = at(nT - 1), DIR = beside(nT - 1, 0)
export const SHRINE = { x: END[0] + DIR.dx * 5.5, z: END[1] + DIR.dz * 5.5, yaw: Math.atan2(DIR.dx, DIR.dz) }
const PLATE = [-1, 1].map((s) => ({ x: SHRINE.x - DIR.dz * 5.5 * s, z: SHRINE.z + DIR.dx * 5.5 * s }))
const nD = DEEP_TRAIL.length
/** the old ruins beside the deep trail's southern bend, and the giant tree by its northern one */
export const RUINS = (() => { const b = beside(Math.round(nD * 0.27), -15, DEEP_TRAIL); return { x: b.x, z: b.z, yaw: Math.atan2(b.dx, b.dz) } })()
export const GIANT = (() => { const b = beside(Math.round(nD * 0.76), 13, DEEP_TRAIL); return { x: b.x, z: b.z } })()
/** where the first trail starts, just outside the jungle (the ghost drops people it carried off here) */
export const HOLLOW_EDGE = { x: T[0][0], z: T[0][1], yaw: Math.atan2(T[3][0] - T[0][0], T[3][1] - T[0][1]) }
const GI = Math.max(0, T.findIndex((p) => jungleK(p[0], p[1]) > 0.5))
/** the Emerald Hollow button: on the trail, already under the trees */
export const HOLLOW_GATE = { x: T[GI][0], z: T[GI][1], yaw: Math.atan2(T[GI + 3][0] - T[GI][0], T[GI + 3][1] - T[GI][1]) }

interface Pick { id: number; x: number; z: number; y: number; g: THREE.Group; kind: 'orchid' | 'idol' }
export interface HollowView { inRegion: boolean; lines: { label: string; n: number; of: number; done: boolean }[]; done: boolean; hint: string; partner: string | null }

const col = (g: THREE.BufferGeometry, hex: string, hex2 = hex, y0 = 0, y1 = 1) => {
  const a = new THREE.Color(hex), b = new THREE.Color(hex2), c = new THREE.Color()
  g.computeBoundingBox(); const bb = g.boundingBox!, h = bb.max.y - bb.min.y || 1
  void y0; void y1
  return tintGeo(g, (x, y, z) => c.copy(a).lerp(b, sm(0, 1, (y - bb.min.y) / h)).multiplyScalar(0.94 + 0.1 * Math.sin(x * 9 + z * 7 + y * 5)))
}
const GREENS = ['#1b4f2e', '#25683a', '#327c43', '#43944f']

function treeGeo(seed: number) {
  const r = rng(seed), parts: THREE.BufferGeometry[] = []
  const trunk = new THREE.CylinderGeometry(0.2, 0.44, 8.4, 7, 2); trunk.translate(0, 4.2, 0); parts.push(col(trunk, '#4a3426', '#6a4a35'))
  for (let i = 0; i < 4; i++) { const a = i * 1.6 + r(), c = new THREE.ConeGeometry(0.22, 1.6, 5); c.translate(0, 0.8, 0); c.rotateZ(0.5); c.rotateY(a); c.translate(Math.cos(a) * 0.3, 0, Math.sin(a) * 0.3); parts.push(col(c, '#5a3f2e', '#4a3426')) }
  const cx = [0, 1.7, -1.5, 0.4, -0.5], cz = [0, 0.6, 1.2, -1.7, 1.6]
  for (let i = 0; i < 5; i++) {
    const g = new THREE.IcosahedronGeometry(1, 1); g.scale(2.4 + r() * 1.3, 1.5 + r() * 0.7, 2.4 + r() * 1.3); g.translate(cx[i] * 1.2, 7.8 + r() * 2.6 + (i === 0 ? 0.8 : 0), cz[i] * 1.2)
    parts.push(col(g, GREENS[(i + seed) % 3], GREENS[1 + ((i + seed) % 3)]))
  }
  for (let i = 0; i < 5; i++) { // hanging vines
    const a = r() * 6.28, d = 1.6 + r() * 1.4, len = 2.5 + r() * 3.5, v = new THREE.CylinderGeometry(0.03, 0.04, len, 4); v.translate(Math.cos(a) * d, 7.2 - len / 2, Math.sin(a) * d)
    parts.push(col(v, '#2e6b34', '#4c8a3c'))
  }
  return merge(parts)
}
function plantGeo(n: number, w: number, len: number, tilt: number, seed: number) {
  const r = rng(seed), parts: THREE.BufferGeometry[] = []
  for (let i = 0; i < n; i++) {
    const g = ellipsoid(w, 0.02, len, 6); g.translate(0, 0, len * 0.9); g.rotateX(-(tilt + r() * 0.3)); g.rotateY((i / n) * 6.283 + r() * 0.4)
    parts.push(col(tintGeo(g, () => new THREE.Color('#2f7a3a')), '#2a6a34', '#6bb04c', 0, 1))
  }
  return merge(parts)
}
function bushGeo() {
  const r = rng(11), parts: THREE.BufferGeometry[] = []
  for (let i = 0; i < 4; i++) { const g = new THREE.IcosahedronGeometry(1, 1); g.scale(0.9 + r() * 0.5, 0.6 + r() * 0.3, 0.9 + r() * 0.5); g.translate((r() - 0.5) * 1.2, 0.5 + r() * 0.3, (r() - 0.5) * 1.2); parts.push(col(g, GREENS[i % 3], GREENS[3])) }
  return merge(parts)
}
const glowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d')!, g = x.createRadialGradient(32, 32, 0, 32, 32, 32)
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t
})()
const beamTex = (() => {
  const c = document.createElement('canvas'); c.width = 32; c.height = 128; const x = c.getContext('2d')!, g = x.createLinearGradient(0, 0, 0, 128)
  g.addColorStop(0, 'rgba(255,244,200,0)'); g.addColorStop(0.25, 'rgba(255,244,200,.9)'); g.addColorStop(1, 'rgba(255,244,200,0)'); x.fillStyle = g; x.fillRect(0, 0, 32, 128)
  const h = x.createLinearGradient(0, 0, 32, 0); h.addColorStop(0, 'rgba(0,0,0,1)'); h.addColorStop(0.5, 'rgba(0,0,0,0)'); h.addColorStop(1, 'rgba(0,0,0,1)'); x.globalCompositeOperation = 'destination-out'; x.fillStyle = h; x.fillRect(0, 0, 32, 128)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t
})()
const additive = (map: THREE.Texture, color: string, opacity: number) => new THREE.SpriteMaterial({ map, color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })

export class Hollow {
  readonly group = new THREE.Group()
  readonly solids: Solid[] = []
  mask = 0
  /** 0..1 how deep in the jungle you are (the sky dims and greens with it) */
  k = 0
  private picks: Pick[] = []
  private plates: THREE.Mesh[] = []
  private beams: THREE.Mesh[] = []
  private motes!: THREE.Points
  private fall!: THREE.ShaderMaterial
  private bloom = new THREE.Group()
  private bloomK = 0
  private holdT = 0; private soloA = -99; private soloB = -99
  private noteT = 0
  /** 0 by day, 1 at night (set by the game): mushrooms glow, fireflies come out, the light shafts go */
  night = 0
  private cells: { m: THREE.InstancedMesh; x: number; z: number; far: number }[] = []
  private shroomMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, emissive: '#3fe0c8', emissiveIntensity: 0.3 })
  private flies!: THREE.Points
  private fireBase!: Float32Array
  private ruinGlow: THREE.Sprite[] = []

  /** instance one geometry over many spots, one InstancedMesh per 40 m cell (culled by the camera and by distance in update) */
  private chunked(geo: THREE.BufferGeometry, mat: THREE.Material, pts: { x: number; z: number; m: THREE.Matrix4 }[], far: number, shadow: boolean) {
    const by = new Map<string, typeof pts>()
    for (const p of pts) { const k = `${Math.floor(p.x / 40)},${Math.floor(p.z / 40)}`; let l = by.get(k); if (!l) by.set(k, (l = [])); l.push(p) }
    for (const [k, l] of by) {
      const im = new THREE.InstancedMesh(geo, mat, l.length); l.forEach((p, i) => im.setMatrixAt(i, p.m))
      im.castShadow = shadow; im.receiveShadow = true; im.computeBoundingSphere()
      const [cx, cz] = k.split(',').map(Number); this.cells.push({ m: im, x: cx * 40 + 20, z: cz * 40 + 20, far }); this.group.add(im)
    }
  }

  /** a ring of broken pillars on a stepped platform, a fallen arch and a great stone face, half swallowed by the jungle */
  private buildRuins(g: THREE.Group, R: () => number) {
    const stone = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 }), parts: THREE.BufferGeometry[] = []
    const y0 = height(RUINS.x, RUINS.z), add = (geo: THREE.BufferGeometry, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0) => { geo.rotateX(rx); geo.rotateZ(rz); geo.rotateY(ry); geo.translate(x, y, z); parts.push(col(geo, '#5f5a4c', '#8f8a74')) }
    for (let i = 0; i < 3; i++) add(new THREE.BoxGeometry(14 - i * 3.4, 0.45, 14 - i * 3.4), 0, 0.2 + i * 0.45, 0)
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * 6.283, h = i % 3 === 0 ? 1.2 + R() : 3 + R() * 2.6, x = Math.cos(a) * 8.6, z = Math.sin(a) * 8.6
      add(new THREE.CylinderGeometry(0.55, 0.65, h, 8), x, h / 2 - 0.1, z); add(new THREE.BoxGeometry(1.5, 0.35, 1.5), x, 0.1, z)
      this.solids.push({ ...this.toWorld(x, z), r: 0.75 })
    }
    add(new THREE.BoxGeometry(0.9, 4.4, 0.9), -2.6, 3.3, -5); add(new THREE.BoxGeometry(0.9, 4.4, 0.9), 2.6, 3.3, -5); add(new THREE.BoxGeometry(6.6, 0.9, 1.1), 0, 5.8, -5) // the arch at the top step
    add(new THREE.BoxGeometry(6, 0.9, 1.1), 6.5, 0.45, 9.5, 0.9, 0, 0.12) // a fallen lintel
    for (let i = 0; i < 7; i++) add(new THREE.DodecahedronGeometry(0.5 + R() * 0.6, 0), (R() - 0.5) * 20, 0.3, (R() - 0.5) * 20, R() * 6, R(), R())
    const face = new THREE.Group(), fm = new THREE.MeshStandardMaterial({ color: '#7a7563', flatShading: true, roughness: 1 })
    const head = new THREE.Mesh(new THREE.BoxGeometry(2.4, 3, 2), fm); head.position.y = 1.5; face.add(head)
    for (const sx of [-0.55, 0.55]) { const e = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.22, 0.1), new THREE.MeshBasicMaterial({ color: '#1a1712' })); e.position.set(sx, 2.0, 1.01); face.add(e)
      const gl = new THREE.Sprite(additive(glowTex, '#8ff0ff', 0)); gl.scale.set(1.2, 1.2, 1); gl.position.set(sx, 2.0, 1.15); face.add(gl); this.ruinGlow.push(gl) }
    const mouth = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.25, 0.1), new THREE.MeshBasicMaterial({ color: '#1a1712' })); mouth.position.set(0, 0.95, 1.01); face.add(mouth)
    face.position.set(0, 1.35, -1.5); face.castShadow = true
    const grp = new THREE.Group(); grp.position.set(RUINS.x, y0 - 0.15, RUINS.z); grp.rotation.y = RUINS.yaw
    const m = new THREE.Mesh(merge(parts), stone); m.castShadow = m.receiveShadow = true; grp.add(m, face); g.add(grp)
    this.solids.push({ ...this.toWorld(0, -1.5), r: 1.6 }, { ...this.toWorld(-2.6, -5), r: 0.6 }, { ...this.toWorld(2.6, -5), r: 0.6 })
  }
  private toWorld(lx: number, lz: number) { const c = Math.cos(RUINS.yaw), s = Math.sin(RUINS.yaw); return { x: RUINS.x + lx * c + lz * s, z: RUINS.z - lx * s + lz * c } }

  /** one ancient tree, far bigger than the rest: buttress roots you can walk between, a canopy like a roof, curtains of vines */
  private buildGiant(g: THREE.Group, R: () => number) {
    const parts: THREE.BufferGeometry[] = [], y0 = height(GIANT.x, GIANT.z)
    const trunk = new THREE.CylinderGeometry(1.5, 2.4, 24, 12, 4); trunk.translate(0, 12, 0); parts.push(col(trunk, '#3e2c20', '#6a4a35'))
    for (let i = 0; i < 7; i++) { const a = (i / 7) * 6.283 + R() * 0.3, root = new THREE.BoxGeometry(0.45, 3.4, 4.2); root.translate(0, 1.4, 2.6); root.rotateX(-0.25); root.rotateY(a); parts.push(col(root, '#4a3426', '#5a3f2e')) }
    for (let i = 0; i < 9; i++) { const a = R() * 6.283, d = i ? 4 + R() * 6 : 0, c = new THREE.IcosahedronGeometry(1, 1); c.scale(5 + R() * 3, 3 + R() * 1.5, 5 + R() * 3); c.translate(Math.cos(a) * d, 23 + R() * 4, Math.sin(a) * d); parts.push(col(c, GREENS[i % 3], GREENS[3])) }
    for (let i = 0; i < 26; i++) { const a = R() * 6.283, d = 3 + R() * 8, len = 5 + R() * 11, v = new THREE.CylinderGeometry(0.04, 0.06, len, 4); v.translate(Math.cos(a) * d, 21 - len / 2, Math.sin(a) * d); parts.push(col(v, '#2e6b34', '#4c8a3c')) }
    const m = new THREE.Mesh(merge(parts), new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 })); m.position.set(GIANT.x, y0 - 0.3, GIANT.z); m.castShadow = m.receiveShadow = true; g.add(m)
    this.solids.push({ x: GIANT.x, z: GIANT.z, r: 2.6 })
  }

  /** avoid: places other modules keep clear of plants (Nightfall's village, caves, gate...) */
  constructor(q: Quality, avoid: (x: number, z: number) => boolean = () => false) {
    const R = rng(2024), g = this.group
    const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 })
    const leafMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide })
    // ---- where things may stand: not on the trail, in water, on steep ground, or on the shrine and items
    const items = this.layout()
    const free = (x: number, z: number, trail: number) => jungleK(x, z) > 0.45 && anyPathDist(x, z) > trail && roadDist(x, z) > 6 && waterDepth(x, z) < 0.02 && Math.hypot(x - POOL.x, z - POOL.z) > 15 && slope(x, z) < 0.55
      && Math.hypot(x - SHRINE.x, z - SHRINE.z) > 8.5 && !items.some((p) => Math.hypot(p.x - x, p.z - z) < 2.4) && Math.hypot(x - POOL.x, z - (POOL.z + 18)) > 9
      && Math.hypot(x - RUINS.x, z - RUINS.z) > 13 && Math.hypot(x - GIANT.x, z - GIANT.z) > 7 && !inKeepClearAll(x, z) && !avoid(x, z)
    const B = JUNGLE.box
    const spots = (n: number, trail: number) => {
      const out: { x: number; z: number }[] = []
      for (let tries = 0; out.length < n && tries < n * 18; tries++) {
        const x = B.x0 + R() * (B.x1 - B.x0), z = B.z0 + R() * (B.z1 - B.z0)
        if (free(x, z, trail)) out.push({ x, z })
      }
      return out
    }
    // ---- trees: three variants, sized to fill the canopy
    // the jungle is four times the first hollow, at the same density: four times the plants, each kind instanced per 40 m cell
    const nTree = Math.round(840 * Math.max(0.5, q.trees))
    const per = Math.ceil(nTree / 3), m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0)
    for (let v = 0; v < 3; v++) {
      const geo = treeGeo(31 + v * 17)
      this.chunked(geo, treeMat, spots(per, 3.3).map((p) => {
        const s = 0.85 + R() * 0.85 + (R() < 0.12 ? 0.7 : 0); pos.set(p.x, height(p.x, p.z) - 0.1, p.z); qt.setFromAxisAngle(up, R() * 6.283); sc.set(s, s * (0.9 + R() * 0.3), s)
        this.solids.push({ x: p.x, z: p.z, r: 0.5 * s }); return { x: p.x, z: p.z, m: m4.compose(pos, qt, sc).clone() }
      }), 190, true)
    }
    // ---- the understory: ferns, broad-leaf plants, bushes (drawn nearer than the trees)
    const under = (geo: THREE.BufferGeometry, mat: THREE.Material, n: number, lo: number, hi: number, trail: number, far: number, shadow = false) => {
      this.chunked(geo, mat, spots(n, trail).map((p) => { const s = lo + R() * (hi - lo); pos.set(p.x, height(p.x, p.z) - 0.02, p.z); qt.setFromAxisAngle(up, R() * 6.283); sc.set(s, s, s); return { x: p.x, z: p.z, m: m4.compose(pos, qt, sc).clone() } }), far, shadow)
    }
    under(plantGeo(8, 0.13, 0.8, 0.6, 5), leafMat, Math.round(2080 * q.trees), 0.8, 1.5, 1.6, 60)
    under(plantGeo(6, 0.32, 1.3, 0.95, 9), leafMat, Math.round(440 * q.trees), 0.9, 1.6, 2.2, 85, true)
    under(bushGeo(), treeMat, Math.round(1040 * q.trees), 0.9, 1.9, 1.9, 85, true)
    // ---- glowing mushrooms: a soft teal glow on the jungle floor that brightens at night
    this.chunked(mushroomGeo(), this.shroomMat, spots(Math.round(260 * Math.max(0.5, q.trees)), 1.2).map((p) => { const s = 0.7 + R() * 0.8; pos.set(p.x, height(p.x, p.z) - 0.02, p.z); qt.setFromAxisAngle(up, R() * 6.283); sc.set(s, s, s); return { x: p.x, z: p.z, m: m4.compose(pos, qt, sc).clone() } }), 60, false)

    // ---- light shafts through the canopy, drifting motes
    const beamMat = new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false })
    for (let i = 0; i < 19; i++) {
      const b = i < 7 ? beside(6 + i * (nT - 12) / 7, (i % 2 ? -1 : 1) * (4 + R() * 3)) : beside(4 + (i - 7) * (nD - 8) / 12, (i % 2 ? -1 : 1) * (4 + R() * 3), DEEP_TRAIL), geo = new THREE.PlaneGeometry(3.2 + R() * 2, 17)
      for (const ry of [0, Math.PI / 2]) {
        const m = new THREE.Mesh(geo, beamMat.clone()); m.position.set(b.x, height(b.x, b.z) + 8, b.z); m.rotation.set(0.0, ry + 0.4, 0.28); m.renderOrder = 3; m.userData.ph = R() * 6; g.add(m); this.beams.push(m)
      }
    }
    const mp = new Float32Array(150 * 3)
    for (let i = 0; i < 150; i++) { const a = R() * 6.283, rr = Math.sqrt(R()) * 40; mp[i * 3] = Math.cos(a) * rr; mp[i * 3 + 1] = 0.6 + R() * 7; mp[i * 3 + 2] = Math.sin(a) * rr } // around you: the group follows the player
    const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.BufferAttribute(mp, 3))
    this.motes = new THREE.Points(mg, new THREE.PointsMaterial({ map: glowTex, color: '#ffe9a8', size: 0.55, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }))
    this.motes.frustumCulled = false; g.add(this.motes)
    const fp = new Float32Array(220 * 3)
    for (let i = 0; i < 220; i++) { const a = R() * 6.283, rr = 3 + Math.sqrt(R()) * 34; fp[i * 3] = Math.cos(a) * rr; fp[i * 3 + 1] = 0.4 + R() * 3.2; fp[i * 3 + 2] = Math.sin(a) * rr }
    const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.BufferAttribute(fp, 3)); this.fireBase = fp.slice()
    this.flies = new THREE.Points(fg, new THREE.PointsMaterial({ map: glowTex, color: '#d8ff7a', size: 0.4, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }))
    this.flies.frustumCulled = false; g.add(this.flies)
    this.buildRuins(g, R)
    this.buildGiant(g, R)

    this.buildCliff(g, R)
    this.buildShrine(g)
    for (const p of items) { this.picks.push(p); g.add(p.g) }
  }

  /** orchid and idol sites along the trail, deterministic */
  private layout(): Pick[] {
    const out: Pick[] = []
    const mk = (id: number, kind: 'orchid' | 'idol', i: number, off: number) => {
      let o = off; let b = beside(i, o)
      for (let k = 0; k < 6 && !dry(b.x, b.z); k++) { o = (k % 2 ? 1 : -1) * Math.abs(o) * (k < 3 ? 1 : 0.6); b = beside(i, o) }
      out.push({ id, kind, x: b.x, z: b.z, y: height(b.x, b.z), g: kind === 'orchid' ? orchid() : idol() , })
    }
    for (let k = 0; k < N_ORCH; k++) mk(k, 'orchid', 8 + (k * (nT - 26)) / (N_ORCH - 1), (k % 2 ? -1 : 1) * (5 + (k % 3) * 2.2))
    for (let k = 0; k < N_IDOL; k++) mk(8 + k, 'idol', nT * (0.22 + k * 0.25), (k % 2 ? -1 : 1) * (16 + k * 2))
    for (const p of out) p.g.position.set(p.x, p.y, p.z)
    return out
  }

  private buildCliff(g: THREE.Group, R: () => number) {
    const cx = POOL.x, cz = POOL.z + 19, base = height(cx, cz), rocks: THREE.BufferGeometry[] = []
    for (let i = 0; i < 9; i++) {
      const r = new THREE.IcosahedronGeometry(1, 1); r.scale(3 + R() * 3, 2.5 + R() * 3, 2.5 + R() * 2); r.translate((i - 4) * 2.6 + (R() - 0.5), 1.5 + (i % 3) * 2.6, (R() - 0.5) * 2 + (i % 2) * 1.2)
      rocks.push(col(r, '#4c4538', '#8a7f68'))
    }
    const rm = new THREE.Mesh(merge(rocks), new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 })); rm.position.set(cx, base - 0.6, cz + 3.2); rm.castShadow = rm.receiveShadow = true; g.add(rm)
    for (let i = 0; i < 9; i++) this.solids.push({ x: cx + (i - 4) * 2.6, z: cz + 3.2, r: 3 })
    const geo = new THREE.PlaneGeometry(3.6, 9)
    this.fall = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uT: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform float uT; varying vec2 vUv;
        void main(){ float f = fract(vUv.y * 2.6 + uT * 1.5 + sin(vUv.x * 29.0) * 0.35 + sin(vUv.x * 71.0) * 0.12);
          float a = smoothstep(0.0, 0.5, f) * (1.0 - smoothstep(0.55, 1.0, f)); float e = smoothstep(0.0, 0.18, vUv.x) * (1.0 - smoothstep(0.82, 1.0, vUv.x));
          gl_FragColor = vec4(vec3(0.9, 0.97, 1.0), (0.32 + 0.45 * a) * e * smoothstep(0.0, 0.15, vUv.y)); }`,
    })
    const w = new THREE.Mesh(geo, this.fall); w.position.set(cx, base + 3.6, cz - 1.4); w.renderOrder = 4; g.add(w)
    const mist = new THREE.Sprite(additive(glowTex, '#cfe8ff', 0.35)); mist.scale.set(10, 4.2, 1); mist.position.set(cx, base + 0.8, cz - 2); g.add(mist)
  }

  private buildShrine(g: THREE.Group) {
    const y = height(SHRINE.x, SHRINE.z), stone = new THREE.MeshStandardMaterial({ color: '#7d786a', flatShading: true, roughness: 1 })
    const grp = new THREE.Group(); grp.position.set(SHRINE.x, y, SHRINE.z); grp.rotation.y = SHRINE.yaw; g.add(grp)
    for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.283, b = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.5 + (i % 2) * 0.35, 0.7), stone); b.position.set(Math.cos(a) * 3, 0.25, Math.sin(a) * 3); b.rotation.y = -a; grp.add(b) }
    const ob = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.7, 3.2, 5), stone); ob.position.y = 1.6; grp.add(ob)
    this.solids.push({ x: SHRINE.x, z: SHRINE.z, r: 0.8 })
    const runeM = () => new THREE.MeshStandardMaterial({ color: '#2d4a42', emissive: '#3fd6b0', emissiveIntensity: 0.15, roughness: 0.6 })
    for (const p of PLATE) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.2, 0.18, 14), runeM()); m.position.set(p.x, height(p.x, p.z) + 0.07, p.z); g.add(m); this.plates.push(m)
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.04, 6, 24), new THREE.MeshBasicMaterial({ color: '#7ff0d0' })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.11; m.add(ring)
    }
    // the bloom: a great glowing flower that opens when everything is done
    const petal = new THREE.MeshStandardMaterial({ color: '#ffb3de', emissive: '#ff6fc0', emissiveIntensity: 0.9, roughness: 0.5, side: THREE.DoubleSide })
    for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.283, pe = new THREE.Mesh(ellipsoid(0.35, 0.05, 1.1, 8), petal); pe.geometry.translate(0, 0, 1.1); pe.rotation.set(-0.55, a, 0); pe.position.y = 3.4; this.bloom.add(pe) }
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.35, 12, 8), new THREE.MeshBasicMaterial({ color: '#fff3b0' })); core.position.y = 3.5; this.bloom.add(core)
    const halo = new THREE.Sprite(additive(glowTex, '#ffd3ef', 0.8)); halo.scale.set(9, 9, 1); halo.position.y = 3.5; this.bloom.add(halo)
    this.bloom.visible = false; this.bloom.scale.setScalar(0.001); grp.add(this.bloom)
  }

  /** progress from the partner (or a saved game): bits only ever turn on */
  merge(m: number) {
    const n = (m | 0) & 0x7fff
    if ((n | this.mask) === this.mask) return
    this.mask |= n; for (const p of this.picks) p.g.visible = !(this.mask & (1 << p.id))
  }
  reset() { this.mask = 0; this.bloomK = 0; this.bloom.visible = false; this.holdT = 0; for (const p of this.picks) p.g.visible = true }
  private count(m: number) { let n = 0; for (let v = this.mask & m; v; v &= v - 1) n++; return n }
  get done() { return (this.mask & FINALE) !== 0 }

  /** per frame: the mood, picking things up, the plates, the bridge */
  update(dt: number, t: number, me: THREE.Vector3, partner: THREE.Vector3 | null, slot: number, say: (s: string) => void, heart: (p: THREE.Vector3) => void) {
    const dc = Math.hypot(me.x - HOLLOW.x, me.z - HOLLOW.z)
    const kt = jungleK(me.x, me.z)
    this.k += (kt - this.k) * (1 - Math.exp(-dt * 1.5))
    const k = this.k, nk = this.night
    for (const c of this.cells) c.m.visible = Math.hypot(me.x - c.x, me.z - c.z) < c.far
    this.shroomMat.emissiveIntensity = 0.3 + 1.6 * nk
    for (const gl of this.ruinGlow) (gl.material as THREE.SpriteMaterial).opacity = nk * (0.55 + 0.35 * Math.sin(t * 1.3))
    this.motes.position.set(me.x, height(me.x, me.z), me.z); this.flies.position.copy(this.motes.position)
    const fm = this.flies.material as THREE.PointsMaterial; fm.opacity = k * nk; this.flies.visible = fm.opacity > 0.02
    if (this.flies.visible) { const p = this.flies.geometry.attributes.position as THREE.BufferAttribute, b = this.fireBase; for (let i = 0; i < p.count; i++) p.setXYZ(i, b[i * 3] + Math.sin(t * 0.5 + i) * 1.2, b[i * 3 + 1] + Math.sin(t * 0.9 + i * 1.7) * 0.5, b[i * 3 + 2] + Math.cos(t * 0.4 + i * 0.7) * 1.2); p.needsUpdate = true; fm.size = 0.3 + 0.15 * Math.sin(t * 3) }
    this.fall.uniforms.uT.value = t
    const mm = this.motes.material as THREE.PointsMaterial; mm.opacity = 0.75 * k * (1 - nk); this.motes.visible = k > 0.02
    if (this.motes.visible) { const p = this.motes.geometry.attributes.position as THREE.BufferAttribute; for (let i = 0; i < p.count; i += 1) { p.setY(i, 0.6 + ((p.getY(i) - 0.6 + dt * (0.06 + (i % 5) * 0.03)) % 7.4)); p.setX(i, p.getX(i) + Math.sin(t * 0.4 + i) * dt * 0.15) } p.needsUpdate = true }
    for (const b of this.beams) (b.material as THREE.MeshBasicMaterial).opacity = (0.1 + 0.1 * Math.sin(t * 0.5 + b.userData.ph)) * k * (1 - nk)
    for (const p of this.picks) { // a soft pulse; idols only glow when you are close
      if (!p.g.visible) continue
      const d = Math.hypot(me.x - p.x, me.z - p.z), glow = p.g.userData.glow as THREE.Sprite | undefined
      if (glow) (glow.material as THREE.SpriteMaterial).opacity = (p.kind === 'idol' ? (1 - sm(5, 15, d)) * 0.9 : 0.55) * (0.75 + 0.25 * Math.sin(t * 2.2 + p.id))
      p.g.rotation.y += dt * 0.6
    }
    if (this.bloom.visible) { this.bloomK = Math.min(1, this.bloomK + dt * 0.35); const s = 0.001 + this.bloomK * (1 - Math.pow(1 - this.bloomK, 2) * 0.1); this.bloom.scale.setScalar(s); this.bloom.rotation.y += dt * 0.15 }
    if (dc > HOLLOW.r + 24) return
    this.noteT -= dt

    // picking up: whichever of you gets there first
    for (const p of this.picks) {
      if (!p.g.visible) continue
      if (Math.hypot(me.x - p.x, me.z - p.z) < (p.kind === 'orchid' ? 1.7 : 2.1)) {
        this.mask |= 1 << p.id; p.g.visible = false; heart(new THREE.Vector3(p.x, p.y + 1.2, p.z))
        const n = p.kind === 'orchid' ? this.count(ORCH) : this.count(IDOL), of = p.kind === 'orchid' ? N_ORCH : N_IDOL
        say(p.kind === 'orchid' ? `A glowing orchid. ${n} of ${of}.` : `A little golden idol, hidden all this time. ${n} of ${of}.`)
      }
    }
    // the bridge: each of you crosses it once (alone, one crossing counts for both)
    if (Math.hypot(me.x - 222.5, me.z - POOL.z) < 4.5) { const b = partner === null ? BR0 | BR1 : slot === 0 ? BR0 : BR1; if ((this.mask & b) !== b) { this.mask |= b; say(this.mask & BR0 && this.mask & BR1 ? 'Across the pool, together.' : 'Across the bridge. Wait for your person.') } }
    // the plates: both at once (alone: one then the other within a few seconds)
    const on = (p: THREE.Vector3, i: number) => Math.hypot(p.x - PLATE[i].x, p.z - PLATE[i].z) < 1.5
    const mA = on(me, 0), mB = on(me, 1), pA = !!partner && on(partner, 0), pB = !!partner && on(partner, 1)
    let both = (mA && pB) || (mB && pA)
    if (!partner) { if (mA) this.soloA = t; if (mB) this.soloB = t; both = Math.abs(this.soloA - this.soloB) < 7 && t - Math.max(this.soloA, this.soloB) < 0.3 }
    this.plates.forEach((pl, i) => { const lit = this.mask & PLATES ? 1 : (i === 0 ? mA || pA : mB || pB) ? 0.7 : 0.15; const m = pl.material as THREE.MeshStandardMaterial; m.emissiveIntensity += ((both ? 1.6 : lit) - m.emissiveIntensity) * (1 - Math.exp(-dt * 6)) })
    if (!(this.mask & PLATES)) {
      this.holdT = both ? this.holdT + dt : Math.max(0, this.holdT - dt)
      if (this.holdT > 1.2) { this.mask |= PLATES; say('The stones hum. Something old is waking up.') }
    }
    if ((this.mask & PLATES) && (this.mask & ORCH) === ORCH && (this.mask & IDOL) === IDOL && (this.mask & (BR0 | BR1)) === (BR0 | BR1) && !(this.mask & FINALE)) { this.mask |= FINALE; this.bloom.visible = true; say('The hollow blooms for you both.') }
    if (this.mask & FINALE) this.bloom.visible = true
  }

  view(me: THREE.Vector3, partnerName: string | null): HollowView {
    const dc = Math.hypot(me.x - HOLLOW.x, me.z - HOLLOW.z), br = (this.mask & BR0 ? 1 : 0) + (this.mask & BR1 ? 1 : 0), pl = this.mask & PLATES ? 1 : 0
    const solo = partnerName === null
    const lines = [
      { label: 'Glowing orchids', n: this.count(ORCH), of: N_ORCH, done: this.count(ORCH) === N_ORCH },
      { label: 'Hidden idols', n: this.count(IDOL), of: N_IDOL, done: this.count(IDOL) === N_IDOL },
      { label: solo ? 'Cross the bridge' : 'Cross the bridge, both', n: solo ? Math.min(1, br) : br, of: solo ? 1 : 2, done: solo ? br > 0 : br === 2 },
      { label: solo ? 'Step on both stones' : 'Both stones at once', n: pl, of: 1, done: pl === 1 },
    ]
    const next = lines.find((l) => !l.done)
    const hint = this.night > 0.6 ? 'Night in the hollow. Something pale drifts between the trees. If it comes for you, run!' : this.done ? 'The great flower is open at the shrine.' : !next ? 'Everything is done. Visit the shrine.'
      : next.label.startsWith('Glowing') ? 'Pink lights glow just off the trail.' : next.label.startsWith('Hidden') ? 'Deep in the trees, something golden waits. Wander off the trail.'
      : next.label.includes('bridge') ? 'The trail crosses a still pool.' : solo ? 'At the shrine, step on one stone and then the other.' : 'At the shrine, one of you on each stone.'
    void dc
    return { inRegion: jungleK(me.x, me.z) > 0.3, lines, done: this.done, hint, partner: solo ? null : this.mask & BR0 && this.mask & BR1 ? null : partnerName }
  }
}

function mushroomGeo() {
  const r = rng(77), parts: THREE.BufferGeometry[] = []
  for (let i = 0; i < 5; i++) {
    const a = r() * 6.283, d = i ? 0.15 + r() * 0.3 : 0, h = 0.12 + r() * 0.22, s = 0.07 + r() * 0.09
    const stem = new THREE.CylinderGeometry(s * 0.35, s * 0.45, h, 5, 1, true); stem.translate(Math.cos(a) * d, h / 2, Math.sin(a) * d); parts.push(tintGeo(stem, () => new THREE.Color('#e9e4d0')))
    const cap = new THREE.SphereGeometry(s, 7, 3, 0, 6.283, 0, Math.PI / 2); cap.scale(1, 0.7, 1); cap.translate(Math.cos(a) * d, h, Math.sin(a) * d); parts.push(tintGeo(cap, () => new THREE.Color('#7fe8d8')))
  }
  return merge(parts)
}
function orchid() {
  const g = new THREE.Group(), pm = new THREE.MeshStandardMaterial({ color: '#ff9bd6', emissive: '#ff4fb0', emissiveIntensity: 0.8, roughness: 0.5, side: THREE.DoubleSide })
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.7, 5), new THREE.MeshStandardMaterial({ color: '#3d8a3c' })); stem.position.y = 0.35; g.add(stem)
  for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.283, p = new THREE.Mesh(ellipsoid(0.07, 0.015, 0.2, 6), pm); p.geometry.translate(0, 0, 0.2); p.rotation.set(-0.5, a, 0); p.position.y = 0.72; g.add(p) }
  const glow = new THREE.Sprite(additive(glowTex, '#ff7ac8', 0.55)); glow.scale.set(1.6, 1.6, 1); glow.position.y = 0.75; g.add(glow); g.userData.glow = glow
  return g
}
function idol() {
  const g = new THREE.Group(), gm = new THREE.MeshStandardMaterial({ color: '#e8b84a', emissive: '#c88a1a', emissiveIntensity: 0.5, roughness: 0.35, metalness: 0.6 })
  const body = new THREE.Mesh(ellipsoid(0.22, 0.3, 0.2, 10), gm); body.position.y = 0.35; g.add(body)
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), gm); head.position.y = 0.78; g.add(head)
  for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.04, 6, 5), new THREE.MeshBasicMaterial({ color: '#2a1a08' })); e.position.set(s * 0.06, 0.8, 0.15); g.add(e) }
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 0.12, 8), new THREE.MeshStandardMaterial({ color: '#6e6656', flatShading: true })); base.position.y = 0.04; g.add(base)
  const glow = new THREE.Sprite(additive(glowTex, '#ffd36a', 0.9)); glow.scale.set(3, 3, 1); glow.position.y = 0.6; g.add(glow); g.userData.glow = glow
  return g
}
