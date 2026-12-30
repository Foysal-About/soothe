/* Procedural sounds. Each one-shot recipe schedules its sources into `dst` (the input a Core.shot handed out) at time t
   and returns how long it lasts. Loop builders return the sources they started, for a Loop to stop later.
   Recordings (public/audio) are preferred where they exist; these are what plays when one is missing, plus the
   sounds that are better made than recorded: songbirds with endless variety, distant voices, engines that follow revs. */
import type { Core, Src } from './core'
import { rnd } from './core'

type C = AudioContext
const pick = <T>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)]

/* ---------------------------------------------------------------- building blocks ---------------------------------------------------------------- */

function env(c: C, to: AudioNode, t: number, peak: number, a: number, d: number, hold = 0) {
  const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a)
  if (hold) g.gain.setValueAtTime(Math.max(0.0002, peak), t + a + hold)
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + d); g.connect(to); return g
}
function filt(c: C, type: BiquadFilterType, f: number, q: number, to: AudioNode) { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b }
/** a pitched note with a glide: f0 to f1 over its length */
function tone(c: C, to: AudioNode, t: number, f0: number, f1: number, dur: number, vol: number, type: OscillatorType = 'sine', a = 0.01) {
  const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur)
  o.connect(env(c, to, t, vol, a, Math.max(0.01, dur - a))); o.start(t); o.stop(t + dur + 0.05); return o
}
/** noise through a filter with a percussive envelope */
function hiss(c: C, buf: AudioBuffer, to: AudioNode, t: number, type: BiquadFilterType, f: number, q: number, vol: number, a: number, d: number, rate = 1) {
  const s = c.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate
  const fl = filt(c, type, f, q, env(c, to, t, vol, a, d)); s.connect(fl); s.start(t, Math.random() * Math.max(0, buf.duration - a - d - 0.1), a + d + 0.05); return fl
}
/** a slow random wobble on a parameter (gusts, swells), from an LFO */
function lfo(c: C, f: number, depth: number, p: AudioParam, type: OscillatorType = 'sine'): OscillatorNode {
  const o = c.createOscillator(); o.type = type; o.frequency.value = f; const g = c.createGain(); g.gain.value = depth; o.connect(g); g.connect(p); o.start(); return o
}
function loopNoise(c: C, buf: AudioBuffer, to: AudioNode, rate = 1): AudioBufferSourceNode {
  const s = c.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; s.connect(to); s.start(c.currentTime, Math.random() * buf.duration); return s
}

/* ---------------------------------------------------------------- birds and beasts ---------------------------------------------------------------- */

export type Bird = 'warbler' | 'chickadee' | 'robin' | 'dove' | 'finch' | 'wren' | 'cuckoo' | 'tropical' | 'toucan' | 'parrot' | 'whoop' | 'gull' | 'owl' | 'crow' | 'duck' | 'woodpecker'

