import * as THREE from 'three'
import type { RealSkeleton } from './anatomy'
import type { Extracted, V3 } from './sdf'

/**
 * Skin weights without a modelling tool: every vertex starts fully on the bone its flesh belongs to (the nearest primitive's
 * bone), and near a joint it shares weight with the bone across that joint by how far past the joint it sits along the
 * limb. Far from any joint a vertex stays rigid, so elbows bend, shoulders roll and the buttocks follow the thigh, while
 * the chest stays still when an arm swings.
 */
export interface Joint { parent: string; child: string; c: V3; axis: V3; r: number; side: number }

const sstep = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

export function joints(sk: RealSkeleton): Joint[] {
  const out: Joint[] = [], v = new THREE.Vector3(), w = new THREE.Vector3()
  const pos = (n: string) => sk.byName.get(n)!.getWorldPosition(new THREE.Vector3())
  const J = (parent: string, child: string, r: number, side = 0, center?: THREE.Vector3, next?: string) => {
    const c = center ?? pos(child)
    const kid = next ? pos(next) : null
    if (kid) v.copy(kid).sub(pos(child)); else v.copy(pos(child)).sub(pos(parent))
    w.copy(v).normalize()
    out.push({ parent, child, c: [c.x, c.y, c.z], axis: [w.x, w.y, w.z], r, side })
  }
  J('pelvis', 'spine_03', 0.085, 0, pos('spine_03').add(new THREE.Vector3(0, 0.07, 0)), 'neck_01')
  J('spine_03', 'neck_01', 0.035, 0, undefined, 'Head')
  J('neck_01', 'Head', 0.035, 0, pos('Head').add(new THREE.Vector3(0, -0.01, 0)))
  for (const s of [-1, 1]) {
    const sd = s < 0 ? 'l' : 'r'
    J('pelvis', `thigh_${sd}`, 0.07, s, pos(`thigh_${sd}`).add(new THREE.Vector3(0, -0.02, 0)), `calf_${sd}`)
    J(`thigh_${sd}`, `calf_${sd}`, 0.062, 0, undefined, `foot_${sd}`)
    J(`calf_${sd}`, `foot_${sd}`, 0.03)
    J('spine_03', `upperarm_${sd}`, 0.05, s, pos(`upperarm_${sd}`).add(new THREE.Vector3(s * 0.012, -0.01, 0)), `lowerarm_${sd}`)
    J(`upperarm_${sd}`, `lowerarm_${sd}`, 0.045, 0, undefined, `hand_${sd}`)
    J(`lowerarm_${sd}`, `hand_${sd}`, 0.022, 0, pos(`hand_${sd}`).add(new THREE.Vector3(0, -0.006, 0)), `middle_01_${sd}`)
    for (const f of ['index', 'middle', 'ring', 'pinky', 'thumb']) {
      const T = f === 'thumb'
      J(`hand_${sd}`, `${f}_01_${sd}`, T ? 0.016 : 0.011, 0, undefined, `${f}_02_${sd}`)
      J(`${f}_01_${sd}`, `${f}_02_${sd}`, T ? 0.01 : 0.008, 0, undefined, `${f}_03_${sd}`)
      J(`${f}_02_${sd}`, `${f}_03_${sd}`, T ? 0.008 : 0.0065)
    }
  }
  return out
}

/** four bone indices and weights per vertex */
export function weights(pos: ArrayLike<number>, owner: string[], js: Joint[], index: Map<string, number>) {
  const n = owner.length, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4)
  const by = new Map<string, Joint[]>()
  for (const j of js) { for (const b of [j.parent, j.child]) { if (!by.has(b)) by.set(b, []); by.get(b)!.push(j) } }
  const acc = new Map<string, number>()
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], own = owner[i] || 'pelvis'
    acc.clear(); let keep = 1
    for (const j of by.get(own) ?? []) {
      if (j.side && sstep(-0.012, 0.025, j.side * x) <= 0) continue
      const gate = j.side ? sstep(-0.012, 0.025, j.side * x) : 1
      const dx = x - j.c[0], dy = y - j.c[1], dz = z - j.c[2], dist = Math.hypot(dx, dy, dz)
      const att = (1 - sstep(1.4 * j.r, 2.8 * j.r, dist)) * gate
      if (att <= 0) continue
      const t = sstep(-1, 1, (dx * j.axis[0] + dy * j.axis[1] + dz * j.axis[2]) / j.r)
      const other = own === j.parent ? j.child : j.parent, give = (own === j.parent ? t : 1 - t) * att
      if (give <= 0) continue
      acc.set(other, (acc.get(other) ?? 0) + give); keep -= give
    }
    acc.set(own, Math.max(0, keep) + (acc.get(own) ?? 0))
    const top = [...acc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4)
    const sum = top.reduce((s, e) => s + e[1], 0) || 1
    top.forEach(([b, w], k) => { si[i * 4 + k] = index.get(b) ?? 0; sw[i * 4 + k] = w / sum })
  }
  return { si, sw }
}

/** a skinned mesh from an extracted surface (bind pose positions are the geometry), bound to the rig's bones */
export function skinned(ex: Extracted, sk: RealSkeleton, skel: THREE.Skeleton, js: Joint[], mat: THREE.Material, extra?: (g: THREE.BufferGeometry) => void): THREE.SkinnedMesh {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(ex.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(ex.nrm, 3))
  g.setIndex(new THREE.BufferAttribute(ex.idx, 1))
  const index = new Map(sk.bones.map((b, i) => [b.name, i] as const))
  const { si, sw } = weights(ex.pos, ex.bone, js, index)
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4))
  extra?.(g)
  const m = new THREE.SkinnedMesh(g, mat)
  m.bind(skel, new THREE.Matrix4())
  m.castShadow = true; m.receiveShadow = true
  return m
}
