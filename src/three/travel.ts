// The places round the meadow (src/three/realms), all on one big map (atlas.ts). Their land is always there; their meshes
// stream in like the outer regions (regions/index.ts) when you come near, so walking a pass, flying over or quick-travelling
// from the panel all arrive in the same world. `id` is the place you are standing in (0 = the meadow); the meadow's
// systems rest while you are in one. A chained or hand-holding partner who quick-travels takes you along.
import * as THREE from 'three'
import type { Game } from './game'
import { Regions, type RegionDef } from './regions'
import { PASS_W, PLACES, passCarve, passDist, placeAt, placeById, placeLand, type Place } from './atlas'
import { REALMS, type RealmInfo, type RealmScene, type RealmSpot } from './realms'
import type { RealmQuality } from './realms/types'
import { GROUND } from './realms/kit'
import { getProgress, update as updateProgress } from '../progress'
import { getSettings, seasonNow, type Weather } from '../settings'

export interface TravelView {
  /** 0 the meadow, else the place's id */
  id: number
  name: string
  loading: boolean
  /** the nearest sit/use spot in reach */
  spot: { i: number; kind: 'sit' | 'use'; label: string } | null
  /** where the partner is (-1 unknown / no partner), and its name */
  pal: number; palName: string
  finds: number; total: number
}
/** spot indices: home regions from 1000 (region * 100 + spot), the places round the meadow from 2000 */
const REGION_I = 1000, PLACE_I = 2000
/** `ruse` carries the spot index in x and where it is in z: a place's id (1..15, as the old destinations did) or 100 + a home region */
const REGION_Z = 100
export const findKey = (realm: RealmInfo, s: RealmSpot) => `${realm.key}:${s.key}`
/** the meadow's meshes rest once the camera is this far out (fog has long hidden them) */
const FAR_HOME = 700

/** a place as a streamed region: its spots in world coordinates, its scene built on its tile */
function placeDef(p: Place): RegionDef {
  const info = p.info
  return {
    key: info.key, name: info.name, x: p.x, z: p.z, loadR: 520, unloadR: 640,
    spots: info.spots.map((s) => ({ ...s, x: s.x + p.x, z: s.z + p.z })),
    load: async () => { const m = await info.load(); return { build: (q: RealmQuality) => onTile(p, m.build, q) } },
  }
}
/** build a place's scene where it stands on the big map */
function onTile(p: Place, build: (q: RealmQuality) => RealmScene, q: RealmQuality): RealmScene {
  GROUND.shape = (x, z, h) => passCarve(x + p.x, z + p.z, placeLand(p, x, z, h)) // the ground eases into the mountains and the pass is cut in
  let sc: RealmScene
  try { sc = build(q) } finally { GROUND.shape = null }
  const g = sc.group; g.position.set(p.x, 0, p.z); g.updateMatrixWorld(true)
  // trees that stood where the pass now runs through the rim would float over it: hide those
  const m = new THREE.Matrix4(), v = new THREE.Vector3(), gone = new THREE.Matrix4().makeScale(0, 0, 0)
  g.traverse((o) => {
    if (!(o instanceof THREE.InstancedMesh)) return
    let hit = false
    for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); v.setFromMatrixPosition(m).applyMatrix4(o.matrixWorld); if (passDist(v.x, v.z) < PASS_W + 5) { o.setMatrixAt(i, gone); hit = true } }
    if (hit) o.instanceMatrix.needsUpdate = true
  })
  const me = new THREE.Vector3(), at = new THREE.Vector3(p.x, 0, p.z)
  return {
    ...sc,
    solids: sc.solids.map((s) => ({ ...s, x: s.x + p.x, z: s.z + p.z })).filter((s) => passDist(s.x, s.z) > PASS_W + 1),
    canopies: sc.canopies?.map((c) => ({ ...c, x: c.x + p.x, z: c.z + p.z })),
    flowers: sc.flowers?.map((f) => f.clone().add(at)),
    update: sc.update ? (dt, t, w, night) => sc.update!(dt, t, me.set(w.x - p.x, w.y, w.z - p.z), night) : undefined, // the scene thinks in its own coordinates
  }
}

export class Travel {
  /** the place I am standing in (0 = the meadow) */
  id = 0
  info: RealmInfo | null = null
  private game: Game
  private regs: Regions | null = null
  private hidden: { o: THREE.Object3D; v: boolean }[] = []
  /** the meadow's meshes are resting (the camera is far out) */
  farHome = false
  /** where I was in the meadow when I quick-travelled out: home brings me back there */
  private back: { x: number; z: number; yaw: number } | null = null
  private zone: string | null = null; private zoneT = 0
  private palWas = 0
  constructor(game: Game) { this.game = game }

