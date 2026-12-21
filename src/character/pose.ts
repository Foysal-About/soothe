export type Posture = 'stand' | 'crouch' | 'sit' | 'lie' | 'perch'

/** Every animatable joint / expression value. Angles in degrees; 0 = limb hanging down, negative = forward. */
export const KEYS = [
  'lift', 'torso', 'head', 'lookX', 'lookY', 'front',
  'shL', 'elL', 'shR', 'elR', 'hipL', 'kneeL', 'hipR', 'kneeR',
  'arc', 'open', 'smile', 'mouth', 'blush', 'breathAmt',
] as const
export type Key = (typeof KEYS)[number]
export type Pose = Record<Key, number>

const base: Pose = {
  lift: 0, torso: 0, head: 0, lookX: 0, lookY: 0, front: 0,
  shL: 8, elL: -10, shR: 8, elR: -10, hipL: 0, kneeL: 0, hipR: 0, kneeR: 0,
  arc: 0, open: 1, smile: 0.55, mouth: 0, blush: 0.5, breathAmt: 0,
}

export const POSTURES: Record<Posture, Pose> = {
  stand: base,
  crouch: { ...base, torso: 14, head: -8, shL: -35, elL: -30, shR: -35, elR: -30, hipL: -58, kneeL: 105, hipR: -62, kneeR: 108 },
  sit: { ...base, torso: -3, head: 2, shL: 28, elL: -6, shR: 22, elR: -10, hipL: -88, kneeL: 10, hipR: -80, kneeR: 16, smile: 0.7 },
  // sitting on a seat (swing, bench): thighs level, shins hanging, hands on the ropes
  perch: { ...base, torso: -2, head: 2, shL: -34, elL: -48, shR: -34, elR: -48, hipL: -88, kneeL: 92, hipR: -88, kneeR: 92, smile: 0.8, blush: 0.6 },
  lie: { ...base, lift: 13, torso: -90, head: 6, shL: 4, elL: -8, shR: 172, elR: -34, hipL: -92, kneeL: 4, hipR: -86, kneeR: 8, arc: -1, smile: 0.7, front: 0 },
}

/** seconds the body takes to settle after moving *into* a posture */
export const TRANSITION: Record<string, number> = {
  'stand>crouch': 0.32, 'crouch>stand': 0.4, 'crouch>sit': 0.5, 'sit>crouch': 0.45, 'sit>lie': 0.9, 'lie>sit': 0.9,
}
export const ORDER: Posture[] = ['lie', 'sit', 'crouch', 'stand']

export const clone = (p: Pose): Pose => ({ ...p })

const ramp = (t: number, d: number, edge = 0.3) => Math.max(0, Math.min(1, t / edge, (d - t) / edge))

