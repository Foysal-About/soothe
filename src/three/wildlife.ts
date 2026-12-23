// Rabbits, deer, ducks and three villagers. Like the sheep they move by the wall clock and fixed hashes, so both
// partners see the same animals in the same places with nothing sent. Only the fright at a person is local.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { PASTURE } from './landmarks'
import { LAKES, POND, height, slope, waterDepth, waterLevel } from './terrain'
import { inRidge } from './ridge'
import { VILLAGE, vWorld } from './village'

const hash = (a: number, b: number) => { const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return n - Math.floor(n) }
const sm = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t) }
const turn = (from: number, to: number, k: number) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * k

function blob(r: number, col: string, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) {
  const g = new THREE.SphereGeometry(r, 9, 7).toNonIndexed(), c = new THREE.Color(col), n = g.attributes.position.count, a = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); g.scale(sx, sy, sz); g.translate(x, y, z); return g
}
const part = (...g: THREE.BufferGeometry[]) => mergeGeometries(g)!
const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })

/** a dry, gentle spot at the k-th try for animal i, between two radii from the world centre; null if none */
function dry(i: number, lo: number, hi: number): { x: number; z: number } | null {
  for (let k = 0; k < 40; k++) {
    const a = hash(i + 1, k) * 6.283, d = lo + hash(k + 5, i) * (hi - lo), x = Math.cos(a) * d, z = Math.sin(a) * d
    if (waterDepth(x, z) < 0.01 && slope(x, z) < 0.3 && !inRidge(x, z) && Math.hypot(x - PASTURE.x, z - PASTURE.z) > PASTURE.r + 3) return { x, z }
  }
  return null
}

interface Walker { root: THREE.Group; body: THREE.Object3D; head: THREE.Object3D | null; home: { x: number; z: number }; off: number; shy: THREE.Vector2; dist: number; yaw: number; spec: Spec; seen: boolean; trust: number; friend: boolean; lie: number }
interface Spec { name: string; speed: number; leg: number; range: number; flee: number; hop: boolean }
const RABBIT: Spec = { name: 'rabbit', speed: 1.4, leg: 14, range: 9, flee: 6, hop: true }
const DEER: Spec = { name: 'deer', speed: 0.9, leg: 30, range: 14, flee: 12, hop: false }

function rabbit() {
  const g = new THREE.Group(), fur = '#b59a7c'
  const body = new THREE.Mesh(part(blob(0.17, fur, 0, 0.17, 0, 0.9, 0.85, 1.3), blob(0.07, '#f4ece0', 0, 0.2, -0.24)), mat)
  const head = new THREE.Group(); head.position.set(0, 0.28, 0.2)
  head.add(new THREE.Mesh(part(blob(0.1, fur, 0, 0, 0.03), blob(0.03, '#2a2220', 0.06, 0.03, 0.1), blob(0.03, '#2a2220', -0.06, 0.03, 0.1), blob(0.03, '#e9a4a4', 0, -0.02, 0.12), blob(0.035, fur, 0.04, 0.17, -0.02, 0.7, 2.6, 0.7), blob(0.035, fur, -0.04, 0.17, -0.02, 0.7, 2.6, 0.7)), mat))
  g.add(body, head); return { g, body, head }
}
function deer(doe: boolean) {
  const g = new THREE.Group(), fur = doe ? '#b9855a' : '#a8744a', pale = '#efe3cf'
  const spots = [[0.1, 0.95, 0.2], [-0.12, 0.98, -0.1], [0.14, 0.9, -0.3], [-0.08, 1.0, 0.35]].map(([x, y, z]) => blob(0.035, pale, x, y, z))
  const body = new THREE.Mesh(part(blob(0.3, fur, 0, 0.9, 0, 0.8, 0.75, 1.65), blob(0.12, pale, 0, 0.9, -0.5), ...spots), mat)
  const head = new THREE.Group(); head.position.set(0, 1.2, 0.5)
  const geo = [blob(0.09, fur, 0, 0.08, 0.02, 0.9, 2.2, 0.9), blob(0.11, fur, 0, 0.3, 0.1, 0.9, 0.95, 1.5), blob(0.03, '#201a18', 0, 0.28, 0.28), blob(0.04, fur, 0.1, 0.38, 0, 2, 0.6, 0.8), blob(0.04, fur, -0.1, 0.38, 0, 2, 0.6, 0.8)]
  if (!doe) geo.push(blob(0.025, '#e8dcc4', 0.06, 0.5, 0, 0.6, 3.6, 0.6), blob(0.025, '#e8dcc4', -0.06, 0.5, 0, 0.6, 3.6, 0.6))
  head.add(new THREE.Mesh(part(...geo), mat)); g.add(body, head)
  const legG = part(blob(0.04, '#5d3f2a', 0, -0.35, 0, 1, 8.5, 1))
  const legs = [[0.12, 0.4], [-0.12, 0.4], [0.12, -0.4], [-0.12, -0.4]].map(([x, z]) => { const l = new THREE.Group(); l.position.set(x, 0.7, z); l.add(new THREE.Mesh(legG, mat)); g.add(l); return l })
  return { g, body, head, legs }
}

