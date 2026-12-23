import * as THREE from 'three'
import { rng } from './noise'
import { WORLD, height, jungleK, slope, waterLevel } from './terrain'
import { inCottage, inKeepClear } from './landmarks'
import { SUN_DIR } from './sky'
import type { SkyKind, Weather } from '../settings'

// Shared world events. Everything is derived from the wall clock, the shared weather and fixed seeds, so both partners see
// the same rainbow and the same rare bloom at the same spot without a single network message or database write.

const hash = (n: number) => { const x = Math.sin(n * 91.345 + 47.853) * 43758.5453; return x - Math.floor(x) }
/** a starbloom slot is 10 minutes; in most slots one opens somewhere for the first 4 */
export const BLOOM = { SLOT: 600, OPEN: 240, CHANCE: 0.7, REACH: 2.1 }
/** besides after rain, a rainbow sometimes appears on a clear day: one 15-minute slot in five, for its first 2 minutes */
const RAINBOW = { SLOT: 900, SHOW: 120, CHANCE: 0.2, AFTER_RAIN: 110 }

/** fixed candidate spots for the rare bloom: open, dry, gentle ground in the meadow and the countryside, never in a landmark */
export function bloomSites(n = 20): { x: number; z: number }[] {
  const R = rng(9091), out: { x: number; z: number }[] = []
  for (let i = 0; i < 4000 && out.length < n; i++) {
    const a = R() * Math.PI * 2, d = 30 + Math.sqrt(R()) * (WORLD.walk - 50), x = Math.cos(a) * d, z = Math.sin(a) * d
    if (waterLevel(x, z) > -1e5 || slope(x, z) > 0.32 || inKeepClear(x, z) || inCottage(x, z) || jungleK(x, z) > 0.25) continue
    if (out.some((p) => Math.hypot(p.x - x, p.z - z) < 40)) continue
    out.push({ x, z })
  }
  return out
}
/** which site is blooming at wall-clock second `now` (-1: none), and how far into its opening (seconds) */
export function bloomAt(now: number, sites: number): { site: number; slot: number; age: number } {
  const slot = Math.floor(now / BLOOM.SLOT), age = now - slot * BLOOM.SLOT
  if (!sites || age >= BLOOM.OPEN || hash(slot) >= BLOOM.CHANCE) return { site: -1, slot, age }
  return { site: Math.floor(hash(slot + 0.37) * sites) % sites, slot, age }
}

export interface EventCtx { cam: THREE.Vector3; me: THREE.Vector3; away: boolean; flying: boolean; sky: SkyKind; weather: Weather }
export interface EventHooks { say(s: string): void; found(kind: 'bloom' | 'rainbow', p: THREE.Vector3): void }

export class WorldEvents {
  readonly group = new THREE.Group()
  readonly sites = bloomSites()
  private hooks: EventHooks
  // rainbow
  private bow: THREE.Mesh; private bowU = { uK: { value: 0 } }; private bowK = 0; private afterRain = 0; private wasRain = false; private bowSeen = false
  // starbloom
  private bloom = new THREE.Group(); private petals = new THREE.Group(); private glow: THREE.Sprite; private pillar: THREE.Mesh; private sparks: THREE.Points
  private site = -1; private foundSlot = -1; private open = 0

