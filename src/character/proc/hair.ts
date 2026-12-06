import * as THREE from 'three'
import type { CharacterConfig } from './config'
import type { Face } from './face'
import type { Mats } from './materials'
import { ellipsoid, merge, place, rng, tintGeo } from './shapes'

/**
 * Hairstyles. Everything is built from soft shapes with the colour painted root-to-tip on the vertices, so the whole style is
 * one or two meshes. `sway` (if any) is a group that hangs from the head and is swung by a spring in the rig.
 */
export interface Hair { still: THREE.Group; sway: THREE.Group | null; swayLen: number }

const root = new THREE.Color(), tip = new THREE.Color(), tmp = new THREE.Color()
const dirTo = (d: THREE.Vector3) => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize())

/** one soft lock: a long ellipsoid whose root is at the origin, pointing along +y, painted root -> tip */
function lock(len: number, rad: number, from: THREE.Color, to: THREE.Color, seg = 8): THREE.BufferGeometry {
  const g = ellipsoid(rad, len / 2, rad * 0.85, seg); g.translate(0, len / 2 * 0.85, 0)
  return tintGeo(g, (_x, y) => tmp.copy(from).lerp(to, THREE.MathUtils.clamp(y / len, 0, 1)))
}
function placeLock(g: THREE.BufferGeometry, at: THREE.Vector3, dir: THREE.Vector3, roll: number): THREE.BufferGeometry {
  const q = dirTo(dir).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), roll))
  return g.applyMatrix4(new THREE.Matrix4().compose(at, q, new THREE.Vector3(1, 1, 1)))
}

/** scalp cap: the upper part of a slightly larger skull, tilted back so the forehead stays clear */
function cap(face: Face, scale: number, cover: number, from: THREE.Color, to: THREE.Color): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 36, 22, 0, Math.PI * 2, 0, cover)
  const S = face.radius / 0.128
  g.scale(0.118 * S * scale * 1.02, face.radius * scale, 0.122 * S * scale)
  g.rotateX(-0.28); g.translate(face.center.x, face.center.y + 0.004, face.center.z - 0.004)
  return tintGeo(g, (x, y, z) => tmp.copy(from).lerp(to, THREE.MathUtils.clamp((y - face.center.y) / face.radius * 0.9 + 0.1 + 0.1 * Math.sin(x * 90 + z * 40), 0, 1)))
}

/** a hanging curtain of hair around the back of the head (angles measured from straight back, towards +x) */
function curtain(face: Face, a0: number, a1: number, len: number, flare: number, wave: number, seed: number, from: THREE.Color, to: THREE.Color): THREE.BufferGeometry {
  const NU = 34, NV = 14, S = face.radius / 0.128, rx = 0.118 * S * 1.07, rz = 0.122 * S * 1.07, r = rng(seed)
  const pos: number[] = [], col: number[] = [], idx: number[] = []
  const top = face.center.y + 0.035
  for (let j = 0; j <= NV; j++) {
    const v = j / NV
    for (let i = 0; i <= NU; i++) {
      const u = i / NU, a = a0 + (a1 - a0) * u
      const edge = 1 - 0.05 * Math.abs(Math.sin(a * 3 + seed)) * v * v                 // ragged, scalloped ends
      const L = len * edge, y = top - v * L
      const grow = 1 + flare * Math.pow(v, 0.75) - 0.12 * v * v * v                      // fuller below the ears, tapering at the tips
      const w = Math.sin(v * 8.5 + a * 3 + seed) * wave * v
      pos.push(Math.sin(a) * rx * grow + w, y, -Math.cos(a) * rz * grow - 0.004 * v + w * 0.4)
      const strand = 0.5 + 0.5 * Math.sin(a * 17 + v * 3 + seed * 3) * (0.6 + 0.4 * r())
      tmp.copy(from).lerp(to, THREE.MathUtils.clamp(v * 0.9 + strand * 0.25 - 0.1, 0, 1)); col.push(tmp.r, tmp.g, tmp.b)
    }
  }
  for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { const a = j * (NU + 1) + i, b = a + 1, c = a + NU + 1, d = c + 1; idx.push(a, c, b, b, c, d) }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx)
  g.computeVertexNormals(); return g
}