/** a bird's call; vol is the peak at the source. Every call is a little different (pitch, length, number of notes). */
export function bird(core: Core, dst: AudioNode, t: number, kind: Bird, vol = 0.5): number {
  const c = core.ctx!, p = rnd(0.9, 1.12)
  switch (kind) {
    case 'warbler': { // a quick tumbling run of thin notes, then a little flourish
      const n = 6 + Math.floor(Math.random() * 7); let at = t
      for (let i = 0; i < n; i++) { const f = (4200 + 900 * Math.sin(i * 1.7)) * p; tone(c, dst, at, f * 1.15, f * 0.8, 0.05, vol * (0.6 + 0.4 * Math.random())); at += 0.065 - i * 0.002 }
      tone(c, dst, at + 0.02, 3600 * p, 5400 * p, 0.12, vol * 0.7); return at - t + 0.2
    }
    case 'chickadee': { tone(c, dst, t, 3950 * p, 3800 * p, 0.32, vol, 'sine', 0.03); tone(c, dst, t + 0.42, 3420 * p, 3360 * p, 0.3, vol * 0.85, 'sine', 0.03); return 0.8 }
    case 'robin': { // carolling phrases: up-and-down slurred notes
      const n = 3 + Math.floor(Math.random() * 4); let at = t
      for (let i = 0; i < n; i++) { const f = rnd(2200, 3200) * p, d = rnd(0.12, 0.2), up = Math.random() < 0.5; tone(c, dst, at, up ? f * 0.8 : f * 1.2, up ? f * 1.2 : f * 0.85, d, vol, 'sine', 0.02); tone(c, dst, at, (up ? f * 0.8 : f * 1.2) * 2, (up ? f * 1.2 : f * 0.85) * 2, d, vol * 0.12); at += d + rnd(0.06, 0.14) }
      return at - t
    }
    case 'dove': { // a soft low coo-OO-oo-oo
      const lp = filt(c, 'lowpass', 900, 0.7, dst), base = rnd(480, 560)
      const notes: [number, number][] = [[0, 0.25], [0.32, 0.5], [0.95, 0.3], [1.35, 0.32]]
      notes.forEach(([d0, len], i) => tone(c, lp, t + d0, base * (i === 1 ? 1.12 : 1), base * (i === 1 ? 1.02 : 0.94), len, vol * (i === 1 ? 1 : 0.75), 'sine', 0.06))
      return 1.8
    }
    case 'finch': { // a bright buzzy rising trill
      const n = 5 + Math.floor(Math.random() * 5); let at = t
      for (let i = 0; i < n; i++) { const o = tone(c, dst, at, 2900 * p + i * 120, 4300 * p + i * 90, 0.06, vol * 0.8); lfo(c, 70, 300, o.frequency).stop(at + 0.1); at += 0.075 }
      return at - t + 0.1
    }
    case 'wren': { // a long, fast, loud jumble
      let at = t; const end = t + rnd(0.9, 1.5)
      while (at < end) { const f = rnd(3500, 7000) * p; tone(c, dst, at, f, f * rnd(0.7, 1.3), 0.035, vol * rnd(0.5, 1)); at += 0.042 }
      return end - t + 0.05
    }
    case 'cuckoo': { tone(c, dst, t, 690 * p, 670 * p, 0.24, vol, 'sine', 0.03); tone(c, dst, t + 0.34, 570 * p, 550 * p, 0.32, vol * 0.9, 'sine', 0.03); return 0.75 }
    case 'tropical': { // long whistled glides
      const reps = 1 + Math.floor(Math.random() * 3); let at = t
      for (let i = 0; i < reps; i++) { const f = rnd(1400, 2200) * p; tone(c, dst, at, f, f * 2, 0.22, vol, 'sine', 0.02); tone(c, dst, at + 0.22, f * 2, f * 0.8, 0.3, vol * 0.8); at += 0.7 }
      return at - t
    }
    case 'toucan': case 'crow': { // croaks and caws: a rough buzz through a nasal band
      const n = kind === 'crow' ? 2 + Math.floor(Math.random() * 2) : 3, f0 = kind === 'crow' ? rnd(480, 560) : rnd(330, 420), band = kind === 'crow' ? 1150 : 1300
      const bp = filt(c, 'bandpass', band, 2, dst)
      for (let i = 0; i < n; i++) {
        const at = t + i * (kind === 'crow' ? 0.42 : 0.24), d = kind === 'crow' ? 0.3 : 0.14
        const o = tone(c, bp, at, f0 * 1.05, f0 * 0.85, d, vol * 1.6, 'sawtooth', 0.015); lfo(c, 38, f0 * 0.12, o.frequency, 'square').stop(at + d + 0.05)
        hiss(c, core.white, bp, at, 'bandpass', band, 1.5, vol * 0.4, 0.01, d)
      }
      return n * 0.42
    }
    case 'parrot': { const bp = filt(c, 'bandpass', 1900, 1.4, dst); tone(c, bp, t, 1500 * p, 2400 * p, 0.25, vol * 1.4, 'sawtooth', 0.01); hiss(c, core.white, bp, t, 'bandpass', 2200, 2, vol * 0.5, 0.01, 0.25); return 0.35 }
    case 'whoop': { // a far-off rising hoot, a few times faster and faster
      let at = t; const n = 3 + Math.floor(Math.random() * 3)
      for (let i = 0; i < n; i++) { const o = tone(c, dst, at, rnd(380, 450), rnd(820, 980), 0.42 - i * 0.04, vol, 'triangle', 0.05); lfo(c, 6, 18, o.frequency).stop(at + 0.5); at += 0.55 - i * 0.07 }
      return at - t
    }
    case 'gull': { // kee-ow, rough and falling
      const n = 1 + Math.floor(Math.random() * 3), bp = filt(c, 'bandpass', 1900, 2.5, dst)
      for (let i = 0; i < n; i++) { const at = t + i * 0.42, o = tone(c, bp, at, rnd(1500, 1750) * p, rnd(950, 1100) * p, 0.34, vol * 1.6, 'sawtooth', 0.02); lfo(c, 68, 90, o.frequency).stop(at + 0.4) }
      return n * 0.42
    }
    case 'owl': { // hoo, hoo-hoo, hooo
      const lp = filt(c, 'lowpass', 700, 0.7, dst), f = rnd(360, 400)
      const notes: [number, number][] = [[0, 0.45], [0.75, 0.2], [1.0, 0.2], [1.3, 0.6]]
      for (const [d0, len] of notes) tone(c, lp, t + d0, f * 1.02, f * 0.94, len, vol, 'sine', 0.06)
      return 2
    }
    case 'duck': {
      const n = 2 + Math.floor(Math.random() * 3), bp = filt(c, 'bandpass', 1000, 2.2, dst), bp2 = filt(c, 'bandpass', 2100, 3, dst)
      for (let i = 0; i < n; i++) { const at = t + i * 0.22; tone(c, bp, at, 280, 230, 0.14, vol * 1.8, 'sawtooth', 0.008); tone(c, bp2, at, 280, 230, 0.14, vol * 0.8, 'sawtooth', 0.008) }
      return n * 0.22
    }
    case 'woodpecker': { // a drum roll that speeds up and fades
      const n = 12 + Math.floor(Math.random() * 8), bp = filt(c, 'bandpass', 1500, 4, dst); let at = t
      for (let i = 0; i < n; i++) { hiss(c, core.white, bp, at, 'bandpass', 1600, 3, vol * (1 - i / n * 0.6), 0.002, 0.03); tone(c, dst, at, 900, 600, 0.03, vol * 0.3); at += 0.06 - i * 0.0012 }
      return at - t
    }
  }
}

/** frogs: a croaky ribbit, or a tree frog's peep */
export function frog(core: Core, dst: AudioNode, t: number, vol = 0.5): number {
  const c = core.ctx!
  if (Math.random() < 0.4) { for (let i = 0; i < 2; i++) tone(c, dst, t + i * 0.18, 2500, 3100, 0.05, vol * 0.6); return 0.4 }
  const bp = filt(c, 'bandpass', rnd(600, 900), 3, dst)
  for (let i = 0; i < 2; i++) { const at = t + i * 0.12, o = tone(c, bp, at, rnd(280, 340), 260, 0.08, vol * 1.6, 'sawtooth', 0.005); lfo(c, 32, 120, o.frequency, 'square').stop(at + 0.1) }
  return 0.3
}

/** a dog: 'bark' (size 0 small .. 1 big), 'whine' (a soft whimper), 'yip' (small and excited) */
export function dog(core: Core, dst: AudioNode, t: number, kind: 'bark' | 'whine' | 'yip', vol = 0.5, size = 0.4): number {
  const c = core.ctx!
  if (kind === 'whine') { const o = tone(c, dst, t, 950, 1050, 0.55, vol * 0.5, 'triangle', 0.08); o.frequency.cancelScheduledValues(t); o.frequency.setValueAtTime(950, t); o.frequency.linearRampToValueAtTime(1350, t + 0.25); o.frequency.linearRampToValueAtTime(980, t + 0.55); lfo(c, 7, 25, o.frequency).stop(t + 0.6); return 0.6 }
  const f0 = kind === 'yip' ? rnd(650, 760) : (560 - size * 260) * rnd(0.92, 1.08), d = kind === 'yip' ? 0.09 : 0.12 + size * 0.06
  const bp = filt(c, 'bandpass', kind === 'yip' ? 1500 : 1100 - size * 300, 1.3, dst)
  const o = tone(c, bp, t, f0, f0 * 0.65, d, vol * 2.2, 'sawtooth', 0.004); o.frequency.cancelScheduledValues(t); o.frequency.setValueAtTime(f0 * 0.9, t); o.frequency.linearRampToValueAtTime(f0 * 1.15, t + d * 0.25); o.frequency.exponentialRampToValueAtTime(f0 * 0.6, t + d)
  hiss(c, core.white, bp, t, 'bandpass', 1600 - size * 400, 1, vol * 0.7, 0.003, d * 0.8)
  return d + 0.05
}

