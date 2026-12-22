import * as THREE from 'three'
import { Avatar } from './avatar'
import { makeRig } from './skinned'
import { charCard, makeCharacter, type CharId } from '../character/proc/registry'
import { defaultLook } from '../character/rig'
import { hipPivot, type Rig } from '../character/rig'
import type { Multiplayer, RemotePlayer } from './multiplayer'
import { Controller, type Events } from './controller'
import { POSTURES } from '../character/pose'
import { HORIZON, SUN_DIR, ZENITH, buildSky } from './sky'
import { LAKES, POND, ROADS, RIVER_W, WORLD, buildTerrain, height, jungleK, riverAt, waterDepth, waterLevel } from './terrain'
import { Ghost, type Body, type GhostCtx } from './ghost'
import { nearSite } from './horror/sites'
import { Horror } from './horror/horror'
import { buildVegetation, windU, type Quality, type Solid } from './vegetation'
import { buildWater } from './water'
import { Swing } from './swing'
import { Boat, type Ride } from './boat'
import type { NetState } from '../net/state'
import { Car, carEnvironment } from './car'
import { Bike } from './bike'
import { buildWorldProps } from './world'
import { Flock } from './sheep'
import { Bench, buildGarden, buildTulipPatches } from './garden'
import { BENCHES, CAR_SPOT, COTTAGE, cottageLocal, cottageWorld, inCottage } from './landmarks'
import { Adventure } from './adventure'
import { Tether } from './tether'
import { inRidge, ridgeWaterDist } from './ridge'
import { Cottage } from './cottage'
import { Paapie } from './paapie'
import { Ball } from './ball'
import { sound } from '../audio/sound'
import { bakeMap } from './minimap'
import { buildNature, loadNature } from './nature'
import { OrbitCamera } from './camera'
import { Input } from './input'
import { Ambient } from './ambient'
import { SKY_KINDS, WEATHERS, getSettings, onSettings, setSettings, type Settings } from '../settings'
import { Atmosphere } from './atmosphere'
import { Picnic } from './picnic'
import { Hollow, HOLLOW_EDGE, HOLLOW_GATE } from './hollow'
import { Activities, type ActView } from './activities'
import { Wildlife } from './wildlife'
import { Village, ZONES, zoneAt } from './village'
import { getProgress, update as updateProgress } from '../progress'
import { Travel } from './travel'
import { REALM } from './terrain'

const FOG = 0.0034
/** metres from x,z to the nearest open water (pond or river), roughly; far away reads as 40 */
const waterDist = (x: number, z: number) => { if (inRidge(x, z)) return ridgeWaterDist(x, z); const r = riverAt(x, z); let d = Math.min(r ? Math.max(0, r.d - RIVER_W) : 40, Math.max(0, Math.hypot(x - POND.x, z - POND.z) - POND.r)); for (const L of LAKES) d = Math.min(d, Math.max(0, Math.hypot(x - L.x, z - L.z) - L.r * 1.2)); return d }
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))

/** The world and its main loop: renderer, scene, lights, the player, the rides, and the per-frame update order. */
export class Game {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(58, 1, 0.1, 1800)
  readonly ctl = new Controller()
  avatar: Rig = new Avatar()
  mp: Multiplayer | null = null
  /** the mountain expedition (Lumen Ridge): gameplay lives here, the meshes load on first approach */
  adventure: Adventure = new Adventure(this)
  /** drag partner and the chain */
  tether = new Tether(this)
  /** the destinations (src/three/realms): where you are and the trip between */
  readonly travel = new Travel(this)
  /** meadow meshes kept only for hiding while away (the rest are fields) */
  private homeExtra: THREE.Object3D[] = []
  onAdventure?: () => void
  private ridgeLoading = false
  readonly swing = new Swing()
  readonly boat = new Boat()
  readonly car = new Car()
  /** who simulates the car and sends where it is: whoever drove it last (nobody until someone does) */
  carOwner: 'me' | 'remote' | 'none' = 'none'
  /** the tandem beside the cottage, run the same way as the car: whoever rode in front last */
  readonly bike = new Bike()
  bikeOwner: 'me' | 'remote' | 'none' = 'none'
  private camBoost = 0; private lastLook = 0; private fovX = 0; private baseFov = 58
  readonly flock = new Flock()
  readonly picnic = new Picnic()
  hollow!: Hollow
  /** the hollow's night ghost (one screen runs it, like Paapie) */
  readonly ghost = new Ghost()
  private shakeT = 0
  /** seconds left frozen by the ghost (me), and how long my partner has left as far as this screen knows */
  frozen = 0; private pFrozen = 0
  get pFrozenSecs() { return this.pFrozen }
  /** Nightfall, the co-op horror campaign in the jungle (src/three/horror) */
  horror!: Horror
  /** plant density for this device */
  quality!: Quality
  /** a short camera shake (seconds) */
  shake(k: number) { this.shakeT = Math.max(this.shakeT, k) }
  paapie!: Paapie
  readonly ball = new Ball()
  readonly village = new Village()
  readonly wild = new Wildlife()
  private zone: string | null = null; private zoneT = 0
  readonly acts = new Activities((t) => this.ctl.ev.message?.(t))
  nightK = 0; private throwing = false
  private aim = { on: false, x: 0, y: 0 }
  private aimRing!: THREE.Mesh; private aimDots!: THREE.Points; private aimPos!: THREE.BufferAttribute
  private petCtx = { me: new THREE.Vector3(), meYaw: 0, meMoving: false, mePosture: 'stand', other: null as THREE.Vector3 | null, ball: this.ball, spots: [] as THREE.Vector3[], trees: [] as Solid[], butterflies: [] as THREE.Vector3[], night: 0 }
  private cottage!: Cottage
  private hemi = new THREE.HemisphereLight('#cfe6ff', '#86a85a', 1.7)
  atmo!: Atmosphere
  private rainT = 0; private coupleT = 6
  /** one line each, said as you sit down: the three garden alcoves, the pond, the river, the hilltop */
  readonly benches = BENCHES.map((b, i) => new Bench(b, [
    'The roses are out. Stay as long as you like.', 'A quiet corner, all in bloom.', 'Breathe in. Everything here is flowering.',
    'Watch the water for a while.', 'Let the river do the moving.', 'The whole meadow, all at once. Take your time.',
    'The porch light is on. Stay a while.', 'Warm, and the fire is right there.', 'Soft blankets, and nowhere to be.',
    'The sun sets right over there. Stay for it.', 'The sun comes up over everything from here.', 'On a clear night, the whole sky.', 'The lake is still. Unpack the basket whenever.', 'Mirror-flat water. Nothing needs doing.', 'Clover as far as you can see.', 'Bluebells all around. Breathe slowly.'][i] ?? 'Sit a while. Nothing needs doing.'))
  readonly input: Input
  readonly cam: OrbitCamera
  private soundT = 0
  terrainGeo!: THREE.BufferGeometry
  private mapImg: HTMLCanvasElement | null = null
  /** the painted world for the minimap, made on first use */
  get mapImage() { return (this.mapImg ??= bakeMap(this.terrainGeo, this.veg.solids, this.lowQuality ? 512 : 768)) }
  /** everything the minimap draws, read once per frame */
  mapView() {
    const r = this.mp?.remote
    return {
      x: this.ctl.pos.x, z: this.ctl.pos.z, yaw: this.ctl.yaw, look: this.cam.camYaw,
      partner: r && r.rig.root.visible ? { x: r.pos.x, z: r.pos.z, name: r.member.display, here: r.status === 'online' } : null,
      boat: { x: this.boat.group.position.x, z: this.boat.group.position.z, yaw: this.boat.yaw },
      car: { x: this.car.x, z: this.car.z, yaw: this.car.yaw }, driving: this.ctl.inCar,
      sheep: this.flock.group.children.map((c) => c.position),
    }
  }
  mySlot = 0 // bf 0, gf 1: which end of the plank is theirs
  private sun = new THREE.DirectionalLight('#ffe1b0', 2.3)
  private water; private sky; private veg; private ambient
  private raf = 0; private last = performance.now(); private disposed = false
  private ray = new THREE.Raycaster(); private tmp = new THREE.Vector3(); private ndc = new THREE.Vector2()
  private people: THREE.Vector3[] = []
  private lowQuality: boolean
  private qual = getSettings().quality
  private unsub: () => void
  private frames = 0; private frameT = 0

