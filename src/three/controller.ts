import * as THREE from 'three'
import { KEYS, ORDER, POSTURES, TRANSITION, applyEmote, clone, type Pose, type Posture } from '../character/pose'
import { HILLS, POND, WORLD, height, pondShore, slope, waterDepth } from './terrain'
import type { Solid } from './vegetation'
import type { AvatarFrame } from './avatar'

type Task =
  | { k: 'walk'; x: number; z: number; r?: number }
  | { k: 'post'; p: Posture }
  | { k: 'emote'; n: string; d: number; fx?: () => void }
  | { k: 'wait'; d: number }
  | { k: 'face'; yaw: number }
  | { k: 'breath'; cycles: number }
  | { k: 'call'; fn: () => void }

export interface Events {
  ripple?: (x: number, z: number, s?: number) => void
  heart?: (p: THREE.Vector3) => void
  message?: (t: string) => void
  breath?: (phase: 'in' | 'hold' | 'out' | null, cycle: number) => void
}

export const MESSAGES = [
  "You don't have to figure everything out today.",
  "Take a little breath. You're doing okay.",
  "It's okay to slow down.",
  'Stay here for a moment.',
  'One small step is enough.',
  'Nothing is waiting for you right now.',
  'The grass is moving, and so is the water. You can move slowly too.',
  'You made it to this moment. That counts.',
]

const rnd = (a: number, b: number) => a + Math.random() * (b - a)
const ease = (t: number) => t * t * (3 - 2 * t)
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))

export interface Input { x: number; y: number; run: boolean }

export class Controller {
  pos = new THREE.Vector3(0, 0, 0)
  yaw = 0; faceYaw = 0
  speed = 0; run = 0
  posture: Posture = 'stand'
  pose: Pose = clone(POSTURES.stand)
  vel: Pose = Object.fromEntries(KEYS.map((k) => [k, 0])) as Pose
  walkW = 0; phase = 0; t = 0
  blink = 0; nextBlink = 2; blinkT = -1
  queue: Task[] = []; cur: Task | null = null; tt = 0
  emote: { n: string; t: number; d: number } | null = null
  ev: Events = {}
  solids: Solid[] = []; bigTrees: Solid[] = []
  breathAmt = 0; breathing = false; breathPhase: string | null = null
  quiet = false
  emoteSeq = 0
  moving = false; manual = false; inWater = false
  private idle = 0; private idleLimit = 7; private msgAt = 18; private lastMsg = -1
  private lookYaw = 0; private lookPitch = 0; private prevYaw = 0; private turnLean = 0; private speedLean = 0
  private stuck = 0; private lastPos = new THREE.Vector3()
  butterflies: THREE.Vector3[] = []

  constructor() { this.pos.y = height(0, 0) }

  /* ---------------- commands ---------------- */
  cancel() { this.queue = []; this.cur = null; this.emote = null; if (this.breathing) this.stopBreath() }
  private stopBreath() { this.breathing = false; this.breathPhase = null; this.ev.breath?.(null, 0) }

  private goTo(x: number, z: number, then: Task[] = []) { this.queue.push({ k: 'post', p: 'stand' }, { k: 'walk', x, z }, ...then) }

  pond() {
    this.cancel()
    const sh = pondShore(this.pos.x, this.pos.z)
    const sx = sh.x + sh.dx * 1.0, sz = sh.z + sh.dz * 1.0
    const face = Math.atan2(-sh.dx, -sh.dz)
    const ripple = () => this.ev.ripple?.(sh.x - sh.dx * 1.2, sh.z - sh.dz * 1.2, 1.2)
    this.goTo(sx, sz, [
      { k: 'face', yaw: face }, { k: 'post', p: 'sit' }, { k: 'wait', d: 1.2 },
      { k: 'emote', n: 'gaze', d: 3.4 },
      { k: 'emote', n: 'reach', d: 3.2, fx: () => { setTimeout(ripple, 1500); setTimeout(ripple, 2300) } },
      { k: 'emote', n: 'look', d: 4 },
      { k: 'call', fn: () => this.ev.message?.('Stay here for a moment.') },
      { k: 'emote', n: 'gaze', d: 8 },
    ])
  }

