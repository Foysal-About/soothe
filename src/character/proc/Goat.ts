import * as THREE from 'three'
import { goatIrisTex } from './materials'
import { DIM, J, LEGS, Puppy, fur, tuft, type PuppyConfig, type PuppyFrame } from './Puppy'
import { ellipsoid, limb, merge, place, rng, tintGeo } from './shapes'

/**
 * Clover, the pet goat kid. The same rig as the puppy (joint names, IK legs, ears, tail, lids), so `Puppy.apply` drives it, but a
 * goat's build and manners: a long tapered face with eyes on the sides and bar-shaped pupils, curved ridged horns, long sideways
 * ears, a beard and throat wattles, Boer-goat colours (white body, chestnut head and neck, a white blaze), slim legs on hooves.
 * It never sits like a dog or wiggles its rump: sniffing is grazing with a sideways chew, play is a four-hoofed hop (a pronk),
 * and the short tail stands up and flicks. Fixed seed, so both screens see the same goat.
 */
export const GOAT: PuppyConfig = {
  coat: '#fbf8f2', coatDeep: '#ece3d6', cream: '#fffdf9', ear: '#a85a32', nose: '#6b5350', iris: '#d39a2e', blush: '#ffb3b0', tongue: '#f592a2',
  size: 0.85, fluff: 0.5,
}
const GOAT_DIM: typeof DIM = { ...DIM, L1: 0.105, L2: 0.105, pawH: 0.03, stand: 0.25 }
const HOOF = '#4e3b31', HORN = '#9c8a72', HORN_TIP = '#e9dfcc', COLLAR = '#d9534f'
const clamp = THREE.MathUtils.clamp
const sm = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }

export class Goat extends Puppy {
  protected get D() { return GOAT_DIM }
  constructor(cfg: PuppyConfig = GOAT) {
    super(cfg)
    this.j.head.scale.setScalar(1.1) // a kid's head is big, but not a puppy's
  }

  /** a goat's manners on top of the shared animation */
  apply(f: PuppyFrame) {
    const graze = Math.max(f.down, f.scratch) * (1 - f.lie)
    // no dog sit (it stands, or folds its legs and lies), no panting, no hind-leg scratch, no play bow: sniffing is grazing
    super.apply({ ...f, sit: 0, pant: 0, scratch: 0, bow: 0, down: Math.max(f.down, f.scratch) })
    const j = this.j, t = f.t, hap = clamp(f.happy, 0, 1)
    j.pelvis.rotation.y = 0 // no rump wiggle
    // the head is carried high on a proud neck, except while grazing or lying
    j.neck.rotation.x -= 0.22 * (1 - graze) * (1 - f.lie)
    // the tail: a short upright flag, flicking fast when pleased
    j.tail1.rotation.set(0.7 + 0.35 * hap - 0.7 * f.lie, Math.sin(t * 24) * (0.12 + 0.3 * hap) * (1 - f.sleep), 0)
    j.tail2.rotation.set(0, 0, 0); j.tail3.rotation.set(0, 0, 0)
    // grazing: muzzle down, lips working side to side
    if (graze > 0.3) { j.jaw.rotation.y = Math.sin(t * 7) * 0.12 * graze; j.jaw.rotation.x = Math.max(j.jaw.rotation.x, (0.05 + 0.04 * Math.sin(t * 7)) * graze) } else j.jaw.rotation.y = 0
    // play: a kid's pronk, all four hooves off the ground at once, the body rocking as it bounces
    const b = f.bow, hop = Math.max(0, Math.sin(t * 8))
    this.root.position.y = b * hop * 0.1
    j.body.rotation.x += b * Math.cos(t * 8) * 0.12
    this.root.updateMatrixWorld(true)
  }

