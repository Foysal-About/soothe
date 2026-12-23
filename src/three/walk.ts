import { gait, solveGait, type GaitOut } from '../character/gait'
import { height } from './terrain'

export interface WalkIn { phase: number; run: number; speed: number }
export interface RootXf { x: number; y: number; z: number; yaw: number; scale: number }

/**
 * One call for any rig: foot-planted gait (local metres) plus the ground height under each foot,
 * sampled from the real terrain so feet follow slopes. Two passes: the first finds where the feet land.
 * `yawAmp`: how far the pelvis turns with the leading leg (radians at full twist). The returned `yaw` is that turn; the legs are
 *  solved from the turned hip joints, so the planted feet stay put while the hips rotate over them. */
export function walkPose(f: WalkIn, L1: number, L2: number, hipX: [number, number], root: RootXf | null, yawAmp = 0, ankle = 0, human = false): GaitOut & { ground: [number, number]; yaw: number; run: number } {
  const k = root?.scale ?? 1, legWorld = (L1 + L2) * k
  const g = gait(f.speed, legWorld, f.run, human), stride = g.stride / k, run = g.run // human: the pace the speed asks for
  let ground: [number, number] = [0, 0]
  const first = solveGait(f.phase, L1, L2, stride, g.duty, run, ground, [0, 0], ankle, human)
  if (root) {
    const s = Math.sin(root.yaw), c = Math.cos(root.yaw)
    ground = [0, 1].map((i) => {
      const lx = hipX[i] * k, lz = (first.legs[i].z + 0.05) * k
      return height(root.x + lx * c + lz * s, root.z - lx * s + lz * c) - root.y
    }) as [number, number]
  }
  const yaw = first.twist * yawAmp, sy = Math.sin(yaw)
  return { ...solveGait(f.phase, L1, L2, stride, g.duty, run, ground, [-hipX[0] * sy, -hipX[1] * sy], ankle, human), ground, yaw, run }
}
