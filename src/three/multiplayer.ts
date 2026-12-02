import * as THREE from 'three'
import { KEYS, POSTURES, applyEmote, clone, type Pose } from '../character/pose'
import type { Member, Net, NetState, Presence, ServerMsg } from '../net/client'
import type { Game } from './game'
import { Humanoid, defaultLook } from './humanoid'
import { height as groundY } from './terrain'
import { SUN_DIR } from './sky'

const DELAY = 110 // ms: render the partner slightly in the past so there are always two samples to blend
const MAX_EXTRAP = 250
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))

function labelSprite(text: string) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64
  const x = c.getContext('2d')!
  x.font = '600 28px Gabarito, system-ui, sans-serif'
  const w = Math.min(244, x.measureText(text).width + 36)
  x.fillStyle = 'rgba(251,244,228,.92)'; x.beginPath(); x.roundRect((256 - w) / 2, 10, w, 44, 22); x.fill()
  x.fillStyle = '#2f4a36'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 128, 33)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false }))
  s.scale.set(0.9, 0.225, 1); return s
}

/** The partner's body: network snapshots in, a smooth, animated character out. */
export class RemotePlayer {
  rig!: Humanoid
  member: Member
  status: Presence
  pos = new THREE.Vector3(); yaw = 0
  private buf: { t: number; x: number; y: number; z: number; yaw: number }[] = []
  private pose: Pose = clone(POSTURES.stand); private vel = Object.fromEntries(KEYS.map((k) => [k, 0])) as Pose
  private tgt = { po: 'stand' as NetState['po'], em: null as string | null, ed: 0, ei: -1, br: 0, sp: 0, run: 0 }
  private emoteT = 99
  private walkW = 0; private phase = 0; private t = Math.random() * 10; private blinkT = -1; private nextBlink = 2; private blink = 0
  private label!: THREE.Sprite; private last = new THREE.Vector3()
  private breath = 0

  private game: Game
  constructor(game: Game, member: Member) {
    this.game = game; this.member = member; this.status = member.status
    this.build()
    if (member.state) this.snap(member.state)
    this.applyStatus()
  }

  private build() {
    const m = this.member
    this.rig?.dispose(); if (this.rig) this.game.scene.remove(this.rig.root)
    const role = m.role ?? 'gf'
    this.rig = new Humanoid(role, m.appearance ?? defaultLook(role))
    this.game.scene.add(this.rig.root)
    if (this.label) { this.game.scene.remove(this.label) }
    this.label = labelSprite(m.display); this.game.scene.add(this.label)
    this.rig.root.visible = this.label.visible = !!m.state
  }
  setMember(m: Member) { this.member = m; this.build(); this.applyStatus() }

  private snap(s: NetState) {
    this.buf = [{ t: performance.now(), x: s.x, y: s.y, z: s.z, yaw: s.yaw }]
    this.pos.set(s.x, s.y, s.z); this.yaw = s.yaw; this.last.copy(this.pos)
    this.tgt.po = s.po; this.tgt.em = null
    this.rig.root.visible = this.label.visible = true
  }

  push(s: NetState) {
    const now = performance.now()
    const prev = this.buf[this.buf.length - 1]
    if (!prev || Math.hypot(prev.x - s.x, prev.z - s.z) > 25) { this.snap(s) } // teleport-sized jump: don't slide across the meadow
    else this.buf.push({ t: now, x: s.x, y: s.y, z: s.z, yaw: s.yaw })
    while (this.buf.length > 30) this.buf.shift()
    if (s.ei !== this.tgt.ei) { this.emoteT = 0 }
    Object.assign(this.tgt, { po: s.po, em: s.em, ed: s.ed, ei: s.ei, br: s.br, sp: s.sp, run: s.run })
    this.member.state = s
  }

