import * as THREE from 'three'
import { rng } from '../proc/shapes'
import { eyeMat, plain, type SkinMat } from './materials'
import type { V3 } from './sdf'

const sstep = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const gauss = (dx: number, dy: number, dz: number, s: number) => Math.exp(-(dx * dx + dy * dy + dz * dz) / (2 * s * s))

export const MORPHS = ['jaw', 'smile', 'brow', 'pucker'] as const
/**
 * Expression shapes as displacement fields in head space (metres), applied to the sculpted head as morph targets:
 * the jaw swings open about its hinge, a smile draws the corners up and back and lifts the cheeks, the brows rise,
 * the lips purse. `f` is the head size factor (1 for her, a little more for him).
 */
export function morphAt(name: (typeof MORPHS)[number], x: number, y: number, z: number, f: number, out: THREE.Vector3): THREE.Vector3 {
  out.set(0, 0, 0)
  const X = x / f, Y = y / f, Z = z / f, ax = Math.abs(X), s = Math.sign(X) || 1
  if (name === 'jaw') {
    const line = -0.0362 + 0.03 * (ax / 0.055) ** 2
    const w = (1 - sstep(line - 0.0022, line + 0.0012, Y)) * sstep(-0.02, 0.035, Z) * (Z > 0.05 ? 1 : sstep(-0.112, -0.07, Y)) * (1 - sstep(0.05, 0.07, ax))
    if (w <= 0) return out
    const a = 0.27, hy = 0.012 * f, hz = 0
    const dy = y - hy, dz = z - hz, c = Math.cos(a), sn = Math.sin(a)
    out.set(0, (dy * c - dz * sn + hy - y) * w, (dy * sn + dz * c + hz - z) * w)
  } else if (name === 'smile') {
    const g = gauss(ax - 0.021, Y + 0.036, Z - 0.094, 0.011), g2 = gauss(ax - 0.036, Y + 0.008, Z - 0.074, 0.016), g3 = gauss(X, Y + 0.03, Z - 0.1, 0.012)
    out.set(s * 0.0028 * g, 0.0036 * g + 0.0026 * g2 + 0.0008 * g3, -0.0026 * g + 0.0012 * g2).multiplyScalar(f)
  } else if (name === 'brow') {
    const g = gauss(ax - 0.028, Y - 0.05, Z - 0.088, 0.017), g2 = gauss(X, Y - 0.075, Z - 0.08, 0.03)
    out.set(0, 0.0034 * g + 0.0012 * g2, 0.0004 * g).multiplyScalar(f)
  } else {
    const g = Math.exp(-((X * X) / (2 * 0.017 ** 2) + ((Y + 0.036) ** 2) / (2 * 0.011 ** 2))) * sstep(0.08, 0.095, Z)
    out.set(-X * 0.28 * g * f, 0, 0.0042 * g * f)
  }
  return out
}

/**
 * The eyes and lids. Eyelids are thin skin shells shaped around the eyeball by the fissure's outline (almond, the outer
 * corner a little higher) and rebuilt each frame from how open the eye is, so a blink sweeps the lid down over the eye
 * and the lashes ride on its margin. Their outer rows sink under the face so the seam never shows.
 */
