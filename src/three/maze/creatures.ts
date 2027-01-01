// The creatures' bodies: organic anatomy built from signed-distance primitives (flesh.ts), one rigid part per bone, posed
// every frame from the AI state (ai.ts). Original designs (the tall body is recoloured and rescaled per map):
//  E-14 "Tallow"     2.5 m, starved to the bone: ribs and vertebrae under grey skin, a long skull with sockets too deep
//                    for eyes, a jaw that hangs and unhinges, fingers a third too long ending in black nails. It moves
//                    like bad film: every few seconds the frames skip. Its head turns to follow you further than a neck can.
//  E-09 "Porcelain"  a glazed mannequin with a cracked, chipped face and empty eyes. Never seen moving; a new pose each time.
//  E-22 "Skitter"    an emaciated body on four spider-bent limbs, its head upside down, four eyes, a jaw that snaps.
//  The raptor        a two-metre predator: scaled hide striped dark down the back, a long skull full of teeth, a sickle
//                    claw held off the ground, a stiff tail that swings for balance.
// Their eyes throw the flashlight back: two pinpoints in the dark are often the first thing you see.
import * as THREE from 'three'
import { WATCH_POSES, angDiff, type Creature, type Crawler, type Hunter, type Watcher } from './ai'
import type { Rgb } from './config'
import { C, E, R, S, eyeMat, fleshMat, part, type Tint, type V3 } from './flesh'
import type { Prim } from '../../character/real/sdf'

type J = THREE.Object3D
type G = Record<string, THREE.BufferGeometry>
const joint = (x: number, y: number, z: number, ...kids: J[]) => { const o = new THREE.Group(); o.position.set(x, y, z); if (kids.length) o.add(...kids); return o }
const mesh = (g: THREE.BufferGeometry, m: THREE.Material, mirror = false) => { const o = new THREE.Mesh(g, m); o.castShadow = true; o.receiveShadow = true; if (mirror) o.scale.x = -1; return o }
const sm = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

/** what the mode tells a body each frame: how hard the beam is on its face, and where the player stands */
export interface Look { shine: number; px: number; pz: number }

/* ------------------------------------------------------------------ the shapes (memoised per resolution) ------------------------------------------------------------------ */

const memo = new Map<string, G>()
function once(key: string, make: () => G): G { let g = memo.get(key); if (!g) memo.set(key, g = make()); return g }
/** let every creature geometry go (leaving the mode) */
export function releaseFlesh() { for (const g of memo.values()) for (const x of Object.values(g)) x.dispose(); memo.clear() }

/** E-14's proportions (also the silhouette's) */
const TALL = { hip: 1.3, torso: 0.78, shW: 0.2, hipW: 0.1, upper: 0.5, fore: 0.58, thigh: 0.56, shin: 0.6, neck: 0.17 }
const DOLL = { hip: 0.95, torso: 0.62, shW: 0.18, hipW: 0.095, upper: 0.28, fore: 0.26, thigh: 0.41, shin: 0.41, neck: 0.11 }

/** a finger: knuckled segments curling toward -x (the palm side of a right hand), a nail or claw at the end */
function finger(at: V3, dir: V3, lens: number[], r: number, curl: number[], claw: number, out: Prim[]) {
  let [x, y, z] = at, a = 0
  for (let i = 0; i < lens.length; i++) {
    a += curl[i]; const dx = dir[0] * Math.cos(a) - Math.sin(a) * 0.9, dy = dir[1] * Math.cos(a), dz = dir[2], l = Math.hypot(dx, dy, dz)
    const nx = x + (dx / l) * lens[i], ny = y + (dy / l) * lens[i], nz = z + (dz / l) * lens[i], rr = r * (1 - i * 0.12)
    out.push(E([x, y, z], [rr * 1.18, rr * 1.18, rr * 1.18], 0.006), C([x, y, z], [nx, ny, nz], rr, rr * 0.88, 0.006))
    x = nx; y = ny; z = nz
    if (i === lens.length - 1 && claw) { const ex = x + (dx / l) * claw, ey = y + (dy / l) * claw - claw * 0.3, ez = z + (dz / l) * claw; out.push(C([x, y, z], [ex, ey, ez], rr * 0.7, 0.0015, 0.004)) }
  }
}

