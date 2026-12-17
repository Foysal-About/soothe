// Rabbits, deer, ducks and three villagers. Like the sheep they move by the wall clock and fixed hashes, so both
// partners see the same animals in the same places with nothing sent. Only the fright at a person is local.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { PASTURE } from './landmarks'
import { POND, height, slope, waterDepth, waterLevel } from './terrain'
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

interface Walker { root: THREE.Group; body: THREE.Object3D; head: THREE.Object3D | null; home: { x: number; z: number }; off: number; shy: THREE.Vector2; dist: number; yaw: number; spec: Spec; seen: boolean }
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

export class Wildlife {
  readonly group = new THREE.Group()
  private walkers: Walker[] = []
  private legsOf = new Map<Walker, THREE.Group[]>()
  private ducks: { root: THREE.Group; ph: number; r: number; w: number }[] = []
  private npcs: Npc[] = []
  onSeen?: (species: string) => void

  constructor() {
    for (let i = 0; i < 9; i++) { const h = dry(i, 35, 230); if (!h) continue; const { g, body, head } = rabbit(); this.add({ root: g, body, head, home: h, off: hash(i, 2) * 14, shy: new THREE.Vector2(), dist: 0, yaw: hash(i, 4) * 6.28, spec: RABBIT, seen: false }) }
    for (let i = 0; i < 6; i++) { const h = dry(100 + i, 90, 260); if (!h) continue; const { g, body, head, legs } = deer(i % 2 === 0); const w: Walker = { root: g, body, head, home: h, off: hash(i, 6) * 30, shy: new THREE.Vector2(), dist: 0, yaw: hash(i, 8) * 6.28, spec: DEER, seen: false }; this.add(w); this.legsOf.set(w, legs); if (i === 5) g.scale.setScalar(0.62) }
    // ducks: a small flock paddles round the pond
    const duckG = part(blob(0.13, '#f1e9d6', 0, 0.08, 0, 0.9, 0.7, 1.4), blob(0.07, '#2f7a5a', 0, 0.22, 0.14), blob(0.03, '#f0a030', 0, 0.21, 0.22, 1, 0.6, 1.4), blob(0.07, '#f1e9d6', 0, 0.12, -0.17, 0.7, 0.8, 1))
    for (let i = 0; i < 5; i++) { const root = new THREE.Group(); root.add(new THREE.Mesh(duckG, mat)); root.traverse((o) => { o.castShadow = true }); this.ducks.push({ root, ph: hash(i, 9) * 6.28, r: 4 + hash(i, 10) * (POND.r - 7), w: (0.05 + hash(i, 11) * 0.05) * (i % 2 ? 1 : -1) }); this.group.add(root) }
    this.setupFolk()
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

  /** wall: shared seconds. people: players' positions. night 0..1: land animals sleep. */
  update(wall: number, dt: number, people: THREE.Vector3[], night: number) {
    const hidden = night > 0.6
    this.walkers.forEach((w, i) => {
      w.root.visible = !hidden; if (hidden) return
      const { spec } = w, T = wall + w.off, k = Math.floor(T / spec.leg), f = T - k * spec.leg
      const A = this.spot(i, k - 1, w), B = this.spot(i, k, w), len = Math.hypot(B.x - A.x, B.z - A.z)
      const wait = hash(i, k + 0.3) * (spec.hop ? 6 : 12), walkT = len / spec.speed, e = sm((f - wait) / walkT), walking = f > wait && f < wait + walkT
      let x = A.x + (B.x - A.x) * e, z = A.z + (B.z - A.z) * e
      let scared = 0
      for (const p of people) { // bolt away from anyone who comes close; the fright fades slowly
        const dx = x + w.shy.x - p.x, dz = z + w.shy.y - p.z, d = Math.hypot(dx, dz)
        if (d < spec.flee && d > 1e-3) { const push = (spec.flee - d) * 2.6 * dt; w.shy.x += (dx / d) * push; w.shy.y += (dz / d) * push; scared = 1 }
        if (d < 14 && !w.seen) { w.seen = true; this.onSeen?.(spec.name) }
      }
      w.shy.multiplyScalar(Math.exp(-dt * 0.25)); if (w.shy.length() > 12) w.shy.setLength(12)
      x += w.shy.x; z += w.shy.y
      const px = w.root.position.x, pz = w.root.position.z, moved = Math.hypot(x - px, z - pz)
      const ok = waterDepth(x, z) < 0.05 // never flee into the water
      if (!ok) { x = px; z = pz; w.shy.multiplyScalar(0.5) }
      if (moved > 0.002 && moved < 2) { w.dist += moved; w.yaw = turn(w.yaw, Math.atan2(x - px, z - pz), 1 - Math.exp(-dt * 6)) }
      w.root.position.set(x, height(x, z), z); w.root.rotation.y = w.yaw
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
