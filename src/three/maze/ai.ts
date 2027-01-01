// What hunts you in Silent Maze. Pure (no three.js): the mode gives them an AIWorld each frame and draws them from their
// state; ai.test.ts drives them headless.
//
//  Hunter   the map's hunter (the tall one, the Tenant, the Wardens, the raptor...). A state machine:
//             IDLE → PATROL → INVESTIGATE → CHASE → ATTACK → SEARCH (→ IDLE)
//           It walks the maze by flow fields (never through walls), hears footsteps, doors and gunfire by path distance,
//           builds awareness while it sees you, chases with prediction, opens or bashes shut doors, strikes in reach,
//           searches where it lost you, and grows faster, sharper and more persistent as the run goes on (`threat`).
//  Watcher  (hospital) moves only while unobserved, and fast. Seen means in view, in line of sight and lit.
//  Crawler  (ducts) lurks, comes out in dark corridors, flees a beam held on it, bites and runs.
import { CELL, DOOR, OPEN, WALL, edgeMid, edgeOf, nbOf } from './gen'
import type { MazeMap, Who } from './map'
import type { Diff, HunterDef } from './config'

export type Kind = 'hunter' | 'watcher' | 'crawler'
export type HState = 'idle' | 'patrol' | 'investigate' | 'chase' | 'attack' | 'search'
export type Cue = 'alert' | 'growl' | 'step' | 'bang' | 'creak' | 'scrape' | 'miss' | 'hiss' | 'screech' | 'search' | 'emerge'
export interface Noise { x: number; z: number; r: number }
export interface Me {
  x: number; z: number; vx: number; vz: number
  crouch: boolean
  /** the flashlight is on and has charge */
  light: boolean
  dead: boolean
}
export interface AIWorld {
  map: MazeMap; me: Me; diff: Diff
  /** 0..1: rage. Grows with time survived and access items found; everything sharpens with it */
  threat: number
  noises: Noise[]
  /** cells the player passed through lately (newest last) */
  heat: number[]
  /** how lit a point is by the maze's lamps, 0..1 */
  lit(x: number, z: number): number
  /** how strongly the flashlight beam falls on a point, 0..1 (cone, range, line of sight) */
  beam(x: number, y: number, z: number): number
  /** the player can see this creature right now (in view, in line of sight, lit) */
  seen(c: Creature): boolean
  rand(): number
  hit(c: Creature, dmg: number, how: 'claw' | 'snap' | 'bite'): void
  cue(c: Creature, s: Cue): void
  /** a creature opens a shut door (loud: bashed in) */
  force(e: number, loud: boolean): void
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
  /** the plasma gun: slowed, and briefly stunned */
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
  /** 0..1: how hard it is after you (bodies and sound read it) */
  get hot() { return 0 }
  abstract update(w: AIWorld, dt: number): void
  /** a plasma bolt hit it */
  zap(secs: number) { this.slow = secs; this.stun = 2.2 }

  protected face(tx: number, tz: number, k: number) { this.yaw += angDiff(this.yaw, Math.atan2(tx - this.x, tz - this.z)) * Math.min(1, k) }

