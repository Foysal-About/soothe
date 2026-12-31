// Site Umbra: the horror maze mode. Its own scene, camera and lights on the game's one renderer; the open world is not
// stepped or drawn while it runs (Game.loop hands each frame here). First person: you walk, crouch, crawl through ducts,
// hide in lockers, carry a flashlight with a battery, a few med kits and a pulse emitter that only slows things down.
// Goal: three keycards open the sectors, three generators power the lift, the lift is the way out.
import * as THREE from 'three'
import { FOG_FX } from '../fog'
import { buzz, type Input } from '../input'
import { getSettings } from '../../settings'
import type { Space } from '../../audio/core'
import { CELL, DOOR, EXIT, LOCK, SAFE, cx, cz, edgeMid, generate, type Layout } from './gen'
import { MazeMap } from './map'
import { DIFFS, FACILITIES, NOTES, SECTORS, genOpts, type Diff, type Facility } from './config'
import { buildLevel, type DoorView, type Level } from './level'
import { releaseTextures, textures } from './textures'
import { Crawler, Stalker, Watcher, angDiff, type AIWorld, type Creature, type Cue, type Noise } from './ai'
import { CrawlerView, Silhouette, StalkerView, WatcherView } from './creatures'
import { MazeAudio, type Sfx } from './audio'
import { bestKey, records, saveRecords } from './records'

export interface MazeOptions { facility: string; diff: string; seed?: number }
export type MazePhase = 'play' | 'paused' | 'dying' | 'dead' | 'escaping' | 'escaped'
export interface MazeView {
  phase: MazePhase; facility: string; level: string; diff: string; sector: string; seed: number
  hp: number; stamina: number; exhausted: boolean; battery: number; light: boolean; crouch: boolean
  inv: { battery: number; medkit: number; cell: number; card: number }
  objectives: { text: string; done: boolean }[]; hint: string
  prompt: { text: string; key: string; progress: number; ok: boolean } | null
  hidden: boolean; breath: number; holding: boolean; close: boolean
  safe: number; msg: { id: number; text: string; kind: 'pa' | 'tip' | 'warn' } | null; note: { title: string; text: string } | null
  hurt: number; fear: number; cooldown: number; time: number
  end: { escaped: boolean; title: string; cause: string; time: number; best: number | null; newBest: boolean; cards: number; gens: number; notes: number } | null
}

const EYE = 1.62, EYE_C = 1.02, EYE_V = 0.58, RAD = 0.3, WALK = 2.1, RUN = 4.6, SNEAK = 1.15
const LAMP_COL = { tube: new THREE.Color('#dfe9ff'), red: new THREE.Color('#ff2a18'), amber: new THREE.Color('#ffa21e'), green: new THREE.Color('#2dff6a') }
const LAMP_I = { tube: 9, red: 2.6, amber: 2, green: 2.2 }, LAMP_D = { tube: 9, red: 6, amber: 5, green: 5.5 }
const CAUSE: Record<string, string> = { stalker: 'E-14 caught you in the dark.', watcher: 'You looked away from E-09.', crawler: 'Something in the ducts got to you.' }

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
function dust(n: number) {
  const p = new Float32Array(n * 3); for (let i = 0; i < p.length; i++) p[i] = Math.random() * 8
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3))
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uCam: { value: new THREE.Vector3() }, uL: { value: new THREE.Vector3() }, uD: { value: new THREE.Vector3(0, 0, 1) }, uK: { value: 0 }, uT: { value: 0 } },
    vertexShader: `uniform vec3 uCam; uniform vec3 uL; uniform vec3 uD; uniform float uK; uniform float uT; varying float vA;
      void main() { vec3 p = position + vec3(sin(uT * .13 + position.y) * .3, sin(uT * .07 + position.x) * .2, cos(uT * .11 + position.z) * .3);
        p = mod(p - uCam + 4., 8.) - 4. + uCam; vec3 v = p - uL; float d = length(v), c = dot(v / max(d, .001), uD);
        vA = uK * smoothstep(.9, .97, c) * clamp(1. - d / 7., 0., 1.) * smoothstep(.3, 1., d);
        vec4 mv = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * mv; gl_PointSize = 26. / -mv.z; }`,
    fragmentShader: `varying float vA; void main() { float r = length(gl_PointCoord - .5); gl_FragColor = vec4(vec3(1., .95, .85) * vA * smoothstep(.5, .1, r) * .5, 1.); }`,
  })
  const pts = new THREE.Points(g, m); pts.frustumCulled = false; return pts
}

export class MazeMode {
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(72, 1, 0.05, 60)
  readonly fac: Facility; readonly diff: Diff; readonly seed: number
  readonly L: Layout; readonly map: MazeMap; readonly level: Level
  phase: MazePhase = 'play'
  private renderer: THREE.WebGLRenderer; private input: Input; private touch: boolean; private lite: boolean
  private audio: MazeAudio
  // the player
  private pos = { x: 0, z: 0 }; private vel = { x: 0, z: 0 }; yaw = 0; pitch = 0; private eye = EYE; private roll = 0
  hp = 100; private stamina = 1; private exhausted = false; private sprintRest = 0; battery = 1; light = true; private crouch = false; private cPrev = false
  inv = { battery: 0, medkit: 0, cell: 0, card: 0 }
  private hidden = -1; private breath = 1; private holding = false; private exposed = 0; private gasp = 0
  private iframes = 0; private hurtK = 0; private shake = 0; private heal = 0; private bob = 0; private foot = 0; private cool = 0
  private cell = -1; private heat: number[] = []; private seenSector = new Set<number>()
  private time = 0; private dieT = 0; private cause = ''; private walked = 0; private notesRead = 0
  // the facility
  private lampB: Float32Array; private lampT: Float32Array; private broken: Uint8Array; private flicky: Uint8Array; private lampDelay: Float32Array
  private powered = [false, false, false, false]; private outage = [0, 0, 0, 0]; private cellLit: Float32Array; private litDirty = true
  private pool: { l: THREE.PointLight; i: number }[] = []; private poolT = 0
  private gensOn = 0; private prime = -1; private primeK = 0; private primeNoise = 0
  private exitState = 0; private exitT = 0; private alarmT = 0
  private safeBudget = new Map<number, number>(); private safeAuto = new Set<number>(); private safeFail = new Set<number>(); private inSafe = -1
  private doorT = new Map<number, number>()
  // creatures
  private stalkers: Stalker[] = []; private watcher = new Watcher(); private crawler = new Crawler()
  private views: { c: Creature; v: StalkerView | WatcherView | CrawlerView }[] = []
  private noises: Noise[] = []; private world: AIWorld
  private sil = new Silhouette(); private silT = 0; private silBurn = 0
  private scareT = 28; private stingT = 0; private calmT = 0
  // looks
  private spot: THREE.SpotLight; private spotTarget = new THREE.Object3D(); private fdir = new THREE.Vector3(0, 0, 1); private zap: THREE.PointLight
  private torch: THREE.Group; private motes: THREE.Points; private cookieTex: THREE.Texture | null = null
  private msgs: { id: number; text: string; kind: 'pa' | 'tip' | 'warn'; until: number } | null = null; private note: { title: string; text: string; until: number } | null = null
  private cullT = 0
  private v3 = new THREE.Vector3(); private v4 = new THREE.Vector3()

