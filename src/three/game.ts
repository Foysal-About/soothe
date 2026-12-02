import * as THREE from 'three'
import { Avatar } from './avatar'
import type { Rig } from './humanoid'
import type { Multiplayer } from './multiplayer'
import { Controller, type Events } from './controller'
import { POSTURES } from '../character/pose'
import { rng } from './noise'
import { HORIZON, SUN_DIR, ZENITH, buildSky } from './sky'
import { WORLD, buildTerrain, height, waterDepth } from './terrain'
import { buildVegetation, windU, type Quality } from './vegetation'
import { buildWater } from './water'

const FOG = 0.0034

export class Game {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(58, 1, 0.1, 1800)
  readonly ctl = new Controller()
  private avatar: Rig = new Avatar()
  mp: Multiplayer | null = null
  private sun = new THREE.DirectionalLight('#ffe1b0', 2.3)
  private water; private sky; private veg
  private butterflies: { g: THREE.Group; w: THREE.Mesh[]; a: number; b: number; sp: number; anchor: THREE.Vector3 }[] = []
  private pollen: THREE.Points
  private hearts: { s: THREE.Sprite; t: number }[] = []
  private heartTex: THREE.Texture
  private raf = 0; private last = performance.now(); private disposed = false
  private ray = new THREE.Raycaster(); private tmp = new THREE.Vector3()

  // input state
  stick = { x: 0, y: 0 }
  private keys = new Set<string>()
  private yaw = 2.1; private pitch = 0.3; private dist = 5.4
  private camYaw = 2.1; private camPitch = 0.3
  private pivot = new THREE.Vector3()
  private looks = new Map<number, { x: number; y: number; moved: number }>()
  private locked = false
  private lowQuality: boolean
  private frames = 0; private frameT = 0
  onLock?: (locked: boolean) => void