class Lid {
  geo = new THREE.BufferGeometry(); mesh: THREE.Mesh
  static U = 22; static T = [0, 0.05, 0.14, 0.36, 0.62, 1]; static RU = [0.0003, 0.0021, 0.0026, 0.002, 0.0012, 0.0002]; static RL = [0.0003, 0.0018, 0.0021, 0.0016, 0.0008, 0.0001]
  private P: Float32Array
  s: number; up: boolean; r: number
  constructor(s: number, up: boolean, r: number, mat: THREE.Material, col: THREE.Color, margin: THREE.Color) {
    this.s = s; this.up = up; this.r = r
    const n = (Lid.U + 1) * Lid.T.length
    this.P = new Float32Array(n * 3)
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.P, 3))
    const C = new Float32Array(n * 3), S = new Float32Array(n * 3), idx: number[] = [], flip = (s < 0) !== !up // mirrored or downward rows wind the other way
    for (let i = 0; i <= Lid.U; i++) for (let j = 0; j < Lid.T.length; j++) {
      const k = i * Lid.T.length + j, c = j <= 1 ? margin : col
      C[k * 3] = c.r; C[k * 3 + 1] = c.g; C[k * 3 + 2] = c.b
      S[k * 3] = j <= 1 ? 0.35 : 0.5; S[k * 3 + 1] = 0; S[k * 3 + 2] = 0
      if (i < Lid.U && j < Lid.T.length - 1) { const a = k, b = k + Lid.T.length; if (flip) idx.push(a, a + 1, b, b, a + 1, b + 1); else idx.push(a, b, a + 1, b, b + 1, a + 1) }
    }
    this.geo.setAttribute('color', new THREE.BufferAttribute(C, 3)); this.geo.setAttribute('aSkin', new THREE.BufferAttribute(S, 3))
    this.geo.setIndex(idx)
    this.mesh = new THREE.Mesh(this.geo, mat); this.mesh.castShadow = false; this.mesh.receiveShadow = true
  }
  static th(u: number) { return u * 1.36 + 0.04 }
  static corner(u: number) { return -0.03 + 0.09 * (u + 1) / 2 }
  static bell(u: number) { return Math.max(0, 1 - ((u + 0.1) / 1.12) ** 2) ** 0.75 }
  /** margin elevation (radians) of the lower lid and the upper lid, for openness o and squint q */
  static lower(u: number, q: number) { return Lid.corner(u) - Lid.bell(u) * (0.4 - 0.16 * q) }
  static upper(u: number, o: number, q: number) { return THREE.MathUtils.lerp(Lid.lower(u, q) - 0.015, Lid.corner(u) + Lid.bell(u) * (0.52 - 0.06 * q), o) }
  pt(th: number, ph: number, R: number, out: THREE.Vector3) { return out.set(this.s * Math.sin(th) * Math.cos(ph) * R, Math.sin(ph) * R, Math.cos(th) * Math.cos(ph) * R) }
  update(o: number, q: number) {
    const v = new THREE.Vector3(), top = this.up ? 0.95 : -0.9, Rr = this.up ? Lid.RU : Lid.RL
    for (let i = 0; i <= Lid.U; i++) {
      const u = (i / Lid.U) * 2.5 - 1.25, th = Lid.th(u), m = this.up ? Lid.upper(u, o, q) : Lid.lower(u, q)
      for (let j = 0; j < Lid.T.length; j++) {
        const ph = m + (top - m) * Lid.T[j], R = this.r + Rr[j] + (this.up && j === 3 ? -0.0005 * o : 0)
        this.pt(th, ph, R, v); const k = (i * Lid.T.length + j) * 3; this.P[k] = v.x; this.P[k + 1] = v.y; this.P[k + 2] = v.z
      }
    }
    this.geo.attributes.position.needsUpdate = true; this.geo.computeVertexNormals()
  }
}

/** lashes: tapered curved strips rooted on a lid margin, rebuilt with the lid */
class Lashes {
  geo = new THREE.BufferGeometry(); mesh: THREE.Mesh; private P: Float32Array; private roots: { u: number; len: number; tw: number }[] = []
  static SEG = 3
  private lid: Lid
  constructor(lid: Lid, n: number, len: number, mat: THREE.Material, seed: number) {
    this.lid = lid
    const r = rng(seed)
    for (let i = 0; i < n; i++) { const u = -0.92 + (i + r() * 0.6) / n * 1.9; this.roots.push({ u, len: len * (0.7 + 0.3 * Math.sin((u + 1) / 2 * Math.PI) + 0.25 * Math.max(0, u)) * (0.85 + r() * 0.3), tw: (r() - 0.5) * 0.3 }) }
    const nv = n * (Lashes.SEG + 1) * 2
    this.P = new Float32Array(nv * 3)
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.P, 3))
    const idx: number[] = []
    for (let i = 0; i < n; i++) for (let k = 0; k < Lashes.SEG; k++) { const a = (i * (Lashes.SEG + 1) + k) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
    this.geo.setIndex(idx)
    this.mesh = new THREE.Mesh(this.geo, mat); this.mesh.castShadow = false
  }
  update(o: number, q: number) {
    const L = this.lid, v = new THREE.Vector3(), nrm = new THREE.Vector3(), upv = new THREE.Vector3(), side = new THREE.Vector3(), p = new THREE.Vector3(), d = new THREE.Vector3()
    this.roots.forEach((rt, i) => {
      const th = Lid.th(rt.u), m = L.up ? Lid.upper(rt.u, o, q) : Lid.lower(rt.u, q)
      L.pt(th, m + (L.up ? 0.025 : -0.025), L.r + 0.0019, v)
      nrm.copy(v).normalize()
      L.pt(th, m + (L.up ? 0.2 : -0.2), L.r, upv).sub(L.pt(th, m, L.r, p)).normalize()          // up the lid, along the sphere
      side.crossVectors(nrm, upv).normalize()
      p.copy(v); d.copy(nrm).multiplyScalar(0.9).addScaledVector(upv, L.up ? -0.25 : 0.2).addScaledVector(side, rt.tw).normalize()
      for (let k = 0; k <= Lashes.SEG; k++) {
        const t = k / Lashes.SEG, w = 0.00028 * (1 - t * 0.8), a = (i * (Lashes.SEG + 1) + k) * 6
        this.P[a] = p.x - side.x * w; this.P[a + 1] = p.y - side.y * w; this.P[a + 2] = p.z - side.z * w
        this.P[a + 3] = p.x + side.x * w; this.P[a + 4] = p.y + side.y * w; this.P[a + 5] = p.z + side.z * w
        p.addScaledVector(d, rt.len / Lashes.SEG)
        d.addScaledVector(upv, (L.up ? 0.95 : -0.6) / Lashes.SEG).normalize() // curl away from the eye
      }
    })
    this.geo.attributes.position.needsUpdate = true; this.geo.computeBoundingSphere()
  }
}

