// A cow built in code: rounded primitives merged into one skinned mesh (one draw call) over nine rigid bones, with the
// breed's coat painted on the vertices from a seeded noise, so every animal is its own. Holsteins get black patches,
// Guernseys gold, Ayrshires red-brown; Jerseys are fawn with a dark face, Brown Swiss grey-brown with a pale muzzle.
// The pose is a handful of numbers (walk, graze, lie, look, tail, udder) set each frame by the herd (scene.ts).
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { BREEDS, type BreedId } from '../../farm/data'

/** one material for every cow (the coats are vertex colours) */
export const COW_MAT = new THREE.MeshLambertMaterial({ vertexColors: true })
const B = { ROOT: 0, BODY: 1, HEAD: 2, TAIL: 3, FL: 4, FR: 5, BL: 6, BR: 7, UDDER: 8 } as const
type B = number
/** where each bone turns (cow space, unit size, the cow faces +z) */
const PIVOT: [number, number, number][] = [[0, 0, 0], [0, 1.08, 0], [0, 1.2, 0.72], [0, 1.3, -0.98], [0.21, 0.86, 0.66], [-0.21, 0.86, 0.66], [0.21, 0.9, -0.7], [-0.21, 0.9, -0.7], [0, 0.84, -0.42]]
const PARENT = [-1, B.ROOT, B.BODY, B.BODY, B.BODY, B.BODY, B.BODY, B.BODY, B.BODY]

/** a smooth 0..1 noise from a few crossed sines (enough for patches, no texture) */
function patchNoise(x: number, y: number, z: number, s: number) {
  const a = Math.sin(x * 2.1 + s * 1.7) * Math.sin(z * 1.6 + s * 0.9 + y * 0.8), b = Math.sin(z * 3.3 - x * 1.4 + s * 2.3) * Math.sin(y * 3.1 + s * 0.4)
  const c = Math.sin((x + z) * 4.7 + s * 3.1) * 0.35
  return 0.5 + 0.38 * a + 0.3 * b + 0.12 * c
}

type Painter = (x: number, y: number, z: number) => THREE.Color
interface Part { g: THREE.BufferGeometry; bone: B; paint: Painter | string }
const C = (h: string) => new THREE.Color(h)

function sphere(sx: number, sy: number, sz: number, x: number, y: number, z: number, w = 14, h = 10) { return new THREE.SphereGeometry(1, w, h).scale(sx, sy, sz).translate(x, y, z) }
/** a limb from a to b (a tapered cylinder), its radii at the two ends */
function limb(ax: number, ay: number, az: number, bx: number, by: number, bz: number, ra: number, rb: number, seg = 8) {
  const a = new THREE.Vector3(ax, ay, az), b = new THREE.Vector3(bx, by, bz), len = a.distanceTo(b)
  const g = new THREE.CylinderGeometry(rb, ra, len, seg, 2).translate(0, len / 2, 0)
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())); g.translate(ax, ay, az)
  return g
}

/** the coat: where the patches fall, socks, belly, face and muzzle for each breed */
function coat(breed: BreedId, seed: number): { body: Painter; head: Painter; muzzle: string; hoof: string; tuft: string } {
  const b = BREEDS[breed], base = C(b.coat), out = new THREE.Color(), s = (seed % 997) * 0.37
  if (b.patch) {
    const patch = C(b.patch), thr = breed === 'holstein' ? 0.5 : 0.56
    const body: Painter = (x, y, z) => {
      const n = patchNoise(x, y, z, s), belly = y < 0.82 && Math.abs(x) < 0.3, sock = y < 0.42
      return out.copy(n > thr && !belly && !sock ? patch : base)
    }
    const head: Painter = (x, y, z) => { const blaze = Math.abs(x) < 0.07 + 0.05 * Math.sin(s) && z > 1.2; return out.copy(!blaze && patchNoise(x * 1.4, y, z, s + 5) > thr - 0.08 ? patch : base) }
    return { body, head, muzzle: breed === 'holstein' ? (seed % 3 ? '#e8b6aa' : '#2a2422') : '#e8b6aa', hoof: '#3b3330', tuft: breed === 'holstein' ? '#f1ede6' : b.patch }
  }
  // solid breeds: shading over the body, darker legs and face, a pale belly and muzzle ring
  const dark = base.clone().multiplyScalar(breed === 'jersey' ? 0.55 : 0.72), pale = base.clone().lerp(C('#efe6d6'), 0.55), face = C(b.face)
  const body: Painter = (x, y, z) => {
    const n = patchNoise(x, y, z, s) - 0.5
    out.copy(base).multiplyScalar(1 + n * 0.12)
    if (y < 0.85 && Math.abs(x) < 0.28) out.lerp(pale, 0.5)
    if (y < 0.4) out.lerp(dark, 0.6)
    return out
  }
  const head: Painter = (_x, _y, z) => out.copy(breed === 'jersey' ? dark : base).lerp(face, z > 1.55 ? 0.8 : 0.15)
  return { body, head, muzzle: breed === 'jersey' ? '#2b2420' : '#3a3230', hoof: '#2e2724', tuft: breed === 'jersey' ? '#2b2420' : '#4a3d33' }
}

