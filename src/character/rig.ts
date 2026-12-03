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
  apply(f: AvatarFrame): void
  /** world position of the right hand (a ball is held there); not every body has one */
  handWorld?(out: THREE.Vector3): THREE.Vector3
  dispose?(): void
}

/** One frame of motion for a rig: pose values, locomotion, swimming, gaze and the current emote. */
export interface AvatarFrame {
  p: Pose; walkW: number; phase: number; run: number; speed: number; swim: number; swimCycle: number; swimSpeed: number; t: number; blink: number; idleBreath: number
  lookYaw: number; lookPitch: number; turnLean: number; speedLean: number
  /** 0..1 flight pose weight: body leaning forward, arms out, legs trailing (skinned rigs) */
  fly?: number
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
