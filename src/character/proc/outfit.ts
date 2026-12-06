import * as THREE from 'three'
import type { CharacterConfig } from './config'
import type { Mats } from './materials'
import type { Skeleton } from './skeleton'
import { ellipsoid, lathe, limb, merge, place, roundBox, torus } from './shapes'

// Clothes, shoes and accessories: each is a function that adds meshes to joints of the skeleton. Parts that share a material
// and a joint are merged, so an outfit costs a handful of draw calls.

const mesh = (g: THREE.BufferGeometry, mat: THREE.Material) => { const o = new THREE.Mesh(g, mat); o.castShadow = true; o.receiveShadow = true; return o }

/** which skin the outfit leaves visible (the skeleton only builds skin that shows) */
export const bareSkin = (c: CharacterConfig) => ({ arms: c.top.style === 'tee', legs: c.bottom.style !== 'trousers' })

export function dress(sk: Skeleton, cfg: CharacterConfig, m: Mats) {
  top(sk, cfg, m); bottom(sk, cfg, m); shoes(sk, cfg, m); accessories(sk, cfg, m)
}

/* ---------------- tops ---------------- */
function top(sk: Skeleton, cfg: CharacterConfig, m: Mats) {
  const t = cfg.top, d = sk.dim, ov = t.oversize, bd = cfg.body.build
  const hem = t.style === 'tee' ? -0.1 : t.style === 'sweater' ? -0.17 : -0.19
  const sh = d.shoulderX
  // body shell profile [halfwidth, y]: drop-shoulder, boxy and a touch bell-shaped: oversized
  const prof: [number, number][] = [
    [0.0, hem], [(sh * 0.95 + 0.012) * ov * bd, hem], [(sh * 0.98 + 0.018) * ov * bd, hem + 0.05], [(sh * 0.95 + 0.012) * ov * bd, 0.16], [(sh * 0.97 + 0.012) * bd, d.torsoLen * 0.62],
    [(sh + 0.03 * ov) * bd, d.shoulderY - 0.02], [(sh * 0.62) * bd, d.shoulderY + 0.035], [0.1, d.torsoLen + 0.005], [0.088, d.torsoLen + 0.025],
  ]
  const shell = lathe(prof, 1, 0.72, 36)
  // radius of the shell at height y (for placing things on its front)
  const rAt = (y: number) => { for (let i = 1; i < prof.length; i++) if (y <= prof[i][1]) { const a = prof[i - 1], b = prof[i], k = (y - a[1]) / (b[1] - a[1] || 1); return a[0] + (b[0] - a[0]) * k } return prof[prof.length - 1][0] }
  sk.torso.add(mesh(shell, m.top))
  const trims: THREE.BufferGeometry[] = [place(torus((sh * 0.95 + 0.012) * ov * bd, 0.014, 1, 0.72, 36), 0, hem + 0.008, 0)]
  const tops: THREE.BufferGeometry[] = []

  if (t.style === 'hoodie') {
    tops.push(place(torus(0.092, 0.027, 1, 1.12, 24), 0, d.torsoLen - 0.005, -0.008))                      // hood bunched around the neck
    tops.push(place(ellipsoid(0.115, 0.098, 0.07, 14), 0, d.torsoLen - 0.04, -0.082))                       // the hood hanging down the back
    trims.push(place(limb(0.15, 0.0045, 0.0045, 6), -0.032, d.torsoLen - 0.025, 0.1), place(limb(0.12, 0.0045, 0.0045, 6), 0.036, d.torsoLen - 0.025, 0.1))   // drawstrings
    trims.push(place(ellipsoid(0.007, 0.012, 0.007, 6), -0.032, d.torsoLen - 0.185, 0.1), place(ellipsoid(0.007, 0.012, 0.007, 6), 0.036, d.torsoLen - 0.155, 0.1))
    if (t.pocket) {
      const y = 0.015, z = rAt(y) * 0.72 + 0.006
      tops.push(place(roundBox(0.26 * ov * bd * 0.9, 0.105, 0.03, 0.02), 0, y, z, -0.12, 0, 0))
    }
  } else if (t.style === 'sweater') {
    tops.push(place(torus(0.085, 0.032, 1, 1.05, 24), 0, d.torsoLen + 0.004, 0))                           // a soft rolled neck
  } else {
    trims.push(place(torus(0.09, 0.012, 1, 1.0, 24), 0, d.torsoLen + 0.018, 0))
  }
  if (tops.length) sk.torso.add(mesh(merge(tops), m.top))
  sk.torso.add(mesh(merge(trims), m.trim))

  // sleeves: oversized, with a ribbed cuff that sits over the wrist; a tee stops above the elbow
  const full = t.style !== 'tee'
  const ru = 0.052 * ov * cfg.body.limb, rl = 0.05 * ov * cfg.body.limb
  for (let i = 0; i < 2; i++) {
    const s = i === 0 ? -1 : 1
    sk.upper[i].add(mesh(merge([limb(d.UA * (full ? 1.02 : 0.55), ru, full ? ru * 0.95 : ru * 0.9, 16), ellipsoid(ru * 0.96, ru * 0.96, ru * 0.96, 12)]), m.top))
    if (full) {
      const fl = merge([limb(d.FA * 0.92, rl, rl * 0.86, 16), ellipsoid(rl * 1.0, rl * 1.0, rl * 1.0, 10)])
      sk.lower[i].add(mesh(fl, m.top))
      sk.lower[i].add(mesh(place(torus(rl * 0.82, 0.014, 1, 1, 18), 0, -d.FA * 0.9, 0), m.trim))
    }
    void s
  }
}

