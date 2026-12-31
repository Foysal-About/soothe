// The three things loose in Site Umbra. Pure (no three.js): the mode gives them an AIWorld each frame and draws them from
// their state; ai.test.ts drives them headless.
//
//  Stalker  (E-14 "Tallow")   tall and patient. Patrols, hears footsteps and doors, investigates, chases on sight,
//                              searches where it lost you (and the lockers there), bashes shut doors, pounds on a sealed
//                              safe room. It wakes fully when your light is on it.
//  Watcher  (E-09 "Porcelain") moves only while unobserved, and fast. Seen means in view, in line of sight and lit.
//  Crawler  (E-22 "Skitter")   lurks in the ducts, comes out in dark corridors, flees a beam held on it, bites and runs.
import { CELL, DOOR, OPEN, SAFE, WALL, edgeMid, edgeOf, nbOf } from './gen'
import type { MazeMap, Who } from './map'
import type { Diff } from './config'

export type Kind = 'stalker' | 'watcher' | 'crawler'
export type Cue = 'alert' | 'growl' | 'step' | 'bang' | 'creak' | 'scrape' | 'snap' | 'miss' | 'hiss' | 'screech' | 'search' | 'emerge'
export interface Noise { x: number; z: number; r: number }
export interface Me {
  x: number; z: number; vx: number; vz: number
  crouch: boolean
  /** the locker the player is in, or -1 */
  hidden: number
  /** inside a sealed safe room */
  safe: boolean
  /** the flashlight is on and has charge */
  light: boolean
  dead: boolean
}
export interface AIWorld {
  map: MazeMap; me: Me; diff: Diff
  /** 0..1: how far the run has got (cards and generators); everything sharpens with it */
  threat: number
  noises: Noise[]
  /** cells the player passed through lately (newest last) */
  heat: number[]
  /** how lit a point is by the facility's lamps, 0..1 */
  lit(x: number, z: number): number
  /** how strongly the flashlight beam falls on a point, 0..1 (cone, range, line of sight) */
  beam(x: number, y: number, z: number): number
  /** the player can see this creature right now (in view, in line of sight, lit) */
  seen(c: Creature): boolean
  /** hiding lockers: where each stands and which way its door faces */
  lockers: readonly { x: number; z: number; yaw: number }[]
  rand(): number
  hit(c: Creature, dmg: number, how: 'claw' | 'snap' | 'bite' | 'drag'): void
  cue(c: Creature, s: Cue): void
  /** a creature opens a shut door (loud: bashed in) */
  force(e: number, loud: boolean): void
  /** the player is dragged out of a locker */
  pull(locker: number): void
}

export const angDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
const open = (m: MazeMap, c: number) => { let n = 0; for (let d = 0; d < 4; d++) { const e = edgeOf(m.W, m.H, c, d); if (e >= 0 && nbOf(m.W, m.H, c, d) >= 0 && m.L.edge[e] !== WALL) n++ } return n }

export abstract class Creature {
  abstract readonly kind: Kind
  protected abstract readonly who: Who
  x = 0; z = 0; yaw = 0
  /** speed this frame (m/s) */
  v = 0
  state = 'off'; st = 0
  /** drawn at all (the crawler vanishes into the ducts) */
  shown = false
  /** the pulse emitter: slowed, and briefly stunned */
  slow = 0; stun = 0
  /** gait cycles walked; attack wind-up 0..1; pose (the watcher's frozen poses) */
  phase = 0; atk = 0; pose = 0
  /** a shut door in the way, found by travel() */
  door = -1
  protected stride = 1.4
  private p = { x: 0, z: 0 }
  private foot = 0

  set(s: string) { if (this.state !== s) { this.state = s; this.st = 0 } }
  place(m: MazeMap, c: number) { const p = m.center(c); this.x = p.x; this.z = p.z }
  dist(w: AIWorld) { return Math.hypot(w.me.x - this.x, w.me.z - this.z) }
  cell(m: MazeMap) { return m.cellAt(this.x, this.z) }
  abstract update(w: AIWorld, dt: number): void
  /** the pulse emitter hit it */
  zap(secs: number) { this.slow = secs; this.stun = 0.9 }

