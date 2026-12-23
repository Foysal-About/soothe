import * as THREE from 'three'

/**
 * The coffee corner on the kitchen island: a wooden box grinder, a copper kettle, a pour-over dripper and a mug.
 * `brew()` plays one cup (grind, the kettle steams, it pours, the mug fills); then the mug rides in the brewer's hand.
 * Built in metres (the cottage group adds its own scale back out). Both screens run the same picture from one event.
 */
const lam = (c: string) => new THREE.MeshLambertMaterial({ color: c })
const at = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number) => { o.position.set(x, y, z); return o }
const steamTex = (() => { let t: THREE.Texture | null = null; return () => {
  if (t) return t
  const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d')!
  const g = x.createRadialGradient(16, 16, 0, 16, 16, 16); g.addColorStop(0, 'rgba(255,255,255,.85)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 32, 32)
  return (t = new THREE.CanvasTexture(c))
} })()
export const puff = () => new THREE.Sprite(new THREE.SpriteMaterial({ map: steamTex(), transparent: true, depthWrite: false, opacity: 0 }))

/** a cream mug with a handle; `fill` is the coffee surface (scale.y 0..1) */
export function makeCup() {
  const g = new THREE.Group()
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.1, 14, 1, true), new THREE.MeshLambertMaterial({ color: '#f3ead9', side: THREE.DoubleSide }))
  g.add(at(body, 0, 0.05, 0), at(new THREE.Mesh(new THREE.CircleGeometry(0.04, 14).rotateX(-Math.PI / 2), lam('#f3ead9')), 0, 0.002, 0))
  g.add(at(new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.008, 6, 10, Math.PI), lam('#f3ead9')).rotateZ(-Math.PI / 2), 0.046, 0.055, 0))
  g.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.0455, 0.0455, 0.012, 14), lam('#b5524a')), 0, 0.07, 0)) // a red band
  const fill = new THREE.Mesh(new THREE.CylinderGeometry(0.041, 0.039, 0.085, 14).translate(0, 0.0425, 0), lam('#4a2a16')); fill.position.y = 0.004; g.add(fill)
  const steam = [puff(), puff()]; steam.forEach((s) => g.add(s))
  return { g, fill, steam }
}
type Cup = ReturnType<typeof makeCup>
const steamUp = (c: Cup, t: number, k: number) => c.steam.forEach((s, i) => {
  const u = (t * 0.55 + i * 0.5) % 1; s.position.set(Math.sin(t * 2 + i) * 0.015, 0.12 + u * 0.18, 0); s.scale.setScalar(0.05 + u * 0.09)
  ;(s.material as THREE.SpriteMaterial).opacity = Math.sin(u * Math.PI) * 0.5 * k
})

export const BREW_T = 8.8
type Who = 'me' | 'pal'

export class Coffee {
  /** placed on the island top by the cottage */
  readonly group = new THREE.Group()
  /** the mugs carried in hand (added to the scene, world space) */
  readonly held = new THREE.Group()
  private t = -1; private who: Who = 'me'; private clock = 0
  private crank: THREE.Group; private kettle: THREE.Group; private dripper: THREE.Group
  private water: THREE.Mesh; private drip: THREE.Mesh; private kSteam = [puff(), puff(), puff()]
  private mug = makeCup()
  private hands: Record<Who, { cup: Cup; t: number }> = { me: { cup: makeCup(), t: 0 }, pal: { cup: makeCup(), t: 0 } }
  private k0 = new THREE.Vector3(-0.42, 0, 0); private v = new THREE.Vector3()

