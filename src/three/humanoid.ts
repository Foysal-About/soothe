import * as THREE from 'three'
import type { AvatarFrame } from './avatar'

export type Role = 'bf' | 'gf'
export interface Look {
  hair: string; top: string; bottom: string
  skin: string; hairColor: string; topColor: string; bottomColor: string; shoeColor: string
}
export interface Rig { root: THREE.Group; headWorld: THREE.Vector3; height: number; apply(f: AvatarFrame): void }

export const STYLES: Record<Role, { hair: string[]; top: string[]; bottom: string[] }> = {
  bf: { hair: ['short', 'quiff', 'curly', 'messy'], top: ['tee', 'sweater', 'hoodie'], bottom: ['jeans', 'shorts'] },
  gf: { hair: ['long', 'ponytail', 'bob', 'bun'], top: ['tee', 'sweater', 'hoodie'], bottom: ['skirt', 'jeans', 'shorts'] },
}
export const PALETTE = {
  skin: ['#f6d3b8', '#ecb994', '#d79a73', '#b87650', '#8c5638', '#64402b'],
  hair: ['#2b1d16', '#5a3a26', '#9a6a3a', '#d8b06a', '#b5482f', '#cfd4dc', '#e58fb0', '#6b7fd6'],
  top: ['#a9d3e8', '#f2b8c6', '#f6e3a1', '#b9d9a8', '#d9c3ef', '#f4f0e6', '#e8967a', '#5f7f9e'],
  bottom: ['#4a5d78', '#2f3b4a', '#c9b79a', '#8a6f5a', '#e7e1d6', '#7c9a86', '#b98a9a'],
  shoe: ['#fbf6ea', '#6b4a38', '#2f2f38', '#e6a1a8'],
}
export const defaultLook = (role: Role): Look => role === 'bf'
  ? { hair: 'quiff', top: 'sweater', bottom: 'jeans', skin: PALETTE.skin[1], hairColor: PALETTE.hair[1], topColor: PALETTE.top[0], bottomColor: PALETTE.bottom[0], shoeColor: PALETTE.shoe[0] }
  : { hair: 'long', top: 'hoodie', bottom: 'skirt', skin: PALETTE.skin[0], hairColor: PALETTE.hair[2], topColor: PALETTE.top[1], bottomColor: PALETTE.bottom[4], shoeColor: PALETTE.shoe[3] }

const U = 0.0198, L1 = 20, L2 = 20, rad = Math.PI / 180
const toon = (() => {
  const d = new Uint8Array([175, 175, 175, 255, 215, 215, 215, 255, 240, 240, 240, 255, 255, 255, 255, 255])
  const t = new THREE.DataTexture(d, 4, 1, THREE.RGBAFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true
  return t
})()
const mat = (c: string) => new THREE.MeshToonMaterial({ color: c, gradientMap: toon })
const ell = (rx: number, ry: number, rz: number, m: THREE.Material, seg = 20) => {
  const g = new THREE.Mesh(new THREE.SphereGeometry(1, seg, Math.round(seg * 0.75)), m); g.scale.set(rx, ry, rz); return g
}
const cap = (r: number, len: number, m: THREE.Material) => new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 12), m)
const outline = (mesh: THREE.Mesh, color: string, k = 1.06) => {
  const o = new THREE.Mesh(mesh.geometry, new THREE.MeshBasicMaterial({ color, side: THREE.BackSide }))
  o.scale.setScalar(k); mesh.add(o)
}
const shade = (hex: string, k: number) => '#' + new THREE.Color(hex).multiplyScalar(k).getHexString()

export class Humanoid implements Rig {
  root = new THREE.Group()
  headWorld = new THREE.Vector3()
  height: number
  private body = new THREE.Group(); private torso = new THREE.Group(); private head = new THREE.Group()
  private legs: { hip: THREE.Group; knee: THREE.Group; foot: THREE.Mesh }[] = []
  private arms: { sh: THREE.Group; el: THREE.Group }[] = []
  private eyes: THREE.Mesh[] = []; private cheeks: THREE.Mesh[] = []; private brows: THREE.Mesh[] = []
  private mouth: THREE.Mesh; private mouthO: THREE.Mesh
  private sway = new THREE.Group() // hair that follows motion
  private skirt: THREE.Mesh[] = []
  private swayBase = 0

