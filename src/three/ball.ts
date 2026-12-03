import * as THREE from 'three'
import { height, waterDepth } from './terrain'

export type BallState = 'none' | 'hand' | 'air' | 'rest' | 'mouth'
const R = 0.07, G = 9.8, STEP = 1 / 90

/**
 * The one ball in the world. It is in somebody's hand, in the air, lying on the grass, or in Paapie's mouth.
 * The flight is a fixed-step simulation (so both screens get the same bounces), and it is thrown from a hand to a
 * landing spot that was sent over the wire, so nothing continuous is transmitted.
 */
export class Ball {
  readonly mesh: THREE.Mesh
  state: BallState = 'none'
  owner: 'me' | 'remote' = 'me'
  /** counts throws; Paapie reacts once to each */
  seq = 0
  thrower: 'me' | 'remote' = 'me'
  readonly landing = new THREE.Vector3()
  /** seconds since it came to rest */
  restT = 0
  private vel = new THREE.Vector3(); private acc = 0; private bounces = 0

  constructor() {
    const c = document.createElement('canvas'); c.width = 128; c.height = 64
    const x = c.getContext('2d')!
    x.fillStyle = '#d5e64a'; x.fillRect(0, 0, 128, 64)
    x.strokeStyle = '#f7f6e8'; x.lineWidth = 4; x.lineCap = 'round'
    x.beginPath(); x.moveTo(0, 18); x.bezierCurveTo(32, 46, 64, -4, 96, 26); x.bezierCurveTo(110, 36, 120, 30, 128, 18); x.stroke()
    x.beginPath(); x.moveTo(0, 50); x.bezierCurveTo(32, 76, 64, 24, 96, 56); x.bezierCurveTo(110, 66, 120, 60, 128, 50); x.stroke()
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(R, 14, 10), new THREE.MeshLambertMaterial({ map: tex }))
    this.mesh.castShadow = true; this.mesh.visible = false
  }

  /** hold it in a hand (the position is set each frame by update) */
  hold(owner: 'me' | 'remote') { this.state = 'hand'; this.owner = owner; this.mesh.visible = true }
  hide() { this.state = 'none'; this.mesh.visible = false }

  /** thrown from `from` to land at x,z */
  throw(from: THREE.Vector3, x: number, z: number, by: 'me' | 'remote') {
    const gy = height(x, z) + R, T = THREE.MathUtils.clamp(0.55 + Math.hypot(x - from.x, z - from.z) * 0.065, 0.7, 1.5)
    this.landing.set(x, gy, z)
    this.mesh.position.copy(from)
    this.vel.set((x - from.x) / T, (gy - from.y + 0.5 * G * T * T) / T, (z - from.z) / T)
    this.state = 'air'; this.mesh.visible = true; this.acc = 0; this.bounces = 0; this.rolling = false; this.restT = 0; this.thrower = by; this.seq++
  }
  /** it is in the dog's mouth (update puts it there) */
  toMouth() { this.state = 'mouth'; this.mesh.visible = true }
  /** let go at x,z (onto the ground) */
  dropAt(x: number, z: number) { this.mesh.position.set(x, height(x, z) + R, z); this.state = 'rest'; this.restT = 0; this.vel.set(0, 0, 0); this.mesh.visible = true }
  get speed() { return this.state === 'air' ? this.vel.length() : 0 }

  update(dt: number, hand: THREE.Vector3 | null, mouth: THREE.Vector3 | null) {
    const m = this.mesh
    if (this.state === 'hand') { if (hand) m.position.copy(hand) }
    else if (this.state === 'mouth') { if (mouth) m.position.copy(mouth) }
    else if (this.state === 'air') {
      this.acc += Math.min(dt, 0.1)
      while (this.acc >= STEP && this.state === 'air') {
        this.acc -= STEP
        this.vel.y -= G * STEP
        m.position.addScaledVector(this.vel, STEP)
        const gy = height(m.position.x, m.position.z) + R
        if (waterDepth(m.position.x, m.position.z) > 0.25 && m.position.y < gy + 0.02) { this.vel.set(0, 0, 0); this.state = 'rest'; this.restT = 0; m.position.y = gy; break } // it stops at the water's edge, so Paapie can fetch it
        if (m.position.y <= gy && this.vel.y < 0) {
          m.position.y = gy
          this.bounces++
          if (this.bounces >= 4 || Math.abs(this.vel.y) < 1.1) { // settles; a little roll first
            this.vel.y = 0; this.vel.x *= 0.5; this.vel.z *= 0.5
            if (Math.hypot(this.vel.x, this.vel.z) < 0.25) this.vel.set(0, 0, 0)
            this.state = this.vel.lengthSq() ? 'air' : 'rest'
            if (this.state === 'air') this.rolling = true
            else this.restT = 0
          } else { this.vel.y *= -0.42; this.vel.x *= 0.66; this.vel.z *= 0.66 }
        }
        if (this.rolling && this.state === 'air') { // rolling on the ground: friction, follow the terrain, stop
          const k = Math.max(0, 1 - 3.2 * STEP); this.vel.x *= k; this.vel.z *= k; this.vel.y = 0
          m.position.y = height(m.position.x, m.position.z) + R
          if (Math.hypot(this.vel.x, this.vel.z) < 0.08) { this.vel.set(0, 0, 0); this.state = 'rest'; this.restT = 0; this.rolling = false }
        }
      }
      m.rotation.x += this.vel.z * dt * 8; m.rotation.z -= this.vel.x * dt * 8
    } else if (this.state === 'rest') {
      this.restT += dt
      if (this.restT > 90) this.hide() // lost to the long grass
    }
  }
  private rolling = false
}
