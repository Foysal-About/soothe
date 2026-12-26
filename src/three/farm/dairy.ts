// Meadowbrook Dairy in the game (main bundle, small): streams the farm's meshes in when you come near, keeps their
// colliders in the world, works out what is within reach (a cow, the hay barn, a trough, the parlour…) for the HUD, and
// turns a tap on a chip into a little walk-and-do on your character followed by the farm action (src/farm/hub.ts).
import * as THREE from 'three'
import type { Solid } from '../vegetation'
import type { Controller } from '../controller'
import { farmHub } from '../../farm/hub'
import type { FarmAction } from '../../farm/state'
import { ADULT_DAYS } from '../../farm/data'
import { ageDays, lactation } from '../../farm/sim'
import { BARN, DAIRY, DAIRY_BOX, SPOTS, inRect, type Spot, type SpotKind } from './site'
import type { DairyScene } from './scene'

export interface DairyHost { scene: THREE.Scene; solids: Solid[]; trunks: Solid[]; ctl: Controller; heart(p: THREE.Vector3): void }
export interface DairyCtx { me: THREE.Vector3; yaw: number; cam: THREE.Vector3; night: number; rain: boolean; away: boolean; free: boolean; pal: THREE.Vector3 | null; shadows: boolean }
/** what the HUD shows near you on the farm */
export interface DairyView { inFarm: boolean; spot: SpotKind | null; label: string; cow: { id: number; name: string; milk: boolean; calf: boolean } | null; carrying: number; tractor: boolean; parlour: boolean; tank: number; hay: number; vanOut: boolean; vanLoad: number }
const EMPTY: DairyView = { inFarm: false, spot: null, label: '', cow: null, carrying: 0, tractor: false, parlour: false, tank: 0, hay: 0, vanOut: false, vanLoad: 0 }

