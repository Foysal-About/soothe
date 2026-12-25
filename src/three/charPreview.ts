import * as THREE from 'three'
import type { AvatarFrame, Rig } from '../character/rig'
import { defaultLook } from '../character/rig'
import { applyEmote, clone, POSTURES, type Pose } from '../character/pose'
import { charCard, makeCharacter, type CharId } from '../character/proc/registry'
import { assets, loadAssets } from './models'
import { encodeLook, isRed, savedLook } from '../character/real/looks'
import { encodeWear, savedWear, type Wear } from '../character/real/catalog'
import { RedHuman } from '../character/real/RedHuman'
import type { RedId } from '../character/real/looks'

const thumbs = new Map<string, string>()
/**
 * One renderer for every portrait. Each new WebGLRenderer is a new WebGL context, and browsers keep only about 16: past that
 * they drop the oldest, which is the game's own canvas (a dropped context never comes back, so the world went dark for good
 * after the picker had been opened a few times).
 */
let thumbR: THREE.WebGLRenderer | null = null
const thumbRenderer = () => {
  if (!thumbR) { thumbR = new THREE.WebGLRenderer({ canvas: document.createElement('canvas'), antialias: true, alpha: true, preserveDrawingBuffer: true }); thumbR.outputColorSpace = THREE.SRGBColorSpace; thumbR.toneMapping = THREE.ACESFilmicToneMapping }
  return thumbR
}
import { makeRig } from './skinned'

/** an idle frame for a rig that is standing in place; `emote` (name, seconds in, duration) layers a gesture on top */
export function idleFrame(t: number, dt: number, emote: { n: string; t: number; d: number } | null): AvatarFrame {
  const p: Pose = clone(POSTURES.stand); p.smile = 0.75; p.blush = 0.6
  if (emote) applyEmote(p, emote.n, emote.t, emote.d)
  return { p, walkW: 0, phase: 0, run: 0, speed: 0, swim: 0, swimCycle: 0, swimSpeed: 0, t, blink: blinkAt(t), idleBreath: Math.sin(t * 1.3), lookYaw: 0, lookPitch: 0, turnLean: 0, speedLean: 0, dt, post: 'stand', rev: false, emote }
}
const blinkAt = (t: number) => { const k = (t % 3.4) / 0.16; return k < 1 ? Math.sin(k * Math.PI) : 0 }

/**
 * The character stage: its own small renderer on a canvas the UI gives it, lit like a portrait studio, with a pedestal.
 * Drag turns the character, the wheel zooms, and changing characters slides the old one out and the new one in.
 */
export class CharPreview {
  private renderer: THREE.WebGLRenderer; private scene = new THREE.Scene(); private cam = new THREE.PerspectiveCamera(30, 1, 0.1, 40)
  private cur: { rig: Rig; id: CharId } | null = null; private out: { rig: Rig; t: number } | null = null; private inT = 1
  zoomTo(z: number) { this.zoom = z }
  faceYaw(y: number) { this.yaw = y; this.idle = -999 }
  private yaw = 0.5; private yawV = 0; private dragging = false; private idle = 0; private zoom = 1; private t = 0; private last = performance.now()
  private raf = 0; private emote: { n: string; t: number; d: number } | null = null; private token = 0; private disposed = false
  private ring: THREE.Mesh
  onLoading?: (busy: boolean) => void

