import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { sound } from '../audio/sound'
import type { NetState } from '../net/state'
import type { Ball } from './ball'
import { COTTAGE, cottageWorld, inCottage } from './landmarks'
import { WORLD, height, slope, waterDepth } from './terrain'
import type { Solid } from './vegetation'

const clamp = THREE.MathUtils.clamp
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const sm = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt))
const rr = (a: number, b: number) => a + Math.random() * (b - a)

/** what Paapie is doing, as sent to the other screen (a small integer) */
export const ACT = { STAND: 0, SIT: 1, LIE: 2, SLEEP: 3, SNIFF: 4, SCRATCH: 5, WATCH: 6, PLAY: 7, PET: 8, GREET: 9, PICKUP: 10, DROP: 11, ALERT: 12, CARRY: 13 } as const
export interface Person { x: number; y?: number; z: number }
export interface Ctx {
  me: THREE.Vector3; meYaw: number; meMoving: boolean; mePosture: string
  other: THREE.Vector3 | null
  ball: Ball
  spots: THREE.Vector3[]; trees: Solid[]; butterflies: THREE.Vector3[]
  night: number
}

const L1 = 0.2, L2 = 0.2
const COL = { main: '#dfb070', light: '#f6e6c4', dark: '#b27c45', saddle: '#cd9858', sock: '#f3dcb2' }
const LEGS = [
  { k: 'FL', x: 0.085, z: 0.16, front: true }, { k: 'FR', x: -0.085, z: 0.16, front: true },
  { k: 'BL', x: 0.09, z: -0.15, front: false }, { k: 'BR', x: -0.09, z: -0.15, front: false },
]
// gait: stride length (m per cycle), stance fraction, foot lift, and the phase of each leg (FL FR BL BR)
const GAITS = [
  { stride: 0.62, duty: 0.66, lift: 0.045, off: [0, 0.5, 0.75, 0.25] },  // walk: lateral sequence
  { stride: 1.0, duty: 0.5, lift: 0.07, off: [0, 0.5, 0.5, 0] },        // trot: diagonal pairs
  { stride: 1.7, duty: 0.36, lift: 0.1, off: [0, 0.08, 0.5, 0.58] },     // gallop
]

/**
 * Paapie. One screen (the authority: the first partner, or you when alone) runs the brain and tells the other the few
 * things it needs (position, heading, what it is doing, whether it is following). The other screen animates the same dog.
 * The model is a skinned mesh with a procedural skeleton, drawn with a few fur shells; the legs use two-bone IK on
 * stride-matched foot placement, so the paws stay planted on the ground.
 */
export class Paapie {
  readonly group = new THREE.Group()
  readonly pos = new THREE.Vector3(0, 0, 0)
  solids: Solid[] = []
  onHeart?: (p: THREE.Vector3) => void
  authority = true
  private ok = false
  // ---- state shared by the brain and the animation
  act: number = ACT.STAND; private actT = 0
  private yaw = 0; private speed = 0; private moved = 0
  private followOn = false; private followBy: 'me' | 'remote' = 'me'
  // ---- brain
  private st: 'think' | 'walk' | 'do' | 'react' | 'come' | 'play' = 'think'
  private doT = 0; private after: (() => void) | null = null
  private goal: THREE.Vector3 | null = null; private goalSpeed = 0; private walkT = 0
  private lookRef: THREE.Vector3 | null = null
  private fph = 0; private fphT = 0; private seenSeq = 0
  private idleT = 0; private nextAsk = 40; private lastPick = ''
  private stuckT = 0; private stuckAt = new THREE.Vector3(); private stuckN = 0
  private playLeft = 0; private playAnchor = new THREE.Vector3()
  private reactT = 0; private yipT = 8; private stillT = 0; private joy = 0; private pantT = 0
  private target = new THREE.Vector3()
  // ---- the other screen's dog
  private net = { x: 0, z: 0, yaw: 0, vx: 0, vz: 0, t: 0, init: false }
  private sent = { t: -9, x: 1e9, z: 1e9, yaw: 0, act: -1, f: -1 }
  // ---- animation
  private bones = new Map<string, THREE.Bone>()
  private lids: THREE.Mesh[] = []; private eyes: THREE.Group[] = []; private tongue!: THREE.Mesh; private mouthAnchor = new THREE.Object3D()
  private w = { sit: 0, lie: 0, sleep: 0, down: 0, scratch: 0, bow: 0, alert: 0, pet: 0, happy: 0 }
  private phase = 0; private gait = 0; private vS = 0; private blinkT = 3; private blink = 0; private clock = Math.random() * 20
  private lookYaw = 0; private lookPitch = 0
  private tmpV = new THREE.Vector3(); private prev = new THREE.Vector3(); private lookV = new THREE.Vector3(); private lookP = new THREE.Vector3()
  private rearY = 0.4; private frontY = 0.4; private gh = [0, 0, 0, 0]; private toe = [0, 0, 0, 0]

  constructor(shells = 5) {
    try { this.build(shells); this.ok = true } catch (e) { console.warn('Paapie model failed', e) }
    this.pos.set(COTTAGE.x + 3, 0, COTTAGE.z + 8); this.pos.y = height(this.pos.x, this.pos.z)
    this.group.position.copy(this.pos)
  }

  /* ================================================================== the model ================================================================== */

