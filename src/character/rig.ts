import type * as THREE from 'three'
import type { Pose, Posture } from './pose'

/**
 * The character contract. Every body (Momo in avatar.ts, the GLB couple in skinned.ts, and the partner's copy in
 * multiplayer.ts) is driven the same way: something produces an AvatarFrame each frame, and the rig turns it into joints.
 * A new character only has to implement Rig.
 */
export interface Rig {
  root: THREE.Group
  /** world position just above the head (for name labels and hearts), updated by apply() */
  headWorld: THREE.Vector3
  /** standing height in metres (the camera frames taller bodies from further back) */
  height: number
  /** hip-to-ground length in metres; strides and seat heights are derived from it */
  legLen: number
  /** walks like a person: the pace and cadence follow the speed (gait.ts `human`); the controller and the partner's phase clock must use the same flag */
  human?: boolean
  apply(f: AvatarFrame): void
  /** world position of the right hand (a ball is held there); not every body has one */
  handWorld?(out: THREE.Vector3): THREE.Vector3
  dispose?(): void
  /** a body that plays its own walk clips counts its footfalls here (+1 per foot down), so step sounds follow the feet you see */
  footfall?: number
  /** ground height under a point, set by the world so a body that supports it plants its feet on slopes (foot IK); previews leave it unset */
  ground?: ((x: number, z: number) => number) | null
}

/** One frame of motion for a rig: pose values, locomotion, swimming, gaze and the current emote. */
export interface AvatarFrame {
  p: Pose; walkW: number; phase: number; run: number; speed: number; swim: number; swimCycle: number; swimSpeed: number; t: number; blink: number; idleBreath: number
  lookYaw: number; lookPitch: number; turnLean: number; speedLean: number
  /** 0..1 flight pose weight: body leaning forward, arms out, legs trailing (skinned rigs) */
  fly?: number
  /** world positions of the two oar handles while this person is rowing (hands hold them) */
  grips?: [THREE.Vector3, THREE.Vector3] | null
  /** world points for the two ankles (left, right): a motorcycle's footpegs, or a foot put down at a stop */
  pegs?: [THREE.Vector3, THREE.Vector3] | null
  /** a jump in progress: in the air (vertical speed, time since take-off), or the last moments of the landing (seconds left) */
  jump?: { air: boolean; vy: number; t: number; land: number } | null
  /** 0..1: hanging on a wall or a rope (the legs reach for the rock, the arms for grips) */
  hang?: number
  /** one hand reaching to a world point: holding the partner's hand, or reaching down to help them up */
  hand?: { side: 'l' | 'r'; at: THREE.Vector3 } | null
  /** used by skinned rigs: frame time, posture, walking backwards, current emote */
  dt?: number; post?: Posture; rev?: boolean; emote?: { n: string; t: number; d: number } | null
}

export type Role = 'bf' | 'gf'
/** saved appearance choices; validated server-side (valid_look). The finished gf.glb / bf.glb ignore them. */
export interface Look {
  hair: string; top: string; bottom: string
  skin: string; hairColor: string; topColor: string; bottomColor: string; shoeColor: string
}
export const defaultLook = (role: Role): Look => role === 'bf'
  ? { hair: 'quiff', top: 'sweater', bottom: 'jeans', skin: '#ecb994', hairColor: '#5a3a26', topColor: '#a9d3e8', bottomColor: '#4a5d78', shoeColor: '#fbf6ea' }
  : { hair: 'long', top: 'hoodie', bottom: 'skirt', skin: '#f6d3b8', hairColor: '#9a6a3a', topColor: '#f2b8c6', bottomColor: '#e7e1d6', shoeColor: '#e6a1a8' }

/** tilt a flying body about its hips (not its feet): the root turns by `tilt` and slides back so the hips stay put */
export function hipPivot(root: THREE.Object3D, hipH: number, tilt: number, yaw: number) {
  if (tilt < 0.01) return
  root.position.x -= Math.sin(yaw) * hipH * Math.sin(tilt); root.position.z -= Math.cos(yaw) * hipH * Math.sin(tilt)
  root.position.y += hipH * (1 - Math.cos(tilt))
}
