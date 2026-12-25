import * as THREE from 'three'
import type { CharacterConfig } from './config'
import { Face } from './face'
import type { Mats } from './materials'
import { ellipsoid, limb, lathe, merge, place } from './shapes'

/**
 * The shared humanoid skeleton: a tree of THREE.Groups named like the GLB rigs' bones, so the pose, the aim/IK helpers and
 * the couple interactions treat both kinds the same way. Rotation convention (as Momo): a positive x rotation swings a limb
 * backward; the body faces +Z; the left side is -x. Skin meshes are attached here; clothes are attached by outfit.ts.
 */
export interface Skeleton {
  body: THREE.Group            // pelvis, raised to the hip height each frame
  torso: THREE.Group           // spine: everything above the pelvis
  neck: THREE.Group; head: THREE.Group
  thigh: THREE.Group[]; calf: THREE.Group[]; foot: THREE.Group[]
  upper: THREE.Group[]; lower: THREE.Group[]; hand: THREE.Group[]
  face: FaceLike
  dim: { L1: number; L2: number; UA: number; FA: number; ankle: number; torsoLen: number; shoulderY: number; neckLen: number; hipX: number; shoulderX: number; head: number }
  byName: Map<string, THREE.Object3D>
}

/** what the rig needs from a face: a head group, its size for framing, and the per-frame expression update */
export interface FaceLike { head: THREE.Group; center: THREE.Vector3; radius: number; update(open: number, arc: number, smile: number, mouth: number, blush: number, gx: number, gy: number, brow: number): void }

export function buildSkeleton(cfg: CharacterConfig, m: Mats, naked: { arms: boolean; legs: boolean }): Skeleton {
  const b = cfg.body, k = b.limb
  const L1 = b.legLen * 0.49, ankle = 0.075, L2 = b.legLen - L1, UA = 0.275 * k, FA = 0.25 * k, torsoLen = b.torsoLen, neckLen = 0.06
  const sk = {} as Skeleton
  const G = (name: string, parent: THREE.Object3D, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.name = name; g.position.set(x, y, z); parent.add(g); byName.set(name, g); return g }
  const byName = new Map<string, THREE.Object3D>()
  sk.body = new THREE.Group(); sk.body.name = 'pelvis'; byName.set('pelvis', sk.body)
  sk.torso = G('spine_03', sk.body, 0, 0.02, 0)
  sk.neck = G('neck_01', sk.torso, 0, torsoLen, 0)
  sk.head = G('Head', sk.neck, 0, neckLen, 0)
  sk.face = new Face(cfg, m); sk.head.add(sk.face.head)
  sk.thigh = []; sk.calf = []; sk.foot = []; sk.upper = []; sk.lower = []; sk.hand = []
  const shoulderY = torsoLen - 0.06

  // neck + chest core (the clothes hide the chest; a bare-armed or low-cut outfit shows it)
  const neckMesh = new THREE.Mesh(limb(0.16, 0.044 * b.build, 0.05 * b.build, 12), m.skin); neckMesh.position.y = torsoLen + 0.05
  sk.torso.add(neckMesh)
  const core = new THREE.Mesh(lathe([[0, -0.1], [0.12, -0.08], [0.15, 0.1], [0.17, 0.3], [0.16, torsoLen - 0.04], [0.07, torsoLen + 0.01], [0, torsoLen + 0.02]], 1, 0.7, 20), m.skin)
  core.scale.x = b.build; sk.torso.add(core)

  for (const s of [-1, 1]) {
    const side = s < 0 ? 'l' : 'r'
    const th = G(`thigh_${side}`, sk.body, s * b.hip, 0, 0), ca = G(`calf_${side}`, th, 0, -L1, 0), ft = G(`foot_${side}`, ca, 0, -(L2 - ankle), 0)
    sk.thigh.push(th); sk.calf.push(ca); sk.foot.push(ft)
    if (naked.legs) {
      th.add(new THREE.Mesh(limb(L1, 0.07, 0.052, 14), m.skin)); ca.add(new THREE.Mesh(limb(L2 - ankle, 0.05, 0.036, 12), m.skin))
    }
    const ua = G(`upperarm_${side}`, sk.torso, s * b.shoulder, shoulderY, 0), la = G(`lowerarm_${side}`, ua, 0, -UA, 0), hd = G(`hand_${side}`, la, 0, -FA, 0)
    sk.upper.push(ua); sk.lower.push(la); sk.hand.push(hd)
    if (naked.arms) { ua.add(new THREE.Mesh(limb(UA, 0.04 * k, 0.034 * k, 12), m.skin)); la.add(new THREE.Mesh(limb(FA, 0.034 * k, 0.026 * k, 12), m.skin)) }
    // elbows and knees get a skin ball so a bare joint never opens a gap
    if (naked.arms) la.add(new THREE.Mesh(ellipsoid(0.037 * k, 0.037 * k, 0.037 * k, 10), m.skin))
    if (naked.legs) ca.add(new THREE.Mesh(ellipsoid(0.052, 0.052, 0.052, 10), m.skin))
    hd.add(new THREE.Mesh(handGeometry(s, k), m.skin))
  }
  sk.dim = { L1, L2, UA, FA, ankle, torsoLen, shoulderY, neckLen, hipX: b.hip, shoulderX: b.shoulder, head: cfg.head.size * 0.256 }
  sk.byName = byName
  return sk
}

/** a rounded hand: palm, thumb and four slightly curled fingers merged into one mesh (hand hangs down from the wrist at y=0) */
function handGeometry(side: number, k: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [place(ellipsoid(0.031 * k, 0.04 * k, 0.017 * k, 10), 0, -0.04 * k, 0)]
  const fl = [0.036, 0.042, 0.04, 0.032]
  fl.forEach((len, i) => {
    const x = (i - 1.5) * 0.0145 * k * side
    const f1 = limb(len * 0.55 * k, 0.0078 * k, 0.0072 * k, 6), f2 = limb(len * 0.45 * k, 0.0072 * k, 0.0062 * k, 6)
    place(f1, x, -0.075 * k, 0.002, 0.18, 0, 0)
    place(f2, x, -0.075 * k - len * 0.5 * k, 0.012 * k, 0.55, 0, 0)
    parts.push(f1, f2)
  })
  const th = limb(0.034 * k, 0.0095 * k, 0.0075 * k, 6); place(th, -side * 0.026 * k, -0.034 * k, 0.012 * k, 0.5, 0, -side * 0.7 * -1)
  parts.push(th)
  return merge(parts)
}
