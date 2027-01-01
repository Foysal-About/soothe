// Silent Maze: the horror survival mode. Its own scene, camera and lights on the game's one renderer; the open world is not
// stepped or drawn while it runs (Game.loop hands each frame here). First person: you run a labyrinth with a flashlight on
// a plasma gun while its hunter (and, on some maps, worse) hunts you. Find the three access items (each opens the next
// locked door), reach the exit, open it and survive until it lets you out. The hunter gets faster and sharper the longer
// you last. Plasma bolts stun what they hit; adrenaline shots make you briefly faster than anything down there.
import * as THREE from 'three'
import { FOG_FX } from '../fog'
import { buzz, type Input } from '../input'
import { getSettings } from '../../settings'
import type { Space } from '../../audio/core'
import { CELL, DOOR, EXIT, LOCK, cx, cz, edgeMid, generate, type Layout } from './gen'
import { MazeMap } from './map'
import { DIFFS, MAPS, ZONES, genOpts, type Diff, type MapDef, type Theme } from './config'
import { buildLevel, type DoorView, type Level } from './level'
import { releaseTextures } from './textures'
import { Crawler, Hunter, Watcher, angDiff, type AIWorld, type Creature, type Cue, type Noise } from './ai'
import { BeastView, CrawlerView, Silhouette, StalkerView, WatcherView, releaseFlesh, type Look } from './creatures'
import { MazeAudio, type Sfx } from './audio'
import { bestKey, records, saveRecords } from './records'

export interface MazeOptions { map: string; diff: string; seed?: number }
export type MazePhase = 'play' | 'paused' | 'dying' | 'dead' | 'escaping' | 'escaped'
export interface MazeView {
  phase: MazePhase; map: string; tag: string; diff: string; zone: string; seed: number; hunter: string; key: string
  hp: number; stamina: number; exhausted: boolean; battery: number; light: boolean; crouch: boolean
  /** seconds of adrenaline left (0 = none) */
  boost: number
  inv: { battery: number; medkit: number; cell: number; boost: number; card: number }
  objective: string; hint: string
  prompt: { text: string; key: string; ok: boolean } | null
  msg: { id: number; text: string; kind: 'pa' | 'tip' | 'warn' } | null
  hurt: number; fear: number; chased: boolean; cooldown: number; time: number; rage: number
  end: { escaped: boolean; title: string; cause: string; time: number; best: number | null; newBest: boolean; cards: number; shots: number; hits: number } | null
}

const EYE = 1.62, EYE_C = 1.02, EYE_V = 0.58, RAD = 0.3, WALK = 2.1, RUN = 4.6, SNEAK = 1.15, BOOST = 1.38, BOOST_T = 8, BOLT_V = 30
const LAMP_I = { tube: 9, red: 2.6, amber: 2, green: 2.2 }, LAMP_D = { tube: 9, red: 6, amber: 5, green: 5.5 }
const CARD_NAME = ['', 'green', 'amber', 'red']

/** a soft flashlight cookie: bright core, a faint ring, a little lens dirt */
function cookie() {
  const n = 128, c = document.createElement('canvas'); c.width = c.height = n
  const g = c.getContext('2d')!, gr = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2)
  gr.addColorStop(0, '#fff'); gr.addColorStop(0.32, '#f2f2f2'); gr.addColorStop(0.5, '#8a8a8a'); gr.addColorStop(0.62, '#a8a8a8'); gr.addColorStop(0.8, '#3a3a3a'); gr.addColorStop(1, '#000')
  g.fillStyle = gr; g.fillRect(0, 0, n, n)
  for (let i = 0; i < 14; i++) { g.fillStyle = `rgba(0,0,0,${0.012 + Math.random() * 0.02})`; g.beginPath(); g.arc(n / 2 + (Math.random() - 0.5) * n * 0.5, n / 2 + (Math.random() - 0.5) * n * 0.5, 6 + Math.random() * 10, 0, 6.3); g.fill() } // faint smudges on the lens
  return new THREE.CanvasTexture(c)
}

/** dust hanging in the air that only shows inside the beam (one draw call, wrapped round the camera in the shader) */
function dust(n: number, tint: string) {
  const p = new Float32Array(n * 3); for (let i = 0; i < p.length; i++) p[i] = Math.random() * 8
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3))
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uCam: { value: new THREE.Vector3() }, uL: { value: new THREE.Vector3() }, uD: { value: new THREE.Vector3(0, 0, 1) }, uK: { value: 0 }, uT: { value: 0 }, uC: { value: new THREE.Color(tint) } },
    vertexShader: `uniform vec3 uCam; uniform vec3 uL; uniform vec3 uD; uniform float uK; uniform float uT; varying float vA;
      void main() { vec3 p = position + vec3(sin(uT * .13 + position.y) * .3, sin(uT * .07 + position.x) * .2, cos(uT * .11 + position.z) * .3);
        p = mod(p - uCam + 4., 8.) - 4. + uCam; vec3 v = p - uL; float d = length(v), c = dot(v / max(d, .001), uD);
        vA = .12 + uK * smoothstep(.9, .97, c) * clamp(1. - d / 7., 0., 1.) * smoothstep(.3, 1., d);
        vec4 mv = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * mv; gl_PointSize = 26. / -mv.z; }`,
    fragmentShader: `uniform vec3 uC; varying float vA; void main() { float r = length(gl_PointCoord - .5); gl_FragColor = vec4(uC * vA * smoothstep(.5, .1, r) * .5, 1.); }`,
  })
  const pts = new THREE.Points(g, m); pts.frustumCulled = false; return pts
}

/** the plasma gun held low on the right, drawn in its own pass over the view so it never clips into a wall */
function gunModel() {
  const root = new THREE.Group(), geos: THREE.BufferGeometry[] = [], mats: THREE.Material[] = []
  const M = (o: THREE.MeshStandardMaterialParameters) => { const m = new THREE.MeshStandardMaterial(o); mats.push(m); return m }
  const body = M({ color: '#2b2f32', metalness: 0.7, roughness: 0.42 }), trim = M({ color: '#6b7378', metalness: 0.8, roughness: 0.3 }), grip = M({ color: '#141516', roughness: 0.85 })
  const coil = new THREE.MeshBasicMaterial({ color: '#4cc8ff', toneMapped: false }), lens = new THREE.MeshBasicMaterial({ color: '#fff1d6', toneMapped: false }), cellLed = new THREE.MeshBasicMaterial({ color: '#4cc8ff', toneMapped: false }); mats.push(coil, lens, cellLed)
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0) => { geos.push(g); const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.x = rx; root.add(o); return o }
  add(new THREE.BoxGeometry(0.068, 0.078, 0.3), body, 0, 0, 0)
  add(new THREE.BoxGeometry(0.05, 0.03, 0.26), trim, 0, 0.05, -0.01)
  add(new THREE.CylinderGeometry(0.02, 0.024, 0.22, 14).rotateX(Math.PI / 2), trim, 0, 0.012, -0.24)
  for (let i = 0; i < 3; i++) add(new THREE.TorusGeometry(0.031, 0.007, 8, 18), coil, 0, 0.012, -0.17 - i * 0.045)
  add(new THREE.BoxGeometry(0.046, 0.13, 0.06), grip, 0, -0.085, 0.085, 0.32)
  add(new THREE.CylinderGeometry(0.017, 0.017, 0.1, 12).rotateX(Math.PI / 2), body, 0, -0.05, -0.17)
  const ln = add(new THREE.CircleGeometry(0.014, 12), lens, 0, -0.05, -0.2205); ln.rotation.y = Math.PI
  add(new THREE.BoxGeometry(0.004, 0.018, 0.11), cellLed, 0.035, 0.0, 0.02)
  return { root, coil, lens, cellLed, dispose: () => { for (const g of geos) g.dispose(); for (const m of mats) m.dispose() } }
}

