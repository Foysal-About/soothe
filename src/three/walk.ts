import { gait, solveGait, type GaitOut } from '../character/gait'
import { height } from './terrain'

export interface WalkIn { phase: number; run: number; speed: number }
export interface RootXf { x: number; y: number; z: number; yaw: number; scale: number }

/**
 * One call for any rig: foot-planted gait (local metres) plus the ground height under each foot,
 * sampled from the real terrain so feet follow slopes. Two passes: the first finds where the feet land.
 */
export function walkPose(f: WalkIn, L1: number, L2: number, hipX: [number, number], root: RootXf | null): GaitOut & { ground: [number, number] } {
  const k = root?.scale ?? 1, legWorld = (L1 + L2) * k
  const g = gait(f.speed, legWorld, f.run), stride = g.stride / k
  let ground: [number, number] = [0, 0]
  const first = solveGait(f.phase, L1, L2, stride, g.duty, f.run, ground)
  if (root) {
    const s = Math.sin(root.yaw), c = Math.cos(root.yaw)
    ground = [0, 1].map((i) => {
      const lx = hipX[i] * k, lz = (first.legs[i].z + 0.05) * k
      return height(root.x + lx * c + lz * s, root.z - lx * s + lz * c) - root.y
    }) as [number, number]
  }
  return { ...solveGait(f.phase, L1, L2, stride, g.duty, f.run, ground), ground }
}