  private canvas: HTMLCanvasElement
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: false })
    r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap
    this.scene.add(new THREE.HemisphereLight('#fff4e4', '#b8c8a6', 1.15))
    const key = new THREE.DirectionalLight('#fff0d8', 2.6); key.position.set(2.4, 3.6, 3.2); key.castShadow = true
    key.shadow.mapSize.set(1024, 1024); key.shadow.camera.left = key.shadow.camera.bottom = -1.6; key.shadow.camera.right = key.shadow.camera.top = 1.6; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02
    const rim = new THREE.DirectionalLight('#cfe6ff', 1.5); rim.position.set(-3, 2.4, -3)
    const fill = new THREE.DirectionalLight('#ffd9c4', 0.55); fill.position.set(-2.5, 1.2, 2)
    this.scene.add(key, rim, fill)
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.68, 0.06, 64), new THREE.MeshStandardMaterial({ color: '#f4ead8', roughness: 0.85 })); base.position.y = -0.03; base.receiveShadow = true
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.012, 8, 64), new THREE.MeshStandardMaterial({ color: '#b9c99a', roughness: 0.6 })); this.ring.rotation.x = Math.PI / 2
    this.scene.add(base, this.ring)
    canvas.addEventListener('pointerdown', this.down); addEventListener('pointermove', this.move); addEventListener('pointerup', this.up); canvas.addEventListener('wheel', this.wheel, { passive: false })
    if (import.meta.env.DEV) (window as unknown as { __cp: CharPreview }).__cp = this
    this.resize(); this.loop()
  }

  private down = (e: PointerEvent) => { this.dragging = true; this.px = e.clientX; this.canvas.setPointerCapture?.(e.pointerId) }
  private px = 0
  private move = (e: PointerEvent) => { if (!this.dragging) return; const dx = e.clientX - this.px; this.px = e.clientX; this.yaw += dx * 0.012; this.yawV = dx * 0.012 * 60; this.idle = 0 }
  private up = () => { this.dragging = false }
  private wheel = (e: WheelEvent) => { e.preventDefault(); this.zoom = THREE.MathUtils.clamp(this.zoom * (1 + e.deltaY * 0.001), 0.3, 1.25) }

  resize() {
    const w = this.canvas.clientWidth || 300, h = this.canvas.clientHeight || 400
    this.renderer.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix()
  }

  /** show a character: the procedural ones appear at once; the GLB ones fetch their models first (once) */
  async show(id: CharId, force = false) {
    if (this.cur?.id === id && !force) return
    const my = ++this.token
    if (charCard(id).kind === 'glb' && !assets) { this.onLoading?.(true); try { await loadAssets() } catch { this.onLoading?.(false); return } this.onLoading?.(false) }
    if (my !== this.token || this.disposed) return
    const rig = makeCharacter(id, defaultLook(charCard(id).role), makeRig)
    if (this.cur) { this.out?.rig.dispose?.(); if (this.out) this.scene.remove(this.out.rig.root); this.out = { rig: this.cur.rig, t: 0 } }
    this.cur = { rig, id }; this.inT = 0; this.yaw = 0.5; this.scene.add(rig.root)
    // GLB rigs finish building a moment after construction: pose them once so they are not seen in a T-pose
    rig.apply(idleFrame(0, 0.016, null))
  }

  /** a Red body in a given outfit (the boutique's try-on): built now (it takes a moment) and swapped in place, keeping the turn */
  showRed(id: RedId, wear: Wear) {
    ++this.token
    const rig = new RedHuman(id, savedLook(id), undefined, wear)
    if (this.disposed) { rig.dispose?.(); return }
    if (this.out) { this.scene.remove(this.out.rig.root); this.out.rig.dispose?.(); this.out = null }
    if (this.cur) { this.scene.remove(this.cur.rig.root); this.cur.rig.dispose?.() }
    this.cur = { rig, id }; this.inT = 1; this.scene.add(rig.root)
    rig.apply(idleFrame(this.t, 0.016, null))
  }
  /** turn the stage by a step (the rotate buttons) */
  turn(by: number) { this.yaw += by; this.idle = -3 }
  get zoomLevel() { return this.zoom }

  /** a gesture to inspect: wave, dance, or null for the idle */
  gesture(n: string | null) { this.emote = n ? { n, t: 0, d: n === 'dance' ? 6 : 2.6 } : null }

  /** a small portrait of a procedural character (or one whose models are already loaded) as an image URL */
  static thumb(id: CharId, size = 220): string | null {
    if (charCard(id).kind === 'glb' && !assets) return null
    const key = `${id}:${isRed(id) ? encodeLook(savedLook(id)) + encodeWear(savedWear(id, savedLook(id))) : ''}:${size}`, hit = thumbs.get(key)
    if (hit) return hit // portraits are kept (per look for a Red body, which takes a moment to build)
    const r = thumbRenderer(), c = r.domElement; r.setPixelRatio(1); r.setSize(size, Math.round(size * 1.15), false)
    const sc = new THREE.Scene(); sc.add(new THREE.HemisphereLight('#fff4e4', '#b8c8a6', 1.3)); const k = new THREE.DirectionalLight('#fff0d8', 2.4); k.position.set(2, 3, 3.5); sc.add(k)
    const rig = makeCharacter(id, defaultLook(charCard(id).role), makeRig); rig.apply(idleFrame(0.3, 0.016, null)); rig.apply(idleFrame(0.3, 0.016, null)); rig.root.rotation.y = 0.35; sc.add(rig.root)
    const cam = new THREE.PerspectiveCamera(24, c.width / c.height, 0.1, 30), h = rig.height; cam.position.set(0, h * 0.74, 3.6); cam.lookAt(0, h * 0.74, 0)
    r.render(sc, cam); const url = c.toDataURL('image/png')
    thumbs.set(key, url)
    rig.dispose?.(); r.renderLists.dispose(); return url
  }

  private loop = () => {
    if (this.disposed) return
    this.raf = requestAnimationFrame(this.loop)
    if (document.hidden) { this.last = performance.now(); return }
    const now = performance.now(), dt = Math.min(0.05, (now - this.last) / 1000); this.last = now; this.t += dt
    if (!this.dragging) { this.idle += dt; this.yawV *= Math.exp(-dt * 3); this.yaw += this.yawV * dt; if (this.idle > 2.5) this.yaw += dt * 0.35 }
    if (this.emote) { this.emote.t += dt; if (this.emote.t > this.emote.d) this.emote = null }
    if (this.cur) {
      this.inT = Math.min(1, this.inT + dt / 0.5); const e = 1 - Math.pow(1 - this.inT, 3), r = this.cur.rig
      r.root.rotation.y = this.yaw + (1 - e) * 0.9; r.root.scale.setScalar(0.88 + 0.12 * e); r.root.position.set((1 - e) * 0.5, 0, 0)
      r.apply(idleFrame(this.t, dt, this.emote)); r.root.visible = true
      const h = r.height, s = this.zoom
      const near = THREE.MathUtils.clamp((0.8 - s) / 0.5, 0, 1)   // zooming in glides up to the face
      this.cam.position.set(0, THREE.MathUtils.lerp(h * 0.62 + 0.15, h * 0.9, near), (2.9 + h * 1.15) * s); this.cam.lookAt(0, THREE.MathUtils.lerp(h * 0.5 + 0.02, h * 0.92, near), 0)
    }
    if (this.out) {
      this.out.t += dt / 0.3; const o = this.out.rig.root, e = Math.min(1, this.out.t)
      o.position.x = -e * 0.8; o.scale.setScalar(Math.max(0.01, 1 - e * 0.4)); o.rotation.y += dt * 4
      if (e >= 1) { this.scene.remove(o); this.out.rig.dispose?.(); this.out = null }
    }
    this.ring.rotation.z += dt * 0.2
    this.renderer.render(this.scene, this.cam)
  }

  dispose() {
    this.disposed = true; cancelAnimationFrame(this.raf)
    this.canvas.removeEventListener('pointerdown', this.down); removeEventListener('pointermove', this.move); removeEventListener('pointerup', this.up); this.canvas.removeEventListener('wheel', this.wheel)
    this.cur?.rig.dispose?.(); this.out?.rig.dispose?.(); this.renderer.dispose() // no forceContextLoss: React may mount a new stage on this same canvas, which would then get the dead context
  }
}
