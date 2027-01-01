import * as THREE from 'three'
import { FOG_FX } from './fog' // first: it rewrites three's fog chunk before any material is built
import { Avatar } from './avatar'
import { makeRig } from './skinned'
import { charCard, makeCharacter, type CharId } from '../character/proc/registry'
import { encodeLook, isRed, savedLook } from '../character/real/looks'
import { encodeWear, savedWear } from '../character/real/catalog'
import { defaultLook } from '../character/rig'
import { hipPivot, type Rig } from '../character/rig'
import type { Multiplayer, RemotePlayer } from './multiplayer'
import { Controller, JOG, SPRINT, type Events } from './controller'
import { POSTURES } from '../character/pose'
import { HORIZON, SUN_DIR, ZENITH, buildSky } from './sky'
import { LAKES, POND, RIVER, RIVER_W, ROADS, WORLD, edgeR, buildTerrain, height, jungleK, pondLevel, slope, waterDepth, waterLevel } from './terrain'
import { Ghost, type Body, type GhostCtx } from './ghost'
import { nearSite } from './horror/sites'
import { Horror } from './horror/horror'
import { LAYER_DETAIL, buildVegetation, seasonize, windU, type Quality, type Solid } from './vegetation'
import { PBR, bakeGround, groundMaterial, initPbr, weather, weatherAll } from './pbr'
import { PlanarReflection } from './reflection'
import { Shafts } from './shafts'
import { buildWater } from './water'
import { Swing } from './swing'
import { Boat, type Ride } from './boat'
import type { NetState } from '../net/state'
import { Car, carEnvironment } from './car'
import { Bike } from './bike'
import { buildWorldProps } from './world'
import { Flock } from './sheep'
import { Bench, buildGarden, buildTulipPatches } from './garden'
import { BENCHES, CAR_SPOT, COTTAGE, GARDEN, SCENIC, cottageLocal, cottageWorld, inCottage } from './landmarks'
import { Adventure } from './adventure'
import { Tether } from './tether'
import { inRidge } from './ridge'
import { Cottage } from './cottage'
import { COOK_T, DISHES, type Dish } from './cooking'
import { CLOVER, Paapie } from './paapie'
import { Ball } from './ball'
import { sound } from '../audio/sound'
import { dread } from '../audio/dread'
import { WorldAudio, stepPower } from '../audio/world'
import { bakeAtlas, bakeMap } from './minimap'
import { buildNature, loadNature } from './nature'
import { BOOM, OrbitCamera } from './camera'
import { Input, buzz } from './input'
import { Ambient } from './ambient'
import { SKY_KINDS, WEATHERS, getSettings, onSettings, seasonNow, setSettings, type Settings } from '../settings'
import { Atmosphere } from './atmosphere'
import { Picnic } from './picnic'
import { Hollow, HOLLOW_EDGE, HOLLOW_GATE } from './hollow'
import { Activities, type ActView } from './activities'
import { Wildlife } from './wildlife'
import { VILLAGE, Village, ZONES, zoneAt } from './village'
import { BOUTIQUE, Boutique, bWorld, type ShopPoint } from './boutique'
import { getProgress, remember, update as updateProgress } from '../progress'
import { Travel } from './travel'
import { airOK, fromWire, walkOK } from './atlas'
import { buildAtlas } from './atlasScene'
import { WorldEvents } from './events'
import { PhotoDof } from './dof'
import { Hunt, SOUVENIRS } from './hunt'
import { CAVES, Caves, arrival, type CaveSite } from './caves'
import { OuterWorld } from './outerworld'
import { Garage, atGarage } from './garage'
import { getShop } from '../shop'
import { FX, Governor, LADDER, TIERS, type Tier } from './quality'
import { Crowd, type Tip } from './npc/crowd'
import { phaseOf } from './npc/plan'
import { GROTTO } from './caves'
import { ALPENROSE, COVE, FARMSTEAD, MERE, OBSERVATORY } from './outer'
import { BASE_CAMP } from './ridge'
import { Dairy } from './farm/dairy'
import { farmHub } from '../farm/hub'
import type { MazeMode, MazeOptions } from './maze/mode' // Silent Maze is a lazy chunk, loaded the first time someone goes in