/** Add the "emote" layer on top of the posture pose. t = seconds into emote, d = its duration. */
export function applyEmote(p: Pose, name: string, t: number, d: number) {
  const e = ramp(t, d)
  switch (name) {
    case 'wave':
      p.shR = lerp(p.shR, -158, e); p.elR = lerp(p.elR, -28 + 26 * Math.sin(t * 13), e)
      p.head += 6 * e; p.smile = lerp(p.smile, 1, e); p.arc = lerp(p.arc, 0.7, e); p.mouth = lerp(p.mouth, 0.35, e); p.front = lerp(p.front, 1, e)
      p.lift += 1.5 * e * Math.abs(Math.sin(t * 6.5))
      break
    case 'look':
      p.lookX = Math.sin(t * 1.5) * 1.1; p.lookY = Math.sin(t * 0.9 + 1) * 0.35; p.head += 9 * Math.sin(t * 1.5 + 0.4) * e
      break
    case 'giggle':
      p.arc = lerp(p.arc, 1, e); p.smile = 1; p.mouth = lerp(p.mouth, 0.5, e); p.torso += 3 * Math.sin(t * 18) * e
      p.lift += 6 * e * Math.abs(Math.sin(t * 9)); p.shL = lerp(p.shL, -20, e); p.shR = lerp(p.shR, -20, e); p.front = lerp(p.front, 1, e)
      break
    case 'reach': { // lean toward the water and dip a hand in
      const q = ramp(t, d, 0.7)
      p.torso += 16 * q; p.head += 8 * q; p.shR = lerp(p.shR, -62 - 10 * Math.sin(t * 5), q); p.elR = lerp(p.elR, -14, q); p.lookY = 0.7 * q
      p.arc = lerp(p.arc, 0.5, q); p.mouth = lerp(p.mouth, 0.2, q)
      break
    }
    case 'gaze':
      p.head += 4 * e; p.lookY = 0.45 * e; p.smile = lerp(p.smile, 0.8, e)
      break
    case 'doze':
      p.arc = -1; p.smile = 0.8; p.blush = 0.8
      break
    case 'breathe': {
      p.arc = -1; p.smile = 0.8
      break
    }
    case 'hug': { // arms open, then wrap in
      const wrap = ramp(t, d, 0.8)
      p.shL = lerp(p.shL, -78, wrap); p.shR = lerp(p.shR, -78, wrap); p.elL = lerp(p.elL, -55, wrap); p.elR = lerp(p.elR, -55, wrap)
      p.torso += 5 * wrap; p.head += 6 * wrap; p.arc = lerp(p.arc, 1, wrap); p.smile = 1; p.blush = 1
      break
    }
    case 'smooch': { // lean in, arms around them, eyes soft, a kiss
      const q = ramp(t, d, 0.7)
      p.shL = lerp(p.shL, -70, q); p.shR = lerp(p.shR, -70, q); p.elL = lerp(p.elL, -60, q); p.elR = lerp(p.elR, -60, q)
      p.torso += 9 * q; p.head += 12 * q; p.arc = lerp(p.arc, -1, q); p.smile = 1; p.blush = 1; p.mouth = lerp(p.mouth, 0.3, q)
      break
    }
    case 'kiss': { // hand to the lips, then the kiss is sent off
      const q = ramp(t, d, 0.5), th = Math.max(0, Math.min(1, (t / d - 0.5) / 0.22))
      p.shR = lerp(p.shR, -100 - 25 * th, q); p.elR = lerp(p.elR, -125 + 100 * th, q)
      p.head += 5 * q; p.arc = lerp(p.arc, 1, q); p.smile = 1; p.blush = lerp(p.blush, 0.9, q); p.mouth = lerp(p.mouth, 0.25, q); p.lift += 2 * th * q
      break
    }
    case 'whistle': { // a finger to the lips, head a little back, lips pursed
      const q = ramp(t, d, 0.3)
      p.head += -3 * q; p.mouth = lerp(p.mouth, 0.35, q); p.smile = lerp(p.smile, 0.4, q); p.lookY = lerp(p.lookY, 0.2, q)
      break
    }
    case 'throw': { // wind up, then the arm comes through
      const w = Math.min(1, t / (d * 0.4)), th = Math.max(0, Math.min(1, (t / d - 0.4) / 0.25))
      p.torso += -4 * w + 9 * th; p.head += 2 * th; p.smile = lerp(p.smile, 0.7, w)
      break
    }
    case 'offer': { // an arm held out, holding something small
      const q = ramp(t, d, 0.5)
      p.shR = lerp(p.shR, -72, q); p.elR = lerp(p.elR, -30, q); p.torso += 4 * q; p.head += 5 * q
      p.smile = 1; p.arc = lerp(p.arc, 0.8, q); p.blush = lerp(p.blush, 0.6, q)
      break
    }
    case 'dance': { // a happy sway: arms swing alternately, hips bounce on the beat, head bobs
      const q = t * 5.2, sn = Math.sin(q), cs = Math.cos(q)
      p.lift += 2.2 * e * Math.abs(sn); p.shL = lerp(p.shL, -62 + 52 * sn, e); p.shR = lerp(p.shR, -62 - 52 * sn, e)
      p.elL = lerp(p.elL, -78 - 20 * cs, e); p.elR = lerp(p.elR, -78 + 20 * cs, e); p.torso += 3 * sn * e; p.head += 5 * cs * e
      p.hipL = lerp(p.hipL, sn > 0 ? -16 : 0, e); p.hipR = lerp(p.hipR, sn > 0 ? 0 : -16, e); p.kneeL = lerp(p.kneeL, sn > 0 ? 24 : 4, e); p.kneeR = lerp(p.kneeR, sn > 0 ? 4 : 24, e)
      p.smile = lerp(p.smile, 1, e); p.arc = lerp(p.arc, 0.8, e); p.mouth = lerp(p.mouth, 0.35, e); p.blush = lerp(p.blush, 0.8, e)
      break
    }
    case 'sway': { // slow dance: arms around each other, weight rocking from foot to foot, cheek close
      const q = ramp(t, d, 0.9), s = Math.sin(t * 1.8)
      p.shL = lerp(p.shL, -62, q); p.shR = lerp(p.shR, -62, q); p.elL = lerp(p.elL, -52, q); p.elR = lerp(p.elR, -52, q)
      p.torso += (5 + 1.5 * s) * q; p.head += (8 + 3 * Math.sin(t * 0.9)) * q; p.lift += 1.2 * q * Math.abs(s)
      p.hipL = lerp(p.hipL, s > 0 ? -7 * s : 0, q); p.hipR = lerp(p.hipR, s < 0 ? 7 * s : 0, q); p.kneeL = lerp(p.kneeL, s > 0 ? 10 * s : 0, q); p.kneeR = lerp(p.kneeR, s < 0 ? -10 * s : 0, q)
      p.smile = lerp(p.smile, 1, q); p.arc = lerp(p.arc, -1, q); p.blush = lerp(p.blush, 1, q)
      break
    }
    case 'hop':
      p.lift += 14 * Math.sin(Math.PI * Math.min(1, t / d)); p.shL = -40; p.shR = -40; p.smile = 1; p.mouth = 0.5
      break
  }
}