  private build(shells: number) {
    const B = this.bones
    const def: [string, string | null, number, number, number][] = [
      ['root', null, 0, 0, 0], ['body', 'root', 0, 0.4, 0], ['pelvis', 'root', 0, 0.4, -0.14], ['chest', 'root', 0, 0.4, 0.14],
      ['neck', 'chest', 0, 0.09, 0.1], ['head', 'neck', 0, 0.07, 0.07], ['jaw', 'head', 0, -0.045, 0.03], ['earL', 'head', 0.07, 0.075, -0.03], ['earR', 'head', -0.07, 0.075, -0.03],
      ['tail1', 'pelvis', 0, 0.06, -0.13], ['tail2', 'tail1', 0, 0, -0.11], ['tail3', 'tail2', 0, 0.02, -0.09],
    ]
    for (const l of LEGS) def.push([l.k + '_up', 'root', l.x, 0.375, l.z], [l.k + '_low', l.k + '_up', 0, -L1, 0], [l.k + '_paw', l.k + '_low', 0, -L2, 0])
    const list: THREE.Bone[] = []
    for (const [n, p, x, y, z] of def) { const b = new THREE.Bone(); b.name = n; b.position.set(x, y, z); B.set(n, b); list.push(b); if (p) B.get(p)!.add(b) }
    this.group.add(B.get('root')!); this.group.updateMatrixWorld(true)
    const W = (n: string) => B.get(n)!.getWorldPosition(new THREE.Vector3())

    const parts: THREE.BufferGeometry[] = []
    const add = (bone: string, c: string, rx: number, ry: number, rz: number, x: number, y: number, z: number, ex = 0, ez = 0, seg = 11) => {
      const g = new THREE.SphereGeometry(1, seg, Math.max(6, seg - 3))
      g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(ex, 0, ez)), new THREE.Vector3(rx, ry, rz)))
      const n = g.attributes.position.count, col = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), cc = new THREE.Color(c), bi = list.indexOf(B.get(bone)!)
      for (let i = 0; i < n; i++) { col[i * 3] = cc.r; col[i * 3 + 1] = cc.g; col[i * 3 + 2] = cc.b; si[i * 4] = bi; sw[i * 4] = 1 }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4))
      parts.push(g)
    }
    // torso: a deep chest, a round fluffy rump, a lighter belly and a darker saddle
    add('body', COL.main, 0.125, 0.135, 0.23, 0, 0.4, 0); add('chest', COL.main, 0.13, 0.145, 0.15, 0, 0.41, 0.15); add('pelvis', COL.main, 0.135, 0.14, 0.15, 0, 0.4, -0.15)
    add('body', COL.light, 0.1, 0.075, 0.2, 0, 0.33, 0.0); add('chest', COL.light, 0.095, 0.1, 0.11, 0, 0.35, 0.2)
    add('body', COL.saddle, 0.105, 0.06, 0.22, 0, 0.5, -0.02); add('neck', COL.main, 0.1, 0.11, 0.1, 0, 0.5, 0.22); add('neck', COL.light, 0.085, 0.09, 0.07, 0, 0.44, 0.28)
    // tail: a feathered plume
    add('tail1', COL.main, 0.035, 0.04, 0.085, 0, 0.465, -0.31); add('tail2', COL.saddle, 0.05, 0.055, 0.1, 0, 0.465, -0.4); add('tail3', COL.light, 0.045, 0.05, 0.085, 0, 0.485, -0.49)
    // head: skull, a tapered muzzle, cheek fluff, a lighter chin, ears that hang
    const hd = W('head'), H = (x: number, y: number, z: number): [number, number, number] => [hd.x + x, hd.y + y, hd.z + z]
    add('head', COL.main, 0.088, 0.085, 0.092, ...H(0, 0.005, 0.02)); add('head', COL.light, 0.046, 0.04, 0.075, ...H(0, -0.03, 0.115))
    add('head', COL.main, 0.052, 0.046, 0.06, ...H(0.062, -0.035, 0.04)); add('head', COL.main, 0.052, 0.046, 0.06, ...H(-0.062, -0.035, 0.04))
    add('head', COL.saddle, 0.05, 0.03, 0.06, ...H(0, 0.075, 0.0)); add('head', COL.light, 0.025, 0.04, 0.03, ...H(0, 0.0, 0.1))
    add('head', '#5a2c2c', 0.034, 0.02, 0.06, ...H(0, -0.05, 0.12)); add('jaw', COL.light, 0.036, 0.02, 0.058, ...H(0, -0.055, 0.115))
    for (const s of [1, -1]) { const n = s > 0 ? 'earL' : 'earR', e = W(n); add(n, COL.dark, 0.02, 0.07, 0.05, e.x + s * 0.012, e.y - 0.055, e.z, 0, s * 0.18, 9) }
    // legs: a furry upper leg, a slimmer lower leg with a pale sock, and a paw that stays flat
    for (const l of LEGS) {
      const u = W(l.k + '_up'), p = W(l.k + '_paw'), lo = W(l.k + '_low')
      add(l.k + '_up', COL.main, 0.048, 0.115, 0.058, u.x, u.y - 0.095, u.z)
      if (!l.front) add(l.k + '_up', COL.main, 0.06, 0.09, 0.08, u.x, u.y, u.z - 0.02); else add(l.k + '_up', COL.light, 0.05, 0.05, 0.05, u.x, u.y - 0.07, u.z + 0.02)
      add(l.k + '_low', COL.sock, 0.03, 0.105, 0.036, lo.x, lo.y - 0.095, lo.z)
      add(l.k + '_paw', COL.sock, 0.042, 0.032, 0.06, p.x, p.y + 0.026, p.z + 0.018)
    }
    const geo = mergeGeometries(parts)!
    for (const p of parts) p.dispose()
    // fur shells over the skin: each is the same skinned mesh pushed out along its normals, with strands cut out of a noise texture
    const noise = (() => {
      const c = document.createElement('canvas'); c.width = c.height = 64
      const x = c.getContext('2d')!, d = x.createImageData(64, 64)
      for (let i = 0; i < 64 * 64; i++) { const v = Math.random() * 255; d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = v; d.data[i * 4 + 3] = 255 }
      x.putImageData(d, 0, 0)
      const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.NearestFilter; return t
    })()
    const skel = new THREE.Skeleton(list), FUR = 0.024
    const meshes: THREE.SkinnedMesh[] = []
    for (let k = 0; k <= shells; k++) {
      const shell = k / (shells + 1)
      const mat = new THREE.MeshLambertMaterial({ vertexColors: true })
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uShell = { value: shell }; sh.uniforms.uLen = { value: FUR }; sh.uniforms.uFur = { value: noise }
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uShell; uniform float uLen; varying float vShell; varying vec2 vFurUv;')
          .replace('#include <skinning_vertex>', '#include <skinning_vertex>\n transformed += normalize(objectNormal) * (uShell * uLen); vShell = uShell; vFurUv = uv;')
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uFur; varying float vShell; varying vec2 vFurUv;')
          .replace('#include <map_fragment>', '#include <map_fragment>\n if (vShell > 0.0 && texture2D(uFur, vFurUv * 9.0).r < vShell * 0.95) discard;\n diffuseColor.rgb *= 0.62 + 0.55 * vShell;')
      }
      mat.customProgramCacheKey = () => 'paapie-fur'
      const m = new THREE.SkinnedMesh(geo, mat); m.castShadow = k === 0 || k === shells; m.frustumCulled = false; m.receiveShadow = k === 0
      this.group.add(m); meshes.push(m)
    }
    this.group.updateMatrixWorld(true)
    for (const m of meshes) m.bind(skel)

    // face: glossy eyes with a catch-light and a lid, a wet nose, a tongue
    const eyeM = new THREE.MeshPhongMaterial({ color: '#1d120c', shininess: 140, specular: '#ffffff' }), lidM = new THREE.MeshLambertMaterial({ color: COL.main })
    const head = B.get('head')!
    for (const s of [1, -1]) {
      const g = new THREE.Group(); g.position.set(s * 0.047, 0.02, 0.085); head.add(g)
      g.add(new THREE.Mesh(new THREE.SphereGeometry(0.019, 12, 9), eyeM))
      const hl = new THREE.Mesh(new THREE.SphereGeometry(0.0055, 6, 5), new THREE.MeshBasicMaterial({ color: '#ffffff' })); hl.position.set(0.006 * s, 0.007, 0.015); g.add(hl)
      const lid = new THREE.Mesh(new THREE.SphereGeometry(0.0215, 10, 8), lidM); lid.visible = false; g.add(lid)
      this.lids.push(lid); this.eyes.push(g)
    }
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 8), new THREE.MeshPhongMaterial({ color: '#1b1413', shininess: 70, specular: '#8a8a8a' })); nose.scale.set(1.15, 0.8, 0.9); nose.position.set(0, -0.012, 0.178); head.add(nose)
    this.tongue = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 6), new THREE.MeshLambertMaterial({ color: '#e98a94' })); this.tongue.scale.set(0.9, 0.35, 2.0); this.tongue.position.set(0, 0.0, 0.085); this.tongue.visible = false; B.get('jaw')!.add(this.tongue)
    this.mouthAnchor.position.set(0, -0.03, 0.15); head.add(this.mouthAnchor)
    this.group.scale.setScalar(1.12)
  }

  /* ================================================================== what happens to it ================================================================== */

  get fetching() { return this.fph > 0 }
  get following() { return this.followOn }
  get sleeping() { return this.act === ACT.SLEEP }
  distTo(x: number, z: number) { return Math.hypot(x - this.pos.x, z - this.pos.z) }
  headPos() { return this.tmpV.set(this.pos.x, this.pos.y + 0.8, this.pos.z) }
  mouthWorld(out: THREE.Vector3) { this.mouthAnchor.getWorldPosition(out); return out }
  setAuthority(a: boolean) { if (a !== this.authority) { this.authority = a; this.st = 'think'; this.goal = null; this.net.init = false } }

  /** petted: a happy wiggle, eyes closed (the brain's screen decides; the other one sees the activity) */
  pet(secs = 3.4) {
    if (!this.authority || this.fph > 0) return
    this.beginDo(ACT.PET, secs); sound.pup('happy', 0)
  }
  /** a whistle from 'me' or the 'remote' player: Paapie looks up, gets excited and comes; a second whistle sends it off to play */
  hear(by: 'me' | 'remote') {
    if (!this.authority) return
    if (this.followOn) { this.followOn = false; this.fph = 0; this.beginDo(ACT.PLAY, 1.8); sound.pup('yip', 0); return }
    this.followBy = by; this.fph = 0; this.st = 'react'; this.reactT = this.act === ACT.SLEEP || this.act === ACT.LIE ? 1.5 : 0.9; this.goal = null; this.setAct(ACT.ALERT)
  }
  /** what the other screen's dog sent */
  receive(s: NetState, now: number) {
    if (this.authority || !s.pt) return
    const n = this.net, x = s.px ?? 0, z = s.pz ?? 0
    if (!n.init || Math.hypot(x - this.pos.x, z - this.pos.z) > 8) { this.pos.set(x, height(x, z), z); this.yaw = s.py ?? 0; n.vx = n.vz = 0; n.init = true }
    else if (n.t > 0 && now - n.t > 0.02) { n.vx = (x - n.x) / (now - n.t); n.vz = (z - n.z) / (now - n.t) }
    n.x = x; n.z = z; n.yaw = s.py ?? 0; n.t = now
    if ((s.pa ?? 0) !== this.act) this.setAct(s.pa ?? 0)
    this.followOn = !!s.pf
  }
  /** what to send this frame (only when something changed, plus a slow heartbeat), or null */
  payload(now: number): Partial<NetState> | null {
    if (!this.authority) return null
    const s = this.sent, moved = Math.hypot(this.pos.x - s.x, this.pos.z - s.z), f = this.followOn ? 1 : 0
    const due = now - s.t > 1.5 || (now - s.t > 0.15 && (moved > 0.07 || this.act !== s.act || f !== s.f || Math.abs(angDiff(this.yaw, s.yaw)) > 0.1))
    if (!due) return null
    s.t = now; s.x = this.pos.x; s.z = this.pos.z; s.yaw = this.yaw; s.act = this.act; s.f = f
    return { pt: 1, px: this.pos.x, pz: this.pos.z, py: this.yaw, pa: this.act, pf: f }
  }

  private setAct(a: number) { if (a !== this.act) { this.act = a; this.actT = 0 } }
  private beginDo(act: number, secs: number, look: THREE.Vector3 | null = null, then: (() => void) | null = null) {
    this.st = 'do'; this.doT = secs; this.after = then; this.lookRef = look; this.goal = null; this.setAct(act); this.stuckN = 0
  }

  /* ================================================================== the frame ================================================================== */

  update(dt: number, now: number, c: Ctx) {
    this.clock += dt; this.actT += dt
    this.prev.copy(this.pos)
    if (this.authority) this.brain(dt, now, c); else this.puppet(dt, now)
    this.moved = Math.hypot(this.pos.x - this.prev.x, this.pos.z - this.prev.z)
    this.pos.y = height(this.pos.x, this.pos.z)
    this.vS = damp(this.vS, this.moved / Math.max(dt, 1e-4), 9, dt)
    if (this.vS > 3) this.pantT = 7
    this.pantT = Math.max(0, this.pantT - dt)
    this.ballLogic(c.ball)
    if (this.ok) this.animate(dt, c)
  }

  /** the ball is in the mouth after a pickup and let go at the drop: the same rule on both screens, from the activity alone */
  private ballLogic(ball: Ball) {
    const holding = this.act === ACT.CARRY || (this.act === ACT.PICKUP && this.actT > 0.42) || (this.act === ACT.DROP && this.actT < 0.34)
    if (holding && ball.state !== 'mouth') ball.toMouth()
    else if (!holding && ball.state === 'mouth') ball.dropAt(this.pos.x + Math.sin(this.yaw) * 0.55, this.pos.z + Math.cos(this.yaw) * 0.55)
  }

  /* ---------------------------------------------------------------- the other screen's dog ---------------------------------------------------------------- */
  private puppet(dt: number, now: number) {
    const n = this.net; if (!n.init) return
    const age = Math.min(0.35, Math.max(0, now - n.t)) // carry on at the last speed until the next packet
    const k = 1 - Math.exp(-dt * 9)
    this.pos.x += (n.x + n.vx * age - this.pos.x) * k; this.pos.z += (n.z + n.vz * age - this.pos.z) * k
    this.yaw += angDiff(this.yaw, n.yaw) * (1 - Math.exp(-dt * 8))
  }

  /* ---------------------------------------------------------------- the brain ---------------------------------------------------------------- */
  private valid(x: number, z: number) {
    if (Math.hypot(x, z) > WORLD.walk - 8) return false
    if (waterDepth(x, z) > 0.12 || slope(x, z) > 0.5) return false
    return Math.hypot(x - COTTAGE.x, z - COTTAGE.z) >= 5.4 // the house is for following into
  }
  private randomGoal(around: Person, minR: number, maxR: number) {
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * 6.283, r = rr(minR, maxR), x = around.x + Math.sin(a) * r, z = around.z + Math.cos(a) * r
      if (this.valid(x, z)) return this.tmpV.set(x, 0, z)
    }
    return null
  }
  private brain(dt: number, now: number, c: Ctx) {
    const me = c.me, other = c.other, ball = c.ball
    const dMe = Math.hypot(me.x - this.pos.x, me.z - this.pos.z), dOt = other ? Math.hypot(other.x - this.pos.x, other.z - this.pos.z) : 1e9
    const near: Person = other && dOt < dMe ? other : me, dNear = Math.min(dMe, dOt)
    if (c.meMoving) this.stillT = 0; else this.stillT += dt
    this.yipT -= dt

    // a ball was thrown: Paapie notices it (once per throw)
    if (ball.seq !== this.seenSeq && this.fph === 0 && (ball.state === 'air' || ball.state === 'rest') && this.st !== 'react') {
      this.seenSeq = ball.seq; this.fph = 1; this.fphT = this.act === ACT.SLEEP ? 0.9 : 0.5; this.goal = null; this.st = 'think'; this.setAct(ACT.ALERT); this.lookRef = ball.mesh.position
    }

    if (this.fph > 0) {
      const thrower: Person = ball.thrower === 'remote' && other ? other : me
      this.fphT -= dt
      let goal: THREE.Vector3 | null = null, want = 0
      if (this.fph === 1) { if (this.fphT <= 0) { this.fph = 2; this.fphT = 16 } }
      else if (this.fph === 2) { // run to the ball
        const bp = ball.mesh.position, d = Math.hypot(bp.x - this.pos.x, bp.z - this.pos.z)
        if (ball.state === 'hand' || ball.state === 'none' || ball.state === 'mouth') { this.fph = 0; this.lookRef = null }
        else if (d < 0.45 && ball.speed < 1) { this.fph = 3; this.fphT = 0.85; this.setAct(ACT.PICKUP); this.lookRef = null }
        else { goal = this.target.set(bp.x, 0, bp.z); want = d > 10 ? 6.2 : d > 3 ? 5.0 : 2.6; this.setAct(ACT.STAND); this.lookRef = bp; if (this.fphT <= 0) { this.fph = 0; this.lookRef = null } }
      } else if (this.fph === 3) { if (this.fphT <= 0) { this.fph = 4; this.fphT = 22; this.setAct(ACT.CARRY) } }
      else if (this.fph === 4) { // bring it back and stop a comfortable way off
        const d = Math.hypot(thrower.x - this.pos.x, thrower.z - this.pos.z)
        if (d < 2.1 || this.fphT <= 0) { this.fph = 5; this.fphT = 0.95; this.setAct(ACT.DROP) }
        else { goal = this.target.set(thrower.x, 0, thrower.z); want = d > 8 ? 4.6 : d > 3.5 ? 3.0 : 1.7 }
      } else if (this.fph === 5) { // lower the head and let go
        this.faceTo(thrower.x, thrower.z, dt)
        if (this.fphT <= 0) { this.fph = 6; this.fphT = 3.4; this.setAct(ACT.GREET); sound.pup('happy', dMe); this.onHeart?.(this.headPos()) }
      } else if (this.fph === 6) { this.faceTo(thrower.x, thrower.z, dt); if (this.fphT <= 0) { this.fph = 0; this.st = 'think'; this.setAct(ACT.STAND); this.idleT = 0; this.nextAsk = now + rr(30, 60) } }
      this.drive(dt, goal, want)
      return
    }

    if (this.st === 'react') { // the whistle: look toward them, perk up, then run
      this.reactT -= dt
      const by: Person = this.followBy === 'remote' && other ? other : me
      this.faceTo(by.x, by.z, dt); this.lookRef = this.lookV.set(by.x, (by.y ?? 0) + 1.3, by.z)
      if (this.reactT <= 0) { this.st = 'come'; this.walkT = 0; this.lookRef = null; sound.pup('yip', dMe) }
      this.drive(dt, null, 0); return
    }
    if (this.st === 'come') {
      const by: Person = this.followBy === 'remote' && other ? other : me, d = Math.hypot(by.x - this.pos.x, by.z - this.pos.z)
      this.walkT += dt; this.setAct(ACT.STAND)
      if (d < 3.8 || this.walkT > 30) { this.followOn = true; this.beginDo(ACT.GREET, 2.2); sound.pup('happy', d); this.onHeart?.(this.headPos()) }
      else { this.drive(dt, this.target.set(by.x, 0, by.z), d > 14 ? 6.4 : d > 6 ? 5.2 : 3.2); return }
    }

    if (this.st === 'do') {
      this.doT -= dt
      if (this.act === ACT.PET || this.act === ACT.GREET) this.faceTo(near.x, near.z, dt)
      if (this.act === ACT.WATCH && !this.lookRef) this.faceTo(near.x, near.z, dt * 0.3)
      if (this.doT <= 0) { const a = this.after; this.after = null; this.st = 'think'; this.lookRef = null; a?.() }
      this.drive(dt, null, 0); return
    }

    if (this.followOn) this.follow(dt, c); else this.wild(dt, now, c, near, dNear)
  }

  private follow(dt: number, c: Ctx) {
    const lead: Person = this.followBy === 'remote' && c.other ? c.other : c.me
    const lx = lead.x, lz = lead.z, d = Math.hypot(lx - this.pos.x, lz - this.pos.z)
    const leaderMoving = lead === c.me ? c.meMoving : true
    let goal: THREE.Vector3 | null = null, want = 0
    const inL = inCottage(lx, lz), inD = inCottage(this.pos.x, this.pos.z)
    if (d > 60) this.placeNear(lead)
    if (inL !== inD) { // through the door, whichever way you went
      const door = cottageWorld(1.0, inL ? 3.4 : 1.4), inner = cottageWorld(1.0, 1.5), porch = cottageWorld(1.0, 3.4)
      const w = inL ? (Math.hypot(this.pos.x - door.x, this.pos.z - door.z) > 1.1 ? door : inner) : (Math.hypot(this.pos.x - door.x, this.pos.z - door.z) > 1.0 ? door : porch)
      goal = this.target.set(w.x, 0, w.z); want = 2.4; this.idleT = 0
    } else if (inL && inD && lead === c.me && this.stillT > 7 && d < 6) { // you have settled indoors: curl up by the fire
      const h = cottageWorld(0.15, -1.45)
      if (Math.hypot(h.x - this.pos.x, h.z - this.pos.z) > 0.4) { goal = this.target.set(h.x, 0, h.z); want = 1.6; this.idleT = 0 }
      else { this.hold(dt, 5, ACT.LIE, ACT.SLEEP); return }
    } else if (d > 5.0 || (leaderMoving && d > 3.9)) {
      // trail about three metres behind, on the side it is already on: not at heel
      const a = Math.atan2(this.pos.x - lx, this.pos.z - lz)
      goal = this.target.set(lx + Math.sin(a) * 3.1, 0, lz + Math.cos(a) * 3.1); want = clamp(0.9 + (d - 3.8) * 0.65, 0.9, 5.4); this.idleT = 0
      this.setAct(ACT.STAND); this.lookRef = null
    } else {
      // near enough: it settles, watches you, sits, and lies down if you stay put; it comes in close if you crouch to it
      const crouched = lead === c.me && (c.mePosture === 'crouch' || c.mePosture === 'sit') && d < 6
      if (crouched && this.stillT > 0.6 && d > 1.5) { goal = this.target.set(lx + Math.sin(c.meYaw) * 0.9, 0, lz + Math.cos(c.meYaw) * 0.9); want = 2.2; this.idleT = 0 }
      else if (crouched && this.stillT > 0.6) { this.drive(dt, null, 0); this.setAct(ACT.GREET); this.faceTo(lx, lz, dt); return }
      else { this.hold(dt, 3, ACT.SIT, ACT.LIE, lead); return }
    }
    this.drive(dt, goal, want)
  }

  /** stay put: stand, sit after `sitAfter` s, lie down (or sleep) a while later; looks at `look` */
  private hold(dt: number, sitAfter: number, sitAct: number, lieAct: number, look?: Person) {
    this.idleT += dt; this.goal = null
    this.drive(dt, null, 0)
    if (look) { this.faceTo(look.x, look.z, dt * 0.35); this.lookRef = this.lookV.set(look.x, (look.y ?? 0) + 1.3, look.z) } else this.lookRef = null
    const a = this.idleT > sitAfter + 22 ? lieAct : this.idleT > sitAfter ? sitAct : ACT.STAND
    if (a !== this.act) this.setAct(a)
    if (lieAct === ACT.SLEEP && this.idleT > 6) this.setAct(ACT.SLEEP)
  }

  /** the independent life: wander, sniff, watch, rest, scratch, play, now and then come over */
  private wild(dt: number, now: number, c: Ctx, near: Person, dNear: number) {
    if (this.st === 'walk') {
      this.walkT += dt
      const g = this.goal, arrived = !g || Math.hypot(g.x - this.pos.x, g.z - this.pos.z) < 0.55
      if (arrived || this.walkT > 30 || this.stuckN >= 1) {
        const a = this.after; this.after = null; this.st = 'think'; this.goal = null
        if (a && arrived) { a(); return }
        this.stuckN = 0
      } else { this.drive(dt, g, this.goalSpeed); return }
    }
    if (this.st === 'play') { // zoomies: a few quick laps close by
      this.playLeft -= dt
      if (this.playLeft <= 0 || this.stuckN >= 1) { this.stuckN = 0; this.beginDo(ACT.STAND, 2.0); return }
      if (!this.goal || Math.hypot(this.goal.x - this.pos.x, this.goal.z - this.pos.z) < 0.7) { const g = this.randomGoal(this.playAnchor, 1.5, 4.5); this.goal = (g ?? this.playAnchor).clone() }
      this.drive(dt, this.goal, 5.4); return
    }
    // ---- decide something new
    this.idleT = 0; this.stuckN = 0; this.goal = null; this.lookRef = null
    if (dNear > 95) { this.placeNear(near); return }
    if (dNear > 52) { const g = this.randomGoal(near, 8, 20); if (g) { this.go(g, 2.8, null); return } } // never lose you
    const opts: [number, string, () => void][] = []
    const W = (w: number, name: string, fn: () => void) => { if (name !== this.lastPick) opts.push([w, name, fn]) }
    const night = c.night
    W(26, 'wander', () => { const g = this.randomGoal(this.pos, 6, 20); if (g) this.go(g, Math.random() < 0.25 ? 2.3 : 1.1, null); else this.beginDo(ACT.STAND, 2) })
    W(14, 'sniff', () => this.beginDo(ACT.SNIFF, rr(3, 6)))
    W(12, 'flower', () => { const s = this.pickNear(c.spots, 30); if (s) this.go(new THREE.Vector3(s.x, 0, s.z), 1.2, () => this.beginDo(ACT.SNIFF, rr(3, 5), s)); else this.beginDo(ACT.SNIFF, 3) })
    W(9, 'tree', () => {
      const t = this.pickTree(c.trees)
      if (!t) { this.beginDo(ACT.SNIFF, 3); return }
      const a = Math.atan2(this.pos.x - t.x, this.pos.z - t.z), look = new THREE.Vector3(t.x, 0.3, t.z)
      this.go(new THREE.Vector3(t.x + Math.sin(a) * (t.r + 0.6), 0, t.z + Math.cos(a) * (t.r + 0.6)), 1.3, () => this.beginDo(ACT.SNIFF, rr(3, 5), look))
    })
    W(15, 'watch', () => this.beginDo(ACT.WATCH, rr(6, 14), new THREE.Vector3(this.pos.x + rr(-8, 8), 1.0, this.pos.z + rr(-8, 8))))
    W(10 + night * 30, 'rest', () => this.beginDo(ACT.LIE, rr(12, 30), null, Math.random() < 0.35 + night * 0.5 ? () => this.beginDo(ACT.SLEEP, rr(25, 60)) : null))
    W(7, 'scratch', () => this.beginDo(ACT.SCRATCH, rr(2.6, 4)))
    W(8, 'play', () => { if (Math.random() < 0.5) { this.st = 'play'; this.playLeft = rr(4, 6); this.playAnchor.copy(this.pos); this.setAct(ACT.STAND) } else this.beginDo(ACT.PLAY, rr(2.5, 4)) })
    const bug = this.pickNear(c.butterflies, 14); if (bug) W(11, 'bugs', () => this.beginDo(ACT.WATCH, rr(5, 9), bug))
    if (now > this.nextAsk && dNear < 45) W(40, 'ask', () => { // come over and ask for attention
      this.nextAsk = now + rr(45, 90)
      const a = Math.atan2(this.pos.x - near.x, this.pos.z - near.z), look = new THREE.Vector3(near.x, (near.y ?? 0) + 1.2, near.z)
      this.go(new THREE.Vector3(near.x + Math.sin(a) * 1.9, 0, near.z + Math.cos(a) * 1.9), 3.0, () => { this.beginDo(ACT.GREET, rr(5, 8), look); sound.pup('yip', dNear); this.joy = 1 })
    })
    if (!opts.length) { this.lastPick = ''; this.beginDo(ACT.STAND, 2); return }
    let sum = 0; for (const o of opts) sum += o[0]
    let r = Math.random() * sum, pick = opts[0]
    for (const o of opts) { r -= o[0]; if (r <= 0) { pick = o; break } }
    this.lastPick = pick[1]; pick[2]()
  }
  private go(g: THREE.Vector3, speed: number, after: (() => void) | null) { this.goal = g.clone(); this.goalSpeed = speed; this.after = after; this.st = 'walk'; this.walkT = 0; this.setAct(ACT.STAND); this.stuckAt.copy(this.pos); this.stuckT = 0; this.stuckN = 0 }
  private pickNear(list: THREE.Vector3[], r: number): THREE.Vector3 | null {
    let best: THREE.Vector3 | null = null, n = 0
    for (const v of list) if (Math.hypot(v.x - this.pos.x, v.z - this.pos.z) < r && this.valid(v.x, v.z) && Math.random() < 1 / ++n) best = v
    return best
  }
  private pickTree(list: Solid[]): Solid | null {
    let best: Solid | null = null, n = 0
    for (const t of list) if (t.r > 0.3 && Math.hypot(t.x - this.pos.x, t.z - this.pos.z) < 30 && this.valid(t.x, t.z) && Math.random() < 1 / ++n) best = t
    return best
  }
  private placeNear(p: Person) {
    for (let i = 0; i < 14; i++) { const a = i * 0.9, x = p.x + Math.sin(a) * 6, z = p.z + Math.cos(a) * 6; if (this.valid(x, z)) { this.pos.set(x, height(x, z), z); this.speed = 0; this.goal = null; this.st = 'think'; return } }
  }
  private faceTo(x: number, z: number, dt: number) { this.yaw += angDiff(this.yaw, Math.atan2(x - this.pos.x, z - this.pos.z)) * (1 - Math.exp(-dt * 4)) }

  /** the one place the dog moves: head for `goal` at `want` m/s (or stop), turning first, around the solids, never into water */
  private drive(dt: number, goal: THREE.Vector3 | null, want: number) {
    let sp = want
    if (goal && want > 0) {
      const dx = goal.x - this.pos.x, dz = goal.z - this.pos.z, dist = Math.hypot(dx, dz), a = Math.atan2(dx, dz), err = Math.abs(angDiff(this.yaw, a))
      if (dist < 0.4) sp = 0
      this.yaw += angDiff(this.yaw, a) * (1 - Math.exp(-dt * (sp > 2.5 ? 7 : 5)))
      if (err > 1.0) sp *= 0.25
      sp = Math.min(sp, dist * 4 + 0.3)
    } else sp = 0
    const k = sp > this.speed ? 5 : 8
    this.speed = Math.abs(sp - this.speed) < k * dt ? sp : this.speed + Math.sign(sp - this.speed) * k * dt
    if (this.speed > 0.03) {
      const step = this.speed * dt
      let nx = this.pos.x + Math.sin(this.yaw) * step, nz = this.pos.z + Math.cos(this.yaw) * step
      for (const s of this.solids) { const dx = nx - s.x, dz = nz - s.z, m = s.r + 0.24; if (dx * dx + dz * dz < m * m) { const d = Math.hypot(dx, dz) || 0.001; nx = s.x + (dx / d) * m; nz = s.z + (dz / d) * m } }
      if (waterDepth(nx, nz) < 0.2 && Math.hypot(nx, nz) < WORLD.walk && Math.abs(height(nx, nz) - this.pos.y) < Math.max(step, 0.01) * 1.2) { this.pos.x = nx; this.pos.z = nz } else this.speed = 0
    }
    // stuck (a hedge, a fence line, the far side of the water)? count it, so the brain can give up on the goal
    if (goal && want > 0.5) {
      this.stuckT += dt
      if (this.stuckT > 1.6) { this.stuckN = Math.hypot(this.pos.x - this.stuckAt.x, this.pos.z - this.stuckAt.z) < 0.25 ? this.stuckN + 1 : 0; this.stuckAt.copy(this.pos); this.stuckT = 0 }
    } else { this.stuckT = 0; this.stuckAt.copy(this.pos) }
  }

  /* ================================================================== animation ================================================================== */

  private animate(dt: number, c: Ctx) {
    const B = this.bones, w = this.w, t = this.clock, a = this.act
    this.group.position.copy(this.pos); this.group.rotation.y = this.yaw
    // ---- weights from the activity
    const still = this.vS < 0.2
    const tSit = (a === ACT.SIT || a === ACT.WATCH || a === ACT.SCRATCH || a === ACT.PET || (a === ACT.GREET && still)) ? 1 : 0
    const tLie = (a === ACT.LIE || a === ACT.SLEEP) ? 1 : 0
    w.sit = damp(w.sit, tSit * (1 - tLie), 5.5, dt); w.lie = damp(w.lie, tLie, 3.2, dt); w.sleep = damp(w.sleep, a === ACT.SLEEP ? 1 : 0, 1.4, dt)
    w.down = damp(w.down, (a === ACT.SNIFF || a === ACT.PICKUP || a === ACT.DROP) ? 1 : a === ACT.SLEEP ? 0.8 : a === ACT.LIE ? 0.15 : 0, a === ACT.PICKUP || a === ACT.DROP ? 9 : 5, dt)
    w.scratch = damp(w.scratch, a === ACT.SCRATCH ? 1 : 0, 6, dt)
    w.bow = damp(w.bow, a === ACT.PLAY ? 1 : 0, 6, dt)
    w.alert = damp(w.alert, (a === ACT.ALERT || a === ACT.WATCH || this.st === 'react') ? 1 : 0, 7, dt)
    w.pet = damp(w.pet, a === ACT.PET ? 1 : 0, 5, dt)
    const excite = (a === ACT.GREET || a === ACT.PET || a === ACT.PLAY || a === ACT.DROP || a === ACT.CARRY || this.joy > 0) ? 1 : (this.followOn && this.vS > 0.5 ? 0.5 : 0)
    w.happy = damp(w.happy, Math.max(excite, c.me.distanceTo(this.pos) < 2.4 ? 0.55 : 0), 3, dt)
    this.joy = Math.max(0, this.joy - dt * 0.3)
    const lowPose = Math.max(w.sit, w.lie), pant = this.pantT > 0 || a === ACT.GREET || a === ACT.PLAY || a === ACT.PET ? 1 : 0

    // ---- gait: stride-matched phase (it advances with the distance really covered), so the planted paws do not slide
    const sNow = this.vS
    this.gait = sNow > (this.gait === 0 ? 1.9 : 1.6) ? (sNow > (this.gait === 2 ? 3.4 : 3.8) ? 2 : 1) : 0
    const G = GAITS[this.gait]
    this.phase = (this.phase + this.moved / G.stride) % 1
    const moveW = sm(0.1, 0.45, sNow) * (1 - lowPose)

    // ---- the ground under each paw
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw)
    LEGS.forEach((l, i) => {
      const x = this.pos.x + l.x * cy + l.z * sy, z = this.pos.z - l.x * sy + l.z * cy
      this.gh[i] = damp(this.gh[i], clamp(height(x, z) - this.pos.y, -0.25, 0.25), 14, dt)
    })

    // ---- hips: heights and tilt, with a little breath, and a spine that flexes at a gallop
    const breath = Math.sin(t * (w.sleep > 0.4 ? 1.6 : 2.4)) * (0.003 + w.lie * 0.004)
    const gal = this.gait === 2 ? moveW : 0, sw = Math.sin(this.phase * Math.PI * 2)
    const bob = Math.sin(this.phase * Math.PI * 4) * (this.gait === 0 ? 0.006 : 0.012) * moveW
    let rear = 0.4 + bob + gal * sw * 0.035 + w.bow * 0.05, front = 0.4 + bob - gal * sw * 0.035 - w.bow * 0.14
    rear = lerp(rear, 0.205, w.sit); front = lerp(front, 0.415, w.sit)
    rear = lerp(rear, 0.135, w.lie); front = lerp(front, 0.19 + breath * 2, w.lie)
    rear += (this.gh[2] + this.gh[3]) / 2 * 0.85; front += (this.gh[0] + this.gh[1]) / 2 * 0.85
    this.rearY = damp(this.rearY, rear, 22, dt); this.frontY = damp(this.frontY, front + breath, 22, dt)
    const pitch = -Math.atan2(this.frontY - this.rearY, 0.28)
    const set = (n: string, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => { const b = B.get(n)!; b.position.set(x, y, z); b.rotation.set(rx, ry, rz) }
    set('body', 0, (this.rearY + this.frontY) / 2, 0, pitch)
    set('pelvis', 0, this.rearY, -0.14 - w.sit * 0.03, pitch - 0.3 * w.sit - 0.1 * w.bow)
    set('chest', 0, this.frontY, 0.14, pitch)

    // ---- legs: foot targets, then two-bone IK from the hip to the foot
    LEGS.forEach((l, i) => {
      const bp = B.get(l.front ? 'chest' : 'pelvis')!, rot = bp.rotation.x, oz = l.front ? 0.02 : -0.01
      const hy = bp.position.y - 0.025 * Math.cos(rot) - oz * Math.sin(rot), hz = bp.position.z - 0.025 * Math.sin(rot) + oz * Math.cos(rot)
      let fz = l.z + (l.front ? 0.01 : 0), fy = this.gh[i], fx = l.x * 1.05
      // walking: planted during stance, swinging forward in the air
      const u = (this.phase + G.off[i]) % 1, A = G.duty * G.stride / 2
      const gz = u < G.duty ? A * (1 - 2 * u / G.duty) : -A + 2 * A * ((u - G.duty) / (1 - G.duty))
      const gl = u >= G.duty ? G.lift * Math.sin(Math.PI * (u - G.duty) / (1 - G.duty)) : 0
      fz += gz * moveW; fy += gl * moveW; this.toe[i] = gl * moveW
      // sitting: hind paws forward under the belly, front paws straight
      fz = lerp(fz, l.front ? l.z + 0.015 : -0.02, w.sit); fx = lerp(fx, l.front ? l.x : l.x * 1.25, w.sit)
      // lying like a sphinx: front paws stretched out, hind legs tucked to the side
      fz = lerp(fz, l.front ? 0.4 : -0.03, w.lie); fx = lerp(fx, l.front ? l.x * 0.8 : l.x * 1.7, w.lie)
      if (l.front) fz += w.bow * 0.1 // play bow
      // scratching: the right hind leg comes up to the neck and kicks
      if (i === 3 && w.scratch > 0.01) { const k = w.scratch; fz = lerp(fz, 0.16 + Math.sin(t * 20) * 0.025, k); fy = lerp(fy, 0.36 + Math.abs(Math.sin(t * 20)) * 0.04, k); fx = lerp(fx, -0.1, k) }
      this.solve(i, l, l.x, hy, hz, fx, fy + 0.008, fz)
    })

    // ---- head, neck, jaw, ears, tail, eyes
    this.look(dt, c)
    const pc = -pitch // cancel the body's tilt so the head stays level
    const dwn = w.down, lookY = clamp(this.lookYaw, -1.1, 1.1), lookP = clamp(this.lookPitch, -0.5, 0.6), sleepD = w.sleep * 0.4
    const curious = w.alert * Math.sin(t * 1.3) * 0.14, tilt = (w.alert * 0.2 + w.pet * 0.3) * Math.sin(t * 0.8)
    set('neck', 0, 0.09, 0.1, pc * 0.6 + dwn * 0.6 + lookP * 0.35 + w.lie * 0.5 + sleepD * 0.6 - w.alert * 0.12 - w.sit * 0.1, lookY * 0.45, curious)
    set('head', 0, 0.07, 0.07, pc * 0.4 + dwn * 0.55 + lookP * 0.6 + sleepD * 0.7 + w.bow * 0.1 - w.alert * 0.05, lookY * 0.55 + Math.sin(t * 0.5) * 0.08 * (1 - dwn), tilt - 0.3 * w.scratch + Math.sin(t * 0.9) * 0.02)
    const yip = this.yipT > 7.7 ? 0.28 : 0
    const mouth = Math.max(pant ? 0.12 + 0.07 * Math.sin(t * 13) : 0, yip) * (1 - w.sleep) * (this.act === ACT.CARRY || this.act === ACT.PICKUP ? 0.2 : 1)
    set('jaw', 0, -0.045, 0.03, mouth)
    this.tongue.visible = mouth > 0.06; this.tongue.scale.set(0.9, 0.35, 1.5 + mouth * 3); this.tongue.position.z = 0.07 + mouth * 0.3
    const run = sm(2.5, 5.5, sNow), flop = Math.sin(this.phase * Math.PI * 4) * 0.12 * run
    const ear = (n: string, s: number) => set(n, s * 0.07, 0.075, -0.03, -0.45 * w.alert + 0.5 * run + 0.3 * w.pet + flop + 0.2 * w.sleep, 0, s * (0.55 - 0.2 * w.alert + 0.18 * w.pet))
    ear('earL', 1); ear('earR', -1)
    // tail: low and loose when relaxed, up and wagging when pleased, still asleep, a plume at a run
    const hap = clamp(w.happy, 0, 1), wf = 4.5 + hap * 7, amp = (0.12 + hap * 0.55) * (1 - w.sleep * 0.8) * (1 - w.lie * 0.3)
    const lift = 0.18 + hap * 0.5 + run * 0.25 - w.lie * 0.25 - w.sleep * 0.2 + w.sit * 0.1
    for (let i = 1; i <= 3; i++) { const b = B.get('tail' + i)!; set('tail' + i, b.position.x, b.position.y, b.position.z, lift * (i === 1 ? 1 : 0.35), Math.sin(t * wf - i * 0.7) * amp * (0.5 + 0.2 * i), 0) }
    // eyes: blink now and then, shut asleep or when stroked, look where the head looks
    this.blinkT -= dt; if (this.blinkT <= 0) { this.blinkT = rr(2.2, 5.5); this.blink = 0.16 }
    this.blink = Math.max(0, this.blink - dt)
    const closed = Math.max(w.sleep, w.pet * 0.9, this.blink > 0 ? Math.sin((1 - this.blink / 0.16) * Math.PI) : 0, a === ACT.LIE ? w.lie * 0.4 : 0)
    this.lids.forEach((l) => { l.visible = closed > 0.06; l.scale.set(1, 0.1 + closed * 0.95, 1) })
    this.eyes.forEach((g) => g.rotation.set(clamp(this.lookPitch * 0.4, -0.3, 0.3), clamp((this.lookYaw - lookY) * 1.2 + lookY * 0.2, -0.3, 0.3), 0))
    this.group.updateMatrixWorld(true)
  }

  /** where the head and eyes point (you, the ball, a butterfly), in the dog's own frame */
  private look(dt: number, c: Ctx) {
    let tgt: THREE.Vector3 | null = this.lookRef
    if (!tgt && this.act !== ACT.SLEEP && this.act !== ACT.PICKUP && this.act !== ACT.DROP) {
      const dm = Math.hypot(c.me.x - this.pos.x, c.me.z - this.pos.z), dO = c.other ? Math.hypot(c.other.x - this.pos.x, c.other.z - this.pos.z) : 1e9
      const n = dO < dm ? c.other! : c.me
      if (Math.min(dm, dO) < 9 && this.vS < 1.5) tgt = this.lookP.set(n.x, n.y + 1.3, n.z)
    }
    let ty = 0, tp = 0
    if (tgt) {
      const dx = tgt.x - this.pos.x, dz = tgt.z - this.pos.z, dy = tgt.y - (this.pos.y + 0.55)
      ty = angDiff(this.yaw, Math.atan2(dx, dz)); tp = clamp(-Math.atan2(dy, Math.max(0.3, Math.hypot(dx, dz))), -0.6, 0.5)
      if (Math.abs(ty) > 2.2) ty = 0
    }
    if (this.act === ACT.SNIFF) { ty += Math.sin(this.clock * 0.9) * 0.4; tp = 0 }
    if (this.act === ACT.PICKUP || this.act === ACT.DROP) tp = 0
    this.lookYaw = damp(this.lookYaw, ty, 8, dt); this.lookPitch = damp(this.lookPitch, tp, 8, dt)
  }

  /** two-bone IK for one leg in the vertical plane through the hip, then write the joint angles */
  private solve(i: number, l: typeof LEGS[number], hx: number, hy: number, hz: number, fx: number, fy: number, fz: number) {
    void fx
    const B = this.bones, up = B.get(l.k + '_up')!, low = B.get(l.k + '_low')!, paw = B.get(l.k + '_paw')!
    up.position.set(hx, hy, hz)
    const dy = fy - hy, dz = fz - hz
    const D = clamp(Math.hypot(dy, dz), 0.06, L1 + L2 - 0.004), a = Math.atan2(-dz, -dy)
    const al = Math.acos(clamp((L1 * L1 + D * D - L2 * L2) / (2 * L1 * D), -1, 1)), ga = Math.acos(clamp((L2 * L2 + D * D - L1 * L1) / (2 * L2 * D), -1, 1))
    const s = l.front ? 1 : -1, aT = a + s * al, aS = a - s * ga
    up.rotation.set(aT, 0, 0); low.rotation.set(aS - aT, 0, 0)
    paw.rotation.set(-aS + (this.toe[i] > 0.02 ? 0.25 : 0), 0, 0)
  }
}