  constructor() {
    const G = this.group
    // a wooden tray and a burlap sack of beans
    G.add(at(new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.02, 0.42), lam('#7a4e2e')), 0, 0.01, 0))
    G.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.2, 9), lam('#bfa37a')), 0.6, 0.1, -0.12))
    G.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 5, 0, 6.3, 0, 1.4), lam('#4a2a16')), 0.6, 0.18, -0.12))
    // the box grinder: a dovetailed wooden box, brass bowl on top, a crank that turns
    const gr = new THREE.Group(); at(gr, 0.36, 0.02, -0.05); G.add(gr)
    gr.add(at(new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 0.15), lam('#8b5a36')), 0, 0.075, 0), at(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.035, 0.01), lam('#d8b04a')), 0, 0.05, 0.077))
    gr.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.05, 0.05, 12, 1, true), new THREE.MeshLambertMaterial({ color: '#c9a04a', side: THREE.DoubleSide })), 0, 0.175, 0))
    this.crank = new THREE.Group(); at(this.crank, 0, 0.21, 0); gr.add(this.crank)
    this.crank.add(at(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.01, 0.015), lam('#3a3a3a')), 0.05, 0, 0), at(new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), lam('#5a3420')), 0.1, 0.02, 0))
    // the copper kettle with a black knob
    this.kettle = new THREE.Group(); at(this.kettle, this.k0.x, 0.02, 0); G.add(this.kettle)
    this.kettle.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 10).scale(1, 0.8, 1), lam('#c0743f')), 0, 0.075, 0))
    this.kettle.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.02, 0.13, 6).rotateZ(-0.9), lam('#c0743f')), 0.1, 0.1, 0))
    this.kettle.add(at(new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.008, 6, 12, Math.PI), lam('#2b2b2b')), 0, 0.14, 0), at(new THREE.Mesh(new THREE.SphereGeometry(0.014, 6, 5), lam('#2b2b2b')), 0, 0.15, 0))
    this.kSteam.forEach((s) => this.kettle.add(s))
    this.water = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 1, 5).translate(0, -0.5, 0), new THREE.MeshBasicMaterial({ color: '#d9eef5', transparent: true, opacity: 0.7 })); this.water.visible = false; G.add(this.water)
    // the mug with a ceramic dripper resting on it
    at(this.mug.g, 0, 0.02, 0.06); G.add(this.mug.g); this.mug.fill.scale.y = 0.001
    this.dripper = new THREE.Group(); at(this.dripper, 0, 0.125, 0.06); G.add(this.dripper)
    this.dripper.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.03, 0.07, 14, 1, true), new THREE.MeshLambertMaterial({ color: '#f6f1e7', side: THREE.DoubleSide })), 0, 0.035, 0), at(new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.006, 14), lam('#f6f1e7')), 0, 0, 0))
    this.drip = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.03, 4), lam('#3a1f10')); at(this.drip, 0, 0.1, 0.06); this.drip.visible = false; G.add(this.drip)
    for (const w of ['me', 'pal'] as const) { const c = this.hands[w].cup; c.g.visible = false; c.fill.scale.y = 0.85; this.held.add(c.g) }
  }

  get busy() { return this.t >= 0 }
  /** start a cup (no-op while one is brewing) */
  brew(who: Who) { if (this.t >= 0) return false; this.t = 0; this.who = who; this.hands[who].t = 0; return true }
  /** drop any carried mug (left the house, flew off, ...) */
  putDown(who: Who) { this.hands[who].t = 0 }
  /** a full mug straight into someone's hand (a café pours it) */
  give(who: Who) { this.hands[who].t = 60 }
  holding(who: Who) { return this.hands[who].t > 0 }

  /** hands: world position of each brewer's hand, or null when that body is not around */
  update(dt: number, hands: Record<Who, THREE.Vector3 | null>, yaws: Record<Who, number>) {
    this.clock += dt
    const t = this.t
    if (t >= 0) {
      this.t += dt
      const s = (a: number, b: number) => THREE.MathUtils.smoothstep(t, a, b)
      // 0-2.4 grind
      this.crank.rotation.y = t < 2.4 ? -t * 11 : this.crank.rotation.y
      // 2.4-4.4 the kettle steams, 4.4-7.2 it lifts and pours over the dripper
      const boil = s(2.2, 3.0) * (1 - s(7.0, 7.6))
      this.kSteam.forEach((p, i) => { const u = (this.clock * 0.9 + i / 3) % 1; p.position.set(0.12 + u * 0.05, 0.16 + u * 0.16, 0); p.scale.setScalar(0.04 + u * 0.08); (p.material as THREE.SpriteMaterial).opacity = Math.sin(u * Math.PI) * 0.55 * boil })
      const lift = s(4.2, 4.9) * (1 - s(6.9, 7.5))
      this.kettle.position.set(this.k0.x + 0.27 * lift, 0.02 + 0.26 * lift, 0.06 * lift); this.kettle.rotation.z = -0.75 * lift
      const pouring = t > 4.9 && t < 6.9
      this.water.visible = pouring
      if (pouring) { this.kettle.updateMatrix(); this.v.set(0.155, 0.135, 0).applyMatrix4(this.kettle.matrix); const len = Math.max(0.02, this.v.y - 0.2); this.water.position.set(this.v.x, this.v.y, 0.06); this.water.scale.y = len }
      // coffee drips through and the mug fills, 5.2-7.6
      this.drip.visible = t > 5.2 && t < 7.6; if (this.drip.visible) this.drip.position.y = 0.1 - ((this.clock * 3) % 1) * 0.04
      this.mug.fill.scale.y = Math.max(0.001, 0.85 * s(5.3, 7.6))
      // the dripper is lifted off and set aside
      const off = s(7.6, 8.2); this.dripper.position.set(-0.2 * off, 0.125 + 0.1 * Math.sin(off * Math.PI), 0.06 + 0.1 * off)
      steamUp(this.mug, this.clock, s(6.5, 7.5))
      if (this.t > BREW_T) { this.t = -1; this.hands[this.who].t = 60; this.mug.g.visible = false }
    } else {
      this.mug.g.visible = !this.hands.me.t && !this.hands.pal.t
      if (this.mug.g.visible) { this.mug.fill.scale.y = 0.001; this.dripper.position.set(0, 0.125, 0.06); steamUp(this.mug, 0, 0) }
    }
    for (const w of ['me', 'pal'] as const) {
      const h = this.hands[w], p = hands[w]
      if (h.t > 0) h.t -= dt
      h.cup.g.visible = h.t > 0 && !!p
      if (!h.cup.g.visible || !p) continue
      h.cup.g.position.set(p.x, p.y - 0.05, p.z); h.cup.g.rotation.y = yaws[w] - Math.PI / 2
      steamUp(h.cup, this.clock + (w === 'pal' ? 0.3 : 0), Math.min(1, h.t / 8))
    }
  }
}