  private canvas: HTMLCanvasElement
  constructor(canvas: HTMLCanvasElement, ev: Events) {
    this.canvas = canvas
    const mobile = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600
    this.lowQuality = mobile
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.5 : 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.toneMapping = THREE.NeutralToneMapping
    this.renderer.toneMappingExposure = 1.0

    const q: Quality = mobile ? { grass: 0.55, trees: 0.6, flowers: 0.6, grassFar: 48 } : { grass: 1, trees: 1, flowers: 1, grassFar: 72 }
    this.quality = q
    this.scene.fog = new THREE.FogExp2(new THREE.Color('#d6e6ee'), FOG)
    this.scene.background = HORIZON

    this.sky = buildSky(); this.scene.add(this.sky.group)
    const terrain = new THREE.Mesh(buildTerrain(mobile ? 240 : 340), new THREE.MeshLambertMaterial({ vertexColors: true }))
    this.terrainGeo = terrain.geometry
    terrain.receiveShadow = true; this.scene.add(terrain); this.homeExtra.push(terrain)
    this.veg = buildVegetation(q); this.scene.add(this.veg.group)
    // the real plant models arrive a moment later and replace the low-poly stand-ins near the player
    loadNature().then((A) => { if (!this.disposed) this.veg.nature = buildNature(this.veg, A, q, mobile) }).catch((e) => console.warn('nature models failed to load', e))
    this.water = buildWater(SUN_DIR, HORIZON, ZENITH, FOG); this.scene.add(this.water.group)
    { const wp = buildWorldProps(mobile).group; this.homeExtra.push(wp); this.scene.add(wp, this.car.group, this.car.effects, this.bike.group) }
    this.bike.onBump = (s) => sound.thump(s * 0.6)
    this.car.setEnvironment(carEnvironment(this.renderer, SUN_DIR))
    this.car.onSplash = (x, z, s) => this.water.ripple(x, z, s)
    this.car.onBump = (s) => sound.thump(s)
    this.scene.add(this.avatar.root, this.swing.group, this.boat.group, this.boat.dock, this.flock.group)

    this.scene.add(this.hemi, this.picnic.group)
    this.sun.position.copy(SUN_DIR).multiplyScalar(70)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048)
    const sc = this.sun.shadow.camera as THREE.OrthographicCamera
    const ext = mobile ? 22 : 30; sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 1; sc.far = 160
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.04
    this.scene.add(this.sun, this.sun.target)

    this.ambient = new Ambient(this.scene, mobile) // butterflies, falling leaves, pollen, hearts
    this.ctl.butterflies = this.ambient.butterflyPos
    this.atmo = new Atmosphere({ scene: this.scene, sun: this.sun, hemi: this.hemi, sky: this.sky, water: this.water, grass: this.veg.grassTint, fogBase: FOG, mood: (n) => { this.ambient.setMood(n); this.picnic.setNight(n); this.cottage?.setNight(n); this.nightK = n } }, mobile)
    this.atmo.snap(getSettings().sky, getSettings().weather); this.skyKey = `${getSettings().sky}|${getSettings().weather}`
    // the camera stays out of the leaves, the trunks and the swing's tree (all fixed, so gathered once)
    this.hollow = new Hollow(q, nearSite); this.scene.add(this.hollow.group); this.ghost.attach(this.scene)
    { const say = (s: string) => { if (jungleK(this.ctl.pos.x, this.ctl.pos.z) > 0.2) this.ctl.ev.message?.(s) }, who = () => this.mp?.name ?? 'your person'
      this.ghost.ev = {
        appear: (slot) => { if (!this.horror.on) say(slot === this.mySlot ? 'Something pale is hunting for you… Keep moving.' : `Something pale is hunting for ${who()}…`) }, // in Nightfall it arrives unannounced
        chase: (slot) => say(slot === this.mySlot ? 'The ghost has seen you. Run!' : `The ghost is after ${who()}. Run!`),
        state: (s, prev, slot) => this.horror?.ghostState(s, prev, slot),
        boo: (slot) => { if (this.ghost.pos.distanceTo(this.ctl.pos) < 30) sound.boo(); if (slot === this.mySlot) this.scared(); else if (this.mp?.remote?.live) { this.pFrozen = this.horror?.on ? this.horror.freezeSecs() : 8; say(`Boo! ${who()} is frozen. Run to them and break the spell!`) } },
        lost: () => say(this.horror.on ? 'It lost your trail. Keep quiet.' : 'It lost you. Phew.'),
      } }
    this.horror = new Horror(this)
    this.cam = new OrbitCamera(this.camera, { canopies: [...this.veg.canopies, ...this.swing.canopySpheres()], trunks: [...this.veg.solids, ...this.village.solids, ...this.hollow.solids, this.swing.solid] })

    this.ctl.yaw = this.ctl.faceYaw = 2.1
    const garden = buildGarden(q); this.scene.add(garden.group, ...this.benches.map((b) => b.group)); this.homeExtra.push(garden.group)
    this.veg.flowerSpots.push(...garden.spots) // the butterflies find the garden
    this.paapie = new Paapie(mobile ? 3 : 5); this.cottage = new Cottage(q); this.scene.add(this.cottage.group, this.cottage.coffee.held, this.paapie.group, this.ball.mesh)
    { // the landing marker shown while aiming a throw: a ring where it will land and a dotted arc to it
      this.aimRing = new THREE.Mesh(new THREE.RingGeometry(0.26, 0.34, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#fff4d6', transparent: true, opacity: 0.85, depthWrite: false }))
      const g = new THREE.BufferGeometry(); this.aimPos = new THREE.BufferAttribute(new Float32Array(26 * 3), 3); g.setAttribute('position', this.aimPos)
      this.aimDots = new THREE.Points(g, new THREE.PointsMaterial({ color: '#fff4d6', size: 0.09, transparent: true, opacity: 0.8, depthWrite: false })); this.aimDots.frustumCulled = false
      this.aimRing.visible = this.aimDots.visible = false; this.scene.add(this.aimRing, this.aimDots)
    }
     this.veg.flowerSpots.push(...this.cottage.spots)
    const tulips = buildTulipPatches(q, this.veg.solids); this.scene.add(tulips.group); this.homeExtra.push(tulips.group); this.veg.flowerSpots.push(...tulips.spots) // and the wild tulips
    this.ctl.solids = [...this.veg.solids, ...this.village.solids, ...this.hollow.solids, this.swing.solid, ...garden.solids, ...this.benches.flatMap((b) => b.solids), ...this.cottage.solids]; this.paapie.solids = this.ctl.solids; this.paapie.onHeart = (p) => this.ambient.spawnHeart(p); this.ctl.swing = this.swing; this.ctl.boat = this.boat; this.ctl.car = this.car; this.car.solids = this.ctl.solids; this.parkCar(); this.ctl.bike = this.bike; this.bike.solids = this.ctl.solids; this.parkBike(); this.ctl.bigTrees = this.veg.bigTrees
    this.ctl.ev = { ...ev, step: (side, power, wet) => { if (this.avatar.footfall === undefined) sound.step(wet ? 'water' : 'grass', side, power, 0) }, splash: (x, z) => { this.water.ripple(x, z, 1.8); setTimeout(() => this.water.ripple(x, z, 1.2), 160) }, ripple: (x, z, s) => { this.water.ripple(x, z, s); ev.ripple?.(x, z, s) }, heart: (p) => { this.spawnHeart(p); ev.heart?.(p) } }

    this.scene.add(this.acts.group, this.wild.group, this.village.group); this.wild.onSeen = (s) => { if (!getProgress().seen.includes(s)) { updateProgress((p) => { p.seen.push(s); return p }); this.ctl.ev.message?.(`You spotted a ${s}. Added to the journal.`) } }; this.cottage.setTone(getProgress().home)
    this.boat.onWake = (x, z, s) => this.water.ripple(x, z, s)
    this.flock.onBaa = (x, z) => { // heard from the camera: quieter far away, panned left or right
      const c = this.camera.position, dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz) || 1, yaw = this.cam.camYaw
      sound.baa(Math.hypot(x - this.ctl.pos.x, z - this.ctl.pos.z), (dx * -Math.cos(yaw) + dz * Math.sin(yaw)) / d)
    }

    this.ctl.inCorridor = (x, z) => !REALM.land && inRidge(x, z); this.ctl.noFly = (x, z) => !REALM.land && inRidge(x, z)
    this.input = new Input(canvas, { rotate: (dx, dy) => { this.lastLook = performance.now(); this.cam.rotate(dx, dy) }, horn: () => this.horn(), zoom: (dy) => this.cam.zoom(dy), click: (e) => this.click(e), wave: () => this.interact(), key: (k) => this.key(k), fly: () => this.toggleFlight(), jump: () => this.jump(), hand: () => this.hand(), drag: () => this.adventure?.drag() })
    this.unsub = onSettings(() => { const s = getSettings(); if (s.quality !== this.qual) this.applyQuality(); this.applySky(); this.shareSky(s) })
    this.ro.observe(canvas)
    this.applyQuality()
    this.raf = requestAnimationFrame(this.loop)
  }

