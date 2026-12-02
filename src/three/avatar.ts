import * as THREE from 'three'
import type { Pose, Posture } from '../character/pose'
import { walkPose } from './walk'
import { swimPose } from '../character/swim'

const U = 0.0118 // 1 unit of the old 2D rig = 1.18 cm; keeps proportions identical
const L1 = 20, L2 = 20
const rad = Math.PI / 180

export interface AvatarFrame {
  p: Pose; walkW: number; phase: number; run: number; speed: number; swim: number; swimCycle: number; swimSpeed: number; t: number; blink: number; idleBreath: number
  lookYaw: number; lookPitch: number; turnLean: number; speedLean: number
  /** used by skinned rigs: frame time, posture, walking backwards, current emote */
  dt?: number; post?: Posture; rev?: boolean; emote?: { n: string; t: number; d: number } | null
}

const toon = (() => {
  const d = new Uint8Array([175, 175, 175, 255, 215, 215, 215, 255, 240, 240, 240, 255, 255, 255, 255, 255])
  const t = new THREE.DataTexture(d, 4, 1, THREE.RGBAFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true
  return t
})()
const mat = (c: string) => new THREE.MeshToonMaterial({ color: c, gradientMap: toon })
const ellipsoid = (rx: number, ry: number, rz: number, m: THREE.Material, seg = 20) => {
  const g = new THREE.Mesh(new THREE.SphereGeometry(1, seg, Math.round(seg * 0.75)), m); g.scale.set(rx, ry, rz); return g
}
/** a limb segment hanging from its pivot (pivot at the top) */
const capsule = (r: number, len: number, m: THREE.Material) => {
  const g = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 10), m); g.position.y = -len / 2 - 0; return g
}
const outline = (mesh: THREE.Mesh, k = 1.07) => {
  const o = new THREE.Mesh(mesh.geometry, new THREE.MeshBasicMaterial({ color: '#8a4a44', side: THREE.BackSide }))
  o.scale.setScalar(k); mesh.add(o)
}

export class Avatar {
  root = new THREE.Group()
  private body = new THREE.Group()
  private torso = new THREE.Group()
  private head = new THREE.Group()
  private tail = new THREE.Group(); private scarfTail = new THREE.Group(); private sprout = new THREE.Group()
  private legs: { hip: THREE.Group; knee: THREE.Group; foot: THREE.Mesh }[] = []
  private arms: { sh: THREE.Group; el: THREE.Group }[] = []
  private eyes: THREE.Mesh[] = []; private cheeks: THREE.Mesh[] = []
  private mouth: THREE.Mesh; private mouthO: THREE.Mesh
  private belly: THREE.Mesh
  headWorld = new THREE.Vector3()
  height = 0.95
  terrain = true
  legLen = 0.472

