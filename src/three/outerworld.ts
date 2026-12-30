// The outer ring at play: streams the regions in and out, runs every vehicle beyond the car and the tandem, draws the
// helipads, and gives the HUD what it needs (vehicle chips, the helicopter's cockpit view, the observatory telescope).
// game.ts owns one of these and calls it from step(); everything here is home-only (nothing runs while in a destination).
import * as THREE from 'three'
import type { Game } from './game'
import { Regions } from './regions'
import { REGION_DEFS } from './regions/defs'
import { Fleet, type Timed } from './vehicles/fleet'
import { VK, type DriveIn, type Seated, type Vehicle } from './vehicles/vehicle'
import { Heli } from './vehicles/heli'
import { Jeep } from './vehicles/jeep'
import { Tractor } from './vehicles/tractor'
import { Motorboat } from './vehicles/motorboat'
import { Motorcycle } from './vehicles/motorcycle'
import { GARAGE_BIKE, GARAGE_PUMP } from './garage'
import { getShop } from '../shop'
import { Train } from './train'
import { Balloon } from './balloon'
import { FARM_HELIPAD, TRACTOR_SPOT } from './regions/farm'
import { MERE_HELIPAD, MERE_SPOTS, MOTORBOAT_SPOT, TREEHOUSE_FLOOR } from './regions/mere'
import { FROST_HELIPAD, JEEP_SPOT, TELESCOPE } from './regions/frost'
import { COVE_HELIPAD } from './regions/cove'
import { height, landHeight, pathDist, roadDist, slope, waterDepth, walkDist } from './terrain'
import { inKeepClear } from './landmarks'
import { inRidge } from './ridge'
import { ZONES } from './village'
import { REGIONS, TARN, snowK } from './outer'
import { getSettings } from '../settings'
ZONES.push(...REGIONS) // entering a region says its name once and writes it in the journal
import { sound } from '../audio/sound'
import { getProgress, remember, update as updateProgress } from '../progress'
import { FARM_SPOTS } from './regions/farm'
import { FROST_SPOTS } from './regions/frost'
import { COVE_SPOTS } from './regions/cove'
/** the Grand Tour's four viewpoints: each region's best seat (key, name, x, z) */
const spotAt = (list: { key: string; x: number; z: number }[], k: string) => list.find((s) => s.key === k)!
const TOUR: [string, string, number, number][] = ([['farm', 'Hayfield windmills', FARM_SPOTS, 'farm-millbench'], ['mere', 'Long Mere jetty', MERE_SPOTS, 'mere-jetty-a'], ['frost', 'Frostcrown', FROST_SPOTS, 'valley-bench'], ['cove', 'Palm Cove pier', COVE_SPOTS, 'pier']] as const).map(([k, n, l, s]) => { const p = spotAt(l as unknown as { key: string; x: number; z: number }[], s); return [k, n, p.x, p.z] })
import type { Solid } from './vegetation'

export interface VehView {
  /** a vehicle in reach you are not in: its name, and whether your partner is aboard */
  near: { name: string; kind: number; pal: boolean; driver: boolean; note: string } | null
  /** the vehicle you sit in */
  on: { name: string; kind: number; driver: boolean; canLeave: boolean; hint: string; cockpit: boolean; speed: number } | null
}

/** a flat, open spot for the meadow's helipad, found once from the plants actually placed (the same on every device) */
function findPad(solids: Solid[]) {
  let best = { x: 30, z: 40, s: 1e9 }
  for (let r = 34; r <= 120; r += 4) for (let a = 0; a < Math.PI * 2; a += 0.11) {
    const x = Math.cos(a) * r, z = Math.sin(a) * r
    if (waterDepth(x, z) > 0 || inKeepClear(x, z) || pathDist(x, z) < 7 || roadDist(x, z) < 8 || walkDist(x, z) < 6 || inRidge(x, z)) continue
    let sl = 0, ok = true
    for (let k = 0; k < 9 && ok; k++) { const px = x + Math.cos(k * 0.7) * (k ? 7 : 0), pz = z + Math.sin(k * 0.7) * (k ? 7 : 0); sl += slope(px, pz); if (waterDepth(px, pz) > 0) ok = false }
    if (!ok || solids.some((s) => (s.x - x) ** 2 + (s.z - z) ** 2 < (s.r + 10) ** 2)) continue
    const sc = sl + r * 0.004
    if (sc < best.s) best = { x, z, s: sc }
  }
  return { x: best.x, z: best.z, yaw: Math.atan2(-best.x, -best.z) }
}

function padTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d')!
  x.fillStyle = '#5d625f'; x.beginPath(); x.arc(128, 128, 126, 0, 7); x.fill()
  x.strokeStyle = '#f4ecd8'; x.lineWidth = 9; x.beginPath(); x.arc(128, 128, 104, 0, 7); x.stroke()
  x.fillStyle = '#f4ecd8'; x.fillRect(84, 66, 22, 124); x.fillRect(150, 66, 22, 124); x.fillRect(84, 117, 88, 22)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t
}

export class OuterWorld {
  readonly regions: Regions
  readonly fleet: Fleet
  readonly heli = new Heli()
  readonly jeep = new Jeep()
  readonly tractor = new Tractor()
  readonly motorboat = new Motorboat()
  /** the Royal Enfield Classic 350 from the garage (bought with petals, ui/Garage.tsx) */
  readonly moto: Motorcycle
  readonly train = new Train()
  readonly balloon = new Balloon()
  readonly group = new THREE.Group()
  readonly pads: { x: number; z: number; yaw: number; name: string }[] = []
  /** first-person view from the helicopter's seat (V) */
  cockpit = false
  /** seconds left looking through the observatory telescope */
  private scope = 0
  private game: Game
  private padLights: THREE.Mesh[] = []
  private tmp = new THREE.Vector3(); private tmp2 = new THREE.Vector3()
  private refuseT = 0
  private trainAt: string | null = null; private tourT = 0; private pumpSaid = false
  /** a weather the place you stand in has on your own screen (snow high on Frostcrown when the shared sky is clear or rainy), else null */
  weather: 'snow' | null = null
  /** the Grand Tour: each region's viewpoint, visited together (or alone when nobody else is here) */
  private tour(dt: number) {
    const g = this.game; if ((this.tourT -= dt) > 0) return; this.tourT = 0.5
    const r = g.mp?.remote, pal = r?.live && r.here ? r.pos : null, me = g.ctl.pos
    for (const [key, name, x, z] of TOUR) {
      const k = `tour:${key}`; if (getProgress().finds.includes(k)) continue
      if (Math.hypot(me.x - x, me.z - z) > 5 || (pal && Math.hypot(pal.x - x, pal.z - z) > 6)) continue
      updateProgress((p) => { p.finds.push(k); return p })
      const left = TOUR.filter(([q]) => !getProgress().finds.includes(`tour:${q}`)).length
      g.ctl.ev.message?.(left ? `The ${name} view, ${pal ? 'together' : 'all yours'}. ${left} more corner${left > 1 ? 's' : ''} of the world to see.` : 'All four corners of the world, seen. What a tour.')
      remember(pal ? `The view from ${name}, with ${g.mp!.name}.` : `The view from ${name}.`)
      g.spawnHeart(me.clone().setY(me.y + 1.8))
    }
  }

