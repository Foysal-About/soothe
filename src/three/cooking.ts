import * as THREE from 'three'
import { puff } from './coffee'

/**
 * Cooking on the induction hob in the farmhouse kitchen: pancakes (pour, bubble, flip, stack three) or a vegetable soup
 * (chop in, simmer, stir, ladle). When it is done the food is served on the dining table for a few minutes.
 * Built in metres (the cottage adds its scale back out). Both screens play the same picture from one `cook` event.
 */
export const DISHES = ['pancakes', 'soup'] as const // index is the wire value of the `cook` event: append only
export type Dish = (typeof DISHES)[number]
export const COOK_T: Record<Dish, number> = { pancakes: 13.6, soup: 13 }
const SERVE_T = 150

const lam = (c: string, o: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial({ color: c, ...o })
const at = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number) => { o.position.set(x, y, z); return o }
const ss = (t: number, a: number, b: number) => THREE.MathUtils.smoothstep(t, a, b)
const BATTER = new THREE.Color('#f1deb0'), GOLDEN = new THREE.Color('#d39a52'), BROTH = new THREE.Color('#e9d8a8'), SOUP = new THREE.Color('#e0782f')

/** a short stack with butter and a drizzle of syrup, for a plate */
function stack(n: number) {
  const g = new THREE.Group(), m = lam('#d39a52')
  for (let i = 0; i < n; i++) g.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.014, 18), m), 0, 0.009 + i * 0.015, 0))
  g.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.06, 0.004, 18), lam('#8a3f12')), 0, 0.009 + n * 0.015 - 0.004, 0))
  g.add(at(new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.012, 0.022), lam('#fbe7a0')), 0, 0.012 + n * 0.015, 0))
  return g
}
const plate = () => new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.085, 0.012, 20), lam('#f6f1e7'))
function bowl() {
  const g = new THREE.Group()
  g.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.045, 0.06, 16, 1, true), lam('#f3ead9', { side: THREE.DoubleSide })), 0, 0.03, 0))
  g.add(at(new THREE.Mesh(new THREE.CircleGeometry(0.068, 16).rotateX(-Math.PI / 2), lam('#e0782f')), 0, 0.048, 0))
  for (let i = 0; i < 5; i++) g.add(at(new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.008, 0.012), lam(i % 2 ? '#5f9a3c' : '#f09a3e')), Math.cos(i * 1.3) * 0.04, 0.051, Math.sin(i * 1.3) * 0.04))
  return g
}

type Who = 'me' | 'pal'

export class Cooking {
  /** sits on the hob top (origin between the four rings) */
  readonly hob = new THREE.Group()
  /** sits on the dining table top (origin at its middle) */
  readonly table = new THREE.Group()
  private t = -1; private dish: Dish = 'pancakes'; private clock = 0
  /** seconds the meal stays on the table, and a count that grows with every meal (so each can be shared once) */
  served = 0; serial = 0
  private pan = new THREE.Group(); private cake: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshLambertMaterial>; private plated: THREE.Group[] = []
  private pot = new THREE.Group(); private broth: THREE.Mesh<THREE.CircleGeometry, THREE.MeshLambertMaterial>; private veg: THREE.Mesh[] = []; private ladle = new THREE.Group()
  private steam = [puff(), puff(), puff(), puff()]; private pSteam = [puff(), puff()]
  private meal = { pancakes: new THREE.Group(), soup: new THREE.Group() }; private mealSteam = [puff(), puff(), puff(), puff()]
  private PAN = new THREE.Vector3(-0.32, 0, 0.21); private PLATE = new THREE.Vector3(0.32, 0, 0.21)

