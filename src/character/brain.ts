import { KEYS, ORDER, POSTURES, TRANSITION, applyEmote, clone, type Pose, type Posture } from './pose'
import { clampGround, route, type Layout, type Spot } from '../world/layout'
import type { Frame } from './Character'

type Task =
  | { k: 'walk'; x: number; y: number }
  | { k: 'post'; p: Posture }
  | { k: 'emote'; n: string; d: number; fx?: (b: Brain) => void }
  | { k: 'wait'; d: number }
  | { k: 'face'; dir: 1 | -1 }
  | { k: 'breath'; cycles: number }
  | { k: 'call'; fn: () => void }

export interface Events {
  ripple?: (x: number, y: number) => void
  heart?: (x: number, y: number) => void
  message?: (t: string, kind?: string) => void
  breath?: (phase: 'in' | 'hold' | 'out' | null, cycle: number) => void
  layer?: (y: number) => void
}

export const MESSAGES = [
  "You don't have to figure everything out today.",
  "Take a little breath. You're doing okay.",
  "It's okay to slow down.",
  'Stay here for a moment.',
  'One small step is enough.',
  'Nothing is waiting for you right now.',
  'The water keeps moving, and so can you, slowly.',
  'You made it to this moment. That counts.',
]

const rnd = (a: number, b: number) => a + Math.random() * (b - a)
const ease = (t: number) => t * t * (3 - 2 * t)

export const world = {
  butterflies: [] as { x: number; y: number }[],
  pointer: { x: 0, y: 0, at: -99 },
}

export class Brain {
  L: Layout
  ev: Events = {}
  x: number; y: number
  facing = 1; facingT = 1
  posture: Posture = 'stand'
  pose: Pose = clone(POSTURES.stand)
  vel: Pose = Object.fromEntries(KEYS.map((k) => [k, 0])) as Pose
  walkW = 0; walkV = 0; phase = 0
  t = 0; blink = 0; nextBlink = 2; blinkT = -1
  queue: Task[] = []; cur: Task | null = null; tt = 0
  emote: { n: string; t: number; d: number } | null = null
  idle = 0; idleLimit = 2.5; msgAt = 14
  breathing = false; breathPhase: string | null = null
  quiet = false; lastLayer = -1; lastMsg = -1
  private tapCount = 0; private tapAt = -9

  constructor(L: Layout) {
    this.L = L
    this.x = -90; this.y = L.start.y
    this.queue.push({ k: 'walk', x: L.start.x, y: L.start.y })
  }

  // ---------- public commands ----------
  relayout(L: Layout) {
    const o = this.L
    const ty = (this.y - o.top) / (o.bottom - o.top)
    this.L = L
    this.x = Math.min(L.vw - 50, Math.max(50, (this.x / o.vw) * L.vw))
    this.y = L.top + ty * (L.bottom - L.top)
    const c = clampGround(L, this.x, this.y); this.x = c.x; this.y = c.y
    this.cancel()
  }

  cancel() {
    this.queue = []; this.cur = null; this.emote = null
    if (this.breathing) this.stopBreath()
  }

  goTo(x: number, y: number, then: Task[] = []) {
    const c = clampGround(this.L, x, y)
    const pts = route(this.L, this.x, this.y, c.x, c.y)
    this.queue.push({ k: 'post', p: 'stand' }, ...pts.map((p) => ({ k: 'walk', x: p.x, y: p.y }) as Task), ...then)
  }

  walkTo(x: number, y: number) { this.cancel(); this.goTo(x, y); this.idle = 0 }

  sitAt(spot: Spot, hold: number, extra?: Task[]) {
    this.goTo(spot.x, spot.y, [
      { k: 'face', dir: spot.face }, { k: 'post', p: 'sit' }, ...(extra ?? []), { k: 'wait', d: hold },
    ])
  }

  pond(user = true) {
    if (user) this.cancel()
    const { pondL, pondR } = this.L
    const spot = Math.abs(this.x - pondL.x) < Math.abs(this.x - pondR.x) ? pondL : pondR
    const water = this.L.pond
    const dir = spot.face
    const ripple = () => this.ev.ripple?.(water.x - dir * (water.rx * 0.78), spot.y + rnd(-4, 6))
    const seq: Task[] = [
      { k: 'wait', d: 1.4 },
      { k: 'emote', n: 'gaze', d: 3.5 },
      { k: 'emote', n: 'reach', d: 3.2, fx: () => { setTimeout(ripple, 1500) } },
      { k: 'emote', n: 'look', d: 4 },
      { k: 'emote', n: 'gaze', d: 5 },
      { k: 'call', fn: () => this.ev.message?.('Stay here for a moment.') },
      { k: 'wait', d: rnd(5, 9) },
    ]
    this.sitAt(spot, 1, seq)
    this.idle = 0
  }