  /** the places' streamed scenes (made on first use: the solids and camera lists must exist by then) */
  get places(): Regions {
    const g = this.game
    return (this.regs ??= new Regions({
      scene: g.scene, solids: g.ctl.solids, trunks: g.cam.col.trunks, canopies: g.cam.col.canopies,
      quality: { mobile: g.quality.trees < 1, trees: g.quality.trees },
      say: (s) => g.ctl.ev.message?.(s), heart: (p) => g.spawnHeart(p),
    }, PLACES.map(placeDef)))
  }
  get away() { return this.id !== 0 }
  /** the scene of the place I am in, once it has arrived */
  get scene(): RealmScene | null { return this.info ? this.places.live.get(this.info.key)?.scene ?? null : null }
  get loading() { return !!this.info && !this.scene }
  /** the weather this place forces on your screen (snow in the peaks), else null = the shared sky */
  get weather(): Weather | null { const i = this.info; return i?.weather ?? i?.seasonWeather?.[seasonNow(getSettings().season)] ?? null }
  /** everyone is on the same map now: a partner is always drawn where they are */
  here(_rg: number | undefined) { return true }

  /** quick travel (the panel): to a place's arrival spot, or (0) back to where I left the meadow. `at` is a world spot to use instead. */
  go(id: number, at?: { x: number; z: number; yaw: number }, quiet = false): boolean {
    const g = this.game, c = g.ctl
    const p = id ? placeById(id) : null
    if (id && !p) return false
    if (g.horror.on) { if (!quiet) c.ev.message?.('Not tonight. Leave Nightfall first.'); return false }
    if (g.frozen > 0) return false
    if (id === this.id && !at) return true
    if (c.seat) { if (g.driving) g.car.v = 0; if (g.pedaling) g.bike.v = 0; c.leaveSeat() }
    if (g.holdingBall) g.ball.hide()
    g.picnic.clear() // a blanket stays where it was laid; a new one can go down anywhere
    if (!this.away) this.back = { x: c.pos.x, z: c.pos.z, yaw: c.yaw }
    const to = at ?? (p ? { x: p.x + p.info.spawn.x, z: p.z + p.info.spawn.z, yaw: p.info.spawn.yaw } : this.back ?? { x: 0, z: 0, yaw: 2.1 })
    g.teleport(to.x, to.z, to.yaw)
    this.settle(quiet)
    if (!p && !quiet) c.ev.message?.('Home again. The meadow kept your place.')
    g.mp?.sendNow()
    return true
  }

  /** which place I am in: the sky, the meadow's systems and the HUD follow it */
  private settle(quiet = false) {
    const g = this.game, c = g.ctl, p = placeAt(c.pos.x, c.pos.z), id = p?.id ?? 0
    if (id === this.id) return
    this.id = id; this.info = p?.info ?? null; this.zone = null; this.zoneT = 0
    g.applySky()
    if (!p) return
    if (!quiet) c.ev.message?.(`${p.info.name}. Take your time here.`)
    if (!getProgress().places.includes(p.info.name)) updateProgress((q) => { q.places.push(p.info.name); return q })
  }

  /** per frame: where I am, the places streaming in and out, their named areas, and the meadow resting when far away */
  update(dt: number, t: number) {
    const g = this.game, c = g.ctl
    this.settle()
    this.places.update(dt, t, c.pos, g.nightK, c.flying)
    const cam = g.camera.position, far = Math.max(Math.abs(cam.x), Math.abs(cam.z)) > FAR_HOME
    if (far !== this.farHome) {
      this.farHome = far
      if (far) { this.hidden = g.homeObjects().map((o) => ({ o, v: o.visible })); for (const h of this.hidden) h.o.visible = false }
      else { for (const h of this.hidden) h.o.visible = h.v; this.hidden = [] }
    }
    this.follow()
    const info = this.info, p = info && placeById(info.id)
    if (!p || (this.zoneT -= dt) > 0) return
    this.zoneT = 0.5
    const z = c.flying ? null : info.zones.find((q) => Math.hypot(c.pos.x - p.x - q.x, c.pos.z - p.z - q.z) < q.r) ?? null
    if ((z?.name ?? null) !== this.zone) { this.zone = z?.name ?? null; if (z) { c.ev.message?.(z.note); if (!getProgress().places.includes(z.name)) updateProgress((q) => { q.places.push(z.name); return q }) } }
  }

