// Travel between the home meadow and the destinations (src/three/realms). Only one place is ever loaded besides the meadow
// itself: going somewhere swaps the land functions (terrain.ts REALM), hides the meadow's meshes, fetches the destination's
// scene chunk and builds it; leaving disposes it. Where you are rides in the state message as `rg`, so the partner's body is
// only drawn when you are both in the same place, and a chained or hand-holding partner comes along.
import * as THREE from 'three'
import type { Game } from './game'
import { REALM } from './terrain'
import { REALMS, realmById, type RealmInfo, type RealmScene, type RealmSpot } from './realms'
import { disposeGroup, glow } from './realms/kit'
import { getProgress, update as updateProgress } from '../progress'
import { getSettings, seasonNow, type Weather } from '../settings'
import type { CamColliders } from './camera'
import type { Solid } from './vegetation'

export interface TravelView {
  /** 0 home, else the destination's id */
  id: number
  name: string
  loading: boolean
  /** the nearest sit/use spot in reach */
  spot: { i: number; kind: 'sit' | 'use'; label: string } | null
  /** where the partner is (-1 unknown / no partner), and its name */
  pal: number; palName: string
  finds: number; total: number
}
/** the journal key of a discovery */
/** spot indices at or above this are the home regions' spots (region * 100 + spot) */
const REGION_I = 1000
export const findKey = (realm: RealmInfo, s: RealmSpot) => `${realm.key}:${s.key}`

export class Travel {
  id = 0
  info: RealmInfo | null = null
  scene: RealmScene | null = null
  loading = false
  private game: Game
  private hidden: { o: THREE.Object3D; v: boolean }[] = []
  private homeSolids: Solid[] = []
  private homeCam: CamColliders | null = null
  /** where you left the meadow: you come back there */
  private back: { x: number; z: number; yaw: number } | null = null
  private sparkles: (THREE.Sprite | null)[] = []
  private zone: string | null = null; private zoneT = 0
  private seq = 0
  private palWas = 0
  constructor(game: Game) { this.game = game }

  get away() { return this.id !== 0 }
  /** the weather this place forces on your screen (snow in the peaks), else null = the shared sky */
  get weather(): Weather | null { const i = this.info; return i?.weather ?? i?.seasonWeather?.[seasonNow(getSettings().season)] ?? null }
  /** is a body at destination `rg` in the same place as me? */
  here(rg: number | undefined) { return (rg ?? 0) === this.id }

  /** go to a destination (0 = home). `at` is where to arrive (a restored save), else its spawn or where you left the meadow. */
  go(id: number, at?: { x: number; z: number; yaw: number }, quiet = false): boolean {
    const g = this.game, c = g.ctl, say = (s: string) => { if (!quiet) c.ev.message?.(s) }
    if (id === this.id) { if (at) g.teleport(at.x, at.z, at.yaw); return true }
    const info = id ? realmById(id) : null
    if (id && !info) return false
    if (g.horror.on) { say('Not tonight. Leave Nightfall first.'); return false }
    if (g.frozen > 0) return false
    if (c.seat) { if (g.driving) g.car.v = 0; if (g.pedaling) g.bike.v = 0; c.leaveSeat() }
    if (g.holdingBall) g.ball.hide()
    g.picnic.clear() // a blanket stays where it was laid; a new one can go down anywhere
    if (!this.away) this.back = { x: c.pos.x, z: c.pos.z, yaw: c.yaw } // leaving the meadow: remember where
    this.unload()
    if (id) g.regions.clear() // the outer regions are home's: dropped while away, streamed back on return
    this.id = id; this.info = info; this.zone = null; this.zoneT = 0
    { const r = g.mp?.remote; if (r && !r.live && g.tether.on) r.setRealm(id) } // a chained partner who is away comes along
    if (!info) { // home
      REALM.land = null
      for (const h of this.hidden) h.o.visible = h.v
      this.hidden = []
      c.solids = this.homeSolids; if (this.homeCam) g.cam.col = this.homeCam
      const b = at ?? this.back ?? { x: 0, z: 0, yaw: 2.1 }
      g.teleport(b.x, b.z, b.yaw); g.applySky()
      say('Home again. The meadow kept your place.')
    } else {
      if (!this.hidden.length) {
        this.homeSolids = c.solids; this.homeCam = g.cam.col
        this.hidden = g.homeObjects().map((o) => ({ o, v: o.visible })); for (const h of this.hidden) h.o.visible = false
      }
      REALM.land = info
      c.solids = []; g.cam.col = { canopies: [], trunks: [] }
      const s = at ?? info.spawn; g.teleport(s.x, s.z, s.yaw); g.applySky()
      say(`${info.name}. Take your time here.`)
      if (!getProgress().places.includes(info.name)) updateProgress((p) => { p.places.push(info.name); return p })
      this.load(info)
    }
    g.mp?.sendNow()
    return true
  }

