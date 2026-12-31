// The creatures' bodies, built from capsules and spheres, and posed every frame from their AI state (ai.ts).
// Original designs: E-14 is an emaciated, too-tall grey figure with long hands and a hanging jaw; E-09 a cracked
// porcelain mannequin with no face, never seen moving (it holds one of five poses); E-22 a wet, spider-limbed thing
// that scuttles on all fours with a cluster of ember eyes.
import * as THREE from 'three'
import { WATCH_POSES, type Creature, type Crawler, type Stalker, type Watcher } from './ai'

type J = THREE.Object3D
const cap = (r: number, l: number, m: THREE.Material) => { const g = new THREE.CapsuleGeometry(r, l, 4, 8); g.translate(0, -l / 2 - r, 0); const o = new THREE.Mesh(g, m); o.castShadow = true; return o } // hangs down from its joint
const ball = (rx: number, ry: number, rz: number, m: THREE.Material) => { const o = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), m); o.scale.set(rx, ry, rz); o.castShadow = true; return o }
const joint = (x: number, y: number, z: number, ...kids: J[]) => { const o = new THREE.Group(); o.position.set(x, y, z); if (kids.length) o.add(...kids); return o }

abstract class View {
  readonly root = new THREE.Group()
  protected mats: THREE.Material[] = []
  abstract apply(c: Creature, dt: number, t: number): void
  /** the pulse: a cold blue sheen while it is slowed */
  protected chill(m: THREE.MeshStandardMaterial, c: Creature) { m.emissive.setRGB(0.05, 0.12, 0.3).multiplyScalar(Math.min(1, c.slow / 2)) }
  dispose() { this.root.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose() }); for (const m of this.mats) m.dispose() }
}

/** limbs of a humanoid: shoulder, elbow, hip and knee joints plus the spine, neck and head */
interface Body { hips: J; spine: J; neck: J; head: J; sh: [J, J]; el: [J, J]; hip: [J, J]; kn: [J, J]; jaw?: J }

function humanoid(o: { hip: number; torso: number; shW: number; hipW: number; upper: number; fore: number; thigh: number; shin: number; limbR: number; head: [number, number, number] }, skin: THREE.Material, extra: THREE.Material): Body {
  const r = o.limbR
  const hand = (s: number) => { const h = joint(0, -o.fore - r * 2, 0, ball(r * 1.3, r * 1.8, r * 0.7, skin)); for (let k = 0; k < 4; k++) { const f = cap(r * 0.32, o.fore * 0.32, skin); f.position.set((k - 1.5) * r * 0.55 * s, -r * 1.2, 0); f.rotation.z = (k - 1.5) * 0.06 * s; h.add(f) } return h }
  const arm = (s: number) => { const el = joint(0, -o.upper - r * 2, 0, cap(r * 0.9, o.fore, skin)); el.add(hand(s)); const sh = joint(s * o.shW, 0, 0, cap(r, o.upper, skin), el); return { sh, el } }
  const leg = (s: number) => { const kn = joint(0, -o.thigh - r * 2.4, 0, cap(r * 1.05, o.shin, skin)); const ft = ball(r * 1.2, r * 0.8, r * 3, skin); ft.position.set(0, -o.shin - r * 3, r * 1.8); kn.add(ft); const hip = joint(s * o.hipW, 0, 0, cap(r * 1.25, o.thigh, skin), kn); return { hip, kn } }
  const head = joint(0, 0.1 + o.head[1] * 0.7, 0.02, ball(...o.head, skin)), jaw = joint(0, -o.head[1] * 0.35, o.head[2] * 0.3, ball(o.head[0] * 0.7, o.head[1] * 0.45, o.head[2] * 0.6, skin))
  head.add(jaw)
  for (const s of [-1, 1]) { const e = ball(o.head[0] * 0.22, o.head[1] * 0.16, 0.02, extra); e.position.set(s * o.head[0] * 0.38, o.head[1] * 0.15, o.head[2] * 0.88); head.add(e) } // hollow sockets
  const neck = joint(0, o.torso + 0.04, 0, cap(r * 0.9, 0.1, skin), head); neck.children[0].rotation.x = Math.PI // the capsule hangs down from its joint: turned over, it rises to the head
  const chest = ball(o.shW * 0.95, o.torso * 0.42, o.shW * 0.5, skin); chest.position.y = o.torso * 0.62
  const belly = ball(o.hipW * 1.3, o.torso * 0.35, o.shW * 0.38, skin); belly.position.y = o.torso * 0.2
  const A = arm(-1), B = arm(1), C = leg(-1), D = leg(1)
  A.sh.position.y = B.sh.position.y = o.torso * 0.9
  const spine = joint(0, 0, 0, chest, belly, neck, A.sh, B.sh)
  const hips = joint(0, o.hip, 0, spine, C.hip, D.hip, ball(o.hipW * 1.6, 0.1, o.shW * 0.4, skin))
  return { hips, spine, neck, head, sh: [A.sh, B.sh], el: [A.el, B.el], hip: [C.hip, D.hip], kn: [C.kn, D.kn], jaw }
}

