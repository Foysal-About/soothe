import * as THREE from 'three'
import { SUN_DIR, HORIZON, ZENITH } from './sky'
import type { SkyKind, Weather } from '../settings'
import { sound } from '../audio/sound'

// Time of day and weather. Everything here is local: nothing is stored or sent, apart from the couple's
// "sunset" / "stars" events, which just ask the partner's screen to pick the same sky.

interface Look {
  horizon: string; mid: string; zenith: string; fog: string; fogK: number // fog density multiplier
  sun: string; sunI: number; dir: [number, number, number]; glow: string; band: string
  hemiSky: string; hemiGround: string; hemiI: number
  grass: [number, number, number]; tone: string; stars: number; water: number
  exp: number // tone-mapping exposure: night is opened up a little so it reads as moonlit, not black
  scat: number // how much the haze glows toward the sun (fog in-scattering, fog.ts)
  beam: number // how strong the sunbeams through the woods are (shafts.ts): a low sun brings them out
}
const LOOKS: Record<SkyKind, Look> = {
  day: { horizon: '#e9f0e2', mid: '#9fd3f2', zenith: '#4d9be0', fog: '#d6e6ee', fogK: 1, sun: '#ffe1b0', sunI: 2.3, dir: [-0.55, 0.42, 0.62], glow: '#ffcc80', band: '#000000', hemiSky: '#cfe6ff', hemiGround: '#86a85a', hemiI: 1.7, grass: [1.04, 1, 0.9], tone: '#ffffff', stars: 0, water: 1, exp: 1, scat: 0.3, beam: 0.4 },
  sunset: { horizon: '#ffb673', mid: '#f0788f', zenith: '#3c4696', fog: '#f4b394', fogK: 1.1, sun: '#ff8a4a', sunI: 2.3, dir: [-0.55, 0.33, 0.62], glow: '#ff8440', band: '#ff5a38', hemiSky: '#ffc2b0', hemiGround: '#8a5f4c', hemiI: 1.1, grass: [1.02, 0.74, 0.6], tone: '#ffc4b0', stars: 0, water: 0.9, exp: 1.04, scat: 0.75, beam: 0.9 },
  sunrise: { horizon: '#ffd2a1', mid: '#f6b3b8', zenith: '#7fa6d6', fog: '#f3d3c0', fogK: 1.25, sun: '#ffc27a', sunI: 2.0, dir: [-0.55, 0.26, 0.62], glow: '#ffcf8a', band: '#ff9f7a', hemiSky: '#ffe0cc', hemiGround: '#7d7a5c', hemiI: 1.15, grass: [0.98, 0.86, 0.78], tone: '#ffd9c4', stars: 0.15, water: 0.85, exp: 1.06, scat: 0.7, beam: 1 },
  night: { horizon: '#1d2a4a', mid: '#131d3c', zenith: '#050a1c', fog: '#18223e', fogK: 1.2, sun: '#a9bcff', sunI: 0.7, dir: [-0.4, 0.5, 0.6], glow: '#cfdcff', band: '#1a2a5c', hemiSky: '#5568a8', hemiGround: '#243044', hemiI: 0.75, grass: [0.34, 0.44, 0.6], tone: '#3b4a78', stars: 1, water: 0.5, exp: 1.22, scat: 0.12, beam: 0.15 },
}
const FLASH = new THREE.Color('#dfe6ff')
const RAIN_GREY = new THREE.Color('#8a96a2'), MIST_GREY = new THREE.Color('#c9d3da'), JUNGLE_FOG = new THREE.Color('#2f5a40'), DREAD_FOG = new THREE.Color('#06090b'), CAVE_FOG = new THREE.Color('#14202a')
const mix = (a: number, b: number, k: number) => a + (b - a) * k
const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x) }

interface Parts {
  scene: THREE.Scene; sun: THREE.DirectionalLight; hemi: THREE.HemisphereLight
  sky: { dome: THREE.ShaderMaterial; setLook(stars: number, tone: THREE.Color): void }
  water: { sky(s: THREE.Vector3, h: THREE.Color, z: THREE.Color, light: number, night: number, glow: THREE.Color): void }
  grass: THREE.Vector3; fogBase: number
  mood(dark: number): void // butterflies, fireflies and leaves follow the light
}

export class Atmosphere {
  private p: Parts
  private target: SkyKind = 'day'; private rainT = 0; private rainK = 0; private snowT = 0; private snowK = 0; private mistT = 0; private mistK = 0; private stormT = 0; private stormK = 0
  private flash = 0; private strike = -1 // lightning: brightness now, and the wall-clock second of the last strike
  private grey = new THREE.Color()
  private c = { horizon: new THREE.Color(), mid: new THREE.Color(), zenith: new THREE.Color(), fog: new THREE.Color(), sun: new THREE.Color(), glow: new THREE.Color(), band: new THREE.Color(), hemiSky: new THREE.Color(), hemiGround: new THREE.Color(), tone: new THREE.Color(), dir: new THREE.Vector3(), grass: new THREE.Vector3(), sunI: 0, hemiI: 0, fogK: 1, stars: 0, water: 1, exp: 1, scat: 0, beam: 0 }
  private tmp = new THREE.Color(); private tone = new THREE.Color()
  private settling = true
  private rain: Rain; private snow: Snow

