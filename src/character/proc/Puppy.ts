import * as THREE from 'three'
import { blushTex, irisTex } from './materials'
import { ellipsoid, limb, merge, place, rng, tintGeo } from './shapes'

/**
 * The puppy companion, built the same way as Pip and Prom: soft rounded shapes merged per material, colours painted on the
 * vertices root-to-tip (like their hair), eyes with the same iris texture and lids, blush quads, per-rig materials (the
 * partner's ghost fade edits them) and no files. It knows nothing about the brain: `apply(PuppyFrame)` poses it from a few
 * weights (sit, lie, sleep ...) plus speed and distance walked. Legs are two-bone IK on stride-matched foot placement.
 */
export interface PuppyConfig {
  coat: string; coatDeep: string; cream: string; ear: string; nose: string; iris: string; blush: string; tongue: string
  size: number            // overall scale; 1 is a small puppy
  fluff: number           // 0..1.5 amount of fur tufts
}
export const PUPPY: PuppyConfig = {
  coat: '#f4c690', coatDeep: '#e0a672', cream: '#fff7e8', ear: '#d99a6a', nose: '#4b302c', iris: '#2a1a12', blush: '#ffa7a4', tongue: '#f592a2',
  size: 0.7, fluff: 1,
}

/** geometry constants shared with the brain (where the paws are) */
export const DIM = { L1: 0.085, L2: 0.085, pawH: 0.032, stand: 0.2, span: 0.24, hipDrop: 0.022 }
export const LEGS = [
  { k: 'FL', x: 0.068, z: 0.118, front: true }, { k: 'FR', x: -0.068, z: 0.118, front: true },
  { k: 'BL', x: 0.074, z: -0.116, front: false }, { k: 'BR', x: -0.074, z: -0.116, front: false },
]
/** stride (m per cycle), stance fraction, foot lift and the phase of each leg (FL FR BL BR) for walk, trot and gallop */
export const GAITS = [
  { stride: 0.42, duty: 0.66, lift: 0.03, off: [0, 0.5, 0.75, 0.25] },
  { stride: 0.7, duty: 0.5, lift: 0.045, off: [0, 0.5, 0.5, 0] },
  { stride: 1.15, duty: 0.36, lift: 0.065, off: [0, 0.08, 0.5, 0.58] },
]

export interface PuppyFrame {
  dt: number; t: number; speed: number; moved: number; gh: number[]
  sit: number; lie: number; sleep: number; down: number; scratch: number; bow: number; alert: number; pet: number; happy: number
  pant: number; yip: number; carry: boolean; lookYaw: number; lookPitch: number
}

const clamp = THREE.MathUtils.clamp
const damp = (a: number, b: number, l: number, dt: number) => b + (a - b) * Math.exp(-l * dt)
const sm = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }
const lerp = THREE.MathUtils.lerp
const UP = new THREE.Vector3(0, 1, 0)
const c0 = new THREE.Color(), c1 = new THREE.Color(), c2 = new THREE.Color()

/** paint an ellipsoid-ish part: `bot` underneath fading into `top`, with a faint strand ripple so flat colour never shows */
export function fur(g: THREE.BufferGeometry, top: string, bot: string, lo = 0.3, hi = 0.75): THREE.BufferGeometry {
  g.computeBoundingBox(); const b = g.boundingBox!, h = b.max.y - b.min.y || 1
  c0.set(top); c1.set(bot)
  return tintGeo(g, (x, y, z) => c2.copy(c1).lerp(c0, sm(lo, hi, (y - b.min.y) / h)).multiplyScalar(0.97 + 0.05 * Math.sin(x * 83 + y * 61 + z * 71)))
}
/** one soft tuft pointing along `dir` from `at` (root inside the body), painted root -> tip */
export function tuft(at: THREE.Vector3, dir: THREE.Vector3, len: number, rad: number, from: string, to: string): THREE.BufferGeometry {
  const g = ellipsoid(rad, len / 2, rad * 0.7, 8); g.translate(0, len * 0.4, 0)
  c0.set(from); c1.set(to)
  tintGeo(g, (_x, y) => c2.copy(c0).lerp(c1, clamp(y / len, 0, 1)))
  const q = new THREE.Quaternion().setFromUnitVectors(UP, dir.clone().normalize())
  return g.applyMatrix4(new THREE.Matrix4().compose(at, q, new THREE.Vector3(1, 1, 1)))
}