/* ---------------------------------------------------------------- people ---------------------------------------------------------------- */

const VOWELS: [number, number][] = [[730, 1090], [530, 1840], [270, 2290], [570, 840], [300, 870], [660, 1720], [490, 1350]]
/**
 * Talking heard from a few metres off: a voice with real intonation and vowel formants, no words. f0 is the speaking pitch
 * (about 115 for a man, 205 for a woman, higher for a child); `rate` syllables per second.
 */
export function babble(core: Core, dst: AudioNode, t: number, dur: number, f0: number, vol = 0.4, rate = 5): number {
  const c = core.ctx!, o = c.createOscillator(); o.type = 'sawtooth'
  const amp = c.createGain(); amp.gain.value = 0
  const f1 = filt(c, 'bandpass', 600, 6, dst), f2 = filt(c, 'bandpass', 1500, 9, dst), g2 = c.createGain(); g2.gain.value = 0.5; g2.connect(f2)
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600; o.connect(lp); lp.connect(amp); amp.connect(f1); amp.connect(g2)
  const breath = c.createBufferSource(); breath.buffer = core.white; const bg = c.createGain(); bg.gain.value = 0.04; breath.connect(bg); bg.connect(amp)
  let at = t, pitch = f0
  o.frequency.setValueAtTime(f0, t)
  while (at < t + dur - 0.15) {
    // a phrase of 3 to 9 syllables, then a breath
    const n = 3 + Math.floor(Math.random() * 7)
    for (let i = 0; i < n && at < t + dur - 0.15; i++) {
      const len = rnd(0.7, 1.3) / rate, [F1, F2] = pick(VOWELS), stress = i === 0 || Math.random() < 0.25 ? 1 : 0.7
      pitch = f0 * (1 + 0.12 * Math.sin(at * 2.1) + (i === n - 1 ? -0.12 : 0) + rnd(-0.05, 0.05))
      o.frequency.linearRampToValueAtTime(pitch, at + len * 0.4)
      f1.frequency.setTargetAtTime(F1 * (f0 > 170 ? 1.12 : 1), at, 0.02); f2.frequency.setTargetAtTime(F2 * (f0 > 170 ? 1.12 : 1), at, 0.02)
      amp.gain.setTargetAtTime(vol * stress, at + 0.01, 0.018); amp.gain.setTargetAtTime(vol * 0.15, at + len * 0.7, 0.02)
      at += len
    }
    amp.gain.setTargetAtTime(0, at, 0.03); at += rnd(0.2, 0.55)
  }
  amp.gain.setTargetAtTime(0, at, 0.04)
  o.start(t); o.stop(at + 0.3); breath.start(t, 0, at - t + 0.3)
  return at - t + 0.2
}

/** a short laugh: breathy ha-ha-has falling in pitch */
export function laugh(core: Core, dst: AudioNode, t: number, f0: number, vol = 0.4): number {
  const c = core.ctx!, n = 3 + Math.floor(Math.random() * 4), f1 = filt(c, 'bandpass', f0 > 170 ? 850 : 720, 5, dst), f2 = filt(c, 'bandpass', f0 > 170 ? 1350 : 1150, 7, dst)
  let at = t
  for (let i = 0; i < n; i++) {
    const f = f0 * (1.35 - i * 0.07), len = rnd(0.08, 0.11)
    const o = tone(c, f1, at, f, f * 0.9, len, vol * 1.4, 'sawtooth', 0.01); o.connect(f2)
    hiss(c, core.white, f1, at, 'bandpass', 1400, 1, vol * 0.5, 0.01, len)
    at += len + rnd(0.05, 0.08)
  }
  return at - t
}

/* ---------------------------------------------------------------- the body ---------------------------------------------------------------- */

export type Surface = 'grass' | 'leaf' | 'gravel' | 'wood' | 'snow' | 'stone' | 'sand' | 'water' | 'mud'

