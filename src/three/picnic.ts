import * as THREE from 'three'
import { height, slope, waterDepth } from './terrain'
import { windU } from './vegetation'

/** place a mesh (position is read-only in three, so it cannot be assigned) */
const at = <T extends THREE.Object3D>(m: T, x: number, y: number, z: number) => { m.position.set(x, y, z); return m }
const W = 2.6, D = 1.9 // blanket size (x by z); its axes are fixed, so both screens draw the same blanket

/** The picnic: a gingham blanket that follows the ground, two cushions, a basket, bread and fruit, cups, and a lantern that glows at dusk. */
export class Picnic {
  readonly group = new THREE.Group()
  x = 0; z = 0
  private cloth: THREE.Mesh; private base: Float32Array
  private items: { m: THREE.Object3D; lx: number; lz: number; dy: number }[] = []
  private glow: THREE.Sprite; private lamp: THREE.MeshBasicMaterial
  private textures: THREE.Texture[] = []

  constructor() {
    const tex = (w: number, h: number, draw: (x: CanvasRenderingContext2D) => void, aniso = 4) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!)
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; this.textures.push(t); return t
    }
    // gingham with a deeper border, drawn once over the whole blanket
    const cloth = tex(512, 372, (x) => {
      x.fillStyle = '#fbf3e2'; x.fillRect(0, 0, 512, 372)
      x.fillStyle = 'rgba(214,78,98,.5)'; for (let i = 0; i < 512; i += 40) x.fillRect(i, 0, 20, 372); for (let j = 0; j < 372; j += 40) x.fillRect(0, j, 512, 20)
      x.strokeStyle = '#c4475d'; x.lineWidth = 14; x.strokeRect(7, 7, 498, 358)
      x.strokeStyle = '#fbf3e2'; x.lineWidth = 3; x.strokeRect(20, 20, 472, 332)
    })
    const g = new THREE.PlaneGeometry(W, D, 10, 8).rotateX(-Math.PI / 2)
    this.base = new Float32Array(g.attributes.position.array)
    this.cloth = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: cloth })); this.cloth.receiveShadow = true; this.group.add(this.cloth)

    const lam = (c: string) => new THREE.MeshLambertMaterial({ color: c })
    const add = (m: THREE.Object3D, lx: number, lz: number, dy: number, shadow = true) => {
      m.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = shadow })
      this.group.add(m); this.items.push({ m, lx, lz, dy })
    }
    // two cushions where the couple sit (see seat())
    for (const [sx, col] of [[-0.6, '#f1b3bf'], [0.6, '#b9d9c5']] as const) {
      const p = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 8), lam(col)); p.scale.set(0.3, 0.07, 0.24); add(p, sx, 0.05, 0.05)
    }
    // basket: woven sides, a rim, a handle and a cloth peeking out
    const weave = tex(128, 64, (x) => { x.fillStyle = '#c99a5e'; x.fillRect(0, 0, 128, 64); x.strokeStyle = '#a77a43'; x.lineWidth = 3; for (let j = 0; j < 64; j += 8) { x.beginPath(); x.moveTo(0, j); x.lineTo(128, j); x.stroke() } for (let i = 0; i < 128; i += 12) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 64); x.stroke() } }, 2)
    const basket = new THREE.Group()
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.17, 0.24, 16), new THREE.MeshLambertMaterial({ map: weave })); body.position.y = 0.12
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.018, 6, 20), lam('#a77a43')); rim.rotation.x = Math.PI / 2; rim.position.y = 0.24
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.017, 6, 16, Math.PI), lam('#a77a43')); handle.position.y = 0.24
    const napkin = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.02, 16), lam('#e9667a')); napkin.position.y = 0.245
    basket.add(body, rim, handle, napkin); add(basket, 0.78, -0.55, 0)
    // bread, fruit and cups
    const bread = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.2, 4, 8), lam('#d9a45e')); bread.rotation.z = Math.PI / 2; bread.rotation.y = 0.4; add(bread, -0.1, -0.42, 0.055)
    const fruit = new THREE.SphereGeometry(0.06, 10, 8)
    for (const [fx, fz, c] of [[0.12, -0.3, '#d9433f'], [0.24, -0.38, '#e8683d'], [0.03, -0.22, '#d9433f']] as const) add(new THREE.Mesh(fruit, lam(c)), fx, fz, 0.06)
    const cup = new THREE.Group()
    cup.add(new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.012, 14), lam('#fbf8f0')), at(new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.045, 0.1, 12), lam('#f2efe6')), 0, 0.056, 0))
    add(cup, -0.25, 0.22, 0.01); add(cup.clone(), 0.2, 0.28, 0.01)
    // a little lantern in the middle: warm glass and a soft glow that only shows as the light fades
    const lantern = new THREE.Group()
    this.lamp = new THREE.MeshBasicMaterial({ color: '#9a8866' })
    lantern.add(new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.02, 10), lam('#2f2b28')), at(new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.12, 10), this.lamp), 0, 0.07, 0), at(new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.05, 10), lam('#2f2b28')), 0, 0.155, 0))
    add(lantern, 0, 0, 0.01, false)
    const gc = document.createElement('canvas'); gc.width = gc.height = 64
    const gx = gc.getContext('2d')!, gr = gx.createRadialGradient(32, 32, 2, 32, 32, 31); gr.addColorStop(0, 'rgba(255,214,140,.95)'); gr.addColorStop(0.4, 'rgba(255,190,100,.35)'); gr.addColorStop(1, 'rgba(255,180,90,0)'); gx.fillStyle = gr; gx.fillRect(0, 0, 64, 64)
    const gt = new THREE.CanvasTexture(gc); gt.colorSpace = THREE.SRGBColorSpace; this.textures.push(gt)
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: gt, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0 })); this.glow.scale.setScalar(1.3)
    this.group.add(this.glow); this.items.push({ m: this.glow, lx: 0, lz: 0, dy: 0.14 })
    this.group.visible = false
  }

  get visible() { return this.group.visible }
  /** where each partner sits: bf on the left end, gf on the right, facing each other across the blanket */
  seat(slot: number) { return { x: this.x + (slot ? 0.6 : -0.6), z: this.z + 0.05, yaw: slot ? -Math.PI / 2 : Math.PI / 2 } }

  /** flat and dry enough? (the blanket bends a little with the ground, so gentle slopes are fine) */
  static ok(x: number, z: number) {
    return [[0, 0], [1.3, 0.95], [-1.3, 0.95], [1.3, -0.95], [-1.3, -0.95]].every(([dx, dz]) => slope(x + dx, z + dz) < 0.35 && waterDepth(x + dx, z + dz) < 0.05)
  }
  place(x: number, z: number) {
    this.x = x; this.z = z; this.group.position.set(x, 0, z)
    const pos = this.cloth.geometry.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < pos.count; i++) pos.setY(i, height(x + this.base[i * 3], z + this.base[i * 3 + 2]) + 0.025)
    pos.needsUpdate = true; this.cloth.geometry.computeBoundingSphere(); this.cloth.geometry.computeVertexNormals()
    for (const it of this.items) it.m.position.set(it.lx, height(x + it.lx, z + it.lz) + it.dy + 0.025, it.lz)
    this.group.visible = true; windU.uPicnic.value.set(x, z, 1)
  }
  clear() { this.group.visible = false; windU.uPicnic.value.z = 0 }
  /** 0 day .. 1 night: the lantern lights up */
  setNight(n: number) { const k = Math.min(1, n * 1.4); this.lamp.color.set('#9a8866').lerp(new THREE.Color('#ffd27a'), k); this.glow.material.opacity = k * 0.9 }
  dispose() { this.textures.forEach((t) => t.dispose()) }
}
