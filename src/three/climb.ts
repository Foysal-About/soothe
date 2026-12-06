// Heart Peak: a climb for two. A ledge trail spirals up a steep butte (the shape lives in terrain.ts); along it
// are small teamwork tasks: a gate that opens for two, twin pressure stones, three lanterns, a high step you boost
// each other over, star flowers to find, and a bell to ring together at the top.
// Progress is a bit mask (kb) plus a climb number (ke). It rides in the state message and is saved with your spot,
// so each screen works out the same gates from it, and a new sign-in picks up where you left off.
import * as THREE from 'three'
import { PEAK, height, landHeight, nearPeak, trailAt, trailPoint } from './terrain'
import { SUMMIT } from './landmarks'
import { fbm, smoothstep } from './noise'
import type { Solid } from './vegetation'

export const BIT = { gate: 0, stones: 1, lantern: 2, boost: 5, flower: 6, bell: 11 } // lanterns 2..4, flowers 6..10
export const STAGE = { gate: 0.16, stones: 0.34, logs: 0.352, lanterns: [0.44, 0.48, 0.52], vines: 0.555, boost: 0.72, flowers: [0.77, 0.82, 0.87, 0.92, 0.965] }
export interface ClimbProgress { kb: number; ke: number }
const has = (kb: number, b: number) => (kb >> b & 1) === 1
const count = (kb: number, from: number, n: number) => { let c = 0; for (let i = 0; i < n; i++) if (has(kb, from + i)) c++; return c }

/** two screens' progress, combined: a newer climb (higher ke) replaces an older one; the same climb adds up what each of you did */
export function mergeClimb(a: ClimbProgress, b: ClimbProgress): ClimbProgress {
  if (b.ke > a.ke) return { kb: b.kb, ke: b.ke }
  if (b.ke < a.ke) return { kb: a.kb, ke: a.ke }
  return { kb: a.kb | b.kb, ke: a.ke }
}

/** the journal: what is done so far */
export function climbTasks(kb: number) {
  const l = count(kb, BIT.lantern, 3), f = count(kb, BIT.flower, 5)
  return [
    { label: 'Open the Together Gate side by side', done: has(kb, BIT.gate) },
    { label: 'Stand on the twin stones at the same time', done: has(kb, BIT.stones) },
    { label: `Light the three lanterns (${l}/3)`, done: l === 3 },
    { label: 'Help each other up the high step', done: has(kb, BIT.boost) },
    { label: `Find the star flowers (${f}/5)`, done: f === 5 },
    { label: 'Ring the summit bell together', done: has(kb, BIT.bell) },
  ]
}

/* ---------------- the mountain's own mesh (the coarse terrain hides underneath) ---------------- */
function peakMesh(mobile: boolean) {
  const NR = mobile ? 110 : 160, NA = mobile ? 300 : 440, n = (NR + 1) * NA
  const pos = new Float32Array(n * 3), idx: number[] = []
  for (let j = 0; j <= NR; j++) {
    const r = PEAK.out * j / NR
    for (let i = 0; i < NA; i++) {
      const a = i / NA * Math.PI * 2, x = PEAK.x + Math.cos(a) * r, z = PEAK.z + Math.sin(a) * r, k = (j * NA + i) * 3
      pos[k] = x; pos[k + 1] = landHeight(x, z); pos[k + 2] = z
    }
  }
  for (let j = 0; j < NR; j++) for (let i = 0; i < NA; i++) {
    const a = j * NA + i, b = j * NA + (i + 1) % NA, c = a + NA, d = b + NA
    idx.push(a, b, c, b, d, c)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals()
  // colours from the shape: gravel on the trail, rock on the cliffs (banded, mossy low down), grass at the foot and on top
  const nrm = g.attributes.normal as THREE.BufferAttribute, col = new Float32Array(n * 3), c = new THREE.Color()
  const grassA = new THREE.Color('#5fae48'), grassB = new THREE.Color('#9bd05a'), rockA = new THREE.Color('#8d8f86'), rockB = new THREE.Color('#b2a58f'), moss = new THREE.Color('#5d7f45'), path = new THREE.Color('#cdb88a'), pathD = new THREE.Color('#a8956c')
  const base = landHeight(PEAK.x + PEAK.out, PEAK.z)
  for (let v = 0; v < n; v++) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2], ny = nrm.getY(v), d = Math.hypot(x - PEAK.x, z - PEAK.z)
    const steep = smoothstep(0.82, 0.6, ny), n1 = fbm(x * 0.15, z * 0.15, 2)
    c.copy(grassA).lerp(grassB, smoothstep(0.35, 0.7, fbm(x * 0.02 + 40, z * 0.02 + 40, 3)))
    const rock = new THREE.Color().copy(rockA).lerp(rockB, 0.5 + 0.5 * Math.sin(y * 1.3 + n1 * 4)).lerp(moss, smoothstep(base + 6, base, y) * 0.6)
    c.lerp(rock, steep)
    const t = trailAt(x, z)
    if (t && t.s > -0.01 && t.s < 1.02 && Math.abs(t.lat) < PEAK.W * 0.92 && steep < 0.5) c.copy(path).lerp(pathD, n1 * 0.6)
    if (d < PEAK.top - 1 && steep < 0.3) c.copy(grassB).lerp(grassA, n1) // the summit meadow
    col[v * 3] = c.r; col[v * 3 + 1] = c.g; col[v * 3 + 2] = c.b
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.computeBoundingSphere()
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }))
  m.receiveShadow = true; m.castShadow = true
  return m
}