  treeRest() {
    this.cancel()
    const trees = this.bigTrees.length ? this.bigTrees : this.solids
    let best = trees[0], bd = 1e9
    for (const t of trees) { const d = Math.hypot(t.x - this.pos.x, t.z - this.pos.z); if (d < bd && Math.hypot(t.x, t.z) < WORLD.walk - 6) { bd = d; best = t } }
    if (!best) return
    const dx = this.pos.x - best.x, dz = this.pos.z - best.z, l = Math.hypot(dx, dz) || 1
    const sx = best.x + (dx / l) * (best.r + 1.1), sz = best.z + (dz / l) * (best.r + 1.1)
    this.goTo(sx, sz, [
      { k: 'face', yaw: Math.atan2(dx, dz) }, { k: 'post', p: 'sit' }, { k: 'wait', d: 1 }, { k: 'post', p: 'lie' },
      { k: 'call', fn: () => this.ev.message?.("It's okay to slow down.") },
      { k: 'emote', n: 'doze', d: rnd(16, 22) }, { k: 'post', p: 'sit' }, { k: 'emote', n: 'stretch', d: 3.6 },
    ])
  }

  hilltop() {
    this.cancel()
    let best = HILLS[0], bd = 1e9
    for (const h of HILLS) { const d = Math.hypot(h.x - this.pos.x, h.z - this.pos.z); if (d < bd) { bd = d; best = h } }
    this.goTo(best.x, best.z, [
      { k: 'face', yaw: Math.atan2(best.x - POND.x * 0.2, best.z + 40) }, { k: 'emote', n: 'gaze', d: 3 }, { k: 'emote', n: 'look', d: 6 },
      { k: 'call', fn: () => this.ev.message?.('One small step is enough.') }, { k: 'emote', n: 'stretch', d: 3.8 },
    ])
  }

  stretch() { this.cancel(); this.queue.push({ k: 'post', p: 'stand' }, { k: 'emote', n: 'stretch', d: 4 }) }
  wave() { this.cancel(); if (this.posture === 'lie') this.queue.push({ k: 'post', p: 'sit' }); this.queue.push({ k: 'emote', n: 'wave', d: 2.6 }) }
  greet() { this.cancel(); this.queue.push({ k: 'wait', d: 0.4 }, { k: 'emote', n: 'wave', d: 2.8 }) }

  breathe() {
    if (this.breathing) { this.cancel(); this.queue.push({ k: 'emote', n: 'giggle', d: 0.1 }); return }
    this.cancel()
    this.queue.push({ k: 'post', p: 'sit' }, { k: 'wait', d: 0.8 }, { k: 'breath', cycles: 3 }, { k: 'emote', n: 'giggle', d: 1.4 })
    this.ev.message?.("Take a little breath. You're doing okay.")
  }

  /* ---- together ---- */
  private near(px: number, pz: number, dist: number) {
    const dx = this.pos.x - px, dz = this.pos.z - pz, l = Math.hypot(dx, dz) || 1
    return { x: px + (dx / l) * dist, z: pz + (dz / l) * dist }
  }
  /** walk up beside them and stand there */
  goToPartner(px: number, pz: number) {
    this.cancel(); const t = this.near(px, pz, 1.2)
    this.goTo(t.x, t.z, [{ k: 'face', yaw: Math.atan2(px - t.x, pz - t.z) }])
  }
  /** sit down next to them, looking the same way */
  sitBeside(px: number, pz: number, pyaw: number) {
    this.cancel()
    const x = px - Math.cos(pyaw) * 0.85, z = pz + Math.sin(pyaw) * 0.85
    this.goTo(x, z, [{ k: 'face', yaw: pyaw }, { k: 'post', p: 'sit' }, { k: 'emote', n: 'gaze', d: 6 }])
  }
  /** walk over, then give a hug; onArrive fires when the hug starts */
  hugTo(px: number, pz: number, onArrive: () => void) {
    this.cancel(); const t = this.near(px, pz, 0.85)
    this.goTo(t.x, t.z, [
      { k: 'face', yaw: Math.atan2(px - t.x, pz - t.z) },
      { k: 'emote', n: 'hug', d: 3.4, fx: () => { onArrive(); this.ev.heart?.(new THREE.Vector3(this.pos.x, this.pos.y + 2, this.pos.z)) } },
    ])
  }
  /** they hugged us: turn toward them and hug back */
  hugBack(fx: number, fz: number) {
    this.cancel(); if (this.posture !== 'stand') this.queue.push({ k: 'post', p: 'stand' })
    this.queue.push({ k: 'face', yaw: Math.atan2(fx - this.pos.x, fz - this.pos.z) }, { k: 'emote', n: 'hug', d: 3.2, fx: () => this.ev.heart?.(new THREE.Vector3(this.pos.x, this.pos.y + 2, this.pos.z)) })
  }
  sunset(yaw: number) {
    this.cancel(); this.queue.push({ k: 'post', p: 'stand' }, { k: 'face', yaw }, { k: 'post', p: 'sit' }, { k: 'emote', n: 'gaze', d: 14 }, { k: 'call', fn: () => this.ev.message?.('The light is soft tonight.') })
  }
  startBreath() { if (!this.breathing) this.breathe() }
  /** a little heart floats up without interrupting what you are doing */
  sendHeart() { this.ev.heart?.(new THREE.Vector3(this.pos.x, this.pos.y + 2, this.pos.z)) }