export class MazeMode {
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(72, 1, 0.05, 60)
  readonly def: MapDef; readonly th: Theme; readonly diff: Diff; readonly seed: number
  readonly L: Layout; readonly map: MazeMap; readonly level: Level
  phase: MazePhase = 'play'
  private renderer: THREE.WebGLRenderer; private input: Input; private touch: boolean; private lite: boolean
  private audio: MazeAudio
  // the player
  private pos = { x: 0, z: 0 }; private vel = { x: 0, z: 0 }; yaw = 0; pitch = 0; private eye = EYE; private roll = 0
  hp = 100; private stamina = 1; private exhausted = false; private sprintRest = 0; battery = 1; light = true; private crouch = false; private cPrev = false
  inv = { battery: 0, medkit: 0, cell: 0, boost: 0, card: 0 }
  private boostT = 0; private iframes = 0; private hurtK = 0; private shake = 0; private heal = 0; private bob = 0; private foot = 0; private cool = 0
  private cell = -1; private heat: number[] = []; private seenZone = new Set<number>()
  private time = 0; private dieT = 0; private cause = ''; private killer: Creature | null = null; private shots = 0; private hits = 0
  // the maze
  private lampB: Float32Array; private lampT: Float32Array; private broken: Uint8Array; private flicky: Uint8Array; private lampDelay: Float32Array
  private outage = 0; private outAt = { x: 0, z: 0 }; private cellLit: Float32Array; private litDirty = true
  private pool: { l: THREE.PointLight; i: number }[] = []; private poolT = 0
  private exitState = 0; private exitT = 0; private alarmT = 0
  private doorT = new Map<number, number>()
  // what hunts you
  private hunters: Hunter[] = []; private watcher: Watcher | null = null; private crawler: Crawler | null = null
  private views: { c: Creature; v: StalkerView | BeastView | WatcherView | CrawlerView }[] = []
  private noises: Noise[] = []; private world: AIWorld
  private sil: Silhouette; private silT = 0; private silBurn = 0; private lookCtx: Look = { shine: 0, px: 0, pz: 0 }
  private scareT = 28; private stingT = 0; private calmT = 0; private senseT = 0; private beaconT = 2
  // looks
  private spot: THREE.SpotLight; private spotTarget = new THREE.Object3D(); private fdir = new THREE.Vector3(0, 0, 1); private zap: THREE.PointLight
  private torch: THREE.Group; private motes: THREE.Points; private cookieTex: THREE.Texture | null = null
  private gunScene = new THREE.Scene(); private gunCam = new THREE.PerspectiveCamera(55, 1, 0.01, 5); private gun: ReturnType<typeof gunModel>; private gunHemi: THREE.HemisphereLight
  private recoil = 0; private swayX = 0; private swayY = 0; private lastYaw = 0; private lastPitch = 0; private fov = 72; private fovK = 0
  private bolt: { x: number; y: number; z: number; dx: number; dz: number; t: number } | null = null
  private boltMesh: THREE.Sprite; private boltLight: THREE.PointLight
  private msgs: { id: number; text: string; kind: 'pa' | 'tip' | 'warn'; until: number } | null = null
  private cullT = 0
  private v3 = new THREE.Vector3(); private v4 = new THREE.Vector3()