  constructor(p: Parts, mobile: boolean) { this.p = p; this.rain = new Rain(p.scene, mobile); this.snow = new Snow(p.scene, mobile); this.snap('day', 'clear') }

  get raining() { return this.rainT > 0 }
  /** the exposure for this sky (eased with it); the game adds eye adaptation in caves */
  get exposure() { return this.c.exp }
  /** 0..1, eased: how stormy it is (the game blows the wind harder with it) */
  get storm() { return this.stormK }
  /** 0..1, eased: how wet the ground is from rain (darker, glossier ground and stone) */
  get wet() { return Math.min(1, this.rainK * 1.2) }
  /** the fog's glow toward the sun (linear colour) and its height falloff, for fog.ts; the game copies them out each frame */
  readonly scatter = new THREE.Color(); readonly fogHeight = new THREE.Vector3()
  /** 0..1: sunbeams through the trees, and the sunlight's colour for them */
  beams = 0; readonly beamColor = new THREE.Color()
  /** 0..1: how strong direct sunlight is now (the baked canopy shadows follow it) */
  sunK = 1
  private weather(w: Weather) { this.rainT = w === 'rain' || w === 'storm' ? 1 : 0; this.stormT = w === 'storm' ? 1 : 0; this.snowT = w === 'snow' ? 1 : 0; this.mistT = w === 'mist' ? 1 : 0 }
  /** change the sky or weather; the picture eases over a few seconds */
  set(sky: SkyKind, w: Weather) {
    const was = `${this.target}${this.rainT}${this.snowT}${this.mistT}${this.stormT}`
    this.target = sky; this.weather(w)
    if (was !== `${this.target}${this.rainT}${this.snowT}${this.mistT}${this.stormT}`) { this.settling = true; sound.rain(this.rainT * (1 + 0.6 * this.stormT)) }
  }
  /** jump straight to a sky (at start-up) */
  snap(sky: SkyKind, w: Weather) {
    this.target = sky; this.weather(w); this.rainK = this.rainT; this.snowK = this.snowT; this.mistK = this.mistT; this.stormK = this.stormT
    const L = LOOKS[sky], c = this.c
    c.horizon.set(L.horizon); c.mid.set(L.mid); c.zenith.set(L.zenith); c.fog.set(L.fog); c.sun.set(L.sun); c.glow.set(L.glow); c.band.set(L.band); c.hemiSky.set(L.hemiSky); c.hemiGround.set(L.hemiGround); c.tone.set(L.tone)
    c.dir.set(...L.dir).normalize(); c.grass.set(...L.grass); c.sunI = L.sunI; c.hemiI = L.hemiI; c.fogK = L.fogK; c.stars = L.stars; c.water = L.water; c.exp = L.exp; c.scat = L.scat; c.beam = L.beam
    this.apply(); sound.rain(this.rainT * (1 + 0.6 * this.stormT))
  }

