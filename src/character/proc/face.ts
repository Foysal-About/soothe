import * as THREE from 'three'
import type { CharacterConfig } from './config'
import { ellipsoid, limb, merge, place } from './shapes'
import type { Mats } from './materials'

/** Head and face: a soft skull, ears, nose, big eyes with eyelids, brows, a smiling mouth and blush. All driven by update(). */
export class Face {
  readonly head = new THREE.Group()          // pivots at the base of the skull
  readonly center = new THREE.Vector3()      // skull centre in head space
  readonly radius: number
  private eyes: THREE.Group[] = []; private lidsUp: THREE.Mesh[] = []; private lidsDn: THREE.Mesh[] = []
  private brows: THREE.Mesh[] = []; private mouth: THREE.Mesh; private mouthIn: THREE.Mesh; private blush: THREE.Mesh[] = []
  private browY: number; private cfg: CharacterConfig; private sm = 0

  constructor(cfg: CharacterConfig, m: Mats) {
    this.cfg = cfg
    const S = cfg.head.size, rx = 0.118 * S * cfg.head.width, ry = 0.128 * S, rz = 0.122 * S
    this.radius = ry
    this.center.set(0, ry * 0.92, 0.0)
    const C = this.center
    // skull: a sphere with a softer, narrower chin and fuller cheeks
    const sk = ellipsoid(1, 1, 1, 40)
    const p = sk.attributes.position, v = new THREE.Vector3()
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i)
      const low = Math.max(0, -v.y), front = Math.max(0, v.z)
      v.x *= 1 - cfg.head.chin * low * low * 0.55 - 0.02 * front * low
      v.z *= 1 - cfg.head.chin * low * 0.25
      v.x *= 1 + 0.07 * Math.exp(-((v.y + 0.25) ** 2) / 0.05) * front   // cheeks
      p.setXYZ(i, v.x * rx, v.y * ry, v.z * rz)
    }
    sk.computeVertexNormals(); place(sk, C.x, C.y, C.z)
    const skull = new THREE.Mesh(sk, m.skin)
    // ears + nose in one skin mesh
    const bits = [
      place(ellipsoid(0.017 * S, 0.03 * S, 0.02 * S, 10), -rx * 0.98, C.y - 0.005, C.z - 0.004),
      place(ellipsoid(0.017 * S, 0.03 * S, 0.02 * S, 10), rx * 0.98, C.y - 0.005, C.z - 0.004),
      place(ellipsoid(0.014 * S, 0.012 * S, 0.014 * S, 10), 0, C.y - 0.022 * S, C.z + rz * 0.985),
    ]
    const extras = new THREE.Mesh(merge(bits), m.skin)
    this.head.add(skull, extras)

    // eyes: big, set a little low, a sphere with the iris texture facing forward; lids are skin caps that close over them
    const er = 0.031 * cfg.eyes.size * S
    const ey = C.y + cfg.eyes.y * S - 0.004, ez = C.z + rz * 0.78
    for (const s of [-1, 1]) {
      const g = new THREE.Group(); g.position.set(s * cfg.eyes.gap * S, ey, ez)
      const ball = new THREE.Mesh(new THREE.SphereGeometry(er, 20, 14), m.eye); ball.rotation.y = -Math.PI / 2   // texture centre faces +Z
      const up = new THREE.Mesh(new THREE.SphereGeometry(er * 1.06, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), m.lid)
      const dn = new THREE.Mesh(new THREE.SphereGeometry(er * 1.06, 18, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), m.lid)
      const hold = new THREE.Group(); hold.position.copy(g.position); hold.add(up, dn)
      g.add(ball); this.head.add(g, hold)
      this.eyes.push(g); this.lidsUp.push(up); this.lidsDn.push(dn)
      // lash line along the front of the upper lid, so it travels with every blink
      const lash = new THREE.Mesh(new THREE.TorusGeometry(er * 1.065, cfg.eyes.lashes ? 0.0036 * S : 0.0022 * S, 6, 22, Math.PI), m.brow); lash.rotation.x = Math.PI / 2; up.add(lash)
      // brows: a slim curved bar
      const bw = 0.034 * S, bg = limb(bw * 1.7, 0.0048 * cfg.brows.thick, 0.0034 * cfg.brows.thick, 6); bg.translate(0, bw * 0.85, 0); bg.rotateZ(Math.PI / 2)
      const b = new THREE.Mesh(bg, m.brow); b.position.set(s * cfg.eyes.gap * S, C.y + cfg.brows.y * S, C.z + rz * 0.935); b.rotation.y = s * 0.25; b.userData.s = s
      this.head.add(b); this.brows.push(b)
      // blush
      const bl = new THREE.Mesh(new THREE.PlaneGeometry(0.05 * S, 0.034 * S), m.blush)
      bl.position.set(s * 0.066 * S, C.y - 0.045 * S, C.z + rz * 0.82); bl.rotation.y = s * 0.55; this.head.add(bl); this.blush.push(bl)
    }
    // mouth: a smile arc plus an open-mouth ellipse for laughs and speech
    this.mouth = new THREE.Mesh(new THREE.TorusGeometry(0.0145 * cfg.mouth.width * S, 0.0028 * S, 6, 18, Math.PI), m.lip)
    this.mouth.position.set(0, C.y + cfg.mouth.y * S, C.z + rz * 0.97); this.mouth.rotation.z = Math.PI
    this.mouthIn = new THREE.Mesh(ellipsoid(0.015 * S, 0.011 * S, 0.006 * S, 12), m.mouthIn)
    this.mouthIn.position.set(0, C.y + (cfg.mouth.y - 0.004) * S, C.z + rz * 0.95)
    this.head.add(this.mouth, this.mouthIn)
    this.browY = C.y + cfg.brows.y * S
  }

  /** open 0..1, arc (happy squint) 0..1, smile 0..1.1, mouth (open) 0..1, blush 0..1, gaze in radians */
  update(open: number, arc: number, smile: number, mouth: number, blush: number, gx: number, gy: number, brow: number) {
    const cfg = this.cfg
    const lidUp = THREE.MathUtils.lerp(-1.42, 0.82, 1 - Math.max(0, Math.min(1, open)))    // pole rotation: up and back = open, forward = shut
    const sq = Math.max(0, Math.min(1, arc))
    this.lidsUp.forEach((l) => { l.rotation.x = lidUp - 0.3 * sq })
    this.lidsDn.forEach((l) => { l.rotation.x = 1.5 - sq * 0.8 })   // the lower lid lifts into a happy squint
    this.eyes.forEach((e) => { e.rotation.set(gy, gx, 0) })
    this.brows.forEach((b) => { const s = b.userData.s as number; b.rotation.z = -s * (0.1 + 0.12 * brow - 0.1 * sq) * (cfg.brows.thick > 0 ? 1 : 0); b.position.y = this.browY + 0.006 * brow + 0.004 * sq })
    this.sm += (Math.max(0, Math.min(1.1, smile)) - this.sm) * 0.5
    const open2 = mouth >= 0.25
    this.mouth.visible = !open2; this.mouthIn.visible = open2
    this.mouth.scale.set(1 + this.sm * 0.5, 0.2 + this.sm * 0.55, 1)
    this.mouthIn.scale.set(1 + this.sm * 0.3, 0.2 + mouth * 1.5, 1)
    ;(this.blush[0].material as THREE.MeshBasicMaterial).opacity = 0.18 + 0.55 * Math.max(0, Math.min(1, blush))
  }
}