interface Mats {
  fur: THREE.MeshStandardMaterial; eye: THREE.MeshStandardMaterial; lid: THREE.MeshStandardMaterial; nose: THREE.MeshStandardMaterial
  lip: THREE.MeshStandardMaterial; mouthIn: THREE.MeshStandardMaterial; tongue: THREE.MeshStandardMaterial; brow: THREE.MeshStandardMaterial; blush: THREE.MeshBasicMaterial
}
function makeMats(c: PuppyConfig): Mats {
  const std = (color: string, rough: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, ...extra })
  const warm = new THREE.Color(c.coat).multiplyScalar(0.09)
  const lid = std(c.coat, 0.85); lid.emissive = warm.clone()
  return {
    fur: std('#ffffff', 0.9, { vertexColors: true, emissive: warm }),
    eye: std('#ffffff', 0.16, { map: irisTex(c.iris), emissive: '#ffffff', emissiveIntensity: 0.28, emissiveMap: irisTex(c.iris) }),
    lid, nose: std(c.nose, 0.3), lip: std('#5a3a34', 0.5), mouthIn: std('#8a3a46', 0.6), tongue: std(c.tongue, 0.5), brow: std(c.coatDeep, 0.85),
    blush: new THREE.MeshBasicMaterial({ color: c.blush, map: blushTex(), transparent: true, opacity: 0.7, depthWrite: false }),
  }
}

export const J = (parent: THREE.Object3D, name: string, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.name = name; g.position.set(x, y, z); parent.add(g); return g }

export class Puppy {
  readonly root = new THREE.Group()
  readonly mouth = new THREE.Object3D()           // where a ball is held
  readonly cfg: PuppyConfig
  protected m: Mats
  protected j: Record<string, THREE.Group> = {}
  protected geos: THREE.BufferGeometry[] = []
  protected eyes: THREE.Group[] = []; protected lidUp: THREE.Mesh[] = []; protected lidDn: THREE.Mesh[] = []; protected brows: THREE.Mesh[] = []
  protected blushQ: THREE.Mesh[] = []; protected smile!: THREE.Mesh; protected tongue!: THREE.Mesh; protected mouthIn!: THREE.Mesh
  protected phase = 0; protected gait = 0; protected blinkT = 2.5; protected blink = 0; protected rearY = this.D.stand; protected frontY = this.D.stand
  protected lastY = 0; protected vy = 0; protected toe = [0, 0, 0, 0]
  protected ear = [{ a: 0, v: 0 }, { a: 0, v: 0 }]; protected twitch = [0, 0]; protected twitchT = 4; protected wagPh = 0
  protected flop = 0

  /** leg and body dimensions (a subclass with longer legs returns its own; a getter, so it works inside the constructor) */
  protected get D(): typeof DIM { return DIM }

  constructor(cfg: PuppyConfig = PUPPY) {
    this.cfg = cfg; this.m = makeMats(cfg)
    this.build()
    this.j.head.scale.setScalar(1.3)   // a big baby head
    this.root.scale.setScalar(cfg.size)
  }

  /* =================================================================== geometry =================================================================== */

  protected mesh(parent: THREE.Object3D, parts: THREE.BufferGeometry[], mat: THREE.Material = this.m.fur, shadow = true) {
    if (!parts.length) return
    const g = parts.length > 1 ? merge(parts) : parts[0]; this.geos.push(g)
    const me = new THREE.Mesh(g, mat); me.castShadow = shadow; me.receiveShadow = true; parent.add(me); return me
  }