  constructor(hooks: EventHooks) {
    this.hooks = hooks
    // the rainbow: a half ring facing the camera, coloured across its width, added on top of the sky
    const g = new THREE.RingGeometry(0.86, 1, 120, 1, 0, Math.PI)
    this.bow = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: this.bowU, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: /* glsl */ `varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uK; varying vec2 vP;
        vec3 hue(float h) { return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }
        void main() {
          float t = clamp((length(vP) - 0.86) / 0.14, 0.0, 1.0);
          float a = pow(sin(3.14159 * t), 0.8) * smoothstep(0.0, 0.22, vP.y) * uK * 0.3;
          gl_FragColor = vec4(hue(mix(0.76, 0.0, t)) * a, 1.0);
        }`,
    }))
    this.bow.frustumCulled = false; this.bow.visible = false; this.bow.renderOrder = -1; this.group.add(this.bow)

    // the starbloom: a pale glowing flower with a soft halo, a faint column of light to find it by, and rising sparkles
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.025, 0.55, 6).translate(0, 0.275, 0), new THREE.MeshLambertMaterial({ color: '#4f8f45' }))
    const leaf = new THREE.SphereGeometry(1, 8, 4).scale(0.05, 0.012, 0.16).translate(0, 0.12, 0.13)
    const leaves = new THREE.Mesh(leaf, stem.material); const leaves2 = leaves.clone(); leaves2.rotation.y = Math.PI * 0.9
    const petalMat = new THREE.MeshBasicMaterial({ color: '#e9e4ff', toneMapped: false }), coreMat = new THREE.MeshBasicMaterial({ color: '#fff2a8', toneMapped: false })
    for (let i = 0; i < 7; i++) {
      const p = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 5).scale(0.055, 0.014, 0.15).translate(0, 0, 0.13), petalMat)
      p.rotation.set(-0.5, (i / 7) * Math.PI * 2, 0, 'YXZ'); this.petals.add(p)
    }
    this.petals.add(new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), coreMat)); this.petals.position.y = 0.56
    const cv = document.createElement('canvas'); cv.width = cv.height = 64
    const x = cv.getContext('2d')!, grd = x.createRadialGradient(32, 32, 0, 32, 32, 32)
    grd.addColorStop(0, 'rgba(235,230,255,0.95)'); grd.addColorStop(0.35, 'rgba(190,180,255,0.35)'); grd.addColorStop(1, 'rgba(160,150,255,0)')
    x.fillStyle = grd; x.fillRect(0, 0, 64, 64)
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }))
    this.glow.scale.setScalar(1.6); this.glow.position.y = 0.56
    this.pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.9, 36, 16, 1, true).translate(0, 18, 0), new THREE.ShaderMaterial({
      uniforms: { uK: { value: 0 } }, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: /* glsl */ `varying float vY; void main() { vY = position.y / 36.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `uniform float uK; varying float vY; void main() { gl_FragColor = vec4(vec3(0.62, 0.58, 1.0) * pow(1.0 - vY, 2.2) * uK * 0.35, 1.0); }`,
    }))
    const n = 28, sp = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) { sp[i * 3] = (hash(i) - 0.5) * 1.2; sp[i * 3 + 1] = hash(i + 9) * 2.4; sp[i * 3 + 2] = (hash(i + 21) - 0.5) * 1.2 }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3))
    this.sparks = new THREE.Points(sg, new THREE.PointsMaterial({ color: '#efeaff', size: 0.06, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }))
    this.bloom.add(stem, leaves, leaves2, this.petals, this.glow, this.pillar, this.sparks)
    this.bloom.visible = false; this.group.add(this.bloom)
  }

  /** where today's starbloom is, while one is open (for a hint or the map); null otherwise */
  get bloomSpot() { return this.site >= 0 ? this.sites[this.site] : null }

  update(dt: number, t: number, c: EventCtx) {
    const now = Date.now() / 1000
    this.rainbow(dt, now, c)
    this.starbloom(dt, t, now, c)
  }

  private rainbow(dt: number, now: number, c: EventCtx) {
    const rain = c.weather === 'rain' || c.weather === 'storm'
    if (this.wasRain && !rain) this.afterRain = RAINBOW.AFTER_RAIN // the shower passed: the sun comes through
    this.wasRain = rain; this.afterRain = Math.max(0, this.afterRain - dt)
    const slot = Math.floor(now / RAINBOW.SLOT), clock = now - slot * RAINBOW.SLOT < RAINBOW.SHOW && hash(slot + 5.1) < RAINBOW.CHANCE && c.weather === 'clear'
    const lit = c.sky === 'night' || c.away ? 0 : c.sky === 'sunset' ? 0.8 : 1
    const target = lit * Math.max(this.afterRain > 0 ? 1 : 0, clock ? 0.85 : 0, c.weather === 'rain' && c.sky === 'day' ? 0.4 : 0)
    this.bowK += (target - this.bowK) * (1 - Math.exp(-dt * (target > this.bowK ? 0.35 : 0.6))) // fades in slowly, out a little faster
    this.bowU.uK.value = this.bowK; this.bow.visible = this.bowK > 0.01
    if (target > 0.5 && !this.bowSeen) { this.bowSeen = true; this.hooks.say('A rainbow, right across the sky. Turn your back to the sun.'); this.hooks.found('rainbow', c.me) }
    if (target === 0 && this.bowK < 0.05) this.bowSeen = false
    if (!this.bow.visible) return
    // it always sits opposite the sun, as far below the horizon as the sun is above it (42 degrees across)
    const d = 430, h = Math.hypot(SUN_DIR.x, SUN_DIR.z) || 1, elev = Math.atan2(SUN_DIR.y, h)
    this.bow.position.set(c.cam.x - (SUN_DIR.x / h) * d, c.cam.y - Math.tan(elev) * d, c.cam.z - (SUN_DIR.z / h) * d)
    this.bow.scale.setScalar(Math.tan((42 * Math.PI) / 180) * Math.hypot(d, Math.tan(elev) * d))
    this.bow.lookAt(c.cam)
  }

  private starbloom(dt: number, t: number, now: number, c: EventCtx) {
    const b = bloomAt(now, this.sites.length), was = this.site
    this.site = c.away ? -1 : b.site
    if (this.site !== was) {
      if (this.site >= 0) {
        const s = this.sites[this.site]; this.bloom.position.set(s.x, height(s.x, s.z), s.z); this.open = 0
        if (this.foundSlot !== b.slot && Math.hypot(s.x - c.me.x, s.z - c.me.z) < 170) this.hooks.say('Somewhere nearby, a rare starbloom is opening. Look for a soft column of light.')
      }
    }
    this.bloom.visible = this.site >= 0; if (!this.bloom.visible) return
    // opens over the first seconds, closes over the last ones
    const closing = Math.max(0, Math.min(1, (BLOOM.OPEN - b.age) / 12)), target = Math.min(1, b.age / 6) * closing
    this.open += (target - this.open) * (1 - Math.exp(-dt * 3))
    const near = Math.hypot(this.bloom.position.x - c.me.x, this.bloom.position.z - c.me.z)
    this.petals.scale.setScalar(0.2 + 0.8 * this.open); this.petals.rotation.y = t * 0.3
    this.petals.children.forEach((p, i) => { if (i < 7) p.rotation.x = -0.15 - 0.55 * this.open - 0.05 * Math.sin(t * 1.4 + i) })
    this.glow.material.opacity = this.open * (0.75 + 0.25 * Math.sin(t * 2.2))
    ;(this.pillar.material as THREE.ShaderMaterial).uniforms.uK.value = this.open * Math.min(1, Math.max(0, (near - 8) / 20)) // fades out once you are close
    const pa = this.sparks.geometry.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < pa.count; i++) { let y = pa.getY(i) + dt * (0.25 + 0.2 * hash(i + 3)); if (y > 2.4) y = 0.4; pa.setY(i, y) }
    pa.needsUpdate = true; (this.sparks.material as THREE.PointsMaterial).opacity = this.open
    if (this.foundSlot !== b.slot && near < BLOOM.REACH && !c.flying && this.open > 0.6) {
      this.foundSlot = b.slot
      this.hooks.say('A starbloom, fully open. It only lasts a few minutes. Added to the journal.')
      this.hooks.found('bloom', this.bloom.position)
    }
  }
}