  constructor() {
    const BODY = mat('#f2a07b'), CREAM = mat('#fff0d8'), SCARF = mat('#8cc6e6'), INK = new THREE.MeshToonMaterial({ color: '#2e2a3a', gradientMap: toon }), PINK = mat('#f2808a'), LEAF = mat('#7fc16f'), LEAF2 = mat('#a9d796'), EAR = mat('#f7b9a0')
    this.root.add(this.body)

    for (const s of [-1, 1]) { // legs
      const hip = new THREE.Group(); hip.position.set(s * 0.09, 0, 0)
      const thigh = capsule(0.065, L1 * U - 0.13, BODY); thigh.position.y = -(L1 * U) / 2
      const knee = new THREE.Group(); knee.position.y = -L1 * U
      const shin = capsule(0.06, L2 * U - 0.12, BODY); shin.position.y = -(L2 * U) / 2
      const foot = ellipsoid(0.075, 0.05, 0.12, mat('#e8896a'), 12); foot.position.set(0, -L2 * U, 0.04)
      knee.add(shin, foot); hip.add(thigh, knee); this.body.add(hip)
      this.legs.push({ hip, knee, foot })
    }
    const puff = ellipsoid(0.11, 0.11, 0.11, CREAM, 12); this.tail.add(puff); puff.position.set(0, 0, -0.1); this.tail.position.set(0, 0.1, -0.16); this.body.add(this.tail)

    this.body.add(this.torso)
    const torsoMesh = ellipsoid(0.215, 0.31, 0.205, BODY, 24); torsoMesh.position.y = 0.23; outline(torsoMesh)
    this.belly = ellipsoid(0.14, 0.18, 0.1, CREAM, 16); this.belly.position.set(0, 0.2, 0.135)
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.05, 8, 24), SCARF); scarf.rotation.x = Math.PI / 2; scarf.position.y = 0.5; scarf.scale.set(1.05, 0.95, 1)
    this.scarfTail.position.set(-0.05, 0.5, -0.17)
    const st = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.26, 0.025), SCARF); st.position.y = -0.12; this.scarfTail.add(st)
    this.torso.add(torsoMesh, this.belly, scarf, this.scarfTail)

    // head
    this.head.position.y = 0.6
    const skull = ellipsoid(0.31, 0.29, 0.29, BODY, 28); outline(skull, 1.05)
    for (const s of [-1, 1]) {
      const ear = ellipsoid(0.1, 0.1, 0.07, BODY, 12); ear.position.set(s * 0.22, 0.2, -0.02)
      const inner = ellipsoid(0.055, 0.055, 0.03, EAR, 10); inner.position.set(0, 0, 0.05); ear.add(inner)
      const eye = ellipsoid(0.056, 0.078, 0.03, INK, 14); eye.position.set(s * 0.115, 0.04, 0.27)
      const hi = ellipsoid(0.02, 0.02, 0.012, new THREE.MeshBasicMaterial({ color: '#ffffff' }), 8); hi.position.set(0.015, 0.03, 0.026); eye.add(hi)
      const ch = ellipsoid(0.055, 0.035, 0.02, PINK, 10); ch.position.set(s * 0.19, -0.07, 0.235); ch.rotation.y = s * 0.5
      this.head.add(ear, eye, ch); this.eyes.push(eye); this.cheeks.push(ch)
    }
    this.mouth = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.009, 6, 16, Math.PI), INK); this.mouth.position.set(0, -0.07, 0.285); this.mouth.rotation.z = Math.PI
    this.mouthO = ellipsoid(0.04, 0.05, 0.02, new THREE.MeshBasicMaterial({ color: '#7a3a3f' }), 10); this.mouthO.position.set(0, -0.1, 0.275)
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.018, 0.17, 6), LEAF); stem.position.y = 0.085
    const l1 = ellipsoid(0.1, 0.02, 0.05, LEAF, 10); l1.position.set(-0.07, 0.18, 0); l1.rotation.z = 0.5
    const l2 = ellipsoid(0.11, 0.02, 0.055, LEAF2, 10); l2.position.set(0.08, 0.2, 0); l2.rotation.z = -0.45
    this.sprout.add(stem, l1, l2); this.sprout.position.set(0, 0.27, 0)
    this.head.add(skull, this.mouth, this.mouthO, this.sprout)
    this.torso.add(this.head)

    for (const s of [-1, 1]) { // arms
      const sh = new THREE.Group(); sh.position.set(s * 0.225, 0.43, 0)
      const up = capsule(0.05, 0.12, BODY); up.position.y = -0.09
      const el = new THREE.Group(); el.position.y = -0.17
      const fore = capsule(0.045, 0.1, BODY); fore.position.y = -0.08
      const hand = ellipsoid(0.065, 0.065, 0.065, BODY, 10); hand.position.y = -0.17
      el.add(fore, hand); sh.add(up, el); this.torso.add(sh); this.arms.push({ sh, el })
    }
    this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true } })
  }

  apply(f: AvatarFrame) {
    const { p, walkW: w, phase, t } = f
    const lerp = (a: number, b: number, k: number) => a + (b - a) * k
    const r = this.root, wk = w > 0.001 ? walkPose(f, L1 * U, L2 * U, [this.legs[0].hip.position.x, this.legs[1].hip.position.x], this.terrain ? { x: r.position.x, y: r.position.y, z: r.position.z, yaw: r.rotation.y, scale: 1 } : null) : null
    const hips = [p.hipL, p.hipR], knees = [p.kneeL, p.kneeR], toe = [-(p.hipL + p.kneeL) * 0.85, -(p.hipR + p.kneeR) * 0.85], gy = [0, 0]
    if (wk) for (let i = 0; i < 2; i++) { hips[i] = lerp(hips[i], wk.legs[i].hip, w); knees[i] = lerp(knees[i], wk.legs[i].knee, w); toe[i] = lerp(toe[i], wk.legs[i].footPitch, w); gy[i] = wk.ground[i] * w }
    const drop = (h: number, k: number) => L1 * Math.cos(h * rad) + L2 * Math.cos((h + k) * rad)
    // grounding: the lower foot always touches its own ground (follows slopes, no floating, no skating)
    let hipY = Math.max(drop(hips[0], knees[0]) * U + gy[0], drop(hips[1], knees[1]) * U + gy[1]) + p.lift * U
    const sw = f.swim, sp = sw > 0.001 ? swimPose(f.swimCycle, f.swimSpeed, (L1 + L2) * U) : null
    if (sp) { for (let i = 0; i < 2; i++) { hips[i] = lerp(hips[i], sp.legs[i].hip, sw); knees[i] = lerp(knees[i], sp.legs[i].knee, sw); toe[i] = lerp(toe[i], sp.legs[i].foot, sw) } hipY = lerp(hipY, sp.hipY, sw) }
    const sway = wk ? wk.sway : 0, twist = wk ? wk.twist : 0
    this.body.position.set(-sway * 0.03 * w, hipY, 0)
    this.body.rotation.x = sp ? sp.pitch * rad * sw : 0
    this.body.rotation.z = sway * 0.06 * w + f.turnLean + (sp ? sp.roll * sw : 0)
    this.legs.forEach((l, i) => { l.hip.rotation.x = hips[i] * rad; l.knee.rotation.x = knees[i] * rad; l.foot.rotation.x = toe[i] * rad })
    const ba = p.breathAmt
    this.torso.rotation.x = ((p.torso + w * (4 + 4 * f.run) + f.speedLean * 6 - ba * 4) * (1 - sw)) * rad
    this.torso.rotation.y = -twist * 0.14 * w
    this.torso.scale.set(1 + 0.012 * f.idleBreath + 0.06 * ba, 1 + 0.02 * f.idleBreath + 0.1 * ba, 1 + 0.012 * f.idleBreath + 0.06 * ba)
    this.arms.forEach((a, i) => {
      const swing = wk ? wk.arm[i] * 1.15 * w : 0
      const sh = i === 0 ? p.shL : p.shR, el = i === 0 ? p.elL : p.elR
      const sx = sh + swing - ba * 10, ez = (i === 0 ? 1 : -1) * (0.12 + 0.05 * f.idleBreath) * (Math.abs(sh) < 60 ? 1 : 0.2), ex = el + (wk ? wk.elbow[i] * w : 0)
      a.sh.rotation.x = (sp ? lerp(sx, sp.arm[i], sw) : sx) * rad
      a.sh.rotation.z = sp ? lerp(ez, (i === 0 ? 1 : -1) * sp.armOut[i], sw) : ez
      a.el.rotation.x = (sp ? lerp(ex, sp.elbow[i], sw) : ex) * rad
    })
    // head: lag against the body, look toward things
    this.head.position.y = 0.6 + 0.004 * f.idleBreath
    this.head.rotation.set((p.head * 0.0 - (p.torso + w * 5) * 0.4 * (1 - sw) + p.lookY * -12 + f.lookPitch + (sp ? sp.headPitch * sw : 0)) * rad + Math.sin(phase * 2) * 0.02 * w, f.lookYaw + p.lookX * 0.4, Math.sin(phase + 1.1) * 0.03 * w + p.head * 0.35 * rad)
    this.sprout.rotation.set(Math.sin(t * 2.1) * 0.2 - w * 0.25, 0, Math.sin(t * 1.7) * 0.2 + w * 0.2 * Math.sin(phase * 2))
    this.scarfTail.rotation.x = -0.15 - w * (0.5 + 0.3 * f.run) + Math.sin(t * 2.6 + phase) * 0.14 * (0.4 + w)
    this.tail.rotation.y = Math.sin(t * 3.1) * 0.25 + w * 0.5 * Math.sin(phase)
    // face
    const arc = Math.abs(p.arc), open = Math.max(0.05, p.open * (1 - f.blink))
    const eyeY = THREE.MathUtils.lerp(open, 0.14, arc)
    this.eyes.forEach((e) => { e.scale.set(0.056 * (1 + arc * 0.25), 0.078 * eyeY, 0.03) })
    this.cheeks.forEach((c) => ((c.material as THREE.MeshToonMaterial).color.set('#f2808a').lerp(new THREE.Color('#ff5f7a'), p.blush * 0.5)))
    const sm = Math.max(0, Math.min(1.1, p.smile))
    this.mouth.scale.set(1 + sm * 0.25, 0.4 + sm * 1.1, 1); this.mouth.visible = p.mouth < 0.25
    this.mouthO.scale.set(0.04, 0.012 + p.mouth * 0.06, 0.02); this.mouthO.visible = p.mouth >= 0.25
    this.head.getWorldPosition(this.headWorld)
  }
}