/* ------------------------------------------------------------------ E-14 ------------------------------------------------------------------ */

export class StalkerView extends View {
  private b: Body; private skin: THREE.MeshStandardMaterial; private twitch = 0; private tw = 0
  constructor(tex: THREE.Texture) {
    super()
    this.skin = new THREE.MeshStandardMaterial({ color: '#a39a8f', map: tex, roughness: 0.72, metalness: 0.02 })
    const hole = new THREE.MeshBasicMaterial({ color: '#050302' }), eye = new THREE.MeshBasicMaterial({ color: '#ff3b25' })
    this.mats.push(this.skin, hole, eye)
    this.b = humanoid({ hip: 1.28, torso: 0.78, shW: 0.21, hipW: 0.1, upper: 0.5, fore: 0.58, thigh: 0.52, shin: 0.56, limbR: 0.042, head: [0.12, 0.19, 0.14] }, this.skin, hole)
    for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 4), eye); e.position.set(s * 0.045, 0.03, 0.135); this.b.head.add(e) } // two embers deep in the sockets
    this.root.add(this.b.hips); this.root.visible = false
  }
  apply(c: Creature, dt: number, t: number) {
    const s = c as Stalker, b = this.b, run = s.state === 'chase' ? 1 : 0, v = Math.min(1, s.v / 2.2), p = s.phase * Math.PI * 2
    this.root.visible = s.shown; this.root.position.set(s.x, 0, s.z); this.root.rotation.y = s.yaw; this.chill(this.skin, s)
    const A = 0.42 + 0.25 * run, lean = 0.08 + 0.32 * run * v + (s.state === 'windup' ? 0.15 : 0)
    for (let i = 0; i < 2; i++) {
      const q = p + i * Math.PI
      b.hip[i].rotation.x = -Math.sin(q) * A * v - lean * 0.5
      b.kn[i].rotation.x = Math.max(0, Math.sin(q - 1.1)) * A * 1.6 * v + 0.05
      // arms: hanging and swaying, reaching ahead in a chase, one raised for the blow
      const reach = run * (0.9 + 0.15 * Math.sin(t * 7 + i))
      b.sh[i].rotation.x = Math.sin(q) * 0.25 * v - reach - (s.state === 'bash' ? 1.2 + Math.sin(s.st * 14 + i * 2) * 0.6 : 0)
      b.sh[i].rotation.z = (i ? -1 : 1) * (0.08 + 0.05 * Math.sin(t * 0.7 + i))
      b.el[i].rotation.x = -0.25 - 0.3 * run
    }
    if (s.atk > 0) { const k = s.atk; b.sh[1].rotation.x = -2.7 * Math.min(1, k * 1.4) + (k > 0.85 ? (k - 0.85) * 12 : 0); b.el[1].rotation.x = -0.9 * k }
    b.spine.rotation.x = lean; b.hips.position.y = 1.28 - Math.abs(Math.sin(p)) * 0.05 * v
    // a head that never sits still: slow tilts, and now and then a sharp twitch
    if ((this.tw -= dt) <= 0) { this.tw = 0.6 + Math.random() * 3.5; this.twitch = (Math.random() - 0.5) * 1.2 }
    this.twitch *= 1 - Math.min(1, dt * 6)
    b.neck.rotation.x = -lean * 0.8 + 0.15; b.head.rotation.z = 0.35 * Math.sin(t * 0.5) + this.twitch; b.head.rotation.y = s.look + this.twitch * 0.5
    if (b.jaw) b.jaw.rotation.x = 0.25 + (s.state === 'chase' || s.atk > 0 ? 0.35 + 0.15 * Math.sin(t * 9) : 0.1 * Math.sin(t * 1.3))
  }
}