function buildGeometry(breed: BreedId, seed: number, sex: 'f' | 'm'): THREE.BufferGeometry {
  const k = coat(breed, seed), parts: Part[] = []
  // body: barrel, chest, rump with the hip bones showing, a little dewlap
  parts.push({ g: sphere(0.42, 0.38, 0.98, 0, 1.06, -0.02, 20, 12), bone: B.BODY, paint: k.body })
  parts.push({ g: sphere(0.38, 0.42, 0.42, 0, 1.08, 0.6, 14, 10), bone: B.BODY, paint: k.body })
  parts.push({ g: sphere(0.4, 0.36, 0.44, 0, 1.12, -0.68, 14, 10), bone: B.BODY, paint: k.body })
  for (const sx of [1, -1]) parts.push({ g: sphere(0.1, 0.08, 0.1, sx * 0.3, 1.38, -0.62, 8, 6), bone: B.BODY, paint: k.body })
  parts.push({ g: sphere(0.12, 0.2, 0.2, 0, 0.86, 0.86, 8, 6), bone: B.HEAD, paint: k.body })
  // neck and head (the head bone turns at the withers, so grazing reaches the grass)
  parts.push({ g: limb(0, 1.18, 0.68, 0, 1.28, 1.22, 0.26, 0.19, 10), bone: B.HEAD, paint: k.body })
  parts.push({ g: sphere(0.19, 0.21, 0.3, 0, 1.27, 1.38, 12, 10).rotateX(0), bone: B.HEAD, paint: k.head })
  parts.push({ g: sphere(0.16, 0.14, 0.14, 0, 1.14, 1.64, 10, 8), bone: B.HEAD, paint: k.muzzle })
  for (const sx of [1, -1]) {
    parts.push({ g: sphere(0.15, 0.045, 0.08, sx * 0.25, 1.36, 1.3, 8, 6).rotateZ(0), bone: B.HEAD, paint: k.head })
    parts.push({ g: sphere(0.035, 0.035, 0.035, sx * 0.16, 1.33, 1.5, 6, 5), bone: B.HEAD, paint: '#141110' })
    if (sex === 'm') parts.push({ g: limb(sx * 0.12, 1.45, 1.32, sx * 0.24, 1.55, 1.36, 0.04, 0.012, 6), bone: B.HEAD, paint: '#e8dcc2' })
  }
  // legs: thigh/forearm, shin, hoof
  const legs: [B, number, number, number][] = [[B.FL, 0.21, 0.86, 0.66], [B.FR, -0.21, 0.86, 0.66], [B.BL, 0.21, 0.9, -0.7], [B.BR, -0.21, 0.9, -0.7]]
  for (const [bone, x, y, z] of legs) {
    const back = z < 0
    parts.push({ g: limb(x, y + 0.1, z, x, 0.42, z + (back ? -0.04 : 0.02), back ? 0.15 : 0.12, 0.075), bone, paint: k.body })
    parts.push({ g: limb(x, 0.44, z + (back ? -0.04 : 0.02), x, 0.07, z + 0.02, 0.07, 0.06), bone, paint: k.body })
    parts.push({ g: new THREE.CylinderGeometry(0.068, 0.078, 0.08, 8).translate(x, 0.04, z + 0.03), bone, paint: k.hoof })
  }
  // tail with a tuft
  parts.push({ g: limb(0, 1.3, -0.98, 0, 0.5, -1.06, 0.035, 0.022, 6), bone: B.TAIL, paint: k.body })
  parts.push({ g: sphere(0.06, 0.13, 0.06, 0, 0.42, -1.06, 6, 6), bone: B.TAIL, paint: k.tuft })
  if (sex === 'f') { // the udder (its own bone, so it fills and empties) and four teats
    parts.push({ g: sphere(0.2, 0.15, 0.22, 0, 0.74, -0.42, 12, 8), bone: B.UDDER, paint: '#eab8ae' })
    for (const [x, z] of [[0.08, -0.33], [-0.08, -0.33], [0.08, -0.5], [-0.08, -0.5]]) parts.push({ g: new THREE.CylinderGeometry(0.02, 0.025, 0.09, 5).translate(x, 0.6, z), bone: B.UDDER, paint: '#e0a49a' })
  }
  const geos = parts.map(({ g, bone, paint }) => {
    const ng = g.index ? g.toNonIndexed() : g; if (g !== ng) g.dispose()
    for (const k of Object.keys(ng.attributes)) if (k !== 'position' && k !== 'normal') ng.deleteAttribute(k)
    const p = ng.attributes.position, n = p.count, col = new Float32Array(n * 3), si = new Uint8Array(n * 4), sw = new Uint8Array(n * 4), fixed = typeof paint === 'string' ? C(paint) : null
    for (let i = 0; i < n; i++) {
      const c = fixed ?? (paint as Painter)(p.getX(i), p.getY(i), p.getZ(i))
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; si[i * 4] = bone; sw[i * 4] = 255
    }
    ng.setAttribute('color', new THREE.BufferAttribute(col, 3)); ng.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); ng.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4, true))
    return ng
  })
  const out = mergeGeometries(geos, false)!; geos.forEach((g) => g.dispose())
  return out
}