export function makeHair(cfg: CharacterConfig, face: Face, m: Mats): Hair {
  const h = cfg.hair, still = new THREE.Group(), out: Hair = { still, sway: null, swayLen: 0 }
  if (h.style === 'none') return out
  root.set(h.color); tip.set(h.tip)
  m.hair.side = THREE.DoubleSide
  const S = face.radius / 0.128, C = face.center, rx = 0.118 * S, ry = face.radius, rz = 0.122 * S, r = rng(h.style === 'fluffy' ? 11 : 23)
  const parts: THREE.BufferGeometry[] = []
  const add = (g: THREE.BufferGeometry) => parts.push(g)

  if (h.style === 'fluffy') {
    // a messy, full, swept-up crop: a thick cap plus ~70 soft locks standing out of it, and a fringe falling toward one side
    add(cap(face, 1.05, 1.62, root, tip))
    const n = 150
    for (let i = 0; i < n; i++) {
      const pol = Math.acos(1 - r() * 1.05), az = r() * Math.PI * 2          // 0 = crown, ~1.45 = around the ears
      let nx = Math.sin(pol) * Math.sin(az), ny = Math.cos(pol), nz = Math.sin(pol) * Math.cos(az)
      const forehead = nz > 0.1 && pol > 0.75
      if (forehead && !h.fringe) continue
      if (nz > 0.45 && pol > 1.25) continue                                   // keep the face clear
      const size = (0.03 + 0.03 * r()) * S, p = new THREE.Vector3(nx * rx * 1.04, C.y + ny * ry * 1.02 - 0.004, C.z + nz * rz * 1.04)
      const d = new THREE.Vector3(nx, ny * 1.0 + 0.25, nz * 0.8 - 0.1)
      if (forehead) d.add(new THREE.Vector3(0.18 + 0.3 * (r() - 0.3), -0.85, 0.55)).multiplyScalar(1)        // bangs sweep down and aside
      else d.add(new THREE.Vector3(0.0, 0.1, 0.12 + 0.2 * r()))               // the crown leans forward and up: fluff
      if (pol > 1.1 && Math.abs(nx) > 0.6 && nz > -0.2) d.y -= 0.2            // sideburn area stays tidy
      add(placeLock(lock(size * (forehead ? 1.0 : 1), 0.0185 * S * (0.8 + 0.5 * r()), root, tip), p, d, r() * 6))
    }
    // volume at the nape and sides so the silhouette is round and soft
    for (const s of [-1, 1]) add(placeLock(lock(0.07 * S, 0.03 * S, root, tip), new THREE.Vector3(s * rx * 0.98, C.y + ry * 0.2, C.z - rz * 0.1), new THREE.Vector3(s * 0.5, -0.8, -0.3), 0))
    add(placeLock(lock(0.08 * S, 0.04 * S, root, tip), new THREE.Vector3(0, C.y + ry * 0.2, C.z - rz * 0.95), new THREE.Vector3(0, -0.6, -0.3), 0))
  } else if (h.style === 'bun') {
    add(cap(face, 1.05, 1.7, root, tip))
    add(place(tintGeo(ellipsoid(0.06 * S, 0.055 * S, 0.06 * S, 14), (_x, y) => tmp.copy(root).lerp(tip, y * 6 + 0.5)), 0, C.y + ry * 1.05, C.z - rz * 0.35))
  } else {
    // bob / long: a cap, a soft fringe, and a hanging curtain around the back that swings
    add(cap(face, 1.055, 1.66, root, tip))
    if (h.fringe) for (let i = 0; i < 22; i++) {
      const az = (i / 21 - 0.5) * 2.3, pol = 0.78 + 0.1 * r()
      const nx = Math.sin(pol) * Math.sin(az * 0.9), ny = Math.cos(pol), nz = Math.sin(pol) * Math.cos(az * 0.9)
      const p = new THREE.Vector3(nx * rx * 1.05, C.y + ny * ry * 1.03 - 0.002, C.z + nz * rz * 1.05)
      const d = new THREE.Vector3(nx * 0.7 + (az > 0 ? 0.3 : -0.3), -0.9 + 0.1 * r(), 0.45 + 0.15 * r())            // curtain bangs: parted in the middle, falling aside
      add(placeLock(lock((0.085 + 0.025 * r()) * S, 0.02 * S, root, tip, 7), p, d, r() * 6))
    }
    const len = (h.style === 'bob' ? 0.2 : 0.43) * h.length
    const back = new THREE.Group()
    const bg = curtain(face, -2.05, 2.05, len + 0.1, h.style === 'bob' ? 0.2 : 0.3, h.style === 'bob' ? 0.004 : 0.011, 5, root, tip)
    back.add(new THREE.Mesh(bg, m.hair))
    // two lengths in front of the shoulders, so the hair frames the face
    for (const s of [-1, 1]) {
      const side = curtain(face, s > 0 ? 1.62 : -2.36, s > 0 ? 2.36 : -1.62, len * 0.62, h.style === 'bob' ? 0.1 : 0.34, 0.006, 9 + s, root, tip)
      back.add(new THREE.Mesh(side, m.hair))
    }
    out.sway = back; out.swayLen = len
    back.traverse((o) => { (o as THREE.Mesh).castShadow = true })
  }
  const mesh = new THREE.Mesh(merge(parts), m.hair); mesh.castShadow = true
  still.add(mesh)
  return out
}
