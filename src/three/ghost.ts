import * as THREE from 'three'
import { height, jungleK, waterLevel } from './terrain'
import type { NetState } from '../net/state'

/**
 * The hollow's night ghost: after dark it appears near one of you and hunts them through the jungle. Within 22 m it rushes,
 * faster than a walk but slower than a run, so running gets you away. If it reaches you: "Boo!" and you are frozen until your
 * partner reaches you (or the ghost carries you out of the jungle, see Game). Then it fades and comes back for whoever is free. It never leaves the jungle. One screen runs its brain (the same one that runs Paapie);
 * the other eases to what it sends (`gs` state, `gx`/`gz` position, `gt` the slot it is after), so both see one ghost.
 */
export const GHOST = { HUNT: 1.8, CHASE: 3.6, SEE: 22, LOSE: 36, CATCH: 1.1 }
export type GhostState = 0 | 1 | 2 | 3 // hidden, wandering, chasing, boo
export interface GhostCtx { me: THREE.Vector3; mySlot: number; other: THREE.Vector3 | null; otherSlot: number; night: number; meFrozen?: boolean; otherFrozen?: boolean }
export interface GhostEvents { appear(slot: number): void; chase(slot: number): void; boo(slot: number): void; lost(): void }

const angDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
const ground = (x: number, z: number) => Math.max(height(x, z), waterLevel(x, z))

export class Ghost {
  readonly group = new THREE.Group()
  readonly pos = new THREE.Vector3(0, -100, 0)
  state: GhostState = 0
  target = 0 // slot it is after
  private authority = true
  private yaw = 0; private alpha = 0; private t = 0; private stT = 0; private cool = 6
  private net = { x: 0, z: 0, vx: 0, vz: 0, t: 0, init: false }
  private sent = { t: 0, x: 0, z: 0, s: 0 as GhostState, g: 0 }
  private body: THREE.Mesh; private bodyMat: THREE.MeshStandardMaterial; private glow: THREE.Sprite; private base: Float32Array
  private wisps: THREE.Sprite[] = []
  private ice: THREE.Sprite[] = []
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
  attach(scene: THREE.Object3D) { scene.add(this.group, ...this.wisps, ...this.ice) }
  /** an icy glow round someone the ghost has frozen (0 me, 1 my partner); null hides it */
  chill(i: number, p: THREE.Vector3 | null) {
    const s = this.ice[i]; s.visible = !!p; if (!p) return
    s.position.set(p.x, p.y + 1, p.z); s.scale.set(2.2, 2.8, 1); (s.material as THREE.SpriteMaterial).opacity = 0.5 + 0.2 * Math.sin(this.t * 6 + i)
  }

  setAuthority(a: boolean) { if (a !== this.authority) { this.authority = a; this.net.init = false } }
  get visible() { return this.alpha > 0.01 }

  /** the brain (authority only): at night it picks one of you in the jungle and hunts them; close up it rushes; frozen people are left alone */
  private brain(dt: number, c: GhostCtx) {
    const ppl = [{ p: c.me, s: c.mySlot, f: c.meFrozen }, ...(c.other ? [{ p: c.other, s: c.otherSlot, f: c.otherFrozen }] : [])]
      .filter((q) => !q.f && jungleK(q.p.x, q.p.z) > 0.15 && q.p.y - height(q.p.x, q.p.z) < 3) // flying high: out of its reach
    const active = c.night > 0.6 && ppl.length > 0
    this.stT += dt
    if (this.state === 0) {
      this.cool -= dt
      if (!active || this.cool > 0) return
      const pick = ppl[Math.floor(Math.random() * ppl.length)], q = pick.p // it comes for one of you: 18-26 m off, in the jungle
      for (let i = 0; i < 16; i++) { const a = Math.random() * 6.283, d = 18 + Math.random() * 8, x = q.x + Math.cos(a) * d, z = q.z + Math.sin(a) * d; if (jungleK(x, z) > 0.4) { this.pos.set(x, ground(x, z) + 0.9, z); this.target = pick.s; this.go(1); return } }
      this.cool = 2; return
    }
    if (this.state === 3) { if (this.stT > 1.6) { this.go(0); this.cool = 10 + Math.random() * 4 } return }
    if (!active) { if (this.state > 0) this.ev?.lost(); this.go(0); this.cool = 4; return } // out of the jungle (or dawn): it lets you go
    const tq = ppl.find((q) => q.s === this.target) ?? ppl[0] // its quarry got away (left, or frozen): the other one
    if (tq.s !== this.target) { this.target = tq.s; if (this.state === 2) this.go(1) }
    const d = Math.hypot(tq.p.x - this.pos.x, tq.p.z - this.pos.z)
    if (this.state === 1) { // hunting: drifting after its quarry, never far behind
      if (d < GHOST.SEE) { this.go(2); return }
      this.move(dt, tq.p.x, tq.p.z, d > 45 ? GHOST.CHASE : GHOST.HUNT)
      return
    }
    // the rush: outrun it and it falls back to hunting
    if (d > GHOST.LOSE) { this.go(1); this.ev?.lost(); return }
    if (d < GHOST.CATCH && Math.abs(tq.p.y + 1 - this.pos.y) < 2) { this.go(3); return }
    this.move(dt, tq.p.x, tq.p.z, GHOST.CHASE)
  }
  private go(s: GhostState) {
    const was = this.state; this.state = s; this.stT = 0
    if (s === 1 && was === 0) this.ev?.appear(this.target)
    if (s === 2) this.ev?.chase(this.target)
    if (s === 3) this.ev?.boo(this.target)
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
    const want = this.state === 0 ? 0 : this.state === 3 ? Math.max(0, 1 - this.stT / 1.6) : 1
    this.alpha += (want - this.alpha) * (1 - Math.exp(-dt * (want > this.alpha ? 1.4 : 2.5)))
    if (this.alpha < 0.01 && this.state === 0) this.alpha = 0
    const vis = this.alpha > 0.01; this.group.visible = vis
    for (const w of this.wisps) w.visible = vis
    if (!vis) return
    // float: bob over the ground (or water), lean into the chase, a lunge on "boo"
    const gy = ground(this.pos.x, this.pos.z) + 0.75 + Math.sin(this.t * 2.1) * 0.18
    this.pos.y += (gy - this.pos.y) * (1 - Math.exp(-dt * 4))
    const boo = this.state === 3 ? Math.sin(Math.min(1, this.stT / 0.35) * Math.PI) : 0
    this.group.position.copy(this.pos); this.group.rotation.set(this.state === 2 ? 0.25 : 0.05, this.yaw, Math.sin(this.t * 1.3) * 0.06)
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
