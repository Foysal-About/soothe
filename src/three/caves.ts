import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { rng } from './noise'
import { WORLD, anyPathDist, height, jungleK, roadDist, waterLevel } from './terrain'
import { BENCHES, KEEP_CLEAR, NO_GRASS, inCottage, inKeepClear } from './landmarks'
import { inRidge } from './ridge'
import { VILLAGE } from './village'
import type { Solid } from './vegetation'

// The Hidden Grotto and the old passage. The land is a height field, so a cave cannot be dug into it: instead a hollow,
// mossy rock mound stands on a flat patch of ground, open at one end, and a dark tunnel at its back leads underground
// to a second, smaller cave mouth somewhere else. Both sites come from a fixed search, so they match on every screen.

export interface CaveSite { x: number; z: number; y: number; yaw: number; r: number; h: number; name: string }

/** flat, dry, open ground of radius r that is clear of every landmark, a short walk off a path */
function findSite(r: number, seed: number, avoid: { x: number; z: number }[], name: string, h: number): CaveSite {
  const R = rng(seed)
  for (let i = 0; i < 6000; i++) {
    const a = R() * Math.PI * 2, d = 50 + R() * (WORLD.walk - 80), x = Math.cos(a) * d, z = Math.sin(a) * d
    if (avoid.some((p) => Math.hypot(p.x - x, p.z - z) < 110)) continue
    const pd = anyPathDist(x, z); if (pd < r + 3 || pd > r + 22 || roadDist(x, z) < r + 8) continue
    if (jungleK(x, z) > 0.05 || inRidge(x, z) || Math.hypot(x - VILLAGE.x, z - VILLAGE.z) < VILLAGE.r + r + 10) continue
    if (BENCHES.some((b) => Math.hypot(b.x - x, b.z - z) < r + 6)) continue
    const y0 = height(x, z); let ok = true
    for (let k = 0; k < 16 && ok; k++) {
      const u = (k / 16) * Math.PI * 2
      for (const rr of [r * 0.5, r + 1.5]) {
        const px = x + Math.cos(u) * rr, pz = z + Math.sin(u) * rr
        if (waterLevel(px, pz) > -1e5 || Math.abs(height(px, pz) - y0) > 0.7 || inKeepClear(px, pz) || inCottage(px, pz)) { ok = false; break }
      }
    }
    if (!ok) continue
    // the mouth faces the nearest path, so walkers see the opening
    let best = 0, bd = 1e9
    for (let k = 0; k < 24; k++) { const u = (k / 24) * Math.PI * 2, e = anyPathDist(x + Math.sin(u) * (r + 4), z + Math.cos(u) * (r + 4)); if (e < bd) { bd = e; best = u } }
    return { x, z, y: y0, yaw: best, r, h, name }
  }
  return { x: 60, z: -60, y: height(60, -60), yaw: 0, r, h, name } // never expected: the search space is large
}

export const GROTTO = findSite(7, 4242, [], 'Hidden Grotto', 5.4)
export const OUTLET = findSite(3.4, 777, [GROTTO], 'Fern Hollow cave', 3.2)
export const CAVES = [GROTTO, OUTLET]
for (const c of CAVES) { KEEP_CLEAR.push({ x: c.x, z: c.z, r: c.r + 2.5 }); NO_GRASS.push((x, z) => (x - c.x) ** 2 + (z - c.z) ** 2 < (c.r + 0.6) ** 2) }

/** cave-local (x right, z out of the mouth) to world, and back */
const toWorld = (c: CaveSite, lx: number, lz: number) => ({ x: c.x + lx * Math.cos(c.yaw) + lz * Math.sin(c.yaw), z: c.z - lx * Math.sin(c.yaw) + lz * Math.cos(c.yaw) })
const toLocal = (c: CaveSite, x: number, z: number) => { const dx = x - c.x, dz = z - c.z; return { lx: dx * Math.cos(c.yaw) - dz * Math.sin(c.yaw), lz: dx * Math.sin(c.yaw) + dz * Math.cos(c.yaw) } }
/** the tunnel at the back of each cave, and where you come out at the other end (a few steps in front of it) */
export const passage = (c: CaveSite) => toWorld(c, 0, -(c.r - 1.1))
export const arrival = (c: CaveSite) => ({ ...toWorld(c, 0, -(c.r - 2.9)), yaw: c.yaw })
/** inside the shell (not just under the arch) */
export const inCave = (c: CaveSite, x: number, z: number) => { const l = toLocal(c, x, z); return Math.hypot(l.lx, l.lz) < c.r - 0.4 && l.lz < c.r * 0.55 }