export interface Villager { name: string; role: string; lines: string[] }
const FOLK: Villager[] = [
  { name: 'Old Wren', role: 'fisher', lines: ['Shh. The koi are shy today. Sit if you like.', 'Forty years at this pond and I still have not caught the moon one.', 'Fish bite best when you stop wanting them to.'] },
  { name: 'Pip the hiker', role: 'hiker', lines: ['Walking the whole meadow. No hurry at all.', 'I hear there are star shells hidden out there. Warm means close.', 'Ever seen deer at dusk? Walk slowly and they stay.'] },
  { name: 'Rosa', role: 'baker', lines: ['Fresh buns at dawn. You are early, or very late.', 'Everyone in Lindenbrook leaves the door open. Come back whenever.', 'Have you been out to the islands? Bring a friend, the swim is lovely.'] },
  { name: 'Tobi', role: 'child', lines: ['Race you round the well! No, wait, I always win.', 'I found a shell by the lake. It was still warm.', 'Is that your dog? Can he come to my birthday?'] },
  { name: 'Elder Hale', role: 'elder', lines: ['I planted these lindens when I was your age.', 'The village is small. The sky over it is not.', 'Sit by the well a moment. Listen.'] },
  { name: 'Marl', role: 'shepherd', lines: ['The sheep do as they please. I just keep them company.', 'The lamb thinks it is the boss of the flock.', 'A quiet day is a good day.'] },
]
export const VILLAGERS = FOLK

interface Npc { root: THREE.Group; head: THREE.Object3D; who: Villager; walk?: { pts: THREE.Vector2[]; len: number; yaw: number; dist: number; speed: number } }

function folk(cloak: string, hat: string, skin = '#f0c9a4') {
  const g = new THREE.Group()
  const body = new THREE.Mesh(part(blob(0.3, cloak, 0, 0.5, 0, 1, 1.6, 1), blob(0.1, '#6b4a30', 0.3, 0.55, 0.05, 0.6, 2.2, 0.6)), mat)
  const head = new THREE.Group(); head.position.set(0, 1.32, 0)
  head.add(new THREE.Mesh(part(blob(0.16, skin, 0, 0, 0), blob(0.02, '#2a2220', 0.06, 0.02, 0.14), blob(0.02, '#2a2220', -0.06, 0.02, 0.14), blob(0.07, '#e9a090', 0.09, -0.04, 0.13, 1, 0.6, 0.4), blob(0.07, '#e9a090', -0.09, -0.04, 0.13, 1, 0.6, 0.4), blob(0.22, hat, 0, 0.14, 0, 1, 0.22, 1), blob(0.13, hat, 0, 0.22, 0, 1, 0.9, 1)), mat))
  g.add(body, head); g.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true })
  return { g, head }
}

/**
 * How a person reads to an animal: 0 crouched or sitting still (inviting), 0.5 standing still, 1 walking, 2 running.
 * Running startles from further off, a slow walk lets you closer, and keeping low and still makes deer and rabbits curious.
 */
export type Mood = number
const fleeK = (m: Mood) => (m >= 2 ? 1.35 : m >= 1 ? 0.75 : m >= 0.5 ? 0.35 : 0)