  protected build() {
    const c = this.cfg, m = this.m, r = rng(7), F = c.fluff
    const body = J(this.root, 'body', 0, this.D.stand, 0)
    const pelvis = J(body, 'pelvis', 0, 0, -0.118), chest = J(body, 'chest', 0, 0, 0.118)
    const neck = J(chest, 'neck', 0, 0.045, 0.085), head = J(neck, 'head', 0, 0.035, 0.045)
    Object.assign(this.j, { body, pelvis, chest, neck, head })

    // ---- torso: a deep belly, a round rump and a barrel chest; underside cream, back golden
    this.mesh(body, [fur(ellipsoid(0.092, 0.092, 0.17, 22), c.coat, c.cream, 0.3, 0.7)])
    const rump = [fur(ellipsoid(0.1, 0.098, 0.105, 22), c.coat, c.cream, 0.2, 0.55)], chestG = [fur(ellipsoid(0.098, 0.1, 0.1, 22), c.coat, c.cream, 0.25, 0.6)]
    // a fluffy ruff around the chest, a cream bib and a coat of tufts over the back (fixed seed: both screens see the same pup)
    const n = (k: number) => Math.round(k * F)
    for (let i = 0; i < n(12); i++) {
      const a = (i / 12) * Math.PI * 2, nx = Math.sin(a), ny = Math.cos(a)
      chestG.push(tuft(new THREE.Vector3(nx * 0.09, ny * 0.09 - 0.01, 0.045), new THREE.Vector3(nx * 0.25, ny * 0.25 - 0.2, 0.9), 0.03 + r() * 0.01, 0.01, ny < -0.2 ? c.cream : c.coat, c.cream))
    }
    for (let i = 0; i < n(110); i++) {
      const u = r() * Math.PI * 2, v = 0.15 + r() * 1.05, nx = Math.sin(v) * Math.cos(u) * 0.95, ny = Math.cos(v), nz = Math.sin(v) * Math.sin(u)
      const into = i % 2 ? rump : chestG
      into.push(tuft(new THREE.Vector3(nx * 0.095, ny * 0.095 * 1.02, nz * 0.1), new THREE.Vector3(nx * 0.35, ny * 0.35, nz * 0.35 - 0.8), 0.036 + r() * 0.016, 0.009 + r() * 0.004, c.coat, i % 3 ? c.coat : c.coatDeep))
    }
    this.mesh(pelvis, rump); this.mesh(chest, chestG)

    // ---- tail: a three-part plume with a cream tip, tufts all round
    const tl = J(pelvis, 'tail1', 0, 0.045, -0.085), t2 = J(tl, 'tail2', 0, 0, -0.07), t3 = J(t2, 'tail3', 0, 0, -0.065)
    Object.assign(this.j, { tail1: tl, tail2: t2, tail3: t3 })
    for (const [tj, ry, rz, top, bot, len] of [[tl, 0.026, 0.05, c.coat, c.coat, 0.05], [t2, 0.03, 0.05, c.coat, c.coatDeep, 0.05], [t3, 0.034, 0.05, c.cream, c.cream, 0.05]] as [THREE.Group, number, number, string, string, number][]) {
      const parts = [fur(ellipsoid(ry, ry, rz, 14), top, bot, 0, 1)]
      for (let i = 0; i < n(9); i++) { const a = (i / 9) * Math.PI * 2 + r(), nx = Math.cos(a), ny = Math.sin(a); parts.push(tuft(new THREE.Vector3(nx * ry * 0.7, ny * ry * 0.7, rz * 0.2), new THREE.Vector3(nx * 0.8, ny * 0.8, -0.8), len, ry * 0.5, top, i % 2 ? c.cream : top)) }
      this.mesh(tj, parts, m.fur)
    }

    // ---- head: round skull, cheek fluff, a short pale muzzle, big wide eyes
    const C = new THREE.Vector3(0, 0.034, 0.03), rx = 0.094, ry = 0.084, rz = 0.088
    const skull = ellipsoid(1, 1, 1, 30), p = skull.attributes.position, v = new THREE.Vector3()
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const low = Math.max(0, -v.y); v.x *= 1 + 0.06 * Math.exp(-((v.y + 0.3) ** 2) / 0.06) * Math.max(0, v.z) - 0.08 * low * low; p.setXYZ(i, v.x * rx, v.y * ry, v.z * rz) }
    skull.computeVertexNormals(); place(skull, C.x, C.y, C.z)
    const hd = [fur(skull, c.coat, c.coat, 0, 1)]
    for (const s of [-1, 1]) {
      hd.push(fur(ellipsoid(0.04, 0.036, 0.04, 12), c.cream, c.cream), fur(ellipsoid(0.036, 0.03, 0.03, 12), c.cream, c.cream))
      place(hd[hd.length - 2], s * 0.066, C.y - 0.036, C.z + 0.04); place(hd[hd.length - 1], s * 0.052, C.y - 0.052, C.z + 0.058)
      for (let i = 0; i < n(4); i++) hd.push(tuft(new THREE.Vector3(s * 0.082, C.y - 0.03 - i * 0.012, C.z + 0.025), new THREE.Vector3(s * 1, -0.35, 0.25), 0.04, 0.013, c.coat, c.cream))
    }
    // a lighter blaze up the forehead, a few tufts for a cowlick
    const blaze = ellipsoid(0.022, 0.05, 0.03, 12); place(blaze, 0, C.y + 0.03, C.z + 0.062, -0.5); hd.push(fur(blaze, c.cream, c.cream))
    for (let i = 0; i < n(7); i++) hd.push(tuft(new THREE.Vector3((i - 3) * 0.012, C.y + 0.07, C.z + 0.01 - Math.abs(i - 3) * 0.004), new THREE.Vector3((i - 3) * 0.25, 1, -0.2), 0.035 + r() * 0.012, 0.013, c.coat, c.coatDeep))
    const muz = ellipsoid(0.044, 0.034, 0.038, 18); place(muz, 0, C.y - 0.034, C.z + 0.07); hd.push(fur(muz, c.cream, c.cream))
    this.mesh(head, hd, m.fur)
    const nose = new THREE.Mesh(ellipsoid(0.014, 0.01, 0.011, 12), m.nose); nose.position.set(0, C.y - 0.014, C.z + 0.104); head.add(nose)
    // eyes: the couple's eye (iris texture, upper and lower lid caps) but rounder and wider, plus brow dots and blush
    const er = 0.035, ey = C.y - 0.006, ez = C.z + 0.058
    for (const s of [-1, 1]) {
      const g = J(head, 'eye', s * 0.051, ey, ez)
      const ball = new THREE.Mesh(new THREE.SphereGeometry(er, 20, 14), m.eye); ball.rotation.y = -Math.PI / 2; g.add(ball)
      const up = new THREE.Mesh(new THREE.SphereGeometry(er * 1.06, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), m.lid)
      const dn = new THREE.Mesh(new THREE.SphereGeometry(er * 1.06, 18, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), m.lid)
      const hold = J(head, 'lids', s * 0.051, ey, ez); hold.add(up, dn)
      const lash = new THREE.Mesh(new THREE.TorusGeometry(er * 1.065, 0.0026, 6, 22, Math.PI), m.brow); lash.rotation.x = Math.PI / 2; up.add(lash)
      this.eyes.push(g); this.lidUp.push(up); this.lidDn.push(dn)
      const br = new THREE.Mesh(ellipsoid(0.012, 0.008, 0.008, 8), m.brow); br.position.set(s * 0.05, C.y + 0.05, C.z + 0.068); br.userData.y = br.position.y; head.add(br); this.brows.push(br)
      const bl = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.04), m.blush); bl.position.set(s * 0.072, C.y - 0.035, C.z + 0.05); bl.rotation.y = s * 0.7; head.add(bl); this.blushQ.push(bl)
    }
    // mouth: a small smile under the nose; a jaw that drops with the pink tongue and a dark mouth inside for panting
    this.smile = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.0024, 6, 16, Math.PI), m.lip); this.smile.position.set(0, C.y - 0.05, C.z + 0.103); this.smile.rotation.z = Math.PI; head.add(this.smile)
    const jaw = J(head, 'jaw', 0, C.y - 0.055, C.z + 0.03); this.j.jaw = jaw
    const jg = ellipsoid(0.03, 0.014, 0.043, 12); place(jg, 0, -0.004, 0.05)
    this.mesh(jaw, [fur(jg, c.cream, c.cream)], m.fur)
    this.mouthIn = new THREE.Mesh(ellipsoid(0.028, 0.012, 0.04, 12), m.mouthIn); this.mouthIn.position.set(0, 0.001, 0.062); this.mouthIn.visible = false; jaw.add(this.mouthIn)
    this.tongue = new THREE.Mesh(ellipsoid(0.016, 0.006, 0.03, 10), m.tongue); this.tongue.position.set(0, 0.004, 0.075); this.tongue.visible = false; jaw.add(this.tongue)
    this.mouth.position.set(0, C.y - 0.045, C.z + 0.095); head.add(this.mouth)

    // ---- ears: soft hanging flaps with fringes, hinged high on the skull
    for (const s of [1, -1]) {
      const e = J(head, s > 0 ? 'earL' : 'earR', s * 0.066, C.y + 0.056, C.z - 0.008)
      const flap = ellipsoid(0.036, 0.066, 0.017, 14); flap.translate(s * 0.006, -0.05, 0)
      const parts = [fur(flap, c.coatDeep, c.ear, 0, 1)]
      for (let i = 0; i < n(5); i++) parts.push(tuft(new THREE.Vector3(s * (0.006 + (i - 2) * 0.01), -0.09, 0), new THREE.Vector3((i - 2) * 0.25, -1, 0.1), 0.03, 0.01, c.ear, c.coatDeep))
      const inner = ellipsoid(0.02, 0.042, 0.004, 10); place(inner, s * 0.006, -0.05, 0.013); parts.push(fur(inner, '#f7b3b0', '#f7b3b0'))
      this.mesh(e, parts, m.fur); this.j[s > 0 ? 'earL' : 'earR'] = e
    }

    // ---- legs: chubby thigh, short furry lower leg with a cream sock, and a round paw with three toes
    for (const l of LEGS) {
      const up = J(this.root, l.k + '_up', l.x, this.D.stand - 0.03, l.z), low = J(up, l.k + '_low', 0, -this.D.L1, 0), paw = J(low, l.k + '_paw', 0, -this.D.L2, 0)
      Object.assign(this.j, { [l.k + '_up']: up, [l.k + '_low']: low, [l.k + '_paw']: paw })
      const th = l.front ? ellipsoid(0.037, 0.068, 0.046, 12) : ellipsoid(0.05, 0.075, 0.062, 14); th.translate(0, l.front ? -0.04 : -0.03, l.front ? 0 : -0.008)
      const ts = [fur(th, c.coat, c.coat, 0, 1)]
      if (!l.front) for (let i = 0; i < n(3); i++) ts.push(tuft(new THREE.Vector3(Math.sign(l.x) * 0.02, -0.01 - i * 0.012, -0.05), new THREE.Vector3(0, -0.2, -1), 0.04, 0.014, c.coat, c.cream))
      this.mesh(up, ts, m.fur)
      const lw = limb(this.D.L2 - 0.012, 0.024, 0.02, 10); lw.translate(0, 0.006, 0)
      this.mesh(low, [fur(lw, c.cream, c.cream, 0, 1)], m.fur)
      const pw = [fur(ellipsoid(0.034, 0.022, 0.044, 14), c.cream, c.cream, 0, 1)]; place(pw[0], 0, -0.01, 0.012)
      for (const tx of [-0.013, 0, 0.013]) { const t = ellipsoid(0.01, 0.009, 0.012, 8); place(t, tx, -0.017, 0.048 - Math.abs(tx) * 0.5); pw.push(fur(t, c.cream, c.cream, 0, 1)) }
      const bean = ellipsoid(0.013, 0.004, 0.015, 8); place(bean, 0, -0.032, 0.014); pw.push(fur(bean, '#f4a1a8', '#f4a1a8', 0, 1))
      for (const tx of [-0.014, 0.014]) { const b2 = ellipsoid(0.006, 0.004, 0.007, 6); place(b2, tx, -0.031, 0.04); pw.push(fur(b2, '#f4a1a8', '#f4a1a8', 0, 1)) }
      this.mesh(paw, pw, m.fur)
    }
    this.root.updateMatrixWorld(true)
  }

  /* =================================================================== animation =================================================================== */

  apply(f: PuppyFrame) {
    const { dt, t } = f, J = this.j, { sit, lie, sleep, down, bow, alert, pet, happy } = f
    const low = Math.max(sit, lie), still = f.speed < 0.25
    // ---- gait: stride-matched phase so planted paws never slide; three gaits, picked with hysteresis
    const s = f.speed, k0 = 1 / this.cfg.size, moved = f.moved * k0, gh = f.gh.map((x) => x * k0)
    this.gait = s > (this.gait === 0 ? 1.9 : 1.6) ? (s > (this.gait === 2 ? 3.4 : 3.8) ? 2 : 1) : 0
    const G = GAITS[this.gait]
    const stride = G.stride * (this.gait === 2 ? clamp(s / 4.5, 1, 1.7) : 1)   // a longer bound at a full sprint
    this.phase = (this.phase + moved / stride) % 1
    const moveW = sm(0.1, 0.45, s) * (1 - low), gal = this.gait === 2 ? moveW : 0
    const sw = Math.sin(this.phase * Math.PI * 2)

    // ---- body: rump and chest heights, a springy bob, a spine that flexes at a gallop, a happy hop when excited and standing
    const breath = Math.sin(t * (sleep > 0.4 ? 1.7 : 2.6)) * (0.0025 + lie * 0.003)
    const hop = Math.abs(Math.sin(t * 8.5)) * 0.016 * happy * (still ? 1 : 0) * (1 - low)
    const bob = Math.sin(this.phase * Math.PI * 4) * (this.gait === 0 ? 0.004 : 0.009) * moveW
    let rear = this.D.stand + bob + gal * sw * 0.03 + bow * 0.045 + hop, front = this.D.stand + bob - gal * sw * 0.03 - bow * 0.095 + hop
    rear = lerp(rear, 0.118, sit); front = lerp(front, 0.27, sit)
    rear = lerp(rear, 0.1, lie); front = lerp(front, 0.125 + breath * 2, lie)
    rear += (gh[2] + gh[3]) / 2 * 0.85; front += (gh[0] + gh[1]) / 2 * 0.85
    this.rearY = damp(this.rearY, rear, 22, dt); this.frontY = damp(this.frontY, front + breath, 22, dt)
    const yb = (this.rearY + this.frontY) / 2, pitch = -Math.atan2(this.frontY - this.rearY, this.D.span)
    this.vy = (yb - this.lastY) / Math.max(dt, 1e-3); this.lastY = yb
    J.body.position.set(0, yb, 0); J.body.rotation.set(pitch, 0, Math.sin(this.phase * Math.PI * 2) * 0.03 * moveW * (this.gait === 0 ? 1 : 0.4))
    J.body.scale.set(1 + breath * 2, 1 + breath * 5 + (pant(f) ? 0.01 * Math.sin(t * 13) : 0), 1)
    J.chest.rotation.x = gal * sw * 0.12 + bow * 0.12; J.pelvis.rotation.x = -gal * sw * 0.14 - 0.25 * sit - 0.1 * bow
    // a happy wag moves the whole rump
    const hap = clamp(happy, 0, 1), wf = 5 + hap * 7
    this.wagPh += dt * wf
    J.pelvis.rotation.y = Math.sin(this.wagPh) * 0.07 * hap * (1 - low * 0.7)

    // ---- legs
    LEGS.forEach((l, i) => {
      const hy = (l.front ? this.frontY : this.rearY) - this.D.hipDrop, hz = l.z
      let fz = l.z, fy = gh[i], fx = l.x * 1.05
      const u = (this.phase + G.off[i]) % 1, A = G.duty * stride / 2
      const gz = u < G.duty ? A * (1 - 2 * u / G.duty) : -A + 2 * A * ((u - G.duty) / (1 - G.duty))
      const gl = u >= G.duty ? G.lift * Math.sin(Math.PI * (u - G.duty) / (1 - G.duty)) : 0
      fz += gz * moveW; fy += gl * moveW; this.toe[i] = gl * moveW
      fz = lerp(fz, l.front ? l.z + 0.012 : -0.015, sit); fx = lerp(fx, l.front ? l.x : l.x * 1.3, sit)               // sit: hind paws forward under the belly
      fz = lerp(fz, l.front ? 0.27 : -0.02, lie); fx = lerp(fx, l.front ? l.x * 0.85 : l.x * 1.8, lie)                  // lie: front paws out like a sphinx
      if (l.front) fz += bow * 0.07
      if (i === 3 && f.scratch > 0.01) { const k = f.scratch; fz = lerp(fz, 0.1 + Math.sin(t * 20) * 0.02, k); fy = lerp(fy, 0.2 + Math.abs(Math.sin(t * 20)) * 0.03, k); fx = lerp(fx, -0.07, k) }
      this.leg(i, l, hy, hz, fx, fy + this.D.pawH, fz)
    })

    // ---- head: gaze, nods, curious tilts; the head cancels part of the body tilt so it stays level
    const pc = -pitch, lookY = clamp(f.lookYaw, -1.1, 1.1), lookP = clamp(f.lookPitch, -0.5, 0.6), sleepD = sleep * 0.4
    const curious = alert * Math.sin(t * 1.3) * 0.14, tilt = (alert * 0.2 + pet * 0.3) * Math.sin(t * 0.8) + Math.sin(this.phase * Math.PI * 4) * 0.03 * moveW
    J.neck.rotation.set(pc * 0.6 + down * 0.6 + lookP * 0.35 + lie * 0.45 + sleepD * 0.6 - alert * 0.12 - sit * 0.1 + gal * sw * 0.1, lookY * 0.45, curious)
    J.head.rotation.set(pc * 0.4 + down * 0.55 + lookP * 0.6 + sleepD * 0.7 + bow * 0.1 - alert * 0.05, lookY * 0.55 + Math.sin(t * 0.5) * 0.07 * (1 - down), tilt - 0.3 * f.scratch + Math.sin(t * 0.9) * 0.02)
    // jaw, tongue, smile
    const mouth = Math.max(pant(f) ? 0.14 + 0.08 * Math.sin(t * 13) : 0, f.yip * 0.3) * (1 - sleep) * (f.carry ? 0.2 : 1)
    J.jaw.rotation.x = mouth * 1.4
    const open = mouth > 0.06
    this.mouthIn.visible = open; this.tongue.visible = open
    this.tongue.scale.set(1, 1, 0.8 + mouth * 3); this.tongue.position.z = 0.07 + mouth * 0.12; this.tongue.position.y = 0.004 - mouth * 0.02
    this.smile.visible = !open; this.smile.scale.set(1 + hap * 0.4, 0.5 + hap * 0.9, 1)

    // ---- ears: springs driven by the body's bounce and the head's turn, so they flop and trail; raised when alert
    const run = sm(2.5, 5.5, s)
    this.twitchT -= dt; if (this.twitchT <= 0) { this.twitchT = 3 + Math.random() * 6; this.twitch[Math.random() < 0.5 ? 0 : 1] = 1 }
    ;[0, 1].forEach((i) => {
      const sp = this.ear[i], side = i === 0 ? 1 : -1
      this.twitch[i] = Math.max(0, this.twitch[i] - dt * 5)
      const drive = -this.vy * 1.5 + (lookY - this.flop) / Math.max(dt, 1e-3) * 0.01 * side
      sp.v += (-120 * sp.a - 9 * sp.v + drive * 60) * dt; sp.a = clamp(sp.a + sp.v * dt, -0.8, 0.8)
      const e = J[i === 0 ? 'earL' : 'earR']
      e.rotation.set(-0.5 * alert + 0.45 * run + 0.25 * pet + 0.2 * sleep + sp.a + this.twitch[i] * Math.sin(t * 40) * 0.15, 0, side * (0.5 - 0.22 * alert + 0.15 * pet + 0.2 * run))
    })
    this.flop = lookY

    // ---- tail: low and loose at rest, up and wagging when pleased, a plume at a run, still asleep
    const amp = (0.12 + hap * 0.6) * (1 - sleep * 0.8) * (1 - lie * 0.3)
    const lift = 0.2 + hap * 0.5 + run * 0.3 - lie * 0.25 - sleep * 0.2 + sit * 0.1
    ;(['tail1', 'tail2', 'tail3'] as const).forEach((n, i) => { J[n].rotation.set(lift * (i === 0 ? 1 : 0.35), Math.sin(this.wagPh - i * 0.7) * amp * (0.5 + 0.22 * (i + 1)), 0) })

    // ---- eyes: blink, shut asleep or petted (a happy ^ ^), bright and wide when alert
    this.blinkT -= dt; if (this.blinkT <= 0) { this.blinkT = 2.2 + Math.random() * 3.3; this.blink = 0.16 }
    this.blink = Math.max(0, this.blink - dt)
    const closed = Math.max(sleep, pet * 0.9, this.blink > 0 ? Math.sin((1 - this.blink / 0.16) * Math.PI) : 0, lie * 0.35 * (1 - alert))
    const squint = Math.max(pet * 0.8, hap * 0.25)
    const lidU = lerp(-1.42, 0.82, closed)
    this.lidUp.forEach((l) => { l.rotation.x = lidU - 0.3 * squint })
    this.lidDn.forEach((l) => { l.rotation.x = 1.5 - squint * 0.8 })
    const gx = clamp((f.lookYaw - lookY) * 1.2 + lookY * 0.2, -0.3, 0.3), gy = clamp(f.lookPitch * 0.4, -0.3, 0.3)
    this.eyes.forEach((e) => e.rotation.set(gy, gx, 0))
    this.brows.forEach((b) => { b.position.y = (b.userData.y as number) + 0.006 * alert + 0.003 * hap })
    ;(this.blushQ[0].material as THREE.MeshBasicMaterial).opacity = 0.3 + 0.5 * clamp(happy + pet, 0, 1)
    this.root.updateMatrixWorld(true)
  }

  /** two-bone IK for one leg in the vertical plane through the hip, then the joint angles (and a little splay sideways) */
  private leg(i: number, l: typeof LEGS[number], hy: number, hz: number, fx: number, fy: number, fz: number) {
    const J = this.j, up = J[l.k + '_up'], low = J[l.k + '_low'], paw = J[l.k + '_paw'], { L1, L2 } = this.D
    up.position.set(l.x, hy, hz)
    const dy = fy - hy, dz = fz - hz
    const D = clamp(Math.hypot(dy, dz), 0.04, L1 + L2 - 0.003), a = Math.atan2(-dz, -dy)
    const al = Math.acos(clamp((L1 * L1 + D * D - L2 * L2) / (2 * L1 * D), -1, 1)), ga = Math.acos(clamp((L2 * L2 + D * D - L1 * L1) / (2 * L2 * D), -1, 1))
    const sg = l.front ? 1 : -1, aT = a + sg * al, aS = a - sg * ga
    up.rotation.set(aT, 0, clamp((fx - l.x) / Math.max(D, 0.06), -0.9, 0.9))
    low.rotation.set(aS - aT, 0, 0)
    paw.rotation.set(-aS + (this.toe[i] > 0.015 ? 0.25 : 0), 0, 0)
  }

  dispose() {
    for (const g of this.geos) g.dispose()
    for (const mat of Object.values(this.m)) mat.dispose()
    this.root.traverse((o) => { const me = o as THREE.Mesh; if (me.isMesh && !this.geos.includes(me.geometry as THREE.BufferGeometry)) me.geometry.dispose() })
  }
}

const pant = (f: PuppyFrame) => f.pant > 0.5
