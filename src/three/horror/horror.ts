// Nightfall: a co-op survival-horror campaign hidden in the night jungle. Five chapters, a ghost that hunts by sound and light,
// stamina, a flashlight with a battery, flares, a decoy, hiding places, rescue, locked doors, two-person levers, a broken bridge,
// a temple puzzle and four endings. Started from the Emerald Hollow panel; the peaceful world is untouched when it is off.
//
// Sync (no new backend): the shared run is a seed, a difficulty and two OR-merged bitmasks (objectives `hm`, picked-up supplies
// `hi`), plus my condition flags `hp`, all optional fields of the 15 Hz state message. One-shot moments (start, quit, doors, fires,
// levers, flares, decoys, director events, endings, walkie pings) are whitelisted events. Each screen moves only its own body.
import * as THREE from 'three'
import type { Game } from '../game'
import * as P from './props'
import { dread } from '../../audio/dread'
import { CABINS, CAVE_A, CAVE_B, CHAPEL, EXIT, JEEP, POOL_BRIDGE, THICKETS, TOWER, VILLAGE_C, type Site } from './sites'
import { HOLLOW_GATE, RUINS, SHRINE } from '../hollow'
import { BROKEN, DEEP_TRAIL, HOLLOW_TRAIL, height, jungleK, roadDist, waterDepth } from '../terrain'
import { AMBIENT, G, type GhostCtx, type GhostState } from '../ghost'
import { getSettings, setSettings, type SkyKind, type Weather } from '../../settings'
import type { NetState } from '../../net/state'
import { rng } from '../../character/proc/shapes'

type Pt = { x: number; z: number }
export const DIFFS = [
  { name: 'Normal', chase: 3.45, hunt: 1.9, search: 2.2, hear: 1, see: 1, aggr: 0.2, freeze: 10, battery: 170, sprint: 7.5, events: 1, dark: 0.78 },
  { name: 'Nightmare', chase: 3.75, hunt: 2.2, search: 2.5, hear: 1.3, see: 1.2, aggr: 0.5, freeze: 8, battery: 120, sprint: 6.5, events: 1.4, dark: 0.88 },
  { name: 'Extreme', chase: 4.0, hunt: 2.6, search: 2.9, hear: 1.6, see: 1.45, aggr: 0.85, freeze: 6, battery: 85, sprint: 5.5, events: 1.8, dark: 0.97 },
]
export const CHAPTERS = ['Forgotten Entrance', 'Lost Village', 'River Crossing', 'Forgotten Temple', 'Final Escape']
// objective bits (`hm`)
const B = {
  LANTERN: 0, SURVIVED: 1, KEY: 2 /* 2,3,4 */, CHAPEL: 5, CHAPEL_DIARY: 6, PLANK: 7 /* 7,8,9 */, FIXED: 10, CROSSED: 11,
  FIRES: 12, LEVERS: 13, SANCTUM: 14, LOCKET: 15, GATEKEY: 16, GATE: 17, FUEL: 18, SPARK: 19, JEEP: 20, MAP: 21 /* 21,22,23 */,
  COMPASS: 24, WALKIE: 25, PAGE: 26 /* 26,27 */,
} as const
const bit = (n: number) => 1 << n
const CH_BITS = [0, bit(B.LANTERN) | bit(B.SURVIVED), 7 << B.KEY | bit(B.CHAPEL) | bit(B.CHAPEL_DIARY), 7 << B.PLANK | bit(B.FIXED) | bit(B.CROSSED), bit(B.FIRES) | bit(B.LEVERS) | bit(B.SANCTUM) | bit(B.LOCKET), 0]
export const ENDINGS = [
  { title: '', text: '' },
  { title: 'Out of the Dark', text: 'The old gate groans shut behind you. Two sets of footprints leave the jungle, side by side, and the night lets you go.' },
  { title: 'Engine in the Rain', text: 'The jeep coughs, catches and roars. Headlights cut the fog; the trees fall away behind you. You made it, together.' },
  { title: 'Rest, Mara', text: 'The locket settles on the stone. The cold lifts; somewhere a small voice says thank you. The jungle is only a jungle again.' },
  { title: 'Alone at the Gate', text: 'You stepped through without them. The gate closed on the dark, and on the name you keep calling. Some nights never end.' },
  { title: 'Taken', text: 'The cold closed over you both. Somewhere in the jungle, two lanterns flicker on, and wait for the next pair of travellers.' },
]
const ORIGIN = 'Mara Ellery, 9, lost in the flood of the old village, 1961. The search went on for weeks. Her mother hung a locket here and waited. Mara still looks for someone to walk her home.'
const PAGES = [
  'Diary, page 3: Lights in the trees again. Ma says not to answer when it calls our names.',
  'Diary, page 7: The flood took the bridge. They are still searching the river. The little one never came home.',
]

/** what the HUD shows */
export interface HorrorView {
  on: boolean; chapter: number; chapterName: string; diff: string; objectives: { text: string; done: boolean }[]
  stamina: number; exhausted: boolean; battery: number; light: boolean; flares: number; decoys: number
  injured: boolean; frozen: number; hiding: boolean; fear: number; breath: number; holding: boolean; close: boolean; prompt: string | null; note: { title: string; text: string } | null
  partner: { name: string; dist: number; cond: string } | null; compass: number | null; ping: number | null; walkie: boolean
  ending: { id: number; title: string; text: string } | null; warn: string | null; channel: number
}
interface Act { x: number; z: number; r: number; label: string; run: () => void }
interface Pick { i: number; kind: 'key' | 'plank' | 'gatekey' | 'fuel' | 'spark' | 'map' | 'compass' | 'walkie' | 'page' | 'battery' | 'flare' | 'decoy'; bit: number; items: boolean; x: number; z: number; g: THREE.Group }
interface Door { site: Site; pivot: THREE.Object3D; open: boolean; k: number; solids: { x: number; z: number; r: number }[]; locked: () => boolean; i: number }

const save = (() => {
  const K = 'soothe-nightfall'
  const get = (): { ch: number; ends: number[] } => { try { const o = JSON.parse(localStorage.getItem(K) || '{}'); return { ch: Math.max(1, Math.min(5, o.ch | 0 || 1)), ends: Array.isArray(o.ends) ? o.ends.filter((n: unknown) => typeof n === 'number') : [] } } catch { return { ch: 1, ends: [] } } }
  return { get, set: (v: { ch: number; ends: number[] }) => { try { localStorage.setItem(K, JSON.stringify(v)) } catch { /* private mode */ } } }
})()
export const nightfallSave = save.get

export class Horror {
  on = false
  seed = 0; diff = 0; mask = 0; items = 0; ending = 0
  stamina = 1; exhausted = false; battery = 1; light = false; flares = 1; decoys = 1
  injured = 0; fear = 0; hide = -1
  /** hiding: breath left (1 full), whether it is held (Space or the hold button), and seconds of gasping (heard) */
  breath = 1; holding = false; private gasp = 0; private exposed = false
  get hiding() { return this.on && this.hide >= 0 }
  private sightKey = ''; private sight: { x: number; z: number; r: number }[] = []
  /** the partner's condition flags as last sent (1 light, 2 hiding, 4 injured, 8 frozen, 16 in the jeep, 32 safe at the exit) */
  pflags = 0
  private game: Game
  readonly root = new THREE.Group()
  private built = false
  private doors: Door[] = []
  private picks: Pick[] = []
  private hides: Pt[] = []
  private solids: { x: number; z: number; r: number }[] = []
  private dynSolids: { x: number; z: number; r: number }[] = []
  private fires: THREE.Object3D[] = []; private fireSeq: number[] = []; private fireOrder: number[] = []
  private levers: THREE.Object3D[] = []; private leverT = [-99, -99]
  private slab: THREE.Mesh | null = null
  private gateLeaves: THREE.Object3D[] = []; private gateSolids: { x: number; z: number; r: number }[] = []
  private bridgeOverlay: { group: THREE.Group; gap: THREE.Object3D } | null = null
  private towerLamp: THREE.MeshStandardMaterial | null = null
  private cabinGlow: THREE.MeshStandardMaterial[] = []
  private spot: THREE.SpotLight | null = null; private flareLight: THREE.PointLight | null = null
  private beam: THREE.Mesh | null = null
  private fog: THREE.Points | null = null
  private myFlare: { x: number; z: number; t: number } | null = null; private pFlare: { x: number; z: number; t: number } | null = null
  private flareSprites: THREE.Sprite[] = []
  private decoy: { x: number; z: number; t: number; g: THREE.Group } | null = null
  private fake: { x: number; z: number; t: number; g: THREE.Sprite; sprung: boolean } | null = null
  private sil: THREE.Sprite | null = null; private silT = 0
  private channel: { t: number; T: number; done: () => void; label: string; x: number; z: number } | null = null
  private note: { title: string; text: string; t: number } | null = null
  private warn: { text: string; t: number } | null = null
  private ping: { x: number; z: number; t: number } | null = null
  private prev: { sky: SkyKind; weather: Weather; cycle: boolean } | null = null
  private quitSeed = 0
  private dreadK = 0
  private script = 0 // chapter 1's first encounter: 0 waiting for the lantern, 1 asked for, 2 under way
  private dir = { tree: 60, slam: 30, fake: 90, whisper: 12, steps: 25, scream: 45, halluc: 40, flicker: 20, quiet: 0, trees: 0 }
  private flickerT = 0; private silenceT = 0; private wasClose = false
  private inJeep = false
  private sentFlags = -1
  private act: Act | null = null