/** small songbirds that peck about in a flock, burst up when someone comes close, wheel round and land again a little way off */
const FLOCKS = 6, PER = 7, BIRD_SLOT = 90
/** a foliage sphere birds can land on (the vegetation's canopy spheres) */
export interface Perch { x: number; y: number; z: number; r: number }
/** each flock is one species: a tint over the shared sparrow body (sparrow, bluebird, goldfinch, blackbird, robin, sparrow) */
const SPECIES = [[1, 1, 1], [0.55, 0.78, 1.6], [1.45, 1.25, 0.45], [0.38, 0.38, 0.44], [1.15, 0.8, 0.7], [0.95, 0.9, 0.82]]
class Birds {
  readonly group = new THREE.Group()
  /** where flocks may settle in the trees (set by the game from the vegetation) */
  perches: Perch[] = []
  private body: THREE.InstancedMesh; private wings: THREE.InstancedMesh
  private flocks = Array.from({ length: FLOCKS }, () => ({ from: new THREE.Vector2(), to: new THREE.Vector2(), off: new THREE.Vector2(), t: 1, slot: -1, at: new THREE.Vector2(), perch: null as Perch | null, was: null as Perch | null }))
  private m4 = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(); private v = new THREE.Vector3(); private s = new THREE.Vector3()
  onChirp?: (x: number, y: number, z: number, kind: number) => void
  private chirpT = 2
  constructor() {
    const n = FLOCKS * PER
    this.body = new THREE.InstancedMesh(part(blob(0.045, '#7a5a3e', 0, 0.05, 0, 0.9, 0.85, 1.4), blob(0.032, '#c96a3a', 0, 0.06, 0.05), blob(0.012, '#e9b23e', 0, 0.06, 0.085, 0.8, 0.6, 1.4), blob(0.02, '#5a4230', 0, 0.06, -0.075, 0.6, 0.3, 1.6)), mat, n)
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.06, 0.02, 0.13, 0.06 + 0.06, -0.01, 0, 0.06, -0.04, 0, 0.06, 0.02, -0.13, 0.06 + 0.06, -0.01, 0, 0.06, -0.04], 3)); wg.computeVertexNormals()
    this.wings = new THREE.InstancedMesh(wg, new THREE.MeshLambertMaterial({ color: '#ffffff', side: THREE.DoubleSide }), n)
    const c = new THREE.Color(), wc = new THREE.Color('#5f4632')
    for (let i = 0; i < n; i++) { const t = SPECIES[Math.floor(i / PER) % SPECIES.length]; this.body.setColorAt(i, c.setRGB(t[0], t[1], t[2])); this.wings.setColorAt(i, c.copy(wc).multiply(new THREE.Color(t[0], t[1], t[2]))) }
    this.body.frustumCulled = this.wings.frustumCulled = false; this.group.add(this.body, this.wings)
  }
  /** the flock's shared spot for a 90 s slot (the same on both screens): about half the time a treetop, else a patch of ground */
  private home(f: number, slot: number, out: THREE.Vector2): Perch | null {
    if (this.perches.length && hash(f * 3 + 1, slot) < 0.5) { const c = this.perches[Math.floor(hash(f + 11, slot * 7 + 3) * this.perches.length) % this.perches.length]; out.set(c.x, c.z); return c }
    const h = dry(700 + f * 131 + (slot % 997) * 7, 25, f >= 4 ? 330 : 220) ?? { x: f * 9, z: -f * 9 }; out.set(h.x, h.z); return null
  }
  /** the height a bird stands at: on the ground, or on top of the canopy it landed in */
  private base(P: Perch | null, x: number, z: number) {
    if (!P) return height(x, z)
    const d2 = (x - P.x) ** 2 + (z - P.z) ** 2, r = P.r * 0.95
    return P.y + Math.sqrt(Math.max(0, r * r - d2)) * 0.92
  }
  update(wall: number, dt: number, people: THREE.Vector3[], moods: Mood[], night: number) {
    this.group.visible = night < 0.6; if (!this.group.visible) return
    const slot = Math.floor(wall / BIRD_SLOT)
    this.flocks.forEach((F, f) => {
      if (F.slot < 0) { F.slot = slot; F.perch = this.home(f, slot, F.to); F.was = F.perch; F.from.copy(F.to) }
      if (slot !== F.slot) { F.slot = slot; F.from.copy(F.at); F.was = F.perch; F.perch = this.home(f, slot, F.to); F.off.set(0, 0); F.t = 0 } // the flock moves on together
      const cx = F.to.x + F.off.x, cz = F.to.y + F.off.y
      if (F.t >= 1) people.forEach((p, i) => { // startled: off they go, landing on the ground 10 to 16 m away from whoever it was (birds up a tree mind less)
        const m = moods[i] ?? 1, d = Math.hypot(p.x - cx, p.z - cz), r = F.perch ? (m >= 2 ? 7 : m >= 1 ? 2.5 : 0) : m >= 2 ? 9 : m >= 1 ? 5 : 2.2
        if (d < r && F.t >= 1) {
          F.from.set(cx, cz); F.was = F.perch; F.perch = null
          const a = Math.atan2(cz - p.z, cx - p.x) + (hash(f, wall) - 0.5) * 1.2, k = 10 + hash(wall, f) * 6; F.off.set(cx + Math.cos(a) * k - F.to.x, cz + Math.sin(a) * k - F.to.y)
          if (waterDepth(F.to.x + F.off.x, F.to.y + F.off.y) > 0) F.off.set(0, 0)
          F.t = 0
        }
      })
      F.t = Math.min(1, F.t + dt / 4.5)
      const tx = F.to.x + F.off.x, tz = F.to.y + F.off.y, e = sm(F.t)
      F.at.set(F.from.x + (tx - F.from.x) * e, F.from.y + (tz - F.from.y) * e)
      const flying = F.t < 1, lift = Math.sin(Math.PI * F.t) * 6
      const spread = F.perch && !flying ? Math.min(1, F.perch.r / 2.4) : 1
      for (let b = 0; b < PER; b++) {
        const i = f * PER + b, ox = (hash(i, 1) - 0.5) * 3 * spread, oz = (hash(i, 2) - 0.5) * 3 * spread, wob = flying ? 1.4 : 0
        const x = F.at.x + ox * (flying ? 0.6 : 1) + Math.sin(wall * 2.3 + i) * wob, z = F.at.y + oz * (flying ? 0.6 : 1) + Math.cos(wall * 2.1 + i) * wob
        const hop = flying ? 0 : Math.max(0, Math.sin(wall * 5 + i * 1.7)) ** 8 * 0.08 // little hops while pecking
        const y0 = flying ? this.base(F.was, F.from.x + ox, F.from.y + oz) * (1 - e) + this.base(F.perch, tx + ox, tz + oz) * e : this.base(F.perch, x, z)
        const y = y0 + lift * (0.8 + 0.4 * hash(i, 3)) + hop
        const yaw = flying ? Math.atan2(tx - F.from.x, tz - F.from.y) + Math.sin(wall * 2 + i) * 0.4 : hash(i, Math.floor(wall / 2.5)) * 6.28
        const peck = flying || F.perch ? 0 : Math.max(0, Math.sin(wall * 3.3 + i * 2.1)) ** 6 * 0.6
        this.m4.compose(this.v.set(x, y, z), this.q.setFromEuler(this.e.set(peck, yaw, 0)), this.s.setScalar(1)); this.body.setMatrixAt(i, this.m4)
        const flap = flying ? Math.sin(wall * 38 + i) : -0.7 // folded when settled
        this.m4.compose(this.v, this.q, this.s.set(1, flap, 1)); this.wings.setMatrixAt(i, this.m4)
      }
    })
    this.body.instanceMatrix.needsUpdate = this.wings.instanceMatrix.needsUpdate = true
    // song: now and then a settled flock near someone sings
    if ((this.chirpT -= dt) <= 0) {
      this.chirpT = 1.2 + Math.random() * 2.6
      const p = people[0], F = p && this.flocks.find((q) => q.t >= 1 && Math.hypot(q.at.x - p.x, q.at.y - p.z) < 40)
      if (F) { const f = this.flocks.indexOf(F); this.onChirp?.(F.at.x, this.base(F.perch, F.at.x, F.at.y), F.at.y, f % 3) }
    }
  }
}