  constructor(renderer: THREE.WebGLRenderer, input: Input, o: MazeOptions, q: { lite: boolean; shadows: boolean; aniso: number }) {
    this.renderer = renderer; this.input = input; this.lite = q.lite
    this.touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
    this.fac = FACILITIES.find((f) => f.id === o.facility) ?? FACILITIES[0]; this.diff = DIFFS.find((d) => d.id === o.diff) ?? DIFFS[1]
    this.seed = o.seed || this.fac.seed || ((Math.random() * 1e9) | 0) + 1
    this.L = generate(genOpts(this.fac, this.diff, this.seed)); this.map = new MazeMap(this.L)
    this.level = buildLevel(this.L, this.map, { lite: q.lite, aniso: q.aniso })
    const L = this.L, N = L.lamps.length
    this.lampB = new Float32Array(N); this.lampT = new Float32Array(N); this.broken = new Uint8Array(N); this.flicky = new Uint8Array(N); this.lampDelay = new Float32Array(N); this.cellLit = new Float32Array(L.W * L.H)
    L.lamps.forEach((l, i) => { const r = Math.abs(Math.sin(i * 12.9898 + this.seed) * 43758.5453) % 1; if (l.kind === 'tube') { this.broken[i] = r < 0.22 ? 1 : 0; this.flicky[i] = r > 0.78 ? 1 : 0 } else this.flicky[i] = l.kind === 'red' && r < 0.3 ? 1 : 0 })

    // the scene: black fog that swallows anything the light does not reach, a whisper of ambient so the dark has shape
    this.scene.background = new THREE.Color('#000000')
    this.scene.fog = new THREE.FogExp2('#000000', q.lite ? 0.085 : 0.07)
    this.scene.add(new THREE.HemisphereLight('#7f8fa0', '#2a2018', this.diff.ambient), this.level.group, this.sil.root)
    const n = q.lite ? 3 : 6
    for (let i = 0; i < n; i++) { const l = new THREE.PointLight('#ffffff', 0, 8, 2); this.scene.add(l); this.pool.push({ l, i: -1 }) }
    this.zap = new THREE.PointLight('#9fd4ff', 0, 12, 2); this.scene.add(this.zap)
    // the flashlight, held low and to the right, swinging a beat behind the view
    this.spot = new THREE.SpotLight('#ffe7c2', 0, 30, 0.5, 0.55, 1.7); this.spot.target = this.spotTarget
    if (q.shadows) { this.spot.castShadow = true; this.spot.shadow.mapSize.set(1024, 1024); this.spot.shadow.camera.near = 0.15; this.spot.shadow.camera.far = 30; this.spot.shadow.bias = -0.0006; this.spot.shadow.normalBias = 0.02; this.cookieTex = cookie(); this.spot.map = this.cookieTex }
    this.scene.add(this.spot, this.spotTarget, this.camera)
    this.torch = new THREE.Group() // where the hand holds the light: low and to the right of the eyes
    this.torch.position.set(0.16, -0.17, -0.3); this.camera.add(this.torch)
    this.motes = dust(q.lite ? 120 : 260); this.scene.add(this.motes)

    // creatures
    const T = textures(q.lite ? 256 : 512, q.aniso)
    const s0 = new Stalker(); this.stalkers.push(s0)
    this.views.push({ c: s0, v: new StalkerView(T.skin) }, { c: this.watcher, v: new WatcherView(T.porcelain) }, { c: this.crawler, v: new CrawlerView(T.skin) })
    for (const v of this.views) this.scene.add(v.v.root)

    // the player wakes in a holding cell
    const sc = this.map.center(L.start); this.pos.x = sc.x; this.pos.z = sc.z; this.yaw = L.startYaw; this.cell = L.start
    Object.assign(this.inv, this.diff.kit)
    this.audio = new MazeAudio(this.map)
    for (const [e, k] of L.edge.entries()) if (k === SAFE) this.safeBudget.set(e, this.diff.safe)

    this.world = {
      map: this.map, diff: this.diff, threat: 0, noises: this.noises, heat: this.heat, lockers: this.level.lockers,
      me: { x: 0, z: 0, vx: 0, vz: 0, crouch: false, hidden: -1, safe: false, light: true, dead: false },
      lit: (x, z) => this.lit(x, z), beam: (x, y, z) => this.beam(x, y, z), seen: (c) => this.sees(c), rand: Math.random,
      hit: (c, d, how) => this.hurt(c, d, how), cue: (c, s) => this.cue(c, s), force: (e, loud) => this.forceDoor(e, loud), pull: () => this.leaveLocker(true),
    }
    { // the tall one starts asleep somewhere far off in the first sector
      const f = this.map.flow(L.start, 'stalker'); let best = L.start
      for (let c = 0; c < f.length; c++) if (f[c] > f[best] && L.need[c] === 0) best = c
      s0.spawn(this.world, best, this.diff.grace)
    }
    this.place(); this.relight(); this.lamps(0)
    // compile every material now (behind the loading veil), with every creature shown, so nothing hitches mid-chase
    for (const v of this.views) v.v.root.visible = true; this.sil.root.visible = true
    try { renderer.compile(this.scene, this.camera) } catch { /* a driver that cannot precompile still draws */ }
    for (const v of this.views) v.v.root.visible = false; this.sil.root.visible = false
    this.audio.start(); this.audio.play('powerOut')
    saveRecords((r) => { r.runs++; r.last = { facility: this.fac.id, diff: this.diff.id } })
    this.say(this.touch ? 'Drag to look · the stick walks · Use, Light and Run on the right' : 'WASD move · mouse look · Shift run · C crouch · F light · E use · Q med kit · R battery · G pulse', 'tip', 9)
    setTimeout(() => { if (this.phase === 'play') this.say('Containment failure. All personnel to the evacuation lift. Restore generator power.', 'pa', 7) }, 2500)
  }

  /* ------------------------------------------------------------------ input ------------------------------------------------------------------ */