function tallParts(h: number): G {
  const d = TALL, f = h * 0.7, out: G = {}
  // dead grey skin over bone; extremities go blue-grey, nails black
  const skin = '#76706a'
  out.pelvis = part([E([0, 0.03, 0], [0.13, 0.085, 0.09], 0.03), E([0.1, 0.075, 0.01], [0.045, 0.04, 0.06], 0.03), E([-0.1, 0.075, 0.01], [0.045, 0.04, 0.06], 0.03), E([0, 0, -0.07], [0.06, 0.07, 0.035], 0.03),
    E([d.hipW, -0.03, 0], [0.058, 0.058, 0.058], 0.04), E([-d.hipW, -0.03, 0], [0.058, 0.058, 0.058], 0.04), S([0, -0.06, 0.06], [0.06, 0.05, 0.04], 0.03)], h, skin)
  { // the torso: a narrow waist, a ribcage you can count, vertebrae down the back
    const P: Prim[] = [C([0, 0.02, 0], [0, 0.37, 0.005], 0.09, 0.078, 0.045), E([0, 0.55, 0.01], [0.16, 0.225, 0.118], 0.055)]
    const cage = (y: number) => Math.sqrt(Math.max(0, 1 - ((y - 0.55) / 0.22) ** 2))
    for (let i = 0; i < 7; i++) for (const s of [-1, 1]) {
      const y0 = 0.44 + i * 0.043, pts = [2.75, 1.9, 1.15, 0.45].map((a) => { const y = y0 - 0.05 * (1 - a / 2.75), k = cage(y) * 1.0; return [s * 0.158 * k * Math.sin(a), y, 0.01 + 0.118 * k * Math.cos(a)] as V3 })
      for (let j = 0; j < 3; j++) P.push(C(pts[j], pts[j + 1], 0.0098, 0.009, 0.022)) // ridges under the skin, not bars
    }
    P.push(C([0, 0.42, 0.12], [0, 0.68, 0.114], 0.016, 0.02, 0.025), E([0, 0.63, 0.06], [0.12, 0.09, 0.05], 0.05))
    for (const s of [-1, 1]) {
      P.push(C([s * 0.025, 0.735, 0.1], [s * 0.19, 0.755, 0.012], 0.018, 0.016, 0.02), E([s * 0.2, 0.715, 0], [0.052, 0.058, 0.052], 0.03),
        E([s * 0.1, 0.62, -0.105], [0.065, 0.09, 0.022], 0.03, R(0.2, 0, s * 0.15)), C([0, 0.765, -0.02], [s * 0.15, 0.735, -0.02], 0.034, 0.026, 0.04))
    }
    for (let i = 0; i < 12; i++) { const y = 0.06 + i * 0.058, z = y > 0.37 ? 0.01 - 0.118 * cage(y) - 0.006 : -0.078; P.push(E([0, y, z], [0.017, 0.019, 0.019], 0.012)) }
    P.push(S([0, 0.24, 0.085], [0.055, 0.09, 0.03], 0.035)) // a belly sunk under the ribs
    out.torso = part(P, h, skin)
  }
  out.neck = part([C([0, -0.03, -0.01], [0, 0.17, 0.035], 0.046, 0.034, 0.03), C([0.03, -0.01, 0.035], [0.012, 0.16, 0.06], 0.011, 0.009, 0.015), C([-0.03, -0.01, 0.035], [-0.012, 0.16, 0.06], 0.011, 0.009, 0.015),
    E([0, 0.075, 0.058], [0.013, 0.02, 0.013], 0.01), E([0, 0.02, -0.048], [0.015, 0.02, 0.015], 0.01)], h, skin)
  { // a starved man's face: long, cheekbones like knuckles, black eyes sunk in bruised sockets, a mouth slit too wide
    const sock = (x: number, y: number, z: number) => Math.min(...[-1, 1].map((s) => Math.hypot((x - s * 0.033) / 0.03, (y - 0.051) / 0.026, (z - 0.1) / 0.03)))
    const tint: Tint = (x, y, z) => {
      if (Math.min(...[-1, 1].map((s) => Math.hypot((x - s * 0.033) / 0.017, (y - 0.05) / 0.015, (z - 0.098) / 0.012))) < 1.05) return [0.11, 0.1, 0.1] // the eyes: wet and black
      if (Math.abs(y + 0.048) < 0.011 && Math.abs(x) < 0.058 && z > 0.05) return [0.28, 0.1, 0.1] // inside the mouth
      const k = sm(2.4, 0.7, sock(x, y, z)); return [1 - 0.55 * k, 1 - 0.6 * k, 1 - 0.52 * k] // the sockets fall away into shadow
    }
    out.head = part([E([0, 0.115, -0.02], [0.088, 0.12, 0.11], 0.04), E([0, 0.02, 0.052], [0.066, 0.105, 0.066], 0.045), E([0, -0.03, 0.05], [0.058, 0.05, 0.06], 0.04), E([0, 0.083, 0.094], [0.066, 0.017, 0.022], 0.025),
      E([0.056, 0.035, 0.078], [0.022, 0.015, 0.028], 0.02), E([-0.056, 0.035, 0.078], [0.022, 0.015, 0.028], 0.02), C([0, 0.07, 0.112], [0, 0.012, 0.132], 0.009, 0.014, 0.012), E([0, 0.008, 0.13], [0.014, 0.011, 0.012], 0.01),
      E([0, -0.036, 0.1], [0.042, 0.007, 0.011], 0.01),
      S([0.033, 0.052, 0.108], [0.024, 0.021, 0.022], 0.026), S([-0.033, 0.052, 0.108], [0.024, 0.021, 0.022], 0.026), S([0.062, -0.01, 0.08], [0.02, 0.03, 0.024], 0.025), S([-0.062, -0.01, 0.08], [0.02, 0.03, 0.024], 0.025),
      S([0.083, 0.07, 0.02], [0.02, 0.04, 0.04], 0.025), S([-0.083, 0.07, 0.02], [0.02, 0.04, 0.04], 0.025), S([0.007, 0, 0.136], [0.004, 0.004, 0.006], 0.003), S([-0.007, 0, 0.136], [0.004, 0.004, 0.006], 0.003),
      S([0, -0.048, 0.085], [0.058, 0.01, 0.045], 0.006)], f, skin, tint, [[E([0.033, 0.05, 0.098], [0.016, 0.014, 0.01], 0.006)], [E([-0.033, 0.05, 0.098], [0.016, 0.014, 0.01], 0.006)]])
    const T: Prim[] = [], L: Prim[] = []
    for (let i = 0; i < 12; i++) { const a = -1.15 + (i / 11) * 2.3, x = 0.047 * Math.sin(a), z = 0.07 + 0.03 * Math.cos(a); T.push(C([x, -0.042, z], [x * 1.03, -0.064, z + 0.003], 0.0055, 0.002, 0.002)) }
    for (let i = 0; i < 11; i++) { const a = -1.05 + (i / 10) * 2.1, x = 0.04 * Math.sin(a), z = 0.063 + 0.028 * Math.cos(a); L.push(C([x, -0.026, z], [x, 0.0, z + 0.003], 0.0052, 0.002, 0.002)) }
    out.teeth = part(T, 0.0035, '#a69f8c', (_x, y) => (y > -0.047 ? [0.45, 0.3, 0.28] : null))
    const jtint: Tint = (x, y, z) => (y > -0.025 && Math.abs(x) < 0.05 && z > 0.02 ? [0.4, 0.2, 0.2] : null)
    out.jaw = part([C([0.064, 0.01, -0.005], [0.03, -0.036, 0.095], 0.016, 0.014, 0.02), C([-0.064, 0.01, -0.005], [-0.03, -0.036, 0.095], 0.016, 0.014, 0.02), E([0, -0.036, 0.104], [0.03, 0.021, 0.018], 0.02),
      E([0, -0.03, 0.065], [0.04, 0.008, 0.035], 0.02), E([0, -0.014, 0.098], [0.04, 0.007, 0.011], 0.012)], f, skin, jtint)
    out.lteeth = part(L, 0.0035, '#a69f8c', (_x, y) => (y < -0.02 ? [0.45, 0.3, 0.28] : null))
  }
  out.upper = part([E([0, 0, 0], [0.047, 0.05, 0.047], 0.03), C([0, -0.02, 0], [0, -d.upper + 0.03, 0], 0.037, 0.027, 0.03), E([0, -0.17, 0.012], [0.027, 0.1, 0.027], 0.03),
    E([0, -d.upper, -0.012], [0.031, 0.035, 0.033], 0.025), E([0, -d.upper - 0.01, -0.03], [0.017, 0.02, 0.015], 0.01)], h, skin)
  out.fore = part([C([0, 0, 0], [0, -d.fore, 0.005], 0.029, 0.018, 0.02), C([0, -0.04, -0.018], [0, -d.fore + 0.05, -0.012], 0.012, 0.009, 0.015), C([0.012, -0.06, 0.012], [0.01, -d.fore + 0.03, 0.008], 0.011, 0.009, 0.015),
    E([0, -d.fore, 0], [0.021, 0.017, 0.02], 0.015)], h, skin, (_x, y) => [1 - sm(-0.25, -0.55, y) * 0.12, 1 - sm(-0.25, -0.55, y) * 0.1, 1])
  { // hands a third too long, black nails
    const P: Prim[] = [E([0, -0.055, 0], [0.016, 0.06, 0.042], 0.02)]
    for (let i = 0; i < 4; i++) { const z = 0.03 - i * 0.02, k = i === 3 ? 0.8 : 1; finger([0, -0.11, z], [0, -1, (i - 1.5) * -0.08], [0.085 * k, 0.07 * k, 0.058 * k], 0.0095, [0.12, 0.28, 0.32], 0.026, P) }
    finger([-0.012, -0.035, 0.042], [-0.25, -0.6, 0.65], [0.05, 0.042], 0.01, [0, 0.2], 0.02, P)
    out.hand = part(P, f * 0.75, skin, (_x, y) => (y < -0.305 ? [0.18, 0.16, 0.15] : [1 - sm(-0.1, -0.3, y) * 0.25, 1 - sm(-0.1, -0.3, y) * 0.2, 1 - sm(-0.1, -0.3, y) * 0.05]))
  }
  out.thigh = part([C([0, 0, 0], [0, -d.thigh, 0.01], 0.057, 0.039, 0.03), E([0, -0.12, 0.015], [0.044, 0.12, 0.044], 0.04), E([0, -d.thigh, 0.012], [0.04, 0.045, 0.045], 0.03), E([0, -d.thigh + 0.015, 0.05], [0.024, 0.03, 0.014], 0.015)], h, skin)
  out.shin = part([C([0, 0, 0], [0, -d.shin, 0], 0.037, 0.023, 0.025), C([0, -0.04, 0.03], [0, -d.shin + 0.06, 0.022], 0.014, 0.011, 0.015), E([0, -0.13, -0.02], [0.029, 0.09, 0.029], 0.03),
    E([0.022, -d.shin, 0], [0.016, 0.018, 0.018], 0.012), E([-0.022, -d.shin, 0], [0.016, 0.018, 0.018], 0.012)], h, skin, (_x, y) => [1 - sm(-0.3, -0.6, y) * 0.15, 1 - sm(-0.3, -0.6, y) * 0.12, 1])
  { const P: Prim[] = [E([0, -0.035, -0.025], [0.028, 0.032, 0.035], 0.02), C([0, -0.03, 0], [0, -0.05, 0.12], 0.03, 0.022, 0.03)]
    for (let i = 0; i < 5; i++) { const x = (i - 2) * 0.016; finger([x, -0.052, 0.12], [x * 0.6, -0.12, 1], [0.04 - Math.abs(i - 2) * 0.004, 0.035], 0.0095 - Math.abs(i - 2) * 0.0008, [0, 0.15], 0.012, P) }
    out.foot = part(P, f, skin, (_x, _y, z) => (z > 0.2 ? [0.3, 0.27, 0.26] : [0.85, 0.85, 0.92])) }
  return out
}