  protected build() {
    const c = this.cfg, m = this.m, r = rng(11), D = this.D, HEAD = c.ear
    const gold = new THREE.MeshStandardMaterial({ color: '#e8b84a', metalness: 0.6, roughness: 0.3 }); Object.assign(m, { gold })
    m.eye.map = m.eye.emissiveMap = goatIrisTex(c.iris); m.lid.color.set(HEAD)
    const body = J(this.root, 'body', 0, D.stand, 0)
    const pelvis = J(body, 'pelvis', 0, 0, -0.112), chest = J(body, 'chest', 0, 0, 0.112)
    const neck = J(chest, 'neck', 0, 0.07, 0.078), head = J(neck, 'head', 0, 0.066, 0.03)
    Object.assign(this.j, { body, pelvis, chest, neck, head })

    // ---- torso: a long barrel with a straight back, short smooth white coat
    this.mesh(body, [fur(ellipsoid(0.078, 0.082, 0.17, 22), c.coat, c.cream, 0.3, 0.7)])
    this.mesh(pelvis, [fur(ellipsoid(0.085, 0.083, 0.094, 22), c.coat, c.coatDeep, 0.15, 0.5)]); this.mesh(chest, [fur(ellipsoid(0.083, 0.088, 0.094, 22), c.coat, c.coatDeep, 0.2, 0.55)])
    // neck: chestnut like the head, the red collar and a gold bell, and two wattles hanging at the throat
    const nk = ellipsoid(0.042, 0.075, 0.045, 16); place(nk, 0, 0.012, -0.004, 0.45)
    const collar = new THREE.TorusGeometry(0.047, 0.008, 8, 26); place(collar, 0, -0.012, 0, Math.PI / 2 + 0.45)
    const wat = [-1, 1].map((s) => { const w = ellipsoid(0.0075, 0.016, 0.0075, 8); w.translate(0, -0.012, 0); place(w, s * 0.011, 0.045, 0.05, 0.25); return fur(w, c.coat, HEAD, 0, 1) })
    this.mesh(neck, [fur(nk, HEAD, c.coat, 0.15, 0.45), fur(collar, COLLAR, COLLAR, 0, 1), ...wat])
    const bell = new THREE.Mesh(new THREE.SphereGeometry(0.014, 14, 10), gold); bell.position.set(0, -0.05, 0.044); bell.castShadow = true; neck.add(bell)

    // ---- tail: a short white flag (posed upright in apply)
    const tl = J(pelvis, 'tail1', 0, 0.06, -0.085), t2 = J(tl, 'tail2', 0, 0, -0.04), t3 = J(t2, 'tail3', 0, 0, -0.02)
    Object.assign(this.j, { tail1: tl, tail2: t2, tail3: t3 })
    const tg = ellipsoid(0.014, 0.012, 0.032, 12); tg.translate(0, 0, -0.026)
    this.mesh(tl, [fur(tg, c.cream, c.coat, 0, 1), tuft(new THREE.Vector3(0, 0, -0.05), new THREE.Vector3(0, 0.2, -1), 0.028, 0.01, c.coat, c.cream)])

    // ---- head: a long face tapering to the muzzle (the round puppy skull is what read as a dog), chestnut with a white blaze
    const C = new THREE.Vector3(0, 0.034, 0.02)
    const skull = ellipsoid(1, 1, 1, 30), p = skull.attributes.position, v = new THREE.Vector3()
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const k = 1 - 0.2 * Math.max(0, v.z); p.setXYZ(i, v.x * 0.066 * k, v.y * 0.07, v.z * 0.084) }
    skull.computeVertexNormals(); place(skull, C.x, C.y, C.z)
    const muz = ellipsoid(0.035, 0.036, 0.074, 20); place(muz, 0, C.y - 0.03, C.z + 0.086, 0.2)
    // the blaze: white down the middle of the face, widening onto the nose; painted per vertex in head space
    const ch = new THREE.Color(HEAD), wh = new THREE.Color(c.coat), out = new THREE.Color()
    const blaze = (g: THREE.BufferGeometry) => tintGeo(g, (x, y, z) => {
      const front = sm(C.z + 0.0, C.z + 0.05, z), wid = 0.011 + 0.014 * sm(C.z + 0.08, C.z + 0.15, z), lower = sm(C.y - 0.045, C.y - 0.06, y) * sm(C.z + 0.06, C.z + 0.12, z)
      return out.copy(ch).lerp(wh, Math.max(front * (1 - sm(wid, wid + 0.008, Math.abs(x))) * sm(C.y - 0.07, C.y - 0.02, y), lower)).multiplyScalar(0.97 + 0.04 * Math.sin(x * 83 + y * 61 + z * 71))
    })
    const hd = [blaze(skull), blaze(muz)]
    // horns: curved back and up, a string of beads that narrows to the tip (ridged, like a real kid's)
    for (const s of [-1, 1]) for (let i = 0; i < 7; i++) {
      const u = i / 6, a = u * 1.5, rr = 0.012 * (1 - 0.65 * u) + 0.0025
      const b = ellipsoid(rr, rr * 1.15, rr, 10); place(b, s * (0.026 + 0.012 * u), C.y + 0.06 + 0.036 * Math.sin(a), C.z - 0.012 - 0.036 * (1 - Math.cos(a)))
      const col = new THREE.Color(HORN).lerp(new THREE.Color(HORN_TIP), u).multiplyScalar(i % 2 ? 0.92 : 1)
      hd.push(tintGeo(b, () => col))
    }
    // a little chestnut forelock between the horns
    for (let i = 0; i < 3; i++) hd.push(tuft(new THREE.Vector3((i - 1) * 0.01, C.y + 0.064, C.z + 0.02), new THREE.Vector3((i - 1) * 0.4, 0.6, 1), 0.022 + r() * 0.006, 0.01, HEAD, '#c27a4e'))
    this.mesh(head, hd, m.fur)
    // the nose: a soft dark pad at the tip with two nostril slits
    const tipY = C.y - 0.044, tipZ = C.z + 0.157
    const nose = new THREE.Mesh(ellipsoid(0.02, 0.013, 0.009, 12), m.nose); nose.position.set(0, tipY + 0.006, tipZ - 0.004); nose.rotation.x = 0.3; head.add(nose)
    for (const s of [-1, 1]) { const n = new THREE.Mesh(ellipsoid(0.0045, 0.0025, 0.003, 6), m.mouthIn); n.position.set(s * 0.008, tipY + 0.006, tipZ + 0.004); n.rotation.z = s * 0.5; head.add(n) }
    // eyes on the sides of the head, turned outward, under the same lids as the puppy; golden with a bar pupil (the material's map)
    const er = 0.028
    for (const s of [-1, 1]) {
      const side = J(head, 'eyeSide', s * 0.054, C.y + 0.014, C.z + 0.036); side.rotation.y = s * 0.6
      const g = J(side, 'eye')
      const ball = new THREE.Mesh(new THREE.SphereGeometry(er, 20, 14), m.eye); ball.rotation.y = -Math.PI / 2; g.add(ball)
      const up = new THREE.Mesh(new THREE.SphereGeometry(er * 1.07, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), m.lid)
      const dn = new THREE.Mesh(new THREE.SphereGeometry(er * 1.07, 18, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), m.lid)
      const hold = J(side, 'lids'); hold.add(up, dn)
      const lash = new THREE.Mesh(new THREE.TorusGeometry(er * 1.075, 0.0022, 6, 22, Math.PI), m.brow); lash.rotation.x = Math.PI / 2; up.add(lash)
      this.eyes.push(g); this.lidUp.push(up); this.lidDn.push(dn)
      const bl = new THREE.Mesh(new THREE.PlaneGeometry(0.04, 0.026), m.blush); bl.position.set(s * 0.05, C.y - 0.026, C.z + 0.07); bl.rotation.y = s * 0.6; head.add(bl); this.blushQ.push(bl)
    }
    // mouth: a small smile under the nose; the jaw carries the beard and works side to side when grazing
    this.smile = new THREE.Mesh(new THREE.TorusGeometry(0.009, 0.002, 6, 16, Math.PI), m.lip); this.smile.position.set(0, tipY - 0.016, tipZ - 0.006); this.smile.rotation.z = Math.PI; head.add(this.smile)
    const jaw = J(head, 'jaw', 0, C.y - 0.06, C.z + 0.05); this.j.jaw = jaw // hinged under the cheek; its tip ends just behind the nose
    const jg = ellipsoid(0.025, 0.011, 0.05, 12); place(jg, 0, -0.002, 0.045)
    const beard = [0, -1, 1].map((k) => tuft(new THREE.Vector3(k * 0.006, -0.01, 0.075 - Math.abs(k) * 0.006), new THREE.Vector3(k * 0.15, -1, -0.35), 0.07 - Math.abs(k) * 0.015, 0.012, c.coat, c.coatDeep))
    this.mesh(jaw, [fur(jg, HEAD, c.coat, 0, 1), ...beard], m.fur)
    this.mouthIn = new THREE.Mesh(ellipsoid(0.022, 0.009, 0.04, 12), m.mouthIn); this.mouthIn.position.set(0, 0.002, 0.07); this.mouthIn.visible = false; jaw.add(this.mouthIn)
    this.tongue = new THREE.Mesh(ellipsoid(0.013, 0.005, 0.025, 10), m.tongue); this.tongue.position.set(0, 0.004, 0.08); this.tongue.visible = false; jaw.add(this.tongue)
    this.mouth.position.set(0, tipY - 0.01, tipZ - 0.01); head.add(this.mouth)