  constructor(game: Game) { this.game = game; this.root.visible = false; game.scene.add(this.root) }

  /* ---------------------------------------------------------------- the run ---------------------------------------------------------------- */
  get chapter() { for (let c = 1; c <= 4; c++) if ((this.mask & CH_BITS[c]) !== CH_BITS[c]) return c; return 5 }
  private get d() { return DIFFS[this.diff] }
  private has(b: number) { return (this.mask & bit(b)) !== 0 }
  private count(b0: number, n: number) { let k = 0; for (let i = 0; i < n; i++) if (this.has(b0 + i)) k++; return k }
  private get mp() { return this.game.mp }
  private get partner() { const r = this.mp?.remote; return r && r.live ? r : null }
  private say(s: string) { this.game.ctl.ev.message?.(s) }

  /** pressed Start in the panel: a new run for both of us */
  start(diff: number, chapter: number) {
    const seed = 1 + Math.floor(Math.random() * 398)
    this.mp?.emit('hstart', { x: seed, z: diff * 8 + chapter })
    this.begin(seed, diff, chapter)
  }
  private begin(seed: number, diff: number, chapter: number, mask = 0) {
    if (this.game.travel.away && !this.on) this.game.travel.go(0, undefined, true) // Nightfall is in the meadow's jungle: come home first
    const wasOn = this.on
    this.on = true; this.seed = seed; this.diff = Math.max(0, Math.min(2, diff)); this.ending = 0
    this.mask = mask; for (let c = 1; c < chapter; c++) this.mask |= CH_BITS[c]
    if (chapter >= 5) this.mask |= bit(B.LOCKET)
    this.items = 0; this.stamina = 1; this.exhausted = false; this.battery = 1; this.light = false; this.flares = 1 + (diff === 0 ? 1 : 0); this.decoys = 1
    this.injured = 0; this.fear = 0; this.hide = -1; this.inJeep = false; this.channel = null; this.script = chapter === 1 ? 0 : 2
    this.fireSeq = []; this.leverT = [-99, -99]; this.myFlare = this.pFlare = null; this.clearDecoy(); this.clearFake()
    this.build()
    this.layout()
    for (const s of this.dynSolids) this.unsolid(s); this.dynSolids = []
    this.root.children.filter((o) => o.userData.fallen).forEach((o) => this.root.remove(o))
    if (!wasOn) { const s = getSettings(); this.prev = { sky: s.sky, weather: s.weather, cycle: s.cycle } }
    this.applyWeather()
    for (const d of this.doors) { if (d.open) for (const s of d.solids) this.solid(s); d.open = false; d.k = 0 }
    for (const l of this.levers) l.rotation.x = -0.6
    this.root.visible = true; this.solidsOn(true)
    this.game.ghost.reset(chapter === 1 ? 30 : 12); this.profile()
    this.toCheckpoint(true)
    dread.active(true)
    this.say(`Nightfall · ${CHAPTERS[this.chapter - 1]} · ${this.d.name}. Stay together.`)
  }
  /** leave Nightfall (for both of us when `send`) */
  quit(send = true) {
    if (!this.on) return
    if (send) this.mp?.emit('hquit')
    this.on = false; this.quitSeed = this.seed; this.root.visible = false; this.solidsOn(false)
    for (const s of this.dynSolids) this.unsolid(s); this.dynSolids = []
    BROKEN.b = null; this.showWorldBridge(true)
    if (this.spot) this.spot.intensity = 0
    if (this.flareLight) this.flareLight.intensity = 0
    if (this.beam) this.beam.visible = false
    this.game.ghost.profile = AMBIENT; this.game.ghost.reset(20)
    this.game.atmo.setDread(0); this.dreadK = 0
    dread.active(false); dread.musicBox(false); dread.flare(false)
    if (this.prev) { setSettings({ sky: this.prev.sky, weather: this.prev.weather, cycle: this.prev.cycle }); this.prev = null }
    this.game.frozen = 0
    this.hide = -1; this.inJeep = false
  }
  private applyWeather() {
    const ch = this.chapter, weather: Weather = ch === 3 || ch === 5 ? 'storm' : ch === 4 ? 'rain' : 'mist'
    const s = getSettings(); if (s.sky !== 'night' || s.weather !== weather || s.cycle) setSettings({ sky: 'night', weather, cycle: false })
  }
  private profile() {
    const d = this.d, ch = this.chapter, prog = Math.min(1, (ch - 1) / 4)
    this.game.ghost.profile = { horror: true, hunt: d.hunt * (1 + prog * 0.15), chase: d.chase * (1 + prog * 0.04), search: d.search, hear: d.hear * (1 + prog * 0.25), see: d.see, aggr: Math.min(1, d.aggr + prog * 0.35), cool: [Math.max(6, 22 - ch * 3 - this.diff * 3), Math.max(10, 34 - ch * 4 - this.diff * 4)] }
  }
  /** where a chapter (and anyone the ghost carries off) starts */
  private checkpoint(): Site {
    const ch = this.chapter, b = POOL_BRIDGE
    if (ch === 1) return HOLLOW_GATE
    if (ch === 2) return { x: TOWER.x + Math.sin(TOWER.yaw) * 5, z: TOWER.z + Math.cos(TOWER.yaw) * 5, yaw: TOWER.yaw }
    if (ch === 3) return { x: VILLAGE_C.x, z: VILLAGE_C.z, yaw: VILLAGE_C.yaw }
    if (ch === 4 && b) return { x: b.bx + (b.bx - b.ax) / b.len * 6, z: b.bz + (b.bz - b.az) / b.len * 6, yaw: Math.atan2(b.bx - b.ax, b.bz - b.az) }
    return { x: RUINS.x + Math.sin(RUINS.yaw) * 14, z: RUINS.z + Math.cos(RUINS.yaw) * 14, yaw: RUINS.yaw + Math.PI }
  }
  private toCheckpoint(start = false) {
    const c = this.checkpoint(), side = this.game.mySlot ? 1.2 : -1.2
    this.game.teleport(c.x + Math.cos(c.yaw) * side, c.z - Math.sin(c.yaw) * side, c.yaw)
    if (!start) this.mp?.sendNow()
  }
  /** the ghost carried me off (Game.frost) */
  carried() { this.toCheckpoint(); this.say('The cold lets go. You wake at the last safe place, shaking.') }
  freezeSecs() { const pal = !!this.partner; return pal ? this.d.freeze : Math.max(4, this.d.freeze * 0.6) }
  rescued() { this.injured = 22; this.say('Hurt, but free. You cannot run for a while.') }

