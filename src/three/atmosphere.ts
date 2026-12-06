import * as THREE from 'three'
import { SUN_DIR, HORIZON, ZENITH } from './sky'
import type { SkyKind } from '../settings'
import { sound } from '../audio/sound'

// Time of day and weather. Everything here is local: nothing is stored or sent, apart from the couple's
// "sunset" / "stars" events, which just ask the partner's screen to pick the same sky.

interface Look {
  horizon: string; mid: string; zenith: string; fog: string; fogK: number // fog density multiplier
  sun: string; sunI: number; dir: [number, number, number]; glow: string; band: string
  hemiSky: string; hemiGround: string; hemiI: number
  grass: [number, number, number]; tone: string; stars: number; water: number
}
const LOOKS: Record<SkyKind, Look> = {
  day: { horizon: '#e9f0e2', mid: '#9fd3f2', zenith: '#4d9be0', fog: '#d6e6ee', fogK: 1, sun: '#ffe1b0', sunI: 2.3, dir: [-0.55, 0.42, 0.62], glow: '#ffcc80', band: '#000000', hemiSky: '#cfe6ff', hemiGround: '#86a85a', hemiI: 1.7, grass: [1.04, 1, 0.9], tone: '#ffffff', stars: 0, water: 1 },
  sunset: { horizon: '#ffb673', mid: '#f0788f', zenith: '#3c4696', fog: '#f4b394', fogK: 1.1, sun: '#ff8a4a', sunI: 2.3, dir: [-0.55, 0.33, 0.62], glow: '#ff8440', band: '#ff5a38', hemiSky: '#ffc2b0', hemiGround: '#8a5f4c', hemiI: 1.1, grass: [1.02, 0.74, 0.6], tone: '#ffc4b0', stars: 0, water: 0.9 },
  night: { horizon: '#1d2a4a', mid: '#131d3c', zenith: '#050a1c', fog: '#18223e', fogK: 1.2, sun: '#a9bcff', sunI: 0.7, dir: [-0.4, 0.5, 0.6], glow: '#cfdcff', band: '#1a2a5c', hemiSky: '#5568a8', hemiGround: '#243044', hemiI: 0.75, grass: [0.34, 0.44, 0.6], tone: '#3b4a78', stars: 1, water: 0.5 },
}
const RAIN_GREY = new THREE.Color('#8a96a2'), JUNGLE_FOG = new THREE.Color('#2f5a40')
const mix = (a: number, b: number, k: number) => a + (b - a) * k

interface Parts {
  scene: THREE.Scene; sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight
  sky: { dome: THREE.ShaderMaterial; setLook(stars: number, tone: THREE.Color): void }
  water: { sky(s: THREE.Vector3, h: THREE.Color, z: THREE.Color, light: number, night: number, glow: THREE.Color): void }
  grass: THREE.Vector3; fogBase: number
  mood(dark: number): void // butterflies, fireflies and leaves follow the light
}

export class Atmosphere {
  private p: Parts
  private target: SkyKind = 'day'; private rainT = 0; private rainK = 0
  private c = { horizon: new THREE.Color(), mid: new THREE.Color(), zenith: new THREE.Color(), fog: new THREE.Color(), sun: new THREE.Color(), glow: new THREE.Color(), band: new THREE.Color(), hemiSky: new THREE.Color(), hemiGround: new THREE.Color(), tone: new THREE.Color(), dir: new THREE.Vector3(), grass: new THREE.Vector3(), sunI: 0, hemiI: 0, fogK: 1, stars: 0, water: 1 }
  private tmp = new THREE.Color(); private tone = new THREE.Color()
  private settling = true
  private rain: Rain

  constructor(p: Parts, mobile: boolean) { this.p = p; this.rain = new Rain(p.scene, mobile); this.snap('day', false) }

  /** change the sky or weather; the picture eases over a few seconds */
  set(sky: SkyKind, rain: boolean) {
    if (sky !== this.target || rain !== !!this.rainT) { this.target = sky; this.rainT = rain ? 1 : 0; this.settling = true; sound.rain(this.rainT) }
  }
  /** jump straight to a sky (at start-up) */
  snap(sky: SkyKind, rain: boolean) {
    this.target = sky; this.rainT = this.rainK = rain ? 1 : 0
    const L = LOOKS[sky], c = this.c
    c.horizon.set(L.horizon); c.mid.set(L.mid); c.zenith.set(L.zenith); c.fog.set(L.fog); c.sun.set(L.sun); c.glow.set(L.glow); c.band.set(L.band); c.hemiSky.set(L.hemiSky); c.hemiGround.set(L.hemiGround); c.tone.set(L.tone)
    c.dir.set(...L.dir).normalize(); c.grass.set(...L.grass); c.sunI = L.sunI; c.hemiI = L.hemiI; c.fogK = L.fogK; c.stars = L.stars; c.water = L.water
    this.apply(); sound.rain(this.rainT)
  }