function dollParts(h: number): G {
  const d = DOLL, f = h * 0.7, out: G = {}, glaze = '#e6dfd3'
  const seam = (y0: number): Tint => (_x, y) => (Math.abs(y - y0) < 0.0045 ? [0.35, 0.32, 0.3] : null)
  out.pelvis = part([E([0, 0.02, 0], [0.14, 0.1, 0.095], 0.04), E([0.06, -0.02, -0.045], [0.07, 0.075, 0.06], 0.04), E([-0.06, -0.02, -0.045], [0.07, 0.075, 0.06], 0.04),
    E([d.hipW, -0.045, 0], [0.064, 0.064, 0.064], 0.02), E([-d.hipW, -0.045, 0], [0.064, 0.064, 0.064], 0.02)], h, glaze)
  out.torso = part([C([0, 0.03, 0], [0, 0.3, 0.01], 0.105, 0.115, 0.05), E([0, 0.44, 0.012], [0.15, 0.15, 0.095], 0.06), E([0.065, 0.47, 0.062], [0.06, 0.05, 0.035], 0.04), E([-0.065, 0.47, 0.062], [0.06, 0.05, 0.035], 0.04),
    E([0.165, 0.555, 0], [0.058, 0.054, 0.054], 0.04), E([-0.165, 0.555, 0], [0.058, 0.054, 0.054], 0.04), E([0, 0.6, 0], [0.05, 0.03, 0.045], 0.03)], h, glaze, seam(0.29))
  out.neck = part([C([0, -0.02, 0], [0, d.neck, 0.01], 0.04, 0.036, 0.02)], h, glaze)
  { // the face: smooth, blank, eyes cut through to the dark inside; a crack from the left eye to the jaw, a chip out of the right cheek
    const crack: [number, number][] = [[-0.035, 0.1], [-0.026, 0.078], [-0.042, 0.055], [-0.03, 0.03], [-0.038, 0.004]]
    const segD = (x: number, y: number) => { let b = 1; for (let i = 0; i < crack.length - 1; i++) { const [ax, ay] = crack[i], [bx, by] = crack[i + 1], vx = bx - ax, vy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy))); b = Math.min(b, Math.hypot(x - ax - vx * t, y - ay - vy * t)) } return b }
    const tint: Tint = (x, y, z) => {
      if (z > 0.03 && segD(x, y) < 0.0026) return [0.18, 0.15, 0.13]
      if (Math.hypot((x - 0.06) / 0.034, (y - 0.06) / 0.03, (z - 0.083) / 0.036) < 1) return [0.22, 0.17, 0.14]
      if (Math.min(...[-1, 1].map((s) => Math.hypot((x - s * 0.035) / 0.024, (y - 0.113) / 0.018, (z - 0.1) / 0.045))) < 1) return [0.06, 0.05, 0.05]
      if (Math.abs(y - 0.042) < 0.0022 && Math.abs(x) < 0.028 && z > 0.07) return [0.3, 0.27, 0.25]
      return null
    }
    out.head = part([E([0, 0.12, 0.005], [0.092, 0.122, 0.108], 0.04), E([0, 0.035, 0.04], [0.068, 0.06, 0.07], 0.05), E([0, 0, 0.085], [0.028, 0.025, 0.02], 0.03), E([0, 0.09, 0.108], [0.011, 0.028, 0.016], 0.02),
      E([0, 0.13, 0.088], [0.065, 0.016, 0.025], 0.03), S([0.035, 0.113, 0.1], [0.02, 0.014, 0.04], 0.006), S([-0.035, 0.113, 0.1], [0.02, 0.014, 0.04], 0.006), S([0.06, 0.06, 0.083], [0.028, 0.024, 0.03], 0.004)], f, glaze, tint)
  }
  out.upper = part([E([0, 0, 0], [0.05, 0.05, 0.05], 0.02), C([0, -0.035, 0], [0, -d.upper, 0], 0.039, 0.032, 0.03)], h, glaze, seam(-0.03))
  out.elbow = part([E([0, 0, 0], [0.037, 0.037, 0.037], 0.01)], h, glaze)
  out.fore = part([C([0, -0.03, 0], [0, -d.fore, 0], 0.033, 0.025, 0.03), E([0, -d.fore - 0.008, 0], [0.026, 0.026, 0.026], 0.01)], h, glaze)
  { const P: Prim[] = [E([0, -0.05, 0], [0.018, 0.05, 0.04], 0.02)]
    for (let i = 0; i < 4; i++) finger([0, -0.095, 0.027 - i * 0.018], [0, -1, 0], [0.05, 0.035, 0.03], 0.0085, [0.15, 0.2, 0.25], 0, P)
    finger([-0.01, -0.03, 0.035], [-0.3, -0.6, 0.6], [0.04, 0.035], 0.009, [0, 0.15], 0, P)
    out.hand = part(P, f * 0.8, glaze) }
  out.thigh = part([C([0, -0.02, 0], [0, -d.thigh, 0.005], 0.064, 0.045, 0.04)], h, glaze)
  out.knee = part([E([0, 0, 0], [0.044, 0.044, 0.044], 0.01)], h, glaze)
  out.shin = part([C([0, -0.03, 0], [0, -d.shin, 0], 0.044, 0.031, 0.03), E([0, -0.12, -0.02], [0.04, 0.1, 0.04], 0.04)], h, glaze)
  out.foot = part([E([0, -0.035, 0.05], [0.04, 0.03, 0.1], 0.04)], h, glaze)
  return out
}

