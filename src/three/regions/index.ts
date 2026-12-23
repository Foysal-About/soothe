// The outer ring's regions, streamed: each region's meshes are a lazy chunk, built when you come within reach of it and
// thrown away again once you are far off, so the whole world is never loaded at once. The land itself (outer.ts) is always
// there, so walking, the partner's body and the minimap need nothing loaded. Spots work like a destination's (realms/types):
// finds are discovered on foot, sit and use spots show the same chip as in a destination (Travel delegates here at home).
import * as THREE from 'three'
import type { RealmQuality, RealmScene, RealmSpot } from '../realms/types'
import { disposeGroup, glow } from '../realms/kit'
import { height } from '../terrain'
import { getProgress, update as updateProgress } from '../../progress'
import type { Solid } from '../vegetation'
import type { Sphere } from '../camera'

export interface RegionDef {
  key: string
  name: string
  /** the centre the distances are measured from */
  x: number; z: number
  /** built when you are this close to the centre (metres); thrown away past `unloadR` */
  loadR: number; unloadR: number
  spots: RealmSpot[]
  load: () => Promise<{ build: (q: RealmQuality) => RealmScene }>
}
/** the journal key of a discovery in a region (same shape as a destination's) */
export const regionFind = (r: RegionDef, s: RealmSpot) => `${r.key}:${s.key}`

interface Live { def: RegionDef; scene: RealmScene | null; loading: boolean; seq: number; sparkles: (THREE.Sprite | null)[] }

export interface RegionHost {
  scene: THREE.Scene
  /** the lists people and the camera collide with (regions add their solids while loaded) */
  solids: Solid[]; trunks: Solid[]; canopies: Sphere[]
  quality: RealmQuality
  say(s: string): void
  heart(p: THREE.Vector3): void
  /** a use spot was pressed on this screen (the game adds what a scene cannot: the telescope view) */
  used?(key: string): void
}

export class Regions {
  readonly live = new Map<string, Live>()
  private host: RegionHost
  readonly defs: RegionDef[]
  constructor(host: RegionHost, defs: RegionDef[]) { this.host = host; this.defs = defs }

  /** per frame at home: load what is near, drop what is far, run the loaded scenes, discover finds */
  update(dt: number, t: number, me: THREE.Vector3, night: number, flying: boolean) {
    for (const d of this.defs) {
      const dist = Math.hypot(me.x - d.x, me.z - d.z), L = this.live.get(d.key)
      if (!L && dist < d.loadR) this.load(d)
      else if (L && dist > d.unloadR) this.unload(d.key)
    }
    for (const L of this.live.values()) {
      const sc = L.scene; if (!sc) continue
      sc.update?.(dt, (Date.now() / 1000) % 3600, me, night) // the wall clock, so both screens' windmills and waterfalls agree
      L.def.spots.forEach((s, i) => {
        const sp = L.sparkles[i]; if (!sp) return
        sp.position.y = height(s.x, s.z) + 1.2 + Math.sin(t * 2 + i) * 0.15; sp.material.opacity = 0.6 + 0.3 * Math.sin(t * 3 + i * 2)
        if (!flying && Math.hypot(me.x - s.x, me.z - s.z) < s.r) this.discover(L, i, me)
      })
    }
  }
  private load(def: RegionDef) {
    const L: Live = { def, scene: null, loading: true, seq: 0, sparkles: [] }; this.live.set(def.key, L)
    def.load().then((m) => {
      if (this.live.get(def.key) !== L) return // walked away again before it arrived
      const sc = m.build(this.host.quality); L.scene = sc; this.host.scene.add(sc.group)
      this.host.solids.push(...sc.solids); this.host.trunks.push(...sc.solids); if (sc.canopies) this.host.canopies.push(...sc.canopies)
      const done = getProgress().finds
      L.sparkles = def.spots.map((s) => {
        if (s.kind !== 'find' || done.includes(regionFind(def, s))) return null
        const sp = glow('#fff1b8', 0.9, 0.85); sp.position.set(s.x, height(s.x, s.z) + 1.2, s.z); sc.group.add(sp); return sp
      })
    }).catch((e) => { console.warn('region failed to load', def.key, e); if (this.live.get(def.key) === L) this.live.delete(def.key) })
      .finally(() => { L.loading = false })
  }
  private unload(key: string) {
    const L = this.live.get(key); if (!L) return
    this.live.delete(key)
    const sc = L.scene; if (!sc) return
    const drop = <T>(arr: T[], gone: T[]) => { const s = new Set(gone); for (let i = arr.length - 1; i >= 0; i--) if (s.has(arr[i])) arr.splice(i, 1) }
    drop(this.host.solids, sc.solids); drop(this.host.trunks, sc.solids); if (sc.canopies) drop(this.host.canopies, sc.canopies)
    this.host.scene.remove(sc.group); disposeGroup(sc.group)
  }
  /** everything off (leaving for a destination, going home to the title screen) */
  clear() { for (const k of [...this.live.keys()]) this.unload(k) }
  private discover(L: Live, i: number, me: THREE.Vector3) {
    const s = L.def.spots[i], k = regionFind(L.def, s), sp = L.sparkles[i]
    if (sp) { sp.removeFromParent(); sp.material.dispose(); L.sparkles[i] = null }
    if (getProgress().finds.includes(k)) return
    updateProgress((p) => { p.finds.push(k); return p })
    this.host.say(`Discovered: ${s.label}. ${s.note ?? ''}`.trim())
    this.host.heart(me.clone().setY(me.y + 1.8))
  }

  /** the nearest loaded sit/use spot within reach: [region index, spot index] */
  near(me: THREE.Vector3): [number, number] | null {
    let best: [number, number] | null = null, bd = Infinity
    this.defs.forEach((d, ri) => {
      if (!this.live.get(d.key)?.scene) return
      d.spots.forEach((s, i) => { if (s.kind === 'find') return; const dist = Math.hypot(me.x - s.x, me.z - s.z); if (dist < s.r && dist < bd) { bd = dist; best = [ri, i] } })
    })
    return best
  }
  /** run a use spot's action on this screen ('pal' = my partner pressed it); returns its line */
  act(ri: number, i: number, who: 'me' | 'pal') {
    const d = this.defs[ri], s = d?.spots[i], sc = d && this.live.get(d.key)?.scene
    if (!s || s.kind !== 'use' || !sc) return null
    if (who === 'me') this.host.used?.(s.key)
    return sc.actions[s.key]?.(who) ?? null
  }
}
