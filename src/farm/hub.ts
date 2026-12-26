// The dairy as the game holds it: one farm per world (or one for a solo visit), run by one screen at a time.
// - The screen that runs it (bf, or whoever is alone) ticks the simulation, applies every action, and sends the whole
//   farm to the partner after each change and every 15 s. The other screen sends its actions there and shows what comes back.
// - Saved in this browser after each change (localStorage) and, with the real backend, in the world's row (0009_farm.sql)
//   at most once a minute and when the page hides. The higher revision wins wherever two copies meet.
import { useSyncExternalStore } from 'react'
import { dummy, rpcData } from '../net/client'
import { cleanFarm, newFarm, type Farm, type FarmAction, type FarmMsg } from './state'
import { apply, tick, type Result } from './sim'

const SYNC_MS = 15_000
const lsKey = (k: string) => `soothe-farm:${k}`

class FarmHub {
  farm: Farm | null = null
  /** world id, or 'solo' */
  key = ''
  /** this screen runs the farm (set every frame by the game) */
  authority = true
  /** my name in the shared log; the partner's lines are shown as notes */
  me = ''
  /** sends a message to the partner (set by Multiplayer while the channel is open) */
  send: ((m: FarmMsg) => void) | null = null
  /** a line for the player: the result of their action, or something that happened on the farm */
  onSay: ((t: string) => void) | null = null
  private remote = false; private seen = 0; private dirty = false; private lastSync = 0; private lastSave = 0; private lastLocal = 0; private lastTick = 0
  private reqs = 0; private ver = 0; private subs = new Set<() => void>(); private notifyAt = 0

  /** open the farm of a world (or 'solo'): this browser's copy now, the database's (if newer) when it arrives */
  open(key: string, real: boolean) {
    if (this.key === key && this.farm) return
    this.close()
    this.key = key; this.remote = real && !dummy && key !== 'solo'
    this.adopt(this.readLocal() ?? newFarm(Date.now()), true)
    if (this.remote) void rpcData('world_farm').then((raw) => { const f = cleanFarm(raw); if (f && this.key === key && f.rev > (this.farm?.rev ?? 0)) this.adopt(f, true) }).catch(() => { /* before 0009 runs: this browser's copy only */ })
    addEventListener('pagehide', this.flush); document.addEventListener('visibilitychange', this.onHide)
  }
  /** leave the world: save what we have and forget it */
  close() {
    if (!this.farm) return
    this.flush(); removeEventListener('pagehide', this.flush); document.removeEventListener('visibilitychange', this.onHide)
    this.farm = null; this.key = ''; this.bump()
  }

  /** per frame: the authority runs time forward and keeps the partner and the saves current */
  update(now: number) {
    const f = this.farm; if (!f || !this.authority) return // the other screen shows the snapshots it is sent (every 15 s and on each change)
    if (now - this.lastTick > 250) {
      this.lastTick = now; const was = f.log.at(-1)?.n ?? 0
      tick(f, now)
      if ((f.log.at(-1)?.n ?? 0) !== was) this.notes()
    }
    if (now - this.notifyAt > 500) { this.notifyAt = now; this.bump() }
    if (now - this.lastSync > SYNC_MS) { f.rev++; this.dirty = true; this.share() } // time passing is a change too (milk, calves), so the revision moves on
    if (this.dirty && now - this.lastLocal > 2000) this.saveLocal()
    if (this.dirty && this.remote && now - this.lastSave > 60_000) this.saveRemote() // the database at most once a minute (and on page hide)
  }

  /** do something on the farm: here if this screen runs it, else asked of the partner (the answer comes back as a note) */
  do(a: FarmAction): Result | null {
    const f = this.farm; if (!f) return { ok: false, msg: 'The farm is still waking up.' }
    if (!this.authority && this.send) { this.send({ k: 'act', a, by: this.me, id: ++this.reqs }); return null }
    const r = apply(f, a, Date.now(), this.me)
    if (r.ok) this.changed()
    this.seen = f.log.at(-1)?.n ?? 0 // my own lines are not read back to me
    return r
  }

  /** a message from the partner */
  receive(m: FarmMsg) {
    const f = this.farm; if (!f) return
    if (m.k === 'snap') {
      // the screen that runs the farm always wins; otherwise the newer copy does (two screens that ran apart meet again)
      if (m.f.rev > f.rev || (m.auth && !this.authority && m.f.rev >= f.rev)) { this.adopt(m.f, false); if (this.authority) this.share() }
      else if (this.authority && m.f.rev < f.rev) this.share() // they are behind: send ours
    } else if (m.k === 'act' && this.authority) {
      const r = apply(f, m.a, Date.now(), m.by)
      if (r.ok) this.changed()
      this.notes()
      this.send?.({ k: 'res', id: m.id, ok: r.ok, msg: r.msg })
    } else if (m.k === 'res') this.onSay?.(cap(m.msg))
  }
  /** the partner came online: both sides offer their copy, the newer wins */
  hello() { this.share(true) }

  private changed() { this.dirty = true; this.share(); this.saveLocal(); this.bump() }
  private share(force = false) { const f = this.farm; if (!f || !this.send || (!this.authority && !force)) return; this.lastSync = Date.now(); this.send({ k: 'snap', f, auth: this.authority }) }
  private adopt(f: Farm, first: boolean) {
    this.farm = f
    if (first) this.seen = f.log.at(-1)?.n ?? 0; else this.notes()
    this.bump()
  }
  /** new lines in the shared log become notes, except my own */
  private notes() {
    const f = this.farm; if (!f) return
    for (const l of f.log) if (l.n > this.seen) { if (!this.me || !l.t.startsWith(`${this.me}:`)) this.onSay?.(cap(l.t)) }
    this.seen = Math.max(this.seen, f.log.at(-1)?.n ?? 0)
  }

  /* ---------------- saving ---------------- */
  private readLocal() { try { return cleanFarm(JSON.parse(localStorage.getItem(lsKey(this.key)) || 'null')) } catch { return null } }
  private saveLocal() {
    const f = this.farm; if (!f) return; this.lastLocal = Date.now()
    try { const old = this.readLocal(); if (!old || old.rev <= f.rev || !this.authority) localStorage.setItem(lsKey(this.key), JSON.stringify(f)) } catch { /* private mode: the farm lasts until reload */ }
    if (!this.remote) this.dirty = false
  }
  private saveRemote() {
    const f = this.farm; if (!f) return; this.lastSave = Date.now(); this.dirty = false
    void rpcData('save_farm', { p_farm: f }).catch(() => { this.dirty = true }) // offline or before 0009: try again later, never throw into the game
  }
  private flush = () => { if (!this.farm || !this.authority) return; this.saveLocal(); if (this.remote) this.saveRemote() }
  private onHide = () => { if (document.visibilityState !== 'visible') this.flush() }

  /* ---------------- React ---------------- */
  private bump() { this.ver++; this.subs.forEach((s) => s()) }
  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f) } }
  version = () => this.ver
}
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s)

export const farmHub = new FarmHub()
/** re-render when the farm changes (at most twice a second while time passes) */
export function useFarm() { useSyncExternalStore(farmHub.subscribe, farmHub.version); return farmHub.farm }
