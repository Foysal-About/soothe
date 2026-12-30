import * as THREE from 'three'
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js'
import type { AvatarFrame, Look, Rig, Role } from '../character/rig'
import { assets, loadAssets } from './models'
import { Secondary } from '../character/secondary'
import { makeFeminineJog, makeFeminineWalk } from '../character/feminineWalk'
import { PACE_FIT, PACE_FIT_FEM, buildPaces, paceWeights, type PaceSet } from '../character/paces'

// A skinned human driven by real animation clips. Code only decides *which* clip, how fast (from the real ground
// speed, so feet stay planted), and how they blend. Clothes are shells cut from the body mesh, skinned to the same bones.

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const UP = new THREE.Vector3(0, 1, 0)
const sstep = (e0: number, e1: number, x: number) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t) }
const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt))
const frac = (x: number) => ((x % 1) + 1) % 1

// metres travelled per clip cycle (swim and crouch-walk; the five walking and running paces measure their own, paces.ts)
const STRIDE = { swim: 2.9, crouch: 1.5 }
// the library clips apply() blends besides the five paces (Pace_*, built at load from Walk_Loop, Jog_Fwd_Loop, Sprint_Loop)
const USED_CLIPS = new Set(['Idle_Loop', 'Sitting_Idle_Loop', 'Crouch_Idle_Loop', 'Crouch_Fwd_Loop', 'Swim_Idle_Loop', 'Swim_Fwd_Loop', 'Jump_Start', 'Jump_Loop', 'Jump_Land'])
/** pace clips per body (role and styled or not): built once, shared by every copy of that body (the partner's too) */
const paceCache = new Map<string, PaceSet>()
const HAIR: Record<string, string> = {
  short: 'Hair_Buzzed', quiff: 'Hair_SimpleParted', curly: 'Hair_SimpleParted', messy: 'Hair_Buzzed',
  long: 'Hair_Long', ponytail: 'Hair_Long', bob: 'Hair_BuzzedFemale', bun: 'Hair_Buns',
}
const REF_SKIN = { bf: new THREE.Color('#9c6e4e'), gf: new THREE.Color('#a37351') }, REF_HAIR = new THREE.Color('#8f908d') // average colour of each base texture
const tint = (target: string, ref: THREE.Color) => { const t = new THREE.Color(target); return new THREE.Color(clamp(t.r / ref.r, 0, 2.6), clamp(t.g / ref.g, 0, 2.6), clamp(t.b / ref.b, 0, 2.6)) }

const TORSO = new Set(['spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r'])
const isLeg = (b: string) => /^(thigh|calf)_/.test(b)

interface Cloth { smooth?: number; hem?: number; filter: (c: { y: number; bone: string; d: number; side: number; r: number }) => boolean; offset: number; color: string; rough?: number }

export class SkinnedHuman implements Rig {
  root = new THREE.Group()
  headWorld = new THREE.Vector3()
  height: number
  legLen = 0.93
  ready = false
  private model!: THREE.Object3D
  private mixer!: THREE.AnimationMixer
  private acts = new Map<string, THREE.AnimationAction>()
  private w = new Map<string, number>()      // smoothed clip weights
  private bones = new Map<string, THREE.Bone>()
  private rest = new Map<string, THREE.Quaternion>()
  private fingers: THREE.Bone[] = []
  footfall = 0; private stepAcc = 0
  private cycle = 0                           // shared locomotion phase 0..1, so walk and jog blend foot-to-foot
  private tSit = 0; private tLie = 0; private tCrouch = 0
  private clock = 0
  private emoteN = ''; private emoteSpring = 0
  private look = { yaw: 0, pitch: 0 }
  private role: Role; private lk: Look
  private scale: number
  private tmpQ = new THREE.Quaternion(); private tmpV = new THREE.Vector3(); private tmpV2 = new THREE.Vector3(); private tmpQ2 = new THREE.Quaternion()
  private tmpQ3 = new THREE.Quaternion(); private tmpQ4 = new THREE.Quaternion(); private tmpQ5 = new THREE.Quaternion(); private tmpV3 = new THREE.Vector3(); private tmpE = new THREE.Euler()
  private pelvisSit = 0.5
  private prevYaw = 0; private turnRate = 0; private grade = 0
  private swT = 0; private crT = 0 // swim and crouch-walk clip time, advanced by their own rate
  private styled = false                      // gf.glb: finished outfit, hair and skirt/hair spring bones (no procedural clothes)
  private paces!: PaceSet; private pw = [0, 0, 0, 0, 0]
  private settled = true                      // after a stop the legs have reached the passing phase (the idle may take over)
  private ankleH = 0.08; private ballH = 0.03 // ankle and ball-of-foot height above the floor in the idle stance (measured at build)
  private second: Secondary | null = null
  private eyes: THREE.Bone[] = []; private eyeSac = [0, 0]; private eyeNext = 1
  private owned: THREE.BufferGeometry[] = []  // geometry made for this body (clothes, rebound hair); the rest is shared with the cached model

  constructor(role: Role, look: Look) {
    this.role = role; this.lk = look
    this.styled = !!assets?.[role]
    this.scale = role === 'gf' && !this.styled ? 0.955 : 1
    this.height = this.styled ? (role === 'gf' ? 1.65 : 1.78) : role === 'gf' ? 1.69 : 1.8
    this.root.scale.setScalar(this.scale)
    if (assets) this.build(); else void loadAssets().then(() => this.build())
  }

  private build() {
    const A = assets!
    this.styled = !!A[this.role]
    if (this.styled) { this.scale = 1; this.height = this.role === 'gf' ? 1.65 : 1.78; this.root.scale.setScalar(1) }
    const src = (this.styled ? A[this.role] : this.role === 'gf' ? A.female : A.male)!
    this.model = cloneSkinned(src.scene)
    this.model.traverse((o) => {
      if ((o as THREE.Bone).isBone) { this.bones.set(o.name, o as THREE.Bone); if (/^(index|middle|ring|pinky|thumb)_0[1-3]_/.test(o.name)) this.fingers.push(o as THREE.Bone) }
      const m = o as THREE.Mesh
      if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; m.material = (m.material as THREE.Material).clone() }
    })
    this.model.updateMatrixWorld(true)
    this.bones.forEach((b, n) => this.rest.set(n, b.quaternion.clone()))