/** a footstep made from noise when no recording exists; power 0 (slow walk) .. 1 (sprint) */
export function foot(core: Core, dst: AudioNode, t: number, s: Surface, power: number): number {
  const c = core.ctx!, w = 0.5 + power * 0.7
  switch (s) {
    case 'wood': tone(c, dst, t, 190, 120, 0.09, 0.5 * w, 'sine', 0.002); hiss(c, core.white, dst, t, 'bandpass', 900, 2, 0.35 * w, 0.002, 0.06); return 0.12
    case 'stone': hiss(c, core.white, dst, t, 'highpass', 2200, 0.7, 0.3 * w, 0.001, 0.04); hiss(c, core.pink, dst, t, 'lowpass', 600, 0.6, 0.3 * w, 0.003, 0.06); return 0.08
    case 'gravel': for (let i = 0; i < 4; i++) hiss(c, core.white, dst, t + i * 0.018 + Math.random() * 0.01, 'bandpass', rnd(2500, 4500), 1.5, 0.25 * w, 0.002, 0.035); return 0.12
    case 'snow': hiss(c, core.pink, dst, t, 'lowpass', 1500, 0.6, 0.45 * w, 0.03, 0.14); for (let i = 0; i < 3; i++) hiss(c, core.white, dst, t + 0.02 + i * 0.03, 'bandpass', 1800, 2, 0.12 * w, 0.004, 0.03); return 0.2
    case 'sand': hiss(c, core.pink, dst, t, 'bandpass', 1100, 0.7, 0.35 * w, 0.02, 0.12); return 0.16
    case 'water': hiss(c, core.white, dst, t, 'bandpass', 1300, 0.8, 0.45 * w, 0.01, 0.16); hiss(c, core.brown, dst, t + 0.03, 'lowpass', 500, 0.7, 0.4 * w, 0.02, 0.15); return 0.22
    case 'mud': hiss(c, core.brown, dst, t, 'lowpass', 420, 1.5, 0.6 * w, 0.01, 0.12); hiss(c, core.white, dst, t + 0.05, 'bandpass', 900, 3, 0.15 * w, 0.01, 0.08); return 0.2
    case 'leaf': hiss(c, core.white, dst, t, 'bandpass', 3200, 0.8, 0.22 * w, 0.004, 0.09); hiss(c, core.pink, dst, t, 'lowpass', 700, 0.5, 0.3 * w, 0.006, 0.07); return 0.12
    default: hiss(c, core.pink, dst, t, 'lowpass', 520 + 260 * power, 0.5, 0.45 * w, 0.008, 0.08); hiss(c, core.white, dst, t, 'highpass', 3500, 0.5, 0.06 * w, 0.004, 0.05); return 0.1
  }
}
/** the body's weight behind a running stride or a landing: a low thud */
export function thud(core: Core, dst: AudioNode, t: number, vol: number): number { tone(core.ctx!, dst, t, 95, 48, 0.14, vol, 'sine', 0.003); return 0.16 }
/** clothes moving: sitting down, standing up, lying back, a hug */
export function rustle(core: Core, dst: AudioNode, t: number, vol: number, len = 0.35): number {
  const c = core.ctx!; hiss(c, core.pink, dst, t, 'bandpass', 2600, 0.7, vol, len * 0.35, len * 0.65); hiss(c, core.white, dst, t + len * 0.4, 'bandpass', 3800, 1, vol * 0.5, 0.05, len * 0.4); return len + 0.05
}
/** air moving past: a jump, a wing beat, a throw */
export function whoosh(core: Core, dst: AudioNode, t: number, vol: number, len = 0.3, f0 = 450, f1 = 1300): number {
  const c = core.ctx!, s = c.createBufferSource(); s.buffer = core.pink
  const bp = filt(c, 'bandpass', f0, 1.2, env(c, dst, t, vol, len * 0.45, len * 0.55)); bp.frequency.setValueAtTime(f0, t); bp.frequency.exponentialRampToValueAtTime(f1, t + len * 0.5); bp.frequency.exponentialRampToValueAtTime(f0 * 0.8, t + len)
  s.connect(bp); s.start(t, Math.random(), len + 0.05); return len
}
/** into the water: a splash, size 0..1 */
export function splash(core: Core, dst: AudioNode, t: number, size: number): number {
  const c = core.ctx!, len = 0.35 + size * 0.5
  hiss(c, core.white, dst, t, 'bandpass', 1500, 0.7, 0.6 * (0.5 + size), 0.008, len); hiss(c, core.brown, dst, t, 'lowpass', 600, 0.8, 0.7 * (0.5 + size), 0.01, len * 0.7)
  for (let i = 0; i < 5 + size * 6; i++) { const at = t + 0.1 + Math.random() * len, f = rnd(500, 1400); tone(c, dst, at, f, f * 1.8, 0.04, 0.12) } // bubbles and drops
  return len + 0.2
}
/** a swimming stroke: a soft slosh */
export function stroke(core: Core, dst: AudioNode, t: number, vol: number): number {
  const c = core.ctx!, fl = hiss(c, core.pink, dst, t, 'bandpass', 500, 0.9, vol, 0.08, 0.3); (fl as BiquadFilterNode).frequency.setValueAtTime(400, t); (fl as BiquadFilterNode).frequency.linearRampToValueAtTime(1100, t + 0.3); return 0.4
}
/** a breath of bubbles under water */
export function bubbles(core: Core, dst: AudioNode, t: number, vol: number): number {
  const c = core.ctx!, n = 4 + Math.floor(Math.random() * 6)
  for (let i = 0; i < n; i++) { const at = t + i * rnd(0.03, 0.09), f = rnd(260, 700); tone(c, dst, at, f, f * 2.2, 0.05, vol) }
  return n * 0.09
}
/** a wooden door: open (a creak) or shut (a thud with a latch click) */
export function door(core: Core, dst: AudioNode, t: number, open: boolean): number {
  const c = core.ctx!
  if (open) {
    const bp = filt(c, 'bandpass', 950, 6, dst), o = tone(c, bp, t, 85, 70, 0.7, 0.9, 'sawtooth', 0.08); lfo(c, 23, 25, o.frequency, 'square').stop(t + 0.8)
    return 0.8
  }
  tone(c, dst, t, 85, 45, 0.25, 0.9, 'sine', 0.003); hiss(c, core.brown, dst, t, 'lowpass', 350, 0.7, 0.8, 0.003, 0.18); hiss(c, core.white, dst, t + 0.03, 'bandpass', 3200, 4, 0.3, 0.001, 0.03)
  return 0.3
}
/** something solid hit hard: a thump, with a metal clang for a car (`metal`) */
export function impact(core: Core, dst: AudioNode, t: number, strength: number, metal: boolean): number {
  const c = core.ctx!, k = Math.max(0.2, Math.min(1, strength))
  tone(c, dst, t, 120, 42, 0.3, 0.6 * k, 'sine', 0.004); hiss(c, core.brown, dst, t, 'lowpass', 500, 0.6, 0.6 * k, 0.003, 0.25)
  if (metal && k > 0.3) for (const f of [523, 1187, 1872, 2633]) tone(c, dst, t, f, f * 0.98, 0.5 * k, 0.05 * k, 'sine', 0.002)
  return 0.6
}

/* ---------------------------------------------------------------- weather ---------------------------------------------------------------- */

/** thunder: a crack when close (near 0..1), then a long rumble that rolls in swells */
export function thunder(core: Core, dst: AudioNode, t: number, k: number, near: number): number {
  const c = core.ctx!, len = 4 + near * 2
  if (near > 0.5) hiss(c, core.white, dst, t, 'highpass', 1200, 0.5, 0.8 * k * near, 0.003, 0.25)
  const s = c.createBufferSource(); s.buffer = core.brown
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(380 + near * 500, t); lp.frequency.exponentialRampToValueAtTime(80, t + len)
  const g = c.createGain(); g.gain.setValueAtTime(0.0001, t)
  let at = t; const peak = 1.1 * k
  for (let i = 0; i < 4; i++) { const v = peak * (i === 0 ? 1 : rnd(0.35, 0.8)); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v), at + rnd(0.08, 0.3)); at += rnd(0.5, 1.2); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v * 0.3), at) }
  g.gain.exponentialRampToValueAtTime(0.0001, t + len)
  s.connect(lp); lp.connect(g); g.connect(dst); s.start(t, Math.random(), len + 0.1)
  return len
}

/* ---------------------------------------------------------------- beds (loop builders) ---------------------------------------------------------------- */
// Each returns a Loop builder: (dst, ctx, loop) => sources. Some keep handles in loop.nodes for live steering.
type Builder = (dst: AudioNode, c: C, L: { nodes: Record<string, AudioNode | AudioParam> }) => Src[] | null