/* ---------------- props ---------------- */
const lam = (color: string, o: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color, ...o })
const M = { wood: lam('#8a5a3a'), dark: lam('#5e3b25'), stone: lam('#b9b3a6'), rope: lam('#c9a86a'), leaf: lam('#4f8f3e'), rock: lam('#8f8a7e'), bronze: lam('#c99a3c'), heart: lam('#e8557a', { side: THREE.DoubleSide }) }
const box = (w: number, h: number, d: number, m: THREE.Material) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.castShadow = true; return o }
const cyl = (r: number, h: number, m: THREE.Material, seg = 8) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), m); o.castShadow = true; return o }
/** stand an object on the trail: local +z faces up the trail, local +x points out toward the drop */
function onTrail<T extends THREE.Object3D>(o: T, s: number, lat = 0, y?: number): T { const p = trailPoint(s, lat); o.position.set(p.x, y ?? p.y, p.z); o.rotation.y = p.yaw; return o }
let glowTex: THREE.Texture | null = null
function glow(color: string, size: number) {
  if (!glowTex) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64; const x = cv.getContext('2d')!
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)')
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64); glowTex = new THREE.CanvasTexture(cv)
  }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }))
  s.scale.setScalar(size); return s
}
function heartShape(w: number) {
  const s = new THREE.Shape(), k = w / 2
  s.moveTo(0, -k); s.bezierCurveTo(k * 1.2, -k * 0.2, k * 1.1, k, 0, k * 0.45); s.bezierCurveTo(-k * 1.1, k, -k * 1.2, -k * 0.2, 0, -k)
  return new THREE.ShapeGeometry(s)
}
function sign(text: string, sub: string) {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 192; const x = cv.getContext('2d')!
  x.fillStyle = '#f3e6c8'; x.fillRect(0, 0, 512, 192); x.strokeStyle = '#5e3b25'; x.lineWidth = 12; x.strokeRect(6, 6, 500, 180)
  x.fillStyle = '#3b4a2f'; x.textAlign = 'center'; x.font = 'bold 64px Gabarito, sans-serif'; x.fillText(text, 256, 96); x.font = 'italic 34px Lora, serif'; x.fillText(sub, 256, 148)
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace
  return new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.82), new THREE.MeshLambertMaterial({ map: t, side: THREE.DoubleSide }))
}
/** circles across the trail that stop you (and Paapie) until a task is done */
function blockers(s: number) { const out: Solid[] = []; for (let l = -PEAK.W - 0.2; l <= PEAK.W + 0.21; l += 0.8) { const p = trailPoint(s, l); out.push({ x: p.x, z: p.z, r: 0.5 }) } return out }

interface Gate { open: (kb: number) => boolean; solids: Solid[]; home: { x: number; z: number }[]; k: number; anim: (k: number) => void }

export interface ClimbHooks { say: (t: string) => void; heart: (p: THREE.Vector3) => void; teleport: (x: number, z: number, yaw: number) => void; chime: (kind: 'soft' | 'bell') => void }