function crawlParts(h: number): G {
  const f = h * 0.7, out: G = {}, skin = '#4c4842'
  { const P: Prim[] = [E([0, 0, 0.14], [0.14, 0.1, 0.19], 0.05), C([0, 0, -0.03], [0, 0.01, -0.28], 0.075, 0.085, 0.05), E([0, 0.01, -0.34], [0.12, 0.075, 0.085], 0.04),
      C([0, 0.03, 0.3], [0, 0.035, 0.4], 0.042, 0.034, 0.03)]
    const cage = (z: number) => Math.sqrt(Math.max(0, 1 - ((z - 0.14) / 0.19) ** 2))
    for (const s of [-1, 1]) P.push(E([s * 0.085, 0.085, 0.2], [0.05, 0.022, 0.075], 0.02, R(0.25, 0, s * -0.3)), E([s * 0.15, 0, 0.22], [0.034, 0.034, 0.034], 0.04), E([s * 0.13, 0, -0.3], [0.034, 0.034, 0.034], 0.04))
    for (let i = 0; i < 15; i++) { const z = 0.32 - i * 0.045, y = z > -0.03 ? 0.1 * cage(z) + 0.004 : 0.082; P.push(E([0, y, z], [0.016, 0.02, 0.016], 0.01)) }
    for (let i = 0; i < 6; i++) for (const s of [-1, 1]) {
      const z0 = 0.26 - i * 0.035, k = cage(z0) * 1.04, pts = [0.3, 1.1, 1.9, 2.5].map((a) => [s * 0.14 * k * Math.sin(a), 0.1 * k * Math.cos(a), z0 - 0.035 * (a / 2.5)] as V3)
      for (let j = 0; j < 3; j++) P.push(C(pts[j], pts[j + 1], 0.01, 0.009, 0.01))
    }
    P.push(S([0, -0.07, -0.12], [0.06, 0.04, 0.12], 0.04))
    out.body = part(P, h, skin) }
  { // an upside-down face: deep sockets, two more eyes where a forehead should be, a mouth too wide
    const tint: Tint = (x, y, z) => { const k = Math.min(...[-1, 1].map((s) => Math.hypot((x - s * 0.03) / 0.028, (y - 0.02) / 0.024, (z - 0.13) / 0.04))); return k < 1.1 ? [0.2, 0.1, 0.1] : y < -0.04 && z > 0.06 ? [0.45, 0.25, 0.25] : null }
    out.head = part([E([0, 0.03, 0.03], [0.085, 0.1, 0.1], 0.04), E([0, -0.01, 0.09], [0.066, 0.085, 0.06], 0.04), E([0.052, 0.01, 0.1], [0.02, 0.015, 0.025], 0.015), E([-0.052, 0.01, 0.1], [0.02, 0.015, 0.025], 0.015),
      S([0.03, 0.02, 0.14], [0.024, 0.02, 0.034], 0.01), S([-0.03, 0.02, 0.14], [0.024, 0.02, 0.034], 0.01), S([0.02, 0.07, 0.12], [0.012, 0.01, 0.02], 0.006), S([-0.02, 0.07, 0.12], [0.012, 0.01, 0.02], 0.006),
      S([0, -0.055, 0.1], [0.058, 0.02, 0.05], 0.01), S([0.06, -0.03, 0.08], [0.02, 0.03, 0.025], 0.02), S([-0.06, -0.03, 0.08], [0.02, 0.03, 0.025], 0.02)], f, skin, tint)
    const T: Prim[] = [], L: Prim[] = []
    for (let i = 0; i < 12; i++) { const a = -1.15 + (i / 11) * 2.3, x = 0.05 * Math.sin(a), z = 0.065 + 0.04 * Math.cos(a); T.push(C([x, -0.045, z], [x, -0.085, z + 0.006], 0.0055, 0.0015, 0.002)) }
    for (let i = 0; i < 11; i++) { const a = -1.1 + (i / 10) * 2.2, x = 0.045 * Math.sin(a), z = 0.06 + 0.036 * Math.cos(a); L.push(C([x, -0.03, z], [x, 0.012, z + 0.005], 0.0052, 0.0015, 0.002)) }
    out.teeth = part(T, 0.0035, '#9c9684'); out.lteeth = part(L, 0.0035, '#9c9684')
    out.jaw = part([C([0.06, 0.005, -0.01], [0.03, -0.035, 0.1], 0.015, 0.013, 0.02), C([-0.06, 0.005, -0.01], [-0.03, -0.035, 0.1], 0.015, 0.013, 0.02), E([0, -0.034, 0.1], [0.04, 0.018, 0.02], 0.02), E([0, -0.03, 0.06], [0.045, 0.008, 0.04], 0.02)], f, skin, (x, y, z) => (y > -0.025 && Math.abs(x) < 0.05 && z > 0.02 ? [0.4, 0.2, 0.2] : null))
  }
  out.up = part([E([0, 0, 0], [0.034, 0.034, 0.034], 0.03), C([0, -0.02, 0], [0, -0.48, 0], 0.035, 0.026, 0.02), E([0, -0.5, 0], [0.03, 0.032, 0.03], 0.02)], h, skin)
  { const P: Prim[] = [C([0, 0, 0], [0, -0.48, 0], 0.025, 0.016, 0.02), E([0, -0.5, 0], [0.022, 0.015, 0.022], 0.015)]
    for (let i = 0; i < 4; i++) { const a = -0.9 + i * 0.6; finger([0, -0.5, 0], [Math.sin(a) * 0.9, -0.35, Math.cos(a)], [0.05, 0.04, 0.035], 0.0085, [0, 0.1, 0.2], 0.02, P) }
    out.lo = part(P, f, skin, (_x, y) => (y < -0.56 ? [0.15, 0.13, 0.12] : null)) }
  return out
}

/* ------------------------------------------------------------------ the bodies ------------------------------------------------------------------ */

abstract class View {
  readonly root = new THREE.Group()
  protected mats: THREE.Material[] = []
  abstract apply(c: Creature, dt: number, t: number, look: Look): void
  /** the pulse: a cold blue sheen while it is slowed */
  protected chill(m: THREE.Material, c: Creature) { const s = m as THREE.MeshStandardMaterial; if (s.emissive) s.emissive.setRGB(0.05, 0.12, 0.3).multiplyScalar(Math.min(1, c.slow / 2)) }
  /** geometry is shared (memoised); only the materials are this body's own */
  dispose() { for (const m of this.mats) m.dispose() }
}