  protected face(tx: number, tz: number, k: number) { this.yaw += angDiff(this.yaw, Math.atan2(tx - this.x, tz - this.z)) * Math.min(1, k) }

  /**
   * Walk toward a point through the maze at v m/s, cutting corners where the body fits and lining up on doorways.
   * Returns the path length left (m), or -1 when there is no way there. A shut door ahead stops it and sets `door`.
   */
  protected travel(w: AIWorld, tx: number, tz: number, v: number, dt: number, r = 0.34): number {
    const m = w.map, c = m.cellAt(this.x, this.z), t = m.cellAt(tx, tz)
    this.door = -1
    if (c < 0 || t < 0) { this.v = 0; return -1 }
    let ax = tx, az = tz, left = Math.hypot(tx - this.x, tz - this.z)
    if (c !== t) {
      const f = m.flow(t, this.who); if (f[c] < 0) { this.v = 0; return -1 }
      const n = m.next(c, f, this.who); if (n < 0) { this.v = 0; return -1 }
      const e = m.edgeBetween(c, n), k = m.kind(e), mid = edgeMid(m.W, e)
      left = f[c] * CELL
      if (k === OPEN) {
        const n2 = m.next(n, f, this.who), q = n === t ? { x: tx, z: tz } : n2 >= 0 ? m.center(n2) : m.center(n)
        if (m.clear(this.x, this.z, q.x, q.z, r)) { ax = q.x; az = q.z } else { const p = m.center(n); ax = p.x; az = p.z }
      } else {
        const to = mid.alongZ ? Math.abs(this.x - mid.x) : Math.abs(this.z - mid.z), side = mid.alongZ ? Math.abs(this.z - mid.z) : Math.abs(this.x - mid.x)
        if (k === DOOR && m.open[e] < 0.85 && this.who !== 'crawler' && to < 1.1) { this.door = e; this.v = 0; this.face(mid.x, mid.z, dt * 6); return left }
        if (to < 0.5 && side < 0.45) { const p = m.center(n); ax = p.x; az = p.z } else { ax = mid.x; az = mid.z }
      }
    }
    const dx = ax - this.x, dz = az - this.z, d = Math.hypot(dx, dz), x0 = this.x, z0 = this.z
    if (d > 1e-4) {
      const s = Math.min(d, v * dt); this.x += (dx / d) * s; this.z += (dz / d) * s
      this.yaw += angDiff(this.yaw, Math.atan2(dx, dz)) * Math.min(1, dt * 7)
    }
    const p = this.p; p.x = this.x; p.z = this.z; m.collide(p, r, this.who === 'crawler'); this.x = p.x; this.z = p.z
    const moved = Math.hypot(this.x - x0, this.z - z0)
    this.v = moved / Math.max(dt, 1e-4); this.phase += moved / this.stride
    const f = Math.floor(this.phase * 2); if (f !== this.foot) { this.foot = f; if (moved > 0) w.cue(this, 'step') }
    return left
  }

  /** a cell between `lo` and `hi` steps from the player along this creature's paths, out of their sight and in the dark if possible */
  protected far(w: AIWorld, lo: number, hi: number): number {
    const m = w.map, mc = m.cellAt(w.me.x, w.me.z); if (mc < 0) return -1
    const f = m.flow(mc, this.who), good: number[] = [], ok: number[] = []
    for (let c = 0; c < m.N; c++) {
      if (f[c] < lo || f[c] > hi) continue
      const p = m.center(c); if (m.los(w.me.x, w.me.z, p.x, p.z)) continue
      ok.push(c); if (w.lit(p.x, p.z) < 0.25) good.push(c)
    }
    const pool = good.length ? good : ok
    if (pool.length) return pool[Math.floor(w.rand() * pool.length)]
    let best = -1; for (let c = 0; c < m.N; c++) if (f[c] > (best < 0 ? -1 : f[best])) best = c // nothing in range: as far as it can get
    return best
  }
}

/* ------------------------------------------------------------------ E-14, the tall one ------------------------------------------------------------------ */