/** night insects: a few crickets, each its own pitch and chirp rhythm */
export const crickets = (n: number): Builder => (dst, c) => {
  const out: Src[] = []
  for (let i = 0; i < n; i++) {
    const o = c.createOscillator(); o.frequency.value = rnd(4100, 5200); const pulse = c.createGain(); pulse.gain.value = 0.5; const chirp = c.createGain(); chirp.gain.value = 0.5
    const pan = c.createStereoPanner(); pan.pan.value = rnd(-0.8, 0.8); const g = c.createGain(); g.gain.value = rnd(0.012, 0.025)
    o.connect(pulse); pulse.connect(chirp); chirp.connect(g); g.connect(pan); pan.connect(dst); o.start()
    out.push(o, lfo(c, rnd(28, 45), 0.5, pulse.gain, 'square'), lfo(c, rnd(1.4, 2.8), 0.5, chirp.gain, 'square'))
  }
  return out
}
/** daytime insects: a faint high buzz that swells (cicadas in the heat, bees in the flowers) */
export const insects: Builder = (dst, c) => {
  const s = c.createBufferSource(); s.buffer = whiteOf(c); s.loop = true
  const bp = filt(c, 'bandpass', 6200, 8, dst), g = c.createGain(); g.gain.value = 0.05; s.connect(g); g.connect(bp); s.start()
  return [s, lfo(c, 0.07, 0.035, g.gain), lfo(c, 0.31, 600, bp.frequency)]
}
/** wind: band-passed noise whose level and colour gust; `tone` (loop.nodes.f) is steered by the director */
export const wind = (core: Core): Builder => (dst, c, L) => {
  const g = c.createGain(); g.gain.value = 0.7; const bp = filt(c, 'bandpass', 420, 0.7, g); g.connect(dst)
  const s = loopNoise(c, core.brown, bp); const hi = filt(c, 'highpass', 2500, 0.5, dst), hg = c.createGain(); hg.gain.value = 0.05; hg.connect(hi); loopNoise(c, core.pink, hg)
  L.nodes.f = bp.frequency
  return [s, lfo(c, 0.09, 0.3, g.gain), lfo(c, 0.23, 0.12, g.gain), lfo(c, 0.07, 160, bp.frequency), lfo(c, 0.13, 0.03, hg.gain)]
}
/** leaves in the trees: bright, gusty noise */
export const leaves = (core: Core): Builder => (dst, c) => {
  const g = c.createGain(); g.gain.value = 0.5; const bp = filt(c, 'bandpass', 3200, 0.6, g); g.connect(dst)
  return [loopNoise(c, core.white, bp), lfo(c, 0.17, 0.35, g.gain), lfo(c, 0.41, 0.15, g.gain), lfo(c, 0.11, 900, bp.frequency)]
}
/** a brook (flow 1) or water lapping at a shore (flow 0) */
export const brook = (core: Core): Builder => (dst, c, L) => {
  const s = c.createBufferSource(); s.buffer = core.brown; s.loop = true
  const hi = filt(c, 'highpass', 160, 0.5, dst), lo = filt(c, 'lowpass', 1100, 0.5, hi), babble = filt(c, 'bandpass', 650, 1.2, dst)
  s.connect(lo); s.connect(babble); s.start()
  const sp = c.createBufferSource(); sp.buffer = core.white; sp.loop = true; const sg = c.createGain(); sg.gain.value = 0.04; sp.connect(sg); sg.connect(filt(c, 'bandpass', 3000, 1.5, dst)); sp.start()
  L.nodes.flow = sg.gain
  return [s, sp, lfo(c, 0.21, 260, babble.frequency), lfo(c, 0.6, 0.02, sg.gain)]
}
/** rain: steady hiss plus a pattering layer; nodes.lp dulls it under a roof */
export const rain = (core: Core): Builder => (dst, c, L) => {
  const lp = filt(c, 'lowpass', 7000, 0.5, dst)
  const s = loopNoise(c, core.white, filt(c, 'highpass', 900, 0.5, lp)); const g2 = c.createGain(); g2.gain.value = 0.6; g2.connect(lp)
  const p = loopNoise(c, core.pink, filt(c, 'bandpass', 2400, 1.2, g2))
  L.nodes.lp = lp.frequency
  return [s, p, lfo(c, 0.05, 0.15, g2.gain)]
}
/** surf: a wave every 7 to 9 seconds, rising, breaking and drawing back over the sand (a generated loop of a few waves) */
export const surf = (core: Core): Builder => (dst, c) => {
  const b = surfBuf(c), s = c.createBufferSource(); s.buffer = b; s.loop = true; s.connect(filt(c, 'lowpass', 2600, 0.5, dst)); s.start(c.currentTime, Math.random() * b.duration)
  void core; return [s]
}
/** a fire: low roar and random crackles and pops (a generated loop) */
export const fire: Builder = (dst, c) => { const s = c.createBufferSource(); s.buffer = fireBuf(c); s.loop = true; s.connect(dst); s.start(c.currentTime, Math.random() * 3); return [s] }
/** a cave: a deep room tone and water dripping into pools (a generated loop) */
export const drips = (core: Core): Builder => (dst, c) => {
  const s = c.createBufferSource(); s.buffer = dripBuf(c); s.loop = true; s.connect(dst); s.start(c.currentTime, Math.random() * 5)
  const tone2 = loopNoise(c, core.brown, filt(c, 'lowpass', 160, 0.7, gainTo(c, 0.35, dst)))
  return [s, tone2]
}
/** a cave's mood: a slow, low chord that breathes (in place of music underground) */
export const cavePad: Builder = (dst, c) => {
  const out: Src[] = [], lp = filt(c, 'lowpass', 500, 0.8, dst)
  for (const f of [55, 82.4, 110.2, 164.8]) { const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = f * rnd(0.998, 1.002); const g = gainTo(c, 0.05, lp); o.connect(g); o.start(); out.push(o, lfo(c, rnd(0.03, 0.08), 0.03, g.gain)) }
  out.push(lfo(c, 0.05, 180, lp.frequency)); return out
}
/** a waterfall: a thick roar with a bright spray on top */
export const falls = (core: Core): Builder => (dst, c) => [
  loopNoise(c, core.pink, filt(c, 'lowpass', 2200, 0.5, dst)),
  loopNoise(c, core.white, filt(c, 'highpass', 3000, 0.5, gainTo(c, 0.25, dst))),
  loopNoise(c, core.brown, filt(c, 'lowpass', 300, 0.6, gainTo(c, 0.8, dst))),
]
/** a frog chorus by the water at night (a generated loop) */
export const frogs: Builder = (dst, c) => { const s = c.createBufferSource(); s.buffer = frogBuf(c); s.loop = true; s.connect(dst); s.start(c.currentTime, Math.random() * 6); return [s] }
/** a dog panting (breaths per second in nodes.pace) */
export const pant = (core: Core): Builder => (dst, c, L) => {
  const g = c.createGain(); g.gain.value = 0; const bp = filt(c, 'bandpass', 1500, 1.2, g); g.connect(dst)
  const o = c.createOscillator(); o.frequency.value = 3.2; const k = c.createGain(); k.gain.value = 0.5; o.connect(k); k.connect(g.gain); o.start()
  L.nodes.pace = o.frequency
  return [loopNoise(c, core.white, bp), o]
}
/** slow breathing while asleep, with now and then a little snore */
export const sleepy = (core: Core): Builder => (dst, c) => {
  const g = c.createGain(); g.gain.value = 0; const lp = filt(c, 'lowpass', 500, 2, g); g.connect(dst)
  return [loopNoise(c, core.brown, lp), lfo(c, 0.28, 0.5, g.gain), lfo(c, 0.28, 120, lp.frequency)]
}
/** the hollow's ghost: an airy, wavering hum */
export const ghostHum = (core: Core): Builder => (dst, c) => {
  const out: Src[] = [], vib = c.createOscillator(); vib.frequency.value = 4.6; const vg = c.createGain(); vg.gain.value = 7; vib.connect(vg); vib.start(); out.push(vib)
  for (const f of [196, 207.7, 293.7]) { const o = c.createOscillator(); o.frequency.value = f; vg.connect(o.frequency); o.connect(gainTo(c, f > 250 ? 0.25 : 0.5, dst)); o.start(); out.push(o) }
  out.push(loopNoise(c, core.white, filt(c, 'bandpass', 900, 1.5, gainTo(c, 0.35, dst))))
  return out
}