  /** a chained or hand-holding partner who quick-travels somewhere takes you along (walking a pass together needs nothing) */
  private follow() {
    const g = this.game, r = g.mp?.remote, c = g.ctl
    if (!r?.live) { this.palWas = -1; return }
    const rg = placeAt(r.pos.x, r.pos.z)?.id ?? 0
    if (rg === this.palWas) return
    const was = this.palWas; this.palWas = rg
    if (was < 0 || rg === this.id || !(g.tether.on || g.adventure.holding) || Math.hypot(r.pos.x - c.pos.x, r.pos.z - c.pos.z) < 60) return
    if (c.seat) c.leaveSeat()
    g.teleport(r.pos.x + 1.2, r.pos.z, c.yaw); this.settle(true)
    c.ev.message?.(`${g.mp!.name} brought you along.`)
  }

  private spotAt(i: number): { regs: Regions; ri: number; si: number; s: RealmSpot } | null {
    const regs = i >= PLACE_I ? this.places : i >= REGION_I ? this.game.regions : null; if (!regs) return null
    const k = i - (i >= PLACE_I ? PLACE_I : REGION_I), ri = Math.floor(k / 100), si = k % 100, s = regs.defs[ri]?.spots[si]
    return s ? { regs, ri, si, s } : null
  }
  /** the nearest spot to sit or use, within its reach */
  near(): number {
    const c = this.game.ctl
    if (c.flying) return -1
    if (this.away) { const n = this.places.near(c.pos); return n ? PLACE_I + n[0] * 100 + n[1] : -1 }
    if (c.seat) return -1
    const n = this.game.regions.near(c.pos); return n ? REGION_I + n[0] * 100 + n[1] : -1
  }
  /** the chip was pressed: sit down, or use the thing (and tell the partner's screen to play it too) */
  use(i: number) {
    const g = this.game, a = this.spotAt(i); if (!a) return
    const { s } = a
    if (s.kind === 'sit') {
      const side = g.mySlot ? 0.4 : -0.4, yaw = s.yaw ?? 0, cx = Math.cos(yaw), sx = -Math.sin(yaw)
      g.ctl.sitAt(s.x + cx * side, s.z + sx * side, yaw, 600); g.mp?.sendNow(); return
    }
    const line = a.regs.act(a.ri, a.si, 'me'); if (line) g.ctl.ev.message?.(line)
    if (s.mug) g.giveMug('me')
    g.mp?.emit('ruse', { x: a.si, z: a.regs === this.places ? PLACES[a.ri].id : REGION_Z + a.ri })
  }
  /** my partner used a spot: play it here too if it is loaded on this screen */
  remoteUse(si: number, z: number, who: string) {
    const regs = z >= REGION_Z ? this.game.regions : this.places, ri = z >= REGION_Z ? z - REGION_Z : PLACES.findIndex((p) => p.id === z)
    const s = regs.defs[ri]?.spots[si]; if (!s || s.kind !== 'use') return
    if (regs.act(ri, si, 'pal') === null) return // not loaded here
    if (s.mug) this.game.giveMug('pal')
    this.game.mp?.onNote?.(`${who}: ${s.label}`)
  }

  view(): TravelView {
    const i = this.near(), r = this.game.mp?.remote, info = this.info, s = this.spotAt(i)?.s ?? null
    const done = getProgress().finds, all = info ? info.spots.filter((q) => q.kind === 'find') : []
    return {
      id: this.id, name: info?.name ?? 'Home meadow', loading: this.loading,
      spot: s && s.kind !== 'find' ? { i, kind: s.kind, label: s.label } : null,
      pal: r?.live ? placeAt(r.pos.x, r.pos.z)?.id ?? 0 : -1, palName: this.game.mp?.name ?? '',
      finds: info ? all.filter((q) => done.includes(findKey(info, q))).length : 0, total: all.length,
    }
  }
  /** the travel cards */
  static list() { return REALMS.map((r) => ({ id: r.id, name: r.name, blurb: r.blurb, finds: r.spots.filter((s) => s.kind === 'find').length })) }
  reset() { if (this.away) this.go(0, { x: 0, z: 0, yaw: 2.1 }, true); this.palWas = 0; this.regs?.clear() }
}