interface Body { hips: J; spine: J; torso: THREE.Mesh; neck: J; head: J; jaw: J; sh: [J, J]; el: [J, J]; wr: [J, J]; hip: [J, J]; kn: [J, J]; an: [J, J] }
/** a humanoid from its parts: right-side limbs built once, the left ones mirrored */
function humanoid(g: G, d: typeof TALL, m: THREE.Material, joints = false): Body {
  const side = (s: number) => {
    const mir = s < 0
    const wr = joint(0, -d.fore, 0, mesh(g.hand, m, mir))
    const el = joint(0, -d.upper, 0, mesh(g.fore, m, mir), wr); if (joints) el.add(mesh(g.elbow, m))
    const sh = joint(s * d.shW, d.torso * 0.915, 0, mesh(g.upper, m, mir), el)
    const an = joint(0, -d.shin, 0, mesh(g.foot, m, mir))
    const kn = joint(0, -d.thigh, 0, mesh(g.shin, m, mir), an); if (joints) kn.add(mesh(g.knee, m))
    const hip = joint(s * d.hipW, -0.03, 0, mesh(g.thigh, m, mir), kn)
    return { sh, el, wr, hip, kn, an }
  }
  const L = side(-1), Rr = side(1)
  const jaw = joint(0, -0.035, 0, ...(g.jaw ? [mesh(g.jaw, m)] : []), ...(g.lteeth ? [mesh(g.lteeth, m)] : []))
  const head = joint(0, d.neck, 0.03, mesh(g.head, m), ...(g.teeth ? [mesh(g.teeth, m)] : []), jaw)
  const neck = joint(0, d.torso - 0.02, -0.01, mesh(g.neck, m), head)
  const torso = mesh(g.torso, m)
  const spine = joint(0, 0, 0, torso, neck, L.sh, Rr.sh)
  const hips = joint(0, d.hip, 0, mesh(g.pelvis, m), spine, L.hip, Rr.hip)
  return { hips, spine, torso, neck, head, jaw, sh: [L.sh, Rr.sh], el: [L.el, Rr.el], wr: [L.wr, Rr.wr], hip: [L.hip, Rr.hip], kn: [L.kn, Rr.kn], an: [L.an, Rr.an] }
}
const res = (lite: boolean) => (lite ? 0.019 : 0.012)

/* ---------------- the tall hunter (E-14 and its cousins) ---------------- */

export class StalkerView extends View {
  private b: Body; private skin: THREE.Material; private eye: THREE.MeshBasicMaterial
  private twitch = 0; private tw = 0; private hold = 0; private holdT = 2; private held = new THREE.Vector3(); private track = 0
  constructor(lite: boolean, tint: Rgb = [1, 1, 1], scale = 1) {
    super()
    const g = once(`tall${res(lite)}`, () => tallParts(res(lite)))
    this.skin = fleshMat({ lite, key: 'tall', rough: 0.56, coat: 0.32, bump: 0.005, freq: 55, mott: 0.32 }); this.eye = eyeMat('#3a0805')
    ;(this.skin as THREE.MeshStandardMaterial).color.setRGB(...tint); this.root.scale.setScalar(scale)
    this.mats.push(this.skin, this.eye)
    this.b = humanoid(g, TALL, this.skin)
    const eg = new THREE.SphereGeometry(0.0042, 8, 6); for (const s of [-1, 1]) { const e = new THREE.Mesh(eg, this.eye); e.position.set(s * 0.033, 0.05, 0.107); this.b.head.add(e) }
    this.root.add(this.b.hips); this.root.visible = false
  }
  apply(c: Creature, dt: number, t: number, look: Look) {
    const s = c as Hunter, b = this.b, chase = s.state === 'chase' ? 1 : 0, strike = s.state === 'attack' ? 1 : 0
    this.root.visible = s.shown; this.chill(this.skin, s)
    // eyes: a faint ember in the dark, and when the light lands in them the flat green-gold shine of an animal's
    this.eye.color.setRGB(0.16 + look.shine * 1.5, 0.03 + look.shine * 1.7, 0.02 + look.shine * 0.7)
    // bad film: now and then the frames skip, the body holds a pose and then jumps to where it is
    if (this.hold > 0) { this.hold -= dt; this.root.position.copy(this.held); return }
    if ((this.holdT -= dt) <= 0) { this.holdT = chase ? 0.5 + Math.random() * 1.2 : 1 + Math.random() * 3; this.hold = 0.05 + Math.random() * (chase ? 0.07 : 0.14); this.held.set(s.x, 0, s.z) }
    this.root.position.set(s.x, 0, s.z); this.root.rotation.y = s.yaw
    const v = Math.min(1, s.v / 2.2), p = s.phase * Math.PI * 2, A = 0.42 + 0.25 * chase, lean = 0.08 + 0.34 * chase * v + strike * 0.18
    for (let i = 0; i < 2; i++) {
      const q = p + i * Math.PI, sg = i ? -1 : 1
      b.hip[i].rotation.x = -Math.sin(q) * A * v - lean * 0.5
      b.kn[i].rotation.x = Math.max(0, Math.sin(q - 1.1)) * A * 1.6 * v + 0.06
      b.an[i].rotation.x = -Math.max(0, Math.sin(q - 2.2)) * 0.4 * v
      const reach = chase * (1.05 + 0.18 * Math.sin(t * 7 + i * 2))
      b.sh[i].rotation.x = Math.sin(q) * 0.25 * v - reach - (s.bashing ? 1.2 + Math.sin(s.st * 14 + i * 2) * 0.6 : 0)
      b.sh[i].rotation.z = sg * (0.07 + 0.05 * Math.sin(t * 0.7 + i)) + sg * chase * 0.25
      b.el[i].rotation.x = -0.22 - 0.45 * chase
      b.wr[i].rotation.set(Math.sin(t * 3.1 + i * 4) * 0.12 + chase * 0.4, 0, Math.sin(t * 5.3 + i) * 0.08) // fingers that never stop working
    }
    if (s.atk > 0) { const k = s.atk; b.sh[1].rotation.x = -2.75 * Math.min(1, k * 1.4) + (k > 0.85 ? (k - 0.85) * 12 : 0); b.el[1].rotation.x = -1 * k }
    b.spine.rotation.x = lean; b.hips.position.y = TALL.hip - Math.abs(Math.sin(p)) * 0.05 * v
    // it breathes, slow and deep, faster when it hunts
    const br = Math.sin(t * (1.6 + chase * 2.4)); b.torso.scale.set(1 + br * 0.018, 1, 1 + br * 0.028)
    // the head: twitching, and once it knows you are there it turns to keep its face on you, further than a neck should turn
    if ((this.tw -= dt) <= 0) { this.tw = 0.4 + Math.random() * 2.8; this.twitch = (Math.random() - 0.5) * 1.3 }
    this.twitch *= 1 - Math.min(1, dt * 7)
    const want = s.aware > 0.3 || chase || strike ? 1 : 0; this.track += (want - this.track) * Math.min(1, dt * 3)
    const toMe = angDiff(s.yaw, Math.atan2(look.px - s.x, look.pz - s.z)), turn = Math.max(-1.7, Math.min(1.7, toMe))
    b.neck.rotation.x = -lean * 0.9 + 0.15 + chase * 0.25
    b.head.rotation.set(chase * 0.2 - 0.1, turn * this.track + s.look * (1 - this.track) + this.twitch * 0.5, 0.35 * Math.sin(t * 0.5) * (1 - this.track) + this.twitch + this.track * 0.25)
    // the jaw hangs; it unhinges when it screams and when it strikes
    const scream = s.state === 'chase' && s.st < 1.3 ? 1 - s.st / 1.3 : 0
    b.jaw.rotation.x = 0.3 + 0.06 * Math.sin(t * 1.3) + chase * (0.3 + 0.15 * Math.sin(t * 8)) + scream * 0.7 + s.atk * 0.8 // it hangs open
  }
}

/* ---------------- E-09 ---------------- */