export interface CowPose { walk: number; phase: number; head: number; headYaw: number; lie: number; tail: number; udder: number; chew: number }
export const restPose = (): CowPose => ({ walk: 0, phase: 0, head: 0, headYaw: 0, lie: 0, tail: 0, udder: 1, chew: 0 })

/** one cow: a skinned mesh (one draw call) and its bones */
export class CowRig {
  readonly mesh: THREE.SkinnedMesh
  private bones: THREE.Bone[]
  /** calves have big heads and long legs for their size */
  constructor(breed: BreedId, seed: number, sex: 'f' | 'm', calf: boolean) {
    const geo = buildGeometry(breed, seed, calf ? 'f' : sex)
    this.bones = PIVOT.map(() => new THREE.Bone())
    this.bones.forEach((b, i) => { const p = PIVOT[i], q = PARENT[i] >= 0 ? PIVOT[PARENT[i]] : [0, 0, 0]; b.position.set(p[0] - q[0], p[1] - q[1], p[2] - q[2]); if (PARENT[i] >= 0) this.bones[PARENT[i]].add(b) })
    const m = this.mesh = new THREE.SkinnedMesh(geo, COW_MAT)
    m.add(this.bones[0]); m.updateMatrixWorld(true); m.bind(new THREE.Skeleton(this.bones))
    if (calf) { this.bones[B.HEAD].scale.setScalar(1.25); this.bones[B.UDDER].scale.setScalar(0.001) }
    if (sex === 'm' && !calf) this.bones[B.BODY].scale.set(1.08, 1.04, 1.02)
    const s = BREEDS[breed].size * (calf ? 0.56 : sex === 'm' ? 1.06 : 1); m.scale.setScalar(s)
    m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.8, 0), 1.9)
    m.castShadow = true; m.receiveShadow = true
    this.calf = calf
  }
  readonly calf: boolean
  pose(p: CowPose) {
    const b = this.bones, sw = Math.sin(p.phase) * 0.42 * p.walk, lie = p.lie
    b[B.ROOT].position.y = -0.52 * lie + Math.abs(Math.cos(p.phase)) * 0.015 * p.walk
    b[B.BODY].rotation.z = Math.sin(p.phase) * 0.02 * p.walk + 0.06 * lie
    b[B.FL].rotation.x = sw * (1 - lie) + 1.55 * lie; b[B.BR].rotation.x = sw * (1 - lie) - 1.5 * lie
    b[B.FR].rotation.x = -sw * (1 - lie) + 1.55 * lie; b[B.BL].rotation.x = -sw * (1 - lie) - 1.5 * lie
    b[B.HEAD].rotation.x = p.head + Math.sin(p.chew) * 0.025; b[B.HEAD].rotation.y = p.headYaw
    b[B.TAIL].rotation.z = p.tail; b[B.TAIL].rotation.x = 0.15 + 0.1 * p.walk
    if (!this.calf) b[B.UDDER].scale.setScalar(0.75 + 0.45 * p.udder)
  }
  dispose() { this.mesh.geometry.dispose(); this.mesh.skeleton.dispose() }
}