export class Stalker extends Creature {
  readonly kind = 'stalker' as const
  protected readonly who = 'stalker' as const
  /** 0..1+: how sure it is that something is there (1 = it charges) */
  aware = 0
  /** looking round while it waits (radians, for the head) */
  look = 0
  protected stride = 1.95
  private lx = 0; private lz = 0; private lt = 99; private lvx = 0; private lvz = 0
  private tx = 0; private tz = 0; private wait = 0; private searchT = 0; private grace = 0
  private bangs = 0; private doorE = -1; private resume = 'patrol'
  private hid = -1; private known = -1; private checked = new Set<number>(); private sniff = -1
  private sawT = 0

  spawn(w: AIWorld, c: number, grace: number) { this.place(w.map, c); this.shown = true; this.grace = grace; this.set('patrol'); this.pick(w) }
  /** it heard breathing in a locker: it goes straight for that door */
  found(locker: number) { this.known = locker; this.hid = locker; this.grace = 0; this.set('locker') }
  get chasing() { return this.state === 'chase' || this.state === 'windup' || this.state === 'locker' || this.state === 'bash' }

  /** it sees the player: in front of it (or very close), within a range set by their light, in line of sight */
  sees(w: AIWorld): boolean {
    const me = w.me; if (me.hidden >= 0 || me.safe || me.dead) return false
    const dx = me.x - this.x, dz = me.z - this.z, d = Math.hypot(dx, dz)
    let range = me.light ? 24 : w.lit(me.x, me.z) > 0.3 ? 14 : 6.5
    if (me.crouch) range *= 0.65
    range *= w.diff.sight * (1 + 0.15 * w.threat)
    if (d > range) return false
    if (d > 2.2 && Math.abs(angDiff(this.yaw, Math.atan2(dx, dz))) > 1.3) return false
    return w.map.los(this.x, this.z, me.x, me.z)
  }

  private go(s: string, x: number, z: number) { this.set(s); this.tx = x; this.tz = z; this.wait = 0 }
  private pick(w: AIWorld) {
    const m = w.map, R = w.rand, mc = m.cellAt(w.me.x, w.me.z), here = this.cell(m), fm = mc >= 0 ? m.flow(mc, 'stalker') : null
    for (let tries = 0; tries < 40; tries++) {
      // now and then it drifts toward where the player has been lately: never straight onto them
      let c = w.heat.length && R() < 0.3 + 0.35 * w.threat ? w.heat[Math.floor(R() * w.heat.length)] : Math.floor(R() * m.N)
      if (c === here || (fm && fm[c] >= 0 && fm[c] < 3)) continue
      if (open(m, c) < 3 && m.L.room[c] < 0 && R() < 0.7) continue // junctions and rooms, mostly
      if (m.flow(c, 'stalker')[here] < 0) { c = -1; continue }
      const p = m.center(c); this.tx = p.x + (R() - 0.5) * 1.2; this.tz = p.z + (R() - 0.5) * 1.2; return
    }
  }
  private goSearch(w: AIWorld) {
    this.set('search'); this.checked.clear(); this.searchT = (12 + w.rand() * 8) * w.diff.persist
    // it guesses: a little further along the way the player was heading
    const k = Math.min(2.2, this.lt + 0.8), x = this.lx + this.lvx * k, z = this.lz + this.lvz * k
    if (w.map.cellAt(x, z) >= 0 && w.map.los(this.lx, this.lz, x, z)) { this.tx = x; this.tz = z } else { this.tx = this.lx; this.tz = this.lz }
  }
  private wander(w: AIWorld) {
    const m = w.map, lc = m.cellAt(this.lx, this.lz); if (lc < 0) return
    const f = m.flow(lc, 'stalker'), cand: number[] = []
    for (let c = 0; c < m.N; c++) if (f[c] >= 1 && f[c] <= 3) cand.push(c)
    if (!cand.length) return
    const p = m.center(cand[Math.floor(w.rand() * cand.length)]); this.tx = p.x + (w.rand() - 0.5); this.tz = p.z + (w.rand() - 0.5)
  }
  private listen(w: AIWorld) {
    const m = w.map, here = this.cell(m); if (here < 0) return
    let best: { x: number; z: number; k: number } | null = null
    for (const n of w.noises) {
      const nc = m.cellAt(n.x, n.z); if (nc < 0) continue
      const steps = m.flow(nc, 'sound')[here]; if (steps < 0) continue
      const reach = (n.r * w.diff.hear * (1 + 0.25 * w.threat)) / CELL, k = 1 - steps / Math.max(0.01, reach)
      if (k > 0 && (!best || k > best.k)) best = { x: n.x, z: n.z, k }
    }
    if (!best) return
    this.aware = Math.min(0.95, this.aware + 0.12 + 0.25 * best.k)
    if (this.state !== 'investigate' || best.k > 0.5) { if (this.state !== 'investigate') w.cue(this, 'search'); this.go('investigate', best.x, best.z) }
  }