/* ------------------------------------------------------------------ E-09 ------------------------------------------------------------------ */

type Pose = { spine: number; tilt: number; nod: number; sh: [number, number, number, number]; el: [number, number]; hip: [number, number]; kn: [number, number]; drop: number }
const POSES: Pose[] = [
  { spine: 0.1, tilt: 0.4, nod: 0.15, sh: [-1.45, 0.1, -1.3, -0.1], el: [-0.2, -0.3], hip: [0, 0], kn: [0, 0], drop: 0 }, // arms out toward you
  { spine: 0, tilt: 1.15, nod: 0, sh: [-2.6, 0.5, 0.1, -0.15], el: [-1.6, 0], hip: [0.05, -0.05], kn: [0, 0.1], drop: 0 }, // head snapped sideways, one arm over its face
  { spine: 0.75, tilt: -0.3, nod: -0.6, sh: [-1.6, 0.2, -0.3, -0.4], el: [-0.1, -0.4], hip: [-1.3, -0.4], kn: [2.0, 1.1], drop: 0.62 }, // crouched low, one hand reaching
  { spine: 0.35, tilt: 0.2, nod: -0.25, sh: [0.6, 0.2, -1.0, -0.1], el: [-0.3, -0.8], hip: [-0.7, 0.45], kn: [0.6, 0.15], drop: 0.12 }, // caught mid-lunge
  { spine: -0.05, tilt: 0, nod: 0.7, sh: [-2.9, 0.35, -2.9, -0.35], el: [-0.2, -0.2], hip: [0, 0], kn: [0, 0], drop: 0 }, // arms raised, head bowed
]
export class WatcherView extends View {
  private b: Body; private glaze: THREE.MeshStandardMaterial; private shown = -1
  constructor(tex: THREE.Texture) {
    super()
    this.glaze = new THREE.MeshStandardMaterial({ color: '#e7e1d6', map: tex, roughness: 0.22, metalness: 0 })
    const hole = new THREE.MeshBasicMaterial({ color: '#0a0806' }); this.mats.push(this.glaze, hole)
    this.b = humanoid({ hip: 0.95, torso: 0.62, shW: 0.2, hipW: 0.1, upper: 0.27, fore: 0.25, thigh: 0.38, shin: 0.38, limbR: 0.05, head: [0.105, 0.14, 0.12] }, this.glaze, hole)
    for (const j of [...this.b.sh, ...this.b.el, ...this.b.hip, ...this.b.kn]) j.add(ball(0.06, 0.06, 0.06, this.glaze)) // ball joints, like a mannequin
    this.root.add(this.b.hips); this.root.visible = false
  }
  apply(c: Creature) {
    const w = c as Watcher, b = this.b
    this.root.visible = w.shown; this.root.position.set(w.x, 0, w.z); this.root.rotation.y = w.yaw; this.chill(this.glaze, w)
    if (this.shown === w.pose) return
    this.shown = w.pose; const P = POSES[w.pose % WATCH_POSES]
    b.spine.rotation.x = P.spine; b.head.rotation.z = P.tilt; b.neck.rotation.x = P.nod
    b.sh[0].rotation.set(P.sh[0], 0, P.sh[1]); b.sh[1].rotation.set(P.sh[2], 0, P.sh[3]); b.el[0].rotation.x = P.el[0]; b.el[1].rotation.x = P.el[1]
    b.hip[0].rotation.x = P.hip[0]; b.hip[1].rotation.x = P.hip[1]; b.kn[0].rotation.x = P.kn[0]; b.kn[1].rotation.x = P.kn[1]; b.hips.position.y = 0.95 - P.drop
    if (b.jaw) b.jaw.visible = false
  }
}

/* ------------------------------------------------------------------ E-22 ------------------------------------------------------------------ */

