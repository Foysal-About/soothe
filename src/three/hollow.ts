import * as THREE from 'three'
import { ellipsoid, merge, rng, tintGeo } from '../character/proc/shapes'
import { HOLLOW, HOLLOW_TRAIL, POOL, anyPathDist, height, slope, waterDepth } from './terrain'
import type { Quality, Solid } from './vegetation'

/**
 * Emerald Hollow: a jungle valley for two. Dense procedural trees (hanging vines, buttress roots), ferns, broad-leaf plants and
 * bushes close in on a red-brown dirt trail; light shafts, drifting motes, a mossy cliff with a small waterfall over a pool
 * you cross by footbridge. Cooperative tasks: find the glowing orchids, find the hidden idols, cross the bridge together, and
 * stand on both stone plates at once. All progress is one bitmask (`mask`, sent as `jc`, merged with OR), so both screens agree.
 */
const ORCH = 0xff, IDOL = 0x700, BR0 = 1 << 11, BR1 = 1 << 12, PLATES = 1 << 13, FINALE = 1 << 14
const N_ORCH = 8, N_IDOL = 3
const sm = (a: number, b: number, x: number) => { const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }
const T = HOLLOW_TRAIL, nT = T.length
const at = (i: number) => T[Math.max(0, Math.min(nT - 1, Math.round(i)))]
const dry = (x: number, z: number) => waterDepth(x, z) < 0.05 && slope(x, z) < 0.7
/** a point beside the trail (off metres to the left), and the trail's direction there */
function beside(i: number, off: number) {
  const a = at(i - 2), b = at(i + 2), dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, p = at(i)
  return { x: p[0] - (dz / l) * off, z: p[1] + (dx / l) * off, dx: dx / l, dz: dz / l }
}
const END = at(nT - 1), DIR = beside(nT - 1, 0)
export const SHRINE = { x: END[0] + DIR.dx * 5.5, z: END[1] + DIR.dz * 5.5, yaw: Math.atan2(DIR.dx, DIR.dz) }
const PLATE = [-1, 1].map((s) => ({ x: SHRINE.x - DIR.dz * 5.5 * s, z: SHRINE.z + DIR.dx * 5.5 * s }))
export const HOLLOW_GATE = { x: T[0][0], z: T[0][1], yaw: Math.atan2(T[3][0] - T[0][0], T[3][1] - T[0][1]) }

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

  constructor(q: Quality) {
    const R = rng(2024), g = this.group
    const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95 })
    const leafMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide })
    // ---- where things may stand: not on the trail, in water, on steep ground, or on the shrine and items
    const items = this.layout()
    const free = (x: number, z: number, trail: number) => anyPathDist(x, z) > trail && waterDepth(x, z) < 0.02 && Math.hypot(x - POOL.x, z - POOL.z) > 15 && slope(x, z) < 0.55
      && Math.hypot(x - SHRINE.x, z - SHRINE.z) > 8.5 && !items.some((p) => Math.hypot(p.x - x, p.z - z) < 2.4) && Math.hypot(x - POOL.x, z - (POOL.z + 18)) > 9
    const spots = (n: number, trail: number, rmin = 0) => {
      const out: { x: number; z: number }[] = []
      for (let tries = 0; out.length < n && tries < n * 14; tries++) {
        const a = R() * 6.283, rr = HOLLOW.r * (rmin + (1.02 - rmin) * Math.sqrt(R())), x = HOLLOW.x + Math.cos(a) * rr, z = HOLLOW.z + Math.sin(a) * rr
        if (free(x, z, trail)) out.push({ x, z })
      }
      return out
    }
    // ---- trees: three variants, sized to fill the canopy
    const nTree = Math.round(210 * Math.max(0.5, q.trees))
    const per = Math.ceil(nTree / 3), m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), sc = new THREE.Vector3(), pos = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0)
    for (let v = 0; v < 3; v++) {
      const sp = spots(per, 3.3), im = new THREE.InstancedMesh(treeGeo(31 + v * 17), treeMat, sp.length); im.castShadow = true; im.receiveShadow = true
      sp.forEach((p, i) => {
        const s = 0.85 + R() * 0.85 + (R() < 0.12 ? 0.7 : 0); pos.set(p.x, height(p.x, p.z) - 0.1, p.z); qt.setFromAxisAngle(up, R() * 6.283); sc.set(s, s * (0.9 + R() * 0.3), s)
        im.setMatrixAt(i, m4.compose(pos, qt, sc)); this.solids.push({ x: p.x, z: p.z, r: 0.5 * s })
      })
      im.frustumCulled = false; g.add(im)
    }
    // ---- the understory: ferns, broad-leaf plants, bushes
    const under = (geo: THREE.BufferGeometry, mat: THREE.Material, n: number, lo: number, hi: number, trail: number, shadow = false) => {
      const sp = spots(n, trail), im = new THREE.InstancedMesh(geo, mat, sp.length); im.receiveShadow = true; im.castShadow = shadow
      sp.forEach((p, i) => { const s = lo + R() * (hi - lo); pos.set(p.x, height(p.x, p.z) - 0.02, p.z); qt.setFromAxisAngle(up, R() * 6.283); sc.set(s, s, s); im.setMatrixAt(i, m4.compose(pos, qt, sc)) })
      im.frustumCulled = false; g.add(im)
    }
    under(plantGeo(8, 0.13, 0.8, 0.6, 5), leafMat, Math.round(520 * q.trees), 0.8, 1.5, 1.6)
    under(plantGeo(6, 0.32, 1.3, 0.95, 9), leafMat, Math.round(110 * q.trees), 0.9, 1.6, 2.2, true)
    under(bushGeo(), treeMat, Math.round(260 * q.trees), 0.9, 1.9, 1.9, true)

    // ---- light shafts through the canopy, drifting motes
    const beamMat = new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false })
    for (let i = 0; i < 7; i++) {
      const b = beside(6 + i * (nT - 12) / 7, (i % 2 ? -1 : 1) * (4 + R() * 3)), geo = new THREE.PlaneGeometry(3.2 + R() * 2, 17)
      for (const ry of [0, Math.PI / 2]) {
        const m = new THREE.Mesh(geo, beamMat.clone()); m.position.set(b.x, height(b.x, b.z) + 8, b.z); m.rotation.set(0.0, ry + 0.4, 0.28); m.renderOrder = 3; m.userData.ph = R() * 6; g.add(m); this.beams.push(m)
      }
    }
    const mp = new Float32Array(150 * 3)
    for (let i = 0; i < 150; i++) { const a = R() * 6.283, rr = Math.sqrt(R()) * 52; mp[i * 3] = HOLLOW.x + Math.cos(a) * rr; mp[i * 3 + 1] = 0.6 + R() * 7; mp[i * 3 + 2] = HOLLOW.z + Math.sin(a) * rr }
    const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.BufferAttribute(mp, 3))
    this.motes = new THREE.Points(mg, new THREE.PointsMaterial({ map: glowTex, color: '#ffe9a8', size: 0.55, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }))
    this.motes.frustumCulled = false; g.add(this.motes)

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
    const kt = 1 - sm(HOLLOW.r * 0.55, HOLLOW.r * 1.05, dc)
    this.k += (kt - this.k) * (1 - Math.exp(-dt * 1.5))
    const k = this.k
    this.fall.uniforms.uT.value = t
    const mm = this.motes.material as THREE.PointsMaterial; mm.opacity = 0.75 * k; this.motes.visible = k > 0.02
    if (this.motes.visible) { const p = this.motes.geometry.attributes.position as THREE.BufferAttribute; for (let i = 0; i < p.count; i += 1) { p.setY(i, 0.6 + ((p.getY(i) - 0.6 + dt * (0.06 + (i % 5) * 0.03)) % 7.4)); p.setX(i, p.getX(i) + Math.sin(t * 0.4 + i) * dt * 0.15) } p.needsUpdate = true }
    for (const b of this.beams) (b.material as THREE.MeshBasicMaterial).opacity = (0.1 + 0.1 * Math.sin(t * 0.5 + b.userData.ph)) * k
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
    const hint = this.done ? 'The great flower is open at the shrine.' : !next ? 'Everything is done. Visit the shrine.'
      : next.label.startsWith('Glowing') ? 'Pink lights glow just off the trail.' : next.label.startsWith('Hidden') ? 'Deep in the trees, something golden waits. Wander off the trail.'
      : next.label.includes('bridge') ? 'The trail crosses a still pool.' : solo ? 'At the shrine, step on one stone and then the other.' : 'At the shrine, one of you on each stone.'
    return { inRegion: dc < HOLLOW.r + 14, lines, done: this.done, hint, partner: solo ? null : this.mask & BR0 && this.mask & BR1 ? null : partnerName }
  }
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