  rest() {
    this.cancel()
    const g = this.L.grass
    this.goTo(g.x, g.y, [
      { k: 'face', dir: g.face }, { k: 'post', p: 'sit' }, { k: 'wait', d: 1 }, { k: 'post', p: 'lie' },
      { k: 'call', fn: () => this.ev.message?.("It's okay to slow down.") },
      { k: 'emote', n: 'doze', d: rnd(16, 24) }, { k: 'post', p: 'sit' }, { k: 'emote', n: 'stretch', d: 3.6 },
    ])
  }

  stretch() {
    this.cancel()
    this.queue.push({ k: 'post', p: 'stand' }, { k: 'emote', n: 'stretch', d: 4 })
  }

  wave() {
    this.cancel()
    const lying = this.posture === 'lie'
    if (lying) this.queue.push({ k: 'post', p: 'sit' })
    this.queue.push({ k: 'emote', n: 'wave', d: 2.6 })
  }

  greet() {
    this.cancel()
    const g = { x: this.L.vw * (this.L.portrait ? 0.5 : 0.5), y: this.L.vh * 0.78 }
    this.goTo(g.x, g.y, [{ k: 'emote', n: 'wave', d: 2.8 }])
  }

  breathe() {
    if (this.breathing) { this.cancel(); this.queue.push({ k: 'emote', n: 'giggle', d: 0.1 }); return }
    this.cancel()
    this.queue.push({ k: 'post', p: 'sit' }, { k: 'wait', d: 0.8 }, { k: 'breath', cycles: 3 }, { k: 'emote', n: 'giggle', d: 1.4 })
    this.ev.message?.("Take a little breath. You're doing okay.")
  }

  tap() {
    // acknowledge the person: stop, look at them, wave or giggle
    const now = this.t
    this.tapCount = now - this.tapAt < 2 ? this.tapCount + 1 : 1
    this.tapAt = now
    this.ev.heart?.(this.x, this.y - 130 * this.L.scaleAt(this.y))
    const keep = this.posture === 'lie' ? 'sit' : null
    this.cancel()
    if (keep) this.queue.push({ k: 'post', p: 'sit' })
    this.queue.push({ k: 'emote', n: this.tapCount > 2 ? 'giggle' : 'wave', d: this.tapCount > 2 ? 1.6 : 2.2 })
    this.idle = 0
  }

  pondTouched(x: number, y: number) {
    this.ev.ripple?.(x, y)
    if (this.cur?.k === 'emote' || this.breathing || this.posture === 'lie') return
    this.idle = 0
  }

  // ---------- internals ----------
  private stopBreath() { this.breathing = false; this.breathPhase = null; this.ev.breath?.(null, 0) }

  private director() {
    this.idle = 0; this.idleLimit = rnd(1.2, 3.5)
    if (this.quiet && Math.random() < 0.4) return
    const { x, y, L } = this
    if (this.posture !== 'stand') { // get up, then choose again
      if (this.posture === 'sit' && Math.random() < 0.3) { this.queue.push({ k: 'emote', n: 'look', d: rnd(3, 5) }); return }
      this.queue.push({ k: 'post', p: 'stand' }); return
    }
    const r = Math.random()
    if (r < 0.34) {
      const nx = x + rnd(-260, 260) * (L.portrait ? 0.6 : 1), ny = y + rnd(-110, 110)
      this.goTo(nx, ny, Math.random() < 0.5 ? [{ k: 'emote', n: 'look', d: rnd(2.5, 4.5) }] : [])
    } else if (r < 0.58) this.pond(false)
    else if (r < 0.7) {
      const g = L.grass
      this.goTo(g.x + rnd(-40, 40), g.y + rnd(-20, 20), [{ k: 'post', p: 'sit' }, { k: 'emote', n: 'look', d: 4 }, { k: 'wait', d: rnd(3, 6) }])
    } else if (r < 0.8) this.queue.push({ k: 'emote', n: 'stretch', d: 4 })
    else if (r < 0.9) this.queue.push({ k: 'emote', n: 'look', d: rnd(3, 5) })
    else this.queue.push({ k: 'emote', n: 'wave', d: 2.4 })
  }