/** merge needs every part un-indexed; icosahedra already are (calling toNonIndexed on them only warns) */
const flat = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g)
const hash = (n: number) => { const s = Math.sin(n * 12.9898) * 43758.5453; return s - Math.floor(s) }

/** a dome of rock with a hole for the mouth: noisy, moss on top outside, darker stone inside. `glow` bakes the crystals' light in as emissive */
function shell(c: CaveSite, glowAt: THREE.Vector3[], glowCol: THREE.Color) {
  const g = new THREE.SphereGeometry(1, 48, 18, 0, Math.PI * 2, 0, Math.PI / 2).toNonIndexed()
  const p = g.attributes.position, n = p.count, col = new Float32Array(n * 3), glow = new Float32Array(n * 3)
  const v = new THREE.Vector3(), moss = new THREE.Color('#5d7a3e'), rock = new THREE.Color('#6f675a'), dark = new THREE.Color('#4a443c'), C = new THREE.Color()
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(p, i)
    const a = Math.atan2(v.x, v.z), nz = 1 + 0.13 * Math.sin(a * 5 + v.y * 4) + 0.07 * Math.sin(a * 13 - v.y * 7) + 0.05 * hash(Math.round(a * 40) + Math.round(v.y * 30) * 97)
    const y = v.y; v.set(v.x * c.r * nz, y * c.h * (1 + 0.06 * Math.sin(a * 7)), v.z * c.r * nz); if (y < 0.05) v.y -= 0.4 // sink the rim into the ground
    p.setXYZ(i, v.x, v.y, v.z)
    C.copy(rock).lerp(dark, hash(i * 0.37) * 0.5).lerp(moss, THREE.MathUtils.smoothstep(y, 0.55, 0.85) * 0.85)
    col[i * 3] = C.r; col[i * 3 + 1] = C.g; col[i * 3 + 2] = C.b
    let k = 0; for (const q of glowAt) k += Math.max(0, 1 - q.distanceTo(v) / 4.5) ** 2
    glow[i * 3] = glowCol.r * k * 0.5; glow[i * 3 + 1] = glowCol.g * k * 0.5; glow[i * 3 + 2] = glowCol.b * k * 0.5
  }
  // cut the mouth: drop whole triangles facing +z low down (an arch about 3 m wide)
  const keep: number[] = [], mouthW = c === GROTTO ? 0.36 : 0.5, mouthH = c.h * 0.62
  for (let t = 0; t < n; t += 3) {
    let cx = 0, cy = 0, cz = 0; for (let j = 0; j < 3; j++) { cx += p.getX(t + j); cy += p.getY(t + j); cz += p.getZ(t + j) }
    const a = Math.atan2(cx, cz), arch = mouthH * Math.sqrt(Math.max(0, 1 - (a / mouthW) ** 2))
    if (!(cz > 0 && Math.abs(a) < mouthW && cy / 3 < arch)) keep.push(t, t + 1, t + 2)
  }
  const out = new THREE.BufferGeometry(), sub = (src: ArrayLike<number>, w: number) => { const o = new Float32Array(keep.length * w); keep.forEach((t, i) => { for (let j = 0; j < w; j++) o[i * w + j] = src[t * w + j] }); return o }
  out.setAttribute('position', new THREE.BufferAttribute(sub(p.array, 3), 3)); out.setAttribute('color', new THREE.BufferAttribute(sub(col, 3), 3)); out.setAttribute('glow', new THREE.BufferAttribute(sub(glow, 3), 3))
  out.computeVertexNormals()
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true })
  mat.onBeforeCompile = (s) => {
    s.vertexShader = 'attribute vec3 glow; varying vec3 vGlow;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;')
    s.fragmentShader = 'varying vec3 vGlow;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vGlow;')
  }
  mat.customProgramCacheKey = () => 'cave-shell'
  const m = new THREE.Mesh(out, mat); m.castShadow = m.receiveShadow = true
  return m
}