const FOG = 0.0034
/** metres from x,z to the nearest open water (pond or river), roughly; far away reads as 40 */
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
  /** the outer ring: streamed regions, the helicopter and the other vehicles, helipads (outerworld.ts) */
  outer!: OuterWorld
  get fleet() { return this.outer.fleet }
  get regions() { return this.outer.regions }
  /** the outer vehicle I sit in and my seat, or null */
  get vehMe() { return this.outer?.me ?? null }
  bikeOwner: 'me' | 'remote' | 'none' = 'none'
  private camBoost = 0; private lastLook = 0; private fovX = 0; private baseFov = 58
  /** the rider's roll on a motorcycle (the body leans with the bike) */
  private rideRoll = 0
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
  private grassFar0 = 72
  /** a short camera shake (seconds) */
  shake(k: number) { this.shakeT = Math.max(this.shakeT, k) }
  paapie!: Paapie
  /** Clover the goat kid: the same brain as Paapie on a goat body, no fetching */
  clover!: Paapie
  readonly ball = new Ball()
  readonly village = new Village()
  /** Linden Atelier, the clothes shop on the village green */
  readonly boutique = new Boutique()
  /** the Enfield garage, where the Classic 350 is bought, painted and fuelled */
  readonly garage = new Garage()
  /** Meadowbrook Dairy (farm/dairy.ts): the farm's meshes stream in near it; the farm itself is farmHub */
  dairy!: Dairy
  readonly wild = new Wildlife()
  private zone: string | null = null; private zoneT = 0
  readonly acts = new Activities((t) => this.ctl.ev.message?.(t))
  /** today's treasure hunt (the same for everyone that day; progress shared in `ht`) */
  readonly hunt = new Hunt(getProgress().hunt)
  /** the Hidden Grotto and the old passage under the meadow */
  readonly caves = new Caves()
  /** rainbows and rare starblooms, from the wall clock and the shared weather (no network) */
  readonly events = new WorldEvents({
    say: (s) => this.ctl.ev.message?.(s),
    found: (k, p) => {
      updateProgress((s) => { s.count[k]++; return s })
      if (k === 'bloom') { this.spawnHeart(this.tmp.set(p.x, p.y + 1, p.z)); sound.chime('soft'); remember(this.mp?.remote?.live ? `We found a starbloom with ${this.mp.name}.` : 'Found a starbloom, open for just a few minutes.') }
    },
  })
  nightK = 0; private throwing = false
  private aim = { on: false, x: 0, y: 0 }
  private aimRing!: THREE.Mesh; private aimDots!: THREE.Points; private aimPos!: THREE.BufferAttribute
  private petCtx = { me: new THREE.Vector3(), meYaw: 0, meMoving: false, mePosture: 'stand', other: null as THREE.Vector3 | null, ball: this.ball, spots: [] as THREE.Vector3[], trees: [] as Solid[], butterflies: [] as THREE.Vector3[], night: 0 }
  cottage!: Cottage
  private hemi = new THREE.HemisphereLight('#cfe6ff', '#86a85a', 1.7)
  atmo!: Atmosphere
  private rainT = 0; private coupleT = 6
  /** one line each, said as you sit down: the three garden alcoves, the pond, the river, the hilltop */
  readonly benches = BENCHES.map((b, i) => new Bench(b, [
    'The roses are out. Stay as long as you like.', 'A quiet corner, all in bloom.', 'Breathe in. Everything here is flowering.',
    'Watch the water for a while.', 'Let the river do the moving.', 'The whole meadow, all at once. Take your time.',
    'The porch light is on. Stay a while.', 'Warm, and the fire is right there.', 'Soft blankets, and nowhere to be.',
    'The sun sets right over there. Stay for it.', 'The sun comes up over everything from here.', 'On a clear night, the whole sky.', 'The lake is still. Unpack the basket whenever.', 'Mirror-flat water. Nothing needs doing.', 'Clover as far as you can see.', 'Bluebells all around. Breathe slowly.',
    'The well, the chimneys, the bread smell. Stay a while.', 'Right in the middle of Lindenbrook. People wave as they pass.'][i] ?? 'Sit a while. Nothing needs doing.'))
  /** the people of Soothe (npc/): who is near, the talk prompt, conversations */
  readonly crowd: Crowd
  /** set by App: open the conversation panel with this person */
  onTalk?: (id: number) => void
  readonly input: Input
  readonly cam: OrbitCamera
  /** the living soundscape (src/audio/world.ts) */
  audio!: WorldAudio
  terrainGeo!: THREE.BufferGeometry
  private mapImg: HTMLCanvasElement | null = null
  /** the painted world for the minimap, made on first use */
  get mapImage() { return (this.mapImg ??= bakeMap(this.terrainGeo, this.veg.solids, this.lowQuality ? 512 : 768)) }
  private atlasImg: HTMLCanvasElement | null = null
  /** the big map round the meadow (painted in the background, a few rows a frame) */
  get atlasImage() { return (this.atlasImg ??= bakeAtlas(this.lowQuality ? 640 : 1024)) }
  /** everything the minimap draws, read once per frame */
  mapView() {
    const r = this.mp?.remote
    return {
      x: this.ctl.pos.x, z: this.ctl.pos.z, yaw: this.ctl.yaw, look: this.cam.camYaw,
      partner: r && r.rig.root.visible ? { x: r.pos.x, z: r.pos.z, name: r.member.display, here: r.status === 'online' } : null,
      boat: { x: this.boat.group.position.x, z: this.boat.group.position.z, yaw: this.boat.yaw },
      car: { x: this.car.x, z: this.car.z, yaw: this.car.yaw }, driving: this.ctl.inCar,
      sheep: this.flock.group.children.map((c) => c.position),
      bloom: this.events.bloomSpot,
    }
  }
  mySlot = 0 // bf 0, gf 1: which end of the plank is theirs
  private sun = new THREE.DirectionalLight('#ffe1b0', 2.3)
  private water; private sky; private veg; private ambient
  /** the water's mirror (reflection.ts): the plane it was drawn for, how strongly it shows (eased), a frame counter for the cheaper steps */
  private refl = new PlanarReflection(); private reflK = 0; private reflY = -1e9; private reflN = 0
  /** sunbeams through the woods (shafts.ts) */
  private shafts!: Shafts
  /** the current quality step's extra effects (quality.ts FX) */
  private fx = FX[2]
  private raf = 0; private last = performance.now(); private disposed = false
  private ray = new THREE.Raycaster(); private tmp = new THREE.Vector3(); private ndc = new THREE.Vector2()
  private people: THREE.Vector3[] = []
  private lowQuality: boolean
  private qual = getSettings().quality
  private unsub: () => void

  private canvas: HTMLCanvasElement
  constructor(canvas: HTMLCanvasElement, ev: Events) {
    this.canvas = canvas
    const mobile = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600
    this.lowQuality = mobile
    // a low-end phone (Android reports its memory; iPhones don't, so there the frame-rate governor decides) or the Low setting: fewer plants
    const dm = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
    const weak = (mobile && dm !== undefined && (dm <= 2 || (dm <= 4 && navigator.hardwareConcurrency <= 4))) || getSettings().quality === 'low'
    this.gov.start = mobile ? (weak ? 3 : 2) : 0
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.5 : 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.toneMapping = THREE.NeutralToneMapping
    this.renderer.toneMappingExposure = 1.0
    this.camera.layers.enable(LAYER_DETAIL) // grass: the main view draws it, the water's mirror skips it
    const aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy())
    initPbr(mobile, aniso) // the procedural detail maps every ground, road and stone material reads (pbr.ts)

    const q: Quality = weak ? { grass: 0.4, trees: 0.45, flowers: 0.45, grassFar: 40 } : mobile ? { grass: 0.55, trees: 0.6, flowers: 0.6, grassFar: 48 } : { grass: 1, trees: 1, flowers: 1, grassFar: 72, lodFade: true }
    this.quality = q; this.grassFar0 = q.grassFar
    this.scene.fog = new THREE.FogExp2(new THREE.Color('#d6e6ee'), FOG)
    this.scene.background = HORIZON

    this.sky = buildSky(); this.scene.add(this.sky.group)
    // the ground: detail, normals, wet shores, occlusion (pbr.ts); the meadow floor still turns gold in autumn and white in winter
    const terrain = new THREE.Mesh(buildTerrain(mobile ? 240 : 340), groundMaterial(mobile, (sh) => seasonize(sh, true)))
    this.terrainGeo = terrain.geometry
    terrain.receiveShadow = true; this.scene.add(terrain, buildAtlas(mobile)) // the meadow's ground, and the mountains and passes round it to the other places (atlas.ts)
    this.veg = buildVegetation(q); this.scene.add(this.veg.group)
    this.shafts = new Shafts(this.veg.canopies, height, 48); this.scene.add(this.shafts.mesh)
    // the real plant models arrive a moment later and replace the low-poly stand-ins near the player
    loadNature().then((A) => { if (!this.disposed) this.veg.nature = buildNature(this.veg, A, q, mobile) }).catch((e) => console.warn('nature models failed to load', e))
    this.water = buildWater(SUN_DIR, HORIZON, ZENITH, FOG); this.scene.add(this.water.group)
    const wp = buildWorldProps(mobile, aniso).group; this.homeExtra.push(wp); this.scene.add(wp, this.car.group, this.car.effects, this.bike.group)
    this.bike.onBump = (s) => sound.thump(s * 0.6, { x: this.bike.x, y: height(this.bike.x, this.bike.z) + 0.5, z: this.bike.z })
    this.car.setEnvironment(carEnvironment(this.renderer, SUN_DIR))
    this.car.onSplash = (x, z, s) => this.water.splash(x, z, s)
    this.car.onBump = (s) => sound.thump(s, { x: this.car.x, y: height(this.car.x, this.car.z) + 0.6, z: this.car.z }, true)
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
    this.atmo.snap(getSettings().sky, getSettings().weather); this.skyKey = `${getSettings().sky}|${getSettings().weather}|${getSettings().cycle}|${getSettings().season}`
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
    this.cam = new OrbitCamera(this.camera, { canopies: [...this.veg.canopies, ...this.swing.canopySpheres()], trunks: [...this.veg.solids, ...this.village.solids, ...this.hollow.solids, this.swing.solid, ...this.caves.solids] })

    this.ctl.yaw = this.ctl.faceYaw = 2.1
    const garden = buildGarden(q); this.scene.add(garden.group, ...this.benches.map((b) => b.group)); this.homeExtra.push(garden.group)
    this.veg.flowerSpots.push(...garden.spots) // the butterflies find the garden
    this.paapie = new Paapie(mobile ? 3 : 5); this.clover = new Paapie(5, CLOVER); this.cottage = new Cottage(q); this.scene.add(this.cottage.group, this.cottage.coffee.held, this.paapie.group, this.clover.group, this.ball.mesh)
    { // the landing marker shown while aiming a throw: a ring where it will land and a dotted arc to it
      this.aimRing = new THREE.Mesh(new THREE.RingGeometry(0.26, 0.34, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#fff4d6', transparent: true, opacity: 0.85, depthWrite: false }))
      const g = new THREE.BufferGeometry(); this.aimPos = new THREE.BufferAttribute(new Float32Array(26 * 3), 3); g.setAttribute('position', this.aimPos)
      this.aimDots = new THREE.Points(g, new THREE.PointsMaterial({ color: '#fff4d6', size: 0.09, transparent: true, opacity: 0.8, depthWrite: false })); this.aimDots.frustumCulled = false
      this.aimRing.visible = this.aimDots.visible = false; this.scene.add(this.aimRing, this.aimDots)
    }
     this.veg.flowerSpots.push(...this.cottage.spots)
    const tulips = buildTulipPatches(q, this.veg.solids); this.scene.add(tulips.group); this.homeExtra.push(tulips.group); this.veg.flowerSpots.push(...tulips.spots) // and the wild tulips
    this.cam.col.walls = [...garden.solids, ...this.cottage.solids, ...this.boutique.solids, ...this.garage.solids]; this.ctl.solids = [...this.veg.solids, ...this.village.solids, ...this.boutique.solids, ...this.garage.solids, ...this.hollow.solids, this.swing.solid, ...garden.solids, ...this.benches.flatMap((b) => b.solids), ...this.cottage.solids, ...this.caves.solids]; this.paapie.solids = this.clover.solids = this.ctl.solids; this.paapie.onHeart = this.clover.onHeart = (p) => this.ambient.spawnHeart(p); this.ctl.swing = this.swing; this.ctl.boat = this.boat; this.ctl.car = this.car; this.car.solids = this.ctl.solids; this.parkCar(); this.ctl.bike = this.bike; this.bike.solids = this.ctl.solids; this.parkBike(); this.ctl.bigTrees = this.veg.bigTrees
    this.dairy = new Dairy({ scene: this.scene, solids: this.ctl.solids, trunks: this.cam.col.trunks, ctl: this.ctl, heart: (p) => this.spawnHeart(p) }); farmHub.onSay = (t) => this.ctl.ev.message?.(t)
    { // surfaces: the ground's occlusion and canopy-shadow map (now that every collider is placed), weathered timber, plaster and stone
      bakeGround(this.ctl.solids, this.veg.canopies, height, mobile)
      weatherAll(wp, 0.45, mobile); weatherAll(this.cottage.group, 0.4, mobile); weatherAll(this.village.group, 0.55, mobile); weatherAll(this.boutique.group, 0.35, mobile); weatherAll(this.garage.group, 0.4, mobile)
      for (const b of this.benches) weatherAll(b.group, 0.4, mobile)
      weatherAll(this.caves.group, 0.9, mobile, true); for (const m of this.veg.rockMats) weather(m, 1, mobile, true)
    }
    this.ctl.ev = { ...ev, step: (_side, power, wet) => { if (this.avatar.footfall === undefined) { this.audio.myStep(stepPower(this.ctl.speed)); if (wet) this.water.splash(this.ctl.pos.x, this.ctl.pos.z, 0.25 + power * 0.3) } }, splash: (x, z) => { this.water.splash(x, z, 1.8); this.audio?.splash(x, z, 0.8); setTimeout(() => this.water.ripple(x, z, 1.2), 160) }, ripple: (x, z, s) => { this.water.ripple(x, z, s); ev.ripple?.(x, z, s) }, heart: (p) => { this.spawnHeart(p); ev.heart?.(p) } }

    this.scene.add(this.acts.group, this.wild.group, this.village.group, this.boutique.group, this.garage.group, this.events.group, this.caves.group, this.hunt.group); this.homeExtra.push(this.caves.group, this.hunt.group, this.garage.group);
    { // the people: their day follows the shared sky and weather, so both partners see the same crowd with nothing sent
      const wet = () => { const w = getSettings().weather; return w === 'rain' || w === 'storm' || w === 'snow' }
      this.crowd = new Crowd(mobile, (T) => phaseOf(getSettings().sky, getSettings().cycle, T), wet)
      this.crowd.benches = this.benches; this.crowd.solids = this.ctl.solids; this.crowd.attach(canvas); this.scene.add(this.crowd.group)
      const tip = (name: string, p: { x: number; z: number }, why: string): Tip => ({ name, x: p.x, z: p.z, why })
      this.crowd.tips = [tip('Lindenbrook', VILLAGE, 'Market stall, a well and the best buns anywhere.'), tip('Linden Atelier', BOUTIQUE, 'The clothes shop on the green. Juniper will let you try on everything.'), tip('Palm Cove', COVE, 'Turquoise water and a tiki bar on the sand.'), tip('Long Mere', MERE, 'Cabins, jetties and a campfire after dark.'),
        tip('Hayfield', FARMSTEAD, 'Windmills, a big red barn and sunflowers.'), tip('Alpenrose', ALPENROSE, 'A snowy hamlet up the mountain road.'), tip('the observatory', OBSERVATORY, 'Look through the telescope on a clear night.'),
        tip('Lumen Ridge', BASE_CAMP, 'A proper climb, best done with a friend.'), tip('Emerald Hollow', HOLLOW_GATE, 'A jungle full of glowing orchids. Not after dark, though.'), tip('the flower garden', GARDEN, 'Roses, tulips and a heart-shaped bed.'),
        tip('the pond', POND, 'Koi, lily pads and a swing in the old tree.'), tip(GROTTO.name, GROTTO, 'A cave full of glowworms.'), tip(SCENIC[0].name, SCENIC[0], 'The best sunset in the whole meadow.')]
      this.crowd.onTalk = (id, on) => this.mp?.emit('npc', { x: id, z: on ? 1 : 0 })
      this.crowd.onMet = () => updateProgress((p) => { p.count.talk++; return p })
      this.audio = new WorldAudio(this, { canopies: this.veg.canopies })
      this.crowd.onVoice = (k, x, y, z, id, len) => this.audio.npc(k, x, y, z, id, len)
      this.crowd.onStep = (x, y, z, pw) => this.audio.npcStep(x, y, z, pw)
    }
    this.hunt.onSay = (s) => this.ctl.ev.message?.(s); this.boutique.onSay = (s) => this.ctl.ev.message?.(s)
    this.hunt.onOpen = (sv, day) => { // both screens: the souvenir goes in the journal (once per day)
      if (getProgress().hunt.day === day && getProgress().hunt.stage >= 5) return
      const had = getProgress().souvenirs.includes(sv.key)
      updateProgress((p) => { if (!had) p.souvenirs.push(sv.key); p.hunt = { day, stage: 5 }; return p })
      const d = this.hunt.digSpot; this.spawnHeart(this.tmp.set(d.x, height(d.x, d.z) + 1, d.z)); sound.chime('soft')
      const pal = this.mp?.remote?.live ? this.mp.name : ''
      remember(`${pal ? `A treasure hunt with ${pal}` : 'A treasure hunt'}: ${sv.icon} ${sv.name}${had ? ' (another one!)' : ''}.`)
    }
    this.wild.onSeen = (s) => { if (!getProgress().seen.includes(s)) { updateProgress((p) => { p.seen.push(s); return p }); this.ctl.ev.message?.(`You spotted a ${s}. Added to the journal.`) } }; this.cottage.setTone(getProgress().home)
    this.wild.onSplash = (x, z, k) => this.water.splash(x, z, k)
    this.wild.setTrees(this.veg.canopies, this.veg.bigTrees) // songbirds land in the treetops, squirrels live round the big trees
    this.wild.onChirp = (x, y, z, k) => sound.chirp({ x, y, z }, k)
    this.wild.onFriend = (sp, at) => { // a shy animal came right up to you
      this.spawnHeart(this.tmp.set(at.x, at.y + (sp === 'deer' ? 1.6 : 0.6), at.z)); updateProgress((p) => { p.count.befriend++; return p })
      const pal = this.mp?.remote?.live ? this.mp.name : ''
      this.ctl.ev.message?.(sp === 'deer' ? 'The deer steps close and sniffs your hand. Stay still…' : 'The rabbit hops right up to you, nose twitching.')
      remember(pal ? `A ${sp} came right up to us, with ${pal}.` : `A ${sp} came right up to me.`)
    }
    this.boat.onWake = (x, z, s) => this.water.ripple(x, z, s)
    this.boat.onOar = (x, z, s) => { if (this.boat.distTo(this.camera.position.x, this.camera.position.z) < 60) this.water.splash(x, z, s) }
    this.flock.onBaa = (x, z) => sound.baa({ x, y: height(x, z) + 0.7, z }) // heard from where the sheep stands

    this.ctl.inCorridor = (x, z) => inRidge(x, z) || walkOK(x, z); this.ctl.noFly = (x, z) => inRidge(x, z); this.ctl.airOK = airOK
    // in Silent Maze the same keys mean other things: F the flashlight, E use, Q a med kit, G the plasma gun, a click fires
    this.input = new Input(canvas, {
      rotate: (dx, dy) => { if (this.maze) return this.maze.look(dx, dy); this.lastLook = performance.now(); this.cam.rotate(dx, dy) },
      horn: () => { if (!this.maze) this.horn() }, zoom: (dy) => { if (!this.maze) this.cam.zoom(dy) },
      click: (e) => (this.maze ? this.maze.click(e, canvas) : this.click(e)), wave: () => (this.maze ? this.maze.interact() : this.interact()), key: (k) => (this.maze ? this.maze.key(k) : this.key(k)),
      fly: () => (this.maze ? this.maze.toggleLight() : this.toggleFlight()), jump: () => { if (!this.maze) this.jump() }, hand: () => (this.maze ? this.maze.useMedkit() : this.hand()), drag: () => (this.maze ? this.maze.fire() : this.adventure?.drag()),
    })
    this.unsub = onSettings(() => { const s = getSettings(); if (s.quality !== this.qual) this.applyQuality(); this.applySky(); this.shareSky(s) })
    { // the veil for cinematic transitions: a cream wash with the place's name, over the canvas (under nothing that needs a tap)
      const v = this.veil, t = document.createElement('span')
      Object.assign(v.style, { position: 'absolute', inset: '0', background: 'radial-gradient(circle at 50% 45%, #fbf4e4, #eadcbd)', opacity: '0', pointerEvents: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: '5', transition: 'opacity .45s ease' })
      Object.assign(t.style, { font: 'italic 600 clamp(22px, 4.2vw, 42px) Lora, Georgia, serif', color: '#3c5a43', letterSpacing: '0.03em', textAlign: 'center', padding: '0 16px' })
      v.setAttribute('aria-hidden', 'true'); v.appendChild(t); canvas.insertAdjacentElement('afterend', v)
    }
    this.outer = new OuterWorld(this)
    this.outer.moto.setEnvironment(this.car.env)
    this.ro.observe(canvas)
    document.addEventListener('visibilitychange', this.vis)
    canvas.addEventListener('webglcontextlost', this.ctxLost); canvas.addEventListener('webglcontextrestored', this.ctxBack)
    this.applyQuality()
    this.raf = requestAnimationFrame(this.loop)
  }

  /** a tap or click on the world: say hi to the player's character, ripple the water, or capture the mouse */
  /** set by App: the partner's body was tapped */
  onPartnerClick?: () => void
  private click(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect()
    this.ray.setFromCamera(this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera)
    if (this.ctl.inCar || this.ctl.onBike || this.ctl.inVehicle) { if (e.pointerType === 'mouse' && !this.input.locked) this.canvas.requestPointerLock?.(); return }
    if (this.ray.intersectObject(this.avatar.root, true).length) return this.ctl.tap()
    const pr = this.mp?.remote
    if (pr && pr.status === 'online' && pr.rig.root.visible && this.onPartnerClick && this.ray.intersectObject(pr.rig.root, true).length) { this.onPartnerClick(); return } // tap your partner: choose a character for them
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
    this.gov.reset(performance.now())
    this.applyTier(q === 'auto' ? LADDER[this.gov.lvl] : TIERS[q])
  }
  private applyTier(T: Tier) {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, T.pr))
    this.sun.castShadow = T.sm > 0
    if (T.sm && this.sun.shadow.mapSize.x !== T.sm) { this.sun.shadow.mapSize.set(T.sm, T.sm); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null }
    this.fx = FX[T.fx] ?? FX[0]; this.shafts.limit = this.fx.beams
    // softer penumbrae on the better steps; the normal offset follows the texel size, so no acne on coarse maps and no floating shadows on fine ones
    this.sun.shadow.radius = this.fx.soft; if (T.sm) this.sun.shadow.normalBias = Math.max(0.02, (2 * T.ext / T.sm) * 1.6)
    const sc = this.sun.shadow.camera as THREE.OrthographicCamera; sc.left = -T.ext; sc.right = T.ext; sc.top = T.ext; sc.bottom = -T.ext; sc.updateProjectionMatrix()
    this.quality.grassFar = this.grassFar0 * T.gf
    { // fewer people drawn, nearer, on a cheaper step (the rest go on living, unseen)
      const c = this.crowd, base = this.gov.start >= 3 ? 6 : this.lowQuality ? 9 : 16
      c.budget = Math.max(3, Math.round(base * Math.min(1.25, T.gf) ** 1.5)); c.visR = this.lowQuality ? 52 : 72; c.fullR = this.lowQuality ? 18 : 28; c.shadowR = this.lowQuality ? 12 : 20 }
    this.resize()
  }

  /** Silent Maze, the horror survival mode, when it is running: the world is neither stepped nor drawn meanwhile */
  maze: MazeMode | null = null
  /** what the last descent was (for Try again) */
  mazeOpts: MazeOptions | null = null
  private mazeBusy = false
  /** into Silent Maze (or start it over): a dark veil while the labyrinth is built and its shaders compiled */
  async enterMaze(o: MazeOptions): Promise<boolean> {
    if (this.mazeBusy || this.disposed) return false
    this.mazeBusy = true
    const v = this.veil, t = v.firstElementChild as HTMLElement
    t.textContent = 'Silent Maze…'; t.style.color = '#cfc8b6'; v.style.background = 'radial-gradient(circle at 50% 45%, #101211, #020202)'; v.style.transition = 'opacity .35s ease'; v.style.opacity = '1'
    try {
      const { MazeMode } = await import('./maze/mode')
      await new Promise((r) => setTimeout(r, 400)) // the veil has painted before the long build starts
      if (this.disposed) return false
      this.maze?.dispose(); this.maze = null
      const T = this.qual === 'auto' ? LADDER[this.gov.lvl] : TIERS[this.qual]
      if (document.pointerLockElement) document.exitPointerLock()
      this.maze = new MazeMode(this.renderer, this.input, o, { lite: this.lowQuality || T.sm === 0, shadows: !this.lowQuality && T.sm >= 2048, aniso: Math.min(8, this.renderer.capabilities.getMaxAnisotropy()) })
      this.mazeOpts = { ...o, seed: this.maze.seed }
      this.input.release(); this.input.hold(false); this.resize(); this.last = performance.now(); this.gov.skip()
      return true
    } catch (e) {
      console.error('[soothe] Silent Maze failed to start', e); this.maze?.dispose(); this.maze = null
      return false
    } finally {
      this.mazeBusy = false; v.style.transition = 'opacity 1.4s ease'; v.style.opacity = '0'
    }
  }
  /** back out: Silent Maze lets go of everything it made, and the world carries on where it was */
  exitMaze() {
    if (!this.maze) return
    this.maze.dispose(); this.maze = null
    if (this.horror.on) dread.active(true) // a Nightfall run left paused up here gets its own dread back
    if (document.pointerLockElement) document.exitPointerLock()
    this.input.release(); this.resize(); this.last = performance.now(); this.gov.skip()
  }

  /** back to the home screen without reloading: drop the partner connection, return to Momo, stop the keys */
  reset() {
    this.exitMaze()
    this.travel.reset(); this.mp?.dispose(); this.mp = null; this.picnic.clear(); this.hollow.reset(); this.adventure = new Adventure(this); this.tether.reset(); this.ctl.held = null; this.horror.quit(false)
    this.ball.hide(); this.aim.on = false; this.throwing = false; this.aimRing.visible = this.aimDots.visible = false; this.paapie.setAuthority(true); this.clover.setAuthority(true)
    this.charId = null; this.setRig(new Avatar()); this.teleport(0, 0, 2.1); this.car.v = 0; this.carOwner = 'none'; this.parkCar(); this.bikeOwner = 'none'; this.parkBike()
    this.outer.reset(); this.dairy.carrying = 0
    this.ctl.quiet = false; this.mySlot = 0
    this.input.hold(true)
    if (document.pointerLockElement) document.exitPointerLock()
  }

  private veil = document.createElement('div'); private cineOn = false
  /**
   * A cinematic transition: the screen washes to cream with the place's name, `run` moves you (it returns false if it
   * could not), then the picture fades back while the camera cranes down from high and wide. Reduced motion skips the swoop.
   */
  cinematic(run: () => boolean | void, title = '', dark = false) {
    if (this.cineOn) return; this.cineOn = true
    const v = this.veil, t = v.firstElementChild as HTMLElement; t.textContent = title; t.style.color = dark ? '#e9e0c9' : '#3c5a43'
    v.style.background = dark ? 'radial-gradient(circle at 50% 45%, #1a1f1c, #050605)' : 'radial-gradient(circle at 50% 45%, #fbf4e4, #eadcbd)'; v.style.transition = 'opacity .45s ease'; v.style.opacity = '1'
    setTimeout(() => {
      let ok = true
      try { ok = !this.disposed && run() !== false } catch (e) { ok = false; console.warn('transition failed', e) }
      if (ok && !matchMedia('(prefers-reduced-motion: reduce)').matches) this.cam.reveal()
      setTimeout(() => { v.style.transition = 'opacity 1.2s ease'; v.style.opacity = '0'; this.cineOn = false }, ok && title ? 650 : 120)
    }, 480)
  }
  /** a destination from the travel panel, with the transition */
  travelTo(id: number, name: string) { this.cinematic(() => this.travel.go(id), name) }
  /** through the old passage to the other cave (a partner holding your hand or chained to you comes along) */
  private passage(to: CaveSite) {
    this.cinematic(() => {
      const a = arrival(to); this.teleport(a.x, a.z, a.yaw); this.mp?.sendNow()
      if (this.tether.linked || this.adventure.holding) this.mp?.emit('cave', { x: CAVES.indexOf(to) })
    }, to.name, true)
  }
  /** my partner took me through the passage by the hand */
  partnerPassage(i: number) {
    const to = CAVES[i]; if (!to || !(this.tether.linked || this.adventure.holding) || this.ctl.seat || this.travel.away) return
    this.cinematic(() => { const a = arrival(to), k = this.mySlot ? 0.8 : -0.8; this.teleport(a.x + Math.cos(a.yaw) * k, a.z - Math.sin(a.yaw) * k, a.yaw); this.mp?.sendNow() }, to.name, true)
  }
  /** the meadow's meshes: hidden while you are in a destination (Travel) */
  homeObjects(): THREE.Object3D[] {
    return [...this.homeExtra, this.veg.group, this.water.group, this.car.group, this.car.effects, this.bike.group, this.swing.group, this.boat.group, this.boat.dock, this.flock.group,
      this.hollow.group, ...this.ghost.parts, ...this.benches.map((b) => b.group), this.cottage.group, this.paapie.group, this.clover.group, this.ball.mesh, this.acts.group, this.wild.group,
      this.village.group, this.boutique.group, this.horror.root, this.aimRing, this.aimDots, ...this.outer.objects]
  }
  /** the sky from the settings, with the weather a destination always has (snow in the peaks) */
  applySky() { const s = getSettings(); this.atmo.set(s.sky, this.travel.weather ?? (this.travel.away ? null : this.outer?.weather) ?? s.weather) }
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
    this.maze?.resize(w, h)
    if (!this.cam.zoomed) this.cam.dist = this.lowQuality || a < 0.8 ? BOOM.phone : BOOM.desk // the close shoulder camera, until the player zooms
    this.gov.skip() // a rotation or fullscreen hitch must not count toward a quality change
  }
  private ro = new ResizeObserver(() => this.resize()) // fires after the rotated layout settles, unlike window 'resize'
  /** background (app switch, screen lock, a call): let go of everything held; back: no catch-up frame, no stale frame-rate sample */
  private vis = () => { if (document.hidden) { this.input.release(); this.maze?.pause(true) } else { this.last = performance.now(); this.gov.skip() } }
  /**
   * The GPU dropped the context (memory pressure, or iOS after a long background). three.js re-uploads everything when it
   * is restored; meanwhile a calm dark card, and a reload offer if it never comes back (the position is saved on page hide).
   */
  private lostT = 0
  private ctxLost = () => {
    const v = this.veil, t = v.firstElementChild as HTMLElement
    t.textContent = 'Just a moment…'; t.style.color = '#e9e0c9'; v.style.background = '#101411'; v.style.transition = 'none'; v.style.opacity = '1'
    clearTimeout(this.lostT)
    this.lostT = window.setTimeout(() => { t.textContent = 'Tap to reload soothe'; v.style.pointerEvents = 'auto'; v.onclick = () => location.reload() }, 6000)
  }
  private ctxBack = () => {
    clearTimeout(this.lostT); const v = this.veil; v.onclick = null; v.style.pointerEvents = 'none'; v.style.transition = 'opacity .6s ease'; v.style.opacity = '0'
    this.car.setEnvironment(carEnvironment(this.renderer, SUN_DIR)) // a baked render target comes back empty
    this.outer.moto.setEnvironment(this.car.env)
    this.gov.skip()
  }

  /** swap the player's body (e.g. Momo -> the chosen BF/GF character) */
  setRig(rig: Rig) {
    this.scene.remove(this.avatar.root); this.avatar.dispose?.()
    this.avatar = rig; rig.ground = height; this.scene.add(rig.root); this.ctl.legLen = rig.legLen; this.ctl.human = !!rig.human
  }
  /** which body the player has on (sent to the partner); Momo counts as null */
  charId: CharId | null = null
  /** a Red body's packed look (sent to the partner as `rl`), null for other bodies */
  redCode: number | null = null
  /** a Red body's outfit code (sent as `rw`), null for other bodies */
  wearCode: string | null = null
  /** put on a character: position, camera, seat and progress are untouched, only the body is swapped */
  private lastFoot = -1
  equip(id: CharId) { this.charId = id; this.redCode = isRed(id) ? encodeLook(savedLook(id)) : null; this.wearCode = isRed(id) ? encodeWear(savedWear(id, savedLook(id))) : null; this.setRig(makeCharacter(id, defaultLook(charCard(id).role), makeRig)) }
  /** place the player instantly (used to restore the saved position) */
  /** sky and weather are shared in a couple: a change made here is sent once, one that came from the partner (netSky) is not sent back */
  skyKey = ''; netSky = ''
  /** counts sky changes (a Lamport clock: a change taken from the partner adopts theirs), so the newest choice wins on both screens */
  skySeq = 0
  private shareSky(s: Settings) {
    const key = `${s.sky}|${s.weather}|${s.cycle}|${s.season}`; if (key === this.skyKey) return
    this.skyKey = key
    if (key !== this.netSky) { this.skySeq++; this.mp?.emit('weather', { x: WEATHERS.indexOf(s.weather), z: SKY_KINDS.indexOf(s.sky) }) }
  }
  /** wings on or off (the F key and the wing button) */
  toggleFlight() {
    if (!this.input.active || this.rowing || this.ctl.inCar || this.ctl.onBike || this.ctl.inVehicle || this.frozen > 0) return
    if (this.horror.on) { this.ctl.ev.message?.('No wings tonight. Run.'); return }
    this.adventure?.beforeFlight()
    this.ctl.toggleFlight()
  }
  /** the mountain's meshes, fetched the first time anyone gets near (the analytic land is already in the main bundle) */
  loadRidge() {
    if (this.ridgeLoading) return; this.ridgeLoading = true
    import('./ridgeScene').then((m) => { if (!this.disposed) { const sc = m.buildRidgeScene(this); this.scene.add(sc.group); this.homeExtra.push(sc.group); if (this.travel.farHome) sc.group.visible = false; this.adventure.scene = sc } }).catch((e) => { this.ridgeLoading = false; console.warn('mountain failed to load', e) })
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
    const c = this.ctl, pal = this.mp?.remote?.live; this.shakeT = 0.7; buzz([60, 40, 120])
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
      else if (this.frozen <= 0) { this.frozen = 0; this.cinematic(() => { this.teleport(HOLLOW_EDGE.x, HOLLOW_EDGE.z, HOLLOW_EDGE.yaw + Math.PI); c.ev.message?.('Too late. The ghost carried you off and dropped you at the edge of the jungle.'); this.mp?.sendNow() }, '', true) }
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
  villagerNear() { return this.travel.away ? null : this.crowd.near?.name ?? null }
  /** talk with the person in front of you (the App opens the conversation panel) */
  talkVillager() { const n = this.crowd.near; if (n && !this.travel.away) this.onTalk?.(n.id) }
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
  toHollow() { this.cinematic(() => { if (!this.travel.go(0, undefined, true)) return false; this.teleport(HOLLOW_GATE.x, HOLLOW_GATE.z, HOLLOW_GATE.yaw) }, 'Emerald Hollow') }
  /** Meadowbrook Dairy: arrive at the farm gate on the lane from Hayfield station, looking down the yard to the barn */
  toDairy() { this.cinematic(() => { if (!this.travel.go(0, undefined, true)) return false; this.teleport(-279, 286, -Math.PI / 2 - 0.15) }, 'Meadowbrook Dairy') }
  toMountain() { this.cinematic(() => { if (!this.travel.go(0, undefined, true)) return false; const c = Adventure.camp; this.teleport(c.x, c.z, c.yaw); this.loadRidge() }, 'Lumen Ridge') }
  /** Space on foot: a jump (in flight Space climbs, in the car it is the handbrake; hiding in Nightfall it holds your breath) */
  jump() { if (this.input.active && !this.ctl.flying && !this.ctl.seat && !(this.frozen > 0) && !this.horror.hiding) { if (this.ctl.jump()) { this.mp?.sendNow(); buzz(12) } } }
  /** E: the mountain's current interaction if there is one, else a wave */
  interact() { if (this.horror?.interact()) return; if (this.boutique.near && this.onShop) { this.onShop(this.boutique.near.slot); return } if (this.travel.away) { const v = this.travel.view(); if (v.spot?.kind === 'use') { this.travel.use(v.spot.i); return } } if (this.adventure?.interact()) return; if (!this.travel.away && this.dairy.primary()) return; if (this.garageNear() && this.onGarage) { this.onGarage(); return } if (this.crowd.near && this.onTalk) { this.talkVillager(); return } this.ctl.wave() }
  /** letter keys the input does not handle itself (Nightfall's L, R, T, V) */
  key(k: string) {
    const mo = this.outer.me, m = this.outer.moto
    if (mo?.v === m && mo.slot === 0) { // on the Classic: L headlight, Z/X indicators (both: hazards), K the engine
      if (k === 'l') m.toggleHead(); else if (k === 'z') m.toggleInd(1); else if (k === 'x') m.toggleInd(2); else if (k === 'k') m.toggleEngine(); else return this.horror?.key(k)
      this.mp?.sendNow(); return
    }
    if (k === 'v' && !this.horror?.on && this.outer.toggleCockpit()) return; this.horror?.key(k)
  }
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
    const org = ((o?.kb ?? 0) >> 5) & 15 // their saved x/z are relative to a place round the meadow (atlas.ts)
    if (r && o && !org) { const ride = seatOf(o); if (ride) r.ghostSeat = { ride, slot: o.ct ? o.ct - 1 : o.yt ? o.yt - 1 : o.bt ? o.bt - 1 : o.sg ? o.sg - 1 : 1 - this.mySlot } }
    if (!s) return
    if (s.ch && r) this.tether.on = true
    const rg = ((s.kb ?? 0) >> 5) & 15 // saved relative to a place round the meadow (packed into the saved kb field)
    if (rg) { const w = fromWire(s.x, s.z, rg); this.travel.go(rg, { ...w, yaw: s.yaw }, true); return }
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
  splash(x: number, z: number, s = 1) { this.water.splash(x, z, s) }
  /** photo mode: draw one frame and read it back straight away (the canvas does not keep its picture between frames) */
  private dof: PhotoDof | null = null
  photo(): Promise<Blob | null> {
    const r = this.mp?.remote, c = this.ctl.pos
    let focus = this.camera.position.distanceTo(this.tmp.set(c.x, c.y + this.avatar.height * 0.8, c.z)) // sharp on you, soft beyond
    if (r && r.rig.root.visible && Math.hypot(r.pos.x - c.x, r.pos.z - c.z) < 25) { // two of you: stand back and frame both
      const sep = Math.hypot(r.pos.x - c.x, r.pos.z - c.z), mx = (c.x + r.pos.x) / 2, mz = (c.z + r.pos.z) / 2, my = (c.y + r.pos.y) / 2 + 1.1
      const d = Math.max(3.6, sep * 1.1 + 2.8), cy = Math.cos(this.cam.camPitch), cp = this.camera.position
      cp.set(mx - Math.sin(this.cam.camYaw) * cy * d, my + Math.sin(this.cam.camPitch) * d, mz - Math.cos(this.cam.camYaw) * cy * d)
      cp.y = Math.max(cp.y, Math.max(height(cp.x, cp.z), waterLevel(cp.x, cp.z)) + 0.5); this.camera.lookAt(mx, my, mz) // the next frame puts the normal camera back
      focus = cp.distanceTo(this.tmp.set(mx, my, mz))
    }
    this.adventure.onPhoto()
    try { (this.dof ??= new PhotoDof()).render(this.renderer, this.scene, this.camera, focus) } catch (e) { console.warn('photo blur failed', e); this.renderer.render(this.scene, this.camera) }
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
  /** the boutique: App opens the shop at a rail's category (`all`: everything, `outfits`: the wardrobe) */
  onShop?: (slot: ShopPoint['slot']) => void
  /** standing outside the boutique's door, on foot */
  shopDoorNear() {
    if (this.travel.away || this.boutique.inside || this.ctl.seat || this.ctl.flying || this.horror.on) return false
    const d = bWorld(0, 5.6); return Math.hypot(this.ctl.pos.x - d.x, this.ctl.pos.z - d.z) < 4.5
  }
  /** walk in through the door, to the middle of the shop floor */
  enterShop() { const c = this.ctl; c.cancel(); for (const [lx, lz] of [[0, 5.2], [0, 3.2], [0.2, 1.4]]) { const w = bWorld(lx, lz); c.queue.push({ k: 'walk', x: w.x, z: w.z, r: 0.35 }) } }
  /** step out onto the green, facing it */
  leaveShop() { const p = bWorld(0, 5.6); this.teleport(p.x, p.z, BOUTIQUE.yaw); this.mp?.sendNow() }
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
  /** the treasure hunt card: clue, warmth, and whether you can dig or open right now */
  huntView() { const r = this.mp?.remote, pal = r && r.live && r.here ? r.pos : null; return this.travel.away ? null : this.hunt.view(this.ctl.pos, pal, this.mp?.name ?? null) }
  /** kneel at the X and dig the chest up */
  digTreasure() {
    const c = this.ctl, d = this.hunt.digSpot; if (c.flying || c.seat) return
    c.cancel(); c.queue.push({ k: 'walk', x: d.x, z: d.z, r: 0.6 }, { k: 'post', p: 'crouch' }, { k: 'emote', n: 'reach', d: 2.2, fx: () => c.ev.message?.('Digging… the spade hits wood.') }, { k: 'post', p: 'stand' })
    setTimeout(() => { if (Math.hypot(c.pos.x - d.x, c.pos.z - d.z) < 2.5) { this.hunt.dig(); this.mp?.sendNow() } }, 2600)
  }
  openTreasure() { if (this.hunt.open(!(this.mp?.remote?.live && this.mp.remote.here))) this.mp?.sendNow() }
  static readonly SOUVENIRS = SOUVENIRS
  get cookBusy() { return this.cottage.cooking.busy }
  /** walk to the hob and cook (pancakes or soup); when it is done the meal is laid on the dining table */
  cook(dish: Dish) {
    const c = this.ctl, k = this.cottage.cooking; if (k.busy || c.flying) return
    c.cancel(); c.queue.push({ k: 'post', p: 'stand' })
    for (const [lx, lz] of this.kitchenRoute()) { const w = cottageWorld(lx, lz); c.queue.push({ k: 'walk', x: w.x, z: w.z, r: 0.35 }) }
    const at = cottageWorld(Cottage.COOK_AT.x, Cottage.COOK_AT.z), f = cottageWorld(Cottage.HOB.x, Cottage.HOB.z)
    const say = dish === 'pancakes' ? ['Batter in the pan. It sizzles.', 'Little bubbles. Time to flip...', 'A golden stack, warm and soft.'] : ['Carrots, peas and corn, into the pot.', 'A slow stir. It smells like home.', 'Ladled into bowls, with fresh bread.']
    const T = COOK_T[dish]
    c.queue.push({ k: 'walk', x: at.x, z: at.z, r: 0.2 }, { k: 'face', yaw: Math.atan2(f.x - at.x, f.z - at.z) },
      { k: 'emote', n: 'reach', d: T * 0.35, fx: () => { if (k.start(dish, 'me')) { this.mp?.emit('cook', { x: DISHES.indexOf(dish) }); c.ev.message?.(say[0]) } } },
      { k: 'emote', n: 'reach', d: T * 0.35, fx: () => c.ev.message?.(say[1]) },
      { k: 'emote', n: 'reach', d: T * 0.3, fx: () => setTimeout(() => c.ev.message?.(`${say[2]} It's on the table.`), T * 300) })
  }
  /** the partner started cooking: the same dish plays on this screen */
  partnerCook(i: number) { const d = DISHES[i]; if (d && this.cottage.cooking.start(d, 'pal')) this.ctl.ev.message?.(`${this.mp?.name ?? 'Your person'} is cooking ${d}. Come to the kitchen.`) }
  private ateSerial = 0
  /** a meal on the table: when you (and your partner, if online) gather round it, share it once */
  private mealCheck() {
    const k = this.cottage.cooking; if (k.served <= 0 || this.ateSerial === k.serial) return
    const tb = cottageWorld(Cottage.TABLE.x, Cottage.TABLE.z), near = (p: THREE.Vector3) => Math.hypot(p.x - tb.x, p.z - tb.z) < 2.4
    const r = this.mp?.remote, pal = r && r.live && r.here
    if (!near(this.ctl.pos) || (pal && !near(r.pos))) return
    this.ateSerial = k.serial
    this.spawnHeart(this.tmp.set(tb.x, this.ctl.pos.y + 1.4, tb.z))
    if (pal) { this.ctl.ev.message?.(`Dinner together with ${this.mp!.name}. Nothing tastes better.`); remember(`A meal at the kitchen table with ${this.mp!.name}.`) }
    else this.ctl.ev.message?.('Warm, simple and delicious.')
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
  whistle() { this.ctl.whistleFx(() => { sound.whistle(1); this.paapie.hear('me'); this.clover.hear('me'); this.mp?.emit('whistle') }) }
  /** Clover within reach? (the Pet Clover chip) */
  goatNear() { return !this.travel.away && this.clover.distTo(this.ctl.pos.x, this.ctl.pos.z) < 3.2 && !this.ctl.seat }
  /** pet Clover: crouch beside it, it wiggles and bleats; `pet` with x 1 tells the other screen it was the goat */
  petGoat() { const p = this.clover; this.ctl.petAt(p.pos.x, p.pos.z, () => { p.pet(); this.spawnHeart(p.headPos()); this.mp?.emit('pet', { x: 1 }) }) }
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
    for (let k = 0; k < 8; k++) { const x = c.pos.x + dx * d, z = c.pos.z + dz * d; if (waterDepth(x, z) < 0.1 && !inCottage(x, z) && edgeR(x, z) < WORLD.edge + 2) break; d *= 0.8 }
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
  /* ---- the Classic 350 ---- */
  /** App opens the garage's panel (buy, paint, fuel) */
  onGarage?: () => void
  /** on foot in the garage or on its forecourt */
  garageNear() { const c = this.ctl; return !this.travel.away && !c.seat && !c.flying && !this.horror.on && c.posture === 'stand' && atGarage(c.pos.x, c.pos.z) }
  /** "Call my bike": if it is yours and nobody is riding it, it is parked beside you with a full tank */
  callMoto() {
    const m = this.outer.moto, c = this.ctl, r = this.mp?.remote
    if (!getShop().moto) { c.ev.message?.('The Classic 350 is waiting at the garage. It can be yours there.'); return }
    if (this.travel.away || c.seat || c.flying || c.swimming || this.horror.on) return
    if (r?.live && r.vehSeat?.kind === m.kind) { c.ev.message?.(`${this.mp!.name} is out on it right now.`); return }
    const p = c.pos, y = c.yaw
    for (const a of [-1.3, 1.3, -2, 2, Math.PI]) {
      const x = p.x + Math.sin(y + a) * 2.4, z = p.z + Math.cos(y + a) * 2.4
      if (waterDepth(x, z) > 0 || slope(x, z) > 0.45 || inCottage(x, z) || inRidge(x, z) || edgeR(x, z) > WORLD.edge || c.solids.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + 1.1)) continue
      m.place(x, z, y); m.setLook(getShop().mlook); m.refuel(); this.fleet.claim(m); this.mp?.sendNow()
      c.ev.message?.('Your Classic 350 is here beside you, tank full.'); return
    }
    c.ev.message?.('No room to park it here. Somewhere a little more open?')
  }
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
    if (this.outer.me?.v === this.outer.moto) { const m = this.outer.moto; sound.mhorn({ x: m.x, y: m.y + 0.9, z: m.z }); this.mp?.emit('horn'); return }
    if (this.ctl.onBike) { sound.chime('bell', { x: this.bike.x, y: height(this.bike.x, this.bike.z) + 1, z: this.bike.z }); this.mp?.emit('bell'); return }
    if (!this.ctl.inCar) return
    sound.horn(1, { x: this.car.x, y: height(this.car.x, this.car.z) + 0.8, z: this.car.z }); this.mp?.emit('horn')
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
    // the next frame is booked first: an exception anywhere below used to end the loop for good (the game froze until a reload)
    this.raf = requestAnimationFrame(this.loop)
    const dt = Math.max(1e-4, Math.min(0.05, (now - this.last) / 1000)); this.last = now
    if (this.maze) { // Silent Maze has the frame: its own scene and camera on this renderer
      try { this.maze.frame(dt) } catch (e) { this.fault('maze', e) }
      if (this.qual === 'auto') { const to = this.gov.frame(now, !document.hidden && !this.mazeBusy); if (to !== null) this.applyTier(LADDER[to]) }
      return
    }
    try { this.step(dt, now / 1000) } catch (e) { this.fault('step', e) }
    try { this.reflect(dt) } catch (e) { this.fault('reflect', e) }
    try { this.renderer.render(this.scene, this.camera) } catch (e) { this.fault('render', e) }
    if (this.qual === 'auto') { const to = this.gov.frame(now, !document.hidden && !this.cineOn); if (to !== null) this.applyTier(LADDER[to]) }
  }
  /** a frame that threw: logged (the first, then at most every 5 s), and the game carries on with the next frame */
  private faultAt = -1e9
  private fault(where: string, e: unknown) { const t = performance.now(); if (t - this.faultAt > 5000) { this.faultAt = t; console.error(`[soothe] frame ${where} failed`, e) } }

  /** Auto quality (quality.ts): one step cheaper when the frame rate sags, one back when it has been smooth a while */
  private gov = new Governor()

  private step(dt: number, t: number) {
    this.input.flying = this.ctl.flying || this.outer.piloting || this.ctl.swimming // at the helicopter's controls and swimming, Space and C go up and down
    const inp = this.horror.move(this.input.read(), dt), away = this.travel.away // away: in a destination, the meadow's systems rest
    windU.uTime.value = t
    windU.uWind.value = 0.55 + 0.35 * Math.sin(t * 0.17) + 0.15 * Math.sin(t * 0.53 + 2) + this.atmo.storm * (0.7 + 0.3 * Math.sin(t * 0.9))

    // smooth camera angles, then drive the avatar relative to them
    this.cam.smooth(dt)
    this.ctl.legLen = this.avatar.legLen; this.ctl.human = !!this.avatar.human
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
    }
    if (!away) { // the tandem: same rules as the car
      const r = this.mp?.remote
      if (this.pedaling) this.bikeOwner = 'me'
      else if (r?.bikeSeat === 1) this.bikeOwner = 'remote'
      if (this.pedaling && r?.bikeSeat === 1 && this.mySlot === 1) { this.bikeOwner = 'remote'; this.ctl.leaveSeat(); this.ctl.ev.message?.('Someone got to the front first.') }
      this.bike.duo = (this.ctl.onBike ? 1 : 0) + (r?.bikeSeat ? 1 : 0) === 2
      this.bike.update(dt, this.pedaling ? { throttle: inp.y, steer: inp.x } : null, this.bikeOwner !== 'remote')
    }
    if (!away) this.outer.pre(dt, inp) // the helicopter and the other vehicles move before anyone sitting in them is placed
    this.mp?.update(dt)
    const rem = this.mp?.remote, rower = inBoat ? (this.rowing ? this.ctl.seat!.slot : rem?.boatSlot ?? 0) : rem?.inBoat ? rem.boatSlot : 0
    this.boat.rowSlot = rower
    this.boat.riders = (this.ctl.inBoat ? 1 : 0) + (this.mp?.remoteInBoat ? 1 : 0)
    if (!away) this.boat.update(dt, t)
    this.tether.follow()
    const walk = inBoat || this.ctl.inCar || this.ctl.onBike || this.ctl.inVehicle || this.frozen > 0 ? { x: 0, y: 0, run: false, lift: 0 } : this.tether.pre(this.adventure.pre(dt, inp, this.cam.camYaw), this.cam.camYaw)
    const frame = this.ctl.update(dt, walk as typeof inp, this.cam.camYaw)
    this.adventure.post(dt, frame)
    this.tether.post(dt, frame)
    if (this.driving && this.ctl.posture === 'perch') frame.grips = this.car.grips // both hands on the wheel
    if (this.ctl.onBike && this.ctl.posture === 'perch') frame.grips = this.pedaling ? this.bike.grips : this.bike.backGrips
    if (inBoat && this.rowing && this.ctl.posture === 'perch') frame.grips = this.boat.grips // the rower's hands are on the oars
    { const ov = this.outer.me, rp = ov && this.ctl.posture === 'perch' ? ov.v.rider?.(ov.slot) : undefined // a motorcycle: hands on the bars, feet on the pegs, leaning with it
      if (rp) { if (rp.grips) frame.grips = rp.grips; if (rp.pegs) frame.pegs = rp.pegs }
      this.rideRoll = rp ? rp.roll : this.rideRoll * Math.exp(-dt * 10) }
    this.avatar.root.rotation.order = 'YXZ'
    this.avatar.root.position.copy(this.ctl.pos); this.avatar.root.rotation.y = this.ctl.yaw; this.avatar.root.rotation.x = this.ctl.tilt; this.avatar.root.rotation.z = this.rideRoll
    hipPivot(this.avatar.root, this.avatar.height * 0.52, this.ctl.flying || this.ctl.flyW > 0 ? this.ctl.tilt : 0, this.ctl.yaw) // the same tilt the root has, so the hips do not slide during take-off and landing
    this.avatar.apply(frame)
    { const ff = this.avatar.footfall // a clip-driven body: the step sound comes from its own feet
      if (ff !== undefined && ff !== this.lastFoot) { if (this.lastFoot >= 0 && frame.speed > 0.3 && this.ctl.posture === 'stand' && !this.ctl.swimming && !this.ctl.flying && !this.ctl.seat) { const wet = waterDepth(this.ctl.pos.x, this.ctl.pos.z) > 0.04; this.audio.myStep(stepPower(this.ctl.speed)); if (wet) this.water.splash(this.ctl.pos.x, this.ctl.pos.z, 0.25 + this.ctl.run * 0.35) } this.lastFoot = ff } }
    this.swing.riders = (this.ctl.onSwing ? 1 : 0) + (this.mp?.remoteSeated ? 1 : 0)
    if (!away) this.swing.update(dt, t)
    const people = this.people; people.length = 0; people.push(this.ctl.pos); if (this.mp?.remote) people.push(this.mp.remote.pos)
    if (!away) { this.flock.update(Date.now() / 1000, dt, people); this.wild.update(Date.now() / 1000, dt, people, this.nightK, this.moods()); this.village.setNight(this.nightK) }
    this.boutique.update(dt, this.ctl.pos.x, this.ctl.pos.z, !away && this.input.active && !this.horror.on, this.nightK)
    if (!away) this.garage.update(this.nightK)
    { const r = this.mp?.remote, pal = r && r.status === 'online' && r.here && r.rig.root.visible ? r : null, st = getSettings(), c = this.ctl
      this.crowd.update(dt, Date.now() / 1000, {
        me: c.pos, meSpeed: c.speed, meYaw: c.faceYaw, meBusy: !!c.seat || c.flying || c.swimming || this.frozen > 0 || !!c.held || !!c.inVehicle,
        pal: pal ? pal.pos : null, palSpeed: pal ? pal.speed : 0, palName: pal ? this.mp!.name : null, palPerched: !!pal?.perched,
        pup: away ? null : this.paapie.pos, camera: this.camera, phase: phaseOf(st.sky, st.cycle, Date.now() / 1000), weather: st.weather, season: seasonNow(st.season),
        shadows: this.sun.castShadow, off: away || this.horror.on,
      }) }
    { const r = this.mp?.remote, cf = this.cottage.coffee, live = r && r.rig.root.visible // a mug in hand goes everywhere with you
      if (this.ctl.flying) cf.putDown('me')
      cf.update(dt, { me: this.handPos(this.avatar, this.ctl.pos, this.ctl.yaw, this.cupA), pal: live ? this.handPos(r.rig, r.pos, r.yaw, this.cupB) : null }, { me: this.ctl.yaw, pal: r?.yaw ?? 0 }) }
    if (!away) { this.cottage.cooking.update(dt); this.mealCheck() }
    if (!away) { const st = this.hunt.stage; this.hunt.update(dt, t, this.ctl.pos); if (this.hunt.stage !== st) { const s = this.hunt.stage, day = this.hunt.day; if (s < 5) updateProgress((p) => { p.hunt = { day, stage: s }; return p }); this.mp?.sendNow() } }
    if (!away) this.caves.update(dt, t, this.ctl.pos, !!this.ctl.seat || this.ctl.flying || this.frozen > 0 || !!this.ctl.held, (to) => this.passage(to), (msg, place) => {
      this.ctl.ev.message?.(msg)
      if (place && !getProgress().places.includes(place)) updateProgress((p) => { p.places.push(place); return p })
    })
    this.travel.update(dt, t)
    if (!away && (this.zoneT -= dt) <= 0) { // entering a named place says its name once and writes it in the journal
      this.zoneT = 0.5; const z = this.ctl.flying ? null : zoneAt(this.ctl.pos.x, this.ctl.pos.z)
      if (z !== this.zone) { this.zone = z; const Z = z && ZONES.find((q) => q.name === z); if (Z) { this.ctl.ev.message?.(Z.note); if (!getProgress().places.includes(z)) updateProgress((p) => { p.places.push(z); return p }) } }
    }
    if (away) { this.paapie.setAuthority(false); this.clover.setAuthority(false) } // whoever stays home looks after the pets
    else { // the cottage (door, hearth, roof) and Paapie, who follows you both
      const inn = this.cottage.update(dt, this.ctl.pos.x, this.ctl.pos.z, this.camera.position)
      if (inn === 'in') this.ctl.ev.message?.('Warm in here. The fire is crackling.')
      const r = this.mp?.remote, other = r && r.status === 'online' && r.here ? r.pos : null, pc = this.petCtx
      this.paapie.setAuthority(!other || this.mySlot === 0); this.clover.setAuthority(!other || this.mySlot === 0) // one screen runs Paapie's brain; the other shows what it sends
      pc.me = this.ctl.pos; pc.meYaw = this.ctl.yaw; pc.meMoving = this.ctl.speed > 0.4; pc.mePosture = this.ctl.posture; pc.other = other
      pc.spots = this.veg.flowerSpots; pc.trees = this.veg.bigTrees; pc.butterflies = this.ambient.butterflyPos; pc.night = this.nightK
      this.paapie.update(dt, Date.now() / 1000, pc); this.clover.update(dt, Date.now() / 1000, pc)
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

    // swimming: each arm stroke throws a little water ahead of you
    { const half = Math.floor(this.ctl.swimCycle * 2)
      if (this.ctl.swimming && this.ctl.speed > 0.35 && half !== this.strokeN) { const y = this.ctl.yaw, s = half & 1 ? 1 : -1; this.water.splash(this.ctl.pos.x + Math.sin(y) * 0.55 + Math.cos(y) * 0.25 * s, this.ctl.pos.z + Math.cos(y) * 0.55 - Math.sin(y) * 0.25 * s, 0.3) }
      this.strokeN = half }
    // shallow-water wading leaves ripples
    if (this.ctl.swimming) { const f = this.ctl.moving || this.ctl.speed > 0.3 ? 4 : 1.2; if (Math.floor(t * f) !== Math.floor((t - dt) * f)) this.water.ripple(this.ctl.pos.x, this.ctl.pos.z, f > 2 ? 0.9 : 0.5) }
    else if (this.ctl.inWater && this.ctl.moving && Math.floor(t * 3) !== Math.floor((t - dt) * 3)) this.water.ripple(this.ctl.pos.x, this.ctl.pos.z, 0.7)

    { // chase camera: swings in behind the car when you are not looking around, pulls back and widens with speed
      const inCar = this.ctl.inCar, ov = this.outer.me?.v as (Ride & { speed?: number; v?: number }) | undefined, veh: { yaw: number; speed: number; v: number } | null = inCar ? this.car : this.ctl.onBike ? this.bike : ov ? { yaw: ov.yaw, speed: ov.speed ?? 0, v: ov.v ?? 0 } : null
      this.camBoost += ((inCar ? 1 : ov ? this.outer.camBoost() : veh ? 0.35 : 0) - this.camBoost) * (1 - Math.exp(-dt * 2.2)); this.cam.boost = this.camBoost
      if (veh && performance.now() - this.lastLook > 1600) {
        const k = 1 - Math.exp(-dt * (0.9 + Math.min(1.6, veh.speed / 10)))
        this.cam.yaw += angDiff(this.cam.yaw, veh.yaw + (veh.v < -1 ? Math.PI : 0)) * k; this.cam.pitch += (0.24 - this.cam.pitch) * k * 0.7
      }
      // on foot with the stick: walking forward, the camera drifts round behind you (a little, and never while you look around)
      if (!veh && getSettings().autoCam && !inp.kb && inp.mag > 0.25 && inp.y > 0.35 && !this.ctl.seat && !this.ctl.flying && !this.cam.indoor && performance.now() - this.lastLook > 1500)
        this.cam.yaw += angDiff(this.cam.yaw, this.ctl.yaw) * (1 - Math.exp(-dt * 0.7 * inp.mag))
      const sprintK = this.ctl.seat || this.ctl.flying ? 0 : THREE.MathUtils.smoothstep(this.ctl.speed, JOG, SPRINT) // a sprint widens the view a touch, like the car
      const fovT = inCar ? Math.min(1, this.car.speed / 26) * 9 : ov === this.outer.moto ? Math.min(1, this.outer.moto.speed / 30) * 7 : sprintK * 4
      this.fovX += (fovT - this.fovX) * (1 - Math.exp(-dt * 3))
      if (Math.abs(this.camera.fov - (this.baseFov + this.fovX)) > 0.02) { this.camera.fov = this.baseFov + this.fovX; this.camera.updateProjectionMatrix() }
    }
    if (this.napping) {
      if (this.ctl.posture === 'lie' && !this.napped) { this.napped = true; windU.uPicnic.value.set((this.ctl.pos.x + this.paapie.pos.x) / 2, (this.ctl.pos.z + this.paapie.pos.z) / 2, 1) } // grass lies flat around you both
      else if (this.ctl.posture !== 'lie' && this.napped) { this.napping = false; if (!this.picnic.group.visible) windU.uPicnic.value.z = 0 }
    }
    this.cam.sky += ((this.napping && this.napped ? 1 : 0) - this.cam.sky) * (1 - Math.exp(-dt * 1.6))
    this.avatar.root.visible = this.cam.sky < 0.7 // seen from inside your own head: hide the body
    this.cam.indoor = (this.inHouse || this.boutique.inside || (!away && this.caves.k > 0.5)) && !this.ctl.flyW ? 1 : 0
    this.cam.jumping = this.ctl.air && !this.ctl.flying
    this.cam.under = this.ctl.dive > 0.4
    this.cam.swim = this.ctl.swimming && !this.ctl.seat
    this.cam.update(dt, this.ctl.pos, this.ctl.posture, this.avatar.height, this.ctl.flyW, this.ctl.seat || this.ctl.flying ? 0 : this.ctl.speed)
    if (!away) this.outer.camera(dt) // the helicopter's cockpit view, the observatory telescope
    if (this.shakeT > 0) { this.shakeT -= dt; const a = this.shakeT * 0.3; this.camera.position.x += (Math.random() - 0.5) * a; this.camera.position.y += (Math.random() - 0.5) * a; this.camera.position.z += (Math.random() - 0.5) * a }

    // sun + shadows follow the player
    this.sunFollow()
    this.contact()
    this.renderer.toneMappingExposure = this.atmo.exposure * (1 + 0.28 * this.caves.k) // eyes adjust to the dark of a cave

    if (!away) {
    this.adventure.scene?.update(dt, t, this.adventure)
    this.veg.update(this.ctl.pos, this.camera.position)
    this.water.update(t, dt)
    this.hollow.update(dt, t, this.ctl.pos, this.mp?.remote && this.mp.remote.status === 'online' ? this.mp.remote.pos : null, this.mySlot, (s) => this.mp?.onNote?.(s), (p) => this.ambient.spawnHeart(p))
    this.hollow.night = this.nightK
    }
    this.atmo.setShade(away ? 0 : this.hollow.k); this.atmo.setCave(away ? 0 : this.caves.k)
    if (away) this.ghost.setAuthority(false)
    else { const r = this.mp?.remote, other = r && r.live && r.here ? r.pos : null
      const auth = !other || this.mySlot === 0
      this.ghost.setAuthority(auth) // the same screen as Paapie's brain
      this.frost(dt)
      this.ghost.update(dt, this.ghostCtx(r && r.live ? r : null), this.camera.position)
      this.horror.update(dt, t, auth) }
    this.atmo.update(dt, this.camera.position)
    { // under the water: a blue-green haze closes in (the atmosphere sets the fog again each frame, so this only lasts while you are down there)
      const c = this.camera.position, wl = waterLevel(c.x, c.z), f = this.scene.fog as THREE.FogExp2
      this.ambient.setSubmerged(c.y < wl - 0.05)
      if (c.y < wl - 0.05) { const L = LAKES.find((q) => (c.x - q.x) ** 2 + (c.z - q.z) ** 2 < (q.r * 1.6) ** 2); f.color.set(L?.sea ? '#3fb3b4' : '#2f6f78'); f.density = L?.sea ? 0.045 : 0.09; this.scene.background = f.color }
      else if (this.scene.background !== HORIZON) this.scene.background = HORIZON
      // the air and the ground for the shaders: fog glow and height (neither under water, no height fog in a destination), sun strength, rain
      const sub = c.y < wl - 0.05, a = this.atmo
      FOG_FX.sun.x = SUN_DIR.x; FOG_FX.sun.y = SUN_DIR.y; FOG_FX.sun.z = SUN_DIR.z
      FOG_FX.scatter.x = sub ? 0 : a.scatter.r; FOG_FX.scatter.y = sub ? 0 : a.scatter.g; FOG_FX.scatter.z = sub ? 0 : a.scatter.b
      FOG_FX.height.x = a.fogHeight.x; FOG_FX.height.y = a.fogHeight.y; FOG_FX.height.z = sub || away ? 0 : a.fogHeight.z
      PBR.uSunK.value = a.sunK; PBR.uWet.value = a.wet
      this.shafts.update(c, t, away || sub || this.cam.indoor || this.caves.k > 0.3 ? 0 : a.beams, a.beamColor)
    }
    this.seasons(dt, away)
    { const st = getSettings(); this.events.update(dt, t, { cam: this.camera.position, me: this.ctl.pos, away, flying: this.ctl.flying, sky: st.sky, weather: this.travel.weather ?? this.outer.weather ?? st.weather }) }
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
    if (!away) this.outer.post(dt, t); else { this.regions.update(dt, t, this.ctl.pos, this.nightK, this.ctl.flying) } // the meadow's regions still unload once far behind
    if (this.ctl.seat || this.ctl.flying) this.acts.stopFishing()
    { // the dairy: one screen runs the farm (the same one as Paapie's brain), the other shows what it sends
      const r = this.mp?.remote; farmHub.authority = !(r && r.status === 'online') || this.mySlot === 0
      this.dairy.update(dt, { me: this.ctl.pos, yaw: this.ctl.yaw, cam: this.camera.position, night: this.nightK, rain: this.atmo.raining, away, free: !this.ctl.seat && !this.ctl.flying && !this.horror.on, pal: r && r.status === 'online' ? r.pos : null, shadows: this.sun.castShadow })
    }
    this.autoSky()
    this.audio.update(dt) // last: the ears are where the camera ended up
  }

  private sx = new THREE.Vector3(); private sy = new THREE.Vector3(); private sz = new THREE.Vector3(); private sc = new THREE.Vector3()
  /**
   * The sun's shadow box follows you, shifted toward where you look (more of the view gets shadows), and is snapped to
   * whole shadow-map texels in the light's own frame, so shadow edges hold still instead of crawling as you move.
   */
  private sunFollow() {
    const cam = this.sun.shadow.camera as THREE.OrthographicCamera, ext = cam.right, texel = (2 * ext) / this.sun.shadow.mapSize.x
    const c = this.sc.copy(this.ctl.pos); c.x += Math.sin(this.cam.camYaw) * ext * 0.35; c.z += Math.cos(this.cam.camYaw) * ext * 0.35
    const z = this.sz.copy(SUN_DIR).normalize(), x = this.sx.set(0, 1, 0).cross(z).normalize(), y = this.sy.copy(z).cross(x) // the shadow camera's axes (it looks along -SUN_DIR, up +Y)
    const px = Math.round(c.dot(x) / texel) * texel, py = Math.round(c.dot(y) / texel) * texel, pz = c.dot(z)
    c.copy(x).multiplyScalar(px).addScaledVector(y, py).addScaledVector(z, pz)
    this.sun.target.position.copy(c); this.sun.position.copy(c).addScaledVector(SUN_DIR, 70)
    this.sun.target.updateMatrixWorld()
    PBR.uShadowBox.value.set(c.x, c.z, ext, this.sun.castShadow ? 1 : 0) // the ground and grass fade their baked shadows out where these real ones are
  }

  private frustum = new THREE.Frustum(); private pv = new THREE.Matrix4(); private sph = new THREE.Sphere()
  /**
   * The water's mirror: picks the nearest pond, lake or river reach in view, draws the reflection for its level (every frame
   * or every other, at the quality step's resolution) and hands it to the water. Switching to water at another level fades
   * the old reflection out first; with none near, nothing is drawn at all.
   */
  private reflect(dt: number) {
    const f = this.fx, cam = this.camera.position
    let want: number | null = null
    if (f.refl > 0 && !this.travel.away && !this.cam.indoor && this.water.group.visible) {
      this.camera.updateMatrixWorld(); this.pv.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse); this.frustum.setFromProjectionMatrix(this.pv)
      let best = 200
      const test = (x: number, y: number, z: number, r: number) => {
        const d = Math.hypot(x - cam.x, y - cam.y, z - cam.z) - r
        if (d < best && cam.y > y + 0.05 && this.frustum.intersectsSphere(this.sph.set(this.tmp.set(x, y, z), r))) { best = d; want = y }
      }
      test(POND.x, pondLevel, POND.z, POND.r * 1.5)
      for (const L of LAKES) test(L.x, L.level, L.z, L.r * 2.4)
      for (let i = 0; i < RIVER.length; i += 3) { const [x, z] = RIVER[i], w = waterLevel(x, z); if (w > -1e5) test(x, w, z, RIVER_W * 4) }
    }
    const w = want as number | null, same = w !== null && Math.abs(w - this.reflY) < 0.2
    this.reflK += ((same ? 1 : 0) - this.reflK) * Math.min(1, dt * 5)
    if (w !== null && !same && this.reflK < 0.03) { this.reflY = w; this.reflN = 0 } // faded out: take up the new plane
    if (this.reflK < 0.01) { this.water.reflect(null, this.refl.matrix, 0, 0); return }
    if (this.reflN++ % f.every === 0) this.refl.render(this.renderer, this.scene, this.camera, this.reflY, f.refl, [this.water.group, this.shafts.mesh])
    this.water.reflect(this.refl.rt.texture, this.refl.matrix, this.reflY, this.reflK)
  }
  /** soft dark discs under you, your partner and Paapie: they ground the bodies, most of all when sun shadows are off */
  private blobs: THREE.Mesh[] = []
  private contact() {
    if (!this.blobs.length) {
      const cv = document.createElement('canvas'); cv.width = cv.height = 64
      const x = cv.getContext('2d')!, g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(0.6, 'rgba(0,0,0,0.22)'); g.addColorStop(1, 'rgba(0,0,0,0)')
      x.fillStyle = g; x.fillRect(0, 0, 64, 64)
      const tex = new THREE.CanvasTexture(cv), geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
      for (let i = 0; i < 3; i++) { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); m.renderOrder = 1; this.scene.add(m); this.blobs.push(m) }
    }
    const r = this.mp?.remote, away = this.travel.away, k = (this.sun.castShadow ? 0.55 : 1) * (1 - 0.6 * this.nightK)
    const put = (m: THREE.Mesh, p: THREE.Vector3 | null, size: number, show: boolean) => {
      m.visible = !!p && show; if (!p || !show) return
      const g = height(p.x, p.z), up = Math.max(0, p.y - g), fade = Math.max(0, 1 - up / 2.5)
      m.visible = fade > 0.02 && waterDepth(p.x, p.z) < 0.1; m.position.set(p.x, g + 0.03, p.z); m.scale.setScalar(size * (1 + up * 0.35))
      ;(m.material as THREE.MeshBasicMaterial).opacity = k * fade
    }
    const c = this.ctl
    put(this.blobs[0], c.pos, 0.95, this.avatar.root.visible && !c.inCar && !c.inBoat && !c.swimming)
    put(this.blobs[1], r ? r.pos : null, 0.95, !!r && r.rig.root.visible && !r.carSeat && !r.inBoat)
    put(this.blobs[2], away ? null : this.paapie.pos, 0.75, !away)
  }
  private strokeN = 0
  private moodBuf: number[] = []
  /** how each person reads to the wildlife: 0 low and still, 0.5 standing still, 1 walking, 2 running (see wildlife.ts Mood) */
  private moods() {
    const m = this.moodBuf, c = this.ctl, r = this.mp?.remote
    const mood = (speed: number, post: string, run: boolean) => speed > 3.4 || (run && speed > 2.6) ? 2 : speed > 0.35 ? 1 : post === 'crouch' || post === 'sit' || post === 'lie' ? 0 : 0.5
    m.length = 0; m.push(c.seat || c.flying ? 0.5 : mood(c.speed, c.posture, c.run > 0.6))
    if (r) m.push(mood(r.speed, r.posture ?? 'stand', false))
    return m
  }
  private seasonShown = ''
  /** the season eases in over a few seconds (plants, grass, ground and falling leaves); destinations keep their own look */
  private seasons(dt: number, away: boolean) {
    const now = seasonNow(getSettings().season), u = windU.uSeason.value, k = 1 - Math.exp(-dt * 0.8), off = away && !this.travel.info?.seasonal
    const tx = off ? 0 : now === 'autumn' ? 1 : 0, ty = off ? 0 : now === 'winter' ? 1 : 0, tz = off ? 0 : now === 'spring' ? 1 : 0
    u.x += (tx - u.x) * k; u.y += (ty - u.y) * k; u.z += (tz - u.z) * k
    if (now !== this.seasonShown) { this.seasonShown = now; this.ambient.setSeason(now) }
  }
  private cycleT = 0
  /** day cycle: the same wall-clock phase on both screens, so partners see the same sky without sending anything */
  private autoSky() {
    const s = getSettings(); if (!s.cycle || performance.now() - this.cycleT < 2000) return
    this.cycleT = performance.now()
    const sky = (['sunrise', 'day', 'day', 'sunset', 'night'] as const)[Math.floor(Date.now() / 120000) % 5] // dawn after every night
    if (sky !== s.sky) setSettings({ sky })
  }

  dispose() {
    this.disposed = true; cancelAnimationFrame(this.raf); this.audio?.dispose(); this.maze?.dispose(); this.maze = null
    this.ro.disconnect(); this.input.dispose(); document.removeEventListener('visibilitychange', this.vis); clearTimeout(this.lostT)
    this.canvas.removeEventListener('webglcontextlost', this.ctxLost); this.canvas.removeEventListener('webglcontextrestored', this.ctxBack)
    this.unsub(); this.picnic.dispose(); this.veil.remove(); this.crowd.dispose(); this.refl.dispose()
    this.mp?.dispose(); this.mp = null
    // shortcut: scene geometry and textures are left to the GC, not disposed; fine while the App mounts one Game for the page's life
    this.renderer.dispose()
  }
}
