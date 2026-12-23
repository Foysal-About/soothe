import * as THREE from 'three'
import { rng } from './noise'
import { height } from './terrain'

interface Butterfly { g: THREE.Group; w: THREE.Mesh[]; a: number; b: number; sp: number; anchor: THREE.Vector3 }
const HEART_LIFE = 1.6

/** Small life around the player: butterflies over flowers, falling leaves, drifting pollen, and floating hearts. */
export class Ambient {
  /** where each butterfly is (stable references: the player's gaze follows them) */
  readonly butterflyPos: THREE.Vector3[]
  private butterflies: Butterfly[] = []
  private leaves: THREE.InstancedMesh
  private leafState: { x: number; y: number; z: number; a: number; s: number; p: number }[] = []
  private pollen: THREE.Points
  private hearts: { s: THREE.Sprite; t: number; life: number; fly?: { a: THREE.Vector3; b: THREE.Vector3 } }[] = []
  private heartTex: THREE.Texture; private flowerTex: THREE.Texture
  private pollenMat: THREE.PointsMaterial; private leafMat: THREE.MeshBasicMaterial
  private scene: THREE.Scene
  private nearSpots: THREE.Vector3[] = []
  private m4 = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(); private one = new THREE.Vector3(1, 1, 1); private p = new THREE.Vector3()