  private canvas: HTMLCanvasElement
  constructor(canvas: HTMLCanvasElement, ev: Events) {
    this.canvas = canvas
    const mobile = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600
    this.lowQuality = mobile
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.5 : 2))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.toneMapping = THREE.NeutralToneMapping
    this.renderer.toneMappingExposure = 1.0

    const q: Quality = mobile ? { grass: 0.55, trees: 0.6, flowers: 0.6, grassFar: 48 } : { grass: 1, trees: 1, flowers: 1, grassFar: 72 }
    this.scene.fog = new THREE.FogExp2(new THREE.Color('#d6e6ee'), FOG)
    this.scene.background = HORIZON

    this.sky = buildSky(); this.scene.add(this.sky.group)
    const terrain = new THREE.Mesh(buildTerrain(mobile ? 200 : 280), new THREE.MeshLambertMaterial({ vertexColors: true }))
    terrain.receiveShadow = true; this.scene.add(terrain)
    this.veg = buildVegetation(q); this.scene.add(this.veg.group)
    this.water = buildWater(SUN_DIR, HORIZON, ZENITH, FOG); this.scene.add(this.water.group)
    this.scene.add(this.avatar.root)

    this.scene.add(new THREE.HemisphereLight('#cfe6ff', '#86a85a', 1.7))
    this.sun.position.copy(SUN_DIR).multiplyScalar(70)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048)
    const sc = this.sun.shadow.camera as THREE.OrthographicCamera
    const ext = mobile ? 22 : 30; sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 1; sc.far = 160
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.04
    this.scene.add(this.sun, this.sun.target)

    // wildlife + atmosphere
    const R = rng(42), wm = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, color: '#ffffff' })
    const wingGeo = new THREE.PlaneGeometry(0.16, 0.12); wingGeo.translate(0.08, 0, 0)
    const cols = ['#ffd96a', '#c9b3f5', '#ffffff', '#ff9fc4']
    for (let i = 0; i < 12; i++) {
      const g = new THREE.Group(), m = wm.clone(); m.color.set(cols[i % 4])
      const a = new THREE.Mesh(wingGeo, m), b = new THREE.Mesh(wingGeo, m); b.scale.x = -1
      g.add(a, b); this.scene.add(g)
      this.butterflies.push({ g, w: [a, b], a: R() * 6, b: R() * 6, sp: 0.4 + R() * 0.4, anchor: new THREE.Vector3() })
    }
    const pn = 260, pp = new Float32Array(pn * 3)
    for (let i = 0; i < pn; i++) { pp[i * 3] = (R() - 0.5) * 50; pp[i * 3 + 1] = R() * 6; pp[i * 3 + 2] = (R() - 0.5) * 50 }
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pp, 3))
    this.pollen = new THREE.Points(pg, new THREE.PointsMaterial({ color: '#fff3b0', size: 0.07, transparent: true, opacity: 0.85, depthWrite: false, fog: false }))
    this.pollen.frustumCulled = false; this.scene.add(this.pollen)
    const hc = document.createElement('canvas'); hc.width = hc.height = 64
    const hx = hc.getContext('2d')!; hx.fillStyle = '#f56f92'; hx.beginPath(); hx.moveTo(32, 54); hx.bezierCurveTo(2, 32, 10, 6, 32, 20); hx.bezierCurveTo(54, 6, 62, 32, 32, 54); hx.fill()
    this.heartTex = new THREE.CanvasTexture(hc); this.heartTex.colorSpace = THREE.SRGBColorSpace

    this.ctl.yaw = this.ctl.faceYaw = 2.1
    this.ctl.solids = this.veg.solids; this.ctl.bigTrees = this.veg.bigTrees
    this.ctl.ev = { ...ev, ripple: (x, z, s) => { this.water.ripple(x, z, s); ev.ripple?.(x, z, s) }, heart: (p) => { this.spawnHeart(p); ev.heart?.(p) } }

    this.bind()
    this.resize()
    this.raf = requestAnimationFrame(this.loop)
  }

  /* ---------------- input ---------------- */
  private bind() {
    const c = this.canvas
    addEventListener('resize', this.resize)
    addEventListener('keydown', this.kd); addEventListener('keyup', this.ku); addEventListener('blur', this.blur)
    c.addEventListener('pointerdown', this.pd); c.addEventListener('pointermove', this.pm); c.addEventListener('pointerup', this.pu); c.addEventListener('pointercancel', this.pu)
    document.addEventListener('pointerlockchange', this.plc)
    c.addEventListener('wheel', this.wheel, { passive: true })
  }
  private kd = (e: KeyboardEvent) => { const k = e.key.toLowerCase(); if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(k)) { e.preventDefault(); this.keys.add(k) } else if (k === 'e') this.ctl.wave() }
  private ku = (e: KeyboardEvent) => { this.keys.delete(e.key.toLowerCase()) }
  private blur = () => this.keys.clear()
  private plc = () => { this.locked = document.pointerLockElement === this.canvas; this.onLock?.(this.locked) }
  private wheel = (e: WheelEvent) => { this.dist = THREE.MathUtils.clamp(this.dist + e.deltaY * 0.004, 3.2, 9) }
  private pd = (e: PointerEvent) => {
    try { this.canvas.setPointerCapture(e.pointerId) } catch { /* synthetic or already-ended pointer */ }
    this.looks.set(e.pointerId, { x: e.clientX, y: e.clientY, moved: 0 })
  }
  private pm = (e: PointerEvent) => {
    if (this.locked) { this.rotate(e.movementX, e.movementY); return }
    const l = this.looks.get(e.pointerId); if (!l) return
    const dx = e.clientX - l.x, dy = e.clientY - l.y
    l.x = e.clientX; l.y = e.clientY; l.moved += Math.abs(dx) + Math.abs(dy)
    this.rotate(dx * (e.pointerType === 'touch' ? 1.3 : 1), dy * (e.pointerType === 'touch' ? 1.3 : 1))
  }
  private pu = (e: PointerEvent) => {
    const l = this.looks.get(e.pointerId); this.looks.delete(e.pointerId)
    if (l && l.moved < 8 && e.type === 'pointerup') this.click(e)
  }
  private rotate(dx: number, dy: number) {
    this.yaw -= dx * 0.0042; this.pitch = THREE.MathUtils.clamp(this.pitch + dy * 0.0036, -0.15, 1.1)
  }
  private click(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect()
    this.ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera)
    if (this.ray.intersectObject(this.avatar.root, true).length) return this.ctl.tap()
    // intersect the ground plane near the water level to find where the tap landed
    for (let d = 2; d < 120; d += 0.6) {
      this.ray.ray.at(d, this.tmp)
      if (this.tmp.y < height(this.tmp.x, this.tmp.z)) { if (waterDepth(this.tmp.x, this.tmp.z) > 0.05) this.ctl.ev.ripple?.(this.tmp.x, this.tmp.z, 1.3); break }
    }
    if (e.pointerType === 'mouse' && !this.locked) this.canvas.requestPointerLock?.()
  }
  releaseLook() { if (document.pointerLockElement) document.exitPointerLock() }

  resize = () => {
    const w = this.canvas.clientWidth || innerWidth, h = this.canvas.clientHeight || innerHeight
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.fov = w / h < 0.8 ? 70 : 58
    this.camera.updateProjectionMatrix()
    this.dist = Math.max(this.dist, w / h < 0.8 ? 6.4 : 5.4)
  }

  /** swap the player's body (e.g. Momo -> the chosen BF/GF character) */
  setRig(rig: Rig) {
    this.scene.remove(this.avatar.root); (this.avatar as { dispose?: () => void }).dispose?.()
    this.avatar = rig; this.scene.add(rig.root)
  }
  /** place the player instantly (used to restore the saved position) */
  teleport(x: number, z: number, yaw: number, posture: 'stand' | 'crouch' | 'sit' | 'lie' = 'stand') {
    const c = this.ctl; c.cancel()
    c.pos.set(x, height(x, z), z); c.yaw = c.faceYaw = yaw; c.posture = posture; Object.assign(c.pose, POSTURES[posture])
    this.yaw = this.camYaw = yaw; this.pivot.set(x, c.pos.y + 1, z)
  }
  spawnHeart(p: THREE.Vector3) {
    for (let i = 0; i < 3; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.heartTex, transparent: true, depthWrite: false, fog: false }))
      s.scale.setScalar(0.3); s.position.set(p.x + (i - 1) * 0.35, p.y + i * 0.15, p.z); this.scene.add(s); this.hearts.push({ s, t: -i * 0.15 })
    }
  }

  /* ---------------- frame ---------------- */
  private loop = (now: number) => {
    if (this.disposed) return
    const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now
    this.step(dt, now / 1000)
    this.renderer.render(this.scene, this.camera)
    this.raf = requestAnimationFrame(this.loop)
    // quietly lower the resolution if the device struggles
    this.frames++; this.frameT += dt
    if (this.frameT > 4) {
      if (this.frames / this.frameT < 30 && this.renderer.getPixelRatio() > 1) this.renderer.setPixelRatio(Math.max(1, this.renderer.getPixelRatio() - 0.5))
      this.frames = 0; this.frameT = 0
    }
  }

  private step(dt: number, t: number) {
    const k = this.keys
    let ix = (k.has('d') || k.has('arrowright') ? 1 : 0) - (k.has('a') || k.has('arrowleft') ? 1 : 0)
    let iy = (k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 1 : 0)
    if (!ix && !iy) { ix = this.stick.x; iy = -this.stick.y }
    const l = Math.hypot(ix, iy); if (l > 1) { ix /= l; iy /= l }

    windU.uTime.value = t
    windU.uWind.value = 0.55 + 0.35 * Math.sin(t * 0.17) + 0.15 * Math.sin(t * 0.53 + 2)

    // smooth camera angles, then drive the avatar relative to them
    this.camYaw += (this.yaw - this.camYaw) * (1 - Math.exp(-dt * 16)); this.camPitch += (this.pitch - this.camPitch) * (1 - Math.exp(-dt * 16))
    this.ctl.butterflies = this.butterflies.map((b) => b.g.position)
    const frame = this.ctl.update(dt, { x: ix, y: iy, run: this.keys.has('shift') || (!this.keys.size && l > 0.93) }, this.camYaw)
    this.avatar.root.position.copy(this.ctl.pos); this.avatar.root.rotation.y = this.ctl.yaw
    this.avatar.apply(frame)
    this.mp?.update(dt)

    // shallow-water wading leaves ripples
    if (this.ctl.inWater && this.ctl.moving && Math.floor(t * 3) !== Math.floor((t - dt) * 3)) this.water.ripple(this.ctl.pos.x, this.ctl.pos.z, 0.7)

    // third-person orbit camera behind the shoulder
    const cs = this.avatar.height > 1.3 ? 1.4 : 1
    const target = this.tmp.set(this.ctl.pos.x, this.ctl.pos.y + (this.ctl.posture === 'lie' ? 0.5 : 1.05) * cs, this.ctl.pos.z)
    this.pivot.lerp(target, 1 - Math.exp(-dt * 9))
    const cy = Math.cos(this.camPitch), dir = new THREE.Vector3(Math.sin(this.camYaw) * cy, -Math.sin(this.camPitch), Math.cos(this.camYaw) * cy)
    const right = new THREE.Vector3(-Math.cos(this.camYaw), 0, Math.sin(this.camYaw))
    const d = this.dist * (this.ctl.posture === 'lie' ? 0.8 : 1) * (cs > 1 ? 1.25 : 1)
    this.camera.position.copy(this.pivot).addScaledVector(dir, -d).addScaledVector(right, -0.45 * cs) // over-the-shoulder
    const floor = height(this.camera.position.x, this.camera.position.z) + 0.55
    if (this.camera.position.y < floor) this.camera.position.y = floor
    this.camera.lookAt(this.pivot.x - right.x * 0.45 * cs, this.pivot.y + 0.1, this.pivot.z - right.z * 0.45 * cs)

    // sun + shadows follow the player
    this.sun.target.position.copy(this.ctl.pos); this.sun.position.copy(this.ctl.pos).addScaledVector(SUN_DIR, 70)
    this.sun.target.updateMatrixWorld()

    this.veg.update(this.ctl.pos, this.camera.position)
    this.water.update(t)
    this.sky.update(t, dt, this.camera.position, windU.uWind.value)

    // butterflies drift around flowers near the player
    this.butterflies.forEach((b, i) => {
      if (b.anchor.distanceTo(this.ctl.pos) > 26 || b.anchor.lengthSq() === 0) {
        const spots = this.veg.flowerSpots.filter((s) => s.distanceTo(this.ctl.pos) < 22)
        const s = spots.length ? spots[(i * 7 + Math.floor(t / 12)) % spots.length] : this.ctl.pos
        b.anchor.copy(s)
      }
      const x = b.anchor.x + Math.sin(t * b.sp + b.a) * 3 + Math.sin(t * 1.9 + b.b) * 0.5
      const z = b.anchor.z + Math.cos(t * b.sp * 0.8 + b.b) * 3
      const y = Math.max(height(x, z) + 0.5, b.anchor.y) + 0.5 + Math.sin(t * 1.3 + b.a) * 0.4
      b.g.position.set(x, y, z); b.g.rotation.y = Math.atan2(Math.cos(t * b.sp + b.a), -Math.sin(t * b.sp * 0.8 + b.b))
      const f = Math.sin(t * 22 + i) * 0.9
      b.w[0].rotation.z = f; b.w[1].rotation.z = -f
    })
    // drifting pollen
    const pa = this.pollen.geometry.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < pa.count; i++) {
      let x = pa.getX(i) + (0.25 + 0.2 * Math.sin(t * 0.3 + i)) * dt, y = pa.getY(i) + Math.sin(t * 0.5 + i * 3) * 0.08 * dt + 0.04 * dt, z = pa.getZ(i) + Math.cos(t * 0.4 + i) * 0.12 * dt
      if (x > 25) x -= 50; if (y > 6) y = 0; if (z > 25) z -= 50
      pa.setXYZ(i, x, y, z)
    }
    pa.needsUpdate = true
    this.pollen.position.set(Math.round(this.ctl.pos.x / 50) * 50 * 0 + this.ctl.pos.x, this.ctl.pos.y, this.ctl.pos.z)
    for (const h of this.hearts) { h.t += dt; h.s.position.y += dt * 0.9; const a = Math.max(0, Math.min(1, h.t < 0 ? 0 : 1 - h.t / 1.6)); (h.s.material as THREE.SpriteMaterial).opacity = a }
    this.hearts = this.hearts.filter((h) => { if (h.t > 1.6) { this.scene.remove(h.s); (h.s.material as THREE.Material).dispose(); return false } return true })
  }

  dispose() {
    this.disposed = true; cancelAnimationFrame(this.raf)
    removeEventListener('resize', this.resize); removeEventListener('keydown', this.kd); removeEventListener('keyup', this.ku); removeEventListener('blur', this.blur)
    document.removeEventListener('pointerlockchange', this.plc)
    this.renderer.dispose()
  }
  get quality() { return this.lowQuality }
}

export { WORLD }
