// Foot-planted walking. A stance foot stays fixed on the ground while the body passes over it, so the
// stride length and the cycle rate come from the ground speed: no skating. Legs are solved with two-bone IK.
// Conventions match the rigs: angles in degrees, negative hip = thigh forward, positive knee = shin back.

const DEG = 180 / Math.PI
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const sstep = (e0: number, e1: number, x: number) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t) }

/** Stride (metres the stance foot travels) and cycle rate for a ground speed and leg length (world metres). */
export function gait(speed: number, legLen: number, run = 0) {
  const duty = 0.62 - 0.12 * run // fraction of the cycle a foot is planted
  const stride = Math.max(1e-3, legLen * (0.5 + 0.1 * speed) * sstep(0, 0.9, speed))
  return { duty, stride, rate: (2 * Math.PI * duty * speed) / stride }
}

export interface Leg { hip: number; knee: number; footPitch: number; z: number; y: number }

/** where one foot is, relative to the hip, in the body's forward/up axes (u = this foot's cycle position 0..1) */
function track(u: number, duty: number, stride: number, lift: number) {
  if (u < duty) return { z: stride / 2 - stride * (u / duty), y: 0, swing: -1, v: u / duty } // planted, sliding back under the body
  const v = (u - duty) / (1 - duty)                                                          // swinging forward
  const e = 1 - (1 - v) * (1 - v) * (1 - v)                                                  // fast start, soft landing
  return { z: -stride / 2 + stride * e, y: lift * Math.pow(Math.sin(Math.PI * Math.min(1, v * 1.05)), 0.8), swing: v, v }
}

/** two-bone IK in the sagittal plane. d = foot relative to hip (z forward, y up). Returns degrees. */
export function solveLeg(L1: number, L2: number, dz: number, dy: number) {
  const reach = Math.hypot(dz, dy), d = clamp(reach, Math.abs(L1 - L2) + 1e-3, L1 + L2 - 1e-3)
  const knee = Math.PI - Math.acos(clamp((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2), -1, 1))
  const beta = Math.acos(clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1))
  const alpha = Math.atan2(dz, -dy) // foot direction measured forward from straight down
  return { hip: -(alpha + beta) * DEG, knee: knee * DEG, reach }
}

export interface GaitOut { legs: [Leg, Leg]; arm: [number, number]; elbow: [number, number]; sway: number; twist: number; stride: number }

/**
 * phase: radians, one full cycle = 2π. L1/L2 in rig-local metres, stride in rig-local metres.
 * ground: ground height under each foot relative to the root (terrain-aware feet).
 */
export function solveGait(phase: number, L1: number, L2: number, stride: number, duty: number, run: number, ground: [number, number]): GaitOut {
  const lift = 0.13 * (L1 + L2) * (1 + 0.5 * run)
  const h0 = Math.sqrt(Math.max(1e-4, (L1 + L2) ** 2 - (stride / 2) ** 2)) * 0.985
  const out: Leg[] = []
  const zs: number[] = []
  const u0 = (((phase / (2 * Math.PI)) % 1) + 1) % 1
  for (let i = 0; i < 2; i++) {
    const u = (u0 + i * 0.5) % 1
    const t = track(u, duty, stride, lift)
    const gy = clamp(ground[i], -0.4, 0.4)
    const hipH = h0 + 0.018 * Math.cos(4 * Math.PI * (u0 - duty / 2)) * (1 - run * 0.3) // pelvis rises over the planted leg
    const s = solveLeg(L1, L2, t.z, -(hipH - t.y - gy))
    // heel strike, flat, then toe-off; toe lifts before landing
    const toe = t.swing < 0 ? (t.v < 0.1 ? -10 * (1 - t.v / 0.1) : t.v > 0.72 ? 24 * sstep(0.72, 1, t.v) : 0) : (t.v > 0.7 ? -16 * sstep(0.7, 1, t.v) : 0)
    out.push({ hip: s.hip, knee: s.knee, footPitch: -(s.hip + s.knee) + toe, z: t.z, y: t.y })
    zs.push(t.z)
  }
  const half = Math.max(1e-3, stride / 2), A = 26 * (1 + 0.55 * run)
  // arms swing against the opposite leg; the elbow folds more when the arm is forward
  const arm: [number, number] = [-(zs[1] / half) * A, -(zs[0] / half) * A]
  const elbow: [number, number] = [-(12 + 16 * Math.max(0, -arm[0] / A) + 22 * run), -(12 + 16 * Math.max(0, -arm[1] / A) + 22 * run)]
  return {
    legs: [out[0], out[1]], arm, elbow, stride,
    sway: Math.sin(2 * Math.PI * u0 * 1) * 0.5, // lateral weight shift, -1..1 (scaled by the rig)
    twist: (zs[0] - zs[1]) / (2 * half),         // pelvis turns with the leading leg, -1..1
  }
}
