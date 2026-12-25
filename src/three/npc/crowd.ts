// The crowd: turns the shared plan (plan.ts) into people you can see. Only those near a player get a body; the rest
// carry on as pure functions of the clock and cost nothing. A body walks toward where the plan says its person should
// be, steps round other people, trunks and walls, sits on real seats, holds a phone or a rod, talks with its hands in a
// conversation, laughs, waves, notices you, greets you, steps aside, and stops to talk when you ask.
import * as THREE from 'three'
import { POSTURES, applyEmote, springPose, zeroPose, clone, Blink, swimNow, type Pose, type Posture } from '../../character/pose'
import { gait } from '../../character/gait'
import type { AvatarFrame } from '../../character/rig'
import { ROAD_W, anyPathDist, height, roadDist, waterDepth, waterLevel } from '../terrain'
import type { Solid } from '../vegetation'
import type { Bench } from '../garden'
import { PEOPLE, TRAIT, type Person } from './people'
import { HUB_DEFS, standable, type Hub, type HubKind, type Phase } from './places'
import { NavGrid } from './nav'
import { Planner, blankState, hash, turnAt, type NpcState } from './plan'
import { buildBody, buildDog, propMesh, type Baked, type Body, type PropKind } from './body'
import { LEGS, type Puppy } from '../../character/proc/Puppy'
import { answer, chatter, farewell, greeting, menu, opener, reaction, type Ctx, type Option } from './dialogue'

const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt))
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))

/** what the game tells the crowd each frame */
export interface CrowdCtx {
  me: THREE.Vector3; meSpeed: number; meYaw: number; meBusy: boolean
  pal: THREE.Vector3 | null; palSpeed: number; palName: string | null; palPerched: boolean
  pup: THREE.Vector3 | null
  camera: THREE.Camera
  phase: Phase; weather: string; season: string
  /** sun shadows on (bodies near the camera cast them) */
  shadows: boolean
  /** the meadow is resting (a destination, Nightfall): nobody is drawn */
  off: boolean
}
/** the talk prompt: the person you could talk to now */
export interface TalkTarget { id: number; name: string; tag: string }
/** an open conversation, as the dialogue panel shows it */
export interface TalkView { id: number; name: string; tag: string; trait: string; line: string; options: Option[]; done: boolean }


/** a place worth recommending, with a reason */
export interface Tip { name: string; x: number; z: number; why: string }

class Agent {
  readonly p: Person
  st: NpcState = blankState()
  body: Body | null = null
  readonly pos = new THREE.Vector3(); yaw = 0; vx = 0; vz = 0; speed = 0
  shown = false
  post: Posture = 'stand'; seatK = 0
  /** sitting: the seat, and the spot in front of it they sat down from (and will stand up to) */
  seatAt: { x: number; y: number; z: number; yaw: number } | null = null; standAt = { x: 0, z: 0 }
  pose: Pose = clone(POSTURES.stand); vel = zeroPose(); tgt: Pose = clone(POSTURES.stand); blink = new Blink(0.2)
  walkW = 0; phase = Math.random() * 6; swimW = 0; swimming = false; swimCycle = 0; lookYaw = 0; lookPitch = 0; turnLean = 0; speedLean = 0; prevYaw = 0; t = Math.random() * 10
  emote: { n: string; t: number; d: number; loop?: boolean } | null = null
  /** stopped by a player: facing (x, z) until `until` (performance seconds) */
  hold: { x: number; z: number; until: number; remote: boolean } | null = null
  bubble: { text: string; until: number; kind: 'say' | 'chat' } | null = null
  greetT = -1e9; reactT = -1e9; petT = -1e9; nGreet = 0
  prop: PropKind | null = null; propObj: THREE.Mesh | null = null
  acc = 0; frame = 0; lastTurn = -1; lastVoice = -1; dist = 1e9
  /** trunks and walls within a few metres (refreshed twice a second) */
  solids: Solid[] = []
  /** a dog walker's dog: trots at their side, sits when they stop */
  dog: (Baked & { pup: Puppy; group: THREE.Group }) | null = null
  dogPos = new THREE.Vector3(); dogYaw = 0; dogV = 0; dogMoved = 0; dogDt = 0; dogStill = 0; dogGh = [0, 0, 0, 0]
  constructor(p: Person) { this.p = p }
}

export class Crowd {
  readonly group = new THREE.Group()
  readonly planner: Planner
  readonly agents: Agent[] = PEOPLE.map((p) => new Agent(p))
  /** bodies allowed at once (set by the game from the device and the frame-rate governor) */
  budget = 14
  /** radius inside which people are drawn, and inside which they move every frame */
  visR = 72; fullR = 28; shadowR = 20
  /** set by the game */
  benches: Bench[] = []
  solids: Solid[] = []
  tips: Tip[] = []
  /** a conversation started or ended with someone (the partner's screen holds them too) */
  onTalk?: (id: number, on: boolean) => void
  /** for the sounds: someone speaks (a turn in a group, a laugh, a greeting, an answer to you) or a walker's dog barks, at head height */
  onVoice?: (kind: 'talk' | 'laugh' | 'greet' | 'reply' | 'bark', x: number, y: number, z: number, id: number, len: number) => void
  /** for the sounds: a footfall of someone near and in view; power 0 walk .. 1 sprint */
  onStep?: (x: number, y: number, z: number, power: number) => void
  /** a player is in a conversation (the chatter around fades back) */
  get chatting() { return !!this.talking }
  /** a person was spoken to for the first time (progress) */
  onMet?: (name: string) => void

  near: TalkTarget | null = null
  private talking: { a: Agent; used: Set<string>; n: number; ctx: Ctx } | null = null
  private grids = new Map<string, NavGrid>()
  private cache = new Map<number, Body>() // built bodies, kept a while after someone walks out of range
  private wanted: Agent[] = []; private scanT = 0; private buildGap = 0
  private frustum = new THREE.Frustum(); private m4 = new THREE.Matrix4(); private sph = new THREE.Sphere()
  private tmp = new THREE.Vector3(); private tmp2 = new THREE.Vector3()
  private layer: HTMLDivElement | null = null; private tags: HTMLDivElement[] = []
  private ball: THREE.Mesh
  private met: Record<string, number> = {}
  private mobile: boolean; private frameN = 0; private lastBubble = 0
  /** until when people may appear in plain view (just arrived somewhere: everyone should already be there) */
  private fresh = 0; private lastMe = new THREE.Vector3(1e9, 0, 0)
  private ctx!: CrowdCtx