    let body: THREE.SkinnedMesh | null = null
    if (this.styled) this.setupStyled()
    this.model.traverse((o) => {
      const m = o as THREE.SkinnedMesh
      if (!this.styled && m.isSkinnedMesh && /superhero/i.test(m.name)) body = m
    })
    if (body) {
      const b = body as THREE.SkinnedMesh
      ;(b.material as THREE.MeshStandardMaterial).color.copy(tint(this.lk.skin, REF_SKIN[this.role]))
      this.dress(b)
    }
    if (!this.styled) this.addHair()
    this.mixer = new THREE.AnimationMixer(this.model)
    const key = `${this.role}:${this.styled ? 1 : 0}`
    let ps = paceCache.get(key)
    if (!ps) {
      const fem = this.styled && this.role === 'gf', rest = cloneSkinned(this.model) // built on the rest pose, before any clip has played
      let walk = A.clips.Walk_Loop, jog = A.clips.Jog_Fwd_Loop
      if (fem && A.clips.Walk_Formal_Loop) { try { walk = makeFeminineWalk(cloneSkinned(this.model), A.clips.Walk_Formal_Loop).clip } catch (e) { console.warn('feminine walk failed', e) } }
      if (fem) { try { jog = makeFeminineJog(cloneSkinned(this.model), A.clips.Jog_Fwd_Loop).clip } catch (e) { console.warn('feminine jog failed', e) } }
      ps = buildPaces(rest, A.clips.Idle_Loop, walk, jog, A.clips.Sprint_Loop, fem ? PACE_FIT_FEM : PACE_FIT); paceCache.set(key, ps)
    }
    this.paces = ps
    const clips: Record<string, THREE.AnimationClip> = {}
    for (const n of USED_CLIPS) if (A.clips[n]) clips[n] = A.clips[n] // the library has 43 clips; an action per clip would be evaluated every frame
    for (const p of ps.paces) clips[p.name] = p.clip
    for (const [n, clip] of Object.entries(clips)) {
      const a = this.mixer.clipAction(clip); a.play(); a.paused = false; a.setEffectiveWeight(0); a.setEffectiveTimeScale(0); this.acts.set(n, a)
    }
    // pelvis height in the seated pose decides where the rig sits on a plank (see Controller.legLen)
    this.acts.get('Sitting_Idle_Loop')!.setEffectiveWeight(1); this.acts.get('Sitting_Idle_Loop')!.time = 0; this.mixer.update(0)
    this.model.updateMatrixWorld(true)
    const pe = this.bones.get('pelvis')!; this.pelvisSit = pe.getWorldPosition(new THREE.Vector3()).y
    this.acts.get('Sitting_Idle_Loop')!.setEffectiveWeight(0)
    // the ankle's height when the foot is flat in the idle stance: lower than this (plus a little) means a foot is down (foot lock)
    const idle = this.acts.get('Idle_Loop')!; idle.setEffectiveWeight(1); idle.time = 0; this.mixer.update(0); this.model.updateMatrixWorld(true)
    this.ankleH = Math.min(this.bones.get('foot_l')!.getWorldPosition(new THREE.Vector3()).y, this.bones.get('foot_r')!.getWorldPosition(new THREE.Vector3()).y)
    this.ballH = Math.min(this.bones.get('ball_l')!.getWorldPosition(new THREE.Vector3()).y, this.bones.get('ball_r')!.getWorldPosition(new THREE.Vector3()).y)
    idle.setEffectiveWeight(0)
    this.root.add(this.model) // only now: measured while parented to an already placed root, the seat height would include the terrain
    this.legLen = this.pelvisSit * 2 * this.scale
    this.ready = true
  }

  /** gf.glb / bf.glb: finished outfit; gf gets hair/skirt springs (and the feminine paces, see build); both get eye bones */
  private setupStyled() {
    this.eyes = ['eye_l', 'eye_r'].map((n) => this.bones.get(n)).filter(Boolean) as THREE.Bone[]
    this.second = new Secondary(this.model, this.root)
  }

  /* ---------------- clothes cut from the body mesh ---------------- */
  private dress(body: THREE.SkinnedMesh) {
    const L = this.lk, gf = this.role === 'gf'
    const wp = (n: string) => this.bones.get(n)!.getWorldPosition(new THREE.Vector3())
    const pelvisY = wp('pelvis').y, neckY = wp('neck_01').y, kneeY = wp('calf_l').y, ankleY = wp('foot_l').y
    const shoulderL = wp('upperarm_l'), shoulderR = wp('upperarm_r')
    const sleeveLen = L.top === 'tee' ? 0.17 : 0.8
    const top: Cloth = {
      color: L.topColor, offset: L.top === 'tee' ? 0.022 : gf ? 0.046 : 0.04, rough: 0.92, smooth: gf ? 16 : 12, hem: pelvisY + 0.0,
      filter: (c) => {
        const arm = /^(upperarm|lowerarm)_/.test(c.bone)
        if (arm) return c.d < sleeveLen
        if (c.bone === 'neck_01') return c.y < neckY + 0.02 && c.r > 0.085 // trapezius slope, but not the neck itself
        return TORSO.has(c.bone) || (c.bone === 'pelvis' && c.y > pelvisY - 0.03) ? c.y > pelvisY + 0.0 && c.y < neckY + 0.04 : false
      },
    }
    const bottom: Cloth = {
      color: L.bottomColor, offset: L.bottom === 'jeans' ? 0.02 : 0.012, rough: 0.85, smooth: 3, hem: L.bottom === 'skirt' ? pelvisY - (gf ? 0.26 : 0.3) : L.bottom === 'shorts' ? kneeY + 0.1 : ankleY + 0.07,
      filter: (c) => {
        if (L.bottom === 'skirt') return (c.bone === 'pelvis' || /^thigh_/.test(c.bone)) && c.y < pelvisY + 0.2 && c.y > pelvisY - (gf ? 0.26 : 0.3)
        const base = c.bone === 'pelvis' || isLeg(c.bone) || /^foot_/.test(c.bone)
        if (!base || c.y > pelvisY + 0.2) return false
        return L.bottom === 'shorts' ? c.y > kneeY + 0.1 : c.y > ankleY + 0.07
      },
    }
    const shoes: Cloth = { color: L.shoeColor, offset: 0.012, rough: 0.7, filter: (c) => /^(foot|ball)_/.test(c.bone) && c.y < ankleY + 0.075 }
    const cut = (spec: Cloth, extra?: number) => {
      const g = body.geometry, pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv
      const si = g.attributes.skinIndex, sw = g.attributes.skinWeight, ix = g.index!
      const names = body.skeleton.bones.map((b) => b.name)
      const keep = new Int32Array(pos.count), v = new THREE.Vector3()
      for (let i = 0; i < pos.count; i++) {
        let best = 0, bw = -1
        for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; best = si.getComponent(i, k) } }
        const bone = names[best]
        v.fromBufferAttribute(pos, i).applyMatrix4(body.matrixWorld)
        const side = bone.endsWith('_r') ? shoulderR : shoulderL
        keep[i] = spec.filter({ y: v.y, bone, d: v.distanceTo(side), side: bone.endsWith('_r') ? 1 : 0, r: Math.hypot(v.x, v.z) }) ? 1 : 0
      }
      const idx: number[] = [], remap = new Map<number, number>(), P: number[] = [], N: number[] = [], U: number[] = [], SI: number[] = [], SW: number[] = [], O: number[] = [], WY: number[] = []
      const take = (i: number) => {
        let r = remap.get(i); if (r !== undefined) return r
        r = P.length / 3; remap.set(i, r)
        const o = spec.offset + (extra ?? 0)
        P.push(pos.getX(i) + nor.getX(i) * o, pos.getY(i) + nor.getY(i) * o, pos.getZ(i) + nor.getZ(i) * o)
        N.push(nor.getX(i), nor.getY(i), nor.getZ(i)); U.push(uv.getX(i), uv.getY(i)); O.push(pos.getX(i), pos.getY(i), pos.getZ(i)); WY.push(v.fromBufferAttribute(pos, i).applyMatrix4(body.matrixWorld).y)
        for (let k = 0; k < 4; k++) { SI.push(si.getComponent(i, k)); SW.push(sw.getComponent(i, k)) }
        return r
      }
      for (let t = 0; t < ix.count; t += 3) {
        const a = ix.getX(t), b = ix.getX(t + 1), c = ix.getX(t + 2)
        if (keep[a] && keep[b] && keep[c]) idx.push(take(a), take(b), take(c))
      }
      if (!idx.length) return
      // shape the shell: straight hem, and a soft silhouette instead of the muscle contours of the body underneath
      const nv = P.length / 3, nb: number[][] = Array.from({ length: nv }, () => []), edge = new Map<string, number>()
      for (let t = 0; t < idx.length; t += 3) for (let e = 0; e < 3; e++) {
        const a = idx[t + e], b = idx[t + (e + 1) % 3]; nb[a].push(b); nb[b].push(a)
        const key = a < b ? `${a}_${b}` : `${b}_${a}`; edge.set(key, (edge.get(key) ?? 0) + 1)
      }
      const border = new Uint8Array(nv); edge.forEach((n, k) => { if (n === 1) { const [a, b] = k.split('_').map(Number); border[a] = border[b] = 1 } })
      const so = Math.min(0.014, spec.offset * 0.5), sc = body.matrixWorld.elements[5] || 1
      for (let it = 0; it < (spec.smooth ?? 0); it++) {
        const Q = P.slice()
        for (let i = 0; i < nv; i++) {
          if (border[i] || !nb[i].length) continue
          let x = 0, y = 0, z = 0; for (const j of nb[i]) { x += P[j * 3]; y += P[j * 3 + 1]; z += P[j * 3 + 2] }
          const k = nb[i].length; Q[i * 3] = P[i * 3] * 0.35 + (x / k) * 0.65; Q[i * 3 + 1] = P[i * 3 + 1] * 0.35 + (y / k) * 0.65; Q[i * 3 + 2] = P[i * 3 + 2] * 0.35 + (z / k) * 0.65
          const d = (Q[i * 3] - O[i * 3]) * N[i * 3] + (Q[i * 3 + 1] - O[i * 3 + 1]) * N[i * 3 + 1] + (Q[i * 3 + 2] - O[i * 3 + 2]) * N[i * 3 + 2]
          if (d < so) { Q[i * 3] += N[i * 3] * (so - d); Q[i * 3 + 1] += N[i * 3 + 1] * (so - d); Q[i * 3 + 2] += N[i * 3 + 2] * (so - d) }
        }
        for (let i = 0; i < P.length; i++) P[i] = Q[i]
      }
      if (spec.hem !== undefined) for (let i = 0; i < nv; i++) if (border[i] && Math.abs(WY[i] - spec.hem) < 0.07) P[i * 3 + 1] += (spec.hem - WY[i]) / sc
      const ng = new THREE.BufferGeometry()
      ng.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); ng.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); ng.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2))
      ng.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4)); ng.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4)); ng.setIndex(idx)
      if (spec.smooth) ng.computeVertexNormals() // shade the soft silhouette, not the muscles underneath
      this.owned.push(ng)
      const m = new THREE.SkinnedMesh(ng, new THREE.MeshStandardMaterial({ color: spec.color, roughness: spec.rough ?? 0.9, metalness: 0 }))
      m.bind(body.skeleton, body.bindMatrix); m.castShadow = m.receiveShadow = true; m.frustumCulled = false
      body.parent!.add(m)
    }
    cut(bottom, L.bottom === 'skirt' ? 0.03 : 0); cut(top); cut(shoes)
  }

  private addHair() {
    const A = assets!, g = A.hair[HAIR[this.lk.hair] ?? (this.role === 'gf' ? 'Hair_Long' : 'Hair_SimpleParted')]
    const h = cloneSkinned(g.scene), skel = (this.model.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh).skeleton
    const names = skel.bones.map((b) => b.name)
    const meshes: THREE.SkinnedMesh[] = []
    h.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh) })
    for (const m of meshes) {
      const own = m.skeleton.bones.map((b) => names.indexOf(b.name)), si = m.geometry.attributes.skinIndex
      const ng = m.geometry.clone(), ni = ng.attributes.skinIndex as THREE.BufferAttribute
      for (let i = 0; i < ni.count; i++) for (let k = 0; k < 4; k++) ni.setComponent(i, k, Math.max(0, own[si.getComponent(i, k)]))
      m.geometry = ng; this.owned.push(ng)
      const mat = (m.material as THREE.MeshStandardMaterial).clone(); mat.color.copy(tint(this.lk.hairColor, REF_HAIR)); m.material = mat
      m.parent?.remove(m); m.bind(skel, m.bindMatrix); m.castShadow = true; m.frustumCulled = false
      this.model.add(m)
    }
  }

  /* ---------------- per frame ---------------- */
  private setClip(name: string, weight: number, time: number) {
    const a = this.acts.get(name); if (!a) return
    a.setEffectiveWeight(weight); if (weight > 0.001) a.time = ((time % a.getClip().duration) + a.getClip().duration) % a.getClip().duration
  }
  private lastHand = new THREE.Vector3(); private lastSide: 'l' | 'r' = 'r'
  private gripW = 0; private tJump = 0; private handW = 0; private ikS = new THREE.Vector3(); private ikT = new THREE.Vector3(); private ikP = new THREE.Vector3(); private ikE = new THREE.Vector3(); private ikD = new THREE.Vector3()
  private target(name: string, t: number, dt: number, k = 9) { this.w.set(name, damp(this.w.get(name) ?? 0, t, k, dt)); return this.w.get(name)! }

  apply(f: AvatarFrame) {
    if (!this.ready) return
    const dt = Math.min(f.dt ?? 1 / 60, 0.05); this.clock += dt
    const post = f.post ?? 'stand', s = Math.max(0, f.speed), rev = f.rev ? -1 : 1
    const swim = f.swim, moving = s > 0.08
    this.speedNow = s
    // how fast the body turns, from its heading: turning on the spot steps round instead of sliding the planted feet
    const yawNow = this.root.rotation.y, yr = Math.atan2(Math.sin(yawNow - this.prevYaw), Math.cos(yawNow - this.prevYaw)) / dt; this.prevYaw = yawNow
    this.turnRate = damp(this.turnRate, Math.min(8, Math.abs(yr)), 10, dt)
    this.tSit = damp(this.tSit, post === 'sit' ? 1 : 0, 5, dt)
    this.tLie = damp(this.tLie, post === 'lie' ? 1 : 0, 3.2, dt)
    this.tCrouch = damp(this.tCrouch, post === 'crouch' ? 1 : 0, 7, dt)
    const perch = post === 'perch' ? 1 : 0
    const seated = clamp(this.tSit + perch, 0, 1) // chair-sit pose is the base of both
    // a jump takes over the legs: take-off, the loop while in the air, then the landing
    const j = f.jump, hang = clamp(f.hang ?? 0, 0, 1)
    this.tJump = damp(this.tJump, j ? 1 : 0, j ? 18 : 10, dt)
    const land = (1 - swim) * (1 - seated) * (1 - this.tLie) * (1 - this.tCrouch) * (1 - this.tJump) * (1 - hang)

    // --- locomotion: five paces (paces.ts) on one shared cycle, each clip shifted so the left foot's stance lines up, so any
    // blend stays foot-to-foot; the cadence is the ground speed over the blended stride, so a planted foot moves with the ground
    const P = this.paces.paces, pw = paceWeights(s, this.pw)
    const pivot = land * (1 - sstep(0.3, 0.9, s)) * sstep(0.9, 2.4, this.turnRate)
    let stride = 0; for (let i = 0; i < 5; i++) stride += pw[i] * P[i].stride
    const rate = clamp(s / Math.max(0.3, stride), 0, 3)
    const c0 = this.cycle; let hold = 0
    if (s > 0.4 || pivot > 0.05) this.settled = false
    if (moving && s > 0.4) this.cycle = frac(this.cycle + rev * rate * dt)
    else if (pivot > 0.05) this.cycle = frac(this.cycle + clamp(0.75 + this.turnRate * 0.12, 0.75, 1.3) * dt) // short steps round on the spot
    else if (!this.settled) {
      // a stop finishes its step: the cycle carries on to the next point where the feet pass, then the idle stance takes over
      // (fading the clip out mid-stride slid both feet into the idle stance)
      const r = this.paces.rest, d = Math.min(frac((r - this.cycle) * rev), frac((r + 0.5 - this.cycle) * rev)), adv = Math.max(rate, 0.9) * dt
      if (d <= adv || land < 0.3) { this.cycle = frac(this.cycle + rev * d); this.settled = true }
      else { this.cycle = frac(this.cycle + rev * adv); hold = 1 }
    }
    const loco = Math.max(sstep(0.06, 0.4, s), hold, pivot * 0.65) // the legs' share against the idle
    this.stepAcc += Math.abs(frac(this.cycle - c0 + 0.5) - 0.5) // the cycle, unwrapped
    if (land * loco > 0.5) this.footfall = Math.floor((this.stepAcc - this.paces.strike) * 2) // two feet down per cycle, at the heel strikes
    const idleT = this.clock
    const cl = (n: string) => this.acts.get(n)!.getClip().duration

    this.acts.forEach((a) => a.setEffectiveWeight(0))
    const wI = this.target('Idle_Loop', land * (1 - loco), dt, 8)
    this.setClip('Idle_Loop', wI, idleT)
    for (let i = 0; i < 5; i++) { const p = P[i]; this.setClip(p.name, this.target(p.name, land * loco * pw[i], dt, 12), frac(this.cycle + p.off) * cl(p.name)) }

    // --- other states
    const sitW = this.target('Sitting_Idle_Loop', seated, dt, 7)
    this.setClip('Sitting_Idle_Loop', sitW, this.clock)
    const crW = this.target('Crouch_Idle_Loop', this.tCrouch * (1 - sstep(0.05, 0.3, s)), dt, 8), crF = this.target('Crouch_Fwd_Loop', this.tCrouch * sstep(0.05, 0.3, s), dt, 8)
    this.setClip('Crouch_Idle_Loop', crW, this.clock); this.crT += dt * clamp(s / STRIDE.crouch, 0.4, 1.5); this.setClip('Crouch_Fwd_Loop', crF, this.crT) // accumulated: clock × rate would scrub the clip when the rate changes
    // lying reuses the idle pose, rotated onto the ground below
    if (this.tLie > 0.01) this.setClip('Idle_Loop', Math.max(wI, this.tLie), idleT)
    const swI = this.target('Swim_Idle_Loop', swim * (1 - sstep(0.1, 0.6, s)), dt, 8), swF = this.target('Swim_Fwd_Loop', swim * sstep(0.1, 0.6, s), dt, 8)
    if (this.tJump > 0.01) {
      const jw = this.tJump * (1 - swim), st = j?.air && j.t < 0.22 ? 1 : 0, ld = j && !j.air ? 1 : 0
      this.setClip('Jump_Start', jw * st, 0.12 + (j?.t ?? 0)); this.setClip('Jump_Loop', jw * (1 - st) * (1 - ld), this.clock); this.setClip('Jump_Land', jw * ld, 0.32 - (j?.land ?? 0))
    }
    if (hang > 0.01) this.setClip('Idle_Loop', Math.max(wI, hang), idleT) // hanging: the idle body, arms and legs posed below
    this.setClip('Swim_Idle_Loop', swI, this.clock); this.swT += dt * clamp(s / STRIDE.swim, 0.5, 1.4); this.setClip('Swim_Fwd_Loop', swF, this.swT)

    // weights each ease at their own rate, so their sum can dip under 1 and three.js would mix in the bind pose (arms flare): normalise
    let total = 0; this.acts.forEach((a) => { total += a.getEffectiveWeight() })
    if (total > 1e-3 && total < 1) this.acts.forEach((a) => { const w = a.getEffectiveWeight(); if (w) a.setEffectiveWeight(w / total) })
    this.mixer.update(0)
    this.model.updateMatrixWorld(true)
    // the slope along the way the body faces: lean into a climb, sit back a little going down
    let grade = 0
    if (this.ground && land > 0.3) {
      const g = this.ground, fx = Math.sin(yawNow) * 0.6, fz = Math.cos(yawNow) * 0.6, x = this.root.position.x, z = this.root.position.z
      grade = clamp((g(x + fx, z + fz) - g(x - fx, z - fz)) / 1.2, -0.8, 0.8) * land * (moving ? 1 : 0.35)
    }
    this.grade = damp(this.grade, grade, 5, dt)
    this.overlays(f, dt, post, seated)
    this.second?.update(dt)   // hair and skirt springs, after the pose is final

    // --- whole-body placement: ground sit and lying lower / rotate the root
    const sitDrop = (this.pelvisSit - 0.1) * this.tSit
    this.model.position.y = -sitDrop + 0.13 * this.tLie
    this.model.rotation.set(-Math.PI / 2 * this.tLie, 0, 0)

    this.root.updateMatrixWorld(true)
    this.feet(dt, land * (1 - clamp(f.fly ?? 0, 0, 1)) * (f.grips ? 0 : 1))
    const head = this.bones.get('Head')!; head.getWorldPosition(this.headWorld); this.headWorld.y += 0.12
  }

  /** the right hand, where a held ball goes */
  handWorld(out: THREE.Vector3) { const h = this.bones.get('hand_r'); if (!h) return out.set(this.root.position.x, this.root.position.y + 1, this.root.position.z); h.getWorldPosition(out); return out.y += 0.03, out }

  /** aim a bone at a world direction (axis-agnostic), weight 0..1 */
  private aim = (bone: string, child: string, dir: THREE.Vector3, k: number) => {
    if (k < 0.002) return
    const b = this.bones.get(bone)!, c = this.bones.get(child)!
    const p0 = b.getWorldPosition(this.tmpV), p1 = c.getWorldPosition(this.tmpV2), cur = p1.sub(p0).normalize()
    const dq = this.tmpQ.setFromUnitVectors(cur, dir.normalize())
    const wq = b.getWorldQuaternion(this.tmpQ2); wq.premultiply(dq)
    const local = b.parent!.getWorldQuaternion(this.tmpQ3).invert().multiply(wq)
    b.quaternion.slerp(local, k); b.updateMatrixWorld(true)
  }

  private pegW = 0; private pegAt = [new THREE.Vector3(), new THREE.Vector3()]
  /** two-bone leg IK to a world ankle point (bone side 0 'l', 1 'r'), the knee forward, up and a little out (round a fuel tank) */
  private legTo(i: number, T: THREE.Vector3, w: number) {
    const s = i ? 'r' : 'l', th = this.bones.get(`thigh_${s}`)!, ca = this.bones.get(`calf_${s}`)!, ft = this.bones.get(`foot_${s}`)!
    const S = this.kS.copy(th.getWorldPosition(this.tmpV)), E0 = ca.getWorldPosition(this.tmpV2), l1 = S.distanceTo(E0), l2 = E0.distanceTo(ft.getWorldPosition(this.tmpV3))
    const to = this.kD.copy(T).sub(S); let d = to.length(); if (d < 1e-3) return
    to.multiplyScalar(1 / d); d = Math.min(d, (l1 + l2) * 0.999)
    const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a))
    const yaw = this.root.rotation.y, rx = Math.cos(yaw), rz = -Math.sin(yaw), p = this.root.position
    const out = (S.x - p.x) * rx + (S.z - p.z) * rz > 0 ? 0.35 : -0.35 // knees out on the thigh's own side
    const pole = this.kN.set(Math.sin(yaw) + rx * out, 0.3, Math.cos(yaw) + rz * out)
    const pv = this.kP.copy(pole).addScaledVector(to, -pole.dot(to)).normalize()
    const knee = this.kE.copy(S).addScaledVector(to, a).addScaledVector(pv, h)
    this.aim(`thigh_${s}`, `calf_${s}`, this.tmpV3.copy(knee).sub(S), w)
    this.aim(`calf_${s}`, `foot_${s}`, this.tmpV3.copy(T).sub(ca.getWorldPosition(this.tmpV2)), w)
  }

  ground: ((x: number, z: number) => number) | null = null
  private ikW = 0; private drop = 0
  private fp = [new THREE.Vector3(), new THREE.Vector3()]; private off = [0, 0]; private lift = [0, 0]; private ballLift = [0, 0]
  private lp = [new THREE.Vector3(), new THREE.Vector3()]; private held = [false, false]; private lw = [0, 0] // foot lock: where, held, weight
  private speedNow = 0
  private ld = [new THREE.Vector3(), new THREE.Vector3()]; private onHeel = [true, true] // the held point's pull on the ankle, and which point is held
  private fq = [new THREE.Quaternion(), new THREE.Quaternion()]; private kS = new THREE.Vector3(); private kE = new THREE.Vector3(); private kP = new THREE.Vector3(); private kD = new THREE.Vector3(); private kN = new THREE.Vector3()
  /** Foot IK on uneven ground. The clips assume a flat floor at the root's height, but the root stands on the ground under the
   *  body's centre: on a slope the uphill foot sank in and the downhill one floated. Each foot keeps its clip height above
   *  the ground under it; the hips drop as far as the lower foot needs, two-bone IK bends each leg, and a planted foot tilts
   *  to the slope. A foot that comes down is locked where it landed (in the world) until it lifts, so what is left of a stride
   *  mismatch, a stop, a turn or a partner's uneven network motion cannot slide it; it lets go if the body gets too far from it.
   *  Runs after the pose and the sit/lie placement; fades out when seated, swimming, jumping, flying or airborne. */
  private feet(dt: number, want: number) {
    const g = this.ground, root = this.root
    if (!g) return
    const ry = root.position.y
    if (Math.abs(g(root.position.x, root.position.z) - ry) > 0.35) want = 0 // in the air, or the root is not on this ground
    this.ikW = damp(this.ikW, want, want > this.ikW ? 6 : 12, dt)
    const w = this.ikW, sides = ['l', 'r'] as const
    if (w < 0.01 && Math.abs(this.drop) < 0.002) { this.drop = 0; return }
    for (let i = 0; i < 2; i++) {
      const f = this.bones.get(`foot_${sides[i]}`)!, p = f.getWorldPosition(this.fp[i])
      this.lift[i] = p.y - ry; this.off[i] = clamp(g(p.x, p.z) - ry, -0.45, 0.45)
      this.ballLift[i] = this.bones.get(`ball_${sides[i]}`)!.getWorldPosition(this.tmpV).y - ry
    }
    this.drop = damp(this.drop, Math.min(0, this.off[0], this.off[1]) * w, 14, dt)
    this.model.position.y += this.drop / (root.scale.y || 1); root.updateMatrixWorld(true)
    const yaw = root.rotation.y, fwd = this.kN.set(Math.sin(yaw), 0, Math.cos(yaw))
    for (let i = 0; i < 2; i++) {
      const s = sides[i], th = this.bones.get(`thigh_${s}`)!, ca = this.bones.get(`calf_${s}`)!, ft = this.bones.get(`foot_${s}`)!
      ft.getWorldQuaternion(this.fq[i])
      const T = ft.getWorldPosition(this.fp[i]); T.y += this.off[i] * w - this.drop
      // down: the heel (the paces carry the ankle 3-4 cm above the idle stance) or the ball (toe-off, and a run lands on it,
      // heel up). The lock holds the heel while it is down, then the ball (re-anchored where it is, so nothing jumps); the ankle
      // target keeps the clip's offset from the held point. paces.ts measures each stride with the same rule.
      const heel = this.lift[i] < this.ankleH + 0.05, down = w > 0.4 && (heel || this.ballLift[i] < this.ballH + 0.035), L = this.lp[i]
      const P = heel ? T : this.bones.get(`ball_${s}`)!.getWorldPosition(this.tmpV2), D = this.ld[i]
      if (down && (!this.held[i] || this.onHeel[i] !== heel)) {
        if (this.held[i]) L.set(P.x + D.x, 0, P.z + D.z) // heel lifted: hold the ball where the held foot has put it
        else L.set(P.x, 0, P.z)
        this.held[i] = true; this.onHeel[i] = heel
      } else if (!down) this.held[i] = false
      if (this.held[i]) D.set(L.x - P.x, 0, L.z - P.z)
      if (this.held[i] && D.lengthSq() > (this.turnRate > 0.9 ? 0.12 : 0.2 + 0.03 * this.speedNow) ** 2) this.held[i] = false // the body has gone on: step (a sprint's push-off sweeps unevenly: more slack)
      this.lw[i] = damp(this.lw[i], this.held[i] ? 1 : 0, this.held[i] ? 40 : 12, dt)
      if (this.lw[i] > 0.001) { T.x += D.x * this.lw[i]; T.z += D.z * this.lw[i] }
      // two-bone IK, the knee bending forward
      const S = this.kS.copy(th.getWorldPosition(this.tmpV)), E0 = ca.getWorldPosition(this.tmpV2), l1 = S.distanceTo(E0), l2 = E0.distanceTo(ft.getWorldPosition(this.tmpV3))
      const to = this.kD.copy(T).sub(S); let d = to.length(); if (d < 1e-3) continue
      to.multiplyScalar(1 / d); d = Math.min(d, (l1 + l2) * 0.999)
      const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a))
      const pv = this.kP.copy(fwd).addScaledVector(to, -fwd.dot(to)).normalize()
      const knee = this.kE.copy(S).addScaledVector(to, a).addScaledVector(pv, h)
      this.aim(`thigh_${s}`, `calf_${s}`, this.tmpV3.copy(knee).sub(S), w)
      this.aim(`calf_${s}`, `foot_${s}`, this.tmpV3.copy(T).sub(ca.getWorldPosition(this.tmpV2)), w)
      // the foot keeps its clip orientation, tilted onto the slope while it is on the ground
      const e = 0.25, x = T.x, z = T.z, n = this.tmpV.set(g(x - e, z) - g(x + e, z), 2 * e, g(x, z - e) - g(x, z + e)).normalize()
      const plant = w * (1 - clamp((this.lift[i] - 0.1) / 0.12, 0, 1))
      const tq = this.tmpQ.setFromUnitVectors(UP, n).slerp(this.tmpQ4.identity(), 1 - plant * 0.8).multiply(this.fq[i])
      ft.quaternion.copy(ft.parent!.getWorldQuaternion(this.tmpQ3).invert().multiply(tq)); ft.updateMatrixWorld(true)
    }
  }

  /** procedural layers on top of the clips: gaze, lean, a wave, a hug, straight legs on the ground */
  private overlays(f: AvatarFrame, dt: number, post: string, seated: number) {
    const B = (n: string) => this.bones.get(n)!
    // relaxed hands: the clips close the fingers; blend them half way back to the open rest pose
    this.fingers.forEach((b) => b.quaternion.slerp(this.rest.get(b.name)!, 0.55))
    // legs straight out when sitting on the ground (the clip is a chair)
    if (this.tSit > 0.01) for (const n of ['calf_l', 'calf_r']) B(n).quaternion.slerp(this.rest.get(n)!, this.tSit * 0.92)
    const aim = this.aim
    const yaw = this.root.rotation.y
    const toWorld = (x: number, y: number, z: number) => this.tmpV3.set(x, y, z).applyAxisAngle(UP, yaw)
    const turn = (n: string, ry: number, rx: number, rz: number) => {
      const b = B(n), q = this.tmpQ.setFromEuler(this.tmpE.set(rx, ry, rz, 'YXZ'))
      // express the rotation in the bone's parent space so it does not depend on bone axes: wq⁻¹ · (R q R⁻¹) · wq
      const wq = b.parent!.getWorldQuaternion(this.tmpQ2), rootQ = this.tmpQ3.setFromAxisAngle(UP, yaw)
      const dq = this.tmpQ4.copy(rootQ).multiply(q).multiply(rootQ.invert())
      b.quaternion.premultiply(this.tmpQ5.copy(wq).invert().multiply(dq).multiply(wq))
    }
    // breathing: the chest lifts and the shoulders rise a touch (before the arm overlays, so grips and held hands stay exact)
    if (post !== 'lie' && !f.grips && (f.fly ?? 0) < 0.5) {
      const br = (f.idleBreath - 0.5) * (1 - 0.5 * sstep(0.5, 2, f.speed))
      turn('spine_02', 0, -br * 0.025, 0); turn('clavicle_l', 0, 0, br * 0.035); turn('clavicle_r', 0, 0, -br * 0.035)
    }
    // --- emotes
    const em = f.emote
    if (em) {
      const e = Math.min(1, em.t / 0.35, (em.d - em.t) / 0.35), k = clamp(e, 0, 1)
      this.emoteN = em.n; this.emoteSpring = damp(this.emoteSpring, k, 12, dt)
    } else this.emoteSpring = damp(this.emoteSpring, 0, 8, dt)
    const k = this.emoteSpring, t = em?.t ?? 0
    if (k > 0.003) switch (this.emoteN) {
      case 'wave':
        aim('upperarm_r', 'lowerarm_r', toWorld(0.55, 0.45, 0.35), k)
        aim('lowerarm_r', 'hand_r', toWorld(0.25 + 0.55 * Math.sin(t * 9), 1, 0.15), k)
        break
      case 'hug': case 'smooch': case 'sway':
        aim('upperarm_l', 'lowerarm_l', toWorld(-0.55, 0.0, 0.8), k); aim('upperarm_r', 'lowerarm_r', toWorld(0.55, 0.0, 0.8), k)
        aim('lowerarm_l', 'hand_l', toWorld(0.7, 0.1, 0.7), k); aim('lowerarm_r', 'hand_r', toWorld(-0.7, 0.1, 0.7), k)
        break
      case 'kiss': {
        const th = clamp((t / em!.d - 0.5) / 0.22, 0, 1) // hand to the mouth, then out toward them
        aim('upperarm_r', 'lowerarm_r', toWorld(0.35, 0.3, 0.8), k)
        aim('lowerarm_r', 'hand_r', toWorld(-0.15 + 0.35 * th, 0.9 - 0.55 * th, 0.45 + 0.55 * th), k)
        break
      }
      case 'whistle':
        aim('upperarm_r', 'lowerarm_r', toWorld(0.35, 0.3, 0.8), k); aim('lowerarm_r', 'hand_r', toWorld(-0.12, 0.95, 0.4), k)
        break
      case 'throw': { // arm back and up, then through toward where it is aimed (the body already faces it)
        const w = clamp(t / (em!.d * 0.4), 0, 1), th = clamp((t / em!.d - 0.4) / 0.25, 0, 1), s = th * th * (3 - 2 * th)
        aim('upperarm_r', 'lowerarm_r', toWorld(0.5 - 0.3 * s, 0.35 * (1 - s) + 0.4 * s, -0.7 * (1 - s) * w + 0.7 * s), k)
        aim('lowerarm_r', 'hand_r', toWorld(0.4 - 0.3 * s, 0.9 * (1 - s) + 0.5 * s, -0.5 * (1 - s) * w + 0.9 * s), k)
        break
      }
      case 'offer':
        aim('upperarm_r', 'lowerarm_r', toWorld(0.3, 0.1, 0.95), k); aim('lowerarm_r', 'hand_r', toWorld(0.1, 0.25, 1), k)
        break
      case 'reach':
        aim('upperarm_r', 'lowerarm_r', toWorld(0.3, -0.6, 0.75), k); aim('lowerarm_r', 'hand_r', toWorld(0.2, -0.7, 0.7), k)
        break
    }
    // two-bone arm IK to a world point, elbows down and out (rowing, the wheel, holds on a wall, a rope, a partner's hand)
    const ik = (up: string, lo: string, hd: string, T: THREE.Vector3, side: number, w: number, poleUp = false) => {
      const S = this.ikS.copy(B(up).getWorldPosition(this.tmpV)), E0 = B(lo).getWorldPosition(this.tmpV2), H0 = B(hd).getWorldPosition(this.tmpV3)
      const l1 = S.distanceTo(E0), l2 = E0.distanceTo(H0), to = this.ikT.copy(T).sub(S)
      let d = to.length(); if (d < 1e-3) return
      to.multiplyScalar(1 / d); d = Math.min(d, (l1 + l2) * 0.995)
      const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a))
      const pole = toWorld(side * 0.55, poleUp ? 0.2 : -1, -0.25), pv = this.ikP.copy(pole).addScaledVector(to, -pole.dot(to)).normalize()
      const el = this.ikE.copy(S).addScaledVector(to, a).addScaledVector(pv, h)
      aim(up, lo, this.ikD.copy(el).sub(S), w)
      const E1 = B(lo).getWorldPosition(this.tmpV2)
      aim(lo, hd, this.ikD.copy(T).sub(E1), w)
    }
    // hanging on rock or a rope: knees bent toward the wall, one leg stepping up with the climb
    const hang = clamp(f.hang ?? 0, 0, 1)
    if (hang > 0.01) for (const [side, sx] of [['l', -1], ['r', 1]] as const) {
      const step = 0.5 + 0.5 * Math.sin(f.phase * Math.PI * 2 + (sx > 0 ? Math.PI : 0))
      aim(`thigh_${side}`, `calf_${side}`, toWorld(sx * 0.12, -0.75 + 0.45 * step, 0.45 + 0.25 * step), hang)
      aim(`calf_${side}`, `foot_${side}`, toWorld(sx * 0.06, -1, 0.05 - 0.2 * step), hang)
    }
    // both hands on two grips: oars, the wheel, holds, a rope
    this.gripW = damp(this.gripW, f.grips ? 1 : 0, f.hang ? 14 : 8, dt)
    if (this.gripW > 0.01 && f.grips) {
      const hl = B('hand_l').getWorldPosition(this.tmpV), dA = hl.distanceToSquared(f.grips[0]) + B('hand_r').getWorldPosition(this.tmpV2).distanceToSquared(f.grips[1])
      const dB = hl.distanceToSquared(f.grips[1]) + this.tmpV2.distanceToSquared(f.grips[0])
      const gl = (f.hang ? true : dA <= dB) ? f.grips[0] : f.grips[1], gr = (f.hang ? true : dA <= dB) ? f.grips[1] : f.grips[0]
      ik('upperarm_l', 'lowerarm_l', 'hand_l', gl, -1, this.gripW, !!f.hang); ik('upperarm_r', 'lowerarm_r', 'hand_r', gr, 1, this.gripW, !!f.hang)
    }
    // both feet on two points (a motorcycle's footpegs, or one foot put down at a stop)
    this.pegW = damp(this.pegW, f.pegs ? 1 : 0, 9, dt)
    if (f.pegs) { this.pegAt[0].copy(f.pegs[0]); this.pegAt[1].copy(f.pegs[1]) }
    if (this.pegW > 0.01) { // each foot to the nearer point, whatever side the rig calls left
      const hl = this.bones.get('thigh_l')!.getWorldPosition(this.tmpV), sw = hl.distanceToSquared(this.pegAt[0]) > hl.distanceToSquared(this.pegAt[1])
      for (let i = 0; i < 2; i++) this.legTo(i, this.pegAt[sw ? 1 - i : i], this.pegW)
    }
    // --- flight: hovering, arms loose and low, elbows soft, one knee drawn up (arms held level read as a T-pose);
    // at speed the body lies flat, arms stretched ahead, legs trailing behind
    const fk = clamp(f.fly ?? 0, 0, 1), lean = clamp(this.root.rotation.x, 0, 1.5)
    if (fk > 0.01) {
      const ca = Math.cos(lean), sa = Math.sin(lean), ahead = clamp((lean - 0.55) / 0.6, 0, 1), hov = 1 - ahead
      const drift = Math.sin(this.clock * 1.6) * 0.08 * hov
      for (const [side, sx] of [['l', -1], ['r', 1]] as const) {
        const knee = side === 'l' ? 0.45 : 0.18 // uneven knees look relaxed, not posed
        aim(`upperarm_${side}`, `lowerarm_${side}`, toWorld(sx * (0.62 * hov + 0.16 * ahead), -0.6 * hov + ca * ahead + drift, 0.18 * hov + sa * ahead), fk)
        aim(`lowerarm_${side}`, `hand_${side}`, toWorld(sx * (0.32 * hov + 0.14 * ahead), -0.45 * hov + ca * ahead + drift, 0.6 * hov + sa * ahead), fk)
        aim(`thigh_${side}`, `calf_${side}`, toWorld(sx * 0.07, -ca, -sa + knee * hov), fk)
        aim(`calf_${side}`, `foot_${side}`, toWorld(sx * 0.05, -ca + 0.22 * ahead, -sa - knee * 1.4 * hov), fk)
      }
    }
    // one hand holding the partner's (or reaching down to pull them up); after the flight pose, so a hand held in the air is not pulled back into the wing pose
    this.handW = damp(this.handW, f.hand ? 1 : 0, 9, dt)
    if (this.handW > 0.01 && f.hand) { this.lastHand.copy(f.hand.at); this.lastSide = f.hand.side }
    if (this.handW > 0.01) { const sd = this.lastSide; ik(`upperarm_${sd}`, `lowerarm_${sd}`, `hand_${sd}`, this.lastHand, sd === 'l' ? -1 : 1, this.handW) }
    // --- gaze and lean (springs, so the head follows through)
    this.look.yaw = damp(this.look.yaw, f.lookYaw + f.p.lookX * 0.4, 6, dt); this.look.pitch = damp(this.look.pitch, f.lookPitch + f.p.lookY * -0.2, 6, dt)
    if (post !== 'lie') {
      turn('neck_01', this.look.yaw * 0.4, this.look.pitch * 0.4, 0); turn('Head', this.look.yaw * 0.6, this.look.pitch * 0.6, 0)
      if (fk > 0.01) { turn('neck_01', 0, -lean * fk * 0.35, 0); turn('Head', 0, -lean * fk * 0.45, 0) } // lift the head to look where it is going
      turn('spine_03', 0, (f.speedLean * 0.06 + this.grade * 0.3) * (1 - seated) * (1 - f.swim), -f.turnLean * 0.6)
      if (Math.abs(this.grade) > 0.01) turn('Head', 0, -this.grade * 0.15, 0) // the eyes stay on the path, not on the ground
    }
    // eyes lead the head: a little extra aim plus tiny random jumps (saccades); no clip animates them, so reset first
    if (this.eyes.length) {
      this.eyes.forEach((b) => b.quaternion.copy(this.rest.get(b.name)!))
      this.eyeNext -= dt; if (this.eyeNext < 0) { this.eyeSac = [(Math.random() - 0.5) * 0.07, (Math.random() - 0.5) * 0.05]; this.eyeNext = 0.6 + Math.random() * 2.4 }
      if (post !== 'lie') for (const e of this.eyes) turn(e.name, this.look.yaw * 0.35 + this.eyeSac[0], this.look.pitch * 0.3 + this.eyeSac[1], 0)
    }
  }

  dispose() {
    this.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) (m.material as THREE.Material)?.dispose() }) // textures stay: they belong to the cached model
    this.owned.forEach((g) => g.dispose())
    if (this.mixer) { this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.model) }
  }
}

/** Builds the rigged character; the model files load once and are shared. */
export const makeRig = (role: Role, look: Look): Rig => new SkinnedHuman(role, look)