  constructor() {
    const H = this.hob
    // a cast-iron pan with a wooden handle on the front left ring
    at(this.pan, this.PAN.x, 0, this.PAN.z); H.add(this.pan)
    this.pan.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.12, 0.035, 22, 1, true), lam('#2b2b2e', { side: THREE.DoubleSide })), 0, 0.018, 0))
    this.pan.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.006, 22), lam('#333337')), 0, 0.004, 0))
    this.pan.add(at(new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.02, 0.18), lam('#7a4e2e')), 0, 0.03, 0.23))
    this.cake = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.014, 18), lam('#f1deb0')); this.cake.visible = false; H.add(this.cake)
    this.pSteam.forEach((s) => this.pan.add(s))
    // a plate on the front right, where the pancakes stack up
    H.add(at(plate(), this.PLATE.x, 0.006, this.PLATE.z))
    for (let i = 0; i < 3; i++) { const s = stack(i + 1); s.visible = false; at(s, this.PLATE.x, 0.012, this.PLATE.z); H.add(s); this.plated.push(s) }
    // a copper stock pot on the back right ring, with a ladle
    at(this.pot, 0.32, 0, -0.21); H.add(this.pot)
    this.pot.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.12, 0.2, 22, 1, true), lam('#b8693a', { side: THREE.DoubleSide })), 0, 0.1, 0))
    this.pot.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.006, 22), lam('#8f4f2c')), 0, 0.003, 0))
    for (const sx of [-1, 1]) this.pot.add(at(new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.007, 6, 10, Math.PI), lam('#2b2b2b')).rotateY(Math.PI / 2 * sx), sx * 0.14, 0.17, 0))
    this.broth = new THREE.Mesh(new THREE.CircleGeometry(0.12, 22).rotateX(-Math.PI / 2), lam('#e9d8a8')); at(this.broth, 0, 0.15, 0); this.pot.add(this.broth)
    for (let i = 0; i < 10; i++) { const v = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.016, 0.022), lam(['#f09a3e', '#5f9a3c', '#e3d27a', '#c2452f'][i % 4])); v.visible = false; this.pot.add(v); this.veg.push(v) }
    at(this.ladle, 0, 0.15, 0); this.pot.add(this.ladle)
    this.ladle.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.3, 5).rotateZ(0.35), lam('#c5c9ce')), 0.1, 0.12, 0), at(new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 5, 0, 6.3, 0, 1.6), lam('#c5c9ce')), 0.05, -0.01, 0))
    this.steam.forEach((s) => this.pot.add(s))
    // the table: two places laid, facing the chairs on either side
    for (const sz of [-0.45, 0.45]) {
      this.meal.pancakes.add(at(plate(), 0, 0.006, sz), at(stack(3), 0, 0.012, sz))
      this.meal.soup.add(at(plate(), 0, 0.006, sz), at(bowl(), 0, 0.012, sz))
    }
    this.meal.soup.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 10).scale(1.5, 1, 1), lam('#c48a4a')), 0.22, 0.025, 0)) // a loaf of bread
    for (const [k, sz] of [[0, -0.45], [2, 0.45]]) { const g = at(new THREE.Group(), 0, 0, sz); g.add(this.mealSteam[k], this.mealSteam[k + 1]); this.table.add(g) } // steam over each place
    this.table.add(this.meal.pancakes, this.meal.soup)
    this.idle()
  }

  get busy() { return this.t >= 0 }
  get cooking() { return this.t >= 0 ? this.dish : null }
  /** start a dish (no-op while one is cooking) */
  start(dish: Dish, who: Who) { if (this.t >= 0) return false; this.t = 0; this.dish = dish; this.served = 0; void who; return true }

  private idle() {
    this.cake.visible = false; this.plated.forEach((s) => (s.visible = false)); this.veg.forEach((v) => (v.visible = false))
    this.broth.material.color.copy(BROTH); this.broth.visible = false; this.ladle.visible = false
    ;[...this.steam, ...this.pSteam].forEach((s) => (s.material.opacity = 0))
  }
  private puffs(list: THREE.Sprite[], k: number, y: number, rise: number, size: number) {
    list.forEach((p, i) => { const u = (this.clock * 0.6 + i / list.length) % 1; p.position.set(Math.sin(this.clock + i * 2) * 0.03, y + u * rise, Math.cos(this.clock * 0.8 + i) * 0.03); p.scale.setScalar(size * (0.5 + u)); p.material.opacity = Math.sin(u * Math.PI) * 0.5 * k })
  }

  update(dt: number) {
    this.clock += dt
    if (this.t >= 0) {
      const t = (this.t += dt)
      if (this.dish === 'pancakes') this.pancakes(t); else this.soup(t)
      if (t > COOK_T[this.dish]) { this.t = -1; this.idle(); this.served = SERVE_T; this.serial++ }
    }
    if (this.served > 0) this.served -= dt
    const on = this.served > 0
    this.meal.pancakes.visible = on && this.dish === 'pancakes'; this.meal.soup.visible = on && this.dish === 'soup'
    const warm = on ? Math.min(1, this.served / 60) : 0
    this.puffs(this.mealSteam.slice(0, 2), warm, 0.08, 0.16, 0.06); this.puffs(this.mealSteam.slice(2), warm, 0.08, 0.16, 0.06)
  }

  /** three pancakes, one after another: pour, bubble, flip, onto the plate */
  private pancakes(t: number) {
    const P = 4.2, i = Math.floor((t - 0.6) / P), u = t - 0.6 - i * P
    this.plated.forEach((s, k) => (s.visible = k === Math.min(2, i - 1) && i >= 1))
    if (t < 0.6 || i > 2) { this.cake.visible = false; if (i > 2) this.plated.forEach((s, k) => (s.visible = k === 2)); this.puffs(this.pSteam, 0, 0.03, 0.12, 0.05); return }
    const c = this.cake; c.visible = true
    const flip = ss(u, 2.4, 3.0), slide = ss(u, 3.6, 4.15)
    c.scale.set(0.3 + 0.7 * ss(u, 0, 0.8), 1, 0.3 + 0.7 * ss(u, 0, 0.8))
    c.material.color.copy(BATTER).lerp(GOLDEN, flip > 0.5 ? 0.6 + 0.4 * ss(u, 3, 3.6) : 0.25 * ss(u, 0.8, 2.4))
    c.position.set(this.PAN.x + (this.PLATE.x - this.PAN.x) * slide, 0.016 + Math.sin(Math.PI * flip) * 0.2 + Math.sin(Math.PI * slide) * 0.06 + slide * (0.012 + i * 0.015), this.PAN.z + (this.PLATE.z - this.PAN.z) * slide)
    c.rotation.x = Math.PI * flip
    this.pan.rotation.z = -0.12 * Math.sin(Math.PI * flip) // a little toss
    this.puffs(this.pSteam, ss(u, 0.6, 1.2) * (1 - slide), 0.03, 0.12, 0.05)
  }

  /** vegetables in, the broth turns golden, a slow stir, steam */
  private soup(t: number) {
    this.broth.visible = true; this.ladle.visible = t > 2.2
    this.broth.material.color.copy(BROTH).lerp(SOUP, ss(t, 1, 6))
    this.veg.forEach((v, i) => {
      const t0 = 0.2 + i * 0.2, f = ss(t, t0, t0 + 0.35), a = i * 2.4 + t * 1.6 * ss(t, 2.5, 3), r = 0.03 + (i % 3) * 0.025
      v.visible = t > t0
      v.position.set(Math.cos(a) * r * f, 0.15 + (1 - f) * 0.3 + Math.sin(this.clock * 3 + i) * 0.004 * f, Math.sin(a) * r * f); v.rotation.set(i, this.clock * 0.5 + i, 0)
    })
    this.ladle.rotation.y = t * 2.6; this.ladle.position.y = 0.15 + 0.12 * ss(t, 11, 12.5)
    this.puffs(this.steam, ss(t, 3, 5), 0.2, 0.3, 0.09)
  }
}