    // ---- ears: long chestnut leaves held out sideways, drooping a little, pink inside
    for (const s of [1, -1]) {
      const e = J(head, s > 0 ? 'earL' : 'earR', s * 0.062, C.y + 0.034, C.z - 0.03)
      const flap = ellipsoid(0.02, 0.06, 0.01, 14); flap.translate(0, -0.055, 0); flap.rotateZ(s * 0.9)
      const inner = ellipsoid(0.012, 0.044, 0.004, 10); inner.translate(0, -0.055, 0.008); inner.rotateZ(s * 0.9)
      this.mesh(e, [fur(flap, HEAD, HEAD, 0, 1), fur(inner, '#f2aaa6', '#f2aaa6')], m.fur); this.j[s > 0 ? 'earL' : 'earR'] = e
    }

    // ---- legs: slim and long with knobbly knees, white socks above split dark hooves
    for (const l of LEGS) {
      const up = J(this.root, l.k + '_up', l.x, D.stand - 0.03, l.z), low = J(up, l.k + '_low', 0, -D.L1, 0), paw = J(low, l.k + '_paw', 0, -D.L2, 0)
      Object.assign(this.j, { [l.k + '_up']: up, [l.k + '_low']: low, [l.k + '_paw']: paw })
      const th = l.front ? ellipsoid(0.028, 0.068, 0.034, 12) : ellipsoid(0.038, 0.074, 0.048, 14); th.translate(0, l.front ? -0.04 : -0.032, l.front ? 0 : -0.006)
      this.mesh(up, [fur(th, c.coat, c.coat, 0, 1)])
      const lw = limb(D.L2 - 0.012, 0.016, 0.013, 10); lw.translate(0, 0.006, 0)
      const knee = ellipsoid(0.02, 0.019, 0.02, 10); place(knee, 0, 0.002, 0)
      this.mesh(low, [merge([fur(lw, c.coat, c.coat, 0, 1), fur(knee, c.coat, c.coat, 0, 1)])])
      const sock = ellipsoid(0.02, 0.012, 0.021, 12); place(sock, 0, 0.01, 0.004)
      const hoof = [fur(sock, c.cream, c.cream, 0, 1)]
      for (const tx of [-0.0095, 0.0095]) { const h = ellipsoid(0.011, 0.017, 0.021, 10); place(h, tx, -0.01, 0.006); hoof.push(fur(h, HOOF, HOOF, 0, 1)) }
      this.mesh(paw, hoof)
    }
    this.root.updateMatrixWorld(true)
  }
}
