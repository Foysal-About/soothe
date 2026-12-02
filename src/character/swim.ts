// Swim pose shared by every rig. L = the rig's local leg length in metres, so BF, GF and Momo all scale.
// Conventions match gait.ts: degrees; a positive hip swings the thigh back; arm -180 = reaching straight forward
// when the body is prone (the torso axis points along the swim direction).
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
const sstep = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }
const mix = (a: number, b: number, k: number) => a + (b - a) * k

export interface SwimOut {
  pitch: number; hipY: number; roll: number; headPitch: number
  legs: [{ hip: number; knee: number; foot: number }, { hip: number; knee: number; foot: number }]
  arm: [number, number]; elbow: [number, number]; armOut: [number, number]
}

/** cycle: 0..1 stroke position. sf: 0 = treading water, 1 = full stroke. */
export function swimPose(cycle: number, sf: number, L: number): SwimOut {
  const tau = Math.PI * 2, c = cycle * tau
  const pitch = mix(8, 66, sstep(0.05, 0.75, sf))              // upright when treading, near-prone when swimming
  const hipY = -L * mix(0.72, 0.16, sstep(0.05, 0.75, sf))      // chest-deep when treading, hips just under the surface when swimming
  const legs = [0, 1].map((i) => {
    const ph = c + i * Math.PI
    const kick = { hip: 10 * Math.sin(ph) + 6, knee: 16 + 16 * Math.max(0, Math.sin(ph + 1.2)), foot: 28 }                    // flutter kick, toes pointed
    const tread = { hip: -46 + 22 * Math.sin(ph), knee: 62 + 22 * Math.cos(ph), foot: 0 }                                    // egg-beater under the body
    return { hip: mix(tread.hip, kick.hip, sf), knee: mix(tread.knee, kick.knee, sf), foot: mix(tread.foot, kick.foot, sf) }
  }) as SwimOut['legs']
  const arm = [0, 1].map((i) => {
    const u = (((cycle + i * 0.5) % 1) + 1) % 1
    const crawl = -180 + 360 * u                                                   // reach, pull under, trail, recover over the top
    const scull = -38 + 24 * Math.sin(c * 2 + i * Math.PI)                         // small sculling movements out to the side
    return mix(scull, crawl, sf)
  }) as [number, number]
  const elbow = [0, 1].map((i) => {
    const u = (((cycle + i * 0.5) % 1) + 1) % 1
    const crawl = -(20 + 60 * sstep(0.5, 0.7, u) * (1 - sstep(0.88, 1, u)))        // elbow lifts on recovery
    return mix(-55, crawl, sf)
  }) as [number, number]
  return {
    pitch, hipY, legs, arm, elbow,
    roll: Math.sin(c) * 0.14 * sf,
    headPitch: -pitch * 0.82,                                                      // keep looking where you are going
    armOut: [mix(0.75, 0.12, sf), mix(0.75, 0.12, sf)],
  }
}