  update(w: AIWorld, dt: number) {
    if (this.state === 'off') return
    this.st += dt
    const me = w.me, d = this.dist(w), see = this.sees(w)
    if (see) { this.lx = me.x; this.lz = me.z; this.lt = 0; this.lvx = me.vx; this.lvz = me.vz; this.sawT += dt } else { this.lt += dt; this.sawT = 0 }
    // the player ducked into a locker while it was watching: it knows which one
    if (me.hidden >= 0 && this.hid < 0 && this.lt < 0.9 && (this.state === 'chase' || this.state === 'windup' || this.aware > 0.7)) this.known = me.hidden
    if (me.hidden < 0) this.known = -1
    this.hid = me.hidden
    if (this.slow > 0) this.slow -= dt
    if (this.stun > 0) { this.stun -= dt; this.v = 0; this.atk = 0; return }
    const k = (this.slow > 0 ? 0.35 : 1) * (1 + 0.12 * w.threat)
    if (this.grace > 0) { // asleep where it stands for the first moments of the run, unless you walk right into it
      this.grace -= dt; this.v = 0; this.look = Math.sin(this.st * 0.4) * 0.3
      if (!(see && d < 5)) return
      this.grace = 0
    }
    // a light shone full in its face: it knows exactly where you are
    if (me.light && me.hidden < 0 && !me.safe && w.beam(this.x, 2.0, this.z) > 0.3 && w.map.los(this.x, this.z, me.x, me.z) && this.state !== 'chase' && this.state !== 'windup') { this.aware = 1; this.lx = me.x; this.lz = me.z; this.lt = 0; this.set('chase'); w.cue(this, 'alert') }
    this.look *= 1 - Math.min(1, dt * 2)

    switch (this.state) {
      case 'patrol': case 'investigate': case 'search': {
        if (this.state === 'search' && (this.searchT -= dt) <= 0) { this.set('patrol'); this.pick(w); break }
        if (see) this.aware = Math.min(1.2, this.aware + dt * w.diff.react * (0.45 + 2.4 * Math.max(0, 1 - d / 16)))
        else this.aware = Math.max(0, this.aware - dt * 0.15)
        if (this.aware >= 1 && see) { this.set('chase'); w.cue(this, 'alert'); break }
        if (see && this.aware > 0.3 && this.state !== 'investigate') this.go('investigate', me.x, me.z)
        this.listen(w)
        if (this.sniff >= 0) { // standing at a locker, listening at the door
          this.v = 0; const L = w.lockers[this.sniff]; this.face(L.x, L.z, dt * 4)
          if (this.st > 1.8) { if (me.hidden === this.sniff) { this.known = this.sniff; this.set('locker') } else { this.sniff = -1; this.st = 0 } }
          break
        }
        if (this.wait > 0) { this.wait -= dt; this.v = 0; this.look = Math.sin(this.st * 1.3) * 0.9; break }
        const v = this.state === 'patrol' ? w.diff.walk * k * (0.85 + 0.25 * Math.sin(this.st * 0.37)) : w.diff.walk * k * 1.45
        const left = this.travel(w, this.tx, this.tz, v, dt)
        if (this.door >= 0) { w.force(this.door, false); w.cue(this, 'creak'); this.wait = 0.7; break } // it just opens doors when nothing is up
        if (left > 0.7) {
          if (this.state === 'search') w.lockers.forEach((L, i) => { // passing a locker while searching: it may stop and listen at it
            if (this.sniff < 0 && !this.checked.has(i) && Math.hypot(L.x - this.x, L.z - this.z) < 1.5) { this.checked.add(i); if (w.rand() < w.diff.check * (1 + w.threat)) { this.sniff = i; this.st = 0 } }
          })
          break
        }
        if (this.state === 'investigate') { this.lx = this.tx; this.lz = this.tz; this.lt = 0; this.lvx = this.lvz = 0; this.goSearch(w); this.searchT *= 0.6; break }
        if (this.state === 'search') { if (left < 0) { this.set('patrol'); this.pick(w) } else { this.wander(w); this.wait = 1 + w.rand() * 1.8 } break }
        this.wait = 1 + w.rand() * 3; if (w.rand() < 0.15) this.look = 0; this.pick(w)
        break
      }
      case 'chase': {
        if (me.safe) { this.set('pound'); this.bangs = 0; break }
        if (me.hidden >= 0) { if (this.known >= 0) this.set('locker'); else this.goSearch(w); break }
        if (!see && this.lt > 2.6 * w.diff.persist) { this.goSearch(w); break }
        const t = Math.min(this.lt, 1.2), px = see ? me.x : this.lx + this.lvx * t, pz = see ? me.z : this.lz + this.lvz * t
        const tx = w.map.cellAt(px, pz) >= 0 ? px : this.lx, tz = w.map.cellAt(px, pz) >= 0 ? pz : this.lz
        this.travel(w, tx, tz, w.diff.chase * k * Math.min(1, 0.5 + this.st * 0.7), dt)
        if (this.door >= 0) { this.doorE = this.door; this.resume = 'chase'; this.bangs = 0; this.set('bash'); break }
        if (see && d < 1.8) { this.set('windup'); w.cue(this, 'growl') }
        break
      }
      case 'windup': {
        this.v = 0; this.face(me.x, me.z, dt * 8); this.atk = Math.min(1, this.st / 0.55)
        if (this.st >= 0.55) {
          this.atk = 0
          if (d < 2.3 && me.hidden < 0 && !me.safe && w.map.los(this.x, this.z, me.x, me.z)) { w.hit(this, w.diff.hit, 'claw'); this.set('recoil') }
          else { w.cue(this, 'miss'); this.set('chase') }
        }
        break
      }
      case 'recoil': { // after a blow it steps back a moment: the player's chance to run
        const dx = this.x - me.x, dz = this.z - me.z, l = Math.hypot(dx, dz) || 1
        this.travel(w, this.x + (dx / l) * 1.5, this.z + (dz / l) * 1.5, 0.7, dt); this.face(me.x, me.z, dt * 5)
        if (this.st > 1.9) { if (see) this.set('chase'); else this.goSearch(w) }
        break
      }
      case 'bash': { // a shut door between it and you: three blows and it is through
        this.v = 0
        if (this.st > 0.42 * (this.bangs + 1)) { this.bangs++; w.cue(this, 'bang') }
        if (this.bangs >= 3) { w.force(this.doorE, true); this.set(this.resume) }
        break
      }
      case 'locker': {
        if (me.hidden !== this.known) { this.set(see ? 'chase' : 'search'); this.checked.clear(); this.searchT = 6; break }
        const L = w.lockers[this.known], fx = L.x + Math.sin(L.yaw) * 0.95, fz = L.z + Math.cos(L.yaw) * 0.95
        if (Math.hypot(fx - this.x, fz - this.z) > 0.45) { this.travel(w, fx, fz, w.diff.chase * k * 0.8, dt); if (this.door >= 0) w.force(this.door, true); this.st = 0; break }
        this.v = 0; this.face(L.x, L.z, dt * 6); this.atk = Math.min(1, this.st / 0.8)
        if (this.st > 0.8) { this.atk = 0; w.pull(this.known); w.hit(this, Math.round(w.diff.hit * 0.85), 'drag'); this.known = -1; this.set('recoil') }
        break
      }
      case 'pound': { // you sealed yourself in: it beats on the door, then loses interest
        const sc = w.map.L.edge.findIndex((k2, e) => k2 === SAFE && w.map.sealed[e] === 1 && Math.hypot(edgeMid(w.map.W, e).x - me.x, edgeMid(w.map.W, e).z - me.z) < CELL * 2.5)
        if (!me.safe) { this.set(see ? 'chase' : 'search'); break }
        if (sc >= 0) {
          const m = edgeMid(w.map.W, sc), left = this.travel(w, m.x, m.z, w.diff.walk * k * 1.5, dt)
          if (left >= 0 && Math.hypot(m.x - this.x, m.z - this.z) < 1.6) { this.v = 0; if (this.st > 0.7 * (this.bangs + 1)) { this.bangs++; w.cue(this, 'bang') } }
        }
        if (this.bangs >= 5 || this.st > 9) { this.aware = 0.4; this.set('patrol'); this.pick(w); this.wait = 2 }
        break
      }
    }
  }
}