  tap() {
    this.ev.heart?.(new THREE.Vector3(this.pos.x, this.pos.y + 1.7, this.pos.z))
    const keep = this.posture === 'lie'
    this.cancel(); if (keep) this.queue.push({ k: 'post', p: 'sit' })
    this.queue.push({ k: 'emote', n: Math.random() < 0.4 ? 'giggle' : 'wave', d: 2 })
  }

  /* ---------------- movement ---------------- */
  private canStand(x: number, z: number, from: THREE.Vector3) {
    if (Math.hypot(x, z) > WORLD.walk + 26) return false
    const dist = Math.hypot(x - from.x, z - from.z) || 1
    if ((height(x, z) - height(from.x, from.z)) / dist > 0.9 || slope(x, z) > 1.1) return false // mountains are walls
    const d = waterDepth(x, z)
    if (d > 0.42 && d > waterDepth(from.x, from.z)) return false
    return true
  }
  private pushOut(x: number, z: number, r: number) {
    for (const s of this.solids) {
      const dx = x - s.x, dz = z - s.z, m = s.r + r
      if (dx * dx + dz * dz < m * m) { const d = Math.hypot(dx, dz) || 0.001; x = s.x + (dx / d) * m; z = s.z + (dz / d) * m }
    }
    return { x, z }
  }
  private step(dx: number, dz: number) {
    const tries: [number, number][] = [[dx, dz], [dx, 0], [0, dz]]
    for (const [ax, az] of tries) {
      if (!ax && !az) continue
      const o = this.pushOut(this.pos.x + ax, this.pos.z + az, 0.34)
      if (this.canStand(o.x, o.z, this.pos)) { this.pos.x = o.x; this.pos.z = o.z; return true }
    }
    return false
  }

  private start(task: Task) {
    this.tt = 0
    switch (task.k) {
      case 'post': {
        if (task.p === this.posture) { this.cur = null; return }
        const i = ORDER.indexOf(this.posture), j = ORDER.indexOf(task.p), next = ORDER[i + Math.sign(j - i)]
        this.posture = next
        if (next !== task.p) this.queue.unshift(task)
        this.cur = { k: 'wait', d: TRANSITION[`${ORDER[i]}>${next}`] ?? 0.5 }
        break
      }
      case 'face': this.faceYaw = task.yaw; this.cur = { k: 'wait', d: 0.5 }; break
      case 'emote': this.emote = { n: task.n, t: 0, d: task.d }; this.emoteSeq++; task.fx?.(); break
      case 'call': task.fn(); this.cur = null; break
      case 'breath': this.breathing = true; break
      case 'walk': if (this.posture !== 'stand') { this.queue.unshift({ k: 'post', p: 'stand' }, task); this.cur = null }
    }
  }