  /** 0..1: deep under a jungle canopy (dimmer, greener, thicker air) */
  private shade = 0
  setShade(k: number) { if (Math.abs(k - this.shade) > 0.004) { this.shade = k; this.apply() } }
  /** 0..1: inside a cave (the sky light fades, the air goes cool and dark; the crystals and glowworms light themselves) */
  private cave = 0
  setCave(k: number) { if (Math.abs(k - this.cave) > 0.004) { this.cave = k; this.apply() } }
  /** Nightfall: 0 normal, 1 near-black, thick fog, the moon nearly gone */
  private dread = 0
  setDread(k: number) { if (Math.abs(k - this.dread) > 0.004) { this.dread = k; this.apply() } }
  update(dt: number, cam: THREE.Vector3) {
    this.rain.update(dt, cam, this.rainK * (1 + 0.5 * this.stormK)); this.snow.update(dt, cam, this.snowK)
    if (this.stormK > 0.02) this.lightning()
    else if (this.flash) { this.flash = 0; this.apply() }
    if (!this.settling) return
    const L = LOOKS[this.target], c = this.c, k = 1 - Math.exp(-dt * 0.9)
    let d = Math.abs(this.rainT - this.rainK) + Math.abs(this.snowT - this.snowK) + Math.abs(this.mistT - this.mistK) + Math.abs(this.stormT - this.stormK)
    const step = (a: number, b: number) => a + Math.sign(b - a) * Math.min(Math.abs(b - a), dt * 0.4)
    this.rainK = step(this.rainK, this.rainT); this.snowK = step(this.snowK, this.snowT); this.mistK = step(this.mistK, this.mistT); this.stormK = step(this.stormK, this.stormT)
    const lerpC = (a: THREE.Color, hex: string) => { d += Math.abs(a.r - this.tmp.set(hex).r) + Math.abs(a.g - this.tmp.g) + Math.abs(a.b - this.tmp.b); a.lerp(this.tmp, k) }
    lerpC(c.horizon, L.horizon); lerpC(c.mid, L.mid); lerpC(c.zenith, L.zenith); lerpC(c.fog, L.fog); lerpC(c.sun, L.sun); lerpC(c.glow, L.glow); lerpC(c.band, L.band); lerpC(c.hemiSky, L.hemiSky); lerpC(c.hemiGround, L.hemiGround); lerpC(c.tone, L.tone)
    c.dir.lerp(this.v.set(...L.dir).normalize(), k).normalize()
    c.grass.lerp(this.v.set(...L.grass), k)
    d += Math.abs(c.sunI - L.sunI) + Math.abs(c.hemiI - L.hemiI) + Math.abs(c.stars - L.stars)
    c.sunI = mix(c.sunI, L.sunI, k); c.hemiI = mix(c.hemiI, L.hemiI, k); c.fogK = mix(c.fogK, L.fogK, k); c.stars = mix(c.stars, L.stars, k); c.water = mix(c.water, L.water, k); c.exp = mix(c.exp, L.exp, k); c.scat = mix(c.scat, L.scat, k); c.beam = mix(c.beam, L.beam, k)
    this.apply()
    if (d < 0.004) this.settling = false
  }
  private v = new THREE.Vector3()

  /** Strikes come from the wall clock (about one every 15 s), so both partners see the same flash; thunder follows 1 to 3.5 s later. */
  private lightning() {
    const now = Date.now() / 1000, sec = Math.floor(now), f = now - sec
    const hit = hash(sec) < 0.07
    const was = this.flash
    this.flash = hit ? (Math.exp(-f * 9) + (f > 0.22 ? 0.7 * Math.exp(-(f - 0.22) * 10) : 0)) * this.stormK : 0
    if (hit && this.strike !== sec) { this.strike = sec; sound.thunder(1 + hash(sec + 0.5) * 2.5, this.stormK) }
    if (this.flash > 0.01 || was > 0.01) this.apply()
  }