  /**
   * Walk toward a point through the maze at v m/s, cutting corners where the body fits and lining up on doorways.
   * Returns the path length left (m), or -1 when there is no way there. A shut door ahead stops it and sets `door`.
   * `turn` (rad/s) caps how fast it can swing round: a body that cannot turn slows right down on a corner.
   */
  protected travel(w: AIWorld, tx: number, tz: number, v: number, dt: number, r = 0.34, turn = 0): number {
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
      const want = Math.atan2(dx, dz), off = angDiff(this.yaw, want)
      let s = Math.min(d, v * dt)
      if (turn > 0) { this.yaw += Math.max(-turn * dt, Math.min(turn * dt, off)); s *= Math.max(0.22, Math.cos(Math.min(Math.PI / 2, Math.abs(off)))) }
      else this.yaw += off * Math.min(1, dt * 7)
      this.x += (dx / d) * s; this.z += (dz / d) * s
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

/* ------------------------------------------------------------------ the hunter ------------------------------------------------------------------ */

export class Hunter extends Creature {
  readonly kind = 'hunter' as const
  protected readonly who = 'stalker' as const
  declare state: HState | 'off'
  readonly spec: HunterDef
  /** 0..1+: how sure it is that something is there (1 = it charges) */
  aware = 0
  /** looking round while it stands (radians, for the head) */
  look = 0
  /** beating on a shut door (bodies pound it) */
  bashing = false
  private struck = false
  private lx = 0; private lz = 0; private lt = 99; private lvx = 0; private lvz = 0
  private tx = 0; private tz = 0; private wait = 0; private searchT = 0; private doorT = 0; private bangs = 0

  constructor(spec: HunterDef) { super(); this.spec = spec; this.stride = (spec.body === 'beast' ? 2.3 : 1.95) * spec.scale }

  get chasing() { return this.state === 'chase' || this.state === 'attack' }
  get hot() { return this.chasing ? 1 : this.state === 'investigate' ? 0.4 : 0 }

  /** placed somewhere and standing still (IDLE) for `secs` before it starts its rounds */
  spawn(w: AIWorld, c: number, secs: number) { this.place(w.map, c); this.shown = true; this.set('idle'); this.wait = secs; this.aware = 0 }
  /** it senses roughly where you are (the director's nudge, a lift alarm): it comes to look, unless it is already after you */
  sense(w: AIWorld, x: number, z: number, exact = false) {
    if (this.state === 'off' || this.chasing) return
    const j = exact ? 0 : CELL * 0.8, tx = x + (w.rand() - 0.5) * j * 2, tz = z + (w.rand() - 0.5) * j * 2
    const ok = w.map.cellAt(tx, tz) >= 0
    this.go('investigate', ok ? tx : x, ok ? tz : z); this.aware = Math.max(this.aware, 0.5); w.cue(this, 'search')
  }

  /** it sees the player: in front of it (or very close), within a range set by their light, in line of sight */
  sees(w: AIWorld): boolean {
    const me = w.me; if (me.dead) return false
    const dx = me.x - this.x, dz = me.z - this.z, d = Math.hypot(dx, dz)
    let range = me.light ? 24 : w.lit(me.x, me.z) > 0.3 ? 14 : 6.5
    if (me.crouch) range *= 0.65
    range *= this.spec.sight * w.diff.sight * (1 + 0.25 * w.threat)
    if (d > range) return false
    if (d > 2.2 && Math.abs(angDiff(this.yaw, Math.atan2(dx, dz))) > this.spec.fov) return false
    return w.map.los(this.x, this.z, me.x, me.z)
  }

  private go(s: HState, x: number, z: number) { this.set(s); this.tx = x; this.tz = z; this.wait = 0 }
  private chase(w: AIWorld) { this.set('chase'); this.aware = 1; this.doorT = 0; w.cue(this, 'alert') }
  /** the next patrol point: junctions and rooms, more and more often where the player has been lately */
  private pick(w: AIWorld) {
    const m = w.map, R = w.rand, mc = m.cellAt(w.me.x, w.me.z), here = this.cell(m), fm = mc >= 0 ? m.flow(mc, 'stalker') : null
    for (let tries = 0; tries < 40; tries++) {
      const c = w.heat.length && R() < 0.25 + 0.55 * w.threat ? w.heat[Math.floor(R() * w.heat.length)] : Math.floor(R() * m.N)
      if (c === here || (fm && fm[c] >= 0 && fm[c] < 2 && w.threat < 0.6)) continue
      if (open(m, c) < 3 && m.L.room[c] < 0 && R() < 0.6) continue
      if (m.flow(c, 'stalker')[here] < 0) continue
      const p = m.center(c); this.tx = p.x + (R() - 0.5) * 1.2; this.tz = p.z + (R() - 0.5) * 1.2; return
    }
  }
  private goSearch(w: AIWorld, k = 1) {
    this.set('search'); this.searchT = (10 + w.rand() * 8) * w.diff.persist * (1 + 0.4 * w.threat) * k; this.wait = 0
    // it guesses: a little further along the way the player was heading
    const g = Math.min(2.2, this.lt + 0.8), x = this.lx + this.lvx * g, z = this.lz + this.lvz * g
    if (w.map.cellAt(x, z) >= 0 && w.map.los(this.lx, this.lz, x, z)) { this.tx = x; this.tz = z } else { this.tx = this.lx; this.tz = this.lz }
  }
  /** while searching: a cell or three from where it lost you */
  private wander(w: AIWorld) {
    const m = w.map, lc = m.cellAt(this.lx, this.lz); if (lc < 0) return
    const f = m.flow(lc, 'stalker'), cand: number[] = []
    for (let c = 0; c < m.N; c++) if (f[c] >= 1 && f[c] <= 3) cand.push(c)
    if (!cand.length) return
    const p = m.center(cand[Math.floor(w.rand() * cand.length)]); this.tx = p.x + (w.rand() - 0.5); this.tz = p.z + (w.rand() - 0.5)
  }
  /** sounds by walking distance: the loudest one in reach draws it (INVESTIGATE) */
  private listen(w: AIWorld) {
    const m = w.map, here = this.cell(m); if (here < 0) return
    let best: { x: number; z: number; k: number } | null = null
    for (const n of w.noises) {
      const nc = m.cellAt(n.x, n.z); if (nc < 0) continue
      const steps = m.flow(nc, 'sound')[here]; if (steps < 0) continue
      const reach = (n.r * w.diff.hear * this.spec.hear * (1 + 0.3 * w.threat)) / CELL, k = 1 - steps / Math.max(0.01, reach)
      if (k > 0 && (!best || k > best.k)) best = { x: n.x, z: n.z, k }
    }
    if (!best) return
    this.aware = Math.min(0.95, this.aware + 0.12 + 0.25 * best.k)
    if (this.state !== 'investigate' || best.k > 0.5) { if (this.state !== 'investigate') w.cue(this, 'search'); this.go('investigate', best.x, best.z) }
  }
  /** sight and sound while it is not chasing; true when it has just started a chase */
  private perceive(w: AIWorld, dt: number, see: boolean, d: number): boolean {
    if (see) this.aware = Math.min(1.2, this.aware + dt * w.diff.react * (0.5 + 2.6 * Math.max(0, 1 - d / 15)) * (1 + 0.5 * w.threat))
    else this.aware = Math.max(0, this.aware - dt * 0.12)
    if (see && (this.aware >= 1 || d < 3)) { this.chase(w); return true }
    if (see && this.aware > 0.3 && this.state !== 'investigate') { this.go('investigate', w.me.x, w.me.z); w.cue(this, 'search') }
    this.listen(w)
    return false
  }
  /** at a shut door: the tall ones open it in a moment, the raptor beats it in. True while busy with it */
  private atDoor(w: AIWorld, dt: number, calm: boolean): boolean {
    if (this.door < 0) { this.doorT = 0; this.bashing = false; this.bangs = 0; return false }
    const need = this.spec.door * (calm ? 1.8 : 1), bash = this.spec.door > 0.6
    this.v = 0; this.bashing = bash
    if (this.doorT === 0 && !bash) w.cue(this, 'creak')
    this.doorT += dt
    if (bash && this.doorT > 0.45 * (this.bangs + 1)) { this.bangs++; w.cue(this, 'bang') }
    if (this.doorT >= need) { w.force(this.door, bash); this.doorT = 0; this.bashing = false; this.bangs = 0 }
    return true
  }

  update(w: AIWorld, dt: number) {
    if (this.state === 'off') return
    this.st += dt
    const me = w.me, d = this.dist(w), see = this.sees(w), S = this.spec
    if (see) { this.lx = me.x; this.lz = me.z; this.lt = 0; this.lvx = me.vx; this.lvz = me.vz } else this.lt += dt
    if (this.slow > 0) this.slow -= dt
    if (this.stun > 0) { this.stun -= dt; this.v = 0; this.atk = 0; this.bashing = false; return }
    const k = (this.slow > 0 ? 0.4 : 1) * w.diff.speed * (1 + 0.3 * w.threat)
    // a light held full in its face: it knows exactly where you are
    if (!this.chasing && me.light && !me.dead && w.beam(this.x, 2.0 * S.scale, this.z) > 0.3 && w.map.los(this.x, this.z, me.x, me.z)) { this.lx = me.x; this.lz = me.z; this.lt = 0; this.chase(w) }
    this.look *= 1 - Math.min(1, dt * 2)

    switch (this.state) {
      case 'idle': {
        this.v = 0; this.look = Math.sin(this.st * 0.9) * 0.9
        if (this.perceive(w, dt, see, d)) break
        if (this.state === 'idle' && (this.wait -= dt) <= 0) { this.set('patrol'); this.pick(w) }
        break
      }
      case 'patrol': case 'investigate': case 'search': {
        if (this.perceive(w, dt, see, d)) break
        if (this.state === 'search' && (this.searchT -= dt) <= 0) { this.set('idle'); this.wait = 1.5 + w.rand() * 2; break }
        if (this.wait > 0) { this.wait -= dt; this.v = 0; this.look = Math.sin(this.st * 1.3) * 0.9; break }
        const v = this.state === 'patrol' ? S.walk * k * (0.9 + 0.15 * Math.sin(this.st * 0.37)) : S.walk * k * (this.state === 'investigate' ? 1.6 : 1.25)
        const left = this.travel(w, this.tx, this.tz, v, dt)
        if (this.atDoor(w, dt, true)) break
        if (left > 0.7) break
        if (this.state === 'investigate') { this.lx = this.tx; this.lz = this.tz; this.lt = 0; this.lvx = this.lvz = 0; this.goSearch(w, 0.6); break }
        if (this.state === 'search') { if (left < 0) { this.set('patrol'); this.pick(w) } else { this.wander(w); this.wait = 0.8 + w.rand() * 1.6 } break }
        this.wait = 1 + w.rand() * 2.5 * (1 - 0.6 * w.threat); this.pick(w)
        break
      }
      case 'chase': {
        if (me.dead) { this.goSearch(w); break }
        if (!see && this.lt > S.persist * w.diff.persist * (1 + 0.5 * w.threat)) { this.goSearch(w); break }
        const t = Math.min(this.lt, 1.2), px = see ? me.x : this.lx + this.lvx * t, pz = see ? me.z : this.lz + this.lvz * t
        const ok = w.map.cellAt(px, pz) >= 0
        this.travel(w, ok ? px : this.lx, ok ? pz : this.lz, S.run * k * Math.min(1, 0.55 + this.st * 0.6), dt, 0.34, S.turn)
        if (this.atDoor(w, dt, false)) break
        if (see && d < S.reach * 0.85) { this.set('attack'); this.struck = false; w.cue(this, 'growl') }
        break
      }
      case 'attack': {
        const wind = S.windup / (1 + 0.25 * w.threat)
        this.face(me.x, me.z, dt * 8)
        if (!this.struck) {
          this.v = 0; this.atk = Math.min(1, this.st / wind)
          if (this.st >= wind) {
            this.struck = true; this.atk = 0
            if (d < S.reach + 0.35 && !me.dead && w.map.los(this.x, this.z, me.x, me.z)) w.hit(this, Math.round(S.dmg * w.diff.dmg), 'claw')
            else w.cue(this, 'miss')
          }
          break
        }
        if (this.st < wind + 0.6) { const dx = this.x - me.x, dz = this.z - me.z, l = Math.hypot(dx, dz) || 1; this.travel(w, this.x + (dx / l), this.z + (dz / l), 0.8, dt); this.face(me.x, me.z, dt * 5) } // it steps back a moment: the player's chance to run
        else this.v = 0
        if (this.st >= wind + S.recover * (1 - 0.3 * w.threat)) { if (see) this.set('chase'); else this.goSearch(w) }
        break
      }
    }
  }
}

/* ------------------------------------------------------------------ the porcelain one ------------------------------------------------------------------ */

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
  get hot() { return this.state === 'stalk' ? 0.6 : 0 }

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
        if (me.dead) { if (this.st > 14) this.set('relocate'); break }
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

/* ------------------------------------------------------------------ the crawler ------------------------------------------------------------------ */

export class Crawler extends Creature {
  readonly kind = 'crawler' as const
  protected readonly who = 'crawler' as const
  /** time the beam has held it */
  burn = 0
  protected stride = 0.7
  private lurkT = 0; private fx = 0; private fz = 0

  wake(w: AIWorld) { if (this.state !== 'off') return; this.set('lurk'); this.lurkT = 8 + w.rand() * 10 }
  zap(secs: number) { this.slow = secs; this.stun = 0.6; if (this.state === 'hunt') this.burn = 9 } // it bolts on its next step
  get hot() { return this.state === 'hunt' ? 0.8 : 0 }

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
        if (me.dead || w.lit(me.x, me.z) > 0.35) { this.lurkT = 4; break }
        // out of a duct where it can, else any dark corridor out of sight, three to five cells away
        const c = this.far(w, 3, 5); if (c < 0) { this.lurkT = 5; break }
        let x = m.center(c).x, z = m.center(c).z
        for (const e of m.L.vents) { const [a, b] = m.cells(e); if (a === c || b === c) { const mid = edgeMid(m.W, e); x = (x + mid.x) / 2; z = (z + mid.z) / 2; break } }
        this.x = x; this.z = z; this.shown = true; this.burn = 0; this.set('hunt'); w.cue(this, 'emerge')
        break
      }
      case 'hunt': {
        if (me.dead) { this.flee(w); break }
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