  update(dt0: number, input: Input, camYaw: number): AvatarFrame {
    const dt = Math.min(dt0, 1 / 20)
    this.t += dt
    this.lastPos.copy(this.pos)

    // -- manual input takes over from any autonomous task
    const mag = Math.min(1, Math.hypot(input.x, input.y))
    this.manual = mag > 0.12
    if (this.manual) {
      if (this.cur || this.queue.length) this.cancel()
      this.idle = 0
      if (this.posture !== 'stand' && !this.cur && !this.queue.length) this.queue.push({ k: 'post', p: 'stand' })
    }

    // -- task runner
    if (!this.cur) { const nx = this.queue.shift(); if (nx) { this.cur = nx; this.start(nx) } else if (!this.manual) { this.idle += dt; if (this.idle > this.idleLimit) this.fidget() } }
    if (this.cur) this.idle = 0
    let wantSpeed = 0, faceDir: number | null = null, backpedal = false
    const c = this.cur
    if (c) {
      this.tt += dt
      if (c.k === 'wait' && this.tt >= c.d) this.cur = null
      else if (c.k === 'emote') { if (this.emote) this.emote.t = this.tt; if (this.tt >= c.d) { this.cur = null; this.emote = null } }
      else if (c.k === 'walk') {
        const dx = c.x - this.pos.x, dz = c.z - this.pos.z, dist = Math.hypot(dx, dz)
        if (dist < (c.r ?? 0.3) || this.stuck > 1.2) { this.cur = null; this.stuck = 0 }
        else { wantSpeed = 2.4 * Math.min(1, 0.35 + dist / 2.5); faceDir = Math.atan2(dx, dz); this.speedDir = faceDir }
      } else if (c.k === 'breath') {
        const T = 12, cyc = Math.floor(this.tt / T), q = this.tt % T, ph = q < 4 ? 'in' : q < 6 ? 'hold' : 'out'
        if (ph !== this.breathPhase) { this.breathPhase = ph; this.ev.breath?.(ph, cyc + 1) }
        this.breathAmt = q < 4 ? ease(q / 4) : q < 6 ? 1 : 1 - ease((q - 6) / 6)
        if (this.tt >= c.cycles * T) { this.cur = null; this.stopBreath() }
      }
    }
    if (this.cur?.k !== 'breath') this.breathAmt = 0

    if (this.manual && this.posture === 'stand' && !this.cur) {
      const f = new THREE.Vector3(Math.sin(camYaw), 0, Math.cos(camYaw)), r = new THREE.Vector3(-Math.cos(camYaw), 0, Math.sin(camYaw))
      const d = f.multiplyScalar(input.y).add(r.multiplyScalar(input.x))
      if (d.lengthSq() > 1) d.normalize()
      const wantRun = input.run
      wantSpeed = wantRun ? 4.4 * Math.min(1, mag) : 2.3 * mag
      backpedal = input.y < -0.4 && Math.abs(input.x) < 0.55
      if (backpedal) { wantSpeed *= 0.55; faceDir = camYaw; this.speedDir = Math.atan2(d.x, d.z) }
      else { faceDir = Math.atan2(d.x, d.z); this.speedDir = faceDir }
      this.runT = wantRun ? 1 : 0
    } else if (!this.manual) this.runT = 0

    // -- acceleration / deceleration
    const k = wantSpeed > this.speed ? 5.5 : 8
    this.speed += (wantSpeed - this.speed) * (1 - Math.exp(-dt * k))
    if (this.speed < 0.02 && wantSpeed === 0) this.speed = 0
    this.run += (this.runT - this.run) * (1 - Math.exp(-dt * 4))

    if (faceDir !== null && this.posture === 'stand') this.faceYaw = faceDir
    this.yaw += angDiff(this.yaw, this.faceYaw) * (1 - Math.exp(-dt * (this.speed > 0.1 ? 11 : 7)))

    if (this.speed > 0.01 && this.posture === 'stand') {
      const sd = this.speedDir
      const moved = this.step(Math.sin(sd) * this.speed * dt, Math.cos(sd) * this.speed * dt)
      this.stuck = moved || !this.cur ? 0 : this.stuck + dt
    }
    const gy = height(this.pos.x, this.pos.z)
    this.pos.y += (gy - this.pos.y) * (1 - Math.exp(-dt * 18))

    const realSpeed = Math.hypot(this.pos.x - this.lastPos.x, this.pos.z - this.lastPos.z) / Math.max(dt, 1e-4)
    this.moving = this.speed > 0.15 && realSpeed > 0.3
    this.walkW += ((this.moving ? 1 : 0) - this.walkW) * (1 - Math.exp(-dt * (this.moving ? 7 : 9)))
    if (this.walkW < 0.003) this.walkW = 0
    const A = (30 + 18 * this.run) * (Math.PI / 180)
    if (this.walkW > 0) this.phase += (Math.min(this.speed, realSpeed + 0.4) / (A * 0.47)) * 0.9 * dt * (backpedal ? -1 : 1)
    this.inWater = waterDepth(this.pos.x, this.pos.z) > 0.04

    // -- target pose (posture + emote + gaze) and spring-smoothing
    const tgt = clone(POSTURES[this.posture])
    if (this.emote) applyEmote(tgt, this.emote.n, this.emote.t, this.emote.d)
    tgt.breathAmt = this.breathAmt
    if (this.breathAmt > 0 || this.cur?.k === 'breath') { tgt.arc = -1; tgt.shR -= 10 * this.breathAmt }
    this.gaze(tgt, dt)

    this.nextBlink -= dt
    if (this.nextBlink <= 0 && this.blinkT < 0) { this.blinkT = 0; this.nextBlink = Math.random() < 0.2 ? 0.25 : rnd(2, 5.5) }
    if (this.blinkT >= 0) { this.blinkT += dt; const b = this.blinkT / 0.14; this.blink = b < 1 ? Math.sin(b * Math.PI) : 0; if (b >= 1) { this.blinkT = -1; this.blink = 0 } }

    for (const key of KEYS) {
      const fast = key === 'lookX' || key === 'lookY' || key === 'open' || key === 'arc' || key === 'mouth' || key === 'smile'
      const w = fast ? 14 : this.posture === 'lie' || this.posture === 'sit' ? 6.5 : 8.5, z = fast ? 0.9 : 0.72
      const v = this.vel[key] + (w * w * (tgt[key] - this.pose[key]) - 2 * z * w * this.vel[key]) * dt
      this.vel[key] = v; this.pose[key] += v * dt
    }

    const yawRate = angDiff(this.prevYaw, this.yaw) / Math.max(dt, 1e-4); this.prevYaw = this.yaw
    this.turnLean += (THREE.MathUtils.clamp(-yawRate * 0.02, -0.12, 0.12) * Math.min(1, this.speed) - this.turnLean) * (1 - Math.exp(-dt * 8))
    this.speedLean += (Math.min(1, this.speed / 4) - this.speedLean) * (1 - Math.exp(-dt * 6))

    if (!this.quiet && this.t > this.msgAt && this.cur?.k !== 'breath') {
      this.msgAt = this.t + rnd(30, 48)
      let i: number; do i = Math.floor(Math.random() * MESSAGES.length); while (i === this.lastMsg)
      this.lastMsg = i; this.ev.message?.(MESSAGES[i])
    }
    return {
      p: this.pose, walkW: this.walkW, phase: this.phase, run: this.run, t: this.t, blink: this.blink,
      idleBreath: Math.sin(this.t * (this.breathAmt > 0 ? 0.6 : 1.7)) * 0.5 + 0.5,
      lookYaw: this.lookYaw, lookPitch: this.lookPitch, turnLean: this.turnLean, speedLean: this.speedLean,
    }
  }
  private speedDir = 0
  private runT = 0