export class Climb implements ClimbProgress {
  readonly group = new THREE.Group()
  readonly solids: Solid[] = []
  kb = 0; ke = 0
  hooks: ClimbHooks = { say: () => {}, heart: () => {}, teleport: () => {}, chime: () => {} }
  private seen = 0 // bits already celebrated
  private gates: Gate[] = []
  private warm = [0, 0] // how long each twin stone stays pressed after you step off (only while you climb alone)
  private runes: THREE.Mesh[] = []
  private lanterns: { glass: THREE.MeshLambertMaterial; halo: THREE.Sprite }[] = []
  private flowers: THREE.Group[] = []
  private bell!: THREE.Group; private bellSwing = 0; private flag!: THREE.Group; private flagK = 0
  private me = new THREE.Vector3(); private other: THREE.Vector3 | null = null
  private tmp = new THREE.Vector3()

  constructor(mobile: boolean) {
    this.group.add(peakMesh(mobile))
    this.trailhead()
    this.buildGate(); this.buildStones(); this.buildLanterns(); this.buildStep(); this.buildFlowers(); this.buildSummit()
  }

  /* ---- building ---- */
  private trailhead() {
    const g = new THREE.Group(), w = 3.2
    for (const x of [-w / 2, w / 2]) { const p = cyl(0.12, 2.9, M.wood); p.position.set(x, 1.45, 0); g.add(p) }
    const beam = box(w + 0.6, 0.22, 0.24, M.dark); beam.position.y = 2.8; g.add(beam)
    const h = new THREE.Mesh(heartShape(0.6), M.heart); h.position.set(0, 3.25, 0); g.add(h)
    const sg = sign('Heart Peak', 'a climb for two'); sg.position.set(0, 2.1, -0.13); sg.rotation.y = Math.PI; g.add(sg) // faces the walker arriving from below
    onTrail(g, 0, 0); g.position.copy(this.at(-0.012, 0)); this.group.add(g)
  }
  private at(s: number, lat: number) { const p = trailPoint(s, lat); return new THREE.Vector3(p.x, p.y, p.z) }