  private load(info: RealmInfo) {
    const g = this.game, my = ++this.seq; this.loading = true
    info.load().then((m) => {
      if (my !== this.seq || this.info !== info) return // left again before it arrived
      const sc = m.build({ mobile: g.quality.trees < 1, trees: g.quality.trees })
      this.scene = sc; g.scene.add(sc.group)
      g.ctl.solids = sc.solids; g.cam.col = { canopies: sc.canopies ?? [], trunks: sc.solids }
      const done = getProgress().finds
      this.sparkles = info.spots.map((s) => {
        if (s.kind !== 'find' || done.includes(findKey(info, s))) return null
        const sp = glow('#fff1b8', 0.9, 0.85); sp.position.set(s.x, info.height(s.x, s.z) + 1.2, s.z); sc.group.add(sp); return sp
      })
    }).catch((e) => { console.warn('destination failed to load', e); if (my === this.seq) g.ctl.ev.message?.('That place would not load. Try again in a moment.') })
      .finally(() => { if (my === this.seq) this.loading = false })
  }
  private unload() {
    this.seq++; this.loading = false
    const sc = this.scene; if (!sc) return
    this.game.scene.remove(sc.group); disposeGroup(sc.group); this.scene = null; this.sparkles = []
  }

  /** per frame while away: the scene's own life, sparkles, discoveries and named areas */
  update(dt: number, t: number) {
    const g = this.game, info = this.info, c = g.ctl
    this.follow()
    if (!info) return
    const sc = this.scene; sc?.update?.(dt, (Date.now() / 1000) % 3600, c.pos, g.nightK) // the wall clock, so both screens' wheels and waterfalls agree
    for (let i = 0; i < this.sparkles.length; i++) {
      const sp = this.sparkles[i]; if (!sp) continue
      const s = info.spots[i]
      sp.position.y = info.height(s.x, s.z) + 1.2 + Math.sin(t * 2 + i) * 0.15; sp.material.opacity = 0.6 + 0.3 * Math.sin(t * 3 + i * 2)
      if (!c.flying && Math.hypot(c.pos.x - s.x, c.pos.z - s.z) < s.r) this.discover(i)
    }
    if ((this.zoneT -= dt) <= 0) {
      this.zoneT = 0.5
      const z = c.flying ? null : info.zones.find((q) => Math.hypot(c.pos.x - q.x, c.pos.z - q.z) < q.r) ?? null
      if ((z?.name ?? null) !== this.zone) { this.zone = z?.name ?? null; if (z) { c.ev.message?.(z.note); if (!getProgress().places.includes(z.name)) updateProgress((p) => { p.places.push(z.name); return p }) } }
    }
  }
  private discover(i: number) {
    const info = this.info!, s = info.spots[i], k = findKey(info, s), sp = this.sparkles[i]
    if (sp) { sp.removeFromParent(); sp.material.dispose(); this.sparkles[i] = null }
    if (getProgress().finds.includes(k)) return
    updateProgress((p) => { p.finds.push(k); return p })
    this.game.ctl.ev.message?.(`Discovered: ${s.label}. ${s.note ?? ''}`.trim())
    this.game.spawnHeart(this.game.ctl.pos.clone().setY(this.game.ctl.pos.y + 1.8))
  }

  /** a chained or hand-holding partner who travels takes you along (both must be free to move) */
  private follow() {
    const g = this.game, r = g.mp?.remote, rg = r?.live ? r.realm : this.palWas
    if (rg === this.palWas) return
    this.palWas = rg
    if (!r?.live || rg === this.id) return
    if (g.tether.on || g.adventure.holding) { if (this.go(rg)) g.ctl.ev.message?.(`${g.mp!.name} brought you along.`) }
  }