  /** 0..1: deep under a jungle canopy (dimmer, greener, thicker air) */
  private shade = 0
  setShade(k: number) { if (Math.abs(k - this.shade) > 0.004) { this.shade = k; this.apply() } }
  update(dt: number, cam: THREE.Vector3) {
    this.rain.update(dt, cam, this.rainK)
    if (!this.settling) return
    const L = LOOKS[this.target], c = this.c, k = 1 - Math.exp(-dt * 0.9)
    let d = Math.abs(this.rainT - this.rainK)
    this.rainK += Math.sign(this.rainT - this.rainK) * Math.min(d, dt * 0.4)
    const lerpC = (a: THREE.Color, hex: string) => { d += Math.abs(a.r - this.tmp.set(hex).r) + Math.abs(a.g - this.tmp.g) + Math.abs(a.b - this.tmp.b); a.lerp(this.tmp, k) }
    lerpC(c.horizon, L.horizon); lerpC(c.mid, L.mid); lerpC(c.zenith, L.zenith); lerpC(c.fog, L.fog); lerpC(c.sun, L.sun); lerpC(c.glow, L.glow); lerpC(c.band, L.band); lerpC(c.hemiSky, L.hemiSky); lerpC(c.hemiGround, L.hemiGround); lerpC(c.tone, L.tone)
    c.dir.lerp(this.v.set(...L.dir).normalize(), k).normalize()
    c.grass.lerp(this.v.set(...L.grass), k)
    d += Math.abs(c.sunI - L.sunI) + Math.abs(c.hemiI - L.hemiI) + Math.abs(c.stars - L.stars)
    c.sunI = mix(c.sunI, L.sunI, k); c.hemiI = mix(c.hemiI, L.hemiI, k); c.fogK = mix(c.fogK, L.fogK, k); c.stars = mix(c.stars, L.stars, k); c.water = mix(c.water, L.water, k)
    this.apply()
    if (d < 0.004) this.settling = false
  }
  private v = new THREE.Vector3()

  /** write the blended look (plus rain) into the shared colours and lights */
  private apply() {
    const c = this.c, r = this.rainK, { scene, sun, hemi, sky, water } = this.p, g = r * 0.6
    const grey = (a: THREE.Color, src: THREE.Color, k = g) => a.copy(src).lerp(RAIN_GREY.clone().multiplyScalar(0.35 + 0.65 * Math.min(1, (src.r + src.g + src.b) / 1.2)), k)
    grey(HORIZON, c.horizon); grey(ZENITH, c.zenith); grey(sky.dome.uniforms.uMid.value as THREE.Color, c.mid)
    SUN_DIR.copy(c.dir)
    sky.dome.uniforms.uGlow.value.copy(c.glow).multiplyScalar(1 - r * 0.8); sky.dome.uniforms.uBand.value.copy(c.band).multiplyScalar(1 - r * 0.7)
    const fog = scene.fog as THREE.FogExp2; grey(fog.color, c.fog, g * 1.1); fog.density = this.p.fogBase * c.fogK * (1 + r * 1.4 + this.shade * 1.3); fog.color.lerp(JUNGLE_FOG, this.shade * 0.55)
    sun.color.copy(c.sun); sun.intensity = c.sunI * (1 - 0.6 * r) * (1 - 0.42 * this.shade)
    hemi.color.copy(c.hemiSky); hemi.groundColor.copy(c.hemiGround); hemi.intensity = c.hemiI * (1 - 0.25 * r) * (1 - 0.18 * this.shade)
    const dim = 1 - 0.3 * r
    this.p.grass.set(c.grass.x * dim, c.grass.y * dim, c.grass.z * dim)
    this.tone.copy(c.tone).multiplyScalar(1 - 0.25 * r)
    sky.setLook(c.stars * (1 - r * 0.85), this.tone)
    water.sky(c.dir, HORIZON, ZENITH, c.water * (1 - 0.25 * r), c.stars * (1 - r), c.glow)
    this.p.mood(c.stars)
  }
}

/** Slanting streaks in a box that follows the camera, wrapped as they fall. Cheap: one LineSegments. */
class Rain {
  private lines: THREE.LineSegments; private pos: Float32Array; private n: number
  constructor(scene: THREE.Scene, mobile: boolean) {
    this.n = mobile ? 350 : 800
    this.pos = new Float32Array(this.n * 6)
    for (let i = 0; i < this.n; i++) this.reset(i, true)
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3))
    this.lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#cfe0ee', transparent: true, opacity: 0, depthWrite: false, fog: false }))
    this.lines.frustumCulled = false; this.lines.visible = false; scene.add(this.lines)
  }
  private reset(i: number, anywhere: boolean) {
    const p = this.pos, o = i * 6, x = (Math.random() - 0.5) * 30, z = (Math.random() - 0.5) * 30, y = anywhere ? Math.random() * 14 : 12 + Math.random() * 2
    p[o] = x; p[o + 1] = y; p[o + 2] = z; p[o + 3] = x + 0.06; p[o + 4] = y - 0.55; p[o + 5] = z
  }
  update(dt: number, cam: THREE.Vector3, k: number) {
    this.lines.visible = k > 0.02; if (!this.lines.visible) return
    ;(this.lines.material as THREE.LineBasicMaterial).opacity = 0.5 * k
    this.lines.position.set(cam.x, cam.y - 6, cam.z)
    const p = this.pos, fall = 13 * dt
    for (let i = 0; i < this.n; i++) {
      const o = i * 6; p[o + 1] -= fall; p[o + 4] -= fall; p[o] += 0.9 * dt; p[o + 3] += 0.9 * dt
      if (p[o + 1] < 0) this.reset(i, false)
    }
    ;(this.lines.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true
  }
}