  constructor(renderer: THREE.WebGLRenderer, input: Input, o: MazeOptions, q: { lite: boolean; shadows: boolean; aniso: number }) {
    this.renderer = renderer; this.input = input; this.lite = q.lite
    this.touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
    this.def = MAPS.find((f) => f.id === o.map) ?? MAPS[0]; this.th = this.def.theme; this.diff = DIFFS.find((d) => d.id === o.diff) ?? DIFFS[1]
    this.seed = o.seed || this.def.seed || ((Math.random() * 1e9) | 0) + 1
    this.L = generate(genOpts(this.def, this.diff, this.seed)); this.map = new MazeMap(this.L)
    this.level = buildLevel(this.L, this.map, this.th, { lite: q.lite, aniso: q.aniso })
    const L = this.L, N = L.lamps.length, th = this.th
    this.lampB = new Float32Array(N); this.lampT = new Float32Array(N); this.broken = new Uint8Array(N); this.flicky = new Uint8Array(N); this.lampDelay = new Float32Array(N); this.cellLit = new Float32Array(L.W * L.H)
    L.lamps.forEach((l, i) => {
      const r = Math.abs(Math.sin(i * 12.9898 + this.seed) * 43758.5453) % 1, r2 = Math.abs(Math.sin(i * 78.233 + this.seed) * 12543.87) % 1
      if (l.kind === 'tube') { this.broken[i] = r > th.tubeOn ? 1 : 0; this.flicky[i] = r2 < th.flicker ? 1 : 0 }
      else if (l.kind === 'red') { this.broken[i] = r > th.red / 0.2 ? 1 : 0; this.flicky[i] = r2 < 0.3 ? 1 : 0 }
    })

    // the scene: fog that swallows anything the light does not reach, a whisper of fill light so the dark has shape
    this.scene.background = new THREE.Color(th.fog)
    this.scene.fog = new THREE.FogExp2(th.fog, th.fogD * (q.lite ? 1.15 : 1))
    this.scene.add(new THREE.HemisphereLight(th.sky, th.ground, this.diff.ambient * (th.id === 'backrooms' ? 3 : 1)), this.level.group)
    const n = q.lite ? 3 : 6
    for (let i = 0; i < n; i++) { const l = new THREE.PointLight('#ffffff', 0, 8, 2); this.scene.add(l); this.pool.push({ l, i: -1 }) }
    this.zap = new THREE.PointLight('#7fd4ff', 0, 12, 2); this.scene.add(this.zap)
    // the flashlight, mounted under the gun's barrel, swinging a beat behind the view
    this.spot = new THREE.SpotLight('#ffe7c2', 0, 30, 0.5, 0.55, 1.7); this.spot.target = this.spotTarget
    if (q.shadows) { this.spot.castShadow = true; this.spot.shadow.mapSize.set(1024, 1024); this.spot.shadow.camera.near = 0.15; this.spot.shadow.camera.far = 30; this.spot.shadow.bias = -0.0006; this.spot.shadow.normalBias = 0.02; this.cookieTex = cookie(); this.spot.map = this.cookieTex }
    this.scene.add(this.spot, this.spotTarget, this.camera)
    this.torch = new THREE.Group(); this.torch.position.set(0.17, -0.2, -0.32); this.camera.add(this.torch)
    this.motes = dust(q.lite ? 120 : 260, th.id === 'backrooms' ? '#fff0c0' : th.id === 'dino' ? '#d8ffc0' : '#fff2d8'); this.scene.add(this.motes)
    // the bolt: a hot blue spark with its own light
    { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!, gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.2, 'rgba(140,220,255,.95)'); gr.addColorStop(0.5, 'rgba(60,150,255,.35)'); gr.addColorStop(1, 'rgba(40,120,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64)
      this.boltMesh = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })); this.boltMesh.scale.setScalar(0.55); this.boltMesh.visible = false }
    this.boltLight = new THREE.PointLight('#6fc8ff', 0, 9, 2); this.scene.add(this.boltMesh, this.boltLight)
    // the gun, in its own little scene
    this.gun = gunModel(); this.gun.root.position.set(0.19, -0.2, -0.42)
    this.gunHemi = new THREE.HemisphereLight('#9aa8b8', '#1a1410', 0.4)
    const gd = new THREE.DirectionalLight('#fff0dc', 0.6); gd.position.set(-1, 2, 1)
    this.gunScene.add(this.gun.root, this.gunHemi, gd)

    // what hunts you
    const H = this.def.hunter
    for (let i = 0; i < H.count; i++) this.addHunter()
    if (this.def.extras.includes('watcher')) { this.watcher = new Watcher(); this.views.push({ c: this.watcher, v: new WatcherView(q.lite) }) }
    if (this.def.extras.includes('crawler')) { this.crawler = new Crawler(); this.views.push({ c: this.crawler, v: new CrawlerView(q.lite) }) }
    this.sil = new Silhouette(q.lite); this.scene.add(this.sil.root)
    for (const v of this.views) this.scene.add(v.v.root)

    // the player starts in the first room
    const sc = this.map.center(L.start); this.pos.x = sc.x; this.pos.z = sc.z; this.yaw = L.startYaw; this.cell = L.start; this.lastYaw = this.yaw
    Object.assign(this.inv, this.diff.kit)
    this.audio = new MazeAudio(this.map)

    this.world = {
      map: this.map, diff: this.diff, threat: 0, noises: this.noises, heat: this.heat,
      me: { x: 0, z: 0, vx: 0, vz: 0, crouch: false, light: true, dead: false },
      lit: (x, z) => this.lit(x, z), beam: (x, y, z) => this.beam(x, y, z), seen: (c) => this.sees(c), rand: Math.random,
      hit: (c, d, how) => this.hurt(c, d, how), cue: (c, s) => this.cue(c, s), force: (e, loud) => this.forceDoor(e, loud),
    }
    // the hunters start far off in the first zone, standing still for a few seconds (the grace), then they begin their rounds
    this.hunters.forEach((h, i) => { const c = this.farCell(L.start, 8 + i * 3, 16 + i * 3); h.spawn(this.world, c >= 0 ? c : L.start, this.diff.grace + i * 6) })
    this.senseT = this.diff.grace + 22
    this.place(); this.relight(); this.lamps(0)
    // compile every material now (behind the loading veil), with every creature shown, so nothing hitches mid-chase
    for (const v of this.views) v.v.root.visible = true; this.sil.root.visible = true; this.boltMesh.visible = true
    try { renderer.compile(this.scene, this.camera); renderer.compile(this.gunScene, this.gunCam) } catch { /* a driver that cannot precompile still draws */ }
    for (const v of this.views) v.v.root.visible = false; this.sil.root.visible = false; this.boltMesh.visible = false
    this.audio.start(); this.audio.play('powerOut')
    saveRecords((r) => { r.runs++; r.last = { facility: this.def.id, diff: this.diff.id } })
    this.say(this.touch ? 'Stick to move · drag to look · Sprint, Fire, Use on the right' : 'WASD move · mouse look · Shift sprint · click or G fire · F light · E use · B adrenaline · Q med kit · R battery', 'tip', 9)
    setTimeout(() => { if (this.phase === 'play') this.say(`${this.def.hunter.name} is somewhere in here. Find three ${this.def.key}s and get out.`, 'pa', 7) }, 2500)
  }

  private addHunter() {
    const H = this.def.hunter, h = new Hunter(H); this.hunters.push(h)
    const v = H.body === 'beast' ? new BeastView(this.lite, H.tint, H.scale) : new StalkerView(this.lite, H.tint, H.scale)
    this.views.push({ c: h, v }); this.scene.add(v.root)
    return h
  }
  /** a cell lo..hi steps from `from` along the hunter's paths, out of sight and dark if it can be, else the farthest it can reach */
  private farCell(from: number, lo: number, hi: number) {
    const f = this.map.flow(from, 'stalker'), p = this.map.center(from), good: number[] = [], ok: number[] = []
    for (let c = 0; c < f.length; c++) { if (f[c] < lo || f[c] > hi) continue; const q = this.map.center(c); if (this.map.los(p.x, p.z, q.x, q.z)) continue; ok.push(c); if (this.cellLit[c] < 0.3) good.push(c) }
    const pool = good.length ? good : ok
    if (pool.length) return pool[Math.floor(Math.random() * pool.length)]
    let best = -1; for (let c = 0; c < f.length; c++) if (f[c] > (best < 0 ? 0 : f[best])) best = c
    return best
  }

  /* ------------------------------------------------------------------ input ------------------------------------------------------------------ */

  look(dx: number, dy: number) {
    if (this.phase !== 'play') return
    const k = 0.0023 * getSettings().look
    this.yaw -= dx * k; this.pitch = Math.max(-1.35, Math.min(1.3, this.pitch - dy * k))
  }
  click(e: PointerEvent, canvas: HTMLCanvasElement) {
    if (this.phase !== 'play') return
    if (e.pointerType === 'mouse' && !this.input.locked) { canvas.requestPointerLock?.(); return }
    if (e.pointerType === 'mouse') this.fire()
  }
  key(k: string) {
    if (this.phase !== 'play') return
    if (k === 'r') this.swapBattery()
    else if (k === 'x') this.fire()
    else if (k === 'b') this.useBoost()
    else if (k === 'v' || k === 'z') this.toggleCrouch()
  }
  toggleCrouch() { if (this.phase === 'play') this.crouch = !this.crouch }
  toggleLight() { if (this.phase !== 'play') return; this.light = !this.light; this.audio.play('click'); if (this.light && this.battery <= 0) this.say('The battery is flat.' + (this.inv.battery ? ' Press R to change it.' : ''), 'warn') }
  swapBattery() {
    if (this.phase !== 'play') return
    if (!this.inv.battery) { this.say('No spare batteries.', 'warn'); return }
    if (this.battery > 0.97) return
    this.inv.battery--; this.battery = 1; this.audio.play('battery'); this.emit(this.pos.x, this.pos.z, 2)
  }
  useMedkit() {
    if (this.phase !== 'play') return
    if (!this.inv.medkit) { this.say('No med kits.', 'warn'); return }
    if (this.hp >= 99) return
    this.inv.medkit--; this.heal += 45; this.audio.play('medkit'); this.emit(this.pos.x, this.pos.z, 3)
  }
  /** an adrenaline shot: eight seconds faster than anything down here, a full breath, no tiring */
  useBoost() {
    if (this.phase !== 'play') return
    if (!this.inv.boost) { this.say('No adrenaline left.', 'warn'); return }
    if (this.boostT > 1) return
    this.inv.boost--; this.boostT = BOOST_T; this.stamina = 1; this.exhausted = false; this.audio.play('boost'); buzz(30)
    this.say('Adrenaline. Run.', 'tip', 2)
  }
  /** the plasma gun: a bolt down the corridor that stuns whatever it hits for a few seconds (and everything hears it) */
  fire() {
    if (this.phase !== 'play' || this.cool > 0 || this.bolt) return
    if (!this.inv.cell) { this.say('The plasma gun needs a cell.', 'warn'); this.audio.play('deny'); return }
    this.inv.cell--; this.shots++; this.cool = 0.85; this.recoil = 1; this.zap.position.copy(this.camera.position); this.zap.intensity = 30; this.audio.play('plasma'); this.emit(this.pos.x, this.pos.z, 12); buzz(35)
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw)
    this.bolt = { x: this.pos.x + fx * 0.4, y: this.eye - 0.2, z: this.pos.z + fz * 0.4, dx: fx, dz: fz, t: 0 }
  }

  /* ------------------------------------------------------------------ interaction ------------------------------------------------------------------ */

  private target(): { kind: 'item' | 'door' | 'exit'; i: number; text: string; ok: boolean } | null {
    const px = this.pos.x, pz = this.pos.z, fx = Math.sin(this.yaw), fz = Math.cos(this.yaw)
    let best: ReturnType<MazeMode['target']> = null, bs = 1e9
    const consider = (x: number, z: number, reach: number, t: NonNullable<ReturnType<MazeMode['target']>>) => {
      const dx = x - px, dz = z - pz, d = Math.hypot(dx, dz); if (d > reach) return
      const a = d < 0.4 ? 0 : Math.acos(Math.max(-1, Math.min(1, (dx * fx + dz * fz) / d))); if (a > 0.95) return
      const s = d + a * 1.5; if (s < bs && (d < 0.9 || this.map.los(px, pz, x, z))) { bs = s; best = t }
    }
    for (const v of this.level.items) if (!v.taken) consider(v.it.x, v.it.z, 1.9, { kind: 'item', i: v.it.id, text: this.itemName(v.it.kind, v.it.level), ok: true })
    for (const d of this.level.doors) {
      const k = d.kind, lv = this.L.lock[d.e], open = this.map.open[d.e] > 0.5
      if (k === EXIT) {
        const t = this.exitState === 0 ? 'Open the exit' : this.exitState === 1 ? 'The exit is opening…' : ''
        if (t) consider(d.x, d.z, 2.6, { kind: 'exit', i: d.e, text: t, ok: this.exitState === 0 })
        continue
      }
      if (k === LOCK && this.map.unlocked[d.e]) continue // security doors stay open once unlocked
      const text = k === LOCK ? (this.inv.card >= lv ? `Unlock · Level ${lv} ${this.def.key}` : `Locked · needs the Level ${lv} ${this.def.key}`) : open ? 'Close the door' : 'Open the door'
      consider(d.x, d.z, 2.0, { kind: 'door', i: d.e, text, ok: !(k === LOCK && this.inv.card < lv) })
    }
    return best
  }
  private itemName(k: string, lv: number) { return k === 'card' ? `Take the Level ${lv} ${this.def.key}` : k === 'battery' ? 'Take the battery' : k === 'medkit' ? 'Take the med kit' : k === 'cell' ? 'Take the plasma cell' : 'Take the adrenaline shot' }

  /** E, or the Use button */
  interact() {
    if (this.phase !== 'play') return
    const t = this.target(); if (!t) return
    if (t.kind === 'item') this.take(t.i)
    else if (t.kind === 'door') this.useDoor(t.i)
    else if (!t.ok) this.audio.play('deny', { x: this.pos.x, y: 1.3, z: this.pos.z })
    else { // the finale: the exit takes its time, and it is loud
      this.exitState = 1; this.exitT = 0; this.alarmT = 10; this.audio.play('beep', { x: this.pos.x, y: 1.3, z: this.pos.z }); this.emit(this.pos.x, this.pos.z, 90)
      this.say('The exit is opening. Every one of them heard that. Hold on.', 'pa', 6)
      for (const h of this.hunters) h.sense(this.world, this.pos.x, this.pos.z, true)
    }
  }
  private useDoor(e: number) {
    const k = this.L.edge[e], m = edgeMid(this.L.W, e), at = { x: m.x, y: 1.3, z: m.z }
    if (k === LOCK) {
      const lv = this.L.lock[e]
      if (this.inv.card < lv) { this.audio.play('deny', at); this.say(`Locked. Find the Level ${lv} ${this.def.key}.`, 'warn', 3); return }
      this.map.setUnlocked(e); this.audio.play('beep', at); this.audio.play('unlock', at)
      for (const r of this.level.doorAt.get(e)!.reader) r.color.set('#36ff76')
      this.doorT.set(e, 1); this.audio.play('slide', at); this.emit(m.x, m.z, 9); return
    }
    const to = this.map.open[e] > 0.5 ? 0 : 1; this.doorT.set(e, to)
    this.audio.play(to ? 'doorOpen' : 'slam', at, to ? 1 : 0.8); this.emit(m.x, m.z, to ? 7 : 9)
  }
  private forceDoor(e: number, loud: boolean) {
    if (this.doorT.get(e) === 1 || this.map.open[e] > 0.9) return
    this.doorT.set(e, 1); const m = edgeMid(this.L.W, e)
    this.audio.play(loud ? 'slam' : 'creak', { x: m.x, y: 1.3, z: m.z }, loud ? 1 : 0.7)
    if (loud) { this.shake = Math.max(this.shake, 0.3 * Math.max(0, 1 - Math.hypot(m.x - this.pos.x, m.z - this.pos.z) / 12)); buzz(30) }
  }
  private take(id: number) {
    const v = this.level.items.find((q) => q.it.id === id); if (!v || v.taken) return
    const it = v.it, inv = this.inv
    if (it.kind === 'battery' && inv.battery >= 4) { this.say('You cannot carry more batteries.', 'warn'); return }
    if (it.kind === 'medkit' && inv.medkit >= 3) { this.say('You cannot carry more med kits.', 'warn'); return }
    if (it.kind === 'cell' && inv.cell >= 6) { this.say('You cannot carry more plasma cells.', 'warn'); return }
    if (it.kind === 'boost' && inv.boost >= 3) { this.say('You cannot carry more adrenaline.', 'warn'); return }
    v.taken = true; v.mesh.visible = false; if (v.glow) v.glow.visible = false
    const g = this.level.glints.geometry.getAttribute('position') as THREE.BufferAttribute; g.setY(this.level.items.indexOf(v), -50); g.needsUpdate = true
    this.audio.play(it.kind === 'card' ? 'key' : 'pickup'); this.emit(it.x, it.z, 1.5)
    if (it.kind === 'card') {
      inv.card = Math.max(inv.card, it.level)
      this.say(it.level < 3 ? `The ${CARD_NAME[it.level]} ${this.def.key}. Level ${it.level} doors open for you now. ${3 - it.level} to go.` : `The last ${this.def.key}. Find the exit in ${ZONES[3].split(' · ')[0]}.`, 'tip', 5)
      // each one found makes them angrier: the nearest hunter comes to look
      const h = this.hunters.find((q) => !q.chasing); if (h && it.level >= 2) h.sense(this.world, this.pos.x, this.pos.z)
    }
    else if (it.kind === 'battery') { inv.battery++; this.say('A spare battery. R to swap it in.', 'tip', 3) }
    else if (it.kind === 'medkit') { inv.medkit++; this.say('A med kit. Q to use it.', 'tip', 3) }
    else if (it.kind === 'cell') { inv.cell++; this.say(this.touch ? 'A plasma cell. Fire stuns it for a few seconds.' : 'A plasma cell. Click or G to fire: it stuns for a few seconds.', 'tip', 3) }
    else { inv.boost++; this.say(this.touch ? 'Adrenaline. Tap Boost to outrun it.' : 'Adrenaline. B to outrun it for a few seconds.', 'tip', 3) }
  }

  /* ------------------------------------------------------------------ the world's answers for the AI ------------------------------------------------------------------ */

  private lit(x: number, z: number) { const c = this.map.cellAt(x, z); return c < 0 ? 0 : this.cellLit[c] }
  private beam(x: number, y: number, z: number) {
    if (!this.light || this.battery <= 0 || this.phase !== 'play') return 0
    const s = this.spot.position, vx = x - s.x, vy = y - s.y, vz = z - s.z, d = Math.hypot(vx, vy, vz); if (d > 24 || d < 0.01) return d < 0.01 ? 1 : 0
    const c = (vx * this.fdir.x + vy * this.fdir.y + vz * this.fdir.z) / d; if (c < 0.86) return 0
    if (!this.map.los(this.pos.x, this.pos.z, x, z)) return 0
    return Math.min(1, (c - 0.86) / 0.1) * (1 - d / 24) * this.lightK()
  }
  private lightK() { return this.light && this.battery > 0 ? (this.battery > 0.25 ? 1 : 0.35 + this.battery * 2.6) : 0 }
  /** does the player see this creature: on screen, in line of sight, and lit (or right in front of them) */
  private sees(c: Creature) {
    if (!c.shown || this.phase !== 'play') return false
    const d = Math.hypot(c.x - this.pos.x, c.z - this.pos.z)
    if (!this.map.los(this.pos.x, this.pos.z, c.x, c.z)) return false
    let on = false
    for (const h of [0.6, 1.4]) { this.v3.set(c.x, h, c.z).project(this.camera); if (this.v3.z < 1 && Math.abs(this.v3.x) < 1.05 && Math.abs(this.v3.y) < 1.1) { on = true; break } }
    if (!on) return false
    return d < 1.7 || this.beam(c.x, 1.2, c.z) > 0.08 || this.lit(c.x, c.z) > 0.25
  }
  private emit(x: number, z: number, r: number) { this.noises.push({ x, z, r }) }
  private headY(c: Creature) { return c instanceof Hunter ? (c.spec.body === 'beast' ? 1.62 : 2.25) * c.spec.scale : c.kind === 'watcher' ? 1.55 : 0.5 }

  private cue(c: Creature, s: Cue) {
    const at = { x: c.x, y: this.headY(c), z: c.z }, beast = c instanceof Hunter && c.spec.body === 'beast'
    const map: Partial<Record<Cue, Sfx>> = { alert: beast ? 'roar' : 'alert', growl: 'growl', bang: 'bang', creak: 'creak', scrape: 'scrape', miss: 'miss', hiss: 'hiss', screech: 'screech', search: 'growl' }
    if (s === 'step') { if (c.kind === 'hunter') this.audio.play('heavy', at, Math.min(1, 0.35 + c.v / 3.5) * (beast ? 0.8 : 1)); return }
    if (s === 'emerge') { this.audio.play('rattle', at); this.audio.play('hiss', at, 0.7); return }
    const fx = map[s]; if (fx) this.audio.play(fx, at, s === 'search' ? 0.55 : 1)
    if (s === 'alert') { // it has seen you: the jolt, the stinger when it is close, the light stutters
      const d = Math.hypot(c.x - this.pos.x, c.z - this.pos.z)
      if (d < 10 && this.stingT <= 0 && getSettings().horror > 0.3) { this.audio.stinger(); this.stingT = 60; this.shake = Math.max(this.shake, 0.35); buzz([40, 30, 60]) }
      if (d < 18) this.say(beast ? 'It has your scent. RUN.' : 'It has seen you. RUN.', 'warn', 2.5)
      this.calmT = 0
    }
  }
  private hurt(c: Creature, dmg: number, how: string) {
    if (this.iframes > 0 || this.phase !== 'play') return
    this.hp -= dmg; this.iframes = 1.1; this.hurtK = 1; this.shake = Math.max(this.shake, how === 'snap' ? 1 : 0.75)
    this.audio.play(how === 'snap' ? 'snap' : 'hurt'); buzz(how === 'snap' ? [80, 40, 120] : [60, 30, 60])
    const dx = this.pos.x - c.x, dz = this.pos.z - c.z, l = Math.hypot(dx, dz) || 1; this.vel.x += (dx / l) * 3.5; this.vel.z += (dz / l) * 3.5
    if (how === 'snap') this.yaw += (Math.random() < 0.5 ? -1 : 1) * 0.5
    if (this.hp <= 0) { this.hp = 0; this.die(c) }
    else if (this.hp < 35) this.say(this.inv.medkit ? 'You are badly hurt. Q to use a med kit.' : 'You are badly hurt. Find a med kit.', 'warn', 4)
  }
  private die(c: Creature) {
    this.phase = 'dying'; this.dieT = 0; this.killer = c; this.light = false; this.boostT = 0; this.audio.stinger()
    this.cause = c instanceof Hunter ? `${c.spec.name} caught you.` : c.kind === 'watcher' ? 'You looked away, and it was already there.' : 'Something from the ducts got to you.'
    const beast = c instanceof Hunter && c.spec.body === 'beast'
    this.audio.play(beast ? 'roar' : 'alert', { x: c.x, y: this.headY(c), z: c.z }, 1.2); this.shake = 1.2; buzz([120, 50, 200])
    saveRecords((r) => { r.deaths++ })
  }

  /* ------------------------------------------------------------------ messages and the HUD ------------------------------------------------------------------ */

  private msgId = 0
  private say(text: string, kind: 'pa' | 'tip' | 'warn' = 'tip', secs = 5) { this.msgs = { id: ++this.msgId, text, kind, until: this.time + secs }; if (kind === 'pa') this.audio.play('chime') }
  private endInfo: MazeView['end'] = null
  private rage() { return Math.min(1, (this.time / this.diff.ramp) * 0.75 + this.inv.card * 0.08 + (this.exitState > 0 ? 0.3 : 0)) }
  view(): MazeView {
    const t = this.target(), cards = this.inv.card, zone = this.cell >= 0 ? this.L.need[this.cell] : 0, key = this.def.key
    const objective = cards < 3 ? `Find the Level ${cards + 1} ${key} · ${cards}/3` : this.exitState === 0 ? 'Reach the exit and open it' : this.exitState === 1 ? 'Survive until the exit opens' : 'Get out!'
    const hint = cards < 3 ? `Each ${key} opens the next locked door. Listen for its beacon.` : `The exit is in ${ZONES[3].split(' · ')[0]}, behind a green light.`
    const chased = this.hunters.some((h) => h.chasing && Math.hypot(h.x - this.pos.x, h.z - this.pos.z) < 30) || this.crawler?.state === 'hunt'
    return {
      phase: this.phase, map: this.def.name, tag: this.def.tag, diff: this.diff.name, zone: ZONES[zone], seed: this.seed, hunter: this.def.hunter.name, key,
      hp: Math.round(this.hp), stamina: this.stamina, exhausted: this.exhausted, battery: this.battery, light: this.light && this.battery > 0, crouch: this.crouch, boost: this.boostT,
      inv: { ...this.inv }, objective, hint,
      prompt: this.phase === 'play' && t ? { text: t.text, key: this.touch ? '' : 'E', ok: t.ok } : null,
      msg: this.msgs && this.msgs.until > this.time ? { id: this.msgs.id, text: this.msgs.text, kind: this.msgs.kind } : null,
      hurt: this.hurtK, fear: this.fearK, chased, cooldown: this.cool, time: this.time, rage: this.rage(), end: this.endInfo,
    }
  }

  pause(on: boolean) {
    if (on && this.phase === 'play') { this.phase = 'paused'; this.input.hold(true) }
    else if (!on && this.phase === 'paused') { this.phase = 'play'; this.input.hold(false) }
  }
  /** the mouse was let go (Esc, alt-tab) mid-run on a desktop: pause, like any game */
  lockChanged(locked: boolean) { if (!locked && !this.touch && this.phase === 'play') this.pause(true) }

  /* ------------------------------------------------------------------ the frame ------------------------------------------------------------------ */

  private fearK = 0
  frame(dt: number) {
    if (this.phase === 'paused' || this.phase === 'dead' || this.phase === 'escaped') {
      this.audio.update(dt, { fear: 0, chase: 0, near: 0, breath: 0, silence: 1, wind: 0 }, { alarm: false, hum: this.phase === 'paused' ? 0.4 : 0.15, under: 0 })
      this.render(); return
    }
    this.time += dt
    if (this.phase === 'dying') { this.dieT += dt; if (this.dieT > 2.3) this.finish(false) }
    if (this.phase === 'escaping') { this.exitT += dt; if (this.exitT > 2.4) this.finish(true) }
    if (this.phase === 'play') this.move(dt)
    this.doors(dt); this.lamps(dt); this.exit(dt); this.flyBolt(dt)
    // the creatures
    const w = this.world, me = w.me
    me.x = this.pos.x; me.z = this.pos.z; me.vx = this.vel.x; me.vz = this.vel.z; me.crouch = this.crouch; me.light = this.light && this.battery > 0; me.dead = this.phase !== 'play'
    w.threat = this.rage()
    for (const { c } of this.views) if (c !== this.killer) c.update(w, dt)
    this.noises.length = 0
    this.wake(); this.sense(dt); this.director(dt)
    if (this.killer) this.loom(this.killer)
    this.place(dt)
    { const L = this.lookCtx; L.px = this.pos.x; L.pz = this.pos.z
      for (const { c, v } of this.views) { L.shine = c.shown ? this.beam(c.x, this.headY(c), c.z) : 0; v.apply(c, dt, this.time, L) } }
    this.sound(dt)
    this.timers(dt)
    this.render()
  }

  private move(dt: number) {
    const inp = this.input.read(), c = this.input.held('c')
    if (c && !this.cPrev) this.toggleCrouch(); this.cPrev = c
    let x = inp.x, y = inp.y; const mag = Math.min(1, Math.hypot(x, y)), boosted = this.boostT > 0
    const wantRun = inp.run && y > 0.3 && !this.crouch && (boosted || (!this.exhausted && this.stamina > 0))
    let sp = this.crouch ? SNEAK : wantRun ? RUN : WALK * (this.exhausted ? 0.85 : 1)
    if (boosted) sp *= BOOST
    if (this.hp < 30 && !boosted) sp *= 0.88
    if (this.heal > 0) sp *= 0.6 // patching yourself up
    if (!this.input.axes.kb) sp *= Math.min(1, mag / 0.85)
    if (y < 0) sp *= 0.75 // backing away
    if (mag > 1e-3) { x /= mag; y /= mag } else { x = y = 0 }
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), rx = -fz, rz = fx
    const tx = (fx * y + rx * x) * sp, tz = (fz * y + rz * x) * sp, k = Math.min(1, dt * (mag > 0 ? 9 : 12))
    this.vel.x += (tx - this.vel.x) * k; this.vel.z += (tz - this.vel.z) * k
    const ox = this.pos.x, oz = this.pos.z
    this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt
    this.map.collide(this.pos, RAD, this.crouch)
    if (!this.crouch && this.inVent()) this.crouch = true // standing up is refused inside a duct
    const moved = Math.hypot(this.pos.x - ox, this.pos.z - oz), speed = moved / dt
    // stamina: running drains it, a breather brings it back; run it flat and you are winded until a third returns (adrenaline spends none)
    const running = wantRun && speed > 3
    if (running && !boosted) { this.stamina -= dt / this.diff.sprint; this.sprintRest = 0.9; if (this.stamina <= 0) { this.stamina = 0; this.exhausted = true; this.audio.play('gasp') } }
    else if ((this.sprintRest -= dt) <= 0) this.stamina = Math.min(1, this.stamina + dt * (speed > 0.3 ? 0.11 : 0.2))
    if (this.exhausted && this.stamina > 0.35) this.exhausted = false
    // footsteps: their sound and how far they carry
    const stride = this.crouch ? 0.55 : running ? 1.5 : 0.85
    this.bob += moved / stride
    const f = Math.floor(this.bob)
    if (f !== this.foot) {
      this.foot = f
      if (speed > 0.3) {
        const vent = this.inVent()
        this.audio.play(vent ? 'stepMetal' : 'step', null, this.crouch ? 0.25 : running ? 1 : 0.55)
        this.emit(this.pos.x, this.pos.z, (this.crouch ? 1.6 : running ? 13 : 5.5) * (vent ? 1.3 : 1))
      }
    }
    const cell = this.map.cellAt(this.pos.x, this.pos.z)
    if (cell >= 0 && cell !== this.cell) {
      this.cell = cell; this.heat.push(cell); if (this.heat.length > 30) this.heat.shift()
      const s = this.L.need[cell]; if (!this.seenZone.has(s)) { this.seenZone.add(s); if (s > 0) this.say(ZONES[s], 'pa', 3) }
    }
    // the exit: through its doors and away
    if (this.exitState === 2) {
      const { dir } = this.L.exit
      if ((dir === 0 && this.pos.x > this.L.W * CELL + 0.9) || (dir === 1 && this.pos.z > this.L.H * CELL + 0.9)) { this.phase = 'escaping'; this.exitT = 0; this.doorT.set(this.L.exit.edge, 0); this.audio.play('slide'); this.say('The doors grind shut behind you.', 'pa', 6) }
    }
  }
  private inVent() {
    for (const e of this.L.vents) { const m = edgeMid(this.L.W, e), a = m.alongZ ? Math.abs(this.pos.x - m.x) : Math.abs(this.pos.z - m.z), b = m.alongZ ? Math.abs(this.pos.z - m.z) : Math.abs(this.pos.x - m.x); if (a < 0.6 && b < 0.6) return true }
    return false
  }

  /** the bolt: flies down the corridor, stops at a wall, stuns what it meets */
  private flyBolt(dt: number) {
    const b = this.bolt
    if (!b) { this.boltMesh.visible = false; this.boltLight.intensity = 0; return }
    b.t += dt
    let left = BOLT_V * dt, done = b.t > 1.4
    while (left > 0 && !done) {
      const s = Math.min(0.3, left); left -= s
      const nx = b.x + b.dx * s, nz = b.z + b.dz * s
      if (this.map.cellAt(nx, nz) < 0 || !this.map.los(b.x, b.z, nx, nz)) { done = true; this.audio.play('plasmaHit', { x: b.x, y: b.y, z: b.z }, 0.6); this.emit(b.x, b.z, 6); break }
      b.x = nx; b.z = nz
      for (const { c } of this.views) {
        if (!c.shown || c.state === 'off' || c === this.killer) continue
        const r = c instanceof Hunter ? 0.55 * c.spec.scale + (c.spec.body === 'beast' ? 0.25 : 0) : 0.5
        if (Math.hypot(c.x - nx, c.z - nz) > r) continue
        c.zap(5); this.hits++; done = true
        this.audio.play('plasmaHit', { x: c.x, y: 1.3, z: c.z }); this.zap.position.set(c.x, 1.5, c.z); this.zap.intensity = 40
        if (c instanceof Hunter) { c.aware = 1; this.cue(c, 'growl') } else if (c instanceof Crawler) this.cue(c, 'screech')
        this.say('Hit. It is stunned. Move!', 'tip', 2.5)
        break
      }
    }
    if (done) { this.bolt = null; this.boltMesh.visible = false; this.boltLight.intensity = 0; return }
    this.boltMesh.visible = true; this.boltMesh.position.set(b.x, b.y, b.z); this.boltMesh.scale.setScalar(0.45 + Math.random() * 0.15)
    this.boltLight.position.set(b.x, b.y, b.z); this.boltLight.intensity = 7
  }

  /** dying: the thing that got you is right there, in your face */
  private loom(c: Creature) {
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), d = c instanceof Hunter ? (c.spec.body === 'beast' ? 2.05 : 1.0) * c.spec.scale : c.kind === 'crawler' ? 0.9 : 1.0
    const k = Math.min(1, this.dieT * 5)
    c.x += (this.pos.x + fx * d - c.x) * k; c.z += (this.pos.z + fz * d - c.z) * k
    c.yaw = Math.atan2(this.pos.x - c.x, this.pos.z - c.z); c.v = 0; c.shown = true
    c.atk = Math.min(1, 0.4 + this.dieT * 1.5)
    if (c instanceof Hunter) { c.state = 'attack'; c.bashing = false }
  }

  /** the camera, the flashlight, the gun and the dust in its beam */
  private place(dt = 0) {
    const cam = this.camera, t = this.time, dying = this.phase === 'dying'
    const vent = this.inVent(), want = dying ? (this.dieT > 1.1 ? 0.35 : EYE - 0.1) : vent ? EYE_V : this.crouch ? EYE_C : EYE
    this.eye += (want - this.eye) * Math.min(1, dt * (dying ? 2.2 : 8))
    const sp = Math.hypot(this.vel.x, this.vel.z), run = Math.min(1, Math.max(0, (sp - 2.4) / 2)), bobA = Math.min(1, sp / 2.2) * (this.crouch ? 0.5 : 1) * (1 + run * 0.6), ph = this.bob * Math.PI
    let x = this.pos.x, z = this.pos.z, y = this.eye + Math.abs(Math.sin(ph)) * 0.045 * bobA - 0.02 * bobA
    const sx = Math.cos(ph) * 0.03 * bobA
    x += -Math.cos(this.yaw) * sx; z += Math.sin(this.yaw) * sx
    if (this.shake > 0) { const s = this.shake * this.shake * 0.08; x += (Math.random() - 0.5) * s; y += (Math.random() - 0.5) * s; z += (Math.random() - 0.5) * s }
    if (dying && this.killer) { // snap round to face it
      const c = this.killer, hy = this.headY(c) * (c instanceof Hunter ? 0.92 : 1), dx = c.x - this.pos.x, dz = c.z - this.pos.z
      const k = Math.min(1, dt * 12); this.yaw += angDiff(this.yaw, Math.atan2(dx, dz)) * k
      this.pitch += (Math.atan2(hy - y, Math.hypot(dx, dz)) - this.pitch) * k
    }
    const runRoll = Math.sin(ph) * 0.012 * bobA * run
    this.roll = dying ? Math.min(0.5, Math.max(0, this.dieT - 1.1) * 0.6) : this.roll * (1 - Math.min(1, dt * 4)) + runRoll * Math.min(1, dt * 4)
    cam.position.set(x, y, z); cam.rotation.order = 'YXZ'; cam.rotation.set(this.pitch, this.yaw + Math.PI, this.roll)
    // adrenaline and sprinting widen the view a little
    this.fovK += ((this.boostT > 0 ? 1 : 0) * 0.7 + run * 0.35 - this.fovK) * Math.min(1, dt * 3)
    const f = this.fov + this.fovK * 9; if (Math.abs(cam.fov - f) > 0.05) { cam.fov = f; cam.updateProjectionMatrix() }
    cam.updateMatrixWorld()
    // the beam trails the view a moment, as a hand does
    cam.getWorldDirection(this.v3)
    this.fdir.lerp(this.v3, Math.min(1, dt * 14 || 1)).normalize()
    this.torch.getWorldPosition(this.v4); this.spot.position.copy(this.v4); this.spotTarget.position.copy(this.v4).addScaledVector(this.fdir, 5)
    const lk = this.lightK()
    let flick = 1
    if (this.battery > 0 && this.battery < 0.15) flick = Math.random() < 0.1 ? 0.2 : 1
    if (this.fearK > 0.55 && Math.random() < 0.06 * this.fearK) flick = 0.25 // something near makes the light stutter
    this.spot.intensity = this.light ? 30 * lk * flick : 0
    const m = this.motes.material as THREE.ShaderMaterial
    m.uniforms.uCam.value.copy(cam.position); m.uniforms.uL.value.copy(this.spot.position); m.uniforms.uD.value.copy(this.fdir); m.uniforms.uK.value = this.spot.intensity / 30; m.uniforms.uT.value = t
    // the gun: swings with each step, lags a little behind the view, kicks when it fires, falls away when you do
    const G = this.gun, dy = angDiff(this.lastYaw, this.yaw), dp = this.pitch - this.lastPitch; this.lastYaw = this.yaw; this.lastPitch = this.pitch
    this.swayX += (Math.max(-0.05, Math.min(0.05, dy * 0.6)) - this.swayX) * Math.min(1, dt * 10); this.swayY += (Math.max(-0.04, Math.min(0.04, -dp * 0.5)) - this.swayY) * Math.min(1, dt * 10)
    this.recoil *= Math.exp(-dt * 9)
    const drop = dying ? Math.min(0.6, this.dieT * 0.8) : 0
    G.root.position.set(0.19 + Math.cos(ph) * 0.012 * bobA + this.swayX, -0.2 - Math.abs(Math.sin(ph)) * 0.012 * bobA + this.swayY - drop + Math.sin(t * 1.3) * 0.002, -0.42 + this.recoil * 0.06)
    G.root.rotation.set(this.recoil * 0.22 + this.swayY * 2, this.swayX * 2 - 0.03, runRoll * 3 + this.swayX)
    const charge = this.cool > 0 ? 1 - this.cool / 0.85 : 1
    G.coil.color.setRGB(0.15 + 0.15 * charge + this.recoil * 0.8, 0.45 + 0.3 * charge + this.recoil * 0.5, 0.9 + this.recoil * 0.1).multiplyScalar(this.inv.cell ? 1 : 0.25)
    G.lens.color.setScalar(this.light && this.battery > 0 ? 1.4 * flick : 0.08)
    G.cellLed.color.set(this.inv.cell ? '#4cc8ff' : '#ff3a2a')
    this.gunHemi.intensity = 0.12 + this.lit(this.pos.x, this.pos.z) * 0.55 + (this.spot.intensity > 0 ? 0.25 : 0) + this.zap.intensity * 0.02
  }

  private doors(dt: number) {
    for (const d of this.level.doors) {
      const to = this.doorT.get(d.e); if (to === undefined) continue
      const sp = d.kind === DOOR ? 2.6 : d.kind === EXIT ? 0.17 : 1.1
      d.open += Math.sign(to - d.open) * Math.min(Math.abs(to - d.open), dt * sp)
      if (d.open === to) this.doorT.delete(d.e)
      this.map.setOpen(d.e, d.open); this.pose(d)
    }
  }
  private pose(d: DoorView) {
    const e = d.open * d.open * (3 - 2 * d.open)
    if (d.kind === DOOR) d.leaf.rotation.y = -e * 1.8
    else if (d.kind === EXIT) { d.leaf.position.x = -0.7 - e * 1.4; if (d.leaf2) d.leaf2.position.x = 0.7 + e * 1.4 }
    else d.leaf.position.x = e * 1.8
  }

  /** lamps: the working tubes (the map decides how many), the red emergency lamps, and a blackout round you now and then */
  private relight() {
    const L = this.L
    this.cellLit.fill(0)
    L.lamps.forEach((l, i) => {
      const out = this.outage > 0 && l.kind === 'tube' && Math.hypot(l.x - this.outAt.x, l.z - this.outAt.z) < 22
      const on = !this.broken[i] && !out
      const was = this.lampT[i] > 0; this.lampT[i] = on ? 1 : 0
      if (on && !was) this.lampDelay[i] = Math.random() * 1.6 // coming back tube by tube, a little stutter each
      if (!on) return
      const k = l.kind === 'tube' ? 1 : l.kind === 'red' ? 0.3 : 0.25
      this.cellLit[l.cell] = Math.max(this.cellLit[l.cell], k)
      if (l.kind === 'tube') for (let d = 0; d < 4; d++) { const e = d === 0 ? l.cell * 2 : d === 1 ? l.cell * 2 + 1 : d === 2 ? (l.cell % L.W ? (l.cell - 1) * 2 : -1) : (l.cell >= L.W ? (l.cell - L.W) * 2 + 1 : -1); if (e < 0 || !this.map.transparent(e)) continue; const n = this.map.cells(e).find((q) => q !== l.cell); if (n !== undefined && n >= 0) this.cellLit[n] = Math.max(this.cellLit[n], 0.5) }
    })
    this.litDirty = false
  }
  private lamps(dt: number) {
    if (this.litDirty) this.relight()
    if (this.outage > 0 && (this.outage -= dt) <= 0) { this.outage = 0; this.litDirty = true; this.audio.play('powerOn', null, 0.5) }
    const L = this.L, t = this.time, tc = this.level.tubes, wl = this.level.wallLamps, cc = new THREE.Color(), tube = new THREE.Color(this.th.tube)
    let dT = false, dW = false
    for (let i = 0; i < L.lamps.length; i++) {
      let b = this.lampT[i]
      if (b > 0 && this.lampDelay[i] > 0) { this.lampDelay[i] -= dt; b = Math.random() < 0.3 ? 1 : 0 }
      if (b > 0 && this.flicky[i]) { const n = Math.sin(t * 13 + i * 7) + Math.sin(t * 31 + i); b = n > 1.2 ? 0.1 : n > 0.9 ? 0.6 : 1 }
      if (Math.abs(b - this.lampB[i]) < 0.02) continue
      this.lampB[i] = b; const l = L.lamps[i], c = l.kind === 'tube' ? tube : LAMP_COL[l.kind], k = l.kind === 'tube' ? 0.06 + b * 2.4 : 0.15 + b * 1.6
      cc.setRGB(c.r * k, c.g * k, c.b * k)
      if (l.kind === 'tube') { tc.setColorAt(this.level.lampSlot[i], cc); dT = true } else { wl.setColorAt(this.level.lampSlot[i], cc); dW = true }
    }
    if (dT && tc.instanceColor) tc.instanceColor.needsUpdate = true
    if (dW && wl.instanceColor) wl.instanceColor.needsUpdate = true
    // the light pool: the nearest lit fixtures get the real lights
    if ((this.poolT -= dt) <= 0) {
      this.poolT = 0.15
      const px = this.pos.x, pz = this.pos.z, cand: [number, number][] = []
      for (let i = 0; i < L.lamps.length; i++) { if (this.lampT[i] <= 0) continue; const l = L.lamps[i], d = (l.x - px) ** 2 + (l.z - pz) ** 2; if (d < 22 * 22) cand.push([d, i]) }
      cand.sort((a, b) => a[0] - b[0])
      this.pool.forEach((p, k) => { p.i = cand[k]?.[1] ?? -1; if (p.i >= 0) { const l = L.lamps[p.i]; p.l.position.set(l.x, l.y - 0.15, l.z); p.l.color.copy(l.kind === 'tube' ? tube : LAMP_COL[l.kind]); p.l.distance = LAMP_D[l.kind] } })
    }
    for (const p of this.pool) p.l.intensity = p.i >= 0 ? (L.lamps[p.i].kind === 'tube' ? this.th.tubeI : LAMP_I[L.lamps[p.i].kind]) * this.lampB[p.i] : 0
    // the access items breathe their colour, so a glance down a dark corridor can find one
    for (const v of this.level.items) if (v.glow && !v.taken) (v.glow.material as THREE.SpriteMaterial).opacity = 0.45 + 0.3 * Math.sin(t * 3 + v.it.id)
  }

  private exit(dt: number) {
    if (this.exitState !== 1) return
    this.exitT += dt
    if (this.exitT > 7 && !this.doorT.has(this.L.exit.edge) && this.map.open[this.L.exit.edge] < 0.5) { this.doorT.set(this.L.exit.edge, 1); this.audio.play('slide', { ...this.exitAt(), y: 1.4 }); this.level.exitLight.intensity = 6 }
    if (this.map.open[this.L.exit.edge] > 0.95) { this.exitState = 2; this.say('The way out is open. GO!', 'pa', 5); const ex = this.level.doorAt.get(this.L.exit.edge); for (const r of ex?.reader ?? []) r.color.set('#36ff76') }
  }
  private exitAt() { const m = edgeMid(this.L.W, this.L.exit.edge); return { x: m.x, z: m.z } }

  /** more of them as the run goes on: another hunter on the harder settings, the map's extras once you have an access item */
  private wake() {
    const w = this.world
    if (this.diff.second > 0 && this.time > this.diff.second && this.hunters.length < this.def.hunter.count + 1 && this.phase === 'play') {
      const h = this.addHunter(), c = this.farCell(this.cell >= 0 ? this.cell : this.L.start, 7, 13)
      if (c >= 0) { h.spawn(w, c, 3); this.audio.scream(0.7); this.say('Somewhere close, another one has woken.', 'warn', 4) }
    }
    if (this.watcher && this.watcher.state === 'off' && (this.inv.card >= 1 || this.time > 70)) this.watcher.spawn(w)
    if (this.crawler && this.crawler.state === 'off' && this.inv.card >= 1) { this.crawler.wake(w); this.audio.play('rattle', null, 0.5) }
  }
  /** now and then the nearest idle hunter senses roughly where you are and comes to look, more often as its rage grows */
  private sense(dt: number) {
    if (this.phase !== 'play' || (this.senseT -= dt) > 0) return
    const r = this.rage(), [a, b] = this.diff.sense; this.senseT = a + (b - a) * r
    let best: Hunter | null = null, bd = 1e9
    for (const h of this.hunters) { if (h.state === 'off' || h.chasing) continue; const d = Math.hypot(h.x - this.pos.x, h.z - this.pos.z); if (d < bd) { bd = d; best = h } }
    if (best) best.sense(this.world, this.pos.x, this.pos.z)
  }

  /** the director: small scares in the quiet stretches, never while something is already after you */
  private director(dt: number) {
    const chase = this.hunters.some((s) => s.chasing) || this.crawler?.state === 'hunt'
    if (chase) { this.calmT = 0; return }
    this.calmT += dt
    if (this.silT > 0) { // the figure at the end of the corridor
      this.silT -= dt
      const r = this.sil.root, d = Math.hypot(r.position.x - this.pos.x, r.position.z - this.pos.z)
      this.silBurn = this.beam(r.position.x, 1.5, r.position.z) > 0.1 ? this.silBurn + dt : this.silBurn
      if (this.silT <= 0 || d < 7 || this.silBurn > 0.25) { r.visible = false; this.silT = 0; if (this.silBurn > 0.25) this.audio.whisper() }
      return
    }
    if (this.calmT < 12 || this.phase !== 'play') return
    if ((this.scareT -= dt) > 0) return
    this.scareT = (24 + Math.random() * 24) * (1 - 0.35 * this.world.threat)
    const px = this.pos.x, pz = this.pos.z, R = Math.random()
    const nearCell = (lo: number, hi: number) => { const f = this.map.flow(this.cell, 'sound'), c: number[] = []; for (let q = 0; q < f.length; q++) if (f[q] >= lo && f[q] <= hi) c.push(q); return c.length ? c[Math.floor(Math.random() * c.length)] : -1 }
    if (R < 0.16) this.audio.scream(0.4 + Math.random() * 0.6)
    else if (R < 0.3) { const c = nearCell(2, 4); if (c >= 0) this.audio.play('impact', { x: cx(this.L, c), y: 1.5, z: cz(this.L, c) }) }
    else if (R < 0.42) { const back = angDiff(0, this.yaw + Math.PI); this.audio.steps(Math.max(-1, Math.min(1, Math.sin(back) * 0.8))) }
    else if (R < 0.52) this.audio.whisper()
    else if (R < 0.66) { this.outage = 5 + Math.random() * 8; this.outAt.x = px; this.outAt.z = pz; this.litDirty = true; this.audio.play('powerOut') } // the lights round you die
    else if (R < 0.76) { const v = this.L.vents.map((e) => edgeMid(this.L.W, e)).find((m) => Math.hypot(m.x - px, m.z - pz) < 16); if (v) this.audio.play('rattle', { x: v.x, y: 0.5, z: v.z }); else this.audio.scream(0.8) }
    else if (R < 0.86) { // a door you left open slams somewhere close
      const d = this.level.doors.find((q) => q.kind === DOOR && this.map.open[q.e] > 0.9 && Math.hypot(q.x - px, q.z - pz) > 5 && Math.hypot(q.x - px, q.z - pz) < 14 && !this.map.los(px, pz, q.x, q.z))
      if (d) { this.doorT.set(d.e, 0); this.audio.play('slam', { x: d.x, y: 1.3, z: d.z }) } else this.audio.scream(0.9)
    } else this.silhouette()
  }
  private silhouette() {
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw)
    for (let d = 18; d >= 9; d -= 1.5) {
      const x = this.pos.x + fx * d, z = this.pos.z + fz * d
      if (this.map.cellAt(x, z) < 0 || !this.map.clear(this.pos.x, this.pos.z, x, z, 0.3)) continue
      const r = this.sil.root; r.position.set(x, 0, z); r.rotation.y = this.yaw + Math.PI; r.visible = true; this.silT = 4.5; this.silBurn = 0
      if (Math.random() < 0.5) this.audio.whisper()
      return
    }
  }

  private sound(dt: number) {
    const near = (c: Creature) => (c.shown && c.state !== 'off' ? Math.hypot(c.x - this.pos.x, c.z - this.pos.z) : 99)
    let fear = 0, chase = 0, prox = 0
    for (const s of this.hunters) { const d = near(s); fear = Math.max(fear, s.chasing ? 1 : Math.min(0.8, s.aware * 0.6 + Math.max(0, 1 - d / 16) * 0.5)); if (s.chasing) chase = 1; prox = Math.max(prox, Math.max(0, 1 - d / 8)) }
    if (this.watcher) { const d = near(this.watcher); fear = Math.max(fear, Math.max(0, 1 - d / 12) * 0.85); prox = Math.max(prox, Math.max(0, 1 - d / 6)) }
    if (this.crawler) { const d = near(this.crawler); if (this.crawler.state === 'hunt') { fear = Math.max(fear, 0.75); chase = Math.max(chase, Math.max(0, 1 - d / 14) * 0.7) } }
    if (this.hp < 35) fear = Math.max(fear, 0.45)
    this.fearK += (fear - this.fearK) * Math.min(1, dt * 2)
    const cam = this.camera; cam.getWorldDirection(this.v3)
    const vent = this.inVent(), room = this.cell >= 0 ? this.L.room[this.cell] : -1, space: Space = vent ? 'duct' : room >= 0 ? (this.L.rooms[room].cells.length >= 6 ? 'chamber' : 'room') : 'hall'
    this.audio.listen(cam.position.x, cam.position.y, cam.position.z, this.v3.x, this.v3.y, this.v3.z, dt, space)
    const mix = { fear: this.fearK, chase, near: prox, breath: Math.max(0, 1 - this.stamina) * 0.9 + (this.hp < 35 ? 0.3 : 0) + (this.boostT > 0 ? 0.3 : 0), silence: 0, wind: vent ? 0.7 : 0.25 }
    this.audio.update(dt, mix, { alarm: this.alarmT > 0 || this.exitState === 1, hum: this.th.id === 'backrooms' ? 1.3 : 0.8, under: 0 })
    // the hunters' breath, the crawler's claws
    this.hunters.forEach((s, i) => this.audio.loop(`rasp${i}`, 'rasp', s.shown && s.stun <= 0 ? (s.chasing ? 0.9 : 0.5) : 0, { x: s.x, y: this.headY(s), z: s.z }, dt))
    if (this.crawler) this.audio.loop('skitter', 'skitter', this.crawler.shown ? Math.min(1, this.crawler.v / 2.5) * 0.9 : 0, { x: this.crawler.x, y: 0.4, z: this.crawler.z }, dt, Math.min(1.5, this.crawler.v / 3))
    const vents = this.L.vents.map((e) => edgeMid(this.L.W, e)).map((m) => ({ m, d: Math.hypot(m.x - this.pos.x, m.z - this.pos.z) })).sort((a, b) => a.d - b.d)
    for (let i = 0; i < 2; i++) this.audio.loop(`vent${i}`, 'vent', vents[i] && vents[i].d < 20 ? 0.35 : 0, vents[i] ? { x: vents[i].m.x, y: 0.5, z: vents[i].m.z } : null, dt)
    let bz = 0
    for (let i = 0; i < this.L.lamps.length && bz < 2; i++) { const l = this.L.lamps[i]; if ((!this.flicky[i] && this.th.id !== 'backrooms') || this.lampT[i] <= 0 || l.kind !== 'tube' || Math.hypot(l.x - this.pos.x, l.z - this.pos.z) > 14) continue; this.audio.loop(`buzz${bz}`, 'buzz', this.flicky[i] ? 0.25 : 0.12, { x: l.x, y: l.y, z: l.z }, dt, this.lampB[i]); bz++ }
    for (; bz < 2; bz++) this.audio.loop(`buzz${bz}`, 'buzz', 0, null, dt)
    // the next access item's beacon chirps when you are near it
    if ((this.beaconT -= dt) <= 0) {
      this.beaconT = 2.2
      const next = this.level.items.find((v) => !v.taken && v.it.kind === 'card' && v.it.level === this.inv.card + 1)
      if (next && Math.hypot(next.it.x - this.pos.x, next.it.z - this.pos.z) < 16) this.audio.play('beacon', { x: next.it.x, y: 0.3, z: next.it.z })
    }
  }

  private timers(dt: number) {
    this.iframes = Math.max(0, this.iframes - dt); this.hurtK = Math.max(0, this.hurtK - dt * 1.4); this.shake = Math.max(0, this.shake - dt * 1.8); this.cool = Math.max(0, this.cool - dt)
    this.stingT = Math.max(0, this.stingT - dt); this.alarmT = Math.max(0, this.alarmT - dt); this.zap.intensity *= Math.exp(-dt * 9)
    if (this.boostT > 0 && (this.boostT -= dt) <= 0) { this.boostT = 0; this.say('The adrenaline wears off.', 'tip', 2) }
    if (this.heal > 0) { const h = Math.min(this.heal, dt * 25); this.heal -= h; this.hp = Math.min(100, this.hp + h) }
    if (this.light && this.battery > 0 && this.phase === 'play') { this.battery = Math.max(0, this.battery - dt * this.diff.drain); if (this.battery === 0) this.say(this.inv.battery ? 'The light dies. R to change the battery.' : 'The light dies.', 'warn', 4) }
  }

  private finish(escaped: boolean) {
    this.phase = escaped ? 'escaped' : 'dead'
    const key = bestKey(this.def.id, this.diff.id), prev = records().best[key] ?? null, t = this.time, newBest = escaped && (prev === null || t < prev)
    if (escaped) saveRecords((r) => { r.escapes++; if (newBest) r.best[key] = t })
    this.endInfo = { escaped, title: escaped ? 'You escaped' : 'Caught', cause: escaped ? `${this.def.name}, ${this.diff.name}. The doors close on it behind you.` : this.cause, time: t, best: escaped && newBest ? t : prev, newBest, cards: this.inv.card, shots: this.shots, hits: this.hits }
    this.input.hold(true); if (document.pointerLockElement) document.exitPointerLock()
  }

  private render() {
    const r = this.renderer, ex = r.toneMappingExposure, hz = FOG_FX.height.z, s = FOG_FX.scatter, sx = s.x, sy = s.y, sz = s.z, ac = r.autoClear
    r.toneMappingExposure = this.th.exposure; FOG_FX.height.z = 0; s.x = s.y = s.z = 0
    if ((this.cullT -= 1) <= 0) { // whole chunks, doors and items beyond the fog are not drawn
      this.cullT = 8; const px = this.camera.position.x, pz = this.camera.position.z
      for (const c of this.level.chunks) c.obj.visible = Math.hypot(c.x - px, c.z - pz) < 42
      for (const d of this.level.doors) { d.leaf.visible = Math.hypot(d.x - px, d.z - pz) < 32; if (d.leaf2) d.leaf2.visible = d.leaf.visible }
      for (const v of this.level.items) if (!v.taken) v.mesh.visible = Math.hypot(v.it.x - px, v.it.z - pz) < 26
    }
    try {
      r.render(this.scene, this.camera)
      if (this.phase !== 'dead' && this.phase !== 'escaped') { r.autoClear = false; r.clearDepth(); r.render(this.gunScene, this.gunCam) }
    } finally { r.autoClear = ac; r.toneMappingExposure = ex; FOG_FX.height.z = hz; s.x = sx; s.y = sy; s.z = sz }
  }
  resize(w: number, h: number) {
    const a = w / Math.max(1, h); this.camera.aspect = a; this.gunCam.aspect = a
    this.fov = this.touch ? (a < 1 ? 82 : 2 * Math.atan(Math.tan(40 * Math.PI / 180) / a) * 180 / Math.PI + 18) : 72
    this.camera.fov = this.fov; this.camera.updateProjectionMatrix(); this.gunCam.updateProjectionMatrix()
  }

  /** leave Silent Maze: stop its sound, let go of every GPU resource it made */
  dispose() {
    this.audio.stop()
    this.level.dispose()
    for (const { v } of this.views) v.dispose()
    this.sil.dispose()
    this.motes.geometry.dispose(); (this.motes.material as THREE.Material).dispose()
    const bm = this.boltMesh.material as THREE.SpriteMaterial; bm.map?.dispose(); bm.dispose(); this.boltLight.dispose()
    this.gun.dispose(); this.gunScene.clear()
    this.cookieTex?.dispose(); this.spot.shadow.map?.dispose(); this.spot.dispose()
    for (const p of this.pool) p.l.dispose()
    this.zap.dispose(); this.scene.clear()
    releaseTextures(); releaseFlesh()
  }
}

const LAMP_COL = { tube: new THREE.Color('#dfe9ff'), red: new THREE.Color('#ff2a18'), amber: new THREE.Color('#ffa21e'), green: new THREE.Color('#2dff6a') }