/* ------------------------------------------------------------------ E-09, the porcelain one ------------------------------------------------------------------ */

export const WATCH_POSES = 5

export class Watcher extends Creature {
  readonly kind = 'watcher' as const
  protected readonly who = 'watcher' as const
  /** seconds since the player last saw it */
  unseen = 0
  /** the player sees it right now */
  watched = false
  frozen = 0
  private moved = 0; private rest = 0; private scrapeT = 0; private stuck = 0

  spawn(w: AIWorld) { const c = this.far(w, 7, 11); if (c < 0) return; this.place(w.map, c); this.shown = true; this.set('stalk'); this.pose = Math.floor(w.rand() * WATCH_POSES) }
  zap(secs: number) { this.frozen = secs + 1; this.slow = secs }

  update(w: AIWorld, dt: number) {
    if (this.state === 'off') return
    this.st += dt
    const see = this.shown && w.seen(this), me = w.me
    this.watched = see
    if (see) this.unseen = 0; else this.unseen += dt
    this.v = 0
    if (this.frozen > 0) { this.frozen -= dt; if (this.frozen <= 0) this.set('relocate'); return }
    switch (this.state) {
      case 'rest': if ((this.rest -= dt) <= 0 && !see) this.set('stalk'); break
      case 'stalk': {
        if (!see) { // never seen moving: a new pose each time it has crept a little, and it keeps its face on you
          if (this.moved > 0.8) { this.pose = (this.pose + 1 + Math.floor(w.rand() * (WATCH_POSES - 1))) % WATCH_POSES; this.moved = 0 }
          this.face(me.x, me.z, 1)
        }
        if (me.safe || me.hidden >= 0 || me.dead) { if (this.st > 14) this.set('relocate'); break }
        if (see || this.unseen < 0.12) break
        const d = this.dist(w)
        if (d < 1.3) { if (this.unseen > 0.3) { w.hit(this, w.diff.snap, 'snap'); this.set('relocate') } break }
        const x0 = this.x, z0 = this.z, left = this.travel(w, me.x, me.z, w.diff.watch * (1 + 0.2 * w.threat), dt, 0.3)
        if (this.door >= 0) { w.force(this.door, false); w.cue(this, 'creak') }
        if (left < 0) { if ((this.stuck += dt) > 6) this.set('relocate') } else this.stuck = 0
        if (d - 1.05 < Math.hypot(this.x - x0, this.z - z0)) { this.x = x0; this.z = z0 } // never closer than an arm's length unless it strikes
        const step = Math.hypot(this.x - x0, this.z - z0); this.moved += step
        if (step > 0 && (this.scrapeT -= dt) <= 0) { this.scrapeT = 0.32; w.cue(this, 'scrape') }
        this.face(me.x, me.z, 1)
        break
      }
      case 'relocate': // gone the moment nobody is looking, somewhere far, to wait
        if (see) break
        { const c = this.far(w, 9, 18); if (c >= 0) this.place(w.map, c) }
        this.rest = 14 + w.rand() * 12; this.pose = Math.floor(w.rand() * WATCH_POSES); this.set('rest')
        break
    }
  }
}