export class CrawlerView extends View {
  private skin: THREE.MeshStandardMaterial; private body: J; private head: J; private legs: { root: J; up: J; lo: J; ph: number; side: number; front: boolean }[] = []
  constructor(tex: THREE.Texture) {
    super()
    this.skin = new THREE.MeshStandardMaterial({ color: '#3a302a', map: tex, roughness: 0.32, metalness: 0.05 })
    const eye = new THREE.MeshBasicMaterial({ color: '#ff4a22' }), mouth = new THREE.MeshBasicMaterial({ color: '#0a0303' }); this.mats.push(this.skin, eye, mouth)
    this.body = joint(0, 0.48, 0)
    const torso = ball(0.17, 0.12, 0.42, this.skin), ribs = ball(0.2, 0.14, 0.2, this.skin); ribs.position.z = 0.18
    const spineR = new THREE.Group(); for (let k = 0; k < 6; k++) { const v = ball(0.03, 0.03, 0.05, this.skin); v.position.set(0, 0.12, -0.3 + k * 0.11); spineR.add(v) }
    this.head = joint(0, 0.02, 0.5, ball(0.1, 0.09, 0.15, this.skin))
    const jaw = ball(0.08, 0.03, 0.1, mouth); jaw.position.set(0, -0.06, 0.06); this.head.add(jaw)
    for (let k = 0; k < 4; k++) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.013, 6, 4), eye); e.position.set((k % 2 ? 1 : -1) * (0.035 + (k >> 1) * 0.03), 0.04 - (k >> 1) * 0.02, 0.13); this.head.add(e) }
    this.body.add(torso, ribs, spineR, this.head)
    for (const front of [true, false]) for (const side of [-1, 1]) {
      const lo = joint(0, -0.5, 0, cap(0.028, 0.52, this.skin)), up = joint(0, 0, 0, cap(0.036, 0.46, this.skin), lo)
      const root = joint(side * 0.15, 0, front ? 0.22 : -0.28, up); this.body.add(root)
      this.legs.push({ root, up, lo, ph: (front ? 0 : Math.PI) + (side > 0 ? Math.PI : 0), side, front })
    }
    this.root.add(this.body); this.root.visible = false
  }
  apply(c: Creature, _dt: number, t: number) {
    const k = c as Crawler
    this.root.visible = k.shown; this.root.position.set(k.x, 0, k.z); this.root.rotation.y = k.yaw; this.chill(this.skin, k)
    const v = Math.min(1, k.v / 3), p = k.phase * Math.PI * 2
    for (const L of this.legs) {
      const q = p + L.ph, sw = Math.sin(q) * 0.45 * v, lift = Math.max(0, Math.cos(q)) * 0.35 * v
      // spider-like: the upper limb points up and out, the lower one bends down to the floor
      L.root.rotation.set(0, (L.front ? -0.5 : 0.5) * L.side + sw, 0)
      L.up.rotation.set(L.front ? -0.35 : 0.35, 0, L.side * (-2.1 - lift))
      L.lo.rotation.set(0, 0, L.side * (1.9 + lift * 0.6))
    }
    this.body.position.y = 0.48 + Math.abs(Math.sin(p * 2)) * 0.04 * v + Math.sin(t * 31) * 0.006
    this.body.rotation.z = Math.sin(p) * 0.08 * v
    this.head.rotation.set(Math.sin(t * 17) * 0.08 * (k.state === 'hunt' ? 1 : 0.2), Math.sin(t * 5.3) * 0.3, Math.sin(t * 23) * 0.15)
  }
}

/** a tall dark figure for the director's hallucinations: no AI, just there and then not */
export class Silhouette {
  readonly root = new THREE.Group(); private m = new THREE.MeshBasicMaterial({ color: '#020202' })
  constructor() {
    const b = humanoid({ hip: 1.2, torso: 0.75, shW: 0.2, hipW: 0.1, upper: 0.48, fore: 0.55, thigh: 0.5, shin: 0.52, limbR: 0.045, head: [0.11, 0.16, 0.13] }, this.m, this.m)
    b.head.rotation.z = 0.45; b.sh[0].rotation.z = 0.1; b.sh[1].rotation.z = -0.1
    this.root.add(b.hips); this.root.visible = false
    this.root.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = false })
  }
  dispose() { this.root.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose() }); this.m.dispose() }
}