type Pose = { spine: number; tilt: number; nod: number; sh: [number, number, number, number]; el: [number, number]; hip: [number, number]; kn: [number, number]; drop: number; wr: [number, number] }
const POSES: Pose[] = [
  { spine: 0.1, tilt: 0.4, nod: 0.15, sh: [-1.45, 0.1, -1.3, -0.1], el: [-0.2, -0.3], hip: [0, 0], kn: [0, 0], drop: 0, wr: [0.2, 0.4] }, // arms out toward you
  { spine: 0, tilt: 1.25, nod: 0, sh: [-2.6, 0.5, 0.1, -0.15], el: [-1.6, 0], hip: [0.05, -0.05], kn: [0, 0.1], drop: 0, wr: [0.6, 0] }, // head snapped sideways, one arm over its face
  { spine: 0.75, tilt: -0.3, nod: -0.6, sh: [-1.6, 0.2, -0.3, -0.4], el: [-0.1, -0.4], hip: [-1.3, -0.4], kn: [2.0, 1.1], drop: 0.62, wr: [-0.3, 0.2] }, // crouched low, one hand reaching
  { spine: 0.35, tilt: 0.2, nod: -0.25, sh: [0.6, 0.2, -1.0, -0.1], el: [-0.3, -0.8], hip: [-0.7, 0.45], kn: [0.6, 0.15], drop: 0.12, wr: [0, 0.3] }, // caught mid-lunge
  { spine: -0.05, tilt: 0, nod: 0.7, sh: [-2.9, 0.35, -2.9, -0.35], el: [-0.2, -0.2], hip: [0, 0], kn: [0, 0], drop: 0, wr: [0.5, 0.5] }, // arms raised, head bowed
]
export class WatcherView extends View {
  private b: Body; private glaze: THREE.Material; private eye: THREE.MeshBasicMaterial; private posed = -1
  constructor(lite: boolean) {
    super()
    const g = once(`doll${res(lite)}`, () => dollParts(res(lite)))
    this.glaze = fleshMat({ lite, key: 'doll', rough: 0.24, coat: 1, bump: 0.0012, freq: 70, mott: 0.08, glaze: true }); this.eye = eyeMat('#000000')
    this.mats.push(this.glaze, this.eye)
    this.b = humanoid(g, DOLL, this.glaze, true)
    // nothing behind the eye holes but a glint, and only when your light is in them
    const eg = new THREE.SphereGeometry(0.0045, 6, 4); for (const s of [-1, 1]) { const e = new THREE.Mesh(eg, this.eye); e.position.set(s * 0.035, 0.113, 0.086); this.b.head.add(e) }
    this.root.add(this.b.hips); this.root.visible = false
  }
  apply(c: Creature, _dt: number, _t: number, look: Look) {
    const w = c as Watcher, b = this.b
    this.root.visible = w.shown; this.root.position.set(w.x, 0, w.z); this.root.rotation.y = w.yaw; this.chill(this.glaze, w)
    this.eye.color.setScalar(look.shine > 0.05 ? 0.4 + look.shine * 2.5 : 0)
    if (this.posed === w.pose) return
    this.posed = w.pose; const P = POSES[w.pose % WATCH_POSES]
    b.spine.rotation.x = P.spine; b.head.rotation.set(0, 0, P.tilt); b.neck.rotation.x = P.nod
    b.sh[0].rotation.set(P.sh[0], 0, P.sh[1]); b.sh[1].rotation.set(P.sh[2], 0, P.sh[3]); b.el[0].rotation.x = P.el[0]; b.el[1].rotation.x = P.el[1]
    b.wr[0].rotation.x = P.wr[0]; b.wr[1].rotation.x = P.wr[1]
    b.hip[0].rotation.x = P.hip[0]; b.hip[1].rotation.x = P.hip[1]; b.kn[0].rotation.x = P.kn[0]; b.kn[1].rotation.x = P.kn[1]; b.hips.position.y = DOLL.hip - P.drop
    b.jaw.visible = false
  }
}

/* ---------------- E-22 ---------------- */

export class CrawlerView extends View {
  private skin: THREE.Material; private eye: THREE.MeshBasicMaterial; private body: J; private head: J; private jaw: J; private torso: THREE.Mesh
  private legs: { root: J; up: J; lo: J; ph: number; side: number; front: boolean }[] = []
  constructor(lite: boolean) {
    super()
    const g = once(`crawl${res(lite)}`, () => crawlParts(res(lite)))
    this.skin = fleshMat({ lite, key: 'crawl', rough: 0.36, coat: 0.85, bump: 0.005, freq: 48, mott: 0.3 }); this.eye = eyeMat('#ff3a1a')
    this.mats.push(this.skin, this.eye)
    this.torso = mesh(g.body, this.skin)
    this.jaw = joint(0, -0.05, 0.02, mesh(g.jaw, this.skin), mesh(g.lteeth, this.skin))
    this.head = joint(0, 0.035, 0.42, mesh(g.head, this.skin), mesh(g.teeth, this.skin), this.jaw)
    const eg = new THREE.SphereGeometry(0.009, 6, 4)
    for (const [x, y, z, r] of [[0.03, 0.02, 0.122, 1], [-0.03, 0.02, 0.122, 1], [0.02, 0.07, 0.11, 0.6], [-0.02, 0.07, 0.11, 0.6]]) { const e = new THREE.Mesh(eg, this.eye); e.position.set(x, y, z); e.scale.setScalar(r); this.head.add(e) }
    this.body = joint(0, 0.48, 0, this.torso, this.head)
    for (const front of [true, false]) for (const side of [-1, 1]) {
      const lo = joint(0, -0.5, 0, mesh(g.lo, this.skin, side < 0)), up = joint(0, 0, 0, mesh(g.up, this.skin, side < 0), lo)
      const root = joint(side * 0.15, 0, front ? 0.22 : -0.3, up); this.body.add(root)
      this.legs.push({ root, up, lo, ph: (front ? 0 : Math.PI) + (side > 0 ? Math.PI : 0), side, front })
    }
    this.root.add(this.body); this.root.visible = false
  }
  apply(c: Creature, _dt: number, t: number, look: Look) {
    const k = c as Crawler, hunt = k.state === 'hunt' ? 1 : 0
    this.root.visible = k.shown; this.root.position.set(k.x, 0, k.z); this.root.rotation.y = k.yaw; this.chill(this.skin, k)
    this.eye.color.setRGB(0.5 + look.shine * 2, 0.08 + look.shine * 1.2, 0.03 + look.shine * 0.5)
    const v = Math.min(1, k.v / 3), p = k.phase * Math.PI * 2
    for (const L of this.legs) {
      const q = p + L.ph, sw = Math.sin(q) * 0.45 * v, lift = Math.max(0, Math.cos(q)) * 0.35 * v
      // spider-bent: the upper limb points up and out, the lower one bends down to the floor, the fingers splayed on it
      L.root.rotation.set(0, (L.front ? -0.5 : 0.5) * L.side + sw, 0)
      L.up.rotation.set(L.front ? -0.35 : 0.35, 0, L.side * (2.1 + lift))
      L.lo.rotation.set(0, 0, -L.side * (1.7 + lift * 0.6))
    }
    const br = Math.sin(t * (2.2 + hunt * 4)); this.torso.scale.set(1 + br * 0.03, 1 + br * 0.04, 1)
    this.body.position.y = 0.48 + Math.abs(Math.sin(p * 2)) * 0.04 * v + Math.sin(t * 31) * 0.006
    this.body.rotation.z = Math.sin(p) * 0.08 * v
    // the head hangs upside down, and jitters; the jaw snaps while it hunts
    const jit = hunt ? 1 : 0.25
    this.head.rotation.set(Math.sin(t * 17) * 0.08 * jit, Math.sin(t * 5.3) * 0.3 * jit, Math.PI + Math.sin(t * 23) * 0.15 * jit)
    this.jaw.rotation.x = 0.15 + hunt * (0.3 + 0.45 * Math.abs(Math.sin(t * 9))) + (k.state === 'flee' ? 0.9 : 0)
  }
}