  setStatus(s: Presence) { this.status = s; this.member.status = s; this.applyStatus() }
  private applyStatus() {
    const away = this.status === 'offline' || this.status === 'reconnecting'
    this.rig.root.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined
      if (m && !(o as THREE.Sprite).isSprite) { m.transparent = away; m.opacity = away ? 0.42 : 1; m.needsUpdate = true }
    })
    const old = this.label
    this.label = labelSprite(this.status === 'reconnecting' ? `${this.member.display} · reconnecting` : away ? `${this.member.display} · away` : this.member.display)
    this.label.visible = old.visible; this.game.scene.remove(old); this.game.scene.add(this.label)
  }

  update(dt: number) {
    this.t += dt
    // --- interpolate the buffered snapshots at (now - DELAY); extrapolate briefly if the stream stalls
    const rt = performance.now() - DELAY, b = this.buf
    if (b.length) {
      let i = b.length - 1
      while (i > 0 && b[i - 1].t > rt) i--
      const a = b[Math.max(0, i - 1)], c = b[i]
      if (rt <= c.t || b.length === 1) {
        const k = c.t === a.t ? 1 : Math.min(1, Math.max(0, (rt - a.t) / (c.t - a.t)))
        this.pos.set(a.x + (c.x - a.x) * k, a.y + (c.y - a.y) * k, a.z + (c.z - a.z) * k); this.yaw = a.yaw + angDiff(a.yaw, c.yaw) * k
      } else if (b.length > 1) {
        const p = b[b.length - 2], d = Math.max(1, c.t - p.t), over = Math.min(MAX_EXTRAP, rt - c.t) / d
        this.pos.set(c.x + (c.x - p.x) * over, c.y + (c.y - p.y) * over, c.z + (c.z - p.z) * over); this.yaw = c.yaw
      }
    }
    this.pos.y = this.pos.y * 0.5 + Math.max(this.pos.y, groundY(this.pos.x, this.pos.z)) * 0.5 // never sink into the hills
    const sp = Math.hypot(this.pos.x - this.last.x, this.pos.z - this.last.z) / Math.max(dt, 1e-4); this.last.copy(this.pos)
    const moving = this.tgt.po === 'stand' && sp > 0.25
    this.walkW += ((moving ? 1 : 0) - this.walkW) * (1 - Math.exp(-dt * (moving ? 7 : 9)))
    if (this.walkW < 0.003) this.walkW = 0
    const run = this.tgt.run
    if (this.walkW > 0) this.phase += (Math.min(sp, 5) / ((30 + 18 * run) * (Math.PI / 180) * 0.47)) * 0.9 * dt

    // --- pose: posture + emote layer, spring-smoothed exactly like the local character
    this.emoteT += dt
    const t = clone(POSTURES[this.tgt.po])
    if (this.tgt.em && this.emoteT < this.tgt.ed) applyEmote(t, this.tgt.em, this.emoteT, this.tgt.ed)
    this.breath += ((this.tgt.br ? 0.5 + 0.5 * Math.sin(this.t * 0.52 - 1.5) : 0) - this.breath) * (1 - Math.exp(-dt * 2))
    t.breathAmt = this.breath
    if (this.breath > 0.02) { t.arc = -1 }
    for (const key of KEYS) {
      const fast = key === 'lookX' || key === 'lookY' || key === 'open' || key === 'arc' || key === 'mouth' || key === 'smile'
      const w = fast ? 14 : this.tgt.po === 'lie' || this.tgt.po === 'sit' ? 6.5 : 8.5, z = fast ? 0.9 : 0.72
      const v = this.vel[key] + (w * w * (t[key] - this.pose[key]) - 2 * z * w * this.vel[key]) * dt
      this.vel[key] = v; this.pose[key] += v * dt
    }
    this.nextBlink -= dt
    if (this.nextBlink <= 0 && this.blinkT < 0) { this.blinkT = 0; this.nextBlink = 2 + Math.random() * 3.5 }
    if (this.blinkT >= 0) { this.blinkT += dt; const k = this.blinkT / 0.14; this.blink = k < 1 ? Math.sin(k * Math.PI) : 0; if (k >= 1) { this.blinkT = -1; this.blink = 0 } }

    this.rig.root.position.copy(this.pos); this.rig.root.rotation.y = this.yaw
    this.rig.apply({
      p: this.pose, walkW: this.walkW, phase: this.phase, run: this.walkW * run, t: this.t, blink: this.blink,
      idleBreath: Math.sin(this.t * (this.breath > 0 ? 0.6 : 1.7)) * 0.5 + 0.5,
      lookYaw: 0, lookPitch: 0, turnLean: 0, speedLean: Math.min(1, sp / 4),
    })
    this.label.position.set(this.pos.x, this.rig.headWorld.y + 0.38, this.pos.z)
  }

  dispose() { this.rig.dispose(); this.game.scene.remove(this.rig.root, this.label) }
}

/** Glue between the local controller, the network and the partner's avatar. */
export class Multiplayer {
  remote: RemotePlayer | null = null
  onNote?: (text: string) => void
  onPartner?: (m: Member | null, status: Presence) => void
  private sendAcc = 0; private lastKey = ''

  private game: Game; readonly net: Net
  constructor(game: Game, net: Net, partner: Member | null) {
    this.game = game; this.net = net
    if (partner) this.remote = new RemotePlayer(game, partner)
    net.onMsg = (m) => this.onMsg(m)
    const ev = game.ctl.ev, orig = ev.heart // every heart you make, by tap, hug or button, floats up for them too
    ev.heart = (p) => { orig?.(p); this.emit('heart') }
  }