  constructor(mobile: boolean, phaseAt: (T: number) => Phase, wet: () => boolean) {
    this.mobile = mobile
    this.planner = new Planner(phaseAt, wet, (h) => this.grid(h))
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 9), new THREE.MeshStandardMaterial({ color: '#f7f1e0', roughness: 0.5 }))
    this.ball.castShadow = true; this.ball.visible = false; this.group.add(this.ball)
    try { this.met = JSON.parse(localStorage.getItem('soothe-npc-met') ?? '{}') ?? {} } catch { this.met = {} }
  }

  /** speech bubbles and name tags live in a DOM layer over the canvas (a few divs, moved each frame; no React) */
  attach(canvas: HTMLCanvasElement) {
    const L = document.createElement('div')
    Object.assign(L.style, { position: 'absolute', inset: '0', pointerEvents: 'none', overflow: 'hidden', zIndex: '4' })
    L.setAttribute('aria-hidden', 'true')
    for (let i = 0; i < 5; i++) {
      const d = document.createElement('div')
      Object.assign(d.style, { position: 'absolute', left: '0', top: '0', maxWidth: '210px', padding: '6px 11px', borderRadius: '14px', background: 'rgba(251,246,234,.93)', color: '#34503b', font: '600 13px/1.3 Gabarito, system-ui, sans-serif', boxShadow: '0 6px 18px -8px rgba(40,60,45,.55)', whiteSpace: 'normal', textAlign: 'center', opacity: '0', transition: 'opacity .25s', willChange: 'transform' })
      L.appendChild(d); this.tags.push(d)
    }
    canvas.insertAdjacentElement('afterend', L); this.layer = L
  }

  /** the walking grid of a place: built once, the first time someone there needs a route (a few ms) */
  private grid(h: Hub): NavGrid | null {
    let g = this.grids.get(h.key)
    if (!g) {
      const R = h.r + 10, near = this.solids.filter((s) => (s.x - h.x) ** 2 + (s.z - h.z) ** 2 < (R + s.r + 2) ** 2)
      // footpaths are the easy way (people keep to them); the middle of a road is avoided. Filled a few rows per frame (update)
      g = new NavGrid(h.x, h.z, R, h.r > 30 ? 1.3 : 1.0, standable, (x, z) => (roadDist(x, z) < ROAD_W - 0.6 ? 1.5 : anyPathDist(x, z) < 1.4 ? 0.65 : 1), near, 0.38, true)
      this.grids.set(h.key, g)
    }
    return g.done ? g : null
  }
  /** a person can be drawn once their place's walking grid is ready (their routes, and so their positions, are final) */
  private ready(a: Agent) { const g = this.grids.get(a.p.hub); return a.p.hub === 'road' || a.p.hub === 'paths' || !!g?.done }

  /* ------------------------------------------------------------------ every frame ------------------------------------------------------------------ */

  update(dt: number, T: number, c: CrowdCtx) {
    this.ctx = c; this.frameN++
    const now = performance.now() / 1000
    if (c.me.distanceToSquared(this.lastMe) > 15 * 15) { this.fresh = now + 2; this.scanT = 0 } // a jump (travel, a cinematic, the start)
    this.lastMe.copy(c.me)
    if (c.off) { for (const a of this.agents) if (a.shown) this.hide(a); this.ball.visible = false; this.near = null; this.fresh = now + 2; this.bubbles(now); return }
    // who is near enough to matter (twice a second): the people of nearby places, and anyone passing by
    if ((this.scanT -= dt) <= 0) { this.scanT = 0.5; this.scan(T, c) }
    // build at most one body per frame (one every few frames on a phone): the nearest first
    for (const g of this.grids.values()) if (!g.done) { g.step(this.mobile ? 2.5 : 4); break } // one place's grid at a time, a slice per frame
    if (--this.buildGap <= 0) { const a = this.wanted.find((q) => !q.body && this.ready(q)); if (a) { this.embody(a, T); this.buildGap = this.mobile ? 4 : 1 } }
    this.m4.multiplyMatrices(c.camera.projectionMatrix, c.camera.matrixWorldInverse); this.frustum.setFromProjectionMatrix(this.m4)
    for (const a of this.wanted) if (a.body && this.ready(a)) this.step(a, dt, T, now)
    this.volley(T)
    this.pickTalk(c)
    this.bubbles(now)
  }

  private scan(T: number, c: CrowdCtx) {
    const cand: Agent[] = [], R = this.visR + 25
    const close = (x: number, z: number, r: number) => Math.min((x - c.me.x) ** 2 + (z - c.me.z) ** 2, c.pal ? (x - c.pal.x) ** 2 + (z - c.pal.z) ** 2 : 1e12) < (R + r) ** 2
    const hubs = new Set(HUB_DEFS.filter((h) => close(h.x, h.z, h.r)).map((h) => h.key))
    for (const a of this.agents) {
      const routeKind = a.p.hub === 'road' || a.p.hub === 'paths'
      if (!routeKind && !hubs.has(a.p.hub)) { if (a.shown) this.hide(a); continue }
      this.planner.state(a.p, T, a.st)
      const x = a.shown ? a.pos.x : a.st.x, z = a.shown ? a.pos.z : a.st.z
      a.dist = Math.min(Math.hypot(x - c.me.x, z - c.me.z), c.pal ? Math.hypot(x - c.pal.x, z - c.pal.z) : 1e9)
      if ((a.st.mode === 'hidden' && !a.shown) || a.dist > this.visR + (a.shown ? 8 : 0)) { if (a.shown && a.dist > this.visR + 8) this.hide(a); continue }
      cand.push(a)
    }
    cand.sort((a, b) => a.dist - b.dist)
    const keep = cand.slice(0, this.budget)
    for (const a of keep) { const x = a.shown ? a.pos.x : a.st.x, z = a.shown ? a.pos.z : a.st.z; a.solids = this.solids.filter((q) => Math.abs(q.x - x) < q.r + 9 && Math.abs(q.z - z) < q.r + 9) }
    for (const a of this.wanted) if (!keep.includes(a) && a.shown) this.hide(a)
    this.wanted = keep
    // forget bodies nobody has been near for a while (keep a few spare, so walking back and forth does not rebuild)
    const spare = this.budget + (this.mobile ? 2 : 6) // a body is about 2.3 MB of vertices: phones keep few spares
    if (this.cache.size > spare) {
      const ids = [...this.cache.keys()].filter((id) => !keep.some((a) => a.p.id === id)).sort((i, j) => this.agents[j].dist - this.agents[i].dist)
      for (const id of ids.slice(0, this.cache.size - spare)) { const b = this.cache.get(id)!; b.dispose(); this.cache.delete(id); const a = this.agents[id]; if (a.body === b) { a.body = null; a.propObj = null; a.prop = null; a.dog?.dispose(); a.dog = null } }
    }
  }

  private embody(a: Agent, T: number) {
    let b = this.cache.get(a.p.id)
    if (!b) { b = buildBody(a.p); this.cache.set(a.p.id, b) }
    a.body = b
    if (a.p.role === 'dogwalker' && !a.dog) a.dog = buildDog(a.p.id)
    this.planner.state(a.p, T, a.st)
    this.snap(a)
  }
  /** put someone exactly where the plan has them (first seen, or out of sight and far behind) */
  private snap(a: Agent) {
    const s = a.st; a.pos.set(s.x, height(s.x, s.z), s.z); a.yaw = s.yaw; a.vx = a.vz = 0; a.speed = 0; a.walkW = 0
    a.post = s.mode === 'at' ? (s.post as Posture) : 'stand'; a.seatK = 0; a.seatAt = null
    if (s.mode === 'at' && s.post === 'perch') { const seat = this.seatFor(a, s); if (seat) { a.seatAt = seat; a.standAt.x = s.x; a.standAt.z = s.z; a.seatK = 1; a.pos.set(seat.x, seat.y, seat.z); a.yaw = seat.yaw } else a.post = 'stand' }
    Object.assign(a.pose, POSTURES[a.post]); a.vel = zeroPose()
    a.swimming = s.mode === 'at' && s.act === 'swim'
    if (a.dog) { a.dogPos.set(a.pos.x - Math.sin(a.yaw) * 0.9, a.pos.y, a.pos.z - Math.cos(a.yaw) * 0.9); a.dogYaw = a.yaw }
  }
  private hide(a: Agent) { if (a.body) { this.group.remove(a.body.rig.root) } if (a.dog) this.group.remove(a.dog.group); a.shown = false; if (a.bubble) a.bubble = null }

  /* ------------------------------------------------------------------ one person ------------------------------------------------------------------ */

  private step(a: Agent, dt: number, T: number, now: number) {
    const c = this.ctx, s = this.planner.state(a.p, T, a.st), body = a.body!, rig = body.rig
    if (a.hold && now > a.hold.until) a.hold = null
    // gone home or out of the place: indoors (a door) at once; along a way out, only when nobody is looking
    if (s.mode === 'hidden' && !a.hold) {
      if (!a.shown) return
      const away = s.spot?.kind !== 'door'
      if (!away || a.dist > 40 || !this.inView(a)) { this.hide(a); return }
    }
    if (!a.shown) { // (re)appearing
      if (s.mode === 'hidden') return
      if (now > this.fresh && a.dist < 30 && this.inView(a) && s.mode === 'at' && s.spot?.kind !== 'door') return // never pop up in plain sight
      this.snap(a); this.group.add(rig.root); if (a.dog) this.group.add(a.dog.group); a.shown = true
    }
    a.t += dt
    // ---- where to go: the plan's point (a friend walks at your side), or stay put while a player talks to you
    let tx = s.x, tz = s.z, faceYaw = s.yaw
    if (s.mode === 'walk' && a.p.pal !== undefined && s.group?.members.includes(a.p.pal)) { const side = a.p.id < a.p.pal ? 0.36 : -0.36; tx += Math.cos(s.yaw) * side; tz -= Math.sin(s.yaw) * side }
    if (s.mode === 'hidden') { const e = s.slot ?? { x: s.x, z: s.z }; const dx = e.x - (s.hub?.x ?? e.x), dz = e.z - (s.hub?.z ?? e.z), l = Math.hypot(dx, dz) || 1; tx = a.pos.x + (dx / l) * 3; tz = a.pos.z + (dz / l) * 3 } // keep walking out
    const arrived0 = s.mode === 'at' && Math.hypot(tx - a.pos.x, tz - a.pos.z) < 0.4
    // a swim: wade out to deep water, round in slow circles, swim back before leaving
    if (s.mode === 'at' && s.act === 'swim' && s.spot?.water) {
      const w = s.spot.water, inT = clamp((T - s.t0) / 10, 0, 1), outT = clamp((s.t1 - T) / 8, 0, 1), k = Math.min(inT, outT)
      const ang = T * 0.12 + a.p.id, cx = w.x + Math.cos(ang) * 3.2, cz = w.z + Math.sin(ang) * 3.2
      tx = s.x + (cx - s.x) * k; tz = s.z + (cz - s.z) * k
    }
    if (a.hold) { tx = a.pos.x; tz = a.pos.z }
    // ---- steering: toward the point, round people, trunks and walls
    const dx = tx - a.pos.x, dz = tz - a.pos.z, d = Math.hypot(dx, dz)
    if (d > 26 && !this.inView(a)) { this.snap(a); return } // far behind and out of sight: catch up instantly
    const seated = a.seatK > 0.01
    let want = 0
    if (!seated && !a.hold) {
      if (s.mode === 'walk' || s.mode === 'hidden') want = Math.max(s.mode === 'hidden' ? a.p.walk : s.speed, 0) * (1 + clamp((d - 1.2) / 4, 0, 0.9))
      else want = Math.min(Math.max(a.p.walk, d * 0.9), d * 2.2) // ease into the spot
      if (d < 0.05) want = 0
      want = Math.min(want, s.act === 'jog' ? 3.6 : 2.6)
    }
    let ux = d > 1e-4 ? dx / d : 0, uz = d > 1e-4 ? dz / d : 0
    if (want > 0) {
      let px = 0, pz = 0
      const nearGoal = d < 1.2
      for (const o of this.wanted) { // other people: keep a comfortable distance
        if (o === a || !o.shown) continue
        const ox = a.pos.x - o.pos.x, oz = a.pos.z - o.pos.z, od = Math.hypot(ox, oz), R = nearGoal ? 0.45 : 0.8
        if (od < R && od > 1e-3) { px += (ox / od) * (R - od) * 2.5; pz += (oz / od) * (R - od) * 2.5 }
      }
      for (const q of [c.me, c.pal]) { if (!q) continue // players: step aside
        const ox = a.pos.x - q.x, oz = a.pos.z - q.z, od = Math.hypot(ox, oz)
        if (od < 1.3 && od > 1e-3) { px += (ox / od) * (1.3 - od) * 4; pz += (oz / od) * (1.3 - od) * 4 }
      }
      if (!nearGoal) for (const so of a.solids) { // trunks and walls the route did not know about
        const ox = a.pos.x - so.x, oz = a.pos.z - so.z, R = so.r + 0.42
        if (Math.abs(ox) > R || Math.abs(oz) > R) continue
        const od = Math.hypot(ox, oz); if (od < R && od > 1e-3) { const k = (R - od) * 5, tg = ux * -oz / od + uz * ox / od > 0 ? 1 : -1; px += (ox / od) * k + (-oz / od) * tg * k * 0.6; pz += (oz / od) * k + (ox / od) * tg * k * 0.6 }
      }
      ux += px; uz += pz; const l = Math.hypot(ux, uz); if (l > 1e-4) { ux /= l; uz /= l }
    }
    a.vx = damp(a.vx, ux * want, want > a.speed ? 4.5 : 6, dt); a.vz = damp(a.vz, uz * want, want > a.speed ? 4.5 : 6, dt)
    // an arrived person settles exactly on the spot (no hovering a hand's width off a seat or out of a ring)
    if (arrived0 && !a.hold) { a.pos.x = damp(a.pos.x, tx, 6, dt); a.pos.z = damp(a.pos.z, tz, 6, dt) }
    const nx = a.pos.x + a.vx * dt, nz = a.pos.z + a.vz * dt
    if (!seated && (waterDepth(nx, nz) < 0.8 || s.act === 'swim' || a.swimming)) { a.pos.x = nx; a.pos.z = nz }
    a.speed = Math.hypot(a.vx, a.vz)
    // ---- posture: stand to walk; at the spot, its posture (sitting down onto a bench or stool, lying on a towel)
    const mine = !!a.seatAt && s.mode === 'at' && s.post === 'perch' && !!s.slot && Math.hypot(a.standAt.x - s.slot.x, a.standAt.z - s.slot.z) < 0.05 // still on the seat the plan gives
    const arrived = mine || (s.mode === 'at' && Math.hypot(tx - a.pos.x, tz - a.pos.z) < 0.5 && a.speed < 0.5)
    let post: Posture = arrived ? (s.post as Posture) : 'stand'
    const seat = arrived && s.post === 'perch' && !a.hold?.remote ? this.seatFor(a, s) : null
    if (s.post === 'perch' && arrived && !seat) post = 'stand' // someone (a player) took the seat: stand beside it
    if (seat && !mine) { a.seatAt = seat; a.standAt.x = s.slot!.x; a.standAt.z = s.slot!.z } // sitting down from the front of the seat
    a.seatK = damp(a.seatK, seat ? 1 : 0, seat ? 3.2 : 4.5, dt); if (a.seatK < 0.01 && !seat) { a.seatK = 0; a.seatAt = null }
    if (a.seatAt && a.seatK < 0.5) post = 'stand'; else if (a.seatAt) post = 'perch'
    a.post = post
    // ---- height: the ground, the water's surface, or the seat
    const depth = waterDepth(a.pos.x, a.pos.z)
    a.swimming = swimNow(a.swimming, depth) && !seated
    const gy = a.swimming ? waterLevel(a.pos.x, a.pos.z) : height(a.pos.x, a.pos.z)
    const S = a.seatAt
    if (S) { const k = a.seatK, e = k * k * (3 - 2 * k), fy = height(a.standAt.x, a.standAt.z); a.pos.x = a.standAt.x + (S.x - a.standAt.x) * e; a.pos.z = a.standAt.z + (S.z - a.standAt.z) * e; a.pos.y = fy + (S.y - fy) * e }
    else a.pos.y = damp(a.pos.y, gy, 14, dt)
    // ---- heading: along the way while walking; at the spot, its facing, the group, the speaker, or a player who talks
    const r = TRAIT[a.p.trait]
    const meD = Math.hypot(c.me.x - a.pos.x, c.me.z - a.pos.z), palD = c.pal ? Math.hypot(c.pal.x - a.pos.x, c.pal.z - a.pos.z) : 1e9
    const who = meD <= palD ? c.me : c.pal!, whoD = Math.min(meD, palD), whoSp = meD <= palD ? c.meSpeed : c.palSpeed
    let look: { x: number; y: number; z: number } | null = null
    const g = s.group, inGroup = !!g && arrived && s.mode === 'at'
    if (seated) faceYaw = a.seatAt?.yaw ?? faceYaw
    else if (a.hold) faceYaw = Math.atan2(a.hold.x - a.pos.x, a.hold.z - a.pos.z)
    else if (inGroup && (s.spot?.kind === 'ring' || s.spot?.kind === 'lamp')) faceYaw = Math.atan2(s.spot!.cx - a.pos.x, s.spot!.cz - a.pos.z)
    if (a.speed > 0.25) faceYaw = Math.atan2(a.vx, a.vz)
    a.yaw += angDiff(a.yaw, faceYaw) * (1 - Math.exp(-dt * (a.speed > 0.25 ? 7 : seated ? 8 : 3.5)))
    // ---- what the eyes follow: a talking player, the speaker in a group, a player who comes near, Paapie
    const T2 = inGroup && g ? turnAt(g, T) : null
    if (a.hold) look = { x: a.hold.x, y: c.me.y + 1.5, z: a.hold.z }
    else if (T2 && T2.speaker !== a.p.id) { const sp = this.agents[T2.speaker]; if (sp.shown) look = { x: sp.pos.x, y: sp.pos.y + 1.5, z: sp.pos.z } }
    if (!a.hold && whoD < r.notice && whoD > 0.6 && (!T2 || hash(a.p.id, Math.floor(T / 4)) < 0.35)) look = { x: who.x, y: who.y + 1.5, z: who.z }
    if (!look && c.pup && Math.hypot(c.pup.x - a.pos.x, c.pup.z - a.pos.z) < 4) look = { x: c.pup.x, y: c.pup.y + 0.3, z: c.pup.z }
    let ly = 0, lp = 0
    if (look) { ly = clamp(angDiff(a.yaw, Math.atan2(look.x - a.pos.x, look.z - a.pos.z)), -1.15, 1.15); lp = clamp(Math.atan2((a.pos.y + 1.5) - look.y, Math.hypot(look.x - a.pos.x, look.z - a.pos.z)) * 0.8, -0.4, 0.5) }
    // ---- reactions to players: a greeting, a jump at someone running past, a word when bumped
    if (!a.hold && whoD < 4.6 && whoSp < 1.7 && now - a.greetT > 90 && now - this.lastBubble > 1.4 && T2?.speaker !== a.p.id) {
      const chance = r.wave * (a.p.lines ? 1 : 0.85)
      if (hash(a.p.id, Math.floor(now / 90)) < chance) { a.greetT = now; this.say(a, greeting(a.p, this.dctx(a), a.nGreet++), 3.6); this.onVoice?.('greet', a.pos.x, a.pos.y + 1.55, a.pos.z, a.p.id, 1); if (r.wave > 0.4 && a.speed < 0.6) this.emote(a, 'wave', 1.6) } else a.greetT = now - 60
    }
    if (whoD < 3.4 && whoSp > 3.5 && now - a.reactT > 25) { a.reactT = now; if (now - this.lastBubble > 1) this.say(a, reaction(a.p, 'run', a.nGreet++), 2.4); this.emote(a, 'look', 1.6) }
    else if (whoD < 0.95 && whoSp > 0.4 && now - a.reactT > 30 && !seated) { a.reactT = now; if (hash(a.p.id, now) < 0.5 && now - this.lastBubble > 1) this.say(a, reaction(a.p, 'bump', a.nGreet++), 2.2) }
    if (c.pup && !a.hold && now - a.petT > 70 && Math.hypot(c.pup.x - a.pos.x, c.pup.z - a.pos.z) < 2.6 && (s.act === 'idle' || s.act === 'watch' || s.act === 'photo' || s.act === 'walk') && a.speed < 0.8 && TRAIT[a.p.trait].social > 0.4) {
      a.petT = now; if (now - this.lastBubble > 1) this.say(a, reaction(a.p, 'pup', a.nGreet++), 2.6); this.emote(a, 'reach', 2.4)
    }
    // ---- the pose: posture, what they are doing, the conversation, emotes
    const tp = Object.assign(a.tgt, POSTURES[post])
    let prop: PropKind | null = null, mouth = 0
    const act = arrived ? s.act : 'walk', busy = !a.hold
    const cyc = (len: number, on: number, seed = 0) => ((T + a.p.id * 1.37 + seed) % len) < on
    if (busy) switch (act) {
      case 'phone': prop = 'phone'; tp.shR = -52; tp.elR = -112; lp = Math.max(lp, 0.45); break
      case 'read': prop = 'book'; tp.shL = -42; tp.elL = -72; tp.shR = -38; tp.elR = -76; lp = Math.max(lp, 0.55); break
      case 'photo': if (cyc(9, 3.2)) { prop = 'camera'; tp.shL = -78; tp.elL = -112; tp.shR = -80; tp.elR = -108; lp = 0 } else prop = 'camera'; break
      case 'eat': case 'drink': prop = 'cup'; if (cyc(7, 1.4)) { tp.shR = -58; tp.elR = -132; tp.head += 4 } else { tp.shR = -34; tp.elR = -70 } break
      case 'fish': prop = 'rod'; tp.shR = -42; tp.elR = -38; tp.shL = -36; tp.elL = -58; if (cyc(11, 0.5)) tp.elR -= 18; lp = Math.max(lp, 0.1); break
      case 'stretch': if (cyc(8, 3)) { tp.shL = tp.shR = -168; tp.elL = tp.elR = -8; tp.torso -= 6 } break
      case 'watch': tp.shL = 14; tp.elL = -48; tp.shR = 14; tp.elR = -48; lp = Math.min(lp, -0.08); break
      case 'stargaze': lp = -0.5; break
      case 'campfire': tp.shL = tp.shR = -50; tp.elL = tp.elR = -36; break
      case 'picnic': if (cyc(10, 1.6)) { tp.shR = -58; tp.elR = -130 } break
      case 'volley': tp.hipL = tp.hipR = -20; tp.kneeL = tp.kneeR = 36; tp.shL = tp.shR = -30; tp.elL = tp.elR = -30; break
      case 'work': if (cyc(6, 2.4) && !a.emote) this.emote(a, 'reach', 2.4); break
      case 'shop': if (cyc(12, 3, 2) && !a.emote) this.emote(a, 'look', 3); break
      case 'vend': case 'tend': if (cyc(14, 2.2, 1) && !a.emote) this.emote(a, 'offer', 2.2); break
      case 'idle': if (cyc(17, 3.5, 3) && !a.emote) this.emote(a, 'look', 3.5); break
      case 'dance': if (!a.emote || a.emote.n !== 'dance') a.emote = { n: 'dance', t: (T % 6) + 0.4, d: 1e9, loop: true }; break
    }
    if (act !== 'dance' && a.emote?.loop) a.emote = null
    // the conversation: the speaker talks with their hands and mouth, the rest nod, and sometimes everyone laughs
    if (T2 && busy && (act === 'chat' || act === 'picnic' || act === 'campfire' || act === 'eat' || act === 'drink' || act === 'sit' || act === 'dance')) {
      if (T2.speaker === a.p.id) {
        const q = T2.t, k = clamp(Math.min(q / 0.4, (T2.len - q) / 0.4), 0, 1)
        mouth = (0.1 + 0.28 * Math.abs(Math.sin(q * 9.5 + a.p.id))) * k
        if (post === 'stand' && act !== 'dance') { tp.shR += (-34 + 20 * Math.sin(q * 2.3 + a.p.id)) * k; tp.elR += (-46 + 26 * Math.sin(q * 3.1 + 1)) * k; if (hash(g!.id, T2.q, 5) < 0.5) { tp.shL += (-22 + 14 * Math.sin(q * 2.7)) * k; tp.elL += (-36 + 18 * Math.sin(q * 2.2)) * k } }
        tp.smile = Math.max(tp.smile, 0.7)
        if (T2.q !== a.lastVoice && a.dist < 30) { a.lastVoice = T2.q; this.onVoice?.('talk', a.pos.x, a.pos.y + 1.55, a.pos.z, a.p.id, T2.len - 0.4) }
        if (T2.q !== a.lastTurn && a.dist < 15 && now - this.lastBubble > 0.6) { a.lastTurn = T2.q; this.say(a, chatter(s.hub?.kind ?? 'park', c.phase, T2.line), Math.min(T2.len - 0.3, 3.6), 'chat') }
      } else {
        lp += 0.06 * Math.sin(T * 2.1 + a.p.id) * (hash(a.p.id, T2.q) < 0.5 ? 1 : 0)
        if (T2.laugh && T2.t < 1.2 && (!a.emote || a.emote.n !== 'giggle')) { this.emote(a, 'giggle', 1.3); if (a.dist < 25) this.onVoice?.('laugh', a.pos.x, a.pos.y + 1.55, a.pos.z, a.p.id, 1) }
      }
      // goodbye: the last moments of a group block, everyone waves
      if (s.t1 - T < 2.6 && s.t1 - T > 0 && (!a.emote || a.emote.n !== 'wave') && post === 'stand') this.emote(a, 'wave', 1.8)
      // arriving at a group: a wave to the others
      if (T - s.t0 < 1.5 && T - s.t0 > 0.1 && !a.emote && post === 'stand') this.emote(a, 'wave', 1.4)
    }
    if (a.hold) { mouth = this.talking?.a === a ? 0.1 + 0.2 * Math.abs(Math.sin(now * 9)) * (now % 4 < 2 ? 1 : 0) : 0; tp.smile = Math.max(tp.smile, 0.8) }
    if (a.emote) { a.emote.t += dt; if (a.emote.t >= a.emote.d) a.emote = null; else applyEmote(tp, a.emote.n, a.emote.t, a.emote.d) }
    tp.mouth = Math.max(tp.mouth, mouth)
    // ---- props
    if (prop !== a.prop) {
      if (a.propObj) { a.propObj.removeFromParent(); a.propObj = null }
      a.prop = prop
      if (prop) { a.propObj = propMesh(prop); rig.sk.hand[prop === 'book' ? 0 : 1].add(a.propObj) }
    }
    // ---- level of detail: near and in view, every frame; further off or out of view, every few frames
    const vis = this.inView(a), near = a.dist < this.fullR
    const every = !vis ? 6 : near ? 1 : a.dist < this.visR * 0.6 ? 2 : 3
    a.acc += dt; a.frame++
    // the gait clock and the springs always run (cheap), so a skipped frame never stutters the stride
    a.walkW = damp(a.walkW, a.speed > 0.2 && post === 'stand' && !a.swimming ? 1 : 0, a.speed > 0.2 ? 7 : 9, dt); if (a.walkW < 0.003) a.walkW = 0
    const runIn = s.act === 'jog' ? 0.9 : s.run
    if (a.walkW > 0) { const p0 = a.phase; a.phase += gait(Math.min(a.speed, 6), rig.legLen, a.walkW * runIn, true).rate * dt
      if (a.dist < 14 && vis && Math.floor(p0 / Math.PI) !== Math.floor(a.phase / Math.PI)) this.onStep?.(a.pos.x, a.pos.y, a.pos.z, Math.min(1, Math.max(0, (a.speed - 0.9) / 4.3))) }
    a.swimW = damp(a.swimW, a.swimming ? 1 : 0, 4, dt); a.swimCycle += (0.28 + 0.7 * Math.min(1, a.speed / 1.3)) * dt
    const yr = angDiff(a.prevYaw, a.yaw) / Math.max(dt, 1e-4); a.prevYaw = a.yaw
    a.turnLean = damp(a.turnLean, clamp(-yr * 0.02, -0.1, 0.1) * Math.min(1, a.speed), 8, dt); a.speedLean = damp(a.speedLean, Math.min(1, a.speed / 4) * 0.8, 6, dt)
    a.lookYaw = damp(a.lookYaw, ly, 5, dt); a.lookPitch = damp(a.lookPitch, lp, 5, dt)
    springPose(a.pose, a.vel, tp, post, dt); a.blink.update(dt)
    const root = rig.root
    root.position.copy(a.pos); root.rotation.y = a.yaw
    body.shadows(c.shadows && a.dist < this.shadowR)
    if ((a.frame + a.p.id) % every === 0) {
      const f: AvatarFrame = { p: a.pose, walkW: a.walkW, phase: a.phase, run: a.walkW * runIn, speed: a.speed, swim: a.swimW, swimCycle: a.swimCycle, swimSpeed: Math.min(1, a.speed / 1.3), t: a.t, blink: a.blink.value,
        idleBreath: Math.sin(a.t * 1.7) * 0.5 + 0.5, lookYaw: a.lookYaw, lookPitch: a.lookPitch, turnLean: a.turnLean, speedLean: a.speedLean, dt: Math.min(0.1, a.acc), post, emote: a.emote && !a.emote.loop ? a.emote : a.emote ? { n: a.emote.n, t: a.emote.t, d: 1e9 } : null }
      rig.apply(f); a.acc = 0
    } else root.updateMatrixWorld(true)
    body.sync()
    if (a.dog) { this.walkDog(a, dt, T, (a.frame + a.p.id) % every === 0); if (a.dist < 40 && Math.random() < dt / 50) this.onVoice?.('bark', a.dogPos.x, a.dogPos.y + 0.4, a.dogPos.z, a.p.id, 0) }
  }

  /** the dog keeps to its walker's side (a little behind), trots to catch up, sits when they stop, looks up at them */
  private walkDog(a: Agent, dt: number, T: number, pose: boolean) {
    const d = a.dog!, side = a.p.id % 2 ? 0.5 : -0.5, fx = Math.sin(a.yaw), fz = Math.cos(a.yaw)
    const tx = a.pos.x - fx * 0.85 + fz * side, tz = a.pos.z - fz * 0.85 - fx * side
    if (Math.hypot(tx - a.dogPos.x, tz - a.dogPos.z) > 6) a.dogPos.set(tx, height(tx, tz), tz) // fell far behind (a jump): catch up
    const dx = tx - a.dogPos.x, dz = tz - a.dogPos.z, dist = Math.hypot(dx, dz)
    const want = dist < 0.08 ? 0 : Math.min(4.2, dist * 2.4 + a.speed * 0.6)
    a.dogV = damp(a.dogV, want, 6, dt)
    const step = dist > 1e-4 ? Math.min(dist, a.dogV * dt) : 0
    const px = a.dogPos.x, pz = a.dogPos.z
    if (dist > 1e-4) { a.dogPos.x += (dx / dist) * step; a.dogPos.z += (dz / dist) * step }
    a.dogMoved += Math.hypot(a.dogPos.x - px, a.dogPos.z - pz); a.dogDt += dt; a.dogPos.y = height(a.dogPos.x, a.dogPos.z)
    a.dogYaw += angDiff(a.dogYaw, a.dogV > 0.3 && dist > 0.05 ? Math.atan2(dx, dz) : a.yaw) * (1 - Math.exp(-dt * 6))
    a.dogStill = a.speed < 0.2 && a.dogV < 0.2 ? a.dogStill + dt : 0
    d.group.position.copy(a.dogPos); d.group.rotation.y = a.dogYaw
    const cy = Math.cos(a.dogYaw), sy = Math.sin(a.dogYaw)
    LEGS.forEach((l, i) => { const x = a.dogPos.x + l.x * cy + l.z * sy, z = a.dogPos.z - l.x * sy + l.z * cy; a.dogGh[i] = damp(a.dogGh[i], clamp(height(x, z) - a.dogPos.y, -0.25, 0.25), 14, dt) })
    if (pose) {
      const sit = clamp((a.dogStill - 1.5) / 0.6, 0, 1), up = clamp(angDiff(a.dogYaw, Math.atan2(a.pos.x - a.dogPos.x, a.pos.z - a.dogPos.z)), -0.9, 0.9)
      d.pup.apply({ dt: Math.min(0.1, a.dogDt), t: T, speed: a.dogV, moved: a.dogMoved, gh: a.dogGh, sit, lie: 0, sleep: 0, down: 0, scratch: 0, bow: 0, alert: 0, pet: 0, happy: 0.55, pant: a.dogV > 1.2 ? 1 : 0.3, yip: 0, carry: false, lookYaw: sit > 0.5 ? up : 0, lookPitch: sit > 0.5 ? -0.4 : 0 })
      a.dogMoved = 0; a.dogDt = 0
    }
    d.group.updateMatrixWorld(true); d.sync()
  }

  /** the seat a perching person sits on: a bench seat (unless a player is on it) or a café stool; null = it is taken */
  private seatFor(a: Agent, s: NpcState): { x: number; y: number; z: number; yaw: number } | null {
    const sl = s.slot; if (!sl) return null
    const hip = (a.body?.rig.legLen ?? 0.85) / 2
    if (sl.bench !== undefined) {
      const b = this.benches[sl.bench]; if (!b) return null
      const p = b.rootPos(sl.bslot ?? 0, hip, this.tmp)
      const c = this.ctx
      if (Math.hypot(c.me.x - p.x, c.me.z - p.z) < 0.55 || (c.pal && c.palPerched && Math.hypot(c.pal.x - p.x, c.pal.z - p.z) < 0.55)) return null
      return { x: p.x, y: p.y, z: p.z, yaw: b.yaw }
    }
    if (sl.top !== undefined) return { x: sl.x, y: height(sl.x, sl.z) + sl.top + 0.085 - hip, z: sl.z, yaw: sl.yaw }
    return null
  }
  private inView(a: Agent) { this.sph.center.set(a.pos.x, a.pos.y + 0.9, a.pos.z); this.sph.radius = 1.2; return this.frustum.intersectsSphere(this.sph) }
  private emote(a: Agent, n: string, d: number) { a.emote = { n, t: 0, d } }
  private say(a: Agent, text: string, secs: number, kind: 'say' | 'chat' = 'say') { a.bubble = { text, until: performance.now() / 1000 + secs, kind }; if (kind === 'say') this.lastBubble = performance.now() / 1000 }

  /** the ball in a game of volleyball: back and forth across the net between the players, from the clock */
  private volley(T: number) {
    const v = this.agents.find((a) => a.shown && a.st.act === 'volley' && a.st.mode === 'at' && a.st.group)
    if (!v) { this.ball.visible = false; return }
    const g = v.st.group!, ps = g.members.map((id) => this.agents[id]).filter((a) => a.shown)
    if (ps.length < 2) { this.ball.visible = false; return }
    const HIT = 1.55, q = Math.floor(T / HIT), u = (T - q * HIT) / HIT
    const side = (k: number) => ps.filter((a) => (a.st.k < 2 ? 0 : 1) === (k & 1))
    const pickOf = (k: number) => { const s = side(k); return s.length ? s[Math.floor(hash(g.id, k) * s.length) % s.length] : ps[k % ps.length] }
    const A = pickOf(q), B = pickOf(q + 1)
    const ax = A.pos.x, az = A.pos.z, bx = B.pos.x, bz = B.pos.z, top = 2.4 + 1.6 * hash(g.id, q, 2)
    this.ball.position.set(ax + (bx - ax) * u, (A.pos.y + 1.9) * (1 - u) + (B.pos.y + 1.9) * u + 4 * (top - 1.9) * u * (1 - u), az + (bz - az) * u)
    this.ball.visible = true
    if (u < 0.08 && (!A.emote || A.emote.n !== 'hop')) A.emote = { n: 'hop', t: 0, d: 0.55 }
  }

  /* ------------------------------------------------------------------ talking with a player ------------------------------------------------------------------ */

  private pickTalk(c: CrowdCtx) {
    if (this.talking) { this.near = null; return }
    let best: Agent | null = null, bd = 3.3
    if (!c.meBusy) for (const a of this.wanted) {
      if (!a.shown || a.swimming || a.st.mode === 'hidden') continue
      const dx = a.pos.x - c.me.x, dz = a.pos.z - c.me.z, d = Math.hypot(dx, dz)
      const off = Math.abs(angDiff(c.meYaw, Math.atan2(dx, dz))), score = d + (off > 1.6 ? 1.2 : 0)
      if (score < bd) { bd = score; best = a }
    }
    const id = best?.p.id ?? -1
    if ((this.near?.id ?? -1) !== id) this.near = best ? { id, name: best.p.name, tag: best.p.tag } : null
  }
  private dctx(a: Agent): Ctx {
    const c = this.ctx, h = a.st.hub, palNear = c.pal && c.palName && Math.hypot(c.pal.x - c.me.x, c.pal.z - c.me.z) < 7 ? c.palName : null
    return { phase: c.phase, weather: c.weather, season: c.season, place: h?.name ?? 'the meadow', kind: (h?.kind ?? 'park') as HubKind, act: a.st.act, pal: palNear, pup: !!c.pup && Math.hypot(c.pup.x - a.pos.x, c.pup.z - a.pos.z) < 9, tip: this.tip(a), met: this.met[a.p.name] ?? 0 }
  }
  /** somewhere worth going, with directions from here */
  private tip(a: Agent) {
    const far = this.tips.filter((t) => Math.hypot(t.x - a.pos.x, t.z - a.pos.z) > 70)
    if (!far.length) return null
    const t = far[Math.floor(hash(a.p.id, this.met[a.p.name] ?? 0, 4) * far.length) % far.length]
    const dx = t.x - a.pos.x, dz = t.z - a.pos.z, d = Math.hypot(dx, dz)
    const dirs = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'], k = Math.round(((Math.atan2(dx, -dz) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 4)) % 8
    const how = d < 160 ? 'a short walk' : d < 320 ? 'a good walk' : 'a long way, but worth it'
    return { name: t.name, why: t.why, where: `${how} to the ${dirs[k]}` }
  }
  /** start talking with someone: they stop and face you (and their friends look over) */
  open(id: number): TalkView | null {
    const a = this.agents[id]; if (!a?.shown) return null
    const ctx = this.dctx(a), me = this.ctx.me
    a.hold = { x: me.x, z: me.z, until: performance.now() / 1000 + 600, remote: false }
    this.talking = { a, used: new Set(), n: (this.met[a.p.name] ?? 0) * 7, ctx }
    if (a.st.group) for (const m of a.st.group.members) { const o = this.agents[m]; if (o !== a && o.shown) o.hold = { x: me.x, z: me.z, until: performance.now() / 1000 + 4, remote: false } }
    a.bubble = null
    if (!(a.p.name in this.met)) this.onMet?.(a.p.name)
    this.onTalk?.(id, true); this.onVoice?.('greet', a.pos.x, a.pos.y + 1.55, a.pos.z, id, 1)
    return { id, name: a.p.name, tag: a.p.tag, trait: a.p.trait, line: opener(a.p, ctx), options: menu(a.p, ctx, this.talking.used), done: false }
  }
  /** you said something: their answer, and what you could say next */
  choose(key: string): TalkView | null {
    const T = this.talking; if (!T) return null
    const a = T.a, p = a.p; T.n++
    if (key === 'bye') { const line = T.used.size ? farewell(p, T.ctx, T.n) : answer(p, 'hello', T.ctx, T.n); this.close(); return { id: p.id, name: p.name, tag: p.tag, trait: p.trait, line, options: [], done: true } }
    this.onVoice?.('reply', a.pos.x, a.pos.y + 1.55, a.pos.z, p.id, 2)
    T.used.add(key); if (a.hold) { a.hold.x = this.ctx.me.x; a.hold.z = this.ctx.me.z }
    if (key === 'pal' || key === 'pup') this.emote(a, 'wave', 1.4); else if (TRAIT[p.trait].laugh > 0.4 && hash(p.id, T.n) < 0.5) this.emote(a, 'giggle', 1.2)
    return { id: p.id, name: p.name, tag: p.tag, trait: p.trait, line: answer(p, key, T.ctx, T.n), options: menu(p, T.ctx, T.used), done: false }
  }
  /** the conversation ends: they say goodbye with a wave and go back to what they were doing */
  close() {
    const T = this.talking; if (!T) return
    const a = T.a; this.talking = null
    a.hold = { x: a.hold?.x ?? a.pos.x, z: a.hold?.z ?? a.pos.z, until: performance.now() / 1000 + 1.5, remote: false }
    if (a.post === 'stand') this.emote(a, 'wave', 1.5)
    this.met[a.p.name] = (this.met[a.p.name] ?? 0) + 1
    try { localStorage.setItem('soothe-npc-met', JSON.stringify(this.met)) } catch { /* private mode */ }
    this.onTalk?.(a.p.id, false)
  }
  get busy() { return !!this.talking }
  /** the partner started or stopped talking with someone: on this screen too, that person stops and faces them */
  remoteTalk(id: number, on: boolean, at: THREE.Vector3) {
    const a = this.agents[id]; if (!a) return
    if (on) a.hold = { x: at.x, z: at.z, until: performance.now() / 1000 + 90, remote: true }
    else if (a.hold?.remote) { a.hold.until = performance.now() / 1000 + 1.2; if (a.post === 'stand') this.emote(a, 'wave', 1.4) }
  }

  /* ------------------------------------------------------------------ bubbles ------------------------------------------------------------------ */

  private bubbles(now: number) {
    if (!this.layer) return
    const c = this.ctx, cam = c?.camera, list: { a: Agent; text: string; tag: boolean; d: number }[] = []
    if (cam && !c.off) for (const a of this.wanted) {
      if (!a.shown || !a.body) continue
      const d = cam.position.distanceTo(a.pos)
      if (a.bubble && now < a.bubble.until && d < (a.bubble.kind === 'chat' ? 14 : 22)) list.push({ a, text: a.bubble.text, tag: false, d })
      else if (this.near?.id === a.p.id && !this.talking) list.push({ a, text: a.p.name, tag: true, d })
    }
    list.sort((x, y) => x.d - y.d)
    const W = this.layer.clientWidth, H = this.layer.clientHeight
    this.tags.forEach((el, i) => {
      const it = list[i]
      if (!it) { if (el.style.opacity !== '0') el.style.opacity = '0'; return }
      const v = this.tmp2.copy(it.a.body!.rig.headWorld); v.y += it.tag ? 0.18 : 0.32; v.project(cam)
      if (v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) { el.style.opacity = '0'; return }
      const x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H
      if (el.textContent !== it.text) el.textContent = it.text
      el.style.fontSize = it.tag ? '11px' : '13px'; el.style.padding = it.tag ? '3px 9px' : '6px 11px'
      el.style.background = it.tag ? 'rgba(251,246,234,.78)' : 'rgba(251,246,234,.93)'
      el.style.fontStyle = !it.tag && it.a.bubble?.kind === 'chat' ? 'italic' : 'normal'
      el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -100%)`
      const fade = clamp(1.4 - it.d / 16, 0.35, 1)
      el.style.opacity = String(it.tag ? Math.min(0.9, fade) : fade)
    })
  }

  dispose() {
    for (const b of this.cache.values()) b.dispose()
    this.cache.clear(); this.layer?.remove()
  }
}
