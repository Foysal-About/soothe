import * as THREE from 'three'
import { DIM, J, LEGS, Puppy, fur, tuft, type PuppyConfig } from './Puppy'
import { ellipsoid, limb, merge, place, rng } from './shapes'

/**
 * Clover, the pet goat kid. Same design system and the same rig as the puppy (joint names, poses, gait, ears, tail, lids), so
 * `Puppy.apply` animates it unchanged; only the shapes differ: longer legs with little hooves, horn nubs, sideways ears, a
 * chin beard, a short flag of a tail and a red collar with a bell. Fixed seed, so both screens see the same goat.
 */
export const GOAT: PuppyConfig = {
  coat: '#fbf7f0', coatDeep: '#e9dece', cream: '#fffdf9', ear: '#d6a27a', nose: '#e3a5a2', iris: '#7a5530', blush: '#ffb3b0', tongue: '#f592a2',
  size: 0.85, fluff: 0.5,
}
const GOAT_DIM: typeof DIM = { ...DIM, L1: 0.105, L2: 0.105, pawH: 0.03, stand: 0.25 }
const HOOF = '#5b4639', HORN = '#d8c3a0', HORN_TIP = '#f1e6d2', COLLAR = '#d9534f'

export class Goat extends Puppy {
  protected get D() { return GOAT_DIM }
  constructor(cfg: PuppyConfig = GOAT) { super(cfg) }