  /** a tap or click on the world: say hi to the player's character, ripple the water, or capture the mouse */
  private click(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect()
    this.ray.setFromCamera(this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera)
    if (this.ctl.inCar || this.ctl.onBike) { if (e.pointerType === 'mouse' && !this.input.locked) this.canvas.requestPointerLock?.(); return }
    if (this.ray.intersectObject(this.avatar.root, true).length) return this.ctl.tap()
    // march along the ray to find where the tap meets the ground
    for (let d = 2; d < 120; d += 0.6) {
      this.ray.ray.at(d, this.tmp)
      if (this.tmp.y < height(this.tmp.x, this.tmp.z)) { if (waterDepth(this.tmp.x, this.tmp.z) > 0.05) this.ctl.ev.ripple?.(this.tmp.x, this.tmp.z, 1.3); break }
    }
    if (e.pointerType === 'mouse' && !this.input.locked) this.canvas.requestPointerLock?.()
  }

  /** Quality setting: resolution and shadows change live (the plant counts are fixed when the world is built) */
  private applyQuality() {
    const q = this.qual = getSettings().quality
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, q === 'low' ? 1 : q === 'high' ? 2 : this.lowQuality ? 1.5 : 2))
    this.sun.castShadow = q !== 'low'
    this.resize()
  }

  /** back to the home screen without reloading: drop the partner connection, return to Momo, stop the keys */
  reset() {
    this.travel.reset(); this.mp?.dispose(); this.mp = null; this.picnic.clear(); this.hollow.reset(); this.adventure = new Adventure(this); this.tether.reset(); this.ctl.held = null; this.horror.quit(false)
    this.ball.hide(); this.aim.on = false; this.throwing = false; this.aimRing.visible = this.aimDots.visible = false; this.paapie.setAuthority(true)
    this.charId = null; this.setRig(new Avatar()); this.teleport(0, 0, 2.1); this.car.v = 0; this.carOwner = 'none'; this.parkCar(); this.bikeOwner = 'none'; this.parkBike(); sound.engine(0, 0, 0, 0)
    this.ctl.quiet = false; this.mySlot = 0
    this.input.hold(true)
    if (document.pointerLockElement) document.exitPointerLock()
  }

  /** the meadow's meshes: hidden while you are in a destination (Travel) */
  homeObjects(): THREE.Object3D[] {
    return [...this.homeExtra, this.veg.group, this.water.group, this.car.group, this.car.effects, this.bike.group, this.swing.group, this.boat.group, this.boat.dock, this.flock.group,
      this.hollow.group, ...this.ghost.parts, ...this.benches.map((b) => b.group), this.cottage.group, this.paapie.group, this.ball.mesh, this.acts.group, this.wild.group,
      this.village.group, this.horror.root, this.aimRing, this.aimDots]
  }
  /** the sky from the settings, with the weather a destination always has (snow in the peaks) */
  applySky() { const s = getSettings(); this.atmo.set(s.sky, this.travel.weather ?? s.weather) }
  /** a café pours a mug straight into a hand */
  giveMug(who: 'me' | 'pal') { this.cottage.coffee.give(who) }

  resize = () => {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight
    this.renderer.setSize(w, h, false)
    const a = w / h
    this.camera.aspect = a
    // phones: 70° across the long side in both orientations, so turning the phone keeps the same zoom and framing
    this.baseFov = this.lowQuality ? (a < 1 ? 70 : 2 * Math.atan(Math.tan(35 * Math.PI / 180) / a) * 180 / Math.PI) : a < 0.8 ? 70 : 58
    this.camera.fov = this.baseFov + this.fovX
    this.camera.updateProjectionMatrix()
    this.cam.dist = Math.max(this.cam.dist, this.lowQuality || a < 0.8 ? 6.4 : 5.4)
    this.frames = 0; this.frameT = 0 // a rotation or fullscreen hitch must not count toward the resolution drop
  }
  private ro = new ResizeObserver(() => this.resize()) // fires after the rotated layout settles, unlike window 'resize'

  /** swap the player's body (e.g. Momo -> the chosen BF/GF character) */
  setRig(rig: Rig) {
    this.scene.remove(this.avatar.root); this.avatar.dispose?.()
    this.avatar = rig; this.scene.add(rig.root); this.ctl.legLen = rig.legLen
  }
  /** which body the player has on (sent to the partner); Momo counts as null */
  charId: CharId | null = null
  /** put on a character: position, camera, seat and progress are untouched, only the body is swapped */
  private lastFoot = -1
  equip(id: CharId) { this.charId = id; this.setRig(makeCharacter(id, defaultLook(charCard(id).role), makeRig)) }
  /** place the player instantly (used to restore the saved position) */
  /** sky and weather are shared in a couple: a change made here is sent once, one that came from the partner (netSky) is not sent back */
  skyKey = ''; netSky = ''
  /** counts sky changes (a Lamport clock: a change taken from the partner adopts theirs), so the newest choice wins on both screens */
  skySeq = 0
  private shareSky(s: Settings) {
    const key = `${s.sky}|${s.weather}|${s.cycle}`; if (key === this.skyKey) return
    this.skyKey = key
    if (key !== this.netSky) { this.skySeq++; this.mp?.emit('weather', { x: WEATHERS.indexOf(s.weather), z: SKY_KINDS.indexOf(s.sky) }) }
  }
  /** wings on or off (the F key and the wing button) */
  toggleFlight() {
    if (!this.input.active || this.rowing || this.ctl.inCar || this.ctl.onBike || this.frozen > 0) return
    if (this.horror.on) { this.ctl.ev.message?.('No wings tonight. Run.'); return }
    this.adventure?.beforeFlight()
    this.ctl.toggleFlight()
  }
  /** the mountain's meshes, fetched the first time anyone gets near (the analytic land is already in the main bundle) */
  loadRidge() {
    if (this.ridgeLoading) return; this.ridgeLoading = true
    import('./ridgeScene').then((m) => { if (!this.disposed) { const sc = m.buildRidgeScene(this); this.scene.add(sc.group); this.homeExtra.push(sc.group); if (this.travel.away) sc.group.visible = false; this.adventure.scene = sc } }).catch((e) => { this.ridgeLoading = false; console.warn('mountain failed to load', e) })
  }
  /** to base camp, from the Mountain chip */
  private bodies: Body[] = [0, 1].map(() => ({ p: new THREE.Vector3(), s: 0, yaw: 0, speed: 0, light: false, hide: -1, frozen: false, safe: false }))
  /** what the ghost's brain gets to know this frame: the two of you (only the brain's screen uses it) */
  private ghostCtx(r: RemotePlayer | null): GhostCtx {
    const [a, b] = this.bodies, c = this.ctl
    a.p.copy(c.pos); a.s = this.mySlot; a.yaw = c.yaw; a.speed = c.speed; a.frozen = this.frozen > 0; a.light = false; a.hide = -1; a.safe = false
    const out: GhostCtx = { bodies: [a], night: this.nightK }
    if (r) { b.p.copy(r.pos); b.s = 1 - this.mySlot; b.yaw = r.yaw; b.speed = r.speed; b.frozen = this.pFrozen > 0; b.light = false; b.hide = -1; b.safe = false; out.bodies.push(b) }
    return this.horror ? this.horror.ghostCtx(out) : out
  }
  /** the ghost reached me: a jolt, and I am frozen until my partner reaches me (or it carries me off when time runs out) */
  private scared() {
    const c = this.ctl, pal = this.mp?.remote?.live; this.shakeT = 0.7
    c.cancel(); c.emote = null; this.frozen = this.horror.on ? this.horror.freezeSecs() : pal ? 8 : 5
    c.ev.message?.(pal ? `Boo! The ghost froze you. Only ${this.mp!.name} can break the spell. Hurry!` : 'Boo! The ghost froze you. You cannot move…')
  }
  /** per frame: thaw when my partner reaches me, else be carried out; free my partner by reaching them */
  private frost(dt: number) {
    const r = this.mp?.remote, live = !!r?.live, c = this.ctl, who = this.mp?.name ?? ''
    const near = (p: THREE.Vector3) => Math.hypot(p.x - c.pos.x, p.z - c.pos.z) < 1.8
    if (this.frozen > 0) {
      this.frozen -= dt
      if (live && near(r!.pos)) { this.frozen = 0; c.ev.message?.(`${who} broke the spell. Run!`); this.ambient.spawnHeart(this.tmp.set(c.pos.x, c.pos.y + 2, c.pos.z)); if (this.horror.on) this.horror.rescued() }
      else if (this.frozen <= 0 && this.horror.on) { this.frozen = 0; this.horror.carried() }
      else if (this.frozen <= 0) { this.frozen = 0; this.teleport(HOLLOW_EDGE.x, HOLLOW_EDGE.z, HOLLOW_EDGE.yaw + Math.PI); c.ev.message?.('Too late. The ghost carried you off and dropped you at the edge of the jungle.'); this.mp?.sendNow() }
    }
    if (this.horror.on && live && !(this.horror.pflags & 8) && this.pFrozen > 0 && this.pFrozen < this.horror.freezeSecs() - 1) this.pFrozen = 0 // their screen says they are free
    if (this.pFrozen > 0) {
      this.pFrozen -= dt
      if (!live) this.pFrozen = 0
      else if (near(r!.pos)) { this.pFrozen = 0; c.ev.message?.(`You broke the spell. ${who} is free!`); this.ambient.spawnHeart(this.tmp.set(r!.pos.x, r!.pos.y + 2, r!.pos.z)) }
    }
    this.ghost.chill(0, this.frozen > 0 ? c.pos : null); this.ghost.chill(1, this.pFrozen > 0 && r ? r.pos : null)
  }
  /** to the jungle trailhead, from the Emerald Hollow chip */
  actView(): ActView { return this.acts.view(this.ctl.pos, this.ctl.faceYaw, this.cottage.inside) }
  fish() { if (!this.ctl.seat && !this.ctl.flying) this.acts.cast(this.ctl.pos, this.ctl.faceYaw) }
  campfire() {
    if (this.acts.view(this.ctl.pos, 0, false).fire) { this.acts.douse(); this.mp?.emit('fireout') }
    else { const p = this.acts.light_fire(this.ctl.pos, this.ctl.faceYaw); if (p) this.mp?.emit('campfire', { x: p.x, z: p.z }) }
  }
  /** a treat or a brush: Paapie wiggles, hearts rise; counts toward a badge */
  villagerNear() { if (this.travel.away) return null; const v = this.wild.near(this.ctl.pos); return v ? v.name : null }
  talkVillager() { const v = this.wild.near(this.ctl.pos); if (!v) return; this.ctl.ev.message?.(this.wild.talk(v)); updateProgress((p) => { p.count.talk++; return p }) }
  carePup(kind: 'treat' | 'groom') {
    const p = this.paapie; if (this.pupNear() === false) return
    this.ctl.petAt(p.pos.x, p.pos.z, () => { p.pet(kind === 'treat' ? 4 : 5); this.spawnHeart(p.headPos()); this.mp?.emit('pet'); updateProgress((s) => { s.count.pup++; return s }); this.ctl.ev.message?.(kind === 'treat' ? 'Paapie crunches the treat and wags all over.' : 'Brushed until soft. Paapie leans into it.') })
  }
  /** cottage light: warm, rose, cool, off */
  homeLight(i?: number) { const n = i ?? (getProgress().home + 1) % 4; updateProgress((s) => { s.home = n; return s }); this.cottage.setTone(n); return n }
  toast() { this.acts.toastMallow() }
  tea() { this.acts.makeTea(this.cottage.inside) }
  plant() { this.acts.plant(this.ctl.pos, this.ctl.faceYaw) }
  waterFlowers() { this.acts.waterNearest(this.ctl.pos) }
  toHollow() { if (!this.travel.go(0, undefined, true)) return; this.teleport(HOLLOW_GATE.x, HOLLOW_GATE.z, HOLLOW_GATE.yaw) }
  toMountain() { if (!this.travel.go(0, undefined, true)) return; const c = Adventure.camp; this.teleport(c.x, c.z, c.yaw); this.loadRidge() }
  /** Space on foot: a jump (in flight Space climbs, in the car it is the handbrake) */
  jump() { if (this.input.active && !this.ctl.flying && !this.ctl.seat && !(this.frozen > 0)) { if (this.ctl.jump()) this.mp?.sendNow() } }
  /** E: the mountain's current interaction if there is one, else a wave */
  interact() { if (this.horror?.interact()) return; if (this.travel.away) { const i = this.travel.near(); if (i >= 0 && this.travel.info!.spots[i].kind === 'use') { this.travel.use(i); return } } if (!this.adventure?.interact()) this.ctl.wave() }
  /** letter keys the input does not handle itself (Nightfall's L, R, T, V) */
  key(k: string) { this.horror?.key(k) }
  /** Q: offer your hand, take theirs, or let go */
  hand() { this.adventure?.hand() }

  teleport(x: number, z: number, yaw: number, posture: 'stand' | 'crouch' | 'sit' | 'lie' = 'stand') {
    const c = this.ctl; c.endFlight(); c.cancel()
    c.pos.set(x, height(x, z), z); c.yaw = c.faceYaw = yaw; c.posture = posture; Object.assign(c.pose, POSTURES[posture])
    this.cam.snap(x, c.pos.y, z, yaw)
  }
  /** back where we left off (after teleport and once `mp` exists): the car, tandem and boat where they were, me in my seat,
   *  the partner's body in theirs while they are away, the chain, flight and the jungle's progress. Positions come from the newer save. */
  restore(s: NetState | null, o: NetState | null) {
    const newest = (ok: (v: NetState) => boolean) => [s, o].filter((v): v is NetState => !!v && ok(v)).sort((a, b) => (b.at ?? 0) - (a.at ?? 0))[0]
    const cs = newest((v) => v.cx !== undefined); if (cs) { this.car.place(cs.cx!, cs.cz!, cs.cw ?? 0); this.carOwner = cs === s ? 'me' : 'remote' }
    const bs = newest((v) => v.yx !== undefined); if (bs) { this.bike.place(bs.yx!, bs.yz!, bs.yw ?? 0); this.bikeOwner = bs === s ? 'me' : 'remote' }
    const bt = newest((v) => v.bt > 0); if (bt) { this.boat.p = bt.bp; this.boat.dir = bt.bd; this.boat.v = 0 }
    this.hollow.merge((s?.jc ?? 0) | (o?.jc ?? 0))
    const seatOf = (v: NetState): Ride | null => v.ct ? this.car : v.yt ? this.bike : v.bt ? this.boat : v.sg ? this.swing
      : v.po === 'perch' ? this.benches.find((b) => b.distTo(v.x, v.z) < 1.5) ?? null : null
    const r = this.mp?.remote
    const org = ((o?.kb ?? 0) >> 5) & 15; if (r && org) r.setRealm(org) // they were last in a destination
    if (r && o && !org) { const ride = seatOf(o); if (ride) r.ghostSeat = { ride, slot: o.ct ? o.ct - 1 : o.yt ? o.yt - 1 : o.bt ? o.bt - 1 : o.sg ? o.sg - 1 : 1 - this.mySlot } }
    if (!s) return
    if (s.ch && r) this.tether.on = true
    const rg = ((s.kb ?? 0) >> 5) & 15 // the destination I was in (packed into the saved kb field)
    if (rg) { this.travel.go(rg, { x: s.x, z: s.z, yaw: s.yaw }); return }
    const c = this.ctl, ride = seatOf(s), slot = s.ct ? s.ct - 1 : s.yt ? s.yt - 1 : s.bt ? s.bt - 1 : s.sg ? s.sg - 1 : this.mySlot
    if (ride) {
      const p = ride.standPoint(slot, this.tmp); this.teleport(p.x, p.z, ride.yaw)
      if (ride === this.car) { if (slot === 0) this.carOwner = 'me'; c.boardCar(slot) }
      else if (ride === this.bike) { if (slot === 0) this.bikeOwner = 'me'; c.boardBike(slot) }
      else if (ride === this.boat) c.boardBoat(slot)
      else if (ride === this.swing) c.mountSwing(slot)
      else c.sitBench(ride as Bench, slot)
    } else if (s.fl && s.y - height(s.x, s.z) > 2) { c.liftOff(); c.pos.y = s.y }
  }
  ripple(x: number, z: number, s = 1) { this.water.ripple(x, z, s) }
  /** photo mode: draw one frame and read it back straight away (the canvas does not keep its picture between frames) */
  photo(): Promise<Blob | null> {
    const r = this.mp?.remote, c = this.ctl.pos
    if (r && r.rig.root.visible && Math.hypot(r.pos.x - c.x, r.pos.z - c.z) < 25) { // two of you: stand back and frame both
      const sep = Math.hypot(r.pos.x - c.x, r.pos.z - c.z), mx = (c.x + r.pos.x) / 2, mz = (c.z + r.pos.z) / 2, my = (c.y + r.pos.y) / 2 + 1.1
      const d = Math.max(3.6, sep * 1.1 + 2.8), cy = Math.cos(this.cam.camPitch), cp = this.camera.position
      cp.set(mx - Math.sin(this.cam.camYaw) * cy * d, my + Math.sin(this.cam.camPitch) * d, mz - Math.cos(this.cam.camYaw) * cy * d)
      cp.y = Math.max(cp.y, Math.max(height(cp.x, cp.z), waterLevel(cp.x, cp.z)) + 0.5); this.camera.lookAt(mx, my, mz) // the next frame puts the normal camera back
    }
    this.adventure.onPhoto()
    this.renderer.render(this.scene, this.camera)
    return new Promise((done) => this.canvas.toBlob(done, 'image/png'))
  }
  /** what the contextual menu can offer right now */
  swingNear() { return !this.travel.away && this.ctl.pos.distanceTo(this.tmp.set(this.swing.group.position.x, this.ctl.pos.y, this.swing.group.position.z)) < 6 }
  swingMount() { this.ctl.mountSwing(this.mySlot); this.mp?.sendNow() }
  swingLeave() { this.ctl.leaveSeat() }
  /** the bench you are on, or the nearest one within reach; -1 if none */
  benchNear() {
    const c = this.ctl; if (this.travel.away) return -1; if (c.onBench) return this.benches.indexOf(c.seat!.ride as Bench)
    let best = -1, bd = 2.8
    this.benches.forEach((b, i) => {
      const d = b.distTo(c.pos.x, c.pos.z), front = (c.pos.x - b.spot.x) * Math.sin(b.yaw) + (c.pos.z - b.spot.z) * Math.cos(b.yaw)
      if (d < bd && front > -0.2) { bd = d; best = i } // not from behind (or through the garden hedge)
    })
    return best
  }
  /** Paapie, and the hearth rug, within reach? (the contextual chips) */
  pupNear() { return !this.travel.away && this.paapie.distTo(this.ctl.pos.x, this.ctl.pos.z) < 3.2 && !this.ctl.seat }
  /** standing on the lawn in front of the porch */
  houseNear() { if (this.travel.away || this.cottage.inside || this.ctl.seat || this.ctl.posture !== 'stand' || this.ctl.flying) return false; const l = cottageLocal(this.ctl.pos.x, this.ctl.pos.z); return Math.abs(l.lx - 1) < 4.5 && l.lz > 3.5 && l.lz < 8.5 }
  enterHouse() { const c = cottageWorld(0.3, 0.9); this.ctl.walkTo(c.x, c.z) }
  get inHouse() { return !this.travel.away && this.cottage.inside }
  /** step straight out onto the front path, facing away from the door */
  leaveHouse() { const p = cottageWorld(1.0, 5.4); this.teleport(p.x, p.z, COTTAGE.yaw); this.mp?.sendNow() }
  /** house-local waypoints from where you are to the kitchen (through the front door, the hall and the side doorway) */
  private kitchenRoute() {
    const l = cottageLocal(this.ctl.pos.x, this.ctl.pos.z), pts: [number, number][] = []
    if (!inCottage(this.ctl.pos.x, this.ctl.pos.z)) pts.push([1.0, 3.4], [1.0, 1.4])
    else if (l.lz < -2.3) { // back wing: out of the room, along the hall, through the back doorway
      if (l.lz < -3.7) { const d = [-5.4, -2.75, 1.6].reduce((a, b) => (Math.abs(b - l.lx) < Math.abs(a - l.lx) ? b : a)); pts.push([d, -4.3], [d, -3.0]) }
      pts.push([0.2, -3.0], [0.2, -1.6])
    }
    if (!(inCottage(this.ctl.pos.x, this.ctl.pos.z) && l.lx < -2.8 && l.lz > -2.3)) pts.push([-2.2, -1.2], [-3.4, -1.2])
    pts.push([-5.95, -0.95])
    return pts
  }
  get brewing() { return this.cottage.coffee.busy }
  get holdingCoffee() { return this.cottage.coffee.holding('me') }
  /** walk to the island and brew a cup: grind, boil, pour; then carry the mug */
  makeCoffee() {
    const c = this.ctl; if (this.brewing || c.flying) return
    c.cancel(); c.queue.push({ k: 'post', p: 'stand' })
    for (const [lx, lz] of this.kitchenRoute()) { const w = cottageWorld(lx, lz); c.queue.push({ k: 'walk', x: w.x, z: w.z, r: 0.35 }) }
    const at = cottageWorld(Cottage.COFFEE_AT.x, Cottage.COFFEE_AT.z), f = cottageWorld(Cottage.COFFEE_FACE.x, Cottage.COFFEE_FACE.z)
    c.queue.push({ k: 'walk', x: at.x, z: at.z, r: 0.2 }, { k: 'face', yaw: Math.atan2(f.x - at.x, f.z - at.z) },
      { k: 'emote', n: 'reach', d: 2.4, fx: () => { if (this.cottage.coffee.brew('me')) { this.mp?.emit('coffee', { x: 1 }); c.ev.message?.('Grinding the beans. It smells wonderful already.') } } },
      { k: 'wait', d: 2.0 }, { k: 'emote', n: 'reach', d: 3.0, fx: () => c.ev.message?.('The kettle sings. A slow pour over the grounds...') },
      { k: 'wait', d: 0.9 }, { k: 'emote', n: 'reach', d: 1.0, fx: () => setTimeout(() => c.ev.message?.('A warm cup of coffee, just for you.'), 900) })
  }
  /** the partner started a cup: play the same brew on this screen; the mug ends up in their hand */
  partnerCoffee() { this.cottage.coffee.brew('pal') }
  fireNear() { const c = cottageWorld(-1.2, -0.95); return this.inHouse && Math.hypot(this.ctl.pos.x - c.x, this.ctl.pos.z - c.z) < 2.6 && !this.ctl.seat && this.ctl.posture === 'stand' }
  /** sit on the rug, each of you on your own side, looking at the fire */
  fireSit() { const c = cottageWorld(-1.2 + (this.mySlot ? 0.45 : -0.45), -1.0); this.ctl.sitAt(c.x, c.z, COTTAGE.yaw - Math.PI); this.mp?.sendNow() }
  private napping = false; private napped = false
  /** lie down beside Paapie (it curls up and sleeps) and look up at the sky; walking away ends it */
  sleepWithPup() {
    const p = this.paapie, h = p.heading, rx = Math.cos(h), rz = -Math.sin(h)
    const side = Math.sign((this.ctl.pos.x - p.pos.x) * rx + (this.ctl.pos.z - p.pos.z) * rz) || 1
    this.napping = true; this.napped = false
    p.snooze(); this.mp?.emit('snooze')
    this.ctl.napAt(p.pos.x + rx * side * 0.7, p.pos.z + rz * side * 0.7, h)
  }
  /** pet Paapie: crouch beside it, then it wiggles with joy (the brain's screen runs it; your partner's sees it too) */
  petPup() { const p = this.paapie; this.ctl.petAt(p.pos.x, p.pos.z, () => { p.pet(); this.spawnHeart(p.headPos()); this.mp?.emit('pet') }) }
  /** the whistle: a finger to the lips, the sound, and Paapie hears it (this screen or the other, whichever runs it) */
  whistle() { this.ctl.whistleFx(() => { sound.whistle(1); this.paapie.hear('me'); this.mp?.emit('whistle') }) }
  /** the ball: take it from a pocket into the hand (or put it away again) */
  ballToHand() {
    const b = this.ball
    if (this.holdingBall) { b.hide(); this.mp?.emit('ball', { x: 0 }); return }
    if (this.throwing || b.state === 'mouth' || this.paapie.fetching) return
    this.ctl.pickFx(() => { b.hold('me'); this.mp?.emit('ball', { x: 1 }) })
  }
  get holdingBall() { return this.ball.state === 'hand' && this.ball.owner === 'me' }
  /** aiming: x right, y up (away from the camera), each -1..1 and the length is the throw distance */
  setAim(x: number, y: number) { this.aim.on = true; this.aim.x = x; this.aim.y = y }
  endAim(fire: boolean) {
    const a = this.aim, len = Math.hypot(a.x, a.y); a.on = false; this.aimRing.visible = this.aimDots.visible = false
    if (!fire || len < 0.18 || !this.holdingBall || this.throwing) return
    const t = this.aimTarget(this.tmp2), tx = t.x, tz = t.z; this.throwing = true
    this.ctl.throwAt(Math.atan2(tx - this.ctl.pos.x, tz - this.ctl.pos.z), () => {
      this.throwing = false
      if (!this.holdingBall) return
      this.ball.throw(this.handPos(this.avatar, this.ctl.pos, this.ctl.yaw, this.tmp3), tx, tz, 'me'); this.mp?.emit('throw', { x: tx, z: tz })
    })
  }
  private tmp2 = new THREE.Vector3(); private tmp3 = new THREE.Vector3()
  /** where the thrown ball would land for the current aim (kept on dry ground, and out of the house) */
  private aimTarget(out: THREE.Vector3) {
    const c = this.ctl, cy = this.cam.camYaw, a = this.aim
    let dx = Math.sin(cy) * a.y - Math.cos(cy) * a.x, dz = Math.cos(cy) * a.y + Math.sin(cy) * a.x; const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl
    let d = 3 + 11 * Math.min(1, Math.hypot(a.x, a.y))
    for (let k = 0; k < 8; k++) { const x = c.pos.x + dx * d, z = c.pos.z + dz * d; if (waterDepth(x, z) < 0.1 && !inCottage(x, z) && Math.hypot(x, z) < WORLD.walk + 2) break; d *= 0.8 }
    return out.set(c.pos.x + dx * d, 0, c.pos.z + dz * d)
  }
  private cupA = new THREE.Vector3(); private cupB = new THREE.Vector3()
  /** the right hand of a body (a ball is held there); bodies without one get a spot in front of the chest */
  private handPos(rig: Rig, p: THREE.Vector3, yaw: number, out: THREE.Vector3) {
    if (rig.handWorld) return rig.handWorld(out)
    return out.set(p.x + Math.sin(yaw) * 0.35, p.y + 0.85, p.z + Math.cos(yaw) * 0.35)
  }
  /** lie back on the king bed, side by side (each partner on their own half) */
  lieOnBed(i: number) { const b = this.benches[i], k = this.mySlot ? 1 : -1, c = Math.cos(b.yaw), s = Math.sin(b.yaw); this.ctl.lieAt(b.spot.x - s * 1.0 + c * k * 0.5, b.spot.z - c * 1.0 - s * k * 0.5, b.yaw + Math.PI / 2, 'Warm and quiet. The colours drift by.'); this.mp?.sendNow() }
  benchSit(i: number) { this.ctl.sitBench(this.benches[i], this.mySlot); this.mp?.sendNow() }
  /** is the partner sitting on this bench? */
  partnerOnBench(i: number) { const r = this.mp?.remote; return !!r?.perched && this.benches[i].distTo(r.pos.x, r.pos.z) < 1.5 }
  boatNear() { return !this.travel.away && this.boat.distTo(this.ctl.pos.x, this.ctl.pos.z) < 7 }
  boatBoard() { this.ctl.boardBoat(this.mySlot); this.mp?.sendNow() }
  boatLeave() { this.ctl.leaveSeat() }
  /* ---- the car ---- */
  /** parked on the spur road a few strides from the start, clear of any tree or rock */
  parkCar() {
    const road = ROADS[0]; let at = road[1]
    for (let i = 1; i < 16; i++) { const p = road[i]; if (!this.ctl.solids.some((s) => Math.hypot(s.x - p[0], s.z - p[1]) < s.r + 3.4)) { at = p; break } }
    const n = road[Math.min(road.length - 1, road.indexOf(at) + 3)]
    this.car.place(at[0], at[1], Math.atan2(n[0] - at[0], n[1] - at[1]) || CAR_SPOT.yaw)
  }
  carNear() { return !this.travel.away && !this.ctl.seat && this.car.distTo(this.ctl.pos.x, this.ctl.pos.z) < 5.5 && this.ctl.posture === 'stand' }
  /** the driver's seat if nobody has it, else the passenger's */
  carBoard() {
    const r = this.mp?.remote, slot = r?.carSeat === 1 ? 1 : 0
    if (slot === 0) { this.carOwner = 'me'; this.car.v = 0 }
    this.ctl.boardCar(slot); this.mp?.sendNow()
  }
  carLeave() {
    if (this.car.speed > 2.2) { this.ctl.ev.message?.('Slow to a stop first.'); return }
    this.ctl.leaveSeat(); this.mp?.sendNow()
  }
  get driving() { return this.ctl.inCar && this.ctl.seat!.slot === 0 }
  toggleLights() { this.car.lights = !this.car.lights }
  /* ---- the tandem ---- */
  /** leaning on the cottage's sunny side, beside the porch, pointing at the path */
  parkBike() { const p = cottageWorld(4.4, 1.6); this.bike.place(p.x, p.z, COTTAGE.yaw) }
  bikeNear() { return !this.travel.away && !this.ctl.seat && this.bike.distTo(this.ctl.pos.x, this.ctl.pos.z) < 2.6 && this.ctl.posture === 'stand' }
  /** the front seat if it is free, else the back one */
  bikeBoard() {
    const slot = this.mp?.remote?.bikeSeat === 1 ? 1 : 0
    if (slot === 0) { this.bikeOwner = 'me'; this.bike.v = 0 }
    this.ctl.boardBike(slot); this.mp?.sendNow()
  }
  bikeLeave() {
    if (this.bike.speed > 1.5) { this.ctl.ev.message?.('Slow down first.'); return }
    this.ctl.leaveSeat(); this.mp?.sendNow()
  }
  get pedaling() { return this.ctl.onBike && this.ctl.seat!.slot === 0 }
  horn() {
    if (this.ctl.onBike) { sound.chime('bell'); this.mp?.emit('bell'); return }
    if (!this.ctl.inCar) return
    sound.horn(1); this.mp?.emit('horn')
  }
  /** the whole world hears the car: a quiet idle when someone sits at the wheel, louder the nearer you are */
  private carSound() {
    const r = this.mp?.remote, on = this.driving || r?.carSeat === 1, c = this.car
    const d = Math.hypot(this.camera.position.x - c.x, this.camera.position.z - c.z)
    sound.engine(on ? (this.ctl.inCar ? 1 : Math.max(0, 1 - d / 70) ** 2) : 0, c.rpm, c.load, c.speed)
  }
  /** the lower bench rows; the other rider is carried along */
  get rowing() { const r = this.mp?.remote; return this.ctl.inBoat && !(r?.inBoat && r.boatSlot < this.ctl.seat!.slot) }
  swingPush() { this.swing.push(); this.mp?.emit('push') }
  spawnHeart(p: THREE.Vector3) { this.ambient.spawnHeart(p) }
  spawnFlower(p: THREE.Vector3) { this.ambient.spawnFlower(p) }
  flyHeart(a: THREE.Vector3, b: THREE.Vector3) { this.ambient.spawnFly('heart', a, b) }
  flyFlower(a: THREE.Vector3, b: THREE.Vector3) { this.ambient.spawnFly('flower', a, b, 1.6) }
  /** tilt the camera up toward the sky (stargazing) */
  lookUp() { this.cam.pitch = -0.12 }

  /* ---------------- frame ---------------- */
  private loop = (now: number) => {
    if (this.disposed) return
    const dt = Math.max(1e-4, Math.min(0.05, (now - this.last) / 1000)); this.last = now
    this.step(dt, now / 1000)
    this.renderer.render(this.scene, this.camera)
    this.raf = requestAnimationFrame(this.loop)
    // quietly lower the resolution if the device struggles
    this.frames++; this.frameT += dt
    if (this.frameT > 4) {
      if (this.qual === 'auto' && this.frames / this.frameT < 30 && this.renderer.getPixelRatio() > 1) this.renderer.setPixelRatio(Math.max(1, this.renderer.getPixelRatio() - 0.5))
      this.frames = 0; this.frameT = 0
    }
  }

  private step(dt: number, t: number) {
    this.input.flying = this.ctl.flying
    const inp = this.horror.move(this.input.read(), dt), away = this.travel.away // away: in a destination, the meadow's systems rest
    windU.uTime.value = t
    windU.uWind.value = 0.55 + 0.35 * Math.sin(t * 0.17) + 0.15 * Math.sin(t * 0.53 + 2) + this.atmo.storm * (0.7 + 0.3 * Math.sin(t * 0.9))

    // smooth camera angles, then drive the avatar relative to them
    this.cam.smooth(dt)
    this.ctl.legLen = this.avatar.legLen
    const inBoat = this.ctl.inBoat // in the boat the keys row (W/S) and turn it around (A/D) instead of walking
    if (inBoat && this.rowing) this.boat.row(inp.y, inp.x)
    // the boat moves first, so whoever sits in it is placed on this frame's boat, not last frame's (no jitter at speed)
    if (!away) { // the car: simulated by whoever drove it last, followed by the other screen; it moves before anyone sitting in it is placed
      const r = this.mp?.remote
      if (this.driving) this.carOwner = 'me'
      else if (r?.carSeat === 1) this.carOwner = 'remote'
      if (this.driving && r?.carSeat === 1 && this.mySlot === 1) { this.carOwner = 'remote'; this.ctl.leaveSeat(); this.ctl.ev.message?.('Someone got to the wheel first.') }
      const inCar = this.driving
      this.car.night = this.nightK
      this.car.update(dt, inCar ? { throttle: inp.y, steer: inp.x, handbrake: inp.lift > 0.5 } : null, this.carOwner !== 'remote')
      this.carSound()
    }
    if (!away) { // the tandem: same rules as the car
      const r = this.mp?.remote
      if (this.pedaling) this.bikeOwner = 'me'
      else if (r?.bikeSeat === 1) this.bikeOwner = 'remote'
      if (this.pedaling && r?.bikeSeat === 1 && this.mySlot === 1) { this.bikeOwner = 'remote'; this.ctl.leaveSeat(); this.ctl.ev.message?.('Someone got to the front first.') }
      this.bike.duo = (this.ctl.onBike ? 1 : 0) + (r?.bikeSeat ? 1 : 0) === 2
      this.bike.update(dt, this.pedaling ? { throttle: inp.y, steer: inp.x } : null, this.bikeOwner !== 'remote')
    }
    this.mp?.update(dt)
    const rem = this.mp?.remote, rower = inBoat ? (this.rowing ? this.ctl.seat!.slot : rem?.boatSlot ?? 0) : rem?.inBoat ? rem.boatSlot : 0
    this.boat.rowSlot = rower
    this.boat.riders = (this.ctl.inBoat ? 1 : 0) + (this.mp?.remoteInBoat ? 1 : 0)
    if (!away) this.boat.update(dt, t)
    this.tether.follow()
    const walk = inBoat || this.ctl.inCar || this.ctl.onBike || this.frozen > 0 ? { x: 0, y: 0, run: false, lift: 0 } : this.tether.pre(this.adventure.pre(dt, inp, this.cam.camYaw), this.cam.camYaw)
    const frame = this.ctl.update(dt, walk as typeof inp, this.cam.camYaw)
    this.adventure.post(dt, frame)
    this.tether.post(dt, frame)
    if (this.driving && this.ctl.posture === 'perch') frame.grips = this.car.grips // both hands on the wheel
    if (this.ctl.onBike && this.ctl.posture === 'perch') frame.grips = this.pedaling ? this.bike.grips : this.bike.backGrips
    if (inBoat && this.rowing && this.ctl.posture === 'perch') frame.grips = this.boat.grips // the rower's hands are on the oars
    this.avatar.root.rotation.order = 'YXZ'
    this.avatar.root.position.copy(this.ctl.pos); this.avatar.root.rotation.y = this.ctl.yaw; this.avatar.root.rotation.x = this.ctl.tilt
    hipPivot(this.avatar.root, this.avatar.height * 0.52, this.ctl.flying || this.ctl.flyW > 0 ? this.ctl.tilt : 0, this.ctl.yaw) // the same tilt the root has, so the hips do not slide during take-off and landing
    this.avatar.apply(frame)
    { const ff = this.avatar.footfall // a clip-driven body: the step sound comes from its own feet
      if (ff !== undefined && ff !== this.lastFoot) { if (this.lastFoot >= 0 && frame.speed > 0.3 && this.ctl.posture === 'stand' && !this.ctl.swimming && !this.ctl.flying && !this.ctl.seat) sound.step(waterDepth(this.ctl.pos.x, this.ctl.pos.z) > 0.04 ? 'water' : 'grass', ff & 1, this.ctl.run, 0); this.lastFoot = ff } }
    this.swing.riders = (this.ctl.onSwing ? 1 : 0) + (this.mp?.remoteSeated ? 1 : 0)
    if (!away) this.swing.update(dt, t)
    const people = this.people; people.length = 0; people.push(this.ctl.pos); if (this.mp?.remote) people.push(this.mp.remote.pos)
    if (!away) { this.flock.update(Date.now() / 1000, dt, people); this.wild.update(Date.now() / 1000, dt, people, this.nightK); this.village.setNight(this.nightK) }
    { const r = this.mp?.remote, cf = this.cottage.coffee, live = r && r.rig.root.visible // a mug in hand goes everywhere with you
      if (this.ctl.flying) cf.putDown('me')
      cf.update(dt, { me: this.handPos(this.avatar, this.ctl.pos, this.ctl.yaw, this.cupA), pal: live ? this.handPos(r.rig, r.pos, r.yaw, this.cupB) : null }, { me: this.ctl.yaw, pal: r?.yaw ?? 0 }) }
    this.travel.update(dt, t)
    if (!away && (this.zoneT -= dt) <= 0) { // entering a named place says its name once and writes it in the journal
      this.zoneT = 0.5; const z = this.ctl.flying ? null : zoneAt(this.ctl.pos.x, this.ctl.pos.z)
      if (z !== this.zone) { this.zone = z; const Z = z && ZONES.find((q) => q.name === z); if (Z) { this.ctl.ev.message?.(Z.note); if (!getProgress().places.includes(z)) updateProgress((p) => { p.places.push(z); return p }) } }
    }
    if (away) this.paapie.setAuthority(false) // whoever stays home looks after Paapie
    else { // the cottage (door, hearth, roof) and Paapie, who follows you both
      const inn = this.cottage.update(dt, this.ctl.pos.x, this.ctl.pos.z, this.camera.position)
      if (inn === 'in') this.ctl.ev.message?.('Warm in here. The fire is crackling.')
      const r = this.mp?.remote, other = r && r.status === 'online' && r.here ? r.pos : null, pc = this.petCtx
      this.paapie.setAuthority(!other || this.mySlot === 0) // one screen runs Paapie's brain; the other shows what it sends
      pc.me = this.ctl.pos; pc.meYaw = this.ctl.yaw; pc.meMoving = this.ctl.speed > 0.4; pc.mePosture = this.ctl.posture; pc.other = other
      pc.spots = this.veg.flowerSpots; pc.trees = this.veg.bigTrees; pc.butterflies = this.ambient.butterflyPos; pc.night = this.nightK
      this.paapie.update(dt, Date.now() / 1000, pc)
      // the ball: in a hand, in the air, on the grass, or in Paapie's mouth
      const b = this.ball
      if (b.state === 'hand' && b.owner === 'remote' && !other) b.hide()
      const hand = b.state === 'hand' ? (b.owner === 'me' ? this.handPos(this.avatar, this.ctl.pos, this.ctl.yaw, this.tmp2) : (r && r.rig.handWorld ? r.rig.handWorld(this.tmp2) : this.tmp2.set(r!.pos.x, r!.pos.y + 1, r!.pos.z))) : null
      b.update(dt, hand, b.state === 'mouth' ? this.paapie.mouthWorld(this.tmp3) : null)
      if (this.aim.on && this.holdingBall && !this.throwing) { // landing ring and a dotted arc to it
        const to = this.aimTarget(this.tmp3), from = this.handPos(this.avatar, this.ctl.pos, this.ctl.yaw, this.tmp2), gy = height(to.x, to.z), dist = Math.hypot(to.x - from.x, to.z - from.z)
        const T = Math.min(1.5, Math.max(0.7, 0.55 + dist * 0.065)), vy = (gy + 0.07 - from.y + 0.5 * 9.8 * T * T) / T, arr = this.aimPos.array as Float32Array
        for (let i = 0; i < 26; i++) { const u = i / 25, tt = u * T; arr[i * 3] = from.x + (to.x - from.x) * u; arr[i * 3 + 1] = from.y + vy * tt - 4.9 * tt * tt; arr[i * 3 + 2] = from.z + (to.z - from.z) * u }
        this.aimPos.needsUpdate = true; this.aimRing.position.set(to.x, gy + 0.04, to.z); this.aimRing.visible = this.aimDots.visible = true
      }
    }
    this.soundT -= dt
    if (this.soundT <= 0) { this.soundT = 0.25; sound.near(away ? this.realmWaterDist() : waterDist(this.ctl.pos.x, this.ctl.pos.z)) }

    // shallow-water wading leaves ripples
    if (this.ctl.swimming) { const f = this.ctl.moving || this.ctl.speed > 0.3 ? 4 : 1.2; if (Math.floor(t * f) !== Math.floor((t - dt) * f)) this.water.ripple(this.ctl.pos.x, this.ctl.pos.z, f > 2 ? 0.9 : 0.5) }
    else if (this.ctl.inWater && this.ctl.moving && Math.floor(t * 3) !== Math.floor((t - dt) * 3)) this.water.ripple(this.ctl.pos.x, this.ctl.pos.z, 0.7)

    { // chase camera: swings in behind the car when you are not looking around, pulls back and widens with speed
      const inCar = this.ctl.inCar, veh = inCar ? this.car : this.ctl.onBike ? this.bike : null
      this.camBoost += ((inCar ? 1 : veh ? 0.35 : 0) - this.camBoost) * (1 - Math.exp(-dt * 2.2)); this.cam.boost = this.camBoost
      if (veh && performance.now() - this.lastLook > 1600) {
        const k = 1 - Math.exp(-dt * (0.9 + Math.min(1.6, veh.speed / 10)))
        this.cam.yaw += angDiff(this.cam.yaw, veh.yaw + (veh.v < -1 ? Math.PI : 0)) * k; this.cam.pitch += (0.24 - this.cam.pitch) * k * 0.7
      }
      const fovT = inCar ? Math.min(1, this.car.speed / 26) * 9 : 0
      this.fovX += (fovT - this.fovX) * (1 - Math.exp(-dt * 3))
      if (Math.abs(this.camera.fov - (this.baseFov + this.fovX)) > 0.02) { this.camera.fov = this.baseFov + this.fovX; this.camera.updateProjectionMatrix() }
    }
    if (this.napping) {
      if (this.ctl.posture === 'lie' && !this.napped) { this.napped = true; windU.uPicnic.value.set((this.ctl.pos.x + this.paapie.pos.x) / 2, (this.ctl.pos.z + this.paapie.pos.z) / 2, 1) } // grass lies flat around you both
      else if (this.ctl.posture !== 'lie' && this.napped) { this.napping = false; if (!this.picnic.group.visible) windU.uPicnic.value.z = 0 }
    }
    this.cam.sky += ((this.napping && this.napped ? 1 : 0) - this.cam.sky) * (1 - Math.exp(-dt * 1.6))
    this.avatar.root.visible = this.cam.sky < 0.7 // seen from inside your own head: hide the body
    this.cam.indoor = this.inHouse && !this.ctl.flyW ? 1 : 0
    this.cam.jumping = this.ctl.air && !this.ctl.flying
    this.cam.update(dt, this.ctl.pos, this.ctl.posture, this.avatar.height, this.ctl.flyW)
    if (this.shakeT > 0) { this.shakeT -= dt; const a = this.shakeT * 0.3; this.camera.position.x += (Math.random() - 0.5) * a; this.camera.position.y += (Math.random() - 0.5) * a; this.camera.position.z += (Math.random() - 0.5) * a }

    // sun + shadows follow the player
    this.sun.target.position.copy(this.ctl.pos); this.sun.position.copy(this.ctl.pos).addScaledVector(SUN_DIR, 70)
    this.sun.target.updateMatrixWorld()

    if (!away) {
    this.adventure.scene?.update(dt, t, this.adventure)
    this.veg.update(this.ctl.pos, this.camera.position)
    this.water.update(t)
    this.hollow.update(dt, t, this.ctl.pos, this.mp?.remote && this.mp.remote.status === 'online' ? this.mp.remote.pos : null, this.mySlot, (s) => this.mp?.onNote?.(s), (p) => this.ambient.spawnHeart(p))
    this.hollow.night = this.nightK
    }
    this.atmo.setShade(away ? 0 : this.hollow.k)
    if (away) { this.ghost.setAuthority(false); sound.ghost(0) }
    else { const r = this.mp?.remote, other = r && r.live && r.here ? r.pos : null
      const auth = !other || this.mySlot === 0
      this.ghost.setAuthority(auth) // the same screen as Paapie's brain
      this.frost(dt)
      this.ghost.update(dt, this.ghostCtx(r && r.live ? r : null), this.camera.position)
      this.horror.update(dt, t, auth)
      sound.ghost(this.ghost.visible ? Math.max(0, 1 - this.ghost.pos.distanceTo(this.ctl.pos) / 32) : 0) }
    this.atmo.update(dt, this.camera.position)
    if ((this.coupleT -= dt) <= 0) { // a quiet heart now and then while you share the blanket
      this.coupleT = 9; const r = this.mp?.remote, k = this.picnic
      if (k.visible && r && r.status === 'online' && this.ctl.posture === 'sit' && Math.hypot(this.ctl.pos.x - k.x, this.ctl.pos.z - k.z) < 1.8 && Math.hypot(r.pos.x - k.x, r.pos.z - k.z) < 1.8)
        this.ambient.spawnHeart(this.tmp.set((this.ctl.pos.x + r.pos.x) / 2, this.ctl.pos.y + 1.5, (this.ctl.pos.z + r.pos.z) / 2))
    }
    if (this.atmo.raining && (this.rainT -= dt) <= 0) { // raindrops on the pond and river near you
      this.rainT = 0.1; const a = Math.random() * 6.283, r = 2 + Math.random() * 11, x = this.ctl.pos.x + Math.cos(a) * r, z = this.ctl.pos.z + Math.sin(a) * r
      if (waterDepth(x, z) > 0.05) this.water.ripple(x, z, 0.35)
    }
    this.sky.update(t, dt, this.camera.position, windU.uWind.value)
    this.ambient.update(dt, t, this.ctl.pos, away ? this.travel.scene?.flowers ?? [] : this.veg.flowerSpots, windU.uWind.value)
    if (!away) this.acts.update(dt, t, this.ctl.pos, this.ctl.faceYaw, this.nightK, this.cottage.inside)
    if (this.ctl.seat || this.ctl.flying) this.acts.stopFishing()
    this.autoSky()
  }

  /** roughly how far open water is in a destination (for the water sound): a few probes around you */
  private realmWaterDist() {
    const p = this.ctl.pos; if (waterDepth(p.x, p.z) > 0.05) return 0
    for (const r of [5, 12, 24]) for (let a = 0; a < 6.28; a += 0.785) if (waterLevel(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r) > -1e5) return r
    return 40
  }
  private cycleT = 0
  /** day cycle: the same wall-clock phase on both screens, so partners see the same sky without sending anything */
  private autoSky() {
    const s = getSettings(); if (!s.cycle || performance.now() - this.cycleT < 2000) return
    this.cycleT = performance.now()
    const sky = (['day', 'day', 'sunset', 'night'] as const)[Math.floor(Date.now() / 120000) % 4]
    if (sky !== s.sky) setSettings({ sky })
  }

  dispose() {
    this.disposed = true; cancelAnimationFrame(this.raf)
    this.ro.disconnect(); this.input.dispose(); this.unsub(); this.picnic.dispose()
    this.mp?.dispose(); this.mp = null
    // shortcut: scene geometry and textures are left to the GC, not disposed; fine while the App mounts one Game for the page's life
    this.renderer.dispose()
  }
}