/** legs pump with the swing: shins kick out going forward, tuck going back */
export function applySwingLegs(p: Pose, vel: number, angle: number) {
  const k = Math.max(-1, Math.min(1, vel * 1.7)) // + = travelling backward
  p.kneeL = p.kneeR = 62 + 38 * k; p.hipL = p.hipR = -80 - 8 * k
  p.torso += -3 + angle * 8; p.head += -angle * 6
}
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/**
 * Spring every pose value toward its target (critically damped, near enough). The face and eyes move quicker;
 * a body that is sitting or lying settles slower. The local player and the partner use the same springs.
 */
export function springPose(pose: Pose, vel: Pose, tgt: Pose, post: Posture, dt: number) {
  const slow = post === 'lie' || post === 'sit' || post === 'perch'
  for (const key of KEYS) {
    const fast = key === 'lookX' || key === 'lookY' || key === 'open' || key === 'arc' || key === 'mouth' || key === 'smile'
    const w = fast ? 14 : slow ? 6.5 : 8.5, z = fast ? 0.9 : 0.72
    const v = vel[key] + (w * w * (tgt[key] - pose[key]) - 2 * z * w * vel[key]) * dt
    vel[key] = v; pose[key] += v * dt
  }
}
export const zeroPose = (): Pose => Object.fromEntries(KEYS.map((k) => [k, 0])) as Pose

/** Swimming starts deeper than it stops, so wading along the edge doesn't flicker. Derived from water depth alone,
 * so the partner's screen reaches the same answer with nothing sent over the network. */
export const swimNow = (swimming: boolean, depth: number) => (swimming ? depth >= 0.7 : depth > 0.95)

/** Eyelids: a quick blink every few seconds, sometimes (`double` = chance) two in a row. `value` is 0 open .. 1 shut. */
export class Blink {
  value = 0
  private t = -1; private next = 2; private double: number
  constructor(double = 0) { this.double = double }
  update(dt: number) {
    this.next -= dt
    if (this.next <= 0 && this.t < 0) { this.t = 0; this.next = Math.random() < this.double ? 0.25 : 2 + Math.random() * 3.5 }
    if (this.t >= 0) { this.t += dt; const k = this.t / 0.14; this.value = k < 1 ? Math.sin(k * Math.PI) : 0; if (k >= 1) { this.t = -1; this.value = 0 } }
    return this.value
  }
}