  /** write the blended look (plus weather) into the shared colours and lights */
  private apply() {
    const c = this.c, r = this.rainK, sn = this.snowK, m = this.mistK, { scene, sun, hemi, sky, water } = this.p
    const st = this.stormK, fl = this.flash, g = r * 0.6 + sn * 0.45 + m * 0.6 + st * 0.25, wet = r + sn + m // how grey the sky goes, and how much weather there is
    this.grey.copy(RAIN_GREY).lerp(MIST_GREY, wet > 0 ? (sn + m) / wet : 0) // rain is slate, snow and mist are pale
    const grey = (a: THREE.Color, src: THREE.Color, k = g) => a.copy(src).lerp(this.tmp.copy(this.grey).multiplyScalar(0.35 + 0.65 * Math.min(1, (src.r + src.g + src.b) / 1.2)), Math.min(1, k))
    grey(HORIZON, c.horizon); grey(ZENITH, c.zenith); grey(sky.dome.uniforms.uMid.value as THREE.Color, c.mid)
    if (fl > 0.01) { const w = FLASH; HORIZON.lerp(w, fl * 0.45); ZENITH.lerp(w, fl * 0.3); (sky.dome.uniforms.uMid.value as THREE.Color).lerp(w, fl * 0.4) }
    SUN_DIR.copy(c.dir)
    sky.dome.uniforms.uGlow.value.copy(c.glow).multiplyScalar(1 - r * 0.8); sky.dome.uniforms.uBand.value.copy(c.band).multiplyScalar(1 - r * 0.7)
    const fog = scene.fog as THREE.FogExp2; grey(fog.color, c.fog, g * 1.1); fog.density = this.p.fogBase * c.fogK * (1 + r * 1.4 + sn * 1.8 + m * 3.6 + this.shade * 1.3) * (1 + this.dread * 3.2); fog.color.lerp(JUNGLE_FOG, this.shade * 0.55).lerp(DREAD_FOG, this.dread * 0.85).lerp(CAVE_FOG, this.cave * 0.7)
    sun.color.copy(c.sun); sun.intensity = c.sunI * (1 - 0.6 * r - 0.35 * sn - 0.45 * m) * (1 - 0.3 * st) * (1 - 0.42 * this.shade) + fl * 2.5
    sun.intensity *= (1 - 0.8 * this.dread) * (1 - 0.7 * this.cave)
    hemi.color.copy(c.hemiSky); hemi.groundColor.copy(c.hemiGround); hemi.intensity = c.hemiI * (1 - 0.25 * r - 0.25 * st) * (1 - 0.18 * this.shade) * (1 - 0.62 * this.dread) * (1 - 0.78 * this.cave) + fl * 2.2
    const dim = 1 - 0.3 * r - 0.12 * m, cool = sn * 0.08 // snow: a little paler and cooler
    this.p.grass.set(c.grass.x * dim + cool, c.grass.y * dim + cool, c.grass.z * dim + cool * 1.6)
    this.tone.copy(c.tone).multiplyScalar(1 - 0.25 * Math.min(1, wet))
    const clear = Math.max(0, 1 - r - sn * 0.9 - m)
    sky.setLook(c.stars * (0.15 + 0.85 * clear), this.tone)
    water.sky(c.dir, HORIZON, ZENITH, c.water * (1 - 0.25 * Math.min(1, wet)), c.stars * clear, c.glow)
    // the air: haze glowing toward the sun (mist scatters most, rain and snow flatten it), denser low down, thinner up high;
    // sunbeams through the woods where the sun is low or the air is misty; the sun's strength for the baked shadows
    const dark = (1 - this.dread) * (1 - this.cave)
    this.scatter.copy(c.glow).multiplyScalar(c.scat * (1 - 0.75 * r) * (1 - 0.5 * sn) * (1 + 0.6 * m) * (1 - 0.6 * st) * (1 - 0.5 * this.shade) * dark)
    this.fogHeight.set(0.016 - 0.006 * m, 2, Math.min(0.85, 0.5 + 0.3 * m + 0.15 * sn) * (1 - this.dread) * (1 - this.cave))
    this.beams = c.beam * (1 - 0.85 * r) * (1 - 0.5 * sn) * (1 + 0.7 * m) * (1 - st) * (1 - 0.6 * this.shade) * dark
    this.beamColor.copy(c.sun).lerp(c.glow, 0.3).multiplyScalar(0.22)
    this.sunK = Math.min(1, c.sunI / 2.3) * (1 - 0.6 * r - 0.35 * sn - 0.45 * m) * (1 - 0.3 * st) * (1 - 0.42 * this.shade) * (1 - 0.8 * this.dread) * (1 - 0.7 * this.cave)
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

/** Soft flakes drifting in a box that follows the camera, each swaying on its own phase. One Points draw. */
class Snow {
  private pts: THREE.Points; private pos: Float32Array; private ph: Float32Array; private n: number; private t = 0
  constructor(scene: THREE.Scene, mobile: boolean) {
    this.n = mobile ? 500 : 1200
    this.pos = new Float32Array(this.n * 3); this.ph = new Float32Array(this.n)
    for (let i = 0; i < this.n; i++) { this.pos[i * 3] = (Math.random() - 0.5) * 30; this.pos[i * 3 + 1] = Math.random() * 14; this.pos[i * 3 + 2] = (Math.random() - 0.5) * 30; this.ph[i] = Math.random() * 6.283 }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3))
    const cv = document.createElement('canvas'); cv.width = cv.height = 32
    const x = cv.getContext('2d')!, grd = x.createRadialGradient(16, 16, 0, 16, 16, 16)
    grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.5, 'rgba(255,255,255,0.7)'); grd.addColorStop(1, 'rgba(255,255,255,0)')
    x.fillStyle = grd; x.fillRect(0, 0, 32, 32)
    this.pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.11, map: new THREE.CanvasTexture(cv), transparent: true, opacity: 0, depthWrite: false, color: '#ffffff' }))
    this.pts.frustumCulled = false; this.pts.visible = false; scene.add(this.pts)
  }
  update(dt: number, cam: THREE.Vector3, k: number) {
    this.pts.visible = k > 0.02; if (!this.pts.visible) return
    this.t += dt
    ;(this.pts.material as THREE.PointsMaterial).opacity = 0.9 * k
    this.pts.position.set(cam.x, cam.y - 6, cam.z)
    const p = this.pos, fall = 1.1 * dt
    for (let i = 0; i < this.n; i++) {
      const o = i * 3, w = this.ph[i]
      p[o + 1] -= fall * (0.7 + 0.3 * Math.sin(w * 3))
      p[o] += Math.sin(this.t * 0.9 + w) * 0.35 * dt + 0.25 * dt; p[o + 2] += Math.cos(this.t * 0.7 + w * 1.7) * 0.3 * dt
      if (p[o + 1] < 0) { p[o + 1] = 14; p[o] = (Math.random() - 0.5) * 30; p[o + 2] = (Math.random() - 0.5) * 30 }
      if (p[o] > 15) p[o] -= 30
    }
    ;(this.pts.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true
  }
}