  /** under the water: no butterflies, pollen or falling leaves (they come back the moment you surface) */
  private submerged = false
  setSubmerged(on: boolean) {
    if (on === this.submerged) return
    this.submerged = on
    for (const b of this.butterflies) b.g.visible = !on
    this.pollen.visible = this.leaves.visible = !on
  }
  constructor(scene: THREE.Scene, mobile: boolean) {
    this.scene = scene
    const R = rng(42), wm = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, color: '#ffffff' })
    const wingGeo = new THREE.PlaneGeometry(0.16, 0.12); wingGeo.translate(0.08, 0, 0)
    const cols = ['#ffd96a', '#c9b3f5', '#ffffff', '#ff9fc4']
    for (let i = 0; i < 12; i++) {
      const g = new THREE.Group(), m = wm.clone(); m.color.set(cols[i % 4])
      const a = new THREE.Mesh(wingGeo, m), b = new THREE.Mesh(wingGeo, m); b.scale.x = -1
      g.add(a, b); scene.add(g)
      this.butterflies.push({ g, w: [a, b], a: R() * 6, b: R() * 6, sp: 0.4 + R() * 0.4, anchor: new THREE.Vector3() })
    }
    this.butterflyPos = this.butterflies.map((b) => b.g.position)
    const pn = 260, pp = new Float32Array(pn * 3)
    for (let i = 0; i < pn; i++) { pp[i * 3] = (R() - 0.5) * 50; pp[i * 3 + 1] = R() * 6; pp[i * 3 + 2] = (R() - 0.5) * 50 }
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pp, 3))
    this.pollenMat = new THREE.PointsMaterial({ color: '#fff3b0', size: 0.07, transparent: true, opacity: 0.85, depthWrite: false, fog: false })
    this.pollen = new THREE.Points(pg, this.pollenMat)
    this.pollen.frustumCulled = false; scene.add(this.pollen)
    // a few leaves drifting down on the wind
    const leafGeo = new THREE.PlaneGeometry(0.2, 0.13), LN = mobile ? 24 : 48
    this.leafMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, color: '#ffffff' }); this.leaves = new THREE.InstancedMesh(leafGeo, this.leafMat, LN); this.leaves.frustumCulled = false
    const lc = new THREE.Color(); for (let i = 0; i < LN; i++) { this.leaves.setColorAt(i, lc.set(['#d9a441', '#c9772f', '#8fb83d', '#e0b84f'][i % 4])); this.leafState.push({ x: (R() - 0.5) * 40, y: R() * 9, z: (R() - 0.5) * 40, a: R() * 6.28, s: 0.5 + R(), p: R() * 6.28 }) }
    scene.add(this.leaves)
    const hc = document.createElement('canvas'); hc.width = hc.height = 64
    const hx = hc.getContext('2d')!; hx.fillStyle = '#f56f92'; hx.beginPath(); hx.moveTo(32, 54); hx.bezierCurveTo(2, 32, 10, 6, 32, 20); hx.bezierCurveTo(54, 6, 62, 32, 32, 54); hx.fill()
    this.heartTex = new THREE.CanvasTexture(hc); this.heartTex.colorSpace = THREE.SRGBColorSpace
    // a single red tulip, for "give a flower"
    const fc = document.createElement('canvas'); fc.width = fc.height = 64
    const fx = fc.getContext('2d')!
    fx.strokeStyle = '#4f8a3a'; fx.lineWidth = 4; fx.lineCap = 'round'; fx.beginPath(); fx.moveTo(32, 60); fx.quadraticCurveTo(30, 42, 32, 30); fx.stroke()
    fx.fillStyle = '#4f8a3a'; fx.beginPath(); fx.ellipse(40, 46, 9, 4, -0.6, 0, 6.283); fx.fill()
    fx.fillStyle = '#e8475f'; fx.beginPath(); fx.moveTo(20, 12); fx.quadraticCurveTo(21, 34, 32, 34); fx.quadraticCurveTo(43, 34, 44, 12); fx.lineTo(38, 20); fx.lineTo(32, 8); fx.lineTo(26, 20); fx.closePath(); fx.fill()
    this.flowerTex = new THREE.CanvasTexture(fc); this.flowerTex.colorSpace = THREE.SRGBColorSpace
  }

  /** night: butterflies rest, pollen glows like fireflies, leaves dim (0 day .. 1 night) */
  setMood(night: number) {
    this.butterflies.forEach((b) => { b.g.visible = night < 0.5 })
    this.pollenMat.color.set('#fff3b0').lerp(new THREE.Color('#d8ff7a'), night); this.pollenMat.size = 0.07 + 0.07 * night
    this.leafMat.color.setScalar(1 - 0.65 * night)
  }

  /** falling leaves follow the season: blossom petals in spring, a few green-gold leaves in summer, a flurry of red and orange in autumn, none in winter */
  setSeason(k: 'spring' | 'summer' | 'autumn' | 'winter') {
    const pal = { spring: ['#ffd1df', '#ffe6ee', '#f7b6cb', '#ffffff'], summer: ['#d9a441', '#c9772f', '#8fb83d', '#e0b84f'], autumn: ['#e0702a', '#c8401f', '#e8a531', '#b8521c'], winter: ['#ffffff'] }[k]
    const n = this.leafState.length, c = new THREE.Color()
    for (let i = 0; i < n; i++) this.leaves.setColorAt(i, c.set(pal[i % pal.length]))
    this.leaves.instanceColor!.needsUpdate = true
    this.leaves.count = k === 'winter' ? 0 : k === 'summer' ? Math.ceil(n / 2) : n
  }

  /** three little hearts float up from p */
  spawnHeart(p: THREE.Vector3) {
    for (let i = 0; i < 3; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.heartTex, transparent: true, depthWrite: false, fog: false }))
      s.scale.setScalar(0.3); s.position.set(p.x + (i - 1) * 0.35, p.y + i * 0.15, p.z); this.scene.add(s); this.hearts.push({ s, t: -i * 0.15, life: HEART_LIFE })
    }
  }
  /** a heart or a tulip travels from a to b in a gentle arc (a kiss, a gift) */
  spawnFly(kind: 'heart' | 'flower', a: THREE.Vector3, b: THREE.Vector3, secs = 1.3) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: kind === 'heart' ? this.heartTex : this.flowerTex, transparent: true, depthWrite: false, fog: false }))
    s.scale.setScalar(kind === 'heart' ? 0.38 : 0.5); s.position.copy(a); this.scene.add(s)
    this.hearts.push({ s, t: 0, life: secs, fly: { a: a.clone(), b: b.clone() } })
  }
  /** one tulip drifts up from p, slower and larger than a heart */
  spawnFlower(p: THREE.Vector3) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.flowerTex, transparent: true, depthWrite: false, fog: false }))
    s.scale.setScalar(0.55); s.position.copy(p); this.scene.add(s); this.hearts.push({ s, t: 0, life: 3.2 })
  }

  /** t: shared wind clock, gust: current wind strength, flowers: spots the butterflies like */
  update(dt: number, t: number, P: THREE.Vector3, flowers: THREE.Vector3[], gust: number) {
    // butterflies drift around flowers near the player
    this.butterflies.forEach((b, i) => {
      if (b.anchor.distanceTo(P) > 26 || b.anchor.lengthSq() === 0) {
        const spots = this.nearSpots; spots.length = 0
        for (const s of flowers) if (s.distanceTo(P) < 22) spots.push(s)
        b.anchor.copy(spots.length ? spots[(i * 7 + Math.floor(t / 12)) % spots.length] : P)
      }
      const x = b.anchor.x + Math.sin(t * b.sp + b.a) * 3 + Math.sin(t * 1.9 + b.b) * 0.5
      const z = b.anchor.z + Math.cos(t * b.sp * 0.8 + b.b) * 3
      const y = Math.max(height(x, z) + 0.5, b.anchor.y) + 0.5 + Math.sin(t * 1.3 + b.a) * 0.4
      b.g.position.set(x, y, z); b.g.rotation.y = Math.atan2(Math.cos(t * b.sp + b.a), -Math.sin(t * b.sp * 0.8 + b.b))
      const f = Math.sin(t * 22 + i) * 0.9
      b.w[0].rotation.z = f; b.w[1].rotation.z = -f
    })
    // falling leaves: they fall slowly, drift with the gust and tumble, then restart above the player
    this.leafState.forEach((l, i) => { // l is a WORLD position
      l.y -= (0.35 + 0.25 * l.s) * dt; l.x += (0.5 + gust * 1.6) * l.s * dt + Math.sin(t * 0.9 + l.p) * 0.3 * dt; l.z += Math.cos(t * 0.7 + l.p) * 0.35 * dt; l.a += dt * (1.5 + l.s)
      if (l.y < height(l.x, l.z) + 0.05 || Math.hypot(l.x - P.x, l.z - P.z) > 22) { l.x = P.x + (Math.random() - 0.5) * 36; l.z = P.z + (Math.random() - 0.5) * 36; l.y = Math.max(P.y, height(l.x, l.z)) + 5 + Math.random() * 4 }
      this.p.set(l.x, l.y, l.z); this.e.set(Math.sin(l.a) * 1.2, l.a, Math.cos(l.a * 0.8)); this.q.setFromEuler(this.e)
      this.m4.compose(this.p, this.q, this.one); this.leaves.setMatrixAt(i, this.m4)
    })
    this.leaves.instanceMatrix.needsUpdate = true
    // drifting pollen, in a 50 m box that travels with the player
    const pa = this.pollen.geometry.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < pa.count; i++) {
      let x = pa.getX(i) + (0.25 + 0.2 * Math.sin(t * 0.3 + i)) * dt, y = pa.getY(i) + Math.sin(t * 0.5 + i * 3) * 0.08 * dt + 0.04 * dt, z = pa.getZ(i) + Math.cos(t * 0.4 + i) * 0.12 * dt
      if (x > 25) x -= 50; if (y > 6) y = 0; if (z > 25) z -= 50
      pa.setXYZ(i, x, y, z)
    }
    pa.needsUpdate = true
    this.pollen.position.copy(P)
    // hearts rise and fade, then go away
    let n = 0
    for (const h of this.hearts) {
      h.t += dt
      if (h.fly) { // eased flight along an arc, fading in the last fifth
        const u = Math.max(0, Math.min(1, h.t / h.life)), e = u * u * (3 - 2 * u)
        h.s.position.lerpVectors(h.fly.a, h.fly.b, e); h.s.position.y += Math.sin(Math.PI * u) * 0.6
        h.s.material.opacity = u < 0.8 ? 1 : Math.max(0, (1 - u) / 0.2)
      } else { h.s.position.y += dt * 0.9; h.s.material.opacity = Math.max(0, Math.min(1, h.t < 0 ? 0 : 1 - h.t / h.life)) }
      if (h.t > h.life) { this.scene.remove(h.s); h.s.material.dispose() } else this.hearts[n++] = h
    }
    this.hearts.length = n
  }
}