  look(dx: number, dy: number) {
    if (this.phase !== 'play') return
    const k = 0.0023 * getSettings().look
    this.yaw -= dx * k; this.pitch = Math.max(-1.35, Math.min(1.3, this.pitch - dy * k))
    if (this.hidden >= 0) { const L = this.level.lockers[this.hidden], a = angDiff(L.yaw, this.yaw); if (Math.abs(a) > 0.6) this.yaw = L.yaw + Math.sign(a) * 0.6; this.pitch = Math.max(-0.35, Math.min(0.3, this.pitch)) }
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
    else if (k === 'v' || k === 'z') this.toggleCrouch()
  }
  toggleCrouch() { if (this.phase === 'play' && this.hidden < 0) this.crouch = !this.crouch }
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
  /** the pulse emitter: a cone of charge that slows whatever it hits for a few seconds */
  fire() {
    if (this.phase !== 'play' || this.hidden >= 0 || this.cool > 0) return
    if (!this.inv.cell) { this.say('The pulse emitter needs a charge cell.', 'warn'); this.audio.play('deny'); return }
    this.inv.cell--; this.cool = 1.4; this.zap.intensity = 40; this.audio.play('zap'); this.emit(this.pos.x, this.pos.z, 10); buzz(40)
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw); let hit = false
    for (const { c } of this.views) {
      if (!c.shown || c.state === 'off') continue
      const dx = c.x - this.pos.x, dz = c.z - this.pos.z, d = Math.hypot(dx, dz)
      if (d > 10 || (dx * fx + dz * fz) / (d || 1) < 0.86 || !this.map.los(this.pos.x, this.pos.z, c.x, c.z)) continue
      c.zap(6); hit = true
      if (c instanceof Stalker) { c.aware = 1; this.cue(c, 'growl') } else if (c instanceof Crawler) this.cue(c, 'screech')
    }
    if (hit) this.say('Hit. It is slowed. Move.', 'tip', 2.5)
  }

  /* ------------------------------------------------------------------ interaction ------------------------------------------------------------------ */

  private target(): { kind: 'item' | 'door' | 'locker' | 'gen' | 'exit' | 'leave'; i: number; text: string; ok: boolean } | null {
    if (this.hidden >= 0) return { kind: 'leave', i: this.hidden, text: 'Leave the locker', ok: true }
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
        const t = this.gensOn < 3 ? `Lift offline · ${this.gensOn}/3 generators` : this.exitState === 0 ? 'Call the lift' : this.exitState === 1 ? 'The lift is coming…' : ''
        if (t) consider(d.x, d.z, 2.6, { kind: 'exit', i: d.e, text: t, ok: this.gensOn >= 3 && this.exitState === 0 })
        continue
      }
      const text = k === LOCK && !this.map.unlocked[d.e] ? (this.inv.card >= lv ? `Swipe the Level ${lv} card` : `Level ${lv} clearance needed`) : k === SAFE && this.map.sealed[d.e] ? 'Open the safe room' : open ? 'Close the door' : 'Open the door'
      consider(d.x, d.z, 2.0, { kind: 'door', i: d.e, text, ok: !(k === LOCK && !this.map.unlocked[d.e] && this.inv.card < lv) })
    }
    this.level.lockers.forEach((l, i) => consider(l.x + Math.sin(l.yaw) * 0.6, l.z + Math.cos(l.yaw) * 0.6, 1.3, { kind: 'locker', i, text: 'Hide in the locker', ok: true }))
    this.level.gens.forEach((g, i) => { if (!g.on) consider(g.x, g.z, 2.1, { kind: 'gen', i, text: this.prime === i ? 'Starting the generator…' : 'Start the generator', ok: this.prime !== i }) })
    return best
  }
  private itemName(k: string, lv: number) { return k === 'card' ? `Take the Level ${lv} keycard` : k === 'battery' ? 'Take the battery' : k === 'medkit' ? 'Take the med kit' : k === 'cell' ? 'Take the charge cell' : 'Read the page' }

  /** E, or the Use button */
  interact() {
    if (this.phase !== 'play') return
    if (this.note) { this.note = null; return }
    const t = this.target(); if (!t) return
    switch (t.kind) {
      case 'leave': this.leaveLocker(false); break
      case 'locker': this.enterLocker(t.i); break
      case 'item': this.take(t.i); break
      case 'gen': if (this.prime < 0) { this.prime = t.i; this.primeK = 0; this.audio.play('genStart', this.genAt(t.i)); this.say('Priming the generator. It is loud. Stay close.', 'tip', 4) } break
      case 'exit':
        if (!t.ok) { this.audio.play('deny', { x: this.pos.x, y: 1.3, z: this.pos.z }); break }
        this.exitState = 1; this.exitT = 0; this.alarmT = 9; this.audio.play('beep', { x: this.pos.x, y: 1.3, z: this.pos.z }); this.emit(this.pos.x, this.pos.z, 90)
        this.say('Lift called. Doors opening in seconds. Hold on.', 'pa', 6)
        for (const s of this.stalkers) if (s.state !== 'off') { s.aware = Math.max(s.aware, 0.9) }
        break
      case 'door': this.useDoor(t.i); break
    }
  }
  private genAt(i: number) { const g = this.level.gens[i]; return { x: g.x, y: 1, z: g.z } }
  private useDoor(e: number) {
    const k = this.L.edge[e], m = edgeMid(this.L.W, e), at = { x: m.x, y: 1.3, z: m.z }
    if (k === LOCK && !this.map.unlocked[e]) {
      const lv = this.L.lock[e]
      if (this.inv.card < lv) { this.audio.play('deny', at); this.say(`Level ${lv} clearance needed. Find the card.`, 'warn', 3); return }
      this.map.setUnlocked(e); this.audio.play('beep', at); this.audio.play('unlock', at)
      for (const r of this.level.doorAt.get(e)!.reader) r.color.set('#36ff76')
      this.doorT.set(e, 1); this.audio.play('slide', at); this.emit(m.x, m.z, 9); return
    }
    if (k === SAFE && this.map.sealed[e]) this.map.setSealed(e, false)
    const to = this.map.open[e] > 0.5 ? 0 : 1; this.doorT.set(e, to)
    this.audio.play(k === DOOR ? (to ? 'doorOpen' : 'slam') : 'slide', at, to ? 1 : 0.8); this.emit(m.x, m.z, to ? 7 : 9)
    if (k === SAFE && to) { const r = this.safeRoom(e); if (r >= 0) this.safeAuto.add(e) } // opened by hand: it will not shut itself again until you come back in
  }
  private forceDoor(e: number, loud: boolean) {
    if (this.doorT.get(e) === 1 || this.map.open[e] > 0.9) return
    this.doorT.set(e, 1); const m = edgeMid(this.L.W, e)
    this.audio.play(loud ? 'slam' : 'creak', { x: m.x, y: 1.3, z: m.z }, loud ? 1 : 0.7)
    if (loud) { this.shake = Math.max(this.shake, 0.25 * Math.max(0, 1 - Math.hypot(m.x - this.pos.x, m.z - this.pos.z) / 12)); buzz(30) }
  }
  private take(id: number) {
    const v = this.level.items.find((q) => q.it.id === id); if (!v || v.taken) return
    const it = v.it, inv = this.inv
    if (it.kind === 'battery' && inv.battery >= 4) { this.say('You cannot carry more batteries.', 'warn'); return }
    if (it.kind === 'medkit' && inv.medkit >= 3) { this.say('You cannot carry more med kits.', 'warn'); return }
    if (it.kind === 'cell' && inv.cell >= 4) { this.say('You cannot carry more charge cells.', 'warn'); return }
    v.taken = true; v.mesh.visible = false
    const g = this.level.glints.geometry.getAttribute('position') as THREE.BufferAttribute; g.setY(this.level.items.indexOf(v), -50); g.needsUpdate = true
    this.audio.play('pickup'); this.emit(it.x, it.z, 1.5)
    if (it.kind === 'card') { inv.card = Math.max(inv.card, it.level); this.say(`Level ${it.level} keycard. ${it.level < 3 ? `The Level ${it.level} doors will open for you now.` : 'Every door down here opens for you now.'}`, 'tip', 5) }
    else if (it.kind === 'battery') { inv.battery++; this.say('A spare battery. R to swap it in.', 'tip', 3) }
    else if (it.kind === 'medkit') { inv.medkit++; this.say('A med kit. Q to use it.', 'tip', 3) }
    else if (it.kind === 'cell') { inv.cell++; this.say('A charge cell for the pulse emitter (G or click).', 'tip', 3) }
    else { const n = NOTES[it.level % NOTES.length]; this.note = { ...n, until: this.time + 14 }; this.notesRead++ }
  }
  private enterLocker(i: number) {
    for (const { c } of this.views) if (c.shown && c.state !== 'off' && Math.hypot(c.x - this.pos.x, c.z - this.pos.z) < 1.4) return
    this.hidden = i; this.crouch = false; this.breath = 1; this.exposed = 0; this.prime = -1
    const L = this.level.lockers[i]; this.yaw = L.yaw; this.pitch = 0; this.vel.x = this.vel.z = 0
    this.audio.play('locker', { x: L.x, y: 1, z: L.z }); this.emit(L.x, L.z, 4)
  }
  private leaveLocker(dragged: boolean) {
    if (this.hidden < 0) return
    const L = this.level.lockers[this.hidden]; this.hidden = -1
    this.pos.x = L.x + Math.sin(L.yaw) * 0.8; this.pos.z = L.z + Math.cos(L.yaw) * 0.8; this.yaw = L.yaw
    this.audio.play(dragged ? 'bang' : 'locker', { x: L.x, y: 1, z: L.z }); this.emit(L.x, L.z, 4)
    if (dragged) { this.iframes = 0; this.say('It tore the door open.', 'warn', 2.5) }
  }

  /* ------------------------------------------------------------------ the world's answers for the AI ------------------------------------------------------------------ */

  private lit(x: number, z: number) { const c = this.map.cellAt(x, z); return c < 0 ? 0 : this.cellLit[c] }
  private beam(x: number, y: number, z: number) {
    if (!this.light || this.battery <= 0 || this.hidden >= 0 || this.phase !== 'play') return 0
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

  private cue(c: Creature, s: Cue) {
    const at = { x: c.x, y: c.kind === 'crawler' ? 0.5 : c.kind === 'stalker' ? 2.2 : 1.4, z: c.z }
    const map: Partial<Record<Cue, Sfx>> = { alert: 'alert', growl: 'growl', bang: 'bang', creak: 'creak', scrape: 'scrape', miss: 'miss', hiss: 'hiss', screech: 'screech', search: 'growl' }
    if (s === 'step') { if (c.kind === 'stalker') this.audio.play('heavy', at, Math.min(1, 0.4 + c.v / 3)); return }
    if (s === 'emerge') { this.audio.play('rattle', at); this.audio.play('hiss', at, 0.7); return }
    const fx = map[s]; if (fx) this.audio.play(fx, at, s === 'search' ? 0.55 : 1)
    if (s === 'alert') {
      const d = Math.hypot(c.x - this.pos.x, c.z - this.pos.z)
      if (d < 9 && this.stingT <= 0 && getSettings().horror > 0.3) { this.audio.stinger(); this.stingT = 150 }
      this.calmT = 0
    }
  }
  private hurt(c: Creature, dmg: number, how: string) {
    if (this.iframes > 0 || this.phase !== 'play') return
    this.hp -= dmg; this.iframes = 1.1; this.hurtK = 1; this.shake = Math.max(this.shake, how === 'snap' ? 1 : 0.7); this.prime = -1
    this.audio.play(how === 'snap' ? 'snap' : 'hurt'); buzz(how === 'snap' ? [80, 40, 120] : [60, 30, 60])
    const dx = this.pos.x - c.x, dz = this.pos.z - c.z, l = Math.hypot(dx, dz) || 1; this.vel.x += (dx / l) * 3; this.vel.z += (dz / l) * 3
    if (how === 'snap') this.yaw += (Math.random() < 0.5 ? -1 : 1) * 0.5
    if (this.hp <= 0) { this.hp = 0; this.die(CAUSE[c.kind]) }
    else if (this.hp < 35) this.say(this.inv.medkit ? 'You are badly hurt. Q to use a med kit.' : 'You are badly hurt. Find a med kit, or a safe room.', 'warn', 4)
  }
  private die(cause: string) {
    this.phase = 'dying'; this.dieT = 0; this.cause = cause; this.light = false; this.audio.stinger()
    saveRecords((r) => { r.deaths++ })
  }

  /* ------------------------------------------------------------------ messages and the HUD ------------------------------------------------------------------ */

  private msgId = 0
  private say(text: string, kind: 'pa' | 'tip' | 'warn' = 'tip', secs = 5) { this.msgs = { id: ++this.msgId, text, kind, until: this.time + secs }; if (kind === 'pa') this.audio.play('chime') }
  private endInfo: MazeView['end'] = null
  view(): MazeView {
    const t = this.target(), L = this.L, cards = this.inv.card, sec = this.cell >= 0 ? L.need[this.cell] : 0
    const hint = this.gensOn >= 3 ? 'Get to the evacuation lift in Sector D and call it.' : cards < 3 && !this.anyGenReachable() ? `Find the Level ${cards + 1} keycard (${SECTORS[cards].split(' · ')[0]}).` : `Start the generator${this.gensOn ? 's' : ''} you can reach. ${cards < 3 ? `The Level ${cards + 1} card opens more of the facility.` : ''}`
    const close = this.stalkers.some((s) => s.state !== 'off' && Math.hypot(s.x - this.pos.x, s.z - this.pos.z) < 5)
    return {
      phase: this.phase, facility: this.fac.name, level: this.fac.sector, diff: this.diff.name, sector: SECTORS[sec], seed: this.seed,
      hp: Math.round(this.hp), stamina: this.stamina, exhausted: this.exhausted, battery: this.battery, light: this.light && this.battery > 0, crouch: this.crouch,
      inv: { ...this.inv }, hint,
      objectives: [{ text: `Keycards ${cards}/3`, done: cards >= 3 }, { text: `Generators ${this.gensOn}/3`, done: this.gensOn >= 3 }, { text: 'Escape by the lift', done: this.phase === 'escaped' }],
      prompt: this.phase === 'play' && t ? { text: t.text, key: this.touch ? '' : 'E', progress: t.kind === 'gen' && this.prime === t.i ? this.primeK : 0, ok: t.ok } : this.prime >= 0 ? { text: 'Starting the generator…', key: '', progress: this.primeK, ok: false } : null,
      hidden: this.hidden >= 0, breath: this.breath, holding: this.holding, close,
      safe: this.inSafe >= 0 && this.map.sealed[this.inSafe] ? this.safeBudget.get(this.inSafe) ?? 0 : -1,
      msg: this.msgs && this.msgs.until > this.time ? { id: this.msgs.id, text: this.msgs.text, kind: this.msgs.kind } : null,
      note: this.note && this.note.until > this.time ? { title: this.note.title, text: this.note.text } : null,
      hurt: this.hurtK, fear: this.fearK, cooldown: this.cool, time: this.time, end: this.endInfo,
    }
  }
  private anyGenReachable() { return this.level.gens.some((g) => !g.on && this.L.need[g.g.cell] <= this.inv.card) }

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
    if (this.phase === 'dying') { this.dieT += dt; if (this.dieT > 1.8) this.finish(false) }
    if (this.phase === 'escaping') { this.exitT += dt; if (this.exitT > 2.4) this.finish(true) }
    if (this.phase === 'play') this.move(dt)
    this.doors(dt); this.lamps(dt); this.safeRooms(dt); this.generators(dt); this.exit(dt)
    this.place(dt)
    // the creatures
    const w = this.world, me = w.me
    me.x = this.pos.x; me.z = this.pos.z; me.vx = this.vel.x; me.vz = this.vel.z; me.crouch = this.crouch; me.hidden = this.hidden; me.light = this.light && this.battery > 0
    me.safe = this.inSafe >= 0 && this.map.sealed[this.inSafe] === 1; me.dead = this.phase !== 'play'
    w.threat = (this.inv.card + this.gensOn) / 6
    for (const { c } of this.views) c.update(w, dt)
    this.noises.length = 0
    this.wake()
    this.breathe(dt)
    this.director(dt)
    for (const { c, v } of this.views) v.apply(c, dt, this.time)
    this.sound(dt)
    this.timers(dt)
    this.render()
  }

  private move(dt: number) {
    const inp = this.input.read(), c = this.input.held('c')
    if (c && !this.cPrev) this.toggleCrouch(); this.cPrev = c
    if (this.hidden >= 0) { this.vel.x = this.vel.z = 0; return }
    let x = inp.x, y = inp.y; const mag = Math.min(1, Math.hypot(x, y))
    const wantRun = inp.run && y > 0.3 && !this.crouch && !this.exhausted && this.stamina > 0 && this.prime < 0
    let sp = this.crouch ? SNEAK : wantRun ? RUN : WALK * (this.exhausted ? 0.85 : 1)
    if (this.hp < 30) sp *= 0.88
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
    // standing up is refused inside a duct
    if (!this.crouch && this.inVent()) this.crouch = true
    const moved = Math.hypot(this.pos.x - ox, this.pos.z - oz), speed = moved / dt; this.walked += moved
    // stamina: running drains it, a breather brings it back; run it flat and you are winded until a third returns
    const running = wantRun && speed > 3
    if (running) { this.stamina -= dt / this.diff.sprint; this.sprintRest = 0.9; if (this.stamina <= 0) { this.stamina = 0; this.exhausted = true; this.audio.play('gasp') } }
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
      const s = this.L.need[cell]; if (!this.seenSector.has(s)) { this.seenSector.add(s); if (s > 0) this.say(`${SECTORS[s]}`, 'pa', 3) }
      if (this.prime >= 0 && Math.hypot(this.level.gens[this.prime].x - this.pos.x, this.level.gens[this.prime].z - this.pos.z) > 2.8) { this.prime = -1; this.say('You left the generator. It stalls.', 'warn', 3) }
    }
    // the lift: through its doors and away
    if (this.exitState === 2) {
      const { dir } = this.L.exit
      if ((dir === 0 && this.pos.x > this.L.W * CELL + 0.9) || (dir === 1 && this.pos.z > this.L.H * CELL + 0.9)) { this.phase = 'escaping'; this.exitT = 0; this.doorT.set(this.L.exit.edge, 0); this.audio.play('slide'); this.say('The doors close. The lift begins to rise.', 'pa', 6) }
    }
  }
  private inVent() {
    for (const e of this.L.vents) { const m = edgeMid(this.L.W, e), a = m.alongZ ? Math.abs(this.pos.x - m.x) : Math.abs(this.pos.z - m.z), b = m.alongZ ? Math.abs(this.pos.z - m.z) : Math.abs(this.pos.x - m.x); if (a < 0.6 && b < 0.6) return true }
    return false
  }

  /** the camera, the flashlight and the dust in its beam */
  private place(dt = 0) {
    const cam = this.camera, t = this.time
    const vent = this.inVent(), want = this.phase === 'dying' ? 0.25 : this.hidden >= 0 ? 1.56 : vent ? EYE_V : this.crouch ? EYE_C : EYE
    this.eye += (want - this.eye) * Math.min(1, dt * (this.phase === 'dying' ? 2.5 : 8))
    const sp = Math.hypot(this.vel.x, this.vel.z), bobA = Math.min(1, sp / 2.2) * (this.crouch ? 0.5 : 1), ph = this.bob * Math.PI
    let x = this.pos.x, z = this.pos.z, y = this.eye + Math.abs(Math.sin(ph)) * 0.045 * bobA - 0.02 * bobA
    if (this.hidden >= 0) { const L = this.level.lockers[this.hidden]; x = L.x + Math.sin(L.yaw) * 0.34; z = L.z + Math.cos(L.yaw) * 0.34 }
    const sx = Math.cos(ph) * 0.03 * bobA
    x += -Math.cos(this.yaw) * sx; z += Math.sin(this.yaw) * sx
    if (this.shake > 0) { const s = this.shake * this.shake * 0.08; x += (Math.random() - 0.5) * s; y += (Math.random() - 0.5) * s; z += (Math.random() - 0.5) * s }
    this.roll = this.phase === 'dying' ? Math.min(1.2, this.dieT) : this.roll * (1 - Math.min(1, dt * 4))
    cam.position.set(x, y, z); cam.rotation.order = 'YXZ'; cam.rotation.set(this.pitch + (this.phase === 'dying' ? this.dieT * 0.3 : 0), this.yaw + Math.PI, this.roll)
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

  /** lamps: tubes live only on generator power (some broken, some flickering), the red emergency lamps always */
  private relight() {
    const L = this.L
    this.cellLit.fill(0)
    L.lamps.forEach((l, i) => {
      const on = l.kind === 'tube' ? this.powered[l.sector] && this.outage[l.sector] <= 0 && !this.broken[i] : true
      const was = this.lampT[i] > 0; this.lampT[i] = on ? 1 : 0
      if (on && !was) this.lampDelay[i] = Math.random() * 1.6 // a sector coming on: tube by tube, a little stutter each
      if (!on) return
      const k = l.kind === 'tube' ? 1 : l.kind === 'red' ? 0.3 : 0.25
      this.cellLit[l.cell] = Math.max(this.cellLit[l.cell], k)
      if (l.kind === 'tube') for (let d = 0; d < 4; d++) { const e = d === 0 ? l.cell * 2 : d === 1 ? l.cell * 2 + 1 : d === 2 ? (l.cell % L.W ? (l.cell - 1) * 2 : -1) : (l.cell >= L.W ? (l.cell - L.W) * 2 + 1 : -1); if (e < 0 || !this.map.transparent(e)) continue; const n = this.map.cells(e).find((q) => q !== l.cell); if (n !== undefined && n >= 0) this.cellLit[n] = Math.max(this.cellLit[n], 0.5) }
    })
    this.litDirty = false
  }
  private lamps(dt: number) {
    if (this.litDirty) this.relight()
    for (let s = 0; s < 4; s++) if (this.outage[s] > 0 && (this.outage[s] -= dt) <= 0) { this.outage[s] = 0; this.litDirty = true; if (this.powered[s]) this.say('Power restored.', 'pa', 2.5) }
    const L = this.L, t = this.time, tc = this.level.tubes, wl = this.level.wallLamps, cc = new THREE.Color()
    let dT = false, dW = false
    for (let i = 0; i < L.lamps.length; i++) {
      let b = this.lampT[i]
      if (b > 0 && this.lampDelay[i] > 0) { this.lampDelay[i] -= dt; b = Math.random() < 0.3 ? 1 : 0 }
      if (b > 0 && this.flicky[i]) { const n = Math.sin(t * 13 + i * 7) + Math.sin(t * 31 + i); b = n > 1.2 ? 0.1 : n > 0.9 ? 0.6 : 1 }
      if (Math.abs(b - this.lampB[i]) < 0.02) continue
      this.lampB[i] = b; const l = L.lamps[i], c = LAMP_COL[l.kind], k = l.kind === 'tube' ? 0.06 + b * 2.4 : 0.15 + b * 1.6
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
      this.pool.forEach((p, k) => { p.i = cand[k]?.[1] ?? -1; if (p.i >= 0) { const l = L.lamps[p.i]; p.l.position.set(l.x, l.y - 0.15, l.z); p.l.color.copy(LAMP_COL[l.kind]); p.l.distance = LAMP_D[l.kind] } })
    }
    for (const p of this.pool) p.l.intensity = p.i >= 0 ? LAMP_I[L.lamps[p.i].kind] * this.lampB[p.i] : 0
  }

  private safeRoom(e: number) { const [a, b] = this.map.cells(e); for (const c of [a, b]) if (c >= 0 && this.L.room[c] >= 0 && this.L.rooms[this.L.room[c]].kind === 'safe') return this.L.room[c]; return -1 }
  /** safe rooms: the door shuts behind you and seals for a while on reserve power, healing you; then it fails for good */
  private safeRooms(dt: number) {
    const r = this.cell >= 0 ? this.L.room[this.cell] : -1, inRoom = r >= 0 && this.L.rooms[r].kind === 'safe'
    let edge = -1
    if (inRoom) for (const [e] of this.safeBudget) if (this.safeRoom(e) === r) edge = e
    if (!inRoom) { if (this.inSafe >= 0) this.safeAuto.delete(this.inSafe); this.inSafe = -1; return }
    this.inSafe = edge; if (edge < 0) return
    const budget = this.safeBudget.get(edge)!, m = edgeMid(this.L.W, edge)
    const intruder = this.views.some(({ c }) => c.shown && c.state !== 'off' && this.map.cellAt(c.x, c.z) >= 0 && this.L.room[this.map.cellAt(c.x, c.z)] === r)
    if (!this.safeAuto.has(edge) && budget > 0 && !this.safeFail.has(edge) && Math.hypot(m.x - this.pos.x, m.z - this.pos.z) > 1.3 && !intruder) {
      this.safeAuto.add(edge); if (this.map.open[edge] > 0.05) { this.doorT.set(edge, 0); this.audio.play('slide', { x: m.x, y: 1.3, z: m.z }) }
      this.say(`Safe room. The seal holds for ${Math.round(budget)} seconds.`, 'pa', 4)
    }
    if (this.map.open[edge] < 0.03 && budget > 0 && !intruder) this.map.setSealed(edge, true)
    if (this.map.sealed[edge]) {
      const left = budget - dt; this.safeBudget.set(edge, left)
      if (this.hp < 80) this.hp = Math.min(80, this.hp + dt * 4)
      if (left <= 0) { // the reserve is gone: the seal fails and the door rolls open
        this.safeBudget.set(edge, 0); this.safeFail.add(edge); this.map.setSealed(edge, false); this.doorT.set(edge, 1); this.alarmT = 4
        this.audio.play('powerOut', { x: m.x, y: 2, z: m.z }); this.say('Seal failure. This room is no longer safe.', 'pa', 5)
        for (const rd of this.level.doorAt.get(edge)?.reader ?? []) rd.color.set('#ff2b1c')
      }
    }
  }

  private generators(dt: number) {
    for (const g of this.level.gens) if (g.on) g.fan.rotation.x += dt * 25
    if (this.prime < 0) return
    const g = this.level.gens[this.prime]
    if (Math.hypot(g.x - this.pos.x, g.z - this.pos.z) > 2.8 || this.hidden >= 0) { this.prime = -1; return }
    this.primeK += dt / 5
    if ((this.primeNoise -= dt) <= 0) { this.primeNoise = 1; this.emit(g.x, g.z, 22); this.audio.play('impact', { x: g.x, y: 0.8, z: g.z }, 0.6) }
    if (this.primeK < 1) return
    g.on = true; g.lamp.color.set('#36ff76'); this.prime = -1; this.gensOn++
    const s = g.g.sector; this.powered[s] = true; if (s === 1) this.powered[0] = true; this.litDirty = true
    this.audio.play('powerOn', { x: g.x, y: 1, z: g.z }); this.emit(g.x, g.z, 30)
    this.say(this.gensOn >= 3 ? 'All generators running. The evacuation lift has power.' : `Generator online. Power restored to ${SECTORS[s].split(' · ')[0]}. ${this.gensOn} of 3.`, 'pa', 6)
    if (this.gensOn >= 3) { const ex = this.level.doorAt.get(this.L.exit.edge); for (const r of ex?.reader ?? []) r.color.set('#ffb21e'); this.powered[3] = true }
  }
  private exit(dt: number) {
    if (this.exitState !== 1) return
    this.exitT += dt
    if (this.exitT > 5 && !this.doorT.has(this.L.exit.edge) && this.map.open[this.L.exit.edge] < 0.5) { this.doorT.set(this.L.exit.edge, 1); this.audio.play('slide', { ...this.exitAt(), y: 1.4 }); this.level.exitLight.intensity = 6 }
    if (this.map.open[this.L.exit.edge] > 0.95) { this.exitState = 2; this.say('The lift is here. Get in!', 'pa', 5); const ex = this.level.doorAt.get(this.L.exit.edge); for (const r of ex?.reader ?? []) r.color.set('#36ff76') }
  }
  private exitAt() { const m = edgeMid(this.L.W, this.L.exit.edge); return { x: m.x, z: m.z } }

  /** the porcelain one wakes when you first reach sector B; the crawler when the first generator shakes the ducts; a second tall one once two generators run */
  private wake() {
    const w = this.world
    if (this.watcher.state === 'off' && this.cell >= 0 && this.L.need[this.cell] >= 1) this.watcher.spawn(w)
    if (this.crawler.state === 'off' && this.gensOn >= 1) { this.crawler.wake(w); this.audio.play('rattle', null, 0.5) }
    if (this.stalkers.length === 1 && this.gensOn >= 2 && this.diff.id !== 'survivor') {
      const s = new Stalker(); this.stalkers.push(s); const v = new StalkerView(textures(this.lite ? 256 : 512, 1).skin); this.views.push({ c: s, v }); this.scene.add(v.root)
      const c = (() => { const f = this.map.flow(this.cell, 'stalker'); let best = -1; for (let q = 0; q < f.length; q++) if (f[q] >= 8 && (best < 0 || Math.random() < 0.15)) best = q; return best })()
      if (c >= 0) { s.spawn(w, c, 4); this.audio.scream(0.7); this.say('Somewhere below, something else has woken.', 'warn', 4) }
    }
  }

  /** in a locker with the tall one close: hold your breath, but not for too long */
  private breathe(dt: number) {
    this.holding = false
    if (this.hidden < 0) { this.breath = Math.min(1, this.breath + dt * 0.3); this.exposed = 0; return }
    const s = this.stalkers.find((q) => q.state !== 'off' && Math.hypot(q.x - this.pos.x, q.z - this.pos.z) < 4.5)
    const hold = (this.input.held(' ') || this.input.sprint) && this.breath > 0 && this.gasp <= 0
    this.holding = hold
    if (hold) { this.breath -= dt / ({ survivor: 6, operative: 5, nightmare: 4 }[this.diff.id] ?? 5); if (this.breath <= 0) { this.breath = 0; this.gasp = 2; this.audio.play('gasp'); if (s) s.found(this.hidden) } }
    else { this.breath = Math.min(1, this.breath + dt * 0.25); if (this.gasp > 0) this.gasp -= dt }
    if (s && !hold && !s.chasing) { this.exposed += dt * (1.2 - this.stamina * 0.6); if (this.exposed > 1.6) { s.found(this.hidden); this.exposed = 0 } } else this.exposed = Math.max(0, this.exposed - dt)
  }

  /** the director: small scares in the quiet stretches, never while something is already after you */
  private director(dt: number) {
    const chase = this.stalkers.some((s) => s.chasing) || this.crawler.state === 'hunt'
    if (chase) { this.calmT = 0; return }
    this.calmT += dt
    if (this.silT > 0) { // the figure at the end of the corridor
      this.silT -= dt
      const r = this.sil.root, d = Math.hypot(r.position.x - this.pos.x, r.position.z - this.pos.z)
      this.silBurn = this.beam(r.position.x, 1.5, r.position.z) > 0.1 ? this.silBurn + dt : this.silBurn
      if (this.silT <= 0 || d < 7 || this.silBurn > 0.25) { r.visible = false; this.silT = 0; if (this.silBurn > 0.25) this.audio.whisper() }
      return
    }
    if (this.hidden >= 0 || this.inSafe >= 0 || this.calmT < 12 || this.phase !== 'play') return
    if ((this.scareT -= dt) > 0) return
    this.scareT = (26 + Math.random() * 26) * (1 - 0.35 * this.world.threat)
    const px = this.pos.x, pz = this.pos.z, R = Math.random()
    const nearCell = (lo: number, hi: number) => { const f = this.map.flow(this.cell, 'sound'), c: number[] = []; for (let q = 0; q < f.length; q++) if (f[q] >= lo && f[q] <= hi) c.push(q); return c.length ? c[Math.floor(Math.random() * c.length)] : -1 }
    if (R < 0.16) this.audio.scream(0.4 + Math.random() * 0.6)
    else if (R < 0.32) { const c = nearCell(2, 4); if (c >= 0) this.audio.play('impact', { x: cx(this.L, c), y: 1.5, z: cz(this.L, c) }) }
    else if (R < 0.44) { const back = angDiff(0, this.yaw + Math.PI); this.audio.steps(Math.max(-1, Math.min(1, Math.sin(back) * 0.8))) }
    else if (R < 0.54) this.audio.whisper()
    else if (R < 0.66) { // the lights near you stutter and die for a moment
      const s = this.cell >= 0 ? this.L.need[this.cell] : 0
      if (this.powered[s]) { this.outage[s] = 6 + Math.random() * 10; this.litDirty = true; this.audio.play('powerOut'); this.say('Power fluctuation.', 'pa', 2.5) } else this.audio.play('powerOut', null, 0.5)
    }
    else if (R < 0.78) { const v = this.L.vents.map((e) => edgeMid(this.L.W, e)).find((m) => Math.hypot(m.x - px, m.z - pz) < 16); if (v) this.audio.play('rattle', { x: v.x, y: 0.5, z: v.z }) }
    else if (R < 0.88) { // a door you left open slams somewhere close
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
    for (const s of this.stalkers) { const d = near(s); fear = Math.max(fear, s.chasing ? 1 : Math.min(0.8, s.aware * 0.6 + Math.max(0, 1 - d / 16) * 0.5)); if (s.chasing) chase = 1; prox = Math.max(prox, Math.max(0, 1 - d / 8)) }
    { const d = near(this.watcher); fear = Math.max(fear, Math.max(0, 1 - d / 12) * 0.85); prox = Math.max(prox, Math.max(0, 1 - d / 6)) }
    { const d = near(this.crawler); if (this.crawler.state === 'hunt') { fear = Math.max(fear, 0.75); chase = Math.max(chase, Math.max(0, 1 - d / 14) * 0.7) } }
    if (this.hp < 35) fear = Math.max(fear, 0.45)
    this.fearK += (fear - this.fearK) * Math.min(1, dt * 2)
    const cam = this.camera; cam.getWorldDirection(this.v3)
    const vent = this.inVent(), room = this.cell >= 0 ? this.L.room[this.cell] : -1, space: Space = vent ? 'duct' : room >= 0 ? (this.L.rooms[room].cells.length >= 6 ? 'chamber' : 'room') : 'hall'
    this.audio.listen(cam.position.x, cam.position.y, cam.position.z, this.v3.x, this.v3.y, this.v3.z, dt, space)
    const mix = { fear: this.fearK, chase, near: prox, breath: this.hidden >= 0 ? (this.holding ? 0 : 0.4) : Math.max(0, 1 - this.stamina) * 0.9 + (this.hp < 35 ? 0.3 : 0), silence: this.holding ? 1 : this.hidden >= 0 ? 0.4 : 0, wind: vent ? 0.7 : 0.25 }
    this.audio.update(dt, mix, { alarm: this.alarmT > 0 || this.exitState === 1, hum: this.gensOn ? 1 : 0.7, under: this.hidden >= 0 ? 0.35 : 0 })
    // creature voices and the building's own
    this.stalkers.forEach((s, i) => this.audio.loop(`rasp${i}`, 'rasp', s.shown && s.stun <= 0 ? (s.chasing ? 0.9 : 0.5) : 0, { x: s.x, y: 2.3, z: s.z }, dt))
    this.audio.loop('skitter', 'skitter', this.crawler.shown ? Math.min(1, this.crawler.v / 2.5) * 0.9 : 0, { x: this.crawler.x, y: 0.4, z: this.crawler.z }, dt, Math.min(1.5, this.crawler.v / 3))
    this.level.gens.forEach((g, i) => this.audio.loop(`gen${i}`, 'gen', g.on ? 0.7 : 0, { x: g.x, y: 0.8, z: g.z }, dt, 1))
    const vents = this.L.vents.map((e) => edgeMid(this.L.W, e)).map((m) => ({ m, d: Math.hypot(m.x - this.pos.x, m.z - this.pos.z) })).sort((a, b) => a.d - b.d)
    for (let i = 0; i < 2; i++) this.audio.loop(`vent${i}`, 'vent', vents[i] && vents[i].d < 20 ? 0.35 : 0, vents[i] ? { x: vents[i].m.x, y: 0.5, z: vents[i].m.z } : null, dt)
    let bz = 0
    for (let i = 0; i < this.L.lamps.length && bz < 2; i++) { const l = this.L.lamps[i]; if (!this.flicky[i] || this.lampT[i] <= 0 || l.kind !== 'tube' || Math.hypot(l.x - this.pos.x, l.z - this.pos.z) > 14) continue; this.audio.loop(`buzz${bz}`, 'buzz', 0.25, { x: l.x, y: l.y, z: l.z }, dt, this.lampB[i]); bz++ }
    for (; bz < 2; bz++) this.audio.loop(`buzz${bz}`, 'buzz', 0, null, dt)
  }

  private timers(dt: number) {
    this.iframes = Math.max(0, this.iframes - dt); this.hurtK = Math.max(0, this.hurtK - dt * 1.4); this.shake = Math.max(0, this.shake - dt * 1.8); this.cool = Math.max(0, this.cool - dt)
    this.stingT = Math.max(0, this.stingT - dt); this.alarmT = Math.max(0, this.alarmT - dt); this.zap.intensity *= Math.exp(-dt * 9); this.zap.position.copy(this.camera.position)
    if (this.heal > 0) { const h = Math.min(this.heal, dt * 25); this.heal -= h; this.hp = Math.min(100, this.hp + h) }
    if (this.light && this.battery > 0 && this.hidden < 0 && this.phase === 'play') { this.battery = Math.max(0, this.battery - dt * this.diff.drain); if (this.battery === 0) this.say(this.inv.battery ? 'The light dies. R to change the battery.' : 'The light dies.', 'warn', 4) }
    if (this.note && this.note.until <= this.time) this.note = null
  }

  private finish(escaped: boolean) {
    this.phase = escaped ? 'escaped' : 'dead'
    const key = bestKey(this.fac.id, this.diff.id), prev = records().best[key] ?? null, t = this.time, newBest = escaped && (prev === null || t < prev)
    if (escaped) saveRecords((r) => { r.escapes++; if (newBest) r.best[key] = t })
    this.endInfo = { escaped, title: escaped ? 'You made it out' : 'Signal lost', cause: escaped ? `${this.fac.name}, ${this.diff.name}. The lift carries you up out of the dark.` : this.cause, time: t, best: escaped && newBest ? t : prev, newBest, cards: this.inv.card, gens: this.gensOn, notes: this.notesRead }
    this.input.hold(true); if (document.pointerLockElement) document.exitPointerLock()
  }

  private render() {
    const r = this.renderer, ex = r.toneMappingExposure, hz = FOG_FX.height.z, s = FOG_FX.scatter, sx = s.x, sy = s.y, sz = s.z
    r.toneMappingExposure = 1.15; FOG_FX.height.z = 0; s.x = s.y = s.z = 0
    if ((this.cullT -= 1) <= 0) { // whole chunks, doors and items beyond the fog are not drawn
      this.cullT = 8; const px = this.camera.position.x, pz = this.camera.position.z
      for (const c of this.level.chunks) c.obj.visible = Math.hypot(c.x - px, c.z - pz) < 42
      for (const d of this.level.doors) { d.leaf.visible = Math.hypot(d.x - px, d.z - pz) < 32; if (d.leaf2) d.leaf2.visible = d.leaf.visible }
      for (const v of this.level.items) if (!v.taken) v.mesh.visible = Math.hypot(v.it.x - px, v.it.z - pz) < 26
    }
    try { r.render(this.scene, this.camera) } finally { r.toneMappingExposure = ex; FOG_FX.height.z = hz; s.x = sx; s.y = sy; s.z = sz }
  }
  resize(w: number, h: number) {
    const a = w / Math.max(1, h); this.camera.aspect = a
    this.camera.fov = this.touch ? (a < 1 ? 82 : 2 * Math.atan(Math.tan(40 * Math.PI / 180) / a) * 180 / Math.PI + 18) : 72
    this.camera.updateProjectionMatrix()
  }

  /** leave Site Umbra: stop its sound, let go of every GPU resource it made */
  dispose() {
    this.audio.stop()
    this.level.dispose()
    for (const { v } of this.views) v.dispose()
    this.sil.dispose()
    this.motes.geometry.dispose(); (this.motes.material as THREE.Material).dispose()
    this.torch.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose() } })
    this.cookieTex?.dispose(); this.spot.shadow.map?.dispose(); this.spot.dispose()
    for (const p of this.pool) p.l.dispose()
    this.zap.dispose(); this.scene.clear()
    releaseTextures()
  }
}

