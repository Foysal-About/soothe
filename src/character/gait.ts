// Foot-planted walking. A stance foot stays fixed on the ground while the body passes over it, so the
// stride length and the cycle rate come from the ground speed: no skating. Legs are solved with two-bone IK.
// Conventions match the rigs: angles in degrees, negative hip = thigh forward, positive knee = shin back.

const DEG = 180 / Math.PI
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const sstep = (e0: number, e1: number, x: number) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t) }

/**
 * `run` is the pace: 0 an easy walk, 0.5 a brisk, energetic walk (a foot is always on the ground), 1 a run (a short moment
 * in the air between steps). Everything below blends between the three, so a change of pace never switches style abruptly.
 */
export const pace = (run: number) => { const r = clamp(run, 0, 1); return { fast: clamp(r * 2, 0, 1), run: clamp(r * 2 - 1, 0, 1) } }

/**
 * The pace a person's body picks for a speed, whatever key is held: walking below a Froude number (v²/gL) of about 0.5, a run
 * above about 0.9 (people switch near 2 m/s). A 3 m/s "brisk walk" is a jog on a real body; walking it looks mechanical.
 */
export function humanRun(speed: number, legLen: number, runIn: number) {
  const fr = (speed * speed) / (9.8 * Math.max(0.1, legLen))
  return Math.max(clamp(runIn, 0, 1), 0.5 * sstep(0.22, 0.45, fr) + 0.5 * sstep(0.62, 0.95, fr))
}

/**
 * Stride (metres the stance foot travels) and cycle rate for a ground speed and leg length (world metres).
 * `human`: the pace follows the speed (humanRun) and the cycle length follows Alexander's stride law, 2.3 L Fr^0.3, measured on
 * walking and running people: 1.15 m/s is about 120 steps a minute, 4.3 m/s about 200 (the old rule spun the legs at 185 and 236).
 */
export function gait(speed: number, legLen: number, runIn = 0, human = false) {
  if (human) {
    const r = humanRun(speed, legLen, runIn), { fast, run } = pace(r), duty = 0.6 - 0.05 * fast - 0.2 * run
    const cycle = Math.max(1e-3, legLen * 2.3 * Math.pow((speed * speed) / (9.8 * legLen), 0.3))
    return { duty, stride: Math.max(1e-3, duty * cycle), rate: Math.min(2 * Math.PI * 2.1, (2 * Math.PI * speed) / cycle), run: r }
  }
  const { fast, run } = pace(runIn)
  const duty = 0.62 - 0.08 * fast - 0.16 * run // fraction of the cycle a foot is planted: below 0.5 both feet leave the ground
  const stride = Math.max(1e-3, legLen * (0.66 + 0.14 * Math.min(speed, 2.6)) * (1 - 0.1 * run) * sstep(0, 0.9, speed))
  return { duty, stride, rate: Math.min(2 * Math.PI * 2.1, (2 * Math.PI * duty * speed) / stride), run: runIn } // capped: at a crawl the stride shrinks faster than the speed, which spun the legs when starting or stopping
}

export interface Leg { hip: number; knee: number; footPitch: number; z: number; y: number }

/** where one foot is, relative to the hip, in the body's forward/up axes (u = this foot's cycle position 0..1).
 *  `human` (0 or the run blend + 1): the swing follows a minimum-jerk path (the foot passes the planted one at mid-swing and sets down
 *  softly) with the heel highest early, behind the body, instead of a foot lifted high in front (a march) */