export interface FaceOpts {
  eyes: { l: V3; r: V3; rad: number }; iris: string; brow: string; skin: THREE.Color; lashLen: number
  /** the head surface in head space (signed distance), to plant brow hairs on */
  field: (x: number, y: number, z: number) => number
  sex: 'm' | 'f'; f: number
}

export class RealFace {
  readonly head = new THREE.Group()
  readonly center: THREE.Vector3
  readonly radius: number
  private eyes: THREE.Group[] = []; private lids: Lid[] = []; private lashes: Lashes[] = []; private brows: THREE.Mesh
  private morph: THREE.Mesh | null = null; private sm = 0; private jaw = 0; private pk = 0; private bw = 0
  private blushU: { value: number }
  /** how far the upper lids rest open: a man's sit a touch lower (a calmer, less startled look) */
  private rest = 1
  pucker = 0
  private own: THREE.Material[] = []

  constructor(o: FaceOpts, skin: SkinMat) {
    this.rest = o.sex === 'm' ? 0.86 : 1
    this.blushU = skin.userData.blush
    const f = o.f
    this.center = new THREE.Vector3(0, 0.05 * f, 0.01)
    this.radius = (o.sex === 'f' ? 0.0905 : 0.0935) * f
    const eye = eyeMat(o.iris), lashM = plain(o.brow, 0.7, { side: THREE.DoubleSide }), browM = plain(o.brow, 0.75, { side: THREE.DoubleSide })
    this.own.push(eye, lashM, browM)
    const lidCol = o.skin.clone().multiplyScalar(0.96).lerp(new THREE.Color('#b86a62'), 0.06), margin = o.skin.clone().lerp(new THREE.Color('#c47a74'), 0.35)
    for (const [k, c] of [[0, o.eyes.l], [1, o.eyes.r]] as const) {
      const s = k === 0 ? -1 : 1, g = new THREE.Group(); g.position.set(...c)
      // the eyeball: a sphere whose front carries the iris, with the cornea's bulge
      const geo = new THREE.SphereGeometry(o.eyes.rad, 32, 24), p = geo.attributes.position, uv = geo.attributes.uv
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i), rr = Math.hypot(x, y) / o.eyes.rad
        if (z > 0 && rr < 0.56) p.setZ(i, z + o.eyes.rad * 0.09 * (1 - (rr / 0.56) ** 2)) // corneal bulge
        uv.setXY(i, 0.5 + x / (2 * o.eyes.rad), 0.5 + y / (2 * o.eyes.rad))
      }
      geo.computeVertexNormals()
      const ball = new THREE.Mesh(geo, eye); g.add(ball)
      this.head.add(g); this.eyes.push(g)
      const hold = new THREE.Group(); hold.position.set(...c); this.head.add(hold)
      for (const up of [true, false]) {
        const lid = new Lid(s, up, o.eyes.rad, skin, lidCol, margin); hold.add(lid.mesh); this.lids.push(lid)
        const la = new Lashes(lid, up ? 34 : 16, (up ? o.lashLen : o.lashLen * 0.45) * f, lashM, 3 + k * 7 + (up ? 0 : 1)); hold.add(la.mesh); this.lashes.push(la)
      }
    }
    this.brows = new THREE.Mesh(browGeometry(o), browM); this.brows.castShadow = false
    this.head.add(this.brows)
    this.update(1, 0, 0, 0, 0.3, 0, 0, 0)
  }
  /** the sculpted head mesh carrying the expression morph targets */
  attach(head: THREE.Mesh) { this.morph = head }
  materials() { return this.own }

  /** open 0..1, arc (happy squint) 0..1, smile 0..1.1, mouth (open) 0..1, blush 0..1, gaze in radians, brow raise */
  update(open: number, arc: number, smile: number, mouth: number, blush: number, gx: number, gy: number, brow: number) {
    const q = Math.max(0, Math.min(1, arc)), o = Math.max(0, Math.min(1, open)) * this.rest * (1 - 0.25 * q) + Math.max(0, gy) * 0.12 * open
    this.lids.forEach((l) => l.update(Math.min(1, o), q)); this.lashes.forEach((l, i) => l.update(Math.min(1, o), q * (i % 2 ? 1 : 1)))
    this.eyes.forEach((e) => e.rotation.set(-gy, gx, 0))
    this.sm += (Math.max(0, Math.min(1.1, smile * 0.75 + q * 0.35)) - this.sm) * 0.35
    this.jaw += (Math.max(0, Math.min(1, mouth * 0.85)) - this.jaw) * 0.4
    this.pk += (this.pucker - this.pk) * 0.25
    this.bw += (Math.max(-0.2, Math.min(1, brow * 0.8 + q * 0.15)) - this.bw) * 0.3
    this.blushU.value = 0.22 + 0.6 * Math.max(0, Math.min(1, blush))
    const inf = this.morph?.morphTargetInfluences
    if (inf) { inf[0] = this.jaw; inf[1] = this.sm * (1 - this.pk); inf[2] = Math.max(0, this.bw); inf[3] = this.pk }
    this.brows.position.y = 0.0034 * Math.max(0, this.bw) * 0.8
  }
}