/** squirrels: each lives round one big tree, forages on the ground, scampers up the trunk, sits on a branch and comes down
 *  again, all from the wall clock (the same on both screens); a person running close sends it up its tree at once (locally) */
class Squirrels {
  readonly group = new THREE.Group()
  private list: { root: THREE.Group; tail: THREE.Object3D; tree: Perch & { tr: number }; i: number; scare: number }[] = []
  setTrees(trees: (Perch & { tr: number })[]) {
    if (this.list.length || !trees.length) return
    const fur = '#9a5a32', geo = part(blob(0.08, fur, 0, 0.09, 0, 0.8, 0.8, 1.3), blob(0.055, fur, 0, 0.14, 0.1), blob(0.012, '#1d1612', 0.03, 0.16, 0.14), blob(0.012, '#1d1612', -0.03, 0.16, 0.14), blob(0.015, fur, 0.025, 0.2, 0.09, 0.6, 1.5, 0.6), blob(0.015, fur, -0.025, 0.2, 0.09, 0.6, 1.5, 0.6), blob(0.04, '#e8d8c0', 0, 0.08, 0.06, 0.9, 0.9, 0.9))
    const tailG = part(blob(0.06, '#a8683c', 0, 0.12, -0.02, 0.8, 1.9, 0.9))
    for (let i = 0; i < Math.min(8, trees.length); i++) {
      const tree = trees[Math.floor(hash(i, 501) * trees.length) % trees.length], root = new THREE.Group()
      root.add(new THREE.Mesh(geo, mat)); const tail = new THREE.Mesh(tailG, mat); tail.position.set(0, 0.06, -0.1); root.add(tail)
      this.group.add(root); this.list.push({ root, tail, tree, i, scare: 0 })
    }
  }
  update(wall: number, dt: number, people: THREE.Vector3[], moods: Mood[], night: number) {
    this.group.visible = night < 0.6; if (!this.group.visible) return
    for (const S of this.list) {
      const T = S.tree, P = 24, k = Math.floor(wall / P + S.i * 0.37), f = wall / P + S.i * 0.37 - k // a 24 s cycle: forage, run in, climb, sit, climb down
      const g = height(T.x, T.z), top = Math.max(1.5, T.y - T.r * 0.7 - g)
      if (people.some((p, j) => (moods[j] ?? 1) >= 1 && Math.hypot(p.x - T.x, p.z - T.z) < ((moods[j] ?? 1) >= 2 ? 9 : 4))) S.scare = Math.min(1, S.scare + dt * 2.5); else S.scare = Math.max(0, S.scare - dt * 0.15)
      const a = hash(k, S.i + 9) * 6.28, far = 1.6 + hash(S.i, k) * 3.5, fx = T.x + Math.cos(a) * far, fz = T.z + Math.sin(a) * far
      const tr = T.tr + 0.12, side = a + Math.PI / 2, tx = T.x + Math.cos(a) * tr, tz = T.z + Math.sin(a) * tr
      let x = fx, z = fz, y = height(fx, fz), yaw = hash(S.i, Math.floor(wall * 0.6)) * 6.28, pitch = 0, climb = 0
      if (f < 0.4 && S.scare < 0.5) { const hop = Math.max(0, Math.sin(wall * 9 + S.i)) ** 4 * 0.06; y += hop; if (hash(S.i, Math.floor(wall)) > 0.6) { S.tail.rotation.x = Math.sin(wall * 6) * 0.3 } }
      else { // to the trunk and up it (scared: straight up)
        const up = S.scare >= 0.5 ? 1 : f < 0.48 ? 0 : f < 0.58 ? (f - 0.48) / 0.1 : f < 0.85 ? 1 : 1 - (f - 0.85) / 0.15
        const run = S.scare >= 0.5 ? 1 : sm((f - 0.4) / 0.08)
        x = fx + (tx - fx) * run; z = fz + (tz - fz) * run; climb = up
        y = height(x, z) + up * top; yaw = run < 1 ? Math.atan2(tx - fx, tz - fz) : side
        pitch = up > 0 && up < 1 ? -Math.PI / 2 * (f < 0.85 || S.scare >= 0.5 ? 1 : -1) : 0
      }
      S.root.position.set(x, y, z); S.root.rotation.set(pitch, yaw, 0, 'YXZ'); S.root.visible = climb < 1 || top < 6
      S.tail.rotation.z = Math.sin(wall * 2 + S.i) * 0.15
    }
  }
}