/* ---------------------------------------------------------------- engines ---------------------------------------------------------------- */

/**
 * A combustion engine: a rich periodic wave at the firing rate (nodes.f, Hz), a second voice an octave down, exhaust breath,
 * all through a low-pass that opens with load (nodes.cut). `cyl` sets the character (12 smooth, 4 buzzy, 2 a diesel thump).
 */
export const motor = (core: Core, cyl: number): Builder => (dst, c, L) => {
  const h = cyl >= 8 ? [0, 1, 0.55, 0.42, 0.3, 0.2, 0.14, 0.1, 0.06] : cyl >= 4 ? [0, 1, 0.7, 0.55, 0.5, 0.35, 0.3, 0.2, 0.15, 0.1] : [0, 1, 0.9, 0.8, 0.7, 0.6, 0.45, 0.35, 0.25, 0.2, 0.15, 0.1]
  const wave = c.createPeriodicWave(new Float32Array(h.length), Float32Array.from(h))
  const cut = filt(c, 'lowpass', 600, 0.9, dst)
  const o1 = c.createOscillator(); o1.setPeriodicWave(wave); o1.frequency.value = 40
  const o2 = c.createOscillator(); o2.type = 'sine'; o2.frequency.value = 20
  const g1 = gainTo(c, 0.55, cut), g2 = gainTo(c, cyl <= 2 ? 0.6 : 0.4, cut)
  o1.connect(g1); o2.connect(g2)
  // combustion is never perfectly even: a little random flutter on the firing rate
  const jit = c.createBufferSource(); jit.buffer = core.brown; jit.loop = true; const jg = c.createGain(); jg.gain.value = cyl >= 8 ? 0.6 : cyl >= 4 ? 1.6 : 3; jit.connect(jg); jg.connect(o1.frequency)
  const ex = loopNoise(c, core.brown, filt(c, 'bandpass', 180, 0.8, gainTo(c, cyl <= 2 ? 0.5 : 0.25, cut)))
  o1.start(); o2.start(); jit.start()
  L.nodes.f = o1.frequency; L.nodes.f2 = o2.frequency; L.nodes.cut = cut.frequency
  return [o1, o2, jit, ex]
}
/** tyres on the road and the wind past the body: nodes.road (level), nodes.roadF (colour), nodes.wind (level), nodes.squeal (level) */
export const roadNoise = (core: Core): Builder => (dst, c, L) => {
  const road = gainTo(c, 0, dst), rf = filt(c, 'bandpass', 600, 0.6, road)
  const wnd = gainTo(c, 0, dst), wf = filt(c, 'highpass', 400, 0.5, wnd)
  const sq = gainTo(c, 0, dst), sf = filt(c, 'bandpass', 1150, 9, sq)
  const so = c.createOscillator(); so.type = 'sawtooth'; so.frequency.value = 1100; so.connect(sf); lfo(c, 13, 60, so.frequency)
  so.start()
  L.nodes.road = road.gain; L.nodes.roadF = rf.frequency; L.nodes.wind = wnd.gain; L.nodes.squeal = sq.gain
  return [loopNoise(c, core.pink, rf), loopNoise(c, core.pink, wf), so]
}
/** a helicopter: the blade slap (noise chopped at blade rate, nodes.rate), a low rumble and the turbine whine (nodes.whine, nodes.wg) */
export const rotor = (core: Core): Builder => (dst, c, L) => {
  const chop = c.createGain(); chop.gain.value = 0.5; const lo = filt(c, 'lowpass', 300, 0.7, chop); chop.connect(dst)
  const ns = loopNoise(c, core.brown, lo)
  const blade = c.createOscillator(); blade.type = 'sawtooth'; blade.frequency.value = 10; const bg = c.createGain(); bg.gain.value = 0.5; blade.connect(bg); bg.connect(chop.gain); blade.start()
  const whine = c.createOscillator(); whine.type = 'triangle'; whine.frequency.value = 900; const wg = gainTo(c, 0, dst); whine.connect(wg); whine.start()
  const hum = c.createOscillator(); hum.frequency.value = 38; hum.connect(gainTo(c, 0.25, dst)); hum.start()
  L.nodes.blade = blade.frequency; L.nodes.lo = lo.frequency; L.nodes.whine = whine.frequency; L.nodes.wg = wg.gain; L.nodes.hum = hum.frequency
  return [ns, blade, whine, hum]
}
/** the balloon's burner: a roar of gas */
export const burner = (core: Core): Builder => (dst, c) => [loopNoise(c, core.brown, filt(c, 'lowpass', 260, 0.9, dst)), loopNoise(c, core.white, filt(c, 'bandpass', 1800, 0.8, gainTo(c, 0.08, dst)))]
/** a soft hiss of steam (a train waiting at a station) */
export const steamHiss = (core: Core): Builder => (dst, c) => [loopNoise(c, core.white, filt(c, 'bandpass', 2600, 0.9, dst))]
/** a steam engine's chuff (one exhaust beat), scheduled in time with the wheels */
export function chuff(core: Core, dst: AudioNode, t: number, vol: number, k: number): number { hiss(core.ctx!, core.white, dst, t, 'bandpass', 900 + 500 * k, 0.8, vol, 0.01, 0.16 - k * 0.05); hiss(core.ctx!, core.brown, dst, t, 'lowpass', 300, 0.7, vol * 0.8, 0.01, 0.12); return 0.2 }
/** a rail joint under a bogie: clack */
export function clack(core: Core, dst: AudioNode, t: number, vol: number): number { const c = core.ctx!; tone(c, dst, t, 420, 260, 0.05, vol, 'triangle', 0.001); hiss(c, core.white, dst, t, 'bandpass', 2400, 3, vol * 0.6, 0.001, 0.03); return 0.08 }
/** a bike's freewheel pawl: tick */
export function tick(core: Core, dst: AudioNode, t: number, vol: number): number { hiss(core.ctx!, core.white, dst, t, 'highpass', 4500, 1, vol, 0.0005, 0.012); return 0.02 }
/** an engine catching: the starter whirr, then the first firing */
export function starter(core: Core, dst: AudioNode, t: number, vol: number): number {
  const c = core.ctx!, o = tone(c, filt(c, 'lowpass', 900, 1, dst), t, 28, 55, 0.7, vol, 'sawtooth', 0.03); lfo(c, 11, 8, o.frequency, 'square').stop(t + 0.8)
  hiss(c, core.brown, dst, t + 0.62, 'lowpass', 400, 0.8, vol * 1.3, 0.01, 0.3); return 0.95
}