/* ---------------- the raptor ---------------- */

function beastParts(h: number): G {
  const f = h * 0.7, out: G = {}, hide = '#5e5a3e'
  // dark bands down the back and flanks, a pale belly
  const stripes: Tint = (x, y, z) => { const top = sm(-0.05, 0.2, y), band = sm(0.35, 0.75, Math.sin(z * 17 + Math.abs(x) * 6)); const k = 1 - top * band * 0.55; const belly = sm(-0.05, -0.25, y) * 0.35; return [k + belly * 0.9, k + belly * 0.85, k + belly * 0.55] }
  out.body = part([E([0, 0.02, 0], [0.19, 0.2, 0.22], 0.05), E([0, 0.08, 0.36], [0.23, 0.29, 0.46], 0.08), E([0, 0.02, 0.66], [0.2, 0.25, 0.22], 0.06), E([0, -0.1, 0.42], [0.17, 0.16, 0.3], 0.06),
    ...[0.1, 0.25, 0.4, 0.55, 0.7].map((z) => E([0, 0.34 - Math.abs(z - 0.4) * 0.25, z], [0.03, 0.035, 0.05], 0.03)),
    E([0.16, -0.02, 0.02], [0.08, 0.1, 0.1], 0.04), E([-0.16, -0.02, 0.02], [0.08, 0.1, 0.1], 0.04)], h, hide, stripes)
  out.neck = part([C([0, 0, 0], [0, 0.2, 0.16], 0.13, 0.1, 0.05), C([0, 0.2, 0.16], [0, 0.34, 0.27], 0.1, 0.075, 0.04), E([0, 0.07, -0.01], [0.03, 0.04, 0.04], 0.02)], h, hide, stripes)
  { // a long skull: a brow ridge over each eye, deep nostrils, a lip line of teeth
    const tint: Tint = (_x, y, z) => (Math.abs(y + 0.045) < 0.01 && z > 0.12 ? [0.35, 0.18, 0.15] : y > 0.05 ? [0.78, 0.78, 0.74] : null)
    out.head = part([E([0, 0.04, 0.06], [0.1, 0.11, 0.15], 0.05), C([0, 0.02, 0.14], [0, -0.01, 0.42], 0.085, 0.045, 0.04), E([0, 0.06, 0.26], [0.055, 0.04, 0.12], 0.03),
      E([0.065, 0.1, 0.11], [0.04, 0.022, 0.07], 0.02), E([-0.065, 0.1, 0.11], [0.04, 0.022, 0.07], 0.02), E([0.08, -0.02, 0.05], [0.04, 0.05, 0.06], 0.03), E([-0.08, -0.02, 0.05], [0.04, 0.05, 0.06], 0.03),
      S([0.078, 0.07, 0.15], [0.024, 0.02, 0.026], 0.01), S([-0.078, 0.07, 0.15], [0.024, 0.02, 0.026], 0.01), S([0.025, 0.01, 0.41], [0.01, 0.008, 0.015], 0.005), S([-0.025, 0.01, 0.41], [0.01, 0.008, 0.015], 0.005),
      S([0, -0.06, 0.25], [0.05, 0.02, 0.18], 0.01)], f, hide, tint, [[E([0.072, 0.07, 0.15], [0.016, 0.016, 0.016], 0.005)], [E([-0.072, 0.07, 0.15], [0.016, 0.016, 0.016], 0.005)]])
    const T: Prim[] = [], L: Prim[] = []
    for (let i = 0; i < 11; i++) { const z = 0.14 + i * 0.027, x = 0.068 - i * 0.0032, l = 0.024 - Math.abs(i - 3) * 0.0012; for (const sgn of [-1, 1]) T.push(C([sgn * x, -0.042, z], [sgn * x * 0.97, -0.042 - l, z + 0.004], 0.0055, 0.0012, 0.002)) }
    for (let i = 0; i < 10; i++) { const z = 0.12 + i * 0.026, x = 0.058 - i * 0.003, l = 0.018; for (const sgn of [-1, 1]) L.push(C([sgn * x, -0.03, z], [sgn * x * 0.97, -0.03 + l, z + 0.004], 0.005, 0.0012, 0.002)) }
    out.teeth = part(T, 0.0035, '#d2c8a8'); out.lteeth = part(L, 0.0035, '#d2c8a8')
    out.jaw = part([C([0.06, 0, 0], [0.035, -0.045, 0.36], 0.03, 0.018, 0.02), C([-0.06, 0, 0], [-0.035, -0.045, 0.36], 0.03, 0.018, 0.02), E([0, -0.05, 0.2], [0.05, 0.02, 0.15], 0.02), E([0, -0.048, 0.36], [0.03, 0.015, 0.03], 0.015)],
      f, hide, (x, y, z) => (y > -0.035 && Math.abs(x) < 0.05 && z > 0.05 ? [0.45, 0.2, 0.2] : [1.15, 1.1, 0.95]))
  }
  out.tail1 = part([C([0, 0, 0], [0, 0.03, -0.55], 0.17, 0.1, 0.05)], h, hide, stripes)
  out.tail2 = part([C([0, 0, 0], [0, 0, -0.6], 0.1, 0.055, 0.03)], h, hide, stripes)
  out.tail3 = part([C([0, 0, 0], [0, -0.02, -0.62], 0.055, 0.012, 0.02)], h, hide, stripes)
  out.thigh = part([C([0, 0, 0], [0, -0.42, 0.12], 0.12, 0.07, 0.05), E([0, -0.14, 0.04], [0.11, 0.19, 0.13], 0.06)], h, hide)
  out.shin = part([C([0, 0, 0], [0, -0.42, -0.15], 0.065, 0.038, 0.03), E([0, -0.1, -0.02], [0.06, 0.12, 0.06], 0.03)], h, hide)
  out.meta = part([C([0, 0, 0], [0, -0.2, 0.05], 0.04, 0.03, 0.02)], h, hide)
  { const P: Prim[] = [E([0, -0.01, 0.02], [0.045, 0.03, 0.05], 0.02)]
    for (const x of [-0.03, 0, 0.03]) { const l = x ? 0.1 : 0.12; P.push(C([x, -0.015, 0.03], [x * 1.5, -0.025, 0.03 + l], 0.018, 0.012, 0.01), C([x * 1.5, -0.025, 0.03 + l], [x * 1.6, -0.04, 0.05 + l], 0.01, 0.002, 0.004)) }
    P.push(C([-0.04, 0, 0.02], [-0.05, 0.05, 0.08], 0.018, 0.012, 0.01), C([-0.05, 0.05, 0.08], [-0.05, 0.02, 0.15], 0.012, 0.002, 0.006)) // the sickle claw, held up
    out.foot = part(P, f, hide, (_x, _y, z) => (z > 0.11 ? [0.3, 0.26, 0.22] : null)) }
  { const P: Prim[] = [C([0, 0, 0], [0, -0.14, 0.06], 0.045, 0.03, 0.02), C([0, -0.14, 0.06], [0, -0.24, 0.16], 0.03, 0.022, 0.02)]
    for (const x of [-0.015, 0.015]) P.push(C([x, -0.24, 0.16], [x, -0.27, 0.22], 0.01, 0.002, 0.005))
    out.arm = part(P, f, hide) }
  return out
}