/** now and then a fish leaps in the pond or a lake: picked by the wall clock, so both screens see the same leap */
class Leaps {
  readonly fish: THREE.Mesh
  private last = -1
  onSplash?: (x: number, z: number, s: number) => void
  constructor() {
    this.fish = new THREE.Mesh(part(blob(0.09, '#d98a3a', 0, 0, 0, 0.7, 0.8, 1.8), blob(0.06, '#f2c27a', 0, 0, -0.2, 0.25, 0.9, 0.6)), mat)
    this.fish.visible = false
  }
  update(wall: number, people: THREE.Vector3[]) {
    const P = 7, k = Math.floor(wall / P), f = (wall - k * P) / 0.9
    if (hash(k, 77) > 0.55) { this.fish.visible = false; return }
    const bodies = [{ x: POND.x, z: POND.z, r: POND.r * 0.75 }, ...LAKES.map((L) => ({ x: L.x, z: L.z, r: L.r * 0.8 }))], B = bodies[Math.floor(hash(k, 78) * bodies.length) % bodies.length]
    const a = hash(k, 79) * 6.28, d = Math.sqrt(hash(k, 80)) * B.r, x0 = B.x + Math.cos(a) * d, z0 = B.z + Math.sin(a) * d, dir = hash(k, 81) * 6.28
    if (waterDepth(x0, z0) < 0.5 || !people.some((p) => Math.hypot(p.x - x0, p.z - z0) < 70)) { this.fish.visible = false; return }
    const wl = waterLevel(x0, z0)
    if (f > 1) { this.fish.visible = false; if (this.last === k) { this.last = -2 - k; this.onSplash?.(x0 + Math.sin(dir) * 1.1, z0 + Math.cos(dir) * 1.1, 0.9) } return }
    if (this.last !== k && this.last !== -2 - k) { this.last = k; this.onSplash?.(x0, z0, 0.6) }
    this.fish.visible = true
    this.fish.position.set(x0 + Math.sin(dir) * 1.1 * f, wl + Math.sin(Math.PI * f) * 0.7, z0 + Math.cos(dir) * 1.1 * f)
    this.fish.rotation.set(-Math.cos(Math.PI * f) * 1.1, dir, Math.sin(f * 20) * 0.15)
  }
}

export class Wildlife {
  readonly group = new THREE.Group()
  private walkers: Walker[] = []
  private legsOf = new Map<Walker, THREE.Group[]>()
  private ducks: { root: THREE.Group; ph: number; r: number; w: number }[] = []
  private npcs: Npc[] = []
  onSeen?: (species: string) => void
  /** a deer or rabbit came all the way to you while you kept low and still */
  onFriend?: (species: string, at: THREE.Vector3) => void
  private birds = new Birds(); private leaps = new Leaps(); private squirrels = new Squirrels()
  /** the treetops birds may land in, and the big trees squirrels live round (the game hands over the vegetation's canopies) */
  setTrees(canopies: Perch[], trunks: { x: number; z: number; r: number }[]) {
    this.birds.perches = canopies.filter((c, i) => i % 3 === 0 && c.r > 1.1 && Math.hypot(c.x, c.z) < 300)
    const big = trunks.map((t) => { const c = canopies.find((q) => Math.abs(q.x - t.x) < 0.01 && Math.abs(q.z - t.z) < 0.01); return c ? { ...c, tr: t.r } : null }).filter((c): c is Perch & { tr: number } => !!c && Math.hypot(c.x, c.z) < 120)
    this.squirrels.setTrees(big)
  }
  /** a flock sang (x, y, z, voice 0..2) */
  set onChirp(f: ((x: number, y: number, z: number, k: number) => void) | undefined) { this.birds.onChirp = f }
  /** a fish leapt: ripple the water there */
  set onSplash(f: ((x: number, z: number, s: number) => void) | undefined) { this.leaps.onSplash = f }