  private start(task: Task) {
    this.tt = 0
    switch (task.k) {
      case 'post': {
        if (task.p === this.posture) { this.cur = null; return }
        const i = ORDER.indexOf(this.posture), j = ORDER.indexOf(task.p)
        const next = ORDER[i + Math.sign(j - i)]
        const dur = TRANSITION[`${this.posture}>${next}`] ?? 0.5
        this.posture = next
        if (next !== task.p) this.queue.unshift(task)
        this.cur = { k: 'wait', d: dur }
        break
      }
      case 'face': this.facingT = task.dir; this.cur = { k: 'wait', d: 0.45 }; break
      case 'emote': this.emote = { n: task.n, t: 0, d: task.d }; task.fx?.(this); break
      case 'call': task.fn(); this.cur = null; break
      case 'breath': this.breathing = true; break
      case 'walk': if (this.posture !== 'stand') { this.queue.unshift(task); this.queue.unshift({ k: 'post', p: 'stand' }); this.cur = null }
    }
  }

  update(dtRaw: number, pointerNow: number): Frame {
    const dt = Math.min(dtRaw, 1 / 30)
    this.t += dt
    const L = this.L

    if (!this.cur) {
      const nx = this.queue.shift()
      if (nx) { this.cur = nx; this.start(nx) }
      else { this.idle += dt; if (this.idle > this.idleLimit) this.director() }
    }
    if (this.cur) this.idle = 0

    // manual control (joystick / keys): drop autonomy, stand up, walk where pushed
    const mag = Math.min(1, Math.hypot(this.stick.x, this.stick.y))
    if (mag > 0.12) {
      if (!this.manual) { this.manual = true; this.cancel() }
      this.idle = -6
      if (this.posture !== 'stand' && !this.cur && !this.queue.length) this.queue.push({ k: 'post', p: 'stand' })
    } else if (this.manual) { this.manual = false; this.idle = -5 }

    let moving = false
    const c = this.cur
    if (c) {
      this.tt += dt
      if (c.k === 'wait' && this.tt >= c.d) this.cur = null
      else if (c.k === 'emote') {
        if (this.emote) this.emote.t = this.tt
        if (this.tt >= c.d) { this.cur = null; this.emote = null }
      } else if (c.k === 'walk') {
        const dx = c.x - this.x, dy = c.y - this.y, dist = Math.hypot(dx, dy)
        if (dist < 5) this.cur = null
        else {
          const sp = 105 * L.scaleAt(this.y) * Math.max(0.35, Math.min(1, dist / 70)) * ease(Math.min(1, this.walkW * 1.4))
          const step = Math.min(dist, Math.max(sp, 6 * L.scaleAt(this.y)) * dt * (this.walkW > 0.15 ? 1 : 0.15))
          this.x += (dx / dist) * step; this.y += (dy / dist) * step
          if (Math.abs(dx) > 8) this.facingT = dx > 0 ? 1 : -1
          moving = true
        }
      } else if (c.k === 'breath') {
        const T = 12, cyc = Math.floor(this.tt / T), q = this.tt % T
        const ph = q < 4 ? 'in' : q < 6 ? 'hold' : 'out'
        if (ph !== this.breathPhase) { this.breathPhase = ph; this.ev.breath?.(ph, cyc + 1) }
        const amt = q < 4 ? ease(q / 4) : q < 6 ? 1 : 1 - ease((q - 6) / 6)
        this.pose.breathAmt = amt // overwritten below via target; keep for UI-less smoothing
        this.breathAmt = amt
        if (this.tt >= c.cycles * T) { this.cur = null; this.stopBreath() }
      }
    }
    if (!(this.cur?.k === 'breath')) this.breathAmt = 0

    if (this.manual && !this.cur && this.posture === 'stand') {
      const ss = L.scaleAt(this.y)
      const sp = 125 * ss * mag * ease(Math.min(1, this.walkW * 1.4)) * dt * (this.walkW > 0.15 ? 1 : 0.15)
      const ux = this.stick.x / Math.max(mag, 0.001) , uy = this.stick.y / Math.max(mag, 0.001)
      const free = (px: number, py: number) => ((px - L.pond.x) / (L.pond.rx * 1.04 + 10)) ** 2 + ((py - L.pond.y) / (L.pond.ry * 1.2 + 8)) ** 2 >= 1
      const nx = Math.min(L.vw - 40, Math.max(40, this.x + ux * sp)), ny = Math.min(L.bottom, Math.max(L.top, this.y + uy * sp * 0.65))
      if (free(nx, ny)) { this.x = nx; this.y = ny }
      else if (free(nx, this.y)) this.x = nx
      else if (free(this.x, ny)) this.y = ny
      if (Math.abs(ux) > 0.2) this.facingT = ux > 0 ? 1 : -1
      moving = true
    }

    // walking blend + phase (phase speed matched to stride so feet don't skate)
    this.walkW += ((moving ? 1 : 0) - this.walkW) * Math.min(1, dt * (moving ? 5 : 7))
    if (this.walkW < 0.002) this.walkW = 0
    const s = L.scaleAt(this.y)
    if (this.walkW > 0) this.phase += (100 / 23.7) * dt * (0.55 + 0.45 * this.walkW)

    // facing eases through a quick turn
    this.facing += (this.facingT - this.facing) * Math.min(1, dt * 9)
    if (Math.abs(this.facing - this.facingT) < 0.004) this.facing = this.facingT

    // target pose = posture + emote layer + gaze
    const tgt = clone(POSTURES[this.posture])
    if (this.emote) applyEmote(tgt, this.emote.n, this.emote.t, this.emote.d)
    tgt.breathAmt = this.breathAmt
    if (this.breathAmt > 0 || this.cur?.k === 'breath') { tgt.arc = -1; tgt.lookY = -0.3 * this.breathAmt; tgt.shR -= 10 * this.breathAmt }
    this.gaze(tgt, pointerNow)

    // blink
    this.nextBlink -= dt
    if (this.nextBlink <= 0 && this.blinkT < 0) { this.blinkT = 0; this.nextBlink = Math.random() < 0.2 ? 0.25 : rnd(2, 5.5) }
    if (this.blinkT >= 0) { this.blinkT += dt; const b = this.blinkT / 0.14; this.blink = b < 1 ? Math.sin(b * Math.PI) : 0; if (b >= 1) { this.blinkT = -1; this.blink = 0 } }

    // springs (slightly under-damped = soft overshoot, "weight")
    for (const k of KEYS) {
      const fast = k === 'lookX' || k === 'lookY' || k === 'open' || k === 'arc' || k === 'mouth' || k === 'smile'
      const w = fast ? 14 : this.posture === 'lie' || this.posture === 'sit' ? 6.5 : 8.5
      const z = fast ? 0.9 : 0.72
      const v = this.vel[k] + (w * w * (tgt[k] - this.pose[k]) - 2 * z * w * this.vel[k]) * dt
      this.vel[k] = v; this.pose[k] += v * dt
    }

    // draw order against props
    const q = Math.round(this.y / 6)
    if (q !== this.lastLayer) { this.lastLayer = q; this.ev.layer?.(this.y) }

    // gentle encouragement every so often
    if (!this.quiet && this.t > this.msgAt && this.cur?.k !== 'breath') {
      this.msgAt = this.t + rnd(30, 48)
      let i; do i = Math.floor(Math.random() * MESSAGES.length); while (i === this.lastMsg)
      this.lastMsg = i; this.ev.message?.(MESSAGES[i])
    }

    const idleBreath = Math.sin(this.t * (this.breathAmt > 0 ? 0.6 : 1.7)) * 0.5 + 0.5
    return {
      x: this.x, y: this.y, s, facing: this.facing, p: this.pose, walkW: this.walkW, phase: this.phase,
      t: this.t, blink: this.blink, idleBreath,
    }
  }

  breathAmt = 0
  stick = { x: 0, y: 0 }
  private manual = false

  private gaze(tgt: Pose, now: number) {
    if (this.emote && (this.emote.n === 'look' || this.emote.n === 'reach' || this.emote.n === 'stretch')) return
    if (this.posture === 'lie' || this.breathAmt > 0) return
    const dir = this.facingT
    // butterfly nearby -> follow it; pointer recently moved -> look at the person's cursor
    let gx: number | null = null, gy = 0
    for (const b of world.butterflies) {
      if (Math.hypot(b.x - this.x, b.y - this.y) < 380) { gx = b.x; gy = b.y; break }
    }
    if (now - world.pointer.at < 3 && !this.walkW) { gx = world.pointer.x; gy = world.pointer.y }
    if (gx === null) return
    const local = (gx - this.x) * dir
    tgt.lookX = Math.max(-0.6, Math.min(1, local / 220))
    tgt.lookY = Math.max(-1, Math.min(1, (gy - (this.y - 100 * this.L.scaleAt(this.y))) / 260))
    tgt.head += tgt.lookX * 4
  }
}