/* ---------------- bottoms ---------------- */
function bottom(sk: Skeleton, cfg: CharacterConfig, m: Mats) {
  const b = cfg.bottom, d = sk.dim, hw = d.hipX
  const hips = ellipsoid(hw * 2 * 0.98 + 0.01, 0.11, 0.115, 18)
  if (b.style === 'skirt') {
    const len = 0.3 * b.length
    sk.body.add(mesh(lathe([[hw * 1.6, 0.0], [hw * 2.0, -0.03], [hw * 3.3, -len * 0.7], [hw * 3.9, -len]], 1, 0.9, 32), m.bottom))
    sk.body.add(mesh(place(hips, 0, -0.03, 0), m.bottom))
    return
  }
  sk.body.add(mesh(place(hips, 0, -0.035, 0), m.bottom))
  const hem = b.style === 'shorts' ? 0.52 : 0.985
  for (let i = 0; i < 2; i++) {
    const th = sk.thigh[i], ca = sk.calf[i]
    const thighLen = d.L1 * (b.style === 'shorts' ? 0.62 : 1.0)
    th.add(mesh(limb(thighLen, 0.083, b.style === 'shorts' ? 0.082 : 0.07, 18), m.bottom))
    if (b.style === 'shorts') continue
    ca.add(mesh(merge([ellipsoid(0.07, 0.07, 0.07, 12), limb((d.L2 - d.ankle) * hem * b.length, 0.068, 0.078, 18)]), m.bottom))
    ca.add(mesh(place(torus(0.074, 0.011, 1, 1, 20), 0, -(d.L2 - d.ankle) * hem * b.length + 0.004, 0), m.bottom))   // a turned-up hem
  }
}