  constructor() {
    for (let i = 0; i < 9; i++) { const h = dry(i, 35, 230); if (!h) continue; const { g, body, head } = rabbit(); this.add({ root: g, body, head, home: h, off: hash(i, 2) * 14, shy: new THREE.Vector2(), dist: 0, yaw: hash(i, 4) * 6.28, spec: RABBIT, seen: false, trust: 0, friend: false, lie: 0 }) }
    for (let i = 0; i < 6; i++) { const h = dry(100 + i, 90, 260); if (!h) continue; const { g, body, head, legs } = deer(i % 2 === 0); const w: Walker = { root: g, body, head, home: h, off: hash(i, 6) * 30, shy: new THREE.Vector2(), dist: 0, yaw: hash(i, 8) * 6.28, spec: DEER, seen: false, trust: 0, friend: false, lie: 0 }; this.add(w); this.legsOf.set(w, legs); if (i === 5) g.scale.setScalar(0.62) }
    // ducks: a small flock paddles round the pond
    const duckG = part(blob(0.13, '#f1e9d6', 0, 0.08, 0, 0.9, 0.7, 1.4), blob(0.07, '#2f7a5a', 0, 0.22, 0.14), blob(0.03, '#f0a030', 0, 0.21, 0.22, 1, 0.6, 1.4), blob(0.07, '#f1e9d6', 0, 0.12, -0.17, 0.7, 0.8, 1))
    for (let i = 0; i < 5; i++) { const root = new THREE.Group(); root.add(new THREE.Mesh(duckG, mat)); root.traverse((o) => { o.castShadow = true }); this.ducks.push({ root, ph: hash(i, 9) * 6.28, r: 4 + hash(i, 10) * (POND.r - 7), w: (0.05 + hash(i, 11) * 0.05) * (i % 2 ? 1 : -1) }); this.group.add(root) }
    this.setupFolk()
    this.group.add(this.birds.group, this.leaps.fish, this.squirrels.group)
  }

  private add(w: Walker) { this.walkers.push(w); this.group.add(w.root) }