/**
 * A big single (the Classic 350's long-stroke 349 cc): one exhaust pulse every two turns of the crank, so 7.5 a second at
 * idle (the slow "thump"), each a low boom with a pipe ring and a crack of pressure, never two alike. Two generated loops
 * (built at 900 and 3000 rpm) play at rpm/900 and rpm/3000 and cross over as the revs rise; a low-pass that opens with
 * revs and throttle gives the exhaust its colour, and an intake roar rides on top. nodes: rLo rHi (rates), gLo gHi
 * (levels), cut (exhaust colour), intake (level), inF (intake pitch).
 */
export const thumper = (core: Core): Builder => (dst, c, L) => {
  const cut = filt(c, 'lowpass', 800, 0.9, dst)
  const mk = (hi: boolean, g0: number) => { const s = c.createBufferSource(); s.buffer = thumpBuf(c, hi); s.loop = true; const g = gainTo(c, g0, cut); s.connect(g); s.start(c.currentTime, Math.random() * s.buffer.duration); return { s, g } }
  const lo = mk(false, 1), hi = mk(true, 0)
  const intake = gainTo(c, 0, dst), ib = filt(c, 'bandpass', 600, 1.4, intake)
  L.nodes.rLo = lo.s.playbackRate; L.nodes.rHi = hi.s.playbackRate; L.nodes.gLo = lo.g.gain; L.nodes.gHi = hi.g.gain; L.nodes.cut = cut.frequency; L.nodes.intake = intake.gain; L.nodes.inF = ib.frequency
  return [lo.s, hi.s, loopNoise(c, core.pink, ib)]
}
/** the Classic waking: the key (a click and the fuel pump's whirr), the starter, then the first two firings */
export function enfieldStart(core: Core, dst: AudioNode, t: number, vol: number): number {
  const c = core.ctx!
  hiss(c, core.white, dst, t, 'highpass', 3000, 1, vol * 0.4, 0.001, 0.01)
  tone(c, filt(c, 'bandpass', 900, 2, dst), t + 0.05, 180, 190, 0.45, vol * 0.07, 'sawtooth', 0.05)
  const st = tone(c, filt(c, 'lowpass', 1000, 1, dst), t + 0.55, 30, 52, 0.55, vol * 0.45, 'sawtooth', 0.02); lfo(c, 9, 6, st.frequency, 'square').stop(t + 1.15)
  for (const k of [1.08, 1.22]) { tone(c, dst, t + k, 70, 40, 0.14, vol * 0.9, 'sine', 0.002); hiss(c, core.brown, dst, t + k, 'lowpass', 500, 0.8, vol * 0.7, 0.002, 0.08) }
  return 1.4
}
/** a gear going in: a short metallic clunk through the frame */
export function clunk(core: Core, dst: AudioNode, t: number, vol: number): number { const c = core.ctx!; tone(c, dst, t, 160, 90, 0.07, vol, 'triangle', 0.001); hiss(c, core.white, dst, t, 'bandpass', 1700, 2, vol * 0.5, 0.001, 0.025); return 0.1 }
/** a pop in the silencer on the overrun */
export function pop(core: Core, dst: AudioNode, t: number, vol: number): number { const c = core.ctx!; hiss(c, core.brown, dst, t, 'lowpass', 1200, 0.8, vol, 0.001, 0.05); hiss(c, core.white, dst, t, 'bandpass', 2600, 1.5, vol * 0.4, 0.001, 0.015); return 0.08 }
/** the indicator relay: a tick as the lamp lights, a softer one as it goes out */
export function relay(core: Core, dst: AudioNode, t: number, vol: number, on: boolean): number { hiss(core.ctx!, core.white, dst, t, on ? 'bandpass' : 'highpass', on ? 2200 : 3400, 3, vol * (on ? 1 : 0.6), 0.0005, 0.006); return 0.02 }
/** the side stand swinging down onto its stop */
export function clank(core: Core, dst: AudioNode, t: number, vol: number): number { const c = core.ctx!; tone(c, dst, t, 820, 560, 0.05, vol, 'triangle', 0.001); tone(c, dst, t + 0.01, 1240, 900, 0.08, vol * 0.4, 'sine', 0.001); return 0.12 }

/* ---------------------------------------------------------------- generated loops ---------------------------------------------------------------- */

function gainTo(c: C, v: number, to: AudioNode) { const g = c.createGain(); g.gain.value = v; g.connect(to); return g }
const cache = new WeakMap<C, Record<string, AudioBuffer>>()
function memo(c: C, key: string, make: () => AudioBuffer) { let m = cache.get(c); if (!m) cache.set(c, m = {}); return m[key] ??= make() }
function whiteOf(c: C) { return memo(c, 'w', () => { const b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b }) }