  constructor(role: Role, look: Look) {
    const gf = role === 'gf'
    const SKIN = mat(look.skin), HAIR = mat(look.hairColor), TOP = mat(look.topColor), BOT = mat(look.bottomColor), SHOE = mat(look.shoeColor)
    const INK = mat('#2e2a3a'), PINK = mat('#f08a94'), SOLE = mat('#f3eee2')
    const line = shade(look.skin, 0.55), hairLine = shade(look.hairColor, 0.5)
    const sw = gf ? 0.165 : 0.2 // shoulder half-width
    this.height = gf ? 1.66 : 1.78
    this.root.add(this.body)

    // ---- legs
    const longLeg = look.bottom === 'jeans', skirt = look.bottom === 'skirt'
    for (const s of [-1, 1]) {
      const hip = new THREE.Group(); hip.position.set(s * (gf ? 0.085 : 0.095), 0, 0)
      const thigh = cap(gf ? 0.078 : 0.088, L1 * U - 0.17, longLeg || look.bottom === 'shorts' ? BOT : SKIN); thigh.position.y = -(L1 * U) / 2
      const knee = new THREE.Group(); knee.position.y = -L1 * U
      const shin = cap(gf ? 0.062 : 0.072, L2 * U - 0.14, longLeg ? BOT : SKIN); shin.position.y = -(L2 * U) / 2
      const foot = ell(0.075, 0.055, 0.14, SHOE, 14); foot.position.set(0, -L2 * U + 0.01, 0.05)
      const sole = ell(0.078, 0.02, 0.145, SOLE, 12); sole.position.set(0, -0.045, 0)
      foot.add(sole)
      if (look.bottom === 'shorts') { const hem = cap(gf ? 0.086 : 0.098, 0.05, BOT); hem.position.y = -0.17; thigh.add(hem) }
      if (skirt) { // pleated flare that follows each thigh
        const fl = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.19, 0.3, 14, 1, true), new THREE.MeshToonMaterial({ color: look.bottomColor, gradientMap: toon, side: THREE.DoubleSide }))
        fl.position.y = -0.1; thigh.add(fl); this.skirt.push(fl)
      }
      knee.add(shin, foot); hip.add(thigh, knee); this.body.add(hip)
      this.legs.push({ hip, knee, foot })
    }

    // ---- pelvis + torso
    const pelvis = ell(gf ? 0.17 : 0.18, 0.12, 0.13, look.bottom === 'skirt' ? BOT : BOT, 18); pelvis.position.y = 0.04; this.body.add(pelvis)
    this.body.add(this.torso)
    const chest = new THREE.Mesh(new THREE.CapsuleGeometry(gf ? 0.15 : 0.18, 0.2, 6, 16), TOP); chest.scale.set(1, 1, 0.72); chest.position.y = 0.27; outline(chest, shade(look.topColor, 0.55), 1.05)
    const waist = ell(gf ? 0.135 : 0.165, 0.16, 0.1, TOP, 16); waist.position.y = 0.12
    const shoulders = ell(sw + 0.035, 0.07, 0.115, TOP, 16); shoulders.position.y = 0.46
    this.torso.add(chest, waist, shoulders)
    if (look.top === 'hoodie') {
      const hood = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.04, 8, 18), TOP); hood.rotation.x = Math.PI / 2.4; hood.position.set(0, 0.52, -0.07); this.torso.add(hood)
      const pocket = ell(0.11, 0.05, 0.03, mat(shade(look.topColor, 0.92)), 10); pocket.position.set(0, 0.16, 0.115); this.torso.add(pocket)
    } else if (look.top === 'sweater') {
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.03, 8, 16), mat(shade(look.topColor, 1.06))); collar.rotation.x = Math.PI / 2; collar.position.y = 0.53; this.torso.add(collar)
      const hem = new THREE.Mesh(new THREE.TorusGeometry(gf ? 0.135 : 0.162, 0.022, 6, 20), mat(shade(look.topColor, 0.9))); hem.rotation.x = Math.PI / 2; hem.scale.set(1, 0.72, 1); hem.position.y = 0.03; this.torso.add(hem)
    } else {
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.016, 6, 16, Math.PI * 1.5), mat(shade(look.topColor, 0.85))); collar.rotation.set(Math.PI / 2, 0, Math.PI * 0.75); collar.position.y = 0.532; this.torso.add(collar)
    }
    const neck = cap(0.052, 0.07, SKIN); neck.position.y = 0.57; this.torso.add(neck)

    // ---- head
    this.head.position.y = 0.63; this.head.scale.setScalar(1.14)
    const skull = ell(gf ? 0.135 : 0.14, 0.155, 0.14, SKIN, 28); skull.position.y = 0.1; outline(skull, line, 1.045)
    const jaw = ell(gf ? 0.1 : 0.112, 0.09, 0.105, SKIN, 18); jaw.position.set(0, 0.03, 0.02)
    const nose = ell(0.017, 0.02, 0.02, mat(shade(look.skin, 0.95)), 8); nose.position.set(0, 0.075, 0.138)
    for (const s of [-1, 1]) {
      const ear = ell(0.028, 0.04, 0.02, SKIN, 8); ear.position.set(s * 0.14, 0.09, 0); this.head.add(ear)
      const eye = ell(0.03, 0.04, 0.02, INK, 14); eye.position.set(s * 0.056, 0.095, 0.128)
      const hi = ell(0.011, 0.011, 0.008, new THREE.MeshBasicMaterial({ color: '#ffffff' }), 8); hi.position.set(0.01, 0.014, 0.016); eye.add(hi)
      const brow = cap(0.008, gf ? 0.04 : 0.05, mat(shade(look.hairColor, 0.85))); brow.rotation.z = Math.PI / 2 + s * (gf ? 0.12 : 0.05); brow.position.set(s * 0.058, 0.142, 0.13)
      const ch = ell(0.03, 0.018, 0.01, PINK, 10); ch.position.set(s * 0.09, 0.055, 0.12); ch.rotation.y = s * 0.55
      this.head.add(eye, brow, ch); this.eyes.push(eye); this.brows.push(brow); this.cheeks.push(ch)
      if (gf) { const lash = cap(0.005, 0.03, INK); lash.rotation.z = Math.PI / 2 - s * 0.5; lash.position.set(s * 0.082, 0.118, 0.126); this.head.add(lash) }
    }
    this.mouth = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.006, 6, 16, Math.PI), INK); this.mouth.position.set(0, 0.04, 0.14); this.mouth.rotation.z = Math.PI
    this.mouthO = ell(0.022, 0.03, 0.01, new THREE.MeshBasicMaterial({ color: '#7a3a3f' }), 10); this.mouthO.position.set(0, 0.025, 0.138)
    this.head.add(skull, jaw, nose, this.mouth, this.mouthO)
    this.buildHair(look, HAIR, hairLine)
    this.torso.add(this.head)

    // ---- arms (sleeves follow the top style)
    for (const s of [-1, 1]) {
      const sh = new THREE.Group(); sh.position.set(s * sw, 0.46, 0)
      const longSleeve = look.top !== 'tee'
      const up = cap(gf ? 0.052 : 0.062, 0.16, longSleeve ? TOP : TOP); up.position.y = -0.14
      const el = new THREE.Group(); el.position.y = -0.3
      const fore = cap(gf ? 0.045 : 0.052, 0.17, longSleeve ? TOP : SKIN); fore.position.y = -0.14
      const hand = ell(0.05, 0.062, 0.042, SKIN, 12); hand.position.y = -0.3
      if (longSleeve) { const cuff = cap(gf ? 0.049 : 0.056, 0.02, mat(shade(look.topColor, 0.9))); cuff.position.y = -0.235; el.add(cuff) }
      el.add(fore, hand); sh.add(up, el); this.torso.add(sh); this.arms.push({ sh, el })
    }
    this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true } })
    this.root.scale.setScalar(gf ? 0.94 : 1)
  }

  private buildHair(look: Look, HAIR: THREE.Material, hairLine: string) {
    const H = this.head, r = 0.152
    const shell = (ph0: number, ph1: number, th1: number, k = 1, y = 0.1) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r * k, 28, 16, ph0, ph1, 0, th1), new THREE.MeshToonMaterial({ color: look.hairColor, gradientMap: toon, side: THREE.DoubleSide }))
      m.scale.set(1, 1.04, 1); m.position.y = y; return m
    }
    const front = Math.PI / 2 // sphere phi that faces +Z
    const open = (w: number) => [front + w, Math.PI * 2 - 2 * w] as const // cover back + sides, leave a face opening
    const add = (...m: THREE.Object3D[]) => { for (const o of m) { o.traverse((c) => { if ((c as THREE.Mesh).isMesh) c.castShadow = true }); H.add(o) } }
    const fringe = (w = 0.18) => { const f = ell(0.155, 0.05, 0.075, HAIR, 16); f.position.set(0, 0.235, 0.085); f.rotation.x = 0.35; f.scale.x *= 1 + w; return f }
    switch (look.hair) {
      case 'short': add(shell(0, Math.PI * 2, Math.PI * 0.56, 1.02), fringe(0)); break
      case 'quiff': {
        const q = ell(0.12, 0.07, 0.11, HAIR, 16); q.position.set(0, 0.275, 0.07); q.rotation.x = -0.35
        add(shell(0, Math.PI * 2, Math.PI * 0.55, 1.02), q); break
      }
      case 'curly': {
        add(shell(0, Math.PI * 2, Math.PI * 0.5, 1.0))
        for (let i = 0; i < 22; i++) {
          const a = (i / 22) * Math.PI * 2, tilt = (i % 3) * 0.2, c = ell(0.05, 0.05, 0.05, HAIR, 8)
          c.position.set(Math.sin(a) * 0.14 * (1 - tilt * 0.4), 0.2 + 0.07 * Math.cos(tilt * 3) + (i % 2) * 0.03, Math.cos(a) * 0.13 * (1 - tilt * 0.3) - 0.01)
          if (Math.cos(a) > 0.75 && i % 2) c.position.z -= 0.04
          add(c)
        }
        const top = ell(0.12, 0.06, 0.12, HAIR, 12); top.position.set(0, 0.29, 0); add(top); break
      }
      case 'messy': {
        add(shell(0, Math.PI * 2, Math.PI * 0.56, 1.02))
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 2, t = cap(0.025, 0.07, HAIR)
          t.position.set(Math.sin(a) * 0.09, 0.27, Math.cos(a) * 0.09); t.rotation.set(Math.cos(a) * 0.9, 0, -Math.sin(a) * 0.9); add(t)
        }
        add(fringe(0.05)); break
      }
      case 'long': {
        add(shell(...open(0.55), Math.PI * 0.62, 1.04), fringe(0.15))
        const back = ell(0.16, 0.34, 0.075, HAIR, 16); back.position.set(0, -0.12, -0.1); this.sway.add(back)
        for (const s of [-1, 1]) { const side = cap(0.04, 0.3, HAIR); side.position.set(s * 0.125, -0.02, 0.03); side.rotation.z = s * 0.06; this.sway.add(side) }
        add(this.sway); break
      }
      case 'ponytail': {
        add(shell(0, Math.PI * 2, Math.PI * 0.58, 1.03), fringe(0.15))
        const tie = ell(0.035, 0.035, 0.035, mat('#e6a1a8'), 8); tie.position.set(0, 0.2, -0.15)
        const tail = cap(0.05, 0.28, HAIR); tail.position.set(0, -0.17, 0); this.sway.position.set(0, 0.2, -0.16); this.sway.add(tail); this.swayBase = 0.35
        add(tie, this.sway); break
      }
      case 'bob': {
        add(shell(...open(0.45), Math.PI * 0.72, 1.07, 0.06), fringe(0.2))
        const back = ell(0.165, 0.16, 0.11, HAIR, 16); back.position.set(0, 0.0, -0.075); this.sway.add(back); add(this.sway); break
      }
      case 'bun': {
        add(shell(0, Math.PI * 2, Math.PI * 0.58, 1.03), fringe(0.15))
        const bun = ell(0.075, 0.07, 0.075, HAIR, 14); bun.position.set(0, 0.33, -0.05); add(bun); break
      }
    }
    void hairLine
  }

  apply(f: AvatarFrame) {
    const { p, walkW: w, phase, t } = f
    const A = 30 + 18 * f.run, K = 46 + 22 * f.run
    const sL = Math.sin(phase), sR = Math.sin(phase + Math.PI)
    const hips = [p.hipL - w * A * sL, p.hipR - w * A * sR]
    const knees = [p.kneeL + w * K * Math.max(0, Math.cos(phase)), p.kneeR + w * K * Math.max(0, Math.cos(phase + Math.PI))]
    const drop = (h: number, k: number) => L1 * Math.cos(h * rad) + L2 * Math.cos((h + k) * rad)
    const hipY = (Math.max(drop(hips[0], knees[0]), drop(hips[1], knees[1])) + p.lift * 1.7 + w * (0.6 + 1.4 * f.run) * Math.abs(Math.cos(phase))) * U
    this.body.position.set(Math.sin(phase + 0.3) * 0.015 * w, hipY, 0)
    this.body.rotation.z = Math.sin(phase) * 0.03 * w + f.turnLean
    this.legs.forEach((l, i) => {
      l.hip.rotation.x = hips[i] * rad; l.knee.rotation.x = knees[i] * rad
      l.foot.rotation.x = -(hips[i] + knees[i]) * 0.8 * rad
    })
    const ba = p.breathAmt
    this.torso.rotation.x = (p.torso + w * (4 + 3 * f.run) + f.speedLean * 5 + Math.sin(2 * phase + 0.6) * 1.2 * w - ba * 3) * rad
    this.torso.rotation.y = -Math.sin(phase) * 0.1 * w
    this.torso.scale.set(1 + 0.008 * f.idleBreath + 0.04 * ba, 1 + 0.012 * f.idleBreath + 0.06 * ba, 1 + 0.008 * f.idleBreath + 0.04 * ba)
    this.arms.forEach((a, i) => {
      const ph = i === 0 ? phase + Math.PI : phase
      const sw = 28 * Math.sin(ph) * w * (1 + 0.5 * f.run)
      const sh = i === 0 ? p.shL : p.shR, el = i === 0 ? p.elL : p.elR
      a.sh.rotation.x = (sh + sw - ba * 8) * rad
      a.sh.rotation.z = (i === 0 ? 1 : -1) * (0.1 + 0.04 * f.idleBreath) * (Math.abs(sh) < 60 ? 1 : 0.2)
      a.el.rotation.x = (el - w * (10 + 10 * f.run + 8 * Math.max(0, Math.sin(ph)))) * rad
    })
    this.head.rotation.set((-(p.torso + w * 4) * 0.4 + p.lookY * -12 + f.lookPitch) * rad + Math.sin(phase * 2) * 0.015 * w, f.lookYaw + p.lookX * 0.4, Math.sin(phase + 1.1) * 0.02 * w + p.head * 0.3 * rad)
    this.sway.rotation.x = this.swayBase - w * (0.12 + 0.12 * f.run) + Math.sin(t * 1.9) * 0.025
    this.sway.rotation.z = Math.sin(phase) * 0.12 * w + Math.sin(t * 1.4) * 0.02
    this.skirt.forEach((s, i) => { s.rotation.z = (i ? -1 : 1) * 0.04 * Math.sin(t * 1.6 + i) })
    const arc = Math.abs(p.arc), open = Math.max(0.05, p.open * (1 - f.blink))
    const eyeY = THREE.MathUtils.lerp(open, 0.14, arc)
    this.eyes.forEach((e) => e.scale.set(0.03 * (1 + arc * 0.2), 0.04 * eyeY, 0.02))
    this.brows.forEach((b, i) => { b.position.y = 0.142 + 0.012 * p.smile + 0.008 * f.blink * (i ? 1 : 1) })
    this.cheeks.forEach((c) => ((c.material as THREE.MeshToonMaterial).color.set('#f08a94').lerp(new THREE.Color('#ff6b84'), p.blush * 0.5)))
    const sm = Math.max(0, Math.min(1.1, p.smile))
    this.mouth.scale.set(1 + sm * 0.3, 0.4 + sm * 1.1, 1); this.mouth.visible = p.mouth < 0.25
    this.mouthO.scale.set(0.022, 0.008 + p.mouth * 0.04, 0.01); this.mouthO.visible = p.mouth >= 0.25
    this.head.getWorldPosition(this.headWorld)
    this.headWorld.y += 0.1
  }

  dispose() {
    this.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose() } })
  }
}