  get status(): Presence { return this.remote?.status ?? 'offline' }
  get name() { return this.remote?.member.display ?? 'Your person' }

  onMsg(m: ServerMsg) {
    switch (m.t) {
      case 'welcome': // (re)connected: resync everything about the partner
        if (m.partner) { if (this.remote) { this.remote.setMember(m.partner); if (m.partner.state) this.remote.push(m.partner.state) } else this.remote = new RemotePlayer(this.game, m.partner); this.remote.setStatus(m.partner.status) }
        this.onPartner?.(this.remote?.member ?? null, this.status)
        this.lastKey = ''; break
      case 'presence':
        if (!this.remote) return
        if (m.status !== 'online' && m.state) this.remote.member.state = m.state
        this.remote.setStatus(m.status)
        if (m.status === 'online' && m.state) this.remote.push(m.state)
        this.onPartner?.(this.remote.member, m.status)
        if (m.status === 'online') this.onNote?.(`${this.name} is here`)
        break
      case 'partner': if (this.remote) this.remote.setMember(m.partner); else this.remote = new RemotePlayer(this.game, m.partner); this.onPartner?.(m.partner, this.status); break
      case 's': this.remote?.push(m.s); break
      case 'e': this.onEvent(m.n, m.d); break
    }
  }

  private onEvent(n: string, d: { x?: number; z?: number }) {
    const r = this.remote; if (!r) return
    const hp = new THREE.Vector3(r.pos.x, r.rig.headWorld.y + 0.4, r.pos.z)
    if (n === 'heart') this.game.spawnHeart(hp)
    else if (n === 'wave') this.onNote?.(`${this.name} waves at you`)
    else if (n === 'hug') { this.game.spawnHeart(hp); if (Math.hypot(this.game.ctl.pos.x - r.pos.x, this.game.ctl.pos.z - r.pos.z) < 7) this.game.ctl.hugBack(d.x ?? r.pos.x, d.z ?? r.pos.z); this.onNote?.(`${this.name} gave you a hug`) }
    else if (n === 'breathe') { this.game.ctl.startBreath(); this.onNote?.(`Breathing with ${this.name}`) }
    else if (n === 'sunset') this.onNote?.(`${this.name} is watching the sunset`)
  }

  emit(n: string, d: Record<string, number> = {}) { this.net.send({ t: 'e', n, d }) }

  /** called every frame by the game */
  update(dt: number) {
    this.remote?.update(dt)
    if (this.net.status !== 'online') return // never overwrite the saved position before the server has said hello
    const c = this.game.ctl
    this.sendAcc += dt
    const key = `${c.posture}|${c.emote?.n ?? ''}|${c.emoteSeq}|${c.breathing ? 1 : 0}`
    if (this.sendAcc >= 1 / 15 || key !== this.lastKey) { // 15 Hz, plus instantly on any posture/emote change
      this.sendAcc = 0; this.lastKey = key
      this.net.send({ t: 's', s: { x: c.pos.x, y: c.pos.y, z: c.pos.z, yaw: c.yaw, sp: c.speed, run: c.run, po: c.posture, em: c.emote?.n ?? null, ed: c.emote?.d ?? 0, ei: c.emoteSeq, br: c.breathing ? 1 : 0 } })
    }
  }

  /* ---- couple actions ---- */
  private partnerPos() { const r = this.remote; return r ? r.pos : null }
  wave() { this.game.ctl.wave(); this.emit('wave') }
  heart() { this.game.ctl.sendHeart() }
  hug() {
    const p = this.partnerPos(); if (!p) return
    if (this.status !== 'online') { this.onNote?.(`${this.name} isn't here right now. A heart will have to do.`); return this.game.ctl.sendHeart() }
    this.game.ctl.hugTo(p.x, p.z, () => this.emit('hug', { x: this.game.ctl.pos.x, z: this.game.ctl.pos.z }))
  }
  goTo() { const p = this.partnerPos(); if (p) this.game.ctl.goToPartner(p.x, p.z) }
  sitBeside() { const r = this.remote; if (r) this.game.ctl.sitBeside(r.pos.x, r.pos.z, r.yaw) }
  breathe() { const c = this.game.ctl; const was = c.breathing; c.breathe(); if (!was) this.emit('breathe') }
  sunset() { this.game.ctl.sunset(Math.atan2(SUN_DIR.x, SUN_DIR.z)); this.emit('sunset') }

  dispose() { this.remote?.dispose(); this.net.close() }
}