  /** the nearest spot to sit or use, within its reach */
  near(): number {
    const info = this.info, c = this.game.ctl
    if (!info) { if (c.flying || c.seat) return -1; const n = this.game.regions.near(c.pos); return n ? REGION_I + n[0] * 100 + n[1] : -1 } // at home: the outer regions' spots
    if (!this.scene || c.flying) return -1
    let best = -1, bd = Infinity
    info.spots.forEach((s, i) => { if (s.kind === 'find') return; const d = Math.hypot(c.pos.x - s.x, c.pos.z - s.z); if (d < s.r && d < bd) { bd = d; best = i } })
    return best
  }
  /** the chip was pressed: sit down, or use the thing (and tell the partner's screen to play it too) */
  use(i: number) {
    const g = this.game
    if (i >= REGION_I) { const ri = Math.floor((i - REGION_I) / 100), si = (i - REGION_I) % 100, s = g.regions.defs[ri]?.spots[si]; if (s) this.spotUse(s, () => g.regions.act(ri, si, 'me'), i, 0); return }
    const info = this.info, s = info?.spots[i]; if (!info || !s || !this.scene) return
    this.spotUse(s, () => this.scene!.actions[s.key]?.('me') ?? null, i, this.id)
  }
  private spotUse(s: RealmSpot, act: () => string | null, i: number, z: number) {
    const g = this.game
    if (s.kind === 'sit') {
      const side = g.mySlot ? 0.4 : -0.4, yaw = s.yaw ?? 0, cx = Math.cos(yaw), sx = -Math.sin(yaw)
      g.ctl.sitAt(s.x + cx * side, s.z + sx * side, yaw, 600); g.mp?.sendNow(); return
    }
    const line = act(); if (line) g.ctl.ev.message?.(line)
    if (s.mug) g.giveMug('me')
    g.mp?.emit('ruse', { x: i, z })
  }
  /** my partner used a spot: play it here too if we are in the same place */
  remoteUse(i: number, id: number, who: string) {
    if (i >= REGION_I) { // a region spot at home
      if (this.away) return
      const ri = Math.floor((i - REGION_I) / 100), si = (i - REGION_I) % 100, s = this.game.regions.defs[ri]?.spots[si]; if (!s || s.kind !== 'use') return
      if (this.game.regions.act(ri, si, 'pal') !== null) { if (s.mug) this.game.giveMug('pal'); this.game.mp?.onNote?.(`${who}: ${s.label}`) } // only when it is loaded here too
      return
    }
    const s = this.info?.spots[i]; if (id !== this.id || !s || s.kind !== 'use' || !this.scene) return
    this.scene.actions[s.key]?.('pal'); if (s.mug) this.game.giveMug('pal')
    this.game.mp?.onNote?.(`${who}: ${s.label}`)
  }

  view(): TravelView {
    const i = this.near(), r = this.game.mp?.remote, info = this.info
    const s = i >= REGION_I ? this.game.regions.defs[Math.floor((i - REGION_I) / 100)]?.spots[(i - REGION_I) % 100] ?? null : i >= 0 ? this.info!.spots[i] : null
    const total = info ? info.spots.filter((q) => q.kind === 'find').length : 0, done = getProgress().finds
    return {
      id: this.id, name: info?.name ?? 'Home meadow', loading: this.loading,
      spot: s && s.kind !== 'find' ? { i, kind: s.kind, label: s.label } : null,
      pal: r?.live ? r.realm : -1, palName: this.game.mp?.name ?? '',
      finds: info ? info.spots.filter((q) => q.kind === 'find' && done.includes(findKey(info, q))).length : 0, total,
    }
  }
  /** the travel cards */
  static list() { return REALMS.map((r) => ({ id: r.id, name: r.name, blurb: r.blurb, finds: r.spots.filter((s) => s.kind === 'find').length })) }
  reset() { if (this.away) this.go(0, { x: 0, z: 0, yaw: 2.1 }, true); this.palWas = 0 }
}