const rockGeo = (s: number, seed: number) => { const g = new THREE.IcosahedronGeometry(s, 0); const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * (0.8 + hash(seed + i) * 0.4), p.getY(i) * (0.7 + hash(seed + i * 3) * 0.3), p.getZ(i) * (0.8 + hash(seed + i * 7) * 0.4)); g.computeVertexNormals(); return g }

export class Caves {
  readonly group = new THREE.Group()
  readonly solids: Solid[] = []
  /** 0..1, eased: how far inside a cave you are (the atmosphere dims with it) */
  k = 0
  private worms: THREE.Points; private crystals: THREE.Mesh[] = []; private glows: THREE.Sprite[] = []
  private chestAt: { x: number; z: number }; private lid = new THREE.Group(); private opened = false
  private was: CaveSite | null = null; private cool = 0

  constructor() {
    const G = GROTTO, R = rng(99)
    const local = (c: CaveSite, lx: number, ly: number, lz: number) => { const w = toWorld(c, lx, lz); return new THREE.Vector3(w.x, c.y + ly, w.z) }
    // crystals (lighting baked into the walls near them)
    const cr = [local(G, -4.2, 0.2, -2.2), local(G, 3.9, 0.2, -3.0), local(G, -1.6, 0.1, -5.6)]
    const crCol = new THREE.Color('#9fd8ff')
    for (const c of CAVES) {
      const m = shell(c, c === G ? cr.map((q) => q.clone().sub(new THREE.Vector3(c.x, c.y, c.z)).applyAxisAngle(new THREE.Vector3(0, 1, 0), -c.yaw)) : [], crCol)
      m.position.set(c.x, c.y, c.z); m.rotation.y = c.yaw; this.group.add(m)
      // a ring of colliders along the wall, open at the mouth; the same circles keep the camera boom inside
      const n = Math.ceil((2 * Math.PI * (c.r - 0.5)) / 1.1)
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 - Math.PI; if (Math.abs(a) < (c === G ? 0.5 : 0.62)) continue // a = 0 is the mouth (+z)
        const w = toWorld(c, Math.sin(a) * (c.r - 0.3), Math.cos(a) * (c.r - 0.3)); this.solids.push({ x: w.x, z: w.z, r: 0.7 })
      }
      // boulders heaped round the outside so it reads as a rocky knoll, and two framing the arch
      const rocks: THREE.BufferGeometry[] = []
      for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2 + 0.4, s = 1 + R() * 1.4; if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.8) continue; const g = rockGeo(s, i * 31 + c.r); g.translate(Math.sin(a) * (c.r + 0.3), s * 0.35, Math.cos(a) * (c.r + 0.3)); rocks.push(g) }
      for (const sx of [-1, 1]) { const g = rockGeo(1.3, sx * 17 + c.r); g.translate(sx * (c.r * (c === G ? 0.4 : 0.52)), 0.5, c.r * 0.93); rocks.push(g) }
      const rm = new THREE.Mesh(mergeGeometries(rocks.map(flat))!, new THREE.MeshLambertMaterial({ color: '#7a7264', flatShading: true }))
      rm.position.copy(m.position); rm.rotation.y = c.yaw; rm.castShadow = rm.receiveShadow = true; this.group.add(rm)
      // the tunnel at the back: a black mouth framed by rock, fading into the dark
      const back = new THREE.Mesh(new THREE.CircleGeometry(1, 20, 0, Math.PI), new THREE.MeshBasicMaterial({ color: '#050403' }))
      back.scale.set(1.05, Math.min(1.9, c.h * Math.sqrt(1 - ((c.r - 0.55) / c.r) ** 2) - 0.1), 1); const pw = toWorld(c, 0, -(c.r - 0.55)); back.position.set(pw.x, c.y - 0.05, pw.z); back.rotation.y = c.yaw; this.group.add(back)
    }
    // inside the grotto: crystal clusters, stalactites and stalagmites, a still pool, glowworms on the ceiling, an old chest
    const cMat = new THREE.MeshBasicMaterial({ color: '#bfe6ff', toneMapped: false }), vMat = new THREE.MeshBasicMaterial({ color: '#d4b8ff', toneMapped: false })
    const cv = document.createElement('canvas'); cv.width = cv.height = 64
    const x = cv.getContext('2d')!, grd = x.createRadialGradient(32, 32, 0, 32, 32, 32); grd.addColorStop(0, 'rgba(190,230,255,0.9)'); grd.addColorStop(1, 'rgba(160,200,255,0)'); x.fillStyle = grd; x.fillRect(0, 0, 64, 64)
    const gt = new THREE.CanvasTexture(cv); gt.colorSpace = THREE.SRGBColorSpace
    cr.forEach((q) => {
      for (let i = 0; i < 6; i++) {
        const h = 0.35 + R() * 0.8, m = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0).scale(0.09 + R() * 0.06, h, 0.09 + R() * 0.06), i % 3 === 2 ? vMat : cMat)
        m.position.set(q.x + (R() - 0.5) * 0.9, q.y + h * 0.6, q.z + (R() - 0.5) * 0.9); m.rotation.set((R() - 0.5) * 0.7, R() * 3, (R() - 0.5) * 0.7); this.group.add(m); this.crystals.push(m)
      }
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: gt, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); s.scale.setScalar(3.2); s.position.set(q.x, q.y + 0.7, q.z); this.group.add(s); this.glows.push(s)
      this.solids.push({ x: q.x, z: q.z, r: 0.6 })
    })
    const spikes: THREE.BufferGeometry[] = []
    for (let i = 0; i < 26; i++) {
      const a = R() * Math.PI * 2, d = Math.sqrt(R()) * (G.r - 1.6), lx = Math.sin(a) * d, lz = Math.cos(a) * d; if (lz > G.r * 0.3) continue
      const top = G.h * Math.sqrt(Math.max(0, 1 - (d / G.r) ** 2)) - 0.15, len = 0.3 + R() * 0.9
      spikes.push(new THREE.ConeGeometry(0.08 + R() * 0.1, len, 6).rotateX(Math.PI).translate(lx, top - len / 2, lz).toNonIndexed())
      if (i % 3 === 0 && d > 1.5) spikes.push(new THREE.ConeGeometry(0.12 + R() * 0.12, len * 0.8, 6).translate(lx, len * 0.4 - 0.05, lz).toNonIndexed())
    }
    const sp = new THREE.Mesh(mergeGeometries(spikes)!, new THREE.MeshLambertMaterial({ color: '#8a8070', flatShading: true })); sp.position.set(G.x, G.y, G.z); sp.rotation.y = G.yaw; this.group.add(sp)
    { // the pool: dark, glassy water ringed with stones (you walk round it, not through it)
      const pc = local(G, 2.6, 0.04, -1.2)
      const pool = new THREE.Mesh(new THREE.CircleGeometry(1.3, 28).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#163548', roughness: 0.08, metalness: 0.5, emissive: '#0b2a3a', emissiveIntensity: 0.6 }))
      pool.position.copy(pc); this.group.add(pool); this.solids.push({ x: pc.x, z: pc.z, r: 1.35 })
      const ring: THREE.BufferGeometry[] = []
      for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2, g = rockGeo(0.22 + R() * 0.12, i * 5); g.translate(Math.cos(a) * 1.4, 0.05, Math.sin(a) * 1.4); ring.push(flat(g)) }
      const rr = new THREE.Mesh(mergeGeometries(ring)!, new THREE.MeshLambertMaterial({ color: '#6b6457', flatShading: true })); rr.position.copy(pc); this.group.add(rr)
    }
    { // glowworms: soft blue-green points under the ceiling
      const n = 420, pts = new Float32Array(n * 3)
      for (let i = 0; i < n; i++) {
        const a = R() * Math.PI * 2, d = Math.sqrt(R()) * (G.r - 0.9), lx = Math.sin(a) * d, lz = Math.cos(a) * d
        const top = G.h * Math.sqrt(Math.max(0, 1 - (d / G.r) ** 2)) - 0.25 - R() * 0.5, w = toWorld(G, lx, lz)
        pts[i * 3] = w.x; pts[i * 3 + 1] = G.y + Math.max(1.6, top); pts[i * 3 + 2] = w.z
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pts, 3))
      this.worms = new THREE.Points(g, new THREE.PointsMaterial({ color: '#9effe0', size: 0.055, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }))
      this.worms.frustumCulled = false; this.group.add(this.worms)
    }
    { // an old sea chest by the far wall
      const at = local(G, -3.6, 0, -3.9); this.chestAt = { x: at.x, z: at.z }
      const chest = new THREE.Group(); chest.position.copy(at); chest.rotation.y = G.yaw + 0.5; this.group.add(chest)
      const wood = new THREE.MeshLambertMaterial({ color: '#6b4426' }), iron = new THREE.MeshLambertMaterial({ color: '#3b3b3b' })
      const put = (m: THREE.Mesh, x: number, y: number, z: number) => { m.position.set(x, y, z); return m } // Object3D.position is read-only: set it, never assign it
      chest.add(put(new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.45, 0.5), wood), 0, 0.225, 0))
      for (const sx of [-0.3, 0.3]) chest.add(put(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.47, 0.52), iron), sx, 0.225, 0))
      this.lid.position.set(0, 0.45, -0.25); chest.add(this.lid)
      this.lid.add(put(new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.8, 10, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2), wood), 0, 0, 0.25))
      this.solids.push({ x: at.x, z: at.z, r: 0.5 })
    }
  }

  /** which cave you are in, if any */
  at(x: number, z: number) { return CAVES.find((c) => inCave(c, x, z)) ?? null }

  /**
   * per frame. `go` is called when you step into the tunnel at a cave's back (with the cave you come out of);
   * `say` for the first visit and the chest.
   */
  update(dt: number, t: number, me: THREE.Vector3, busy: boolean, go: (to: CaveSite) => void, say: (s: string, place?: string) => void) {
    const c = this.at(me.x, me.z)
    this.k += ((c ? 1 : 0) - this.k) * (1 - Math.exp(-dt * 2.5))
    if (c !== this.was) { this.was = c; if (c) say(c === GROTTO ? 'A hidden grotto. Glowworms like a sky of their own.' : 'A small cave, cool and quiet. A passage runs back into the dark.', c.name) }
    if (this.k > 0.01 || Math.hypot(me.x - GROTTO.x, me.z - GROTTO.z) < 40) {
      ;(this.worms.material as THREE.PointsMaterial).opacity = 0.7 + 0.25 * Math.sin(t * 0.7)
      this.glows.forEach((s, i) => { s.material.opacity = 0.65 + 0.2 * Math.sin(t * 1.3 + i * 2) })
    }
    this.cool = Math.max(0, this.cool - dt)
    if (c && !busy && this.cool <= 0) {
      const p = passage(c)
      if (Math.hypot(me.x - p.x, me.z - p.z) < 1.0) { this.cool = 4; go(c === GROTTO ? OUTLET : GROTTO) }
    }
    if (!this.opened && c === GROTTO && Math.hypot(me.x - this.chestAt.x, me.z - this.chestAt.z) < 1.5) {
      this.opened = true; say('Inside the old chest: a pressed starflower and a note. "For whoever finds this together."')
    }
    this.lid.rotation.x += ((this.opened ? -1.7 : 0) - this.lid.rotation.x) * (1 - Math.exp(-dt * 3))
  }
}