function surfBuf(c: C) {
  return memo(c, 'surf', () => {
    const sr = c.sampleRate, waves = [8.2, 7.1, 9.0, 7.6], len = waves.reduce((a, b) => a + b), n = Math.floor(sr * len), b = c.createBuffer(2, n, sr)
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch); let l = 0, h = 0, at = 0
      const shape = new Float32Array(n), bright = new Float32Array(n)
      for (const w of waves) { // each wave: a rising swell (3 s), the break, then the hiss of the backwash
        const s0 = Math.floor(at * sr), wn = Math.floor(w * sr)
        for (let i = 0; i < wn && s0 + i < n; i++) { const u = i / sr, rise = u < 3 ? (u / 3) ** 2 : 0, brk = u >= 3 ? Math.exp(-(u - 3) * 0.9) : 0; shape[s0 + i] = 0.25 + 0.75 * Math.max(rise, brk); bright[s0 + i] = u >= 3 ? Math.exp(-(u - 3) * 0.5) : rise * 0.4 }
        at += w
      }
      for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; l = (l + 0.03 * w) / 1.03; h = 0.7 * h + 0.3 * w; d[i] = (l * 3 * shape[i] + h * 0.35 * bright[i] * shape[i]) * 0.6 }
      seam(d, sr)
    }
    return b
  })
}
function fireBuf(c: C) {
  return memo(c, 'fire', () => {
    const sr = c.sampleRate, n = sr * 5, b = c.createBuffer(1, n, sr), d = b.getChannelData(0); let l = 0
    for (let i = 0; i < n; i++) { l = (l + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = l * 1.6 } // the low roar
    for (let k = 0; k < 70; k++) { // crackles: short bright bursts; a few bigger pops
      const at = Math.floor(Math.random() * (n - sr * 0.05)), big = Math.random() < 0.15, len = Math.floor(sr * (big ? 0.03 : 0.006)), a = big ? 0.9 : rnd(0.15, 0.5)
      let hp = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1, x = w - hp; hp = w; d[at + i] += x * a * Math.exp(-i / (len * 0.3)) }
    }
    seam(d, sr); return b
  })
}
function dripBuf(c: C) {
  return memo(c, 'drip', () => {
    const sr = c.sampleRate, n = sr * 7, b = c.createBuffer(2, n, sr)
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch)
      for (let k = 0; k < 9; k++) { // a drop: a falling-then-rising plink with a short ring
        const at = Math.floor(Math.random() * (n - sr * 0.3)), f0 = rnd(900, 2400), len = Math.floor(sr * 0.18), a = rnd(0.15, 0.4) * (Math.random() < 0.5 ? 1 : 0.4)
        let ph = 0; for (let i = 0; i < len; i++) { const u = i / len, f = f0 * (0.7 + 0.9 * u * u); ph += 2 * Math.PI * f / sr; d[at + i] += Math.sin(ph) * a * Math.exp(-u * 7) }
      }
      seam(d, sr)
    }
    return b
  })
}
function frogBuf(c: C) {
  return memo(c, 'frog', () => {
    const sr = c.sampleRate, n = sr * 8, b = c.createBuffer(2, n, sr)
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch)
      for (let k = 0; k < 26; k++) { // ribbits: a buzzy low pulse train, each frog its own pitch
        const at = Math.floor(Math.random() * (n - sr * 0.4)), f = rnd(180, 420), len = Math.floor(sr * rnd(0.12, 0.3)), a = rnd(0.05, 0.18)
        let ph = 0; for (let i = 0; i < len; i++) { const u = i / len; ph += 2 * Math.PI * f / sr; const saw = (ph / Math.PI) % 2 - 1, am = Math.sin(2 * Math.PI * 30 * i / sr) > 0 ? 1 : 0.2; d[at + i] += saw * am * a * Math.sin(Math.PI * u) }
      }
      let lp = 0; for (let i = 0; i < n; i++) { lp += (d[i] - lp) * 0.25; d[i] = lp }
      seam(d, sr)
    }
    return b
  })
}
/** the exhaust pulses for the thumper, at 900 rpm (8 firings) or 3000 rpm (16): wrapped so the loop has no seam */
function thumpBuf(c: C, hi: boolean) {
  return memo(c, hi ? 'thumpHi' : 'thumpLo', () => {
    const sr = c.sampleRate, f0 = hi ? 25 : 7.5, N = hi ? 16 : 8, n = Math.round((sr * N) / f0), b = c.createBuffer(1, n, sr), d = b.getChannelData(0), per = n / N
    const fb = hi ? 68 : 52, tb = hi ? 0.016 : 0.038, tb2 = hi ? 0.011 : 0.026, fp = hi ? 260 : 190, tp = hi ? 0.008 : 0.016, tc = hi ? 0.004 : 0.007, len = Math.round(sr * (hi ? 0.06 : 0.12))
    for (let k = 0; k < N; k++) {
      const at = Math.round(k * per + (Math.random() - 0.5) * per * (hi ? 0.03 : 0.07)), amp = (hi ? 0.85 : 0.72) + Math.random() * (k % 3 === 2 && !hi ? 0.12 : 0.3) // the idle lopes: now and then a softer beat
      let lp = 0
      for (let i = 0; i < len; i++) {
        const t = i / sr, w = Math.random() * 2 - 1; lp += (w - lp) * 0.25
        const v = (1 - Math.exp(-t / 0.0015)) * (Math.sin(2 * Math.PI * fb * t) * Math.exp(-t / tb) + 0.55 * Math.sin(2 * Math.PI * fb * 2 * t + 0.6) * Math.exp(-t / tb2) + 0.3 * Math.sin(2 * Math.PI * fp * t + 1.1) * Math.exp(-t / tp) + 0.5 * lp * Math.exp(-t / tc))
        d[(at + i) % n] += amp * v
      }
      const tk = Math.round(at + per * 0.5), tl = Math.round(sr * 0.002) // the tappets, half a beat later
      for (let i = 0; i < tl; i++) d[(tk + i) % n] += (Math.random() * 2 - 1) * 0.04 * (1 - i / tl)
    }
    let pk = 0; for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(d[i])); for (let i = 0; i < n; i++) d[i] *= 0.85 / (pk || 1)
    return b
  })
}
function seam(d: Float32Array, sr: number) { const m = Math.min(Math.floor(sr * 0.5), d.length >> 3); for (let i = 0; i < m; i++) { const k = i / m; d[i] = d[i] * k + d[d.length - m + i] * (1 - k) } }