  constructor(game: Game) {
    this.game = game
    const g = game
    this.moto = new Motorcycle({ lamp: g.quality.trees >= 1 }) // a real beam only where a light per pixel is affordable
    this.regions = new Regions({
      scene: g.scene, solids: g.ctl.solids, trunks: g.cam.col.trunks, canopies: g.cam.col.canopies,
      quality: { mobile: g.quality.trees < 1, trees: g.quality.trees },
      say: (s) => g.ctl.ev.message?.(s), heart: (p) => g.spawnHeart(p),
      used: (k) => { if (k === 'telescope') this.lookTelescope(); else if (k === 'mere-ladder') this.ladder() },
    }, REGION_DEFS)
    g.ctl.ice = (x, z) => (x - TARN.x) ** 2 + (z - TARN.z) ** 2 < (TARN.r * 1.02) ** 2 // Glass Tarn: you skate
    const meadow = findPad(g.ctl.solids)
    this.pads.push({ ...meadow, name: 'Meadow helipad' }, { ...FROST_HELIPAD, name: 'Frostcrown helipad' }, { ...COVE_HELIPAD, name: 'Palm Cove helipad' }, { ...FARM_HELIPAD, name: 'Hayfield helipad' }, { ...MERE_HELIPAD, name: 'Long Mere helipad' })
    this.heli.home = meadow; this.jeep.home = JEEP_SPOT; this.tractor.home = TRACTOR_SPOT; this.motorboat.home = MOTORBOAT_SPOT; this.moto.home = GARAGE_BIKE
    this.moto.setLook(getShop().mlook)
    this.moto.onSay = (s) => g.ctl.ev.message?.(s); this.moto.onSplash = (x, z, s) => g.splash(x, z, s)
    const driven: Vehicle[] = [this.heli, this.jeep, this.tractor, this.motorboat, this.moto]
    for (const v of driven) { v.bake(); v.solids = g.ctl.solids; v.goHome(); v.onBump = (s) => sound.thump(s * 0.7, v.group.position, true) }
    this.heli.onRefuse = (s: string) => { if (this.refuseT <= 0) { this.refuseT = 4; g.ctl.ev.message?.(s) } }
    this.motorboat.onWake = (x: number, z: number, s: number) => g.ripple(x, z, s)
    this.motorboat.onSplash = (x: number, z: number, s: number) => g.splash(x, z, s)
    this.fleet = new Fleet(driven, [this.train as Timed, this.balloon as Timed])
    g.ctl.solids.push(...this.train.stationSolids); g.cam.col.trunks.push(...this.train.stationSolids) // shelters, lamps and signs on the platforms
    // helipads: a painted disc that follows the ground, and four little lights
    const tex = padTexture(), mat = new THREE.MeshLambertMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), lamp = new THREE.MeshBasicMaterial({ color: '#ffd27a' })
    for (const p of this.pads) {
      if (p.name.startsWith('Frostcrown') || p.name.startsWith('Palm')) continue // those scenes paint their own pads
      const geo = new THREE.CircleGeometry(5.2, 36).rotateX(-Math.PI / 2).rotateY(p.yaw), pos = geo.attributes.position as THREE.BufferAttribute
      for (let i = 0; i < pos.count; i++) pos.setY(i, height(p.x + pos.getX(i), p.z + pos.getZ(i)) + 0.05)
      geo.translate(p.x, 0, p.z); geo.computeVertexNormals()
      const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; this.group.add(m)
      for (let k = 0; k < 4; k++) { const a = p.yaw + Math.PI / 4 + (k * Math.PI) / 2, lx = p.x + Math.sin(a) * 5.5, lz = p.z + Math.cos(a) * 5.5, l = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), lamp); l.position.set(lx, height(lx, lz) + 0.15, lz); this.group.add(l); this.padLights.push(l) }
    }
    g.scene.add(this.group, ...this.fleet.groups)
  }

  /** what to hide while away in a destination */
  get objects(): THREE.Object3D[] { return [this.group, ...this.fleet.groups] }
  /** the vehicle and seat I am in, if it is one of these */
  get me(): { v: Seated; slot: number } | null { const v = this.game.ctl.inVehicle, s = this.game.ctl.seat; return v && s && this.fleet.all.includes(v) ? { v, slot: s.slot } : null }
  /** am I flying the helicopter */
  get piloting() { const m = this.me; return !!m && m.v === this.heli && m.slot === 0 }

  /** per frame, before the player is placed (vehicles move first, so riders sit on this frame's vehicle) */
  pre(dt: number, inp: { x: number; y: number; lift: number; run: boolean }) {
    const g = this.game, r = g.mp?.remote
    this.refuseT -= dt
    const peer = { seat: r?.vehSeat ?? null, live: !!r?.live }
    const I = g.input, drive: DriveIn = { x: inp.x, y: inp.y, lift: inp.lift, boost: inp.run, gas: Math.max(I.pedal.gas, I.pad.gas), brk: Math.max(I.pedal.brake, I.pad.brake) }
    { const m = this.moto, c = g.ctl // who sits on the motorcycle (or is swinging a leg over): with nobody it goes onto its stand
      m.riders = (this.me?.v === m || (c.cur?.k === 'mount' && c.cur.ride === m) ? 1 : 0) + (peer.live && peer.seat?.kind === m.kind ? 1 : 0); m.night = g.nightK
      if (this.me?.v === m && this.me.slot === 0) m.setLook(getShop().mlook) } // ridden by me: painted my way (it carries my look to the partner)
    const said = this.fleet.update(dt, Date.now() / 1000, this.me, drive, peer, g.mySlot)
    if (said && this.me?.slot === 0) { // both took the controls at once: the one who yields slides over to the next seat
      const m = this.me; if (m.v.slots > 1 && g.ctl.seat) { g.ctl.seat.slot = 1; g.ctl.ev.message?.(`${g.mp?.name ?? 'They'} got to the controls first. Ride along!`) } else { g.ctl.leaveSeat(); g.ctl.ev.message?.(said) }
      g.mp?.sendNow()
    }
    g.input.flying = g.ctl.flying || this.piloting // Space and C climb and descend at the controls
  }
  /** per frame, after the player: regions, engine sounds */
  post(dt: number, t: number) {
    const g = this.game
    this.regions.update(dt, t, g.ctl.pos, g.nightK, g.ctl.flying || !!this.me && this.me.v === this.heli)
    for (const l of this.padLights) l.visible = g.nightK > 0.3 || this.heli.aux > 0.1
    for (const v of this.fleet.driven) v.group.visible = this.me?.v === v || v.group.position.distanceToSquared(g.camera.position) < 320 * 320 // parked far away: not drawn
    { const st = this.train.stoppedAt()?.key ?? null // the whistle as it pulls out of each station
      if (this.trainAt && !st) sound.toot(this.me?.v === this.train ? null : this.train.locoAt(this.tmp))
      this.trainAt = st }
    this.tour(dt)
    { const m = this.moto, me = this.me // the forecourt pump fills the tank when you stop beside it
      const at = me?.v === m && me.slot === 0 && Math.abs(m.v) < 0.5 && Math.hypot(m.x - GARAGE_PUMP.x, m.z - GARAGE_PUMP.z) < 3.2
      if (at && m.fuel < 0.97) { m.refuel(); if (!this.pumpSaid) g.ctl.ev.message?.('The old pump ticks round. A full tank, and the smell of petrol.') }
      this.pumpSaid = at }
    { const p = g.ctl.pos, w = p.x > 150 && p.z < -150 && snowK(p.x, p.z, p.y) > 0.5 && ['clear', 'rain'].includes(getSettings().weather) ? 'snow' as const : null
      if (w !== this.weather) { this.weather = w; g.applySky() } }
    // engine, surf and wind sounds live in src/audio/world.ts (each from where it really is)
  }

  /** the chase camera's pull-back for the vehicle I am in (0 = on foot) */
  camBoost() { const m = this.me; if (!m) return 0; return m.v === this.heli ? 1 : m.v === this.train || m.v === this.balloon || m.v === this.tractor ? 0.55 : m.v === this.moto ? 0.6 : 0.85 }
  /** after the orbit camera: the cockpit view or the telescope take over the camera */
  camera(dt: number) {
    const g = this.game, cam = g.camera
    if (this.scope > 0) {
      this.scope -= dt
      const p = this.tmp.set(TELESCOPE.x, height(TELESCOPE.x, TELESCOPE.z) + 1.55, TELESCOPE.z), yaw = TELESCOPE.yaw + Math.sin(this.scope * 0.15) * 0.35
      cam.position.copy(p); cam.lookAt(this.tmp2.set(p.x + Math.sin(yaw) * 10, p.y + 9, p.z + Math.cos(yaw) * 10))
      if (cam.fov !== 14) { cam.fov = 14; cam.updateProjectionMatrix() }
      if (this.scope <= 0) { cam.fov = 58; cam.updateProjectionMatrix(); g.ctl.ev.message?.('You step back from the eyepiece. The sky looks bigger now.') }
      return
    }
    const m = this.me
    if (this.cockpit && m && m.v === this.heli) {
      const eye = this.heli.cockpit(m.slot, this.tmp); if (!eye) return
      g.avatar.root.visible = false // seen from your own seat: no head in the way
      const yaw = g.cam.camYaw, pitch = g.cam.camPitch * 0.6 - 0.12
      cam.position.copy(eye); cam.lookAt(this.tmp2.set(eye.x + Math.sin(yaw) * Math.cos(pitch) * 10, eye.y - Math.sin(pitch) * 10, eye.z + Math.cos(yaw) * Math.cos(pitch) * 10))
    }
  }
  get scoping() { return this.scope > 0 }
  lookTelescope() {
    const g = this.game; this.scope = 14
    if (g.nightK < 0.5) g.ctl.ev.message?.('Even by day you can see the pale moon and the far peaks. At night the stars crowd in.')
    else g.ctl.ev.message?.('Rings of stars, a soft smudge of galaxy, the moon\'s craters close enough to count.')
  }
  /** the treehouse ladder at Long Mere: up onto the floor, or back down */
  private ladder() {
    const g = this.game, c = g.ctl, T = TREEHOUSE_FLOOR
    if (c.pos.y > landHeight(c.pos.x, c.pos.z) + 2) { const s = MERE_SPOTS.find((q) => q.key === 'mere-ladder')!; g.teleport(s.x + Math.sin(T.yaw + Math.PI) * 0.6, s.z + Math.cos(T.yaw + Math.PI) * 0.6, T.yaw); c.ev.message?.('Down the ladder, rung by rung.') }
    else { g.teleport(T.x, T.z, T.yaw); c.ev.message?.('Up in the treehouse. The whole mere from here.') }
    g.mp?.sendNow()
  }
  /** V: the helicopter's first-person view on and off */
  toggleCockpit() { if (this.me?.v === this.heli) { this.cockpit = !this.cockpit; return true } return false }

  /** the HUD's vehicle chips */
  view(): VehView {
    const g = this.game, c = g.ctl, r = g.mp?.remote, peer = { seat: r?.vehSeat ?? null, live: !!r?.live }, m = this.me
    if (m) {
      const v = m.v, drv = m.slot === 0 && this.fleet.isDriven(v), pal = g.mp?.name ?? 'your person'
      const hint = v === this.heli ? (drv ? 'W/S forward · A/D turn · Space up · C down · Shift fast · V cockpit' : `${pal} is flying. Enjoy the view.`)
        : v === this.moto ? (drv ? 'W throttle · S brake · A/D lean · Shift full throttle · Space rear brake · L light · Z/X indicators · H horn' : `${pal} is riding. Hold on.`)
        : v === this.train ? this.trainHint() : v === this.balloon ? this.balloonHint()
        : drv ? 'W/S drive · A/D steer · Shift faster' : `${pal} is driving. Sit back.`
      return { near: null, on: { name: v.name, kind: v.kind, driver: drv, canLeave: v.canLeave(m.slot), hint, cockpit: this.cockpit && v === this.heli, speed: Math.round((v as Vehicle).speed * 3.6 || 0) } }
    }
    if (c.seat || c.flying) return { near: null, on: null }
    const n = this.fleet.nearest(c.pos.x, c.pos.z, 3.2)
    if (!n) return { near: null, on: null }
    const slot = this.fleet.seatFor(n.v, peer)
    const note = n.v === this.train ? (this.train.stoppedAt() ? '' : 'Wait for it to stop.') : n.v === this.balloon ? (this.balloon.grounded ? '' : 'It is up in the sky.')
      : n.v === this.moto && slot === 0 && !getShop().moto ? 'Classic 350 · for sale at the garage' : ''
    return { near: { name: n.v.name, kind: n.v.kind, pal: peer.live && peer.seat?.kind === n.v.kind, driver: slot === 0 && this.fleet.isDriven(n.v), note }, on: null }
  }
  private trainHint() { const s = this.train.stoppedAt(); if (s) return `${s.name}. Departing in ${Math.max(0, Math.ceil(this.train.departsIn()))} s.`; const n = this.train.nextStop(); return `Next stop: ${n.name}, in ${Math.ceil(n.inSec)} s.` }
  private balloonHint() { return this.balloon.grounded ? `Lifting off in ${Math.ceil(this.balloon.boardsIn())} s.` : `Landing in ${Math.ceil(this.balloon.landsIn())} s. Look down!` }
  /** the "Get in" chip */
  board() {
    const g = this.game, c = g.ctl, r = g.mp?.remote, n = this.fleet.nearest(c.pos.x, c.pos.z, 3.2); if (!n) return
    if (n.v === this.train && !this.train.stoppedAt()) { c.ev.message?.('Wait for the train to stop at a station.'); return }
    if (n.v === this.balloon && !this.balloon.grounded) return
    const slot = this.fleet.seatFor(n.v, { seat: r?.vehSeat ?? null, live: !!r?.live }); if (slot < 0) { c.ev.message?.('No seat left.'); return }
    if (n.v === this.moto && slot === 0 && !getShop().moto) { c.ev.message?.('This one is still in the showroom. Buy it at the garage, or ride pillion when your person takes theirs out.'); return }
    this.cockpit = false
    c.boardVehicle(n.v, slot); g.mp?.sendNow()
  }
  leave() { const g = this.game; g.ctl.leaveSeat(); g.mp?.sendNow() }
  /** back to the start (home screen, a fresh visit) */
  reset() { this.fleet.reset(); this.regions.clear(); this.cockpit = false; this.scope = 0 }
  static readonly VK = VK
}