  private gate(open: (kb: number) => boolean, s: number, anim: (k: number) => void) {
    const solids = blockers(s); this.solids.push(...solids)
    this.gates.push({ open, solids, home: solids.map((b) => ({ x: b.x, z: b.z })), k: 0, anim })
  }
  private buildGate() {
    const s = STAGE.gate, g = onTrail(new THREE.Group(), s), W = PEAK.W
    for (const x of [-W - 0.15, W + 0.15]) { const p = cyl(0.13, 2.2, M.dark); p.position.set(x, 1.1, 0); g.add(p) }
    const top = box(2 * W + 0.7, 0.18, 0.2, M.dark); top.position.y = 2.15; g.add(top)
    const h = new THREE.Mesh(heartShape(0.45), M.heart); h.position.set(0, 2.5, 0); g.add(h)
    const leaves = [-1, 1].map((side) => {
      const hinge = new THREE.Group(); hinge.position.set(side * W, 0, 0)
      const door = box(W - 0.05, 1.25, 0.07, M.wood); door.position.set(-side * (W / 2), 0.75, 0); hinge.add(door)
      for (const y of [0.35, 1.15]) { const rail = box(W - 0.05, 0.1, 0.1, M.dark); rail.position.set(-side * (W / 2), y, 0); hinge.add(rail) }
      g.add(hinge); return { hinge, side }
    })
    this.group.add(g)
    this.gate((kb) => has(kb, BIT.gate), s, (k) => leaves.forEach(({ hinge, side }) => { hinge.rotation.y = side * k * 1.75 }))
  }
  private buildStones() {
    for (const lat of [-0.85, 0.85]) {
      const g = onTrail(new THREE.Group(), STAGE.stones, lat)
      const st = cyl(0.55, 0.14, M.stone, 14); st.position.y = 0.04; st.receiveShadow = true; g.add(st)
      const rune = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.035, 6, 24).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#7fc9b0', emissive: '#4fd9b0', emissiveIntensity: 0 }))
      rune.position.y = 0.12; g.add(rune); this.runes.push(rune); this.group.add(g)
    }
    const logs = onTrail(new THREE.Group(), STAGE.logs)
    for (const [y, z] of [[0.24, 0], [0.24, 0.46], [0.66, 0.23]]) { const l = cyl(0.24, 2 * PEAK.W + 0.8, M.wood, 10); l.rotation.z = Math.PI / 2; l.position.set(0, y, z); logs.add(l) }
    this.group.add(logs)
    const home = logs.position.clone()
    this.gate((kb) => has(kb, BIT.stones), STAGE.logs + 0.002, (k) => { // the logs roll off the outer edge and drop out of sight
      const out = new THREE.Vector3(Math.cos(logs.rotation.y), 0, -Math.sin(logs.rotation.y))
      logs.position.copy(home).addScaledVector(out, k * 4.5); logs.position.y = home.y - 12 * k * k; logs.rotation.x = k * 6; logs.visible = k < 0.98
    })
  }
  private buildLanterns() {
    STAGE.lanterns.forEach((s) => {
      const g = onTrail(new THREE.Group(), s, -PEAK.W + 0.35)
      const p = cyl(0.06, 1.5, M.dark); p.position.y = 0.75; g.add(p)
      const arm = box(0.4, 0.05, 0.05, M.dark); arm.position.set(0.17, 1.45, 0); g.add(arm)
      const glass = new THREE.MeshLambertMaterial({ color: '#f6e6b8', emissive: '#ffbf5a', emissiveIntensity: 0 })
      const lan = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.28, 0.2), glass); lan.position.set(0.34, 1.27, 0); g.add(lan)
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.12, 4).rotateY(Math.PI / 4), M.dark); cap.position.set(0.34, 1.47, 0); g.add(cap)
      const halo = glow('#ffcf7a', 1.4); halo.position.set(0.34, 1.27, 0); halo.visible = false; g.add(halo)
      this.lanterns.push({ glass, halo }); this.group.add(g)
    })
    const g = onTrail(new THREE.Group(), STAGE.vines), W = PEAK.W
    for (const x of [-W - 0.1, W + 0.1]) { const p = cyl(0.11, 2.6, M.dark); p.position.set(x, 1.3, 0); g.add(p) }
    const beam = box(2 * W + 0.5, 0.16, 0.18, M.dark); beam.position.y = 2.55; g.add(beam)
    const strands: THREE.Group[] = []
    for (let i = 0; i < 15; i++) {
      const st = new THREE.Group(); st.position.set(-W + (i + 0.5) * (2 * W / 15), 2.5, (i % 2) * 0.08)
      const v = box(0.05, 2.4, 0.05, M.leaf); v.position.y = -1.2; st.add(v)
      for (let k = 0; k < 5; k++) { const lf = new THREE.Mesh(new THREE.SphereGeometry(0.11, 5, 4), M.leaf); lf.scale.set(1, 0.6, 0.4); lf.position.set(((i * 7 + k * 3) % 5 - 2) * 0.03, -0.3 - k * 0.45, 0.03); st.add(lf) }
      g.add(st); strands.push(st)
    }
    this.group.add(g)
    this.gate((kb) => count(kb, BIT.lantern, 3) === 3, STAGE.vines, (k) => strands.forEach((st, i) => { st.scale.y = 1 - 0.88 * smoothstep(i / 30, i / 30 + 0.5, k) }))
  }
  private buildStep() {
    const g = onTrail(new THREE.Group(), STAGE.boost), rock = new THREE.Group()
    const core = box(2 * PEAK.W + 0.8, 1.7, 1.3, M.rock); core.position.y = 0.85; rock.add(core)
    for (let i = 0; i < 6; i++) { const b = new THREE.Mesh(new THREE.DodecahedronGeometry(0.55 + (i % 3) * 0.12, 0), M.rock); b.position.set(-PEAK.W + i * 0.75, 1.2 + (i % 2) * 0.35, (i % 3 - 1) * 0.3); b.rotation.set(i, i * 2, 0); b.castShadow = true; rock.add(b) }
    g.add(rock)
    const coil = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.06, 6, 16).rotateX(Math.PI / 2), M.rope); coil.position.set(PEAK.W - 0.4, 2.05, 0.2); g.add(coil)
    const rope = cyl(0.03, 1.8, M.rope, 5); rope.position.set(PEAK.W - 0.4, 1.0, -0.7); g.add(rope)
    this.group.add(g)
    this.gate((kb) => has(kb, BIT.boost), STAGE.boost, (k) => { rock.scale.y = 1 - 0.8 * k; rope.visible = k < 0.5 }) // it settles into a low step
  }
  private buildFlowers() {
    STAGE.flowers.forEach((s, i) => {
      const g = onTrail(new THREE.Group(), s, i % 2 ? 1.15 : -1.15)
      const stem = cyl(0.015, 0.45, M.leaf, 4); stem.position.y = 0.22; g.add(stem)
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), new THREE.MeshLambertMaterial({ color: '#fff3a8', emissive: '#ffd94a', emissiveIntensity: 0.9 }))
      star.position.y = 0.52; star.name = 'star'; g.add(star)
      const h = glow('#fff0a0', 0.9); h.position.y = 0.52; g.add(h)
      this.flowers.push(g); this.group.add(g)
    })
  }
  private buildSummit() {
    const S = SUMMIT, side = new THREE.Vector3(Math.cos(S.yaw), 0, -Math.sin(S.yaw))
    // the bell, on a little frame to one side of the plateau
    const f = new THREE.Group(); f.position.set(S.x - side.x * 3, height(S.x - side.x * 3, S.z - side.z * 3), S.z - side.z * 3); f.rotation.y = S.yaw
    for (const x of [-0.8, 0.8]) { const p = cyl(0.09, 2.5, M.dark); p.position.set(x, 1.25, 0); f.add(p) }
    const beam = box(1.9, 0.16, 0.16, M.dark); beam.position.y = 2.45; f.add(beam)
    const roof = new THREE.Mesh(new THREE.ConeGeometry(1.35, 0.5, 4).rotateY(Math.PI / 4), M.wood); roof.position.y = 2.8; roof.scale.z = 0.5; f.add(roof)
    this.bell = new THREE.Group(); this.bell.position.y = 2.38
    const prof = [[0.02, 0], [0.18, -0.05], [0.22, -0.3], [0.32, -0.55], [0.36, -0.62], [0.3, -0.62]].map(([x, y]) => new THREE.Vector2(x, y))
    const b = new THREE.Mesh(new THREE.LatheGeometry(prof, 16), new THREE.MeshLambertMaterial({ color: '#c99a3c', side: THREE.DoubleSide })); b.castShadow = true; this.bell.add(b)
    const cl = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 5), M.dark); cl.position.y = -0.55; this.bell.add(cl)
    f.add(this.bell); this.group.add(f)
    // the cairn and the flag that goes up once the bell has rung
    const c = new THREE.Group(); c.position.set(S.x, S.y, S.z)
    for (let i = 0; i < 6; i++) { const st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.42 - i * 0.055, 0), M.stone); st.position.set(Math.sin(i * 2.4) * 0.08, 0.25 + i * 0.27, Math.cos(i * 2.4) * 0.08); st.rotation.y = i; st.castShadow = true; c.add(st) }
    const pole = cyl(0.04, 3.2, M.dark, 6); pole.position.y = 1.6 + 0.6; c.add(pole)
    this.flag = new THREE.Group(); const fl = new THREE.Mesh(heartShape(0.8), M.heart); fl.position.set(0.42, 0, 0); this.flag.add(fl); this.flag.visible = false; c.add(this.flag)
    this.group.add(c)
  }

  /* ---- progress ---- */
  /** what this screen sends (and saves) */
  payload() { return { kb: this.kb, ke: this.ke } }
  /** start from saved progress (yours and your partner's), without replaying any celebrations */
  load(...ps: (Partial<ClimbProgress> | null | undefined)[]) {
    let p: ClimbProgress = { kb: 0, ke: 0 }
    for (const q of ps) if (q && typeof q.kb === 'number') p = mergeClimb(p, { kb: q.kb, ke: q.ke ?? 0 })
    this.kb = p.kb; this.ke = p.ke; this.seen = this.kb
    for (const g of this.gates) { g.k = g.open(this.kb) ? 1 : 0; this.place(g) }
  }
  /** progress heard from the partner */
  merge(p: Partial<ClimbProgress>) {
    if (typeof p.kb !== 'number') return
    const newer = (p.ke ?? 0) > this.ke, m = mergeClimb(this, { kb: p.kb, ke: p.ke ?? 0 })
    this.kb = m.kb; this.ke = m.ke
    if (newer) { this.seen &= this.kb; if (this.onTrail()) { this.toFoot(); this.hooks.say('A new climb has begun. Back to the trailhead.') } }
  }
  /** start again from the bottom (the journal's button, once the bell has rung) */
  restart() { this.ke++; this.kb = 0; this.seen = 0; this.toFoot(); this.hooks.say('A fresh climb. The gates are waiting.') }
  get done() { return has(this.kb, BIT.bell) }
  private onTrail() { const t = trailAt(this.me.x, this.me.z); return !!t && t.s > 0.02 }
  private toFoot() { const p = trailPoint(-0.01, 0.6); this.hooks.teleport(p.x, p.z, p.yaw) }
  private set(b: number) { this.kb |= 1 << b }
  private place(g: Gate) { g.solids.forEach((s, i) => { s.x = g.k > 0.5 ? 1e6 : g.home[i].x; s.z = g.k > 0.5 ? 1e6 : g.home[i].z }); g.anim(g.k) }

  /** near a spot on the trail (and on the same turn of it, not the one above or below) */
  private nearTrail(p: THREE.Vector3, s: number, lat: number, r: number) { const q = trailPoint(s, lat); return Math.hypot(p.x - q.x, p.z - q.z) < r && Math.abs(p.y - q.y) < 2.5 }
  private below(p: THREE.Vector3, s: number) { const t = trailAt(p.x, p.z); return !!t && t.s < s && t.s > s - 0.05 }

  /** every frame. other: your partner's position while they are online (null when you climb alone) */
  update(dt: number, t: number, me: THREE.Vector3, other: THREE.Vector3 | null) {
    this.me.copy(me); this.other = other
    const near = nearPeak(me.x, me.z, 70)
    if (near) this.tasks(dt)
    for (const g of this.gates) { const want = g.open(this.kb) ? 1 : 0; if (g.k !== want) { g.k += Math.sign(want - g.k) * Math.min(Math.abs(want - g.k), dt / 1.6); this.place(g) } }
    if (!near) return this.celebrate()
    this.runes.forEach((r, i) => { (r.material as THREE.MeshLambertMaterial).emissiveIntensity = has(this.kb, BIT.stones) ? 1 : this.pressed(i) || this.warm[i] > 0 ? 1.4 : 0 })
    this.lanterns.forEach((l, i) => { const on = has(this.kb, BIT.lantern + i); l.glass.emissiveIntensity = on ? 1.6 + 0.2 * Math.sin(t * 7 + i) : 0; l.halo.visible = on })
    this.flowers.forEach((f, i) => { f.visible = !has(this.kb, BIT.flower + i); if (f.visible) { const s = f.getObjectByName('star')!; s.rotation.y = t * 1.2 + i; s.position.y = 0.52 + Math.sin(t * 2 + i) * 0.05 } })
    this.bellSwing *= Math.exp(-dt * 0.9); this.bell.rotation.x = Math.sin(t * 5.5) * this.bellSwing
    this.flagK += ((this.done ? 1 : 0) - this.flagK) * (1 - Math.exp(-dt * 0.8)); this.flag.visible = this.flagK > 0.02
    this.flag.position.y = 0.9 + this.flagK * 2.4; this.flag.rotation.y = Math.sin(t * 1.7) * 0.25
    this.celebrate()
  }

  private pressed(i: number) {
    const lat = i ? 0.85 : -0.85, on = (p: THREE.Vector3 | null) => !!p && this.nearTrail(p, STAGE.stones, lat, 0.7)
    return on(this.me) || on(this.other)
  }
  /** the tasks that complete just by being somewhere (the others are chips: see offer) */
  private tasks(dt: number) {
    const me = this.me, o = this.other
    if (!has(this.kb, BIT.gate)) { // both of you at the gate (or just you, when your partner isn't here)
      const at = (p: THREE.Vector3) => this.below(p, STAGE.gate) && this.nearTrail(p, STAGE.gate - 0.004, 0, 4)
      if (at(me) && (!o || at(o))) this.set(BIT.gate)
    }
    if (!has(this.kb, BIT.stones)) { // one of you on each stone; alone, a stone stays pressed for a few seconds after you step off
      for (let i = 0; i < 2; i++) this.warm[i] = this.pressed(i) ? (o ? 0 : 6) : Math.max(0, this.warm[i] - dt)
      if ((this.pressed(0) || this.warm[0] > 0) && (this.pressed(1) || this.warm[1] > 0)) this.set(BIT.stones)
    }
    STAGE.flowers.forEach((s, i) => { if (!has(this.kb, BIT.flower + i) && this.nearTrail(me, s, i % 2 ? 1.15 : -1.15, 1.3)) this.set(BIT.flower + i) })
  }

  /** what the contextual chip can offer here, if anything */
  offer(partner: string): { label: string; go: () => void } | null {
    const me = this.me, o = this.other, kb = this.kb
    if (!nearPeak(me.x, me.z)) return null
    if (!has(kb, BIT.gate) && this.below(me, STAGE.gate) && this.nearTrail(me, STAGE.gate, 0, 5))
      return { label: o ? `Wait for ${partner}` : 'The Together Gate', go: () => this.hooks.say(o ? `The gate opens when you stand here side by side. Wait for ${partner}.` : 'Walk up to the gate. It opens for you.') }
    if (!has(kb, BIT.stones) && this.nearTrail(me, STAGE.stones, 0, 4))
      return { label: 'The twin stones', go: () => this.hooks.say(o ? 'One of you on each stone, at the same time.' : 'Step on one stone, then the other. Each stays warm for a few seconds.') }
    for (let i = 0; i < 3; i++) if (!has(kb, BIT.lantern + i) && this.nearTrail(me, STAGE.lanterns[i], -PEAK.W + 0.35, 2.4))
      return { label: 'Light the lantern', go: () => this.set(BIT.lantern + i) }
    if (!has(kb, BIT.boost) && this.below(me, STAGE.boost) && this.nearTrail(me, STAGE.boost - 0.008, 0, 3.2)) {
      const pal = o && this.nearTrail(o, STAGE.boost - 0.008, 0, 4)
      if (o && !pal) return { label: `Call ${partner} for a boost`, go: () => this.hooks.say(`This step is too high for one. Wait here for ${partner}, then boost each other up.`) }
      return { label: pal ? 'Boost each other up' : 'Climb the rope', go: () => { const p = trailPoint(STAGE.boost + 0.012, 0); this.set(BIT.boost); this.hooks.teleport(p.x, p.z, p.yaw) } }
    }
    const bell = this.bell.getWorldPosition(this.tmp)
    if (Math.hypot(me.x - bell.x, me.z - bell.z) < 3.2) {
      if (this.done) return { label: 'Ring the bell', go: () => { this.bellSwing = 0.5; this.hooks.chime('bell') } }
      const pal = !o || Math.hypot(o.x - bell.x, o.z - bell.z) < 7
      return { label: pal ? (o ? 'Ring the bell together' : 'Ring the bell') : `Wait for ${partner}`, go: () => pal ? this.set(BIT.bell) : this.hooks.say(`Ring it together. ${partner} isn't at the top yet.`) }
    }
    return null
  }

  /** a soft chime and a line for each step done, by either of you */
  private celebrate() {
    const fresh = this.kb & ~this.seen; if (!fresh) return
    this.seen = this.kb
    const say = this.hooks.say, kb = this.kb
    for (let b = 0; b < 12; b++) if (fresh >> b & 1) {
      if (b === BIT.gate) say('The Together Gate swings open.')
      else if (b === BIT.stones) say('The twin stones hum, and the logs roll away.')
      else if (b >= BIT.lantern && b < BIT.lantern + 3) say(count(kb, BIT.lantern, 3) === 3 ? 'All three lanterns are lit. The vines draw back.' : `A lantern glows. ${count(kb, BIT.lantern, 3)} of 3.`)
      else if (b === BIT.boost) say('Up and over. The big step settles into a stair.')
      else if (b >= BIT.flower && b < BIT.flower + 5) { say(count(kb, BIT.flower, 5) === 5 ? 'All five star flowers. They light the way to the top.' : `A star flower. ${count(kb, BIT.flower, 5)} of 5.`); this.hooks.heart(this.tmp.copy(this.me).setY(this.me.y + 1.6)) }
      else if (b === BIT.bell) {
        say('The bell rings out over the whole valley. You made it to the top, together.')
        this.bellSwing = 0.6; this.hooks.chime('bell')
        for (let i = 0; i < 4; i++) setTimeout(() => this.hooks.heart(new THREE.Vector3(SUMMIT.x + Math.sin(i * 1.7) * 1.5, SUMMIT.y + 2.4, SUMMIT.z + Math.cos(i * 1.7) * 1.5)), i * 350)
        continue
      }
      this.hooks.chime('soft')
    }
  }
}
