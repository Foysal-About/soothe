import * as THREE from 'three'
import { height, jungleK, waterLevel } from './terrain'
import type { NetState } from '../net/state'

/**
 * The jungle's night ghost. One screen runs its brain (the same one that runs Paapie); the other eases to what it sends (`gs` state,
 * `gx`/`gz` position, `gt` the slot it is after), so both see one ghost.
 *
 * A state machine: hidden -> stalk (follows, faint) / watch (stands between the trees) / ambush (appears ahead) / search (goes to where
 * it last heard or saw you, checks hiding places) -> hunt (chases) -> attack ("Boo!", you are frozen, see Game) -> retreat (fades,
 * repositions). It does not know where you are: it hears running (far) and brisk steps (near), sees flashlights (far) and bodies in the
 * dark (near), and loses you when you go quiet, dark or hide. It remembers where it found people, which hiding places get used and
 * where people keep sprinting, and searches those first. Flares drive it off; a decoy draws it; a flashlight in its face makes it
 * flinch. Outside Nightfall it runs the `AMBIENT` profile: it simply knows where you are and chases within 22 m (the old ghost).
 */
export const GHOST = { HUNT: 1.8, CHASE: 3.6, SEE: 22, LOSE: 36, CATCH: 1.1 }
export const G = { HIDDEN: 0, STALK: 1, WATCH: 2, SEARCH: 3, HUNT: 4, AMBUSH: 5, ATTACK: 6, RETREAT: 7 } as const
export type GhostState = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7
export interface GhostProfile { horror: boolean; hunt: number; chase: number; search: number; hear: number; see: number; aggr: number; cool: [number, number] }
export const AMBIENT: GhostProfile = { horror: false, hunt: GHOST.HUNT, chase: GHOST.CHASE, search: GHOST.HUNT, hear: 0, see: GHOST.SEE, aggr: 0, cool: [10, 14] }
/** one of the two of you, as the brain sees it */
export interface Body { p: THREE.Vector3; s: number; yaw: number; speed: number; light: boolean; hide: number; frozen: boolean; safe: boolean }
type Pt = { x: number; z: number }
export interface GhostCtx { bodies: Body[]; night: number; hides?: Pt[]; /** circles that block its sight (walls, closed doors, trunks), not its hearing */ blockers?: { x: number; z: number; r: number }[]; flare?: Pt | null; decoy?: Pt | null; route?: Pt | null; force?: 'hunt' | 'ambush' | null }
export interface GhostEvents { appear(slot: number): void; chase(slot: number): void; boo(slot: number): void; lost(): void; state?(s: GhostState, prev: GhostState, slot: number): void }

const angDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
const ground = (x: number, z: number) => Math.max(height(x, z), waterLevel(x, z))
const rnd = (a: number, b: number) => a + Math.random() * (b - a)
/** how visible the ghost is in each state */
const ALPHA = [0, 0.22, 0.95, 0.55, 1, 1, 1, 0]