export class BeastView extends View {
  private skin: THREE.Material; private eye: THREE.MeshBasicMaterial
  private hips: J; private neck: J; private head: J; private jaw: J; private tail: J[] = []; private body: THREE.Mesh
  private legs: { hip: J; knee: J; ankle: J; toe: J }[] = []; private arms: J[] = []; private track = 0
  constructor(lite: boolean, tint: Rgb = [1, 1, 1], scale = 1) {
    super()
    const g = once(`beast${res(lite)}`, () => beastParts(res(lite)))
    this.skin = fleshMat({ lite, key: 'beast', rough: 0.62, coat: 0.2, bump: 0.007, freq: 90, mott: 0.36 }); this.eye = eyeMat('#a07810')
    ;(this.skin as THREE.MeshStandardMaterial).color.setRGB(...tint)
    this.mats.push(this.skin, this.eye)
    const m = this.skin
    this.jaw = joint(0, -0.02, 0.06, mesh(g.jaw, m), mesh(g.lteeth, m))
    this.head = joint(0, 0.34, 0.27, mesh(g.head, m), mesh(g.teeth, m), this.jaw)
    const eg = new THREE.SphereGeometry(0.012, 8, 6); for (const sgn of [-1, 1]) { const e = new THREE.Mesh(eg, this.eye); e.position.set(sgn * 0.083, 0.07, 0.152); this.head.add(e) }
    this.neck = joint(0, 0.22, 0.8, mesh(g.neck, m), this.head)
    const t3 = joint(0, 0, -0.6, mesh(g.tail3, m)), t2 = joint(0, 0.03, -0.55, mesh(g.tail2, m), t3), t1 = joint(0, 0.05, -0.15, mesh(g.tail1, m), t2)
    this.tail = [t1, t2, t3]
    this.body = mesh(g.body, m)
    this.hips = joint(0, 1.08, 0, this.body, this.neck, t1)
    for (const sgn of [-1, 1]) {
      const toe = joint(0, -0.2, 0.05, mesh(g.foot, m, sgn > 0)), ankle = joint(0, -0.42, -0.15, mesh(g.meta, m), toe), knee = joint(0, -0.42, 0.12, mesh(g.shin, m), ankle)
      const hip = joint(sgn * 0.17, -0.02, 0.02, mesh(g.thigh, m), knee); this.hips.add(hip); this.legs.push({ hip, knee, ankle, toe })
      const arm = joint(sgn * 0.15, -0.06, 0.66, mesh(g.arm, m, sgn < 0)); this.hips.add(arm); this.arms.push(arm)
    }
    this.root.add(this.hips); this.root.scale.setScalar(scale); this.root.visible = false
  }
  apply(c: Creature, dt: number, t: number, look: Look) {
    const s = c as Hunter, chase = s.state === 'chase' ? 1 : 0
    this.root.visible = s.shown; this.root.position.set(s.x, 0, s.z); this.root.rotation.y = s.yaw; this.chill(this.skin, s)
    this.eye.color.setRGB(0.3 + look.shine * 2.2, 0.2 + look.shine * 1.8, 0.02 + look.shine * 0.4)
    const v = Math.min(1, s.v / 4), p = s.phase * Math.PI * 2, A = 0.35 + 0.35 * v
    for (let i = 0; i < 2; i++) { // a bird's stride: the thigh swings, the shank folds up under it, the foot flicks forward to land
      const L = this.legs[i], q = p + i * Math.PI, swing = Math.max(0, Math.cos(q))
      L.hip.rotation.x = -Math.sin(q) * A * v
      L.knee.rotation.x = -swing * 0.7 * v
      L.ankle.rotation.x = swing * 0.9 * v
      L.toe.rotation.x = -swing * 0.6 * v + Math.max(0, -Math.cos(q)) * 0.15 * v
    }
    const bob = Math.abs(Math.sin(p)) * 0.07 * v, br = Math.sin(t * (1.8 + chase * 3))
    this.hips.position.y = 1.08 - bob + br * 0.006; this.hips.rotation.x = 0.06 * v + (s.state === 'attack' ? 0.12 : 0)
    this.hips.rotation.z = Math.sin(p) * 0.05 * v; this.body.scale.set(1 + br * 0.02, 1 + br * 0.025, 1)
    // the tail: stiff, swinging against the stride, raised when it hunts
    const sway = Math.sin(p + Math.PI / 2) * 0.12 * v + Math.sin(t * 0.9) * 0.1 * (1 - v)
    this.tail.forEach((j, k) => { j.rotation.y = sway * (1 + k * 0.5); j.rotation.x = -0.06 * chase + (k ? 0.05 : 0) })
    // the head: low and forward when it runs, tracking you once it knows, the jaw working
    this.track += ((s.aware > 0.3 || chase ? 1 : 0) - this.track) * Math.min(1, dt * 3)
    const toMe = angDiff(s.yaw, Math.atan2(look.px - s.x, look.pz - s.z)), turn = Math.max(-1.1, Math.min(1.1, toMe))
    const lunge = s.atk > 0 ? s.atk : 0, bash = s.bashing ? Math.max(0, Math.sin(s.st * 14)) : 0
    this.neck.rotation.set(0.25 * chase * v + lunge * 0.6 + bash * 0.7 - Math.sin(p * 2) * 0.05 * v, turn * this.track * 0.5 + s.look * 0.5 * (1 - this.track), 0)
    this.head.rotation.set(-0.15 * chase * v - lunge * 0.3, turn * this.track * 0.45, Math.sin(t * 0.7) * 0.06)
    const scream = chase && s.st < 1.1 ? 1 - s.st / 1.1 : 0
    this.jaw.rotation.x = 0.06 + chase * (0.18 + 0.15 * Math.abs(Math.sin(t * 8))) + scream * 0.55 + lunge * 0.85
    for (const a of this.arms) a.rotation.x = -0.3 - chase * 0.5 - lunge * 0.6
  }
}

/** a tall dark figure for the director's hallucinations, the same build as E-14: no AI, just there and then not */
export class Silhouette {
  readonly root = new THREE.Group(); private m = new THREE.MeshBasicMaterial({ color: '#020202' })
  constructor(lite: boolean) {
    const b = humanoid(once(`tall${res(lite)}`, () => tallParts(res(lite))), TALL, this.m)
    b.head.rotation.z = 0.5; b.sh[0].rotation.z = 0.1; b.sh[1].rotation.z = -0.1; b.jaw.rotation.x = 0.5
    this.root.add(b.hips); this.root.visible = false
    this.root.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = false })
  }
  dispose() { this.m.dispose() }
}