  private setupFolk() {
    // Old Wren sits on the pond shore facing the water
    { const a = 2.6, cx = POND.x, cz = POND.z; let r = POND.r + 12; while (r > 2 && waterDepth(cx + Math.cos(a) * r, cz + Math.sin(a) * r) < 0.2) r -= 0.5
      r += 1.6; const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r
      const { g, head } = folk('#7a9a8a', '#c9a24a'); g.scale.y = 0.8; g.position.set(x, height(x, z), z); g.rotation.y = Math.atan2(cx - x, cz - z)
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.02, 2, 5), new THREE.MeshLambertMaterial({ color: '#7b5a3a' })); rod.position.set(0.3, 1.2, 0.8); rod.rotation.x = 1.0; g.add(rod)
      this.group.add(g); this.npcs.push({ root: g, head, who: FOLK[0] }) }
    // Marl stands by the pasture with his flock
    { const x = PASTURE.x + PASTURE.r * 0.5, z = PASTURE.z; const { g, head } = folk('#a86f4a', '#d8c9a0'); g.position.set(x, height(x, z), z); g.rotation.y = 2.4
      const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 1.7, 5), new THREE.MeshLambertMaterial({ color: '#6f4f31' })); staff.position.set(0.34, 0.85, 0.05); g.add(staff)
      this.group.add(g); this.npcs.push({ root: g, head, who: FOLK[5] }) }
    // the village: Rosa at her stall, Tobi running round the well, Elder Hale beside it
    { const p = vWorld(-3.6, 3.1), { g, head } = folk('#e8d8c0', '#f4ecdc'); g.position.set(p.x, height(p.x, p.z), p.z); g.rotation.y = VILLAGE.yaw + 0.3 + Math.PI; this.group.add(g); this.npcs.push({ root: g, head, who: FOLK[2] }) }
    { const p = vWorld(2.8, -1.6), { g, head } = folk('#7d8aa8', '#e8e2d0'); g.position.set(p.x, height(p.x, p.z), p.z); g.rotation.y = VILLAGE.yaw + 2.6; this.group.add(g); this.npcs.push({ root: g, head, who: FOLK[4] }) }
    { const pts = Array.from({ length: 10 }, (_, k) => { const a = (k / 10) * 6.283, p = vWorld(Math.sin(a) * 5, Math.cos(a) * 5); return new THREE.Vector2(p.x, p.z) })
      let len = 0; for (let k = 0; k < pts.length; k++) len += pts[k].distanceTo(pts[(k + 1) % pts.length])
      const { g, head } = folk('#e8b84a', '#c0504a'); g.scale.setScalar(0.7); this.group.add(g); this.npcs.push({ root: g, head, who: FOLK[3], walk: { pts, len, yaw: 0, dist: 0, speed: 1.5 } }) }
    // Pip walks a loop of dry waypoints round the meadow
    { const pts: THREE.Vector2[] = []
      for (let k = 0; k < 14; k++) { const a = (k / 14) * 6.283; for (let r = 62; r > 20; r -= 3) { const x = Math.cos(a) * r + Math.sin(a * 2) * 6, z = Math.sin(a) * r; if (waterDepth(x, z) < 0.01 && slope(x, z) < 0.35 && !inRidge(x, z)) { pts.push(new THREE.Vector2(x, z)); break } } }
      let len = 0; for (let k = 0; k < pts.length; k++) len += pts[k].distanceTo(pts[(k + 1) % pts.length])
      const { g, head } = folk('#c97b5a', '#4f7a55'); this.group.add(g)
      this.npcs.push({ root: g, head, who: FOLK[1], walk: { pts, len, yaw: 0, dist: 0, speed: 0.9 } }) }
  }

  private spot(i: number, k: number, w: Walker) {
    const a = hash(i + 1, k) * 6.283, d = Math.sqrt(hash(k, i + 2)) * w.spec.range
    const x = w.home.x + Math.cos(a) * d, z = w.home.z + Math.sin(a) * d
    return waterDepth(x, z) < 0.01 && !inRidge(x, z) ? { x, z } : { x: w.home.x, z: w.home.z }
  }

  /** wall: shared seconds. people: players' positions, moods: how each one moves (see Mood). night 0..1: rabbits go to ground, deer lie down. */
  update(wall: number, dt: number, people: THREE.Vector3[], night: number, moods: Mood[] = []) {
    const hidden = night > 0.6
    this.birds.update(wall, dt, people, moods, night); this.leaps.update(wall, people); this.squirrels.update(wall, dt, people, moods, night)
    this.walkers.forEach((w, i) => {
      w.lie += ((hidden ? 1 : 0) - w.lie) * (1 - Math.exp(-dt * 1.2))
      if (w.spec.hop) { w.root.visible = !hidden; if (hidden) return }
      if (w.lie > 0.02) { // deer settle down where they are for the night: legs folded, head low
        const legs = this.legsOf.get(w)!, k = w.lie
        w.root.position.y = height(w.root.position.x, w.root.position.z) - 0.52 * k * w.root.scale.y
        legs.forEach((l) => { l.rotation.x = 1.45 * k * (l.position.z > 0 ? -1 : 1) })
        if (w.head) w.head.rotation.x = 0.55 * k + Math.sin(wall * 0.4 + i) * 0.05
        if (hidden) return
      }
      const { spec } = w, T = wall + w.off, k = Math.floor(T / spec.leg), f = T - k * spec.leg
      const A = this.spot(i, k - 1, w), B = this.spot(i, k, w), len = Math.hypot(B.x - A.x, B.z - A.z)
      const wait = hash(i, k + 0.3) * (spec.hop ? 6 : 12), walkT = len / spec.speed, e = sm((f - wait) / walkT), walking = f > wait && f < wait + walkT
      let x = A.x + (B.x - A.x) * e, z = A.z + (B.z - A.z) * e
      let scared = 0, curious = false
      people.forEach((p, pi) => { // bolt from whoever comes on fast; come closer to someone low and still; the fright fades slowly
        const dx = x + w.shy.x - p.x, dz = z + w.shy.y - p.z, d = Math.hypot(dx, dz), m = moods[pi] ?? 1, R = spec.flee * fleeK(m)
        if (d < R && d > 1e-3) { const push = (R - d) * 2.6 * dt; w.shy.x += (dx / d) * push; w.shy.y += (dz / d) * push; scared = 1; w.trust = 0 }
        else if (m === 0 && d < 11) { // curious: a slow approach, stopping an arm's length away
          w.trust = Math.min(1, w.trust + dt / 4); const pull = Math.max(0, Math.min(d - 1.1, 0.55 * dt * w.trust)); w.shy.x -= (dx / d) * pull; w.shy.y -= (dz / d) * pull; curious = true
          if (d < 1.8 && !w.friend && w.trust > 0.6) { w.friend = true; this.onFriend?.(spec.name, w.root.position) }
        }
        if (d < 14 && !w.seen) { w.seen = true; this.onSeen?.(spec.name) }
      })
      if (!curious && !scared) w.trust = Math.max(0, w.trust - dt / 8)
      w.shy.multiplyScalar(Math.exp(-dt * (curious ? 0 : 0.25))); if (w.shy.length() > 14) w.shy.setLength(14)
      x += w.shy.x; z += w.shy.y
      const px = w.root.position.x, pz = w.root.position.z, moved = Math.hypot(x - px, z - pz)
      const ok = waterDepth(x, z) < 0.05 // never flee into the water
      if (!ok) { x = px; z = pz; w.shy.multiplyScalar(0.5) }
      if (moved > 0.002 && moved < 2) { w.dist += moved; w.yaw = turn(w.yaw, Math.atan2(x - px, z - pz), 1 - Math.exp(-dt * 6)) }
      w.root.position.set(x, height(x, z) - 0.52 * w.lie * w.root.scale.y, z); w.root.rotation.y = w.yaw // still rising in the morning
      const go = Math.min(1, moved / Math.max(dt, 1e-4) / (spec.speed * (scared ? 3 : 1)))
      if (spec.hop) {
        const hop = Math.abs(Math.sin(w.dist * 4.2)) * (scared ? 0.3 : 0.14) * go
        w.root.position.y += hop; w.body.rotation.x = Math.cos(w.dist * 4.2) * 0.25 * go
        const idle = !walking && !scared && hash(i, Math.floor(T / 3)) > 0.5 // nose twitch and sit up
        if (w.head) w.head.rotation.x += ((idle ? -0.35 + Math.sin(wall * 14 + i) * 0.04 : 0.1) - w.head.rotation.x) * (1 - Math.exp(-dt * 6))
      } else {
        const legs = this.legsOf.get(w)!, ph = w.dist * 3.2
        legs.forEach((l, j) => { l.rotation.x = Math.sin(ph + (j === 0 || j === 3 ? 0 : Math.PI)) * 0.5 * go })
        const graze = !walking && !scared && hash(i, Math.floor(T / 9)) > 0.35
        if (w.head) w.head.rotation.x += ((graze ? 0.9 : -0.05) - w.head.rotation.x) * (1 - Math.exp(-dt * 2))
      }
    })
    // ducks glide round the pond
    this.ducks.forEach((d) => {
      const a = d.ph + wall * d.w, x = POND.x + Math.cos(a) * d.r, z = POND.z + Math.sin(a) * d.r
      d.root.position.set(x, waterLevel(x, z) - 0.02 + Math.sin(wall * 1.6 + d.ph) * 0.012, z)
      d.root.rotation.y = Math.atan2(-Math.sin(a) * Math.sign(d.w), Math.cos(a) * Math.sign(d.w)); d.root.rotation.z = Math.sin(wall * 1.6 + d.ph) * 0.04
      if (!(d as { seen?: boolean }).seen && people.some((p) => Math.hypot(p.x - x, p.z - z) < 16)) { (d as { seen?: boolean }).seen = true; this.onSeen?.('duck') }
    })
    // villagers: Pip walks, everyone turns to look at someone close by
    this.npcs.forEach((n) => {
      const wk = n.walk
      if (wk) {
        const s = (wall * wk.speed) % wk.len; let acc = 0, a = wk.pts[0], b = wk.pts[1 % wk.pts.length], t = 0
        for (let k = 0; k < wk.pts.length; k++) { const p = wk.pts[k], q = wk.pts[(k + 1) % wk.pts.length], l = p.distanceTo(q); if (s <= acc + l) { a = p; b = q; t = (s - acc) / l; break } acc += l }
        const x = a.x + (b.x - a.x) * t, z = a.y + (b.y - a.y) * t
        wk.yaw = turn(wk.yaw, Math.atan2(b.x - a.x, b.y - a.y), 1 - Math.exp(-dt * 3)); wk.dist = s
        n.root.position.set(x, height(x, z) + Math.abs(Math.sin(s * 3.4)) * 0.04, z); n.root.rotation.y = wk.yaw
      }
      const p = people.find((q) => Math.hypot(q.x - n.root.position.x, q.z - n.root.position.z) < 7)
      const want = p ? Math.atan2(p.x - n.root.position.x, p.z - n.root.position.z) - n.root.rotation.y : 0
      n.head.rotation.y += (Math.max(-1, Math.min(1, Math.atan2(Math.sin(want), Math.cos(want)))) - n.head.rotation.y) * (1 - Math.exp(-dt * 4))
    })
  }

  /** the villager within talking distance, if any */
  near(pos: THREE.Vector3): Villager | null {
    for (const n of this.npcs) if (Math.hypot(pos.x - n.root.position.x, pos.z - n.root.position.z) < 3.4) return n.who
    return null
  }
  private said = new Map<string, number>()
  talk(v: Villager) { const i = this.said.get(v.name) ?? 0; this.said.set(v.name, i + 1); return `${v.name}: “${v.lines[i % v.lines.length]}”` }
}