export class Dairy {
  scene: DairyScene | null = null
  private loading = false; private host: DairyHost; private mine: Solid[] = []; private rev = -1
  /** bales in your arms (taken from the hay barn, put in a trough) */
  carrying = 0
  private busyCow: number | null = null; private busyT = 0
  private spot: Spot | null = null; private cow: { id: number; x: number; z: number } | null = null; private inFarm = false
  private bale = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.4, 0.7), new THREE.MeshLambertMaterial({ color: '#d8bb63' }))
  constructor(host: DairyHost) { this.host = host; this.bale.visible = false; this.bale.castShadow = true; host.scene.add(this.bale) }

  update(dt: number, c: DairyCtx) {
    farmHub.update(Date.now())
    const d = Math.hypot(c.me.x - DAIRY.x, c.me.z - DAIRY.z)
    if (!c.away && !this.scene && !this.loading && d < DAIRY.loadR && farmHub.farm) {
      this.loading = true
      import('./scene').then((m) => { if (!this.loading) return; this.scene = m.build({ mobile: matchMedia('(pointer: coarse)').matches }); this.host.scene.add(this.scene.group) })
        .catch((e) => console.warn('the dairy failed to load', e)).finally(() => { this.loading = false })
    } else if (this.scene && (c.away || d > DAIRY.unloadR || !farmHub.farm)) this.unload()
    const sc = this.scene
    if (sc) {
      if (sc.rev !== this.rev) { this.rev = sc.rev; this.swap(sc.solids) }
      if ((this.busyT -= dt) <= 0) this.busyCow = null
      sc.update(dt, { farm: farmHub.farm, now: Date.now(), me: c.me, pal: c.pal, cam: c.cam, night: c.night, rain: c.rain, carrying: this.carrying > 0, busyCow: this.busyCow, shadows: c.shadows })
    }
    // what is within reach
    this.inFarm = !c.away && inRect(DAIRY_BOX, c.me.x, c.me.z) && !!farmHub.farm
    this.spot = null; this.cow = null
    if (this.inFarm && c.free) {
      const lvl = farmHub.farm!.up.barn, end = BARN.x0 + BARN.len[lvl]
      let bd = Infinity
      for (const s of SPOTS) { if (s.kind === 'trough' && s.x > end - 1) continue; const dd = Math.hypot(c.me.x - s.x, c.me.z - s.z); if (dd < s.r && dd < bd) { bd = dd; this.spot = s } }
      this.cow = sc?.cowNear(c.me.x + Math.sin(c.yaw) * 0.8, c.me.z + Math.cos(c.yaw) * 0.8, 2.4) ?? null
    }
    if (!this.inFarm && this.carrying) this.carrying = 0 // wandered off: the hay goes back on the stack
    this.bale.visible = this.carrying > 0 && !c.away
    if (this.bale.visible) { this.bale.position.set(c.me.x + Math.sin(c.yaw) * 0.42, c.me.y + 1.0, c.me.z + Math.cos(c.yaw) * 0.42); this.bale.rotation.y = c.yaw }
  }
  private swap(next: Solid[]) {
    const drop = (arr: Solid[]) => { const s = new Set(this.mine); for (let i = arr.length - 1; i >= 0; i--) if (s.has(arr[i])) arr.splice(i, 1) }
    drop(this.host.solids); drop(this.host.trunks)
    this.mine = next; this.host.solids.push(...next); this.host.trunks.push(...next)
  }
  private unload() { const sc = this.scene; if (!sc) return; this.swap([]); this.host.scene.remove(sc.group); sc.dispose(); this.scene = null; this.rev = -1; this.loading = false }
  dispose() { this.unload(); this.host.scene.remove(this.bale); this.bale.geometry.dispose() }

  view(): DairyView {
    const f = farmHub.farm; if (!this.inFarm || !f) return EMPTY
    const cow = this.cow && f.cows.find((x) => x.id === this.cow!.id), now = Date.now()
    return {
      inFarm: true, spot: this.spot?.kind ?? null, label: this.spot?.label ?? '', carrying: this.carrying, tractor: f.up.tractor > 0, parlour: f.up.milker >= 1, tank: Math.floor(f.tank.n), hay: Math.floor(f.hay),
      cow: cow ? { id: cow.id, name: cow.name, milk: cow.sex === 'f' && lactation(cow, now) > 0 && cow.udder >= 1, calf: ageDays(cow, now) < ADULT_DAYS } : null,
      vanOut: f.van.t1 > now, vanLoad: f.van.items.length,
    }
  }

  /* ---------------- doing things (a short walk and a gesture, then the farm action) ---------------- */
  private act(a: FarmAction, heart?: THREE.Vector3) {
    const r = farmHub.do(a)
    if (r) farmHub.onSay?.(r.msg[0].toUpperCase() + r.msg.slice(1))
    if (heart && (!r || r.ok)) this.host.heart(heart)
    return r
  }
  private go(x: number, z: number, then: Parameters<Controller['queue']['push']>, r = 0.5) {
    const c = this.host.ctl; if (c.flying) return false
    c.cancel(); if (c.posture !== 'stand') c.queue.push({ k: 'post', p: 'stand' })
    if (Math.hypot(c.pos.x - x, c.pos.z - z) > r + 0.3) c.queue.push({ k: 'walk', x, z, r })
    c.queue.push(...then); return true
  }
  private atCow(cb: (id: number, x: number, z: number) => Parameters<Controller['queue']['push']>) {
    const k = this.cow; if (!k) return
    const c = this.host.ctl, dx = c.pos.x - k.x, dz = c.pos.z - k.z, d = Math.hypot(dx, dz) || 1, sx = k.x + (dx / d) * 1.15, sz = k.z + (dz / d) * 1.15
    this.busyCow = k.id; this.busyT = 6
    this.go(sx, sz, [{ k: 'face', yaw: Math.atan2(k.x - sx, k.z - sz) }, ...cb(k.id, k.x, k.z)], 0.3)
  }
  pet() { this.atCow((id, x, z) => [{ k: 'emote', n: 'reach', d: 1.8, fx: () => setTimeout(() => this.act({ k: 'pet', id }, new THREE.Vector3(x, this.host.ctl.pos.y + 1.6, z)), 900) }]) }
  milk() { this.atCow((id) => [{ k: 'post', p: 'crouch' }, { k: 'emote', n: 'reach', d: 2.6, fx: () => setTimeout(() => this.act({ k: 'milk', id }), 2000) }, { k: 'post', p: 'stand' }]) }
  private at(kind: SpotKind) { const c = this.host.ctl; let best: Spot | null = null, bd = Infinity; for (const s of SPOTS) if (s.kind === kind) { const d = Math.hypot(c.pos.x - s.x, c.pos.z - s.z); if (d < bd) { bd = d; best = s } } return best! }
  takeHay() {
    const f = farmHub.farm; if (!f) return
    if (f.hay < 1) { farmHub.onSay?.('The hay barn is empty. Buy some hay first.'); return }
    const s = this.at('hay'); this.go(s.x, s.z, [{ k: 'emote', n: 'reach', d: 1.4, fx: () => { this.carrying = Math.min(6, Math.floor(farmHub.farm?.hay ?? 0)); farmHub.onSay?.(`An armful of hay: ${this.carrying} bales. The cows have noticed.`) } }])
  }
  fillTrough(wagon = false) {
    const n = wagon ? 30 : this.carrying; if (!n) return
    const s = this.at('trough'); this.go(s.x, s.z, [{ k: 'face', yaw: Math.PI }, { k: 'post', p: 'crouch' }, { k: 'emote', n: 'reach', d: 1.6, fx: () => { const r = this.act({ k: 'feed', n }); if (!wagon && (!r || r.ok)) this.carrying = 0 } }, { k: 'post', p: 'stand' }])
  }
  pump() { const s = this.at('pump'); this.go(s.x, s.z, [{ k: 'face', yaw: Math.PI }, { k: 'emote', n: 'reach', d: 2.4, fx: () => setTimeout(() => this.act({ k: 'water' }), 1600) }]) }
  muck() { const s = this.at('barn'); this.go(s.x, s.z, [{ k: 'post', p: 'crouch' }, { k: 'emote', n: 'reach', d: 3, fx: () => setTimeout(() => this.act({ k: 'clean' }), 2400) }, { k: 'post', p: 'stand' }]) }
  parlour() { const s = this.at('parlour'); this.go(s.x, s.z, [{ k: 'emote', n: 'reach', d: 2, fx: () => this.act({ k: 'parlour' }) }]) }
  /** anything that needs no walk (the co-op, the tractor, buying hay, sending the van…) */
  do(a: FarmAction) { return this.act(a) }
  /** pat every calf in the pen */
  calves() {
    const s = this.at('calves')
    this.go(s.x, s.z, [{ k: 'emote', n: 'reach', d: 1.6, fx: () => {
      const f = farmHub.farm, now = Date.now(), kids = f ? f.cows.filter((c) => ageDays(c, now) < ADULT_DAYS) : []
      for (const c of kids) farmHub.do({ k: 'pet', id: c.id })
      farmHub.onSay?.(kids.length ? `The calves crowd round, all wet noses and wobbly legs.` : 'No calves yet. One day.')
      if (kids.length) this.host.heart(new THREE.Vector3(s.x, this.host.ctl.pos.y + 1.5, s.z + 2))
    } }])
  }
  /** App opens the farm panel at a tab (set by App) */
  onPanel?: (tab: string) => void
  /** E on the farm: the obvious thing to do here; false when there is nothing */
  primary(): boolean {
    const v = this.view(); if (!v.inFarm) return false
    if (v.cow) { this.pet(); return true }
    switch (v.spot) {
      case 'hay': if (this.carrying) return false; this.takeHay(); return true
      case 'trough': if (this.carrying) this.fillTrough(); else if (v.tractor) this.fillTrough(true); else return false; return true
      case 'pump': this.pump(); return true
      case 'barn': this.muck(); return true
      case 'parlour': if (v.parlour) { this.parlour(); return true } return false
      case 'calves': this.calves(); return true
      case null: return false
      default: this.onPanel?.(PANEL_FOR[v.spot] ?? 'farm'); return true
    }
  }
}
/** which tab of the farm panel each place opens */
export const PANEL_FOR: Partial<Record<SpotKind, string>> = { milkroom: 'dairy', factory: 'dairy', store: 'inventory', bay: 'orders', market: 'market', office: 'farm', shop: 'inventory' }