/* ---------------- shoes ---------------- */
function shoes(sk: Skeleton, cfg: CharacterConfig, m: Mats) {
  const s = cfg.shoes, d = sk.dim, a = d.ankle
  for (let i = 0; i < 2; i++) {
    const upper = merge([
      place(ellipsoid(0.05, 0.056, 0.11, 16), 0, -a * 0.3, 0.04),                           // the body of the shoe, chunky and rounded
      place(ellipsoid(0.052, 0.04, 0.07, 14), 0, -a * 0.55, 0.1),                            // toe box
      place(ellipsoid(0.03, 0.03, 0.05, 10), 0, a * 0.05, -0.02),                            // collar
    ])
    const sole = place(roundBox(0.108, 0.03, 0.25, 0.014, 4), 0, -a + 0.012, 0.062)
    const acc = merge([place(roundBox(0.03, 0.006, 0.07, 0.003, 2), 0, a * 0.07 - 0.002, 0.06), place(roundBox(0.012, 0.03, 0.01, 0.005, 2), 0, -a * 0.2, -0.062)])   // tongue + heel tab
    const ft = sk.foot[i], parts = [mesh(upper, m.shoe), mesh(sole, m.sole), mesh(acc, m.accent)]
    parts.forEach((o) => o.scale.set(1.1, 1.05, 1.08)); ft.add(...parts)
    if (s.style === 'boot') ft.add(mesh(place(limb(0.1, 0.05, 0.05, 14), 0, a * 0.2, 0), m.shoe))
  }
}

/* ---------------- accessories ---------------- */
function accessories(sk: Skeleton, cfg: CharacterConfig, m: Mats) {
  const d = sk.dim, S = cfg.head.size, C = sk.face.center
  for (const id of cfg.accessories) {
    switch (id) {
      case 'hairclip': {
        const clip = merge([place(roundBox(0.03, 0.009, 0.008, 0.004, 2), 0, 0, 0), place(roundBox(0.03, 0.009, 0.008, 0.004, 2), 0.002, 0.014, 0, 0, 0, 0.25)])
        const o = mesh(clip, m.accent); o.position.set(-0.085 * S, C.y + 0.075 * S, C.z + 0.085 * S); o.rotation.set(0, -0.8, -0.55); sk.head.add(o); break
      }
      case 'glasses': {
        const g = merge([place(torus(0.026 * S, 0.0022, 1, 1, 22), -0.062 * S, 0, 0), place(torus(0.026 * S, 0.0022, 1, 1, 22), 0.062 * S, 0, 0), place(limb(0.03, 0.0018, 0.0018, 5), 0, 0.003, 0, 0, 0, Math.PI / 2)])
        g.rotateX(Math.PI / 2); const o = mesh(g, m.metal); o.position.set(0, C.y - 0.004 * S, C.z + 0.122 * S * 1.02); sk.head.add(o); break
      }
      case 'beanie': { const o = mesh(ellipsoid(0.135 * S, 0.1 * S, 0.14 * S, 20), m.top); o.position.set(0, C.y + 0.075 * S, C.z - 0.012); o.rotation.x = -0.25; sk.head.add(o); break }
      case 'scarf': sk.torso.add(mesh(merge([place(torus(0.1, 0.034, 1, 1.05, 22), 0, d.torsoLen - 0.01, 0), place(limb(0.22, 0.03, 0.026, 8), 0.04, d.torsoLen - 0.02, 0.105)]), m.trim)); break
      case 'satchel': {
        const strap = merge([place(limb(0.62, 0.012, 0.012, 6), 0, 0, 0)]); strap.rotateZ(0.8)
        const o = mesh(strap, m.accent); o.position.set(-0.18, d.torsoLen - 0.04, 0.04); sk.torso.add(o)
        const bag = mesh(roundBox(0.18, 0.13, 0.06, 0.02, 3), m.accent); bag.position.set(0.2, 0.0, 0.0); sk.torso.add(bag); break
      }
      case 'bracelet': sk.hand.forEach((h) => h.add(mesh(place(torus(0.032, 0.005, 1, 1, 14), 0, 0.01, 0), m.accent))); break
      case 'earrings': for (const s of [-1, 1]) { const o = mesh(ellipsoid(0.006, 0.006, 0.006, 6), m.metal); o.position.set(s * 0.123 * S, C.y - 0.035 * S, C.z - 0.004); sk.head.add(o) } break
    }
  }
}