  /* ---------------------------------------------------------------- building ---------------------------------------------------------------- */
  private build() {
    if (this.built) return
    this.built = true
    const add = (o: THREE.Object3D, s: Site) => { o.position.set(s.x, height(s.x, s.z), s.z); o.rotation.y = s.yaw; this.root.add(o); return o }
    const world = (s: Site, c: { x: number; z: number; r: number }) => { const cs = Math.cos(s.yaw), sn = Math.sin(s.yaw); return { x: s.x + c.x * cs + c.z * sn, z: s.z - c.x * sn + c.z * cs, r: c.r } }
    // the village: four cabins and the chapel, each with a door that really opens
    const houses: [Site, ReturnType<typeof P.cabin>][] = [...CABINS.map((s, i) => [s, P.cabin(11 + i)] as [Site, ReturnType<typeof P.cabin>]), [CHAPEL, P.chapel()]]
    houses.forEach(([s, h], i) => {
      add(h.group, s); this.cabinGlow.push(h.glow)
      for (const w of h.walls) this.solids.push(world(s, w))
      const dw = h.doorway, ds: { x: number; z: number; r: number }[] = []
      for (let x = -dw.w / 2 + 0.25; x <= dw.w / 2 - 0.2; x += 0.45) ds.push(world(s, { x: dw.x + x, z: dw.z, r: 0.3 }))
      const chapel = i === houses.length - 1
      this.doors.push({ site: s, pivot: h.door, open: false, k: 0, solids: ds, i, locked: () => chapel && !this.has(B.CHAPEL) })
      this.hides.push(world(s, { ...h.hide, r: 0 }))
    })
    { const t = P.watchtower(); add(t.group, TOWER); this.towerLamp = t.lantern; for (const c of t.solids) this.solids.push(world(TOWER, c)) }
    { const j = P.jeep(); add(j.group, JEEP); for (const c of j.solids) this.solids.push(world(JEEP, c)) }
    for (const cs of [CAVE_A, CAVE_B]) { const c = P.caveMouth(); add(c.group, cs); for (const s of c.solids) this.solids.push(world(cs, s)) }
    { const g = P.gate(); add(g.group, EXIT); this.gateLeaves = g.leaves; g.solids.forEach((c, i) => { const w = world(EXIT, c); this.solids.push(w); if (i >= 2) this.gateSolids.push(w) }) }
    // the temple puzzle at the ruins: four braziers, two levers, and a slab that seals the sanctum
    const ruin = { x: RUINS.x, z: RUINS.z, yaw: RUINS.yaw }
    for (let i = 0; i < 4; i++) { const b = P.brazier(), a = -1.2 + i * 0.8, s = world(ruin, { x: Math.sin(a) * 11.5, z: Math.cos(a) * 11.5, r: 0 }); add(b.group, { ...s, yaw: 0 }); b.group.userData.i = i; this.fires.push(b.fire); this.solids.push({ x: s.x, z: s.z, r: 0.45 }) }
    for (let i = 0; i < 2; i++) { const l = P.lever(), s = world(ruin, { x: (i ? 1 : -1) * 6.5, z: 9.5, r: 0 }); add(l.group, { ...s, yaw: RUINS.yaw }); this.levers.push(l.handle) }
    { const s = world(ruin, { x: 0, z: 0.4, r: 0 }), m = new THREE.Mesh(new THREE.BoxGeometry(2.8, 3.2, 0.5), new THREE.MeshStandardMaterial({ color: '#57524a', flatShading: true, roughness: 1 })); m.position.set(s.x, height(s.x, s.z) + 1.5, s.z); m.rotation.y = RUINS.yaw; m.castShadow = true; this.root.add(m); this.slab = m }
    // thickets to crouch in
    { const geo = new THREE.IcosahedronGeometry(1, 1), mat = new THREE.MeshStandardMaterial({ color: '#173a22', flatShading: true, roughness: 1 }), im = new THREE.InstancedMesh(geo, mat, THICKETS.length * 4), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), R = rng(5)
      THICKETS.forEach((t, i) => { for (let k = 0; k < 4; k++) { const a = k * 1.6 + R(), d = k ? 0.9 : 0; im.setMatrixAt(i * 4 + k, m4.compose(new THREE.Vector3(t.x + Math.cos(a) * d, height(t.x, t.z) + 0.7, t.z + Math.sin(a) * d), q, new THREE.Vector3(1.3 + R() * 0.4, 1.1 + R() * 0.3, 1.3 + R() * 0.4))) } this.hides.push({ ...t }) })
      im.castShadow = true; im.computeBoundingSphere(); this.root.add(im) }
    // the river crossing: the pool's footbridge, broken in the middle until it is mended
    const b = POOL_BRIDGE
    if (b) {
      const ov = P.footbridge(b.len, b.w, (t) => b.ya + (b.yb - b.ya) * t + b.rise * Math.pow(Math.sin(Math.PI * t), 0.8) - height(b.x, b.z))
      ov.group.position.set(b.x, height(b.x, b.z), b.z); ov.group.rotation.y = Math.atan2(b.bx - b.ax, b.bz - b.az); this.root.add(ov.group); this.bridgeOverlay = ov
    }
    // the flashlight (a real light, added once: the scene's shaders compile for it the first time), the flare, my partner's beam, ground fog
    const spot = this.spot = new THREE.SpotLight('#fff1d6', 0, 34, 0.42, 0.55, 1.1); spot.castShadow = false; this.game.scene.add(spot, spot.target)
    const fl = this.flareLight = new THREE.PointLight('#ff4a3a', 0, 18, 1.4); this.game.scene.add(fl)
    const cone = new THREE.ConeGeometry(1.6, 9, 16, 1, true); cone.translate(0, -4.5, 0); cone.rotateX(-Math.PI / 2)
    this.beam = new THREE.Mesh(cone, new THREE.MeshBasicMaterial({ color: '#fff0c8', transparent: true, opacity: 0.07, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false })); this.beam.visible = false; this.game.scene.add(this.beam)
    for (let i = 0; i < 2; i++) { const s = P.glowSprite('#ff5040', 5); s.visible = false; this.flareSprites.push(s); this.game.scene.add(s) }
    { const n = this.game.quality.trees < 0.7 ? 40 : 90, pos = new Float32Array(n * 3), R = rng(9)
      for (let i = 0; i < n; i++) { const a = R() * 6.283, r = 4 + R() * 36; pos[i * 3] = Math.cos(a) * r; pos[i * 3 + 1] = 0.25 + R() * 0.9; pos[i * 3 + 2] = Math.sin(a) * r }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
      const tex = (P.glowSprite('#ffffff', 1).material as THREE.SpriteMaterial).map
      this.fog = new THREE.Points(g, new THREE.PointsMaterial({ map: tex, color: '#9fb0b8', size: 9, transparent: true, opacity: 0, depthWrite: false, fog: true }))
      this.fog.frustumCulled = false; this.root.add(this.fog) }
    this.sil = P.glowSprite('#000000', 3); (this.sil.material as THREE.SpriteMaterial).blending = THREE.NormalBlending; this.sil.scale.set(1.1, 2.4, 1); this.sil.visible = false; this.game.scene.add(this.sil)
  }

  /** where the supplies, keys and clues lie this run (from the seed, so both screens agree) */
  private layout() {
    for (const p of this.picks) this.root.remove(p.g)
    this.picks = []
    const R = rng(this.seed * 7919 + 13), shuffle = <T,>(a: T[]) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] } return a }
    const local = (s: Site, x: number, z: number) => { const c = Math.cos(s.yaw), n = Math.sin(s.yaw); return { x: s.x + x * c + z * n, z: s.z - x * n + z * c } }
    const beside = (t: [number, number][], i: number, off: number) => { const a = t[Math.max(0, i - 2)], b = t[Math.min(t.length - 1, i + 2)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, p = t[i]; return { x: p[0] - (b[1] - a[1]) / l * off, z: p[1] + (b[0] - a[0]) / l * off } }
    const ok = (p: Pt) => waterDepth(p.x, p.z) < 0.02 && jungleK(p.x, p.z) > 0.2
    const along = (t: [number, number][], n: number, near?: Pt, within = 1e9) => {
      const out: Pt[] = []
      for (let k = 0; k < 80 && out.length < n; k++) { const p = beside(t, Math.floor(R() * t.length), (R() < 0.5 ? -1 : 1) * (3 + R() * 6)); if (ok(p) && (!near || Math.hypot(p.x - near.x, p.z - near.z) < within) && roadDist(p.x, p.z) > 4) out.push(p) }
      return out
    }
    const inside = (s: Site) => local(s, (R() - 0.5) * 2.4, -0.6 + (R() - 0.5) * 1.4)
    let i = 0
    const put = (kind: Pick['kind'], bitN: number, p: Pt, items = false) => {
      const g = kind === 'key' || kind === 'gatekey' ? P.key() : kind === 'plank' ? P.plank() : kind === 'fuel' ? P.fuelCan() : kind === 'spark' ? P.sparkPlug() : kind === 'map' ? P.mapFragment()
        : kind === 'page' ? P.diary() : kind === 'battery' ? P.battery() : kind === 'flare' ? P.flareItem() : kind === 'decoy' ? P.decoy() : kind === 'compass' ? P.mapFragment() : P.battery()
      const glow = P.glowSprite(kind === 'battery' || kind === 'flare' || kind === 'decoy' ? '#9fd8ff' : '#ffd27a', 1.4); glow.position.y = 0.4; g.add(glow)
      g.position.set(p.x, height(p.x, p.z) + 0.02, p.z); this.root.add(g)
      this.picks.push({ i: i++, kind, bit: bitN, items, x: p.x, z: p.z, g })
    }
    // chapter 2: three keys in the cabins or round the clearing
    const keySpots = shuffle([...CABINS.map(inside), ...[0, 1, 2, 3].map((k) => { const a = k * 1.57 + R(), d = 5 + R() * 3; return { x: VILLAGE_C.x + Math.sin(a) * d, z: VILLAGE_C.z + Math.cos(a) * d } })])
    for (let k = 0; k < 3; k++) put('key', B.KEY + k, keySpots[k])
    put('walkie', B.WALKIE, inside(CHAPEL))
    // chapter 3: planks scattered near the pool
    const b = POOL_BRIDGE, poolC = b ? { x: b.x, z: b.z } : VILLAGE_C
    along([...HOLLOW_TRAIL, ...DEEP_TRAIL], 3, poolC, 60).forEach((p, k) => put('plank', B.PLANK + k, p))
    // chapter 1: a compass at the tower
    put('compass', B.COMPASS, local(TOWER, 1.6, 1.4))
    // chapter 5: the gate key, fuel and a spark plug somewhere along the way
    const far = shuffle([inside(CHAPEL), local(TOWER, -1.5, 1.5), local(CAVE_A, 0, 3), local(CAVE_B, 0, 3), local(JEEP, 2.6, 0), { x: RUINS.x + Math.sin(RUINS.yaw) * 7, z: RUINS.z + Math.cos(RUINS.yaw) * 7 }, ...keySpots.slice(3)])
    put('gatekey', B.GATEKEY, far[0]); put('fuel', B.FUEL, far[1]); put('spark', B.SPARK, far[2])
    // clues and collectibles
    along(DEEP_TRAIL as [number, number][], 3).forEach((p, k) => put('map', B.MAP + k, p))
    along([...HOLLOW_TRAIL, ...DEEP_TRAIL], 2).forEach((p, k) => put('page', B.PAGE + k, p))
    // supplies (their own mask): batteries, flares, decoys along both trails
    along([...HOLLOW_TRAIL, ...DEEP_TRAIL], 14).forEach((p, k) => put(k < 6 ? 'battery' : k < 11 ? 'flare' : 'decoy', k, p, true))
    this.fireOrder = shuffle([0, 1, 2, 3])
    for (const f of this.fires) f.visible = false
    this.syncWorld(true)
  }
  /** put doors, gate, bridge, slab and pickups in line with the masks */
  private syncWorld(snap = false) {
    for (const p of this.picks) p.g.visible = !(p.items ? this.items & bit(p.bit) : this.mask & bit(p.bit))
    const fixed = this.has(B.FIXED), b = POOL_BRIDGE
    BROKEN.b = this.on && b && !fixed ? b : null
    if (this.bridgeOverlay) this.bridgeOverlay.gap.visible = fixed
    this.showWorldBridge(!this.on)
    if (this.has(B.FIRES)) for (const f of this.fires) f.visible = true
    if (this.towerLamp) this.towerLamp.emissiveIntensity = this.has(B.LANTERN) ? 2.2 : 0
    if (snap && this.slab) this.slab.position.y = height(this.slab.position.x, this.slab.position.z) + (this.has(B.SANCTUM) || (this.has(B.FIRES) && this.has(B.LEVERS)) ? -2 : 1.5)
  }
  private bridgeMesh: THREE.Object3D | null | undefined
  private showWorldBridge(v: boolean) {
    if (this.bridgeMesh === undefined) { this.bridgeMesh = null; this.game.scene.traverse((o) => { if (o.userData.bridge && o.userData.bridge === POOL_BRIDGE) this.bridgeMesh = o }) }
    if (this.bridgeMesh) this.bridgeMesh.visible = v
  }
  private solidsOn(on: boolean) { for (const s of [...this.solids, ...this.doors.flatMap((d) => (d.open ? [] : d.solids))]) { if (on) this.solid(s); else this.unsolid(s) } }
  private solid(s: { x: number; z: number; r: number }) { const a = this.game.ctl.solids; if (!a.includes(s)) a.push(s) }
  private unsolid(s: { x: number; z: number; r: number }) { const a = this.game.ctl.solids, i = a.indexOf(s); if (i >= 0) a.splice(i, 1) }

  /* ---------------------------------------------------------------- input ---------------------------------------------------------------- */
  /** stamina, exhaustion and injury shape the movement intent (before the controller) */
  move<T extends { x: number; y: number; run: boolean; fast?: boolean }>(inp: T, dt: number): T {
    if (!this.on) return inp
    const c = this.game.ctl, running = c.speed > 2.8 && !c.flying, hand = this.game.adventure.holding // a jog wears you down, a sprint faster
    if (running) this.stamina = Math.max(0, this.stamina - dt / this.d.sprint * (hand ? 0.55 : 1) * (c.speed > 4.4 ? 1.6 : 1))
    else this.stamina = Math.min(1, this.stamina + dt / (this.injured > 0 ? 16 : 9) * (c.speed < 0.3 ? 1.5 : 1))
    if (this.stamina <= 0 && !this.exhausted) { this.exhausted = true; this.say('Out of breath…') }
    if (this.exhausted && this.stamina > 0.35) this.exhausted = false
    this.holding = this.hide >= 0 && (inp.run || ((inp as { lift?: number }).lift ?? 0) > 0.5) && this.breath > 0 && this.gasp <= 0
    if (this.exhausted || this.injured > 0 || this.hide >= 0) return { ...inp, run: false, ...(this.injured > 0 && this.exhausted ? { fast: false } : {}) }
    return inp
  }
  /** horror keys: L flashlight, R flare, T decoy, V walkie */
  key(k: string) {
    if (!this.on) return false
    if (k === 'l') { this.toggleLight(); return true }
    if (k === 'r') { this.throwFlare(); return true }
    if (k === 't') { this.dropDecoy(); return true }
    if (k === 'v') { this.pingPartner(); return true }
    return false
  }
  toggleLight() { if (this.battery <= 0.01) { this.say('The flashlight is dead. Find a battery.'); return } this.light = !this.light; dread.creak() }
  throwFlare() {
    if (this.flares <= 0) { this.say('No flares left.'); return }
    const c = this.game.ctl, x = c.pos.x + Math.sin(c.yaw) * 4, z = c.pos.z + Math.cos(c.yaw) * 4
    this.flares--; this.myFlare = { x, z, t: 28 }; dread.flare(true); this.mp?.emit('hflare', { x, z }); this.say('A flare. It will not come near the red light.')
  }
  dropDecoy() {
    if (this.decoys <= 0) { this.say('No decoys left.'); return }
    const c = this.game.ctl; this.decoys--; this.placeDecoy(c.pos.x, c.pos.z); this.mp?.emit('hdecoy', { x: c.pos.x, z: c.pos.z }); this.say('The music box plays. Get away from it.')
  }
  pingPartner() {
    if (!this.has(B.WALKIE)) { this.say('You have no walkie-talkie yet. One is in the village chapel.'); return }
    const c = this.game.ctl; this.mp?.emit('hping', { x: c.pos.x, z: c.pos.z }); dread.static(); this.say('Static… you call out on the walkie.')
  }
  private placeDecoy(x: number, z: number) { this.clearDecoy(); const g = P.decoy(); g.position.set(x, height(x, z), z); this.root.add(g); this.decoy = { x, z, t: 16, g } }
  private clearDecoy() { if (this.decoy) { this.root.remove(this.decoy.g); this.decoy = null; dread.musicBox(false) } }
  private clearFake() { if (this.fake) { this.root.remove(this.fake.g); this.fake = null } }

  /** E: whatever is in reach */
  interact() {
    if (!this.on) return false
    if (this.ending) return true
    if (this.hide >= 0) { this.hide = -1; this.game.ctl.posture = 'stand'; this.say('You slip out of hiding.'); return true }
    const a = this.act; if (!a) return false
    a.run(); return true
  }
  /** everything E could do right now, nearest first */
  private actions(): Act[] {
    const out: Act[] = [], c = this.game.ctl.pos, pal = this.partner, near = (p: Pt, r: number) => Math.hypot(p.x - c.x, p.z - c.z) < r
    for (const d of this.doors) {
      const s = d.site, dx = s.x + Math.sin(s.yaw) * (d === this.doors[this.doors.length - 1] ? 4.5 : 2), dz = s.z + Math.cos(s.yaw) * (d === this.doors[this.doors.length - 1] ? 4.5 : 2)
      if (!near({ x: dx, z: dz }, 2.4)) continue
      if (d.locked()) {
        const k = this.count(B.KEY, 3)
        out.push({ x: dx, z: dz, r: 2.4, label: k === 3 ? 'Unlock the chapel (3 keys)' : `Locked. Keys found: ${k} of 3`, run: () => { if (k === 3) { this.setBit(B.CHAPEL); dread.unlock(); this.toggleDoor(d.i, true, true) } else dread.creak() } })
      } else out.push({ x: dx, z: dz, r: 2.4, label: d.open ? 'Close the door' : 'Open the door', run: () => this.toggleDoor(d.i, !d.open, true) })
    }
    this.hides.forEach((h, i) => { if (near(h, 1.6)) out.push({ x: h.x, z: h.z, r: 1.6, label: 'Hide', run: () => this.hideIn(i) }) })
    if (near(TOWER, 4) && !this.has(B.LANTERN)) out.push({ x: TOWER.x, z: TOWER.z, r: 4, label: 'Light the old lantern', run: () => { this.setBit(B.LANTERN); this.say('The lantern catches. Something in the trees turns toward the light.'); this.script = 1; this.mp?.emit('hforce', { x: 1, z: this.game.mySlot }); this.forceLocal('ambush') } })
    if (near(CHAPEL, 4.5) && this.has(B.CHAPEL) && !this.has(B.CHAPEL_DIARY)) out.push({ x: CHAPEL.x, z: CHAPEL.z, r: 4.5, label: 'Read the diary on the altar', run: () => { this.setBit(B.CHAPEL_DIARY); this.showNote('The chapel diary', `"…the bridge planks are scattered by the pool. At the temple the fires must burn in order: ${this.fireOrder.map((n) => ['the north', 'the east', 'the south', 'the west'][n]).join(', ')}. Pull both levers together and she will show you."`) } })
    const b = POOL_BRIDGE
    if (b && !this.has(B.FIXED)) for (const t of [0.36, 0.64]) {
      const p = { x: b.ax + (b.bx - b.ax) * t, z: b.az + (b.bz - b.az) * t }
      if (near(p, 2.2)) { const n = this.count(B.PLANK, 3); out.push({ x: p.x, z: p.z, r: 2.2, label: n === 3 ? 'Mend the bridge (hold still)' : `Planks found: ${n} of 3`, run: () => { if (n === 3) this.startChannel('Mending the bridge…', 5, p, () => { this.setBit(B.FIXED); this.say('The bridge holds. Cross together!') }) } }) }
    }
    if (this.chapter >= 4 || this.has(B.CROSSED)) {
      this.fires.forEach((f, i) => { const w = f.parent!.position; if (!this.has(B.FIRES) && !f.visible && near({ x: w.x, z: w.z }, 2.2)) out.push({ x: w.x, z: w.z, r: 2.2, label: 'Light the brazier', run: () => { this.lightFire(i, true) } }) })
      this.levers.forEach((l, i) => { const w = l.parent!.position; if (!this.has(B.LEVERS) && near({ x: w.x, z: w.z }, 2)) out.push({ x: w.x, z: w.z, r: 2, label: pal ? 'Pull the lever (together!)' : 'Pull the lever', run: () => this.pullLever(i, true) }) })
      if (this.slab && this.has(B.FIRES) && this.has(B.LEVERS)) {
        const s = this.slab.position
        if (!this.has(B.SANCTUM) && near(s, 3.5)) out.push({ x: s.x, z: s.z, r: 3.5, label: 'Read the inscription', run: () => { this.setBit(B.SANCTUM); this.showNote('The sanctum', ORIGIN); dread.bell() } })
        if (this.has(B.SANCTUM) && !this.has(B.LOCKET) && near(s, 3.5)) out.push({ x: s.x, z: s.z, r: 3.5, label: 'Take the locket', run: () => { this.setBit(B.LOCKET); dread.pickup(); this.say('A small gold locket, ice cold. Bring her home… or run.') } })
      }
    }
    if (this.chapter === 5) {
      if (near(EXIT, 4) && !this.has(B.GATE)) out.push({ x: EXIT.x, z: EXIT.z, r: 4, label: this.has(B.GATEKEY) ? 'Unlock the gate' : 'The gate is chained. Find its key.', run: () => { if (this.has(B.GATEKEY)) { this.setBit(B.GATE); dread.unlock() } } })
      if (this.safe() && pal && Math.hypot(pal.pos.x - c.x, pal.pos.z - c.z) > 30) out.push({ x: c.x, z: c.z, r: 99, label: 'Leave without them', run: () => this.end(4) })
      if (near(JEEP, 3.4)) {
        if (!this.has(B.JEEP)) out.push({ x: JEEP.x, z: JEEP.z, r: 3.4, label: this.has(B.FUEL) && this.has(B.SPARK) ? 'Repair the jeep (hold still)' : `The jeep needs ${[!this.has(B.FUEL) && 'fuel', !this.has(B.SPARK) && 'a spark plug'].filter(Boolean).join(' and ')}`, run: () => { if (this.has(B.FUEL) && this.has(B.SPARK)) this.startChannel('Fixing the engine…', 7, JEEP, () => { this.setBit(B.JEEP); this.say('The engine turns over. Get in, both of you!') }) } })
        else if (!this.inJeep) out.push({ x: JEEP.x, z: JEEP.z, r: 3.4, label: 'Get in the jeep', run: () => this.boardJeep() })
      }
      if (this.has(B.LOCKET) && near(SHRINE, 6)) out.push({ x: SHRINE.x, z: SHRINE.z, r: 6, label: pal && Math.hypot(pal.pos.x - SHRINE.x, pal.pos.z - SHRINE.z) > 7 ? 'Return the locket (wait for your partner)' : 'Return the locket', run: () => { if (!pal || Math.hypot(pal.pos.x - SHRINE.x, pal.pos.z - SHRINE.z) < 7) this.end(3) } })
    }
    for (const [a, z] of [[CAVE_A, CAVE_B], [CAVE_B, CAVE_A]] as const) {
      const m = { x: a.x + Math.sin(a.yaw) * 2.4, z: a.z + Math.cos(a.yaw) * 2.4 }
      if (near(m, 2.4)) out.push({ x: m.x, z: m.z, r: 2.4, label: this.count(B.MAP, 3) >= 2 ? 'Crawl through the tunnel' : 'Pitch black. You need two map fragments.', run: () => { if (this.count(B.MAP, 3) >= 2) this.game.cinematic(() => { this.game.teleport(z.x + Math.sin(z.yaw) * 4, z.z + Math.cos(z.yaw) * 4, z.yaw); this.mp?.sendNow(); this.say('You crawl through the dark and come out somewhere else.') }, '', true) } })
    }
    return out.sort((p, q) => Math.hypot(p.x - c.x, p.z - c.z) - Math.hypot(q.x - c.x, q.z - c.z))
  }
  private hideIn(i: number) {
    const h = this.hides[i], c = this.game.ctl
    c.cancel(); c.pos.set(h.x, height(h.x, h.z), h.z); c.posture = 'crouch'; this.hide = i; this.light = false
    this.say('You hold your breath and keep still. E to come out.')
  }
  private startChannel(label: string, T: number, p: Pt, done: () => void) {
    this.channel = { t: 0, T, done, label, x: p.x, z: p.z }
    if (label.startsWith('Mending')) { this.mp?.emit('hforce', { x: 0, z: this.game.mySlot }); this.forceLocal('hunt'); this.say('The hammering carries through the trees… it is coming!') } // the river crossing's big chase
  }
  private boardJeep() {
    const c = this.game.ctl, s = { x: JEEP.x + Math.cos(JEEP.yaw) * (this.game.mySlot ? 0.4 : -0.4), z: JEEP.z - Math.sin(JEEP.yaw) * (this.game.mySlot ? 0.4 : -0.4) }
    c.cancel(); c.pos.set(s.x, height(s.x, s.z) + 0.55, s.z); c.yaw = c.faceYaw = JEEP.yaw; c.posture = 'sit'; this.inJeep = true; this.mp?.sendNow()
    this.say(this.partner ? 'In. Waiting for your partner…' : 'You turn the key.')
  }
  private showNote(title: string, text: string) { this.note = { title, text, t: 14 }; dread.pickup() }

  /* ---------------------------------------------------------------- shared changes ---------------------------------------------------------------- */
  private setBit(b: number) { if (this.has(b)) return; const ch = this.chapter; this.mask |= bit(b); this.afterMask(ch); this.mp?.sendNow() }
  private afterMask(prevCh: number) {
    this.syncWorld()
    const ch = this.chapter
    if (ch !== prevCh && this.on) {
      this.say(ch > prevCh ? `Chapter ${ch}: ${CHAPTERS[ch - 1]}` : '')
      const s = save.get(); if (ch > s.ch) save.set({ ...s, ch })
      this.applyWeather(); this.profile()
    }
  }
  private toggleDoor(i: number, open: boolean, send: boolean) {
    const d = this.doors[i]; if (!d || d.open === open) return
    d.open = open; for (const s of d.solids) { if (open) this.unsolid(s); else this.solid(s) }
    if (open) dread.creak(); else dread.slam()
    if (send) this.mp?.emit('hdoor', { x: i, z: open ? 1 : 0 })
  }
  private lightFire(i: number, send: boolean) {
    if (this.has(B.FIRES)) return
    this.fires[i].visible = true; this.fireSeq.push(i); if (send) this.mp?.emit('hfire', { x: i, z: 1 })
    const k = this.fireSeq.length - 1
    if (this.fireSeq[k] !== this.fireOrder[k]) { // wrong order: every fire dies, and something answers
      this.fireSeq = []; setTimeout(() => { if (!this.has(B.FIRES)) for (const f of this.fires) f.visible = false }, 700); dread.scream(0.3); this.say(this.has(B.CHAPEL_DIARY) ? 'Wrong order. The fires gutter out.' : 'The fires gutter out. The chapel diary told the order…')
      if (send) this.mp?.emit('hfire', { x: 0, z: 0 })
    } else if (this.fireSeq.length === 4) { this.setBit(B.FIRES); this.say('Four fires burn. The stones wait for the levers.') }
  }
  private pullLever(i: number, send: boolean) {
    const now = performance.now() / 1000; this.leverT[i] = now; this.levers[i].rotation.x = 0.6
    if (send) this.mp?.emit('hlever', { x: i })
    setTimeout(() => { if (!this.has(B.LEVERS)) this.levers[i].rotation.x = -0.6 }, (this.partner ? 1500 : 6000))
    const win = this.partner ? 1.6 : 6
    if (Math.abs(this.leverT[0] - this.leverT[1]) < win) { this.setBit(B.LEVERS); this.levers.forEach((l) => (l.rotation.x = 0.6)); this.say('Both levers. The slab grinds down into the earth.') }
    else this.say(this.partner ? 'It springs back. Both levers at the same moment!' : 'It springs back. Pull the other one, quickly!')
  }
  private end(id: number, send = true) {
    if (this.ending) return
    this.ending = id; if (send) this.mp?.emit('hend', { x: id })
    const s = save.get(); if (!s.ends.includes(id)) save.set({ ...s, ends: [...s.ends, id] })
    if (id === 3) { this.game.ghost.reset(9999) } else if (id === 5) dread.grab(); else dread.bell()
  }
  /** Play again from chapter 1, same difficulty */
  again() { this.start(this.diff, 1) }

  /** an event from my partner's screen */
  onEvent(n: string, d: { x?: number; z?: number }) {
    const x = d.x ?? 0, z = d.z ?? 0
    if (n === 'hstart') { this.begin(Math.round(x), Math.floor(z / 8), Math.round(z % 8) || 1); return true }
    if (n === 'hquit') { if (this.on) { this.quit(false); this.say(`${this.mp?.name ?? 'Your partner'} left Nightfall.`) } return true }
    if (!this.on) return n.startsWith('h') && ['hdoor', 'hfire', 'hlever', 'hflare', 'hdecoy', 'hend', 'hping', 'htree', 'hslam', 'hfake', 'hforce'].includes(n)
    switch (n) {
      case 'hdoor': this.toggleDoor(Math.round(x), z > 0.5, false); return true
      case 'hfire': if (z > 0.5) this.lightFire(Math.round(x), false); else { this.fireSeq = []; for (const f of this.fires) f.visible = false } return true
      case 'hlever': this.pullLever(Math.round(x), false); return true
      case 'hflare': this.pFlare = { x, z, t: 28 }; return true
      case 'hdecoy': this.placeDecoy(x, z); return true
      case 'hend': this.end(Math.round(x), false); return true
      case 'hping': this.ping = { x, z, t: 7 }; dread.static(); this.say(`${this.mp?.name ?? 'Your partner'} is calling on the walkie.`); return true
      case 'htree': this.fallTree(x, z); return true
      case 'hslam': this.slam(Math.round(x)); return true
      case 'hfake': this.fakeAt(x, z); return true
      case 'hforce': this.forceLocal(x > 0.5 ? 'ambush' : 'hunt', Math.round(z)); return true
    }
    return false
  }
  private force: { kind: 'hunt' | 'ambush'; slot: number; t: number } | null = null
  private forceLocal(kind: 'hunt' | 'ambush', slot = this.game.mySlot) { this.force = { kind, slot, t: 3 } }

  /** my partner's state message: a run they are in (join it), shared progress, their condition */
  receive(s: NetState) {
    if (s.hs === undefined) return
    if (!s.hs) { this.pflags = 0; return }
    if (!this.on) { if (s.hs !== this.quitSeed) this.begin(s.hs, s.hd ?? 0, 1, s.hm ?? 0) ; else return }
    if (s.hs !== this.seed) return
    const ch = this.chapter, m = this.mask | (s.hm ?? 0), it = this.items | (s.hi ?? 0)
    if (m !== this.mask || it !== this.items) { this.mask = m; this.items = it; this.afterMask(ch) }
    if (s.he && !this.ending) this.end(s.he, false)
    this.pflags = s.hp ?? 0
  }
  /** what my state message carries while I am in a run */
  payload(): Partial<NetState> {
    if (!this.on) return this.quitSeed ? { hs: 0 } : {}
    return { hs: this.seed, hd: this.diff, hm: this.mask, hi: this.items, hp: this.flags(), ...(this.ending ? { he: this.ending } : {}) }
  }
  private flags() { return (this.light ? 1 : 0) | (this.hide >= 0 && !this.exposed ? 2 : 0) | (this.injured > 0 ? 4 : 0) | (this.game.frozen > 0 ? 8 : 0) | (this.inJeep ? 16 : 0) | (this.safe() ? 32 : 0) }
  /** changes the send key so a condition change goes out at once */
  get sendKey() { return this.on ? `${this.mask}|${this.items}|${this.flags()}|${this.ending}` : '' }
  private safe() { return this.has(B.GATE) && Math.hypot(this.game.ctl.pos.x - this.exitOut().x, this.game.ctl.pos.z - this.exitOut().z) < 7 }
  private exitOut() { return { x: EXIT.x - Math.sin(EXIT.yaw) * 7, z: EXIT.z - Math.cos(EXIT.yaw) * 7 } }

  /** extra knowledge for the ghost's brain (the screen that runs it) */
  ghostCtx(c: GhostCtx): GhostCtx {
    if (!this.on) return c
    const [a, b] = c.bodies, pf = this.pflags
    a.light = this.light && this.battery > 0; a.hide = this.exposed ? -1 : this.hide; a.safe = this.safe() || this.inJeep || !!this.ending
    if (b) {
      b.light = !!(pf & 1); b.safe = !!(pf & 32) || !!(pf & 16) || !!this.ending
      b.hide = pf & 2 ? this.nearestHide(b.p) : -1
    }
    const fl = this.myFlare ?? this.pFlare
    const f = this.force && this.force.t > 0 ? this.force : null
    if (f) { const bb = c.bodies.find((q) => q.s === f.slot); if (bb) { c.bodies = [bb, ...c.bodies.filter((q) => q !== bb)] } }
    return { ...c, hides: this.hides, blockers: this.blockers(), flare: fl ? { x: fl.x, z: fl.z } : null, decoy: this.decoy ? { x: this.decoy.x, z: this.decoy.z } : null, route: this.target(), force: f ? f.kind : null }
  }
  /** what blocks the ghost's sight: the horror buildings' walls, doors that are shut, the jungle's trunks (rebuilt when a door moves) */
  private blockers() {
    const key = this.doors.map((d) => (d.open ? 1 : 0)).join('')
    if (key !== this.sightKey || !this.sight.length) { this.sightKey = key; this.sight = [...this.solids, ...this.doors.flatMap((d) => (d.open ? [] : d.solids)), ...this.game.hollow.solids] }
    return this.sight
  }
  private nearestHide(p: Pt) { let bi = -1, bd = 2.5; this.hides.forEach((h, i) => { const d = Math.hypot(h.x - p.x, h.z - p.z); if (d < bd) { bd = d; bi = i } }); return bi }

  /** the ghost changed state (on both screens) */
  ghostState(s: GhostState, prev: GhostState, slot: number) {
    if (!this.on) return
    if ((s === G.STALK || s === G.AMBUSH) && prev === G.HIDDEN) this.silenceT = s === G.AMBUSH ? 0.6 : 5
    if (s === G.AMBUSH && slot === this.game.mySlot) { dread.stinger(); this.fear = Math.min(1, this.fear + 0.45); this.game.shake(0.35) }
    if (s === G.WATCH) this.say('Something is watching from the trees.')
    if (s === G.HUNT && slot === this.game.mySlot) this.fear = Math.min(1, this.fear + 0.3)
    if (s === G.ATTACK && slot === this.game.mySlot) dread.grab()
    if (s === G.HIDDEN && this.script === 2 && this.chapter === 1 && !this.has(B.SURVIVED) && this.has(B.LANTERN)) { this.setBit(B.SURVIVED); this.say('It is gone… for now. Head for the village, north past the pool.') }
    if (s !== G.HIDDEN && this.script === 1) this.script = 2
  }

  /* ---------------------------------------------------------------- the director ---------------------------------------------------------------- */
  private director(dt: number, authority: boolean) {
    const D = this.dir, k = this.d.events * (0.8 + this.chapter * 0.1), c = this.game.ctl.pos, gs = this.game.ghost.state
    for (const key of Object.keys(D) as (keyof typeof D)[]) if (key !== 'trees') D[key] -= dt * (key === 'quiet' ? 1 : k)
    const busy = gs === G.HUNT || gs === G.ATTACK || gs === G.AMBUSH || D.quiet > 0
    // shared events, decided by the screen that runs the ghost
    if (authority && !busy) {
      if (D.tree <= 0 && D.trees < 3 && Math.random() < 0.3) {
        D.tree = 110; const t = Math.random() < 0.5 ? HOLLOW_TRAIL : DEEP_TRAIL, near = t.reduce((b, p, i) => (Math.hypot(p[0] - c.x, p[1] - c.z) < Math.hypot(t[b][0] - c.x, t[b][1] - c.z) ? i : b), 0)
        const p = t[Math.min(t.length - 1, near + 14)]; if (p && Math.hypot(p[0] - c.x, p[1] - c.z) > 12 && Math.hypot(p[0] - c.x, p[1] - c.z) < 50) { this.fallTree(p[0], p[1]); this.mp?.emit('htree', { x: p[0], z: p[1] }); D.trees++ }
      }
      if (D.slam <= 0 && Math.hypot(c.x - VILLAGE_C.x, c.z - VILLAGE_C.z) < 35) { D.slam = 55; const i = Math.floor(Math.random() * this.doors.length); this.slam(i); this.mp?.emit('hslam', { x: i }) }
      if (D.fake <= 0 && this.chapter >= 2 && !this.fake) {
        D.fake = 150; const a = this.game.ctl.yaw + (Math.random() - 0.5), x = c.x + Math.sin(a) * 28, z = c.z + Math.cos(a) * 28
        if (jungleK(x, z) > 0.5 && waterDepth(x, z) < 0.02) { this.fakeAt(x, z); this.mp?.emit('hfake', { x, z }) }
      }
    }
    if (this.fake && !this.fake.sprung && this.game.ghost.state === G.HIDDEN) {
      const p = this.partner, near = (q: Pt) => Math.hypot(q.x - this.fake!.x, q.z - this.fake!.z) < 4
      if (near(c) || (p && near(p.pos))) { this.fake.sprung = true; if (authority) this.forceLocal('ambush', near(c) ? this.game.mySlot : 1 - this.game.mySlot) }
    }
    // my own scares: things only I hear or think I see
    if (busy) return
    if (D.whisper <= 0) { D.whisper = 14 + Math.random() * 14; if (Math.random() < 0.5 + this.fear * 0.4) dread.whisper(Math.random() * 2 - 1) }
    if (D.steps <= 0) { D.steps = 26 + Math.random() * 20; if (Math.random() < 0.5) { dread.footsteps(Math.random() < 0.5 ? -0.8 : 0.8); this.fear = Math.min(1, this.fear + 0.12) } }
    if (D.scream <= 0) { D.scream = 60 + Math.random() * 60; dread.scream(0.6 + Math.random() * 0.4) }
    if (D.flicker <= 0) { D.flicker = 22 + Math.random() * 20; if (this.light) this.flickerT = 1.6 }
    if (D.halluc <= 0 && this.sil) {
      D.halluc = 45 + Math.random() * 45
      if (Math.random() < 0.35 + this.fear * 0.4) { const yaw = this.game.cam.camYaw + (Math.random() - 0.5) * 0.9, d = 22 + Math.random() * 10, x = c.x + Math.sin(yaw) * d, z = c.z + Math.cos(yaw) * d; this.sil.position.set(x, height(x, z) + 1.2, z); this.silT = 0.45 }
    }
  }
  private fallTree(x: number, z: number) {
    const t = P.fallenTree(9), near = [...HOLLOW_TRAIL, ...DEEP_TRAIL].reduce((b, p) => (Math.hypot(p[0] - x, p[1] - z) < Math.hypot(b[0] - x, b[1] - z) ? p : b))
    const yaw = Math.atan2(near[0] - x, near[1] - z) || this.game.ctl.yaw
    t.group.position.set(x, height(x, z), z); t.group.rotation.y = yaw; t.group.userData.fallen = true; this.root.add(t.group)
    const c = Math.cos(yaw), s = Math.sin(yaw)
    for (const o of t.solids) { const w = { x: x + o.x * c + o.z * s, z: z - o.x * s + o.z * c, r: o.r }; this.dynSolids.push(w); this.solid(w) }
    dread.thunderNear(); this.game.shake(0.25)
    if (Math.hypot(this.game.ctl.pos.x - x, this.game.ctl.pos.z - z) < 60) this.say('A crack, a roar: a tree comes down across the path.')
  }
  private slam(i: number) {
    const d = this.doors[i]; if (!d) return
    if (d.open) this.toggleDoor(i, false, false); else dread.slam()
    const g = this.cabinGlow[i]; if (g) { g.emissiveIntensity = 3; setTimeout(() => { g.emissiveIntensity = 0 }, 5000) }
  }
  private fakeAt(x: number, z: number) {
    this.clearFake(); const g = P.glowSprite('#ffcf70', 6); g.position.set(x, height(x, z) + 1.4, z); this.root.add(g)
    this.fake = { x, z, t: 60, g, sprung: false }
    if (Math.hypot(this.game.ctl.pos.x - x, this.game.ctl.pos.z - z) < 50) this.say('A warm light ahead. A lantern, still burning… someone safe?')
  }

  /* ---------------------------------------------------------------- per frame ---------------------------------------------------------------- */
  /** where the current objective is (for the compass and for ambushes on your way) */
  private target(): Pt | null {
    const ch = this.chapter, b = POOL_BRIDGE, open = (bb: number, i: Pick['kind']) => this.picks.find((p) => p.kind === i && !this.has(p.bit) && p.bit >= bb)
    if (ch === 1) return this.has(B.LANTERN) ? null : TOWER
    if (ch === 2) { const k = open(B.KEY, 'key'); return this.count(B.KEY, 3) === 3 ? CHAPEL : k ?? VILLAGE_C }
    if (ch === 3) { if (this.count(B.PLANK, 3) < 3) return open(B.PLANK, 'plank') ?? (b ? { x: b.x, z: b.z } : null); return b ? (this.has(B.FIXED) ? { x: b.bx, z: b.bz } : { x: b.x, z: b.z }) : null }
    if (ch === 4) return RUINS
    if (this.has(B.GATE)) return this.exitOut()
    if (this.has(B.GATEKEY)) return EXIT
    return open(B.GATEKEY, 'gatekey') ?? EXIT
  }

  update(dt: number, t: number, authority: boolean) {
    if (!this.on) return
    const g = this.game, c = g.ctl, pal = this.partner
    // supplies and clues: walk over them
    for (const p of this.picks) {
      if (!p.g.visible) continue
      p.g.rotation.y += dt
      if (Math.hypot(p.x - c.pos.x, p.z - c.pos.z) < 1.3) this.take(p)
    }
    // chapter 3's crossing: both on the far bank
    const b = POOL_BRIDGE
    if (b && this.has(B.FIXED) && !this.has(B.CROSSED)) {
      const far = (p: Pt) => Math.hypot(p.x - b.bx, p.z - b.bz) < 9
      if (far(c.pos) && (!pal || far(pal.pos))) { this.setBit(B.CROSSED); this.say('Across. The temple ruins lie south, past the jeep road.') }
      else if (far(c.pos) && pal && (this.warnT -= dt) <= 0) { this.warnT = 8; this.say(`Wait for ${this.mp?.name ?? 'your partner'} on the far bank.`) }
    }
    // the escape: both through the open gate, or both in the mended jeep
    if (this.chapter === 5 && !this.ending) {
      const pin = !!(this.pflags & 32), pj = !!(this.pflags & 16)
      if (this.safe() && (!pal || pin)) this.end(1)
      if (this.inJeep && this.has(B.JEEP) && (!pal || pj)) this.end(2)
      if (pal && g.frozen > 0 && g.pFrozenSecs > 0) this.end(5)
    }
    if (this.inJeep && Math.hypot(c.pos.x - JEEP.x, c.pos.z - JEEP.z) > 3) this.inJeep = false
    if (this.hide >= 0) { const h = this.hides[this.hide]; if (Math.hypot(h.x - c.pos.x, h.z - c.pos.z) > 0.8) { this.hide = -1 } }
    // a held action (mending, repairing): standing still fills it, moving breaks it
    if (this.channel) {
      if (c.speed > 0.6 || Math.hypot(c.pos.x - this.channel.x, c.pos.z - this.channel.z) > 3.5 || g.frozen > 0) { this.channel = null; this.say('Interrupted.') }
      else if ((this.channel.t += dt) >= this.channel.T) { const d = this.channel.done; this.channel = null; d() }
    }
    this.injured = Math.max(0, this.injured - dt)
    if (this.note && (this.note.t -= dt) <= 0) this.note = null
    if (this.warn && (this.warn.t -= dt) <= 0) this.warn = null
    if (this.ping && (this.ping.t -= dt) <= 0) this.ping = null
    if (this.force && (this.force.t -= dt) <= 0) this.force = null
    // flashlight: a real spot light from the chest along the camera, draining its battery, flickering when it is near
    const gh = g.ghost, gd = gh.visible ? gh.dist(c.pos) : 99
    { // hiding: close by, it hears you breathe unless you hold it; run out and you gasp
      const B = [5.5, 4.6, 3.8][this.diff] ?? 5
      if (this.hide >= 0 && this.holding) { this.breath = Math.max(0, this.breath - dt / B); if (this.breath <= 0) { this.gasp = 2.5; this.holding = false; this.say('You gasp for air!'); dread.nearMiss() } }
      else this.breath = Math.min(1, this.breath + dt / (this.gasp > 0 ? 6 : 3))
      this.gasp = Math.max(0, this.gasp - dt)
      const was = this.exposed
      this.exposed = this.hide >= 0 && (this.gasp > 0 || (gd < 6.5 && !this.holding))
      if (this.exposed !== was) this.mp?.sendNow()
    }
    if (this.light) { this.battery = Math.max(0, this.battery - dt / this.d.battery); if (this.battery <= 0) { this.light = false; this.say('The flashlight dies.') } }
    this.flickerT = Math.max(this.flickerT - dt, gd < 18 && gh.state >= G.SEARCH && gh.state <= G.ATTACK ? 0.3 : 0)
    if (this.spot) {
      const on = this.light && this.battery > 0, flick = this.flickerT > 0 ? (Math.random() < 0.35 ? 0 : 0.5 + Math.random() * 0.5) : 1, weak = this.battery < 0.15 ? 0.45 + this.battery * 3 : 1
      const fy = g.cam.camYaw, hy = c.pos.y + 1.35
      this.spot.position.set(c.pos.x + Math.sin(fy) * 0.3, hy, c.pos.z + Math.cos(fy) * 0.3)
      this.spot.target.position.set(c.pos.x + Math.sin(fy) * 12, hy - 1.6, c.pos.z + Math.cos(fy) * 12); this.spot.target.updateMatrixWorld()
      this.spot.intensity = on ? 38 * flick * weak : 0
    }
    if (this.beam) { const on = !!(this.pflags & 1) && !!pal; this.beam.visible = on; if (on && pal) { this.beam.position.set(pal.pos.x, pal.pos.y + 1.35, pal.pos.z); this.beam.rotation.set(0.12, pal.yaw, 0, 'YXZ') } }
    // flares and the decoy
    const fl = (f: { x: number; z: number; t: number } | null, i: number) => { const s = this.flareSprites[i]; if (!f) { s.visible = false; return null } f.t -= dt; if (f.t <= 0) { s.visible = false; return null } s.visible = true; s.position.set(f.x, height(f.x, f.z) + 0.4, f.z); s.scale.setScalar(4 + Math.sin(t * 23) * 0.6); return f }
    this.myFlare = fl(this.myFlare, 0); this.pFlare = fl(this.pFlare, 1)
    if (!this.myFlare) dread.flare(false)
    if (this.flareLight) { const f = this.myFlare; this.flareLight.intensity = f ? 9 + Math.sin(t * 31) * 2 : 0; if (f) this.flareLight.position.set(f.x, height(f.x, f.z) + 0.6, f.z) }
    if (this.decoy) { this.decoy.t -= dt; dread.musicBox(this.decoy.t > 0 && Math.hypot(this.decoy.x - c.pos.x, this.decoy.z - c.pos.z) < 40); if (this.decoy.t <= 0) this.clearDecoy() }
    if (this.fake && (this.fake.t -= dt) <= 0) this.clearFake()
    if (this.sil) { this.silT -= dt; this.sil.visible = this.silT > 0 }
    // fear: the ghost close, the dark, being alone; it eases off slowly
    const hunted = gh.state === G.HUNT && gh.target === g.mySlot, pd = pal ? Math.hypot(pal.pos.x - c.pos.x, pal.pos.z - c.pos.z) : 0
    const want = Math.max(gd < 30 ? (1 - gd / 30) * 0.9 : 0, hunted ? 0.75 : 0, !this.light ? 0.18 : 0.08, pal && pd > 35 ? 0.35 : 0, g.frozen > 0 ? 1 : 0)
    this.fear += (want - this.fear) * (1 - Math.exp(-dt * (want > this.fear ? 2 : 0.25)))
    if (this.game.adventure.holding) this.fear *= 1 - dt * 0.3
    // a near miss: it was on me and I got away
    if (hunted && gd < 2.4) this.wasClose = true
    if (this.wasClose && (gd > 5 || !hunted)) { this.wasClose = false; if (g.frozen <= 0 && gh.state !== G.ATTACK) { dread.nearMiss(); g.shake(0.3); this.fear = Math.min(1, this.fear + 0.25); this.say('Too close…') } }
    if (pal && pd > 35 && (this.warnT -= dt) <= 0) { this.warnT = 20; this.warn = { text: `You are ${Math.round(pd)} m apart. Stay close.`, t: 5 } }
    this.silenceT = Math.max(0, this.silenceT - dt)
    // darkness grows through the night; fog hugs the ground round me
    const dk = this.d.dark * (0.75 + 0.06 * this.chapter) * Math.max(0.3, jungleK(c.pos.x, c.pos.z) * 1.2)
    this.dreadK += (Math.min(1, dk) - this.dreadK) * (1 - Math.exp(-dt * 0.4)); g.atmo.setDread(this.dreadK)
    if (this.fog) { this.fog.position.set(c.pos.x, height(c.pos.x, c.pos.z), c.pos.z); (this.fog.material as THREE.PointsMaterial).opacity = 0.16 * this.dreadK }
    dread.set({ fear: this.fear, chase: hunted ? 1 : gh.state === G.HUNT ? 0.5 : 0, near: gh.visible ? Math.max(0, 1 - gd / 28) : 0, breath: this.exhausted ? 1 : this.stamina < 0.3 ? 0.5 : 0, silence: this.silenceT > 0 ? 1 : 0, wind: 0.4 + 0.3 * Math.sin(t * 0.1) })
    // doors swing
    for (const d of this.doors) { d.k += ((d.open ? 1 : 0) - d.k) * (1 - Math.exp(-dt * 5)); d.pivot.rotation.y = -1.7 * d.k }
    for (let i = 0; i < 2; i++) { const l = this.gateLeaves[i]; if (l) l.rotation.y += ((this.has(B.GATE) ? (i ? 1.4 : -1.4) : 0) - l.rotation.y) * (1 - Math.exp(-dt * 1.5)) }
    if (this.has(B.GATE)) for (const s of this.gateSolids) this.unsolid(s)
    if (this.slab) { const down = this.has(B.FIRES) && this.has(B.LEVERS), y0 = height(this.slab.position.x, this.slab.position.z), want2 = y0 + (down ? -2 : 1.5); this.slab.position.y += (want2 - this.slab.position.y) * (1 - Math.exp(-dt * 0.8)) }
    this.director(dt, authority)
    this.act = this.ending || this.hide >= 0 ? null : this.actions()[0] ?? null
    // my condition changed: send it now
    const f = this.flags(); if (f !== this.sentFlags) { this.sentFlags = f; this.mp?.sendNow() }
  }
  private warnT = 0
  private take(p: Pick) {
    if (p.items) { this.items |= bit(p.bit); if (p.kind === 'battery') { this.battery = Math.min(1, this.battery + 0.55); this.say('A battery. The flashlight brightens.') } else if (p.kind === 'flare') { this.flares++; this.say('A flare (R).') } else { this.decoys++; this.say('A wind-up music box (T): it will draw the ghost.') } dread.pickup(); p.g.visible = false; this.mp?.sendNow(); return }
    const names: Record<string, string> = { key: 'An old iron key.', plank: 'A bridge plank.', gatekey: 'A heavy key stamped GATE.', fuel: 'A can of fuel.', spark: 'A spark plug.', map: 'A torn piece of map.', compass: 'A compass. It points the way (the HUD arrow).', walkie: 'A walkie-talkie (V calls your partner).' }
    if (p.kind === 'page') this.showNote('A diary page', PAGES[p.bit - B.PAGE])
    else this.say(names[p.kind] ?? 'Something.')
    dread.pickup(); this.setBit(p.bit)
  }

  view(): HorrorView | null {
    if (!this.on) return null
    const g = this.game, c = g.ctl.pos, ch = this.chapter, pal = this.partner, b = (n: number) => this.has(n)
    const k = this.count(B.KEY, 3), pl = this.count(B.PLANK, 3)
    const obj: { text: string; done: boolean }[] =
      ch === 1 ? [{ text: 'Reach the old watchtower and light its lantern', done: b(B.LANTERN) }, { text: 'Survive what comes', done: b(B.SURVIVED) }]
      : ch === 2 ? [{ text: `Find the three village keys (${k}/3)`, done: k === 3 }, { text: 'Unlock the chapel', done: b(B.CHAPEL) }, { text: 'Read the diary on its altar', done: b(B.CHAPEL_DIARY) }]
      : ch === 3 ? [{ text: `Find planks near the pool (${pl}/3)`, done: pl === 3 }, { text: 'Mend the broken bridge', done: b(B.FIXED) }, { text: pal ? 'Cross it together' : 'Cross it', done: b(B.CROSSED) }]
      : ch === 4 ? [{ text: 'Light the temple fires in the diary\'s order', done: b(B.FIRES) }, { text: pal ? 'Pull both levers at once' : 'Pull both levers quickly', done: b(B.LEVERS) }, { text: 'Read the sanctum inscription', done: b(B.SANCTUM) }, { text: 'Take the locket', done: b(B.LOCKET) }]
      : [{ text: b(B.GATE) ? 'Through the open gate, together' : b(B.GATEKEY) ? 'Unlock the north gate' : 'Find the gate key', done: false }, { text: b(B.JEEP) ? 'Both into the jeep' : `Or mend the jeep (fuel ${b(B.FUEL) ? '✓' : '·'} spark ${b(B.SPARK) ? '✓' : '·'})`, done: false }, { text: 'Or bring the locket home to the shrine', done: false }]
    const tg = this.target(), cy = g.cam.camYaw
    const pd = pal ? Math.hypot(pal.pos.x - c.x, pal.pos.z - c.z) : 0, pf = this.pflags
    return {
      on: true, chapter: ch, chapterName: CHAPTERS[ch - 1], diff: this.d.name, objectives: obj,
      stamina: this.stamina, exhausted: this.exhausted, battery: this.battery, light: this.light, flares: this.flares, decoys: this.decoys,
      injured: this.injured > 0, frozen: Math.max(0, g.frozen), hiding: this.hide >= 0, fear: this.fear, breath: this.breath, holding: this.holding, close: this.hide >= 0 && g.ghost.visible && g.ghost.dist(g.ctl.pos) < 9,
      prompt: this.channel ? this.channel.label : this.act?.label ?? null, note: this.note ? { title: this.note.title, text: this.note.text } : null,
      partner: pal ? { name: this.mp!.name, dist: pd, cond: pf & 8 ? 'frozen!' : pf & 4 ? 'hurt' : pf & 2 ? 'hiding' : pf & 32 ? 'safe' : pf & 16 ? 'in the jeep' : 'ok' } : null,
      compass: b(B.COMPASS) && tg ? Math.atan2(tg.x - c.x, tg.z - c.z) - cy : null,
      ping: this.ping ? Math.atan2(this.ping.x - c.x, this.ping.z - c.z) - cy : null, walkie: b(B.WALKIE),
      ending: this.ending ? { id: this.ending, ...ENDINGS[this.ending] } : null, warn: this.warn?.text ?? null,
      channel: this.channel ? this.channel.t / this.channel.T : 0,
    }
  }
}