  private fidget() {
    this.idle = 0; this.idleLimit = rnd(5, 9)
    if (this.quiet && Math.random() < 0.4) return
    if (this.posture !== 'stand') { if (this.posture === 'sit') this.queue.push({ k: 'emote', n: Math.random() < 0.5 ? 'look' : 'gaze', d: rnd(3, 5) }); return }
    const r = Math.random()
    this.queue.push({ k: 'emote', n: r < 0.55 ? 'look' : r < 0.8 ? 'stretch' : 'wave', d: r < 0.55 ? rnd(3, 5) : r < 0.8 ? 4 : 2.4 })
  }

  private gaze(tgt: Pose, dt: number) {
    let yaw = 0, pitch = 0
    const skip = this.posture === 'lie' || this.breathAmt > 0 || (this.emote && ['look', 'reach', 'stretch'].includes(this.emote.n)) || this.manual
    if (!skip) {
      for (const b of this.butterflies) {
        const dx = b.x - this.pos.x, dz = b.z - this.pos.z, d = Math.hypot(dx, dz)
        if (d < 8 && d > 0.5) {
          yaw = THREE.MathUtils.clamp(angDiff(this.yaw, Math.atan2(dx, dz)), -0.9, 0.9)
          pitch = THREE.MathUtils.clamp(Math.atan2(b.y - (this.pos.y + 1), d), -0.4, 0.5) * -1
          break
        }
      }
    }
    this.lookYaw += (yaw - this.lookYaw) * (1 - Math.exp(-dt * 5)); this.lookPitch += (pitch - this.lookPitch) * (1 - Math.exp(-dt * 5))
    void tgt
  }
}