function track(u: number, duty: number, stride: number, lift: number, human = 0) {
  if (u < duty) { // planted, sliding back under the body; the heel lifts a little at toe-off and drops in at the strike (it lengthens the leg, so the pelvis dips less)
    const v = u / duty
    return { z: stride / 2 - stride * v, y: 0.035 * (sstep(0.74, 1, v) + 0.5 * (1 - sstep(0, 0.16, v))), swing: -1, v }
  }
  const v = (u - duty) / (1 - duty)                                                          // swinging forward
  if (human) {
    const p = 0.75 - 0.2 * (human - 1), e = v * v * v * (10 - 15 * v + 6 * v * v)
    return { z: -stride / 2 + stride * e, y: lift * Math.pow(Math.sin(Math.PI * Math.pow(v, p)), 0.8), swing: v, v }
  }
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

/** `air`: how high the lowest foot is off the ground (metres, 0 except in the short flight of a run); a rig adds it to the pelvis height so the body really leaves the ground */
export interface GaitOut { legs: [Leg, Leg]; arm: [number, number]; elbow: [number, number]; sway: number; twist: number; stride: number; air: number }

/**
 * phase: radians, one full cycle = 2π. L1/L2 in rig-local metres, stride in rig-local metres.
 * ground: ground height under each foot relative to the root (terrain-aware feet).
 */
export function solveGait(phase: number, L1: number, L2: number, stride: number, duty: number, runIn: number, ground: [number, number], hipZ: [number, number] = [0, 0], ankle = 0, human = false): GaitOut {
  const { fast, run } = pace(runIn), leg = L1 + L2, H = human ? 1 : 0
  const lift = 0.1 * leg * (1 + 0.35 * fast + 0.7 * run)        // how high the swinging foot clears the ground
  // ankle > 0: the leg is solved to the ankle, `ankle` metres above the sole, and the foot stays flat under it (solving to a point
  // along the shin slid the flat shoe forward and back by the shin's sweep at every step)
  const reachMax = 0.985 * (leg - ankle) + 0.035
  const u0 = (((phase / (2 * Math.PI)) % 1) + 1) % 1
  // a runner lands nearer under the body and pushes off well behind it (a person: ~0.3 m ahead, ~0.6 m behind)
  const back = H * stride * 0.14 * run
  const tr = [0, 1].map((i) => { const t = track((u0 + i * 0.5) % 1, duty, stride, lift, H && 1 + run); return { ...t, z0: t.z, z: t.z - back } })
  // pelvis height: where it would like to be (a slightly soft knee; springy and a little lower when running), but never so high
  // that a foot on the ground can not reach it. In a walk the second part is what makes the pelvis dip as each foot lands.
  // human: a walking stance leg is nearly straight over the foot (~15° knee, 99% reach to the ankle: the old 0.955 of the whole
  // leg was 95% and a 36° crouch); a running one bends ~40° at mid-stance, lowest there and highest in the flight
  const walkTop = human ? ankle + 0.99 * (leg - ankle) - 0.012 * fast * (1 - run) : 0.955 * leg - 0.012 * fast * (1 - run)
  const runWant = human ? ankle + 0.935 * (leg - ankle) + 0.035 * (1 - Math.cos(4 * Math.PI * (u0 - duty / 2))) : 0.93 * leg - 0.045 * Math.cos(4 * Math.PI * (u0 - duty / 2))
  let hip = walkTop + (runWant - walkTop) * run
  const gnd = [clamp(ground[0], -0.4, 0.4), clamp(ground[1], -0.4, 0.4)]
  // hipZ: each hip joint's forward offset when the pelvis turns with the stride; the foot path stays where it is on the ground
  const cap = (i: number) => gnd[i] + tr[i].y + ankle + Math.sqrt(Math.max(1e-4, reachMax * reachMax - (tr[i].z - hipZ[i]) ** 2))
  const c0 = cap(0), c1 = cap(1), k = 0.025                      // soft minimum of the two caps, so the dip has no kink
  const sm = (a: number, b: number) => { const h = clamp(0.5 + 0.5 * (b - a) / k, 0, 1); return b + (a - b) * h - k * h * (1 - h) }
  hip = sm(hip, sm(c0, c1)) // soft minimum of the wish and both feet's reach
  const out: Leg[] = [], zs: number[] = []
  for (let i = 0; i < 2; i++) {
    const t = tr[i]
    const s = solveLeg(L1, L2 - ankle, t.z - hipZ[i], -(hip - t.y - gnd[i] - ankle))
    // heel strike, flat, then toe-off; toe lifts before landing
    // a runner lands flatter (mid-foot), so the heel-first and toes-up angles fade with the run on a human body
    const hs = 1 - 0.75 * H * run
    const toe = t.swing < 0 ? (t.v < 0.1 ? -10 * hs * (1 - t.v / 0.1) : t.v > 0.72 ? 24 * sstep(0.72, 1, t.v) : 0) : (t.v > 0.7 ? -16 * hs * sstep(0.7, 1, t.v) : 0)
    out.push({ hip: s.hip, knee: s.knee, footPitch: -(s.hip + s.knee) + toe, z: t.z, y: t.y })
    zs.push(t.z0)
  }
  // human: a smaller swing and elbows near 90° at a run (the old 48° swing with a 112° fold put the fists at the chin)
  const half = Math.max(1e-3, stride / 2), A = H ? 20 + 10 * fast + 10 * run : 20 + 12 * fast + 16 * run
  // arms swing against the opposite leg, loose at a walk, driving at a run; the elbow folds more as the pace rises and as the arm comes forward
  const arm: [number, number] = [-(zs[1] / half) * A, -(zs[0] / half) * A]
  const bend = H ? 10 + 16 * fast + 48 * run : 12 + 20 * fast + 52 * run, fold = H ? 10 : 14
  const elbow: [number, number] = [-(bend + fold * Math.max(0, -arm[0] / A) * (1 + run)), -(bend + fold * Math.max(0, -arm[1] / A) * (1 + run))]
  return {
    legs: [out[0], out[1]], arm, elbow, stride, air: Math.min(tr[0].y, tr[1].y),
    sway: Math.sin(2 * Math.PI * u0 * 1) * (0.5 - 0.15 * run), // lateral weight shift, -1..1 (scaled by the rig)
    twist: (zs[0] - zs[1]) / (2 * half),                       // pelvis turns with the leading leg, -1..1
  }
}