export class Ghost {
  readonly group = new THREE.Group()
  readonly pos = new THREE.Vector3(0, -100, 0)
  state: GhostState = 0
  target = 0 // slot it is after
  profile: GhostProfile = AMBIENT
  private authority = true
  private yaw = 0; private alpha = 0; private t = 0; private stT = 0; private cool = 6; private dur = 0; private perT = 0
  private net = { x: 0, z: 0, vx: 0, vz: 0, t: 0, init: false }
  private sent = { t: 0, x: 0, z: 0, s: 0 as GhostState, g: 0 }
  private body: THREE.Mesh; private bodyMat: THREE.MeshStandardMaterial; private glow: THREE.Sprite; private base: Float32Array
  private wisps: THREE.Sprite[] = []
  private ice: THREE.Sprite[] = []
  // what it knows: the last place it sensed its quarry, how sure it is of each of you, and its memories
  private last: Pt | null = null; private lastT = 0
  private aware = [0, 0]
  private goal: Pt | null = null
  private flinchT = 0; private flinchCool = 0
  /** hiding places it has learned (index -> how often it caught someone there or saw them use it), sprinting heard per 30 m cell, places it found you */
  readonly hideUse = new Map<number, number>(); readonly heat = new Map<string, number>(); readonly seen: Pt[] = []
  ev: GhostEvents | null = null
  constructor() {
    // a sheet: round head, a flared skirt with a wavy hem (moved per frame), two dark eyes, a little "o" mouth
    const prof: THREE.Vector2[] = []
    for (let i = 0; i <= 10; i++) { const a = (i / 10) * Math.PI / 2; prof.push(new THREE.Vector2(Math.sin(a) * 0.42 + 0.0001, 1.55 + Math.cos(a) * 0.42 - 0.42)) }
    for (let i = 1; i <= 10; i++) { const k = i / 10; prof.push(new THREE.Vector2(0.42 + k * k * 0.3, 1.13 - k * 1.1)) }
    const geo = new THREE.LatheGeometry(prof.reverse(), 28)
    this.base = (geo.attributes.position.array as Float32Array).slice()
    this.bodyMat = new THREE.MeshStandardMaterial({ color: '#eef6ff', emissive: '#9fd8ff', emissiveIntensity: 0.55, roughness: 0.6, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide })
    this.body = new THREE.Mesh(geo, this.bodyMat); this.body.renderOrder = 5; this.group.add(this.body)
    const dark = new THREE.MeshBasicMaterial({ color: '#141824', transparent: true, opacity: 0 })
    for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), dark); e.scale.set(1, 1.5, 0.6); e.position.set(s * 0.14, 1.42, 0.38); this.group.add(e) }
    const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.022, 6, 14), dark); mouth.position.set(0, 1.24, 0.4); this.group.add(mouth)
    for (const s of [-1, 1]) { const arm = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), this.bodyMat); arm.scale.set(1.4, 0.6, 0.7); arm.position.set(s * 0.5, 0.98, 0.1); arm.rotation.z = s * 0.5; this.group.add(arm) }
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d')!, g = x.createRadialGradient(32, 32, 0, 32, 32, 32)
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.4, 'rgba(255,255,255,.3)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64)
    const tex = new THREE.CanvasTexture(c), add = (col: string) => new THREE.SpriteMaterial({ map: tex, color: col, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })
    this.glow = new THREE.Sprite(add('#a8dcff')); this.glow.scale.set(3.4, 3.4, 1); this.glow.position.y = 1.0; this.group.add(this.glow)
    for (let i = 0; i < 6; i++) { const w = new THREE.Sprite(add('#cfeaff')); w.scale.setScalar(0.5); this.wisps.push(w) }
    for (let i = 0; i < 2; i++) { const s = new THREE.Sprite(add('#8fd8ff')); s.visible = false; this.ice.push(s) }
    this.group.visible = false
  }
  /** wisps live in world space (a trail), so they go in the scene beside the group */
  attach(scene: THREE.Object3D) { scene.add(...this.parts) }
  /** everything it puts in the scene (hidden while you are away in a destination) */
  get parts(): THREE.Object3D[] { return [this.group, ...this.wisps, ...this.ice] }
  /** an icy glow round someone the ghost has frozen (0 me, 1 my partner); null hides it */
  chill(i: number, p: THREE.Vector3 | null) {
    const s = this.ice[i]; s.visible = !!p; if (!p) return
    s.position.set(p.x, p.y + 1, p.z); s.scale.set(2.2, 2.8, 1); (s.material as THREE.SpriteMaterial).opacity = 0.5 + 0.2 * Math.sin(this.t * 6 + i)
  }

  setAuthority(a: boolean) { if (a !== this.authority) { this.authority = a; this.net.init = false } }
  get visible() { return this.alpha > 0.01 }
  /** forget everything (a new Nightfall run) and go away */
  reset(cool = 6) { this.go(0); this.cool = cool; this.last = null; this.goal = null; this.aware = [0, 0]; this.hideUse.clear(); this.heat.clear(); this.seen.length = 0 }
  /** distance from the ghost to a point (horizontal) */
  dist(p: Pt) { return Math.hypot(p.x - this.pos.x, p.z - this.pos.z) }

  /** the brain (authority only) */
  private brain(dt: number, c: GhostCtx) {
    const pf = this.profile, H = pf.horror
    const ppl = c.bodies.filter((b) => !b.frozen && !b.safe && jungleK(b.p.x, b.p.z) > 0.15 && b.p.y - height(b.p.x, b.p.z) < 3) // flying high: out of its reach
    const active = c.night > 0.6 && ppl.length > 0
    this.stT += dt; this.flinchT -= dt; this.flinchCool -= dt
    // sprinting anywhere in the jungle is remembered, even while it is away
    if (H) for (const b of ppl) if (b.speed > 3.5) { const k = `${Math.floor(b.p.x / 30)},${Math.floor(b.p.z / 30)}`; this.heat.set(k, (this.heat.get(k) ?? 0) + dt) }
    if (this.state === G.HIDDEN) {
      this.cool -= dt
      if (!active || (this.cool > 0 && !c.force)) return
      this.spawn(ppl, c); return
    }
    if (this.state === G.ATTACK) { if (this.stT > 1.6) this.go(G.RETREAT); return }
    if (this.state === G.RETREAT) { if (this.stT > 1.5) { this.go(G.HIDDEN); this.cool = rnd(...pf.cool) * (1 - 0.5 * pf.aggr) } return }
    if (!active) { if (this.state === G.HUNT) this.ev?.lost(); this.go(G.RETREAT); return } // out of the jungle (or dawn): it lets you go
    // a flare: it will not go near the light
    if (c.flare && this.dist(c.flare) < 10) { this.go(G.RETREAT); return }
    this.perceive(dt, ppl, c)
    const tq = ppl.find((q) => q.s === this.target) ?? ppl[0]
    if (tq.s !== this.target && this.state === G.HUNT) { this.target = tq.s; this.aware[tq.s] = Math.max(this.aware[tq.s], 1) }
    const d = this.dist(tq.p), sure = this.aware[tq.s] >= 1
    if (c.force === 'hunt' && this.state !== G.HUNT) { this.target = tq.s; this.last = { x: tq.p.x, z: tq.p.z }; this.lastT = this.t; this.go(G.HUNT); return }
    switch (this.state) {
      case G.STALK: { // follow at 16-22 m, faint and quiet
        if (sure && H) { this.go(G.HUNT); return }
        if (!H && d < pf.see) { this.go(G.HUNT); return }
        if (this.stT > this.dur) { if (H && Math.random() < 0.35 + 0.4 * pf.aggr) this.ambushAhead(tq, c); else this.go(G.RETREAT); return }
        if (d > 22) this.move(dt, tq.p.x, tq.p.z, pf.hunt * 1.2); else if (d < 14) this.move(dt, this.pos.x * 2 - tq.p.x, this.pos.z * 2 - tq.p.z, pf.hunt * 0.6)
        return
      }
      case G.WATCH: { // stands between the trees, looking
        this.yaw += angDiff(this.yaw, Math.atan2(tq.p.x - this.pos.x, tq.p.z - this.pos.z)) * (1 - Math.exp(-dt * 3))
        if (d < 11 || this.flinchT > 0) { if (Math.random() < 0.55 + 0.4 * pf.aggr) { this.last = { x: tq.p.x, z: tq.p.z }; this.lastT = this.t; this.go(G.HUNT) } else this.go(G.RETREAT); return }
        if (this.stT > this.dur) this.go(Math.random() < 0.5 ? G.RETREAT : G.STALK)
        return
      }
      case G.AMBUSH: { if (this.stT > 0.7) { this.last = { x: tq.p.x, z: tq.p.z }; this.lastT = this.t; this.go(G.HUNT) } return }
      case G.SEARCH: {
        if (sure || (!H && d < pf.see)) { this.go(G.HUNT); return }
        if (c.decoy && this.dist(c.decoy) > 2) this.goal = { ...c.decoy }
        if (!this.goal) this.goal = this.nextLook(c) ?? { x: tq.p.x, z: tq.p.z }
        if (!H) this.goal = { x: tq.p.x, z: tq.p.z } // the meadow ghost simply knows
        if (this.dist(this.goal) < 1.5) {
          // at the spot: look into hiding places close by; someone inside is found
          const found = ppl.find((b) => b.hide >= 0 && c.hides && this.dist(c.hides[b.hide]) < 3)
          if (found) { this.hideUse.set(found.hide, (this.hideUse.get(found.hide) ?? 0) + 2); this.target = found.s; this.last = { x: found.p.x, z: found.p.z }; this.lastT = this.t; this.aware[found.s] = 2; this.go(G.HUNT); return }
          this.goal = this.nextLook(c)
        } else this.move(dt, this.goal.x, this.goal.z, pf.search)
        if (this.stT > (H ? 26 : 1e9)) this.go(G.RETREAT)
        return
      }
      case G.HUNT: {
        if (!H) { // the meadow ghost: outrun it and it falls back to drifting after you
          if (d > GHOST.LOSE) { this.go(G.SEARCH); this.ev?.lost(); return }
        } else if (this.t - this.lastT > 3.5) { this.ev?.lost(); this.go(G.SEARCH); this.goal = this.last ? { ...this.last } : null; return }
        if (d < GHOST.CATCH && Math.abs(tq.p.y + 1 - this.pos.y) < 2 && (tq.hide < 0 || this.aware[tq.s] >= 2)) { this.go(G.ATTACK); return } // a hiding place it has looked into is no shelter
        const to = H && !sure && this.last ? this.last : tq.p
        if (H && !sure && this.last && this.dist(this.last) < 1.2) { this.ev?.lost(); this.go(G.SEARCH); this.goal = this.nextLook(c); return }
        this.move(dt, to.x, to.z, pf.chase * (this.flinchT > 0 ? 0.45 : 1) * (d > 45 ? 1.3 : 1))
        return
      }
    }
  }

  /** five times a second: what it can hear and see of each of you */
  private perceive(dt: number, ppl: Body[], c: GhostCtx) {
    const pf = this.profile
    this.perT -= dt; if (this.perT > 0) return
    this.perT = 0.2
    for (const b of ppl) {
      const d = this.dist(b.p)
      if (!pf.horror) { if (d < pf.see) { this.aware[b.s] = 2; this.last = { x: b.p.x, z: b.p.z }; this.lastT = this.t } continue }
      // a flashlight pointed straight at it, close: it flinches and slows for a moment
      if (b.light && d < 10 && this.flinchCool <= 0 && Math.abs(angDiff(b.yaw, Math.atan2(this.pos.x - b.p.x, this.pos.z - b.p.z))) < 0.35) { this.flinchT = 1.2; this.flinchCool = 8 }
      if (b.hide >= 0 && c.hides) { // hiding: invisible unless it is right there; it may notice which place got used
        if (d < 30 && Math.random() < 0.05) this.hideUse.set(b.hide, (this.hideUse.get(b.hide) ?? 0) + 1)
        if (d > 2.2) { this.aware[b.s] = Math.max(0, this.aware[b.s] - 0.35); continue }
      }
      const noise = b.speed > 3.5 ? 1 : b.speed > 2.4 ? 0.45 : b.speed > 0.5 ? 0.15 : 0
      const hearR = 34 * noise * pf.hear, seeR = (b.light ? 30 : 8) * pf.see
      if (d < seeR && (d < 1.6 || !this.blocked(b.p, c.blockers))) { this.aware[b.s] = 2; this.last = { x: b.p.x, z: b.p.z }; this.lastT = this.t }
      else if (d < hearR) {
        this.aware[b.s] = Math.min(2, this.aware[b.s] + 0.55)
        const e = d * 0.15; this.last = { x: b.p.x + rnd(-e, e), z: b.p.z + rnd(-e, e) }; this.lastT = this.t // a sound: roughly from there
      } else this.aware[b.s] = Math.max(0, this.aware[b.s] - 0.2)
      if (this.aware[b.s] >= 2 && this.state !== G.HUNT) { this.target = b.s; this.seen.push({ x: b.p.x, z: b.p.z }); if (this.seen.length > 10) this.seen.shift() }
    }
  }

  /** is the straight line from it to p cut by a wall, a closed door or a trunk? (circles that hold either end do not count) */
  blocked(p: Pt, bl?: { x: number; z: number; r: number }[]) {
    if (!bl) return false
    const ax = this.pos.x, az = this.pos.z, dx = p.x - ax, dz = p.z - az, L = dx * dx + dz * dz; if (L < 1e-6) return false
    const x0 = Math.min(ax, p.x), x1 = Math.max(ax, p.x), z0 = Math.min(az, p.z), z1 = Math.max(az, p.z)
    for (const c of bl) {
      if (c.x + c.r < x0 || c.x - c.r > x1 || c.z + c.r < z0 || c.z - c.r > z1) continue
      if ((c.x - ax) ** 2 + (c.z - az) ** 2 < c.r * c.r || (c.x - p.x) ** 2 + (c.z - p.z) ** 2 < c.r * c.r) continue
      const t = Math.max(0, Math.min(1, ((c.x - ax) * dx + (c.z - az) * dz) / L)), ex = ax + dx * t - c.x, ez = az + dz * t - c.z
      if (ex * ex + ez * ez < c.r * c.r * 0.8) return true
    }
    return false
  }

  /** where to look next while searching: a well-used hiding place nearby, a place it found you before, a cell where you keep running */
  private nextLook(c: GhostCtx): Pt | null {
    let best: Pt | null = null, bs = -1
    c.hides?.forEach((h, i) => { const d = this.dist(h); if (d > 2 && d < 30) { const s = (this.hideUse.get(i) ?? 0) * 3 + Math.random() - d * 0.04; if (s > bs) { bs = s; best = h } } })
    for (const p of this.seen) { const d = this.dist(p); if (d > 3 && d < 40) { const s = 1.5 + Math.random() - d * 0.04; if (s > bs) { bs = s; best = p } } }
    for (const [k, n] of this.heat) { const [cx, cz] = k.split(',').map(Number), p = { x: cx * 30 + 15, z: cz * 30 + 15 }, d = this.dist(p); if (d > 4 && d < 60) { const s = Math.min(3, n * 0.3) + Math.random() - d * 0.03; if (s > bs) { bs = s; best = p } } }
    return best
  }

  /** out of nothing: stalk from behind, watch from the trees, or ambush ahead on your way */
  private spawn(ppl: Body[], c: GhostCtx) {
    const pf = this.profile
    // the noisiest of you draws it more often
    const pick = ppl.length > 1 && ppl[1].speed > ppl[0].speed + 1 ? ppl[1] : ppl[Math.floor(Math.random() * ppl.length)]
    this.target = pick.s; this.aware = [0, 0]; this.goal = null
    if (!pf.horror) { if (this.place(pick.p, 18, 26, null)) { this.last = { x: pick.p.x, z: pick.p.z }; this.lastT = this.t; this.go(G.SEARCH) } else this.cool = 2; return }
    if (c.decoy) { if (this.place(c.decoy, 14, 20, null)) { this.goal = { ...c.decoy }; this.go(G.SEARCH); return } }
    if (c.force === 'ambush') { this.ambushAhead(pick, c); return }
    const r = Math.random()
    if (r < 0.2 + 0.3 * pf.aggr) { this.ambushAhead(pick, c); return }
    if (r < 0.55) { if (this.place(pick.p, 24, 32, null)) { this.dur = rnd(4, 7); this.go(G.WATCH) } else this.cool = 2; return }
    if (r < 0.75 && this.heat.size) { const g = this.nextLook(c); if (g && this.place(g, 6, 12, null)) { this.goal = g; this.go(G.SEARCH); return } }
    const back = pick.yaw + Math.PI
    if (this.place(pick.p, 32, 40, back)) { this.dur = rnd(18, 35); this.go(G.STALK) } else this.cool = 2
  }
  private ambushAhead(b: Body, c: GhostCtx) {
    const dir = c.route ? Math.atan2(c.route.x - b.p.x, c.route.z - b.p.z) : b.yaw
    if (this.place(b.p, 13, 19, dir)) this.go(G.AMBUSH); else this.go(G.RETREAT)
  }
  /** put it somewhere in the jungle d0..d1 from p (around `dir` if given) */
  private place(p: Pt, d0: number, d1: number, dir: number | null) {
    for (let i = 0; i < 16; i++) {
      const a = dir === null ? Math.random() * 6.283 : dir + rnd(-0.6, 0.6), d = rnd(d0, d1), x = p.x + Math.sin(a) * d, z = p.z + Math.cos(a) * d
      if (jungleK(x, z) > 0.4) { this.pos.set(x, ground(x, z) + 0.9, z); this.yaw = Math.atan2(p.x - x, p.z - z); return true }
    }
    return false
  }
  private go(s: GhostState) {
    const was = this.state; this.state = s; this.stT = 0
    if (s === was) return
    if (was === G.HIDDEN && s !== G.RETREAT) this.ev?.appear(this.target)
    if (s === G.HUNT) this.ev?.chase(this.target)
    if (s === G.ATTACK) this.ev?.boo(this.target)
    this.ev?.state?.(s, was, this.target)
  }
  private move(dt: number, x: number, z: number, speed: number) {
    const dx = x - this.pos.x, dz = z - this.pos.z, d = Math.hypot(dx, dz); if (d < 1e-3) return
    const step = Math.min(d, speed * dt); this.pos.x += (dx / d) * step; this.pos.z += (dz / d) * step
    this.yaw += angDiff(this.yaw, Math.atan2(dx, dz)) * (1 - Math.exp(-dt * 5))
  }

  /** per frame on both screens */
  update(dt: number, c: GhostCtx, camPos: THREE.Vector3) {
    this.t += dt
    if (this.authority) this.brain(dt, c)
    else if (this.net.init) { // ease toward where the brain says it is (a little ahead, by its speed)
      const n = this.net, age = Math.min(0.3, performance.now() / 1000 - n.t), k = 1 - Math.exp(-dt * 8)
      const tx = n.x + n.vx * age, tz = n.z + n.vz * age, dx = tx - this.pos.x, dz = tz - this.pos.z
      this.pos.x += dx * k; this.pos.z += dz * k; if (Math.hypot(dx, dz) > 0.05) this.yaw += angDiff(this.yaw, Math.atan2(dx, dz)) * k
    }
    if (!this.authority) this.stT += dt
    const want = this.state === G.ATTACK ? Math.max(0, 1 - this.stT / 1.6) : ALPHA[this.state] * (this.profile.horror || this.state === G.HIDDEN || this.state === G.RETREAT ? 1 : 1 / Math.max(0.2, ALPHA[this.state]))
    this.alpha += (want - this.alpha) * (1 - Math.exp(-dt * (this.state === G.AMBUSH ? 12 : want > this.alpha ? 1.4 : 2.5)))
    if (this.alpha < 0.01 && this.state === G.HIDDEN) this.alpha = 0
    const vis = this.alpha > 0.01; this.group.visible = vis
    for (const w of this.wisps) w.visible = vis
    if (!vis) return
    // float: bob over the ground (or water), lean into the chase, a lunge on "boo"
    const gy = ground(this.pos.x, this.pos.z) + 0.75 + Math.sin(this.t * 2.1) * 0.18
    this.pos.y += (gy - this.pos.y) * (1 - Math.exp(-dt * 4))
    const boo = this.state === G.ATTACK ? Math.sin(Math.min(1, this.stT / 0.35) * Math.PI) : 0
    this.group.position.copy(this.pos); this.group.rotation.set(this.state === G.HUNT ? 0.25 : 0.05, this.yaw, Math.sin(this.t * 1.3) * 0.06)
    this.group.scale.setScalar(1 + boo * 0.45)
    const flick = 0.85 + 0.15 * Math.sin(this.t * 7.3) * Math.sin(this.t * 3.1)
    this.bodyMat.opacity = 0.78 * this.alpha * flick; this.bodyMat.emissiveIntensity = 0.55 + boo * 1.2
    for (const ch of this.group.children) { const m = (ch as THREE.Mesh).material as THREE.Material | undefined; if (m && m !== this.bodyMat && 'opacity' in m && !(ch instanceof THREE.Sprite)) m.opacity = this.alpha }
    ;(this.glow.material as THREE.SpriteMaterial).opacity = 0.45 * this.alpha * flick
    // the hem ripples
    const p = this.body.geometry.attributes.position as THREE.BufferAttribute, b = this.base
    for (let i = 0; i < p.count; i++) {
      const y = b[i * 3 + 1]; if (y > 0.75) continue
      const x = b[i * 3], z = b[i * 3 + 2], a = Math.atan2(z, x), w = (0.75 - y) / 0.75
      p.setXYZ(i, x * (1 + 0.06 * w * Math.sin(a * 5 + this.t * 4)), y + 0.07 * w * Math.sin(a * 7 - this.t * 5), z * (1 + 0.06 * w * Math.sin(a * 5 + this.t * 4)))
    }
    p.needsUpdate = true
    // a trail of wisps behind it
    this.wisps.forEach((w, i) => {
      const k = ((this.t * 0.9 + i / this.wisps.length) % 1), back = 0.4 + k * 2.2
      w.position.set(this.pos.x - Math.sin(this.yaw) * back + Math.sin(this.t + i) * 0.2, this.pos.y + 0.35 + k * 0.6, this.pos.z - Math.cos(this.yaw) * back)
      ;(w.material as THREE.SpriteMaterial).opacity = this.alpha * 0.35 * (1 - k); w.scale.setScalar(0.35 + k * 0.6)
    })
    void camPos
  }

  /** what the other screen needs: only when it changed (or a 1 s heartbeat while it is out), from the brain's screen */
  payload(now: number): Partial<NetState> | null {
    if (!this.authority) return null
    const s = this.sent, moved = Math.hypot(this.pos.x - s.x, this.pos.z - s.z)
    if (this.state === 0 && s.s === 0) return null
    const due = this.state !== s.s || this.target !== s.g || now - s.t > 1 || (now - s.t > 0.1 && moved > 0.05)
    if (!due) return null
    s.t = now; s.x = this.pos.x; s.z = this.pos.z; s.s = this.state; s.g = this.target
    return { gs: this.state, gx: this.pos.x, gz: this.pos.z, gt: this.target }
  }
  /** what the brain's screen sent */
  receive(s: NetState) {
    if (this.authority || s.gs === undefined) return
    const n = this.net, now = performance.now() / 1000, x = s.gx ?? 0, z = s.gz ?? 0
    if (!n.init || this.state === 0 || Math.hypot(x - this.pos.x, z - this.pos.z) > 10) { this.pos.set(x, ground(x, z) + 0.9, z); n.vx = n.vz = 0; n.init = true }
    else if (now - n.t > 0.02) { n.vx = (x - n.x) / (now - n.t); n.vz = (z - n.z) / (now - n.t) }
    n.x = x; n.z = z; n.t = now
    const gs = (s.gs ?? 0) as GhostState, gt = s.gt ?? 0
    if (gs !== this.state || gt !== this.target) { this.target = gt; this.go(gs) }
  }
}