  protected build() {
    const c = this.cfg, m = this.m, r = rng(11), D = this.D
    const gold = new THREE.MeshStandardMaterial({ color: '#e8b84a', metalness: 0.6, roughness: 0.3 }); Object.assign(m, { gold })
    const body = J(this.root, 'body', 0, D.stand, 0)
    const pelvis = J(body, 'pelvis', 0, 0, -0.112), chest = J(body, 'chest', 0, 0, 0.112)
    const neck = J(chest, 'neck', 0, 0.06, 0.08), head = J(neck, 'head', 0, 0.055, 0.035)
    Object.assign(this.j, { body, pelvis, chest, neck, head })

    // ---- torso: a short smooth coat, white with a creamy belly; a few soft tufts so it never looks like plastic
    this.mesh(body, [fur(ellipsoid(0.082, 0.084, 0.16, 22), c.coat, c.cream, 0.3, 0.7)])
    const rump = [fur(ellipsoid(0.09, 0.088, 0.098, 22), c.coat, c.coatDeep, 0.15, 0.5)], chestG = [fur(ellipsoid(0.086, 0.092, 0.096, 22), c.coat, c.coatDeep, 0.2, 0.55)]
    for (let i = 0; i < 40; i++) {
      const u = r() * Math.PI * 2, v = 0.2 + r() * 0.9, nx = Math.sin(v) * Math.cos(u) * 0.95, ny = Math.cos(v), nz = Math.sin(v) * Math.sin(u)
      ;(i % 2 ? rump : chestG).push(tuft(new THREE.Vector3(nx * 0.085, ny * 0.087, nz * 0.09), new THREE.Vector3(nx * 0.3, ny * 0.3, nz * 0.3 - 0.8), 0.026 + r() * 0.01, 0.009, c.coat, c.coatDeep))
    }
    this.mesh(pelvis, rump); this.mesh(chest, chestG)
    // a visible neck, the red collar round it and a little gold bell at the front
    const nk = ellipsoid(0.046, 0.068, 0.048, 16); place(nk, 0, 0.0, -0.005, 0.5)
    const collar = new THREE.TorusGeometry(0.05, 0.009, 8, 26); place(collar, 0, -0.004, 0, Math.PI / 2 + 0.5)
    this.mesh(neck, [fur(nk, c.coat, c.coat, 0, 1), fur(collar, COLLAR, COLLAR, 0, 1)])
    const bell = new THREE.Mesh(new THREE.SphereGeometry(0.015, 14, 10), gold); bell.position.set(0, -0.045, 0.048); bell.castShadow = true; neck.add(bell)

    // ---- tail: a short white flag pointing back and up (it flicks with the wag)
    const tl = J(pelvis, 'tail1', 0, 0.06, -0.085), t2 = J(tl, 'tail2', 0, 0, -0.04), t3 = J(t2, 'tail3', 0, 0, -0.02)
    Object.assign(this.j, { tail1: tl, tail2: t2, tail3: t3 })
    const tg = ellipsoid(0.017, 0.015, 0.034, 12); tg.translate(0, 0, -0.028); tg.rotateX(0.6)
    this.mesh(tl, [fur(tg, c.cream, c.coat, 0, 1), tuft(new THREE.Vector3(0, 0.03, -0.045), new THREE.Vector3(0, 0.8, -0.6), 0.03, 0.011, c.coat, c.cream)])

    // ---- head: a round skull with a caramel crown, a longer soft muzzle, a pink nose, horn nubs and a forelock
    const C = new THREE.Vector3(0, 0.034, 0.03)
    const skull = ellipsoid(0.085, 0.08, 0.086, 30); place(skull, C.x, C.y, C.z)
    const hd = [fur(skull, c.ear, c.coat, 0.78, 0.98)]
    const muz = ellipsoid(0.042, 0.036, 0.056, 18); place(muz, 0, C.y - 0.03, C.z + 0.072); hd.push(fur(muz, c.cream, c.cream))
    for (const s of [-1, 1]) {
      const ch = ellipsoid(0.036, 0.032, 0.036, 12); place(ch, s * 0.058, C.y - 0.032, C.z + 0.035); hd.push(fur(ch, c.cream, c.cream))
      const horn = new THREE.ConeGeometry(0.015, 0.046, 12); horn.translate(0, 0.023, 0); place(horn, s * 0.034, C.y + 0.066, C.z - 0.002, -0.4, 0, -s * 0.2)
      hd.push(fur(horn, HORN_TIP, HORN, 0, 1))
    }
    for (let i = 0; i < 5; i++) hd.push(tuft(new THREE.Vector3((i - 2) * 0.01, C.y + 0.074, C.z + 0.022), new THREE.Vector3((i - 2) * 0.2, 0.7, 0.7), 0.03 + r() * 0.01, 0.011, c.coat, c.cream))
    this.mesh(head, hd, m.fur)
    const nose = new THREE.Mesh(ellipsoid(0.017, 0.012, 0.01, 12), m.nose); nose.position.set(0, C.y - 0.02, C.z + 0.124); head.add(nose)
    // eyes, lids, brows and blush: the same parts as the puppy, set a little wider for a goat's face
    const er = 0.032, ey = C.y + 0.002, ez = C.z + 0.056
    for (const s of [-1, 1]) {
      const g = J(head, 'eye', s * 0.054, ey, ez)
      const ball = new THREE.Mesh(new THREE.SphereGeometry(er, 20, 14), m.eye); ball.rotation.y = -Math.PI / 2; g.add(ball)
      const up = new THREE.Mesh(new THREE.SphereGeometry(er * 1.06, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), m.lid)
      const dn = new THREE.Mesh(new THREE.SphereGeometry(er * 1.06, 18, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), m.lid)
      const hold = J(head, 'lids', s * 0.054, ey, ez); hold.add(up, dn)
      const lash = new THREE.Mesh(new THREE.TorusGeometry(er * 1.065, 0.0026, 6, 22, Math.PI), m.brow); lash.rotation.x = Math.PI / 2; up.add(lash)
      this.eyes.push(g); this.lidUp.push(up); this.lidDn.push(dn)
      const br = new THREE.Mesh(ellipsoid(0.011, 0.007, 0.007, 8), m.brow); br.position.set(s * 0.05, C.y + 0.05, C.z + 0.068); br.userData.y = br.position.y; head.add(br); this.brows.push(br)
      const bl = new THREE.Mesh(new THREE.PlaneGeometry(0.055, 0.036), m.blush); bl.position.set(s * 0.07, C.y - 0.03, C.z + 0.05); bl.rotation.y = s * 0.7; head.add(bl); this.blushQ.push(bl)
    }
    // mouth: a small smile under the nose; the jaw (with the chin beard) drops for a bleat
    this.smile = new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.0022, 6, 16, Math.PI), m.lip); this.smile.position.set(0, C.y - 0.046, C.z + 0.124); this.smile.rotation.z = Math.PI; head.add(this.smile)
    const jaw = J(head, 'jaw', 0, C.y - 0.056, C.z + 0.035); this.j.jaw = jaw
    const jg = ellipsoid(0.028, 0.012, 0.05, 12); place(jg, 0, -0.004, 0.058)
    this.mesh(jaw, [fur(jg, c.cream, c.cream), tuft(new THREE.Vector3(0, -0.01, 0.07), new THREE.Vector3(0, -1, -0.3), 0.05, 0.013, c.coat, c.cream)], m.fur)
    this.mouthIn = new THREE.Mesh(ellipsoid(0.026, 0.011, 0.04, 12), m.mouthIn); this.mouthIn.position.set(0, 0.001, 0.07); this.mouthIn.visible = false; jaw.add(this.mouthIn)
    this.tongue = new THREE.Mesh(ellipsoid(0.015, 0.006, 0.028, 10), m.tongue); this.tongue.position.set(0, 0.004, 0.08); this.tongue.visible = false; jaw.add(this.tongue)
    this.mouth.position.set(0, C.y - 0.045, C.z + 0.11); head.add(this.mouth)

    // ---- ears: long caramel flaps that stick out sideways and droop a little, pink inside
    for (const s of [1, -1]) {
      const e = J(head, s > 0 ? 'earL' : 'earR', s * 0.07, C.y + 0.036, C.z - 0.012)
      const flap = ellipsoid(0.022, 0.056, 0.012, 14); flap.translate(0, -0.05, 0); flap.rotateZ(s * 0.65)
      const inner = ellipsoid(0.013, 0.04, 0.004, 10); inner.translate(0, -0.05, 0.009); inner.rotateZ(s * 0.65)
      this.mesh(e, [fur(flap, c.ear, c.ear, 0, 1), fur(inner, '#f7b3b0', '#f7b3b0')], m.fur); this.j[s > 0 ? 'earL' : 'earR'] = e
    }

    // ---- legs: slim and long, white socks above split dark hooves
    for (const l of LEGS) {
      const up = J(this.root, l.k + '_up', l.x, D.stand - 0.03, l.z), low = J(up, l.k + '_low', 0, -D.L1, 0), paw = J(low, l.k + '_paw', 0, -D.L2, 0)
      Object.assign(this.j, { [l.k + '_up']: up, [l.k + '_low']: low, [l.k + '_paw']: paw })
      const th = l.front ? ellipsoid(0.03, 0.068, 0.036, 12) : ellipsoid(0.04, 0.074, 0.05, 14); th.translate(0, l.front ? -0.04 : -0.032, l.front ? 0 : -0.006)
      this.mesh(up, [fur(th, c.coat, c.coat, 0, 1)])
      const lw = limb(D.L2 - 0.012, 0.017, 0.014, 10); lw.translate(0, 0.006, 0)
      const knee = ellipsoid(0.02, 0.018, 0.02, 10); place(knee, 0, 0.002, 0)
      this.mesh(low, [merge([fur(lw, c.coat, c.coat, 0, 1), fur(knee, c.coat, c.coat, 0, 1)])])
      const sock = ellipsoid(0.021, 0.013, 0.022, 12); place(sock, 0, 0.01, 0.004)
      const hoof = [fur(sock, c.cream, c.cream, 0, 1)]
      for (const tx of [-0.0095, 0.0095]) { const h = ellipsoid(0.0115, 0.017, 0.021, 10); place(h, tx, -0.01, 0.006); hoof.push(fur(h, HOOF, HOOF, 0, 1)) }
      this.mesh(paw, hoof)
    }
    this.root.updateMatrixWorld(true)
  }
}