/* ------------------------------------------------------------------ E-22, the crawler ------------------------------------------------------------------ */

export class Crawler extends Creature {
  readonly kind = 'crawler' as const
  protected readonly who = 'crawler' as const
  /** time the beam has held it */
  burn = 0
  protected stride = 0.7
  private lurkT = 0; private fx = 0; private fz = 0

  wake(w: AIWorld) { if (this.state !== 'off') return; this.set('lurk'); this.lurkT = 8 + w.rand() * 10 }
  zap(secs: number) { this.slow = secs; this.stun = 0.6; if (this.state === 'hunt') this.burn = 9 } // it bolts on its next step

  update(w: AIWorld, dt: number) {
    if (this.state === 'off') return
    this.st += dt
    const me = w.me, m = w.map
    if (this.slow > 0) this.slow -= dt
    if (this.stun > 0) { this.stun -= dt; this.v = 0; return }
    switch (this.state) {
      case 'lurk': {
        this.shown = false; this.v = 0
        const loud = w.noises.some((n) => n.r > 9) ? 2.5 : 1
        if ((this.lurkT -= dt * loud * (1 + 0.5 * w.threat)) > 0) break
        if (me.safe || me.hidden >= 0 || me.dead || w.lit(me.x, me.z) > 0.35) { this.lurkT = 4; break }
        // out of a duct where it can, else any dark corridor out of sight, three to five cells away
        const c = this.far(w, 3, 5); if (c < 0) { this.lurkT = 5; break }
        let x = m.center(c).x, z = m.center(c).z
        for (const e of m.L.vents) { const [a, b] = m.cells(e); if (a === c || b === c) { const mid = edgeMid(m.W, e); x = (x + mid.x) / 2; z = (z + mid.z) / 2; break } }
        this.x = x; this.z = z; this.shown = true; this.burn = 0; this.set('hunt'); w.cue(this, 'emerge')
        break
      }
      case 'hunt': {
        if (me.safe || me.hidden >= 0 || me.dead) { this.flee(w); break }
        const b = w.beam(this.x, 0.5, this.z)
        this.burn = b > 0.2 ? this.burn + dt * (0.6 + b) : Math.max(0, this.burn - dt * 0.4)
        if (this.burn > 0.6) { w.cue(this, 'screech'); this.flee(w); break }
        const d = this.dist(w), lit = w.lit(this.x, this.z)
        const v = w.diff.crawl * (this.slow > 0 ? 0.35 : 1) * (1 + 0.15 * w.threat) * (0.6 + 0.6 * Math.abs(Math.sin(this.st * 2.7))) * (lit > 0.5 ? 0.3 : 1)
        // it never comes straight: a jittering, side-to-side scuttle
        const s = Math.sin(this.st * 4.3) * Math.min(0.6, d * 0.12), dx = me.x - this.x, dz = me.z - this.z, l = Math.hypot(dx, dz) || 1
        const tx = me.x - (dz / l) * s, tz = me.z + (dx / l) * s
        this.travel(w, m.cellAt(tx, tz) >= 0 ? tx : me.x, m.cellAt(tx, tz) >= 0 ? tz : me.z, v, dt, 0.28)
        if (d < 1.15) { w.hit(this, w.diff.bite, 'bite'); this.flee(w); break }
        if (this.st > 24) this.flee(w)
        break
      }
      case 'flee': {
        const left = this.travel(w, this.fx, this.fz, 6.2, dt, 0.28)
        if (this.st > 2.6 || left < 0 || left < 0.5) { this.set('lurk'); this.shown = false; const [a, b] = w.diff.lurk; this.lurkT = a + w.rand() * (b - a) }
        break
      }
    }
  }
  private flee(w: AIWorld) {
    this.set('flee'); const c = this.far(w, 5, 12), p = c >= 0 ? w.map.center(c) : { x: this.x, z: this.z }; this.fx = p.x; this.fz = p.z
  }
}