/** brow hairs: short tapered strands planted on the brow ridge, upright near the nose and combed out along the arch */
function browGeometry(o: FaceOpts): THREE.BufferGeometry {
  const r = rng(o.sex === 'f' ? 21 : 22), f = o.f, P: number[] = [], idx: number[] = []
  const e = 0.0005, grad = (x: number, y: number, z: number) => new THREE.Vector3(o.field(x + e, y, z) - o.field(x - e, y, z), o.field(x, y + e, z) - o.field(x, y - e, z), o.field(x, y, z + e) - o.field(x, y, z - e)).normalize()
  const onSkin = (p: THREE.Vector3) => { for (let i = 0; i < 4; i++) { const d = o.field(p.x, p.y, p.z); p.addScaledVector(grad(p.x, p.y, p.z), -d) } return p }
  const thick = o.sex === 'f' ? 0.0062 : 0.0082, n = o.sex === 'f' ? 260 : 320
  for (const s of [-1, 1]) for (let i = 0; i < n; i++) {
    const t = Math.pow(r(), 0.85), ax = 0.012 + t * 0.045                                    // medial to lateral
    const arch = 0.0445 + 0.0085 * Math.sin(Math.min(1, t / 0.68) * Math.PI / 2) - (t > 0.68 ? (t - 0.68) * 0.03 : 0)
    const h = thick * (1 - 0.65 * t) * (0.5 + 0.5 * Math.sin(Math.min(1, t * 6) * Math.PI / 2))
    const root = onSkin(new THREE.Vector3(s * ax * f, (arch + (r() - 0.5) * h) * f, 0.095 * f))
    const nrm = grad(root.x, root.y, root.z)
    root.addScaledVector(nrm, 0.0002)
    // hair direction: up near the nose, out along the brow beyond it
    const up = t < 0.2 ? 1 - t * 3 : 0.35 - t * 0.5, dir = new THREE.Vector3(s * (1 - Math.max(0, up)), up + (r() - 0.5) * 0.3, 0)
    dir.addScaledVector(nrm, -dir.dot(nrm)).normalize().addScaledVector(nrm, 0.08).normalize()
    const side = new THREE.Vector3().crossVectors(nrm, dir).normalize(), L = (0.0038 + r() * 0.0032) * f, w = 0.00028 * f
    const base = P.length / 3
    const a = root.clone(), b = root.clone().addScaledVector(dir, L * 0.5).addScaledVector(nrm, 0.0004), c = root.clone().addScaledVector(dir, L).addScaledVector(nrm, -0.0002)
    for (const [p, ww] of [[a, w], [b, w * 0.8], [c, w * 0.15]] as const) P.push(p.x - side.x * ww, p.y - side.y * ww, p.z - side.z * ww, p.x + side.x * ww, p.y + side.y * ww, p.z + side.z * ww)
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2, base + 2, base + 3, base + 4, base + 3, base + 5, base + 4)
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(idx); g.computeVertexNormals()
  return g
}
