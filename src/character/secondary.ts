import * as THREE from 'three'

// Secondary motion for the styled girl (gf.glb): hair and skirt spring chains on extra bones (hair_{a..e}_NN, skirt_{k}_NN),
// verlet integration in world space. Roots follow the body, tips lag and swing. Skirt also bulges toward the leading leg.
const HAIR_STIFF = [30, 20, 14, 10, 7], SKIRT_STIFF = [20, 12, 8]
const SKIRT_PUSH = 0.18, SKIRT_LANES = 8

interface Node { b: THREE.Bone; restQ: THREE.Quaternion; dir: THREE.Vector3; len: number; k: number; skirt: boolean; lane: number; j: number; cur: THREE.Vector3; prev: THREE.Vector3; init: boolean; ph: number }

export class Secondary {
  private chains: Node[][] = []
  private colliders: { bone: THREE.Object3D; r: number; pos: THREE.Vector3 }[] = []
  private t = 0
  private footL: THREE.Object3D | null; private footR: THREE.Object3D | null; private pelvis: THREE.Object3D | null
  private legL = new THREE.Vector3(); private legR = new THREE.Vector3()
  private p = new THREE.Vector3(); private q = new THREE.Quaternion(); private d = new THREE.Vector3(); private tg = new THREE.Vector3()
  private n = new THREE.Vector3(); private w = new THREE.Vector3(); private qa = new THREE.Quaternion(); private qb = new THREE.Quaternion()
  private fa = new THREE.Vector3()
  breeze = true

  private model: THREE.Object3D; private root: THREE.Object3D
  constructor(model: THREE.Object3D, root: THREE.Object3D) {
    this.model = model; this.root = root
    model.updateMatrixWorld(true)
    const get = (n: string) => model.getObjectByName(n) as THREE.Bone | undefined
    const wlen = (a: THREE.Object3D, b: THREE.Object3D) => a.getWorldPosition(new THREE.Vector3()).distanceTo(b.getWorldPosition(new THREE.Vector3()))
    const make = (names: string[], count: number, stiff: number[], skirt: boolean, lane: number) => {
      const bones = names.map(get); if (bones.some((b) => !b)) return
      const bs = bones as THREE.Bone[]
      this.chains.push(bs.slice(0, count).map((b, j) => ({
        b, restQ: b.quaternion.clone(), dir: bs[j + 1].position.clone().normalize(), len: wlen(b, bs[j + 1]), k: stiff[j], skirt, lane, j,
        cur: new THREE.Vector3(), prev: new THREE.Vector3(), init: false, ph: Math.random() * 6.28,
      })))
    }
    for (const lane of ['a', 'b', 'c', 'd', 'e']) make([1, 2, 3, 4, 5, 6].map((j) => `hair_${lane}_0${j}`), 5, HAIR_STIFF, false, 0)
    for (let k = 0; k < SKIRT_LANES; k++) make([1, 2, 3, 4].map((j) => `skirt_${k}_0${j}`), 3, SKIRT_STIFF, true, k)
    // spheres on the spine keep hair out of the back and dress; radius just under the closest rest-pose hair tip
    for (const nm of ['spine_01', 'spine_02', 'spine_03', 'pelvis']) {
      const bone = get(nm); if (!bone) continue
      const c = bone.getWorldPosition(new THREE.Vector3()); let r = 1e9
      for (const ch of this.chains) for (const n of ch) { if (n.skirt) continue; const t = n.b.getWorldPosition(new THREE.Vector3()); if (Math.abs(t.y - c.y) < 0.25) r = Math.min(r, t.distanceTo(c)) }
      if (r < 1e8) this.colliders.push({ bone, r: r * 0.9, pos: new THREE.Vector3() })
    }
    this.footL = get('foot_l') ?? null; this.footR = get('foot_r') ?? null; this.pelvis = get('pelvis') ?? null
  }

  /** call after the animation and overlays have posed the skeleton, once per frame */
  update(dt: number) {
    if (!this.chains.length) return
    dt = Math.min(Math.max(dt, 1e-4), 1 / 30); this.t += dt
    this.model.updateMatrixWorld(true)
    for (const c of this.colliders) c.bone.getWorldPosition(c.pos)
    if (this.pelvis && this.footL && this.footR) {                 // foot offsets from the pelvis, horizontal, in character space
      this.pelvis.getWorldPosition(this.p); this.root.getWorldQuaternion(this.qb).invert()
      this.footL.getWorldPosition(this.fa).sub(this.p).applyQuaternion(this.qb); this.legL.set(this.fa.x, 0, this.fa.z)
      this.footR.getWorldPosition(this.fa).sub(this.p).applyQuaternion(this.qb); this.legR.set(this.fa.x, 0, this.fa.z)
    }
    for (const ch of this.chains) for (const n of ch) {
      const { p, q, d, tg, n: nn, w } = this
      n.b.getWorldPosition(p); n.b.parent!.getWorldQuaternion(q)
      tg.copy(n.dir).applyQuaternion(n.restQ).applyQuaternion(q).multiplyScalar(n.len).add(p)      // rest tail position
      if (n.skirt) {                                                                                // leg-driven bulge, grows toward the hem
        const a = 2 * Math.PI * n.lane / SKIRT_LANES, dx = Math.cos(a), dz = -Math.sin(a)
        const wgt = Math.max(0, this.legL.x * dx + this.legL.z * dz) + Math.max(0, this.legR.x * dx + this.legR.z * dz)
        const f = wgt * SKIRT_PUSH * (n.j + 1) / 3 * 0.5
        this.fa.set(dx * f, 0, dz * f).applyQuaternion(this.root.getWorldQuaternion(this.qa)); tg.add(this.fa)
      }
      if (!n.init || n.cur.distanceTo(tg) > 0.5) { n.cur.copy(tg); n.prev.copy(tg); n.init = true }
      nn.copy(n.cur).sub(n.prev).multiplyScalar(1 - (n.skirt ? 0.06 : 0.16))                       // inertia
      nn.add(n.cur).addScaledVector(w.copy(tg).sub(n.cur), Math.min(1, n.k * dt))                  // pull toward rest
      nn.y -= 3.0 * dt * dt * (n.skirt ? 0.4 : 1)
      if (this.breeze && !n.skirt) {                                                                // slow gusts, stronger at the tips
        const g = Math.sin(this.t * 0.9 + n.ph * 0.15) * 0.5 + Math.sin(this.t * 2.3 + n.ph) * 0.3 + 0.3
        nn.x += g * 0.35 * dt * dt * (n.j + 1); nn.z += Math.sin(this.t * 1.3 + n.ph * 0.2) * 0.25 * dt * dt * (n.j + 1)
      }
      if (!n.skirt) for (const c of this.colliders) { w.copy(nn).sub(c.pos); const dd = w.length(); if (dd < c.r) nn.copy(c.pos).addScaledVector(w.divideScalar(dd || 1), c.r) }
      d.copy(nn).sub(p).normalize()                                                                 // keep bone length
      n.prev.copy(n.cur); n.cur.copy(p).addScaledVector(d, n.len)
      d.applyQuaternion(this.qa.copy(q).invert())                                                   // to parent-local
      const base = tg.copy(n.dir).applyQuaternion(n.restQ)
      n.b.quaternion.copy(this.qb.setFromUnitVectors(base, d)).multiply(n.restQ)
      n.b.updateMatrixWorld(true)
    }
  }
}
