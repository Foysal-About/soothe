// Silent Maze's sound. Everything is synthesised and runs through the shared engine (audio/core.ts: buses, HRTF panners,
// the convolver whose room follows the corridors) and Nightfall's dread layers (audio/dread.ts: drone, heartbeat, chase
// strings, breathing), which here follow the creatures.
//
// Occlusion follows the maze: a source in line of sight plays as it is; one round corners plays quieter and duller the
// longer the walking route is compared with the straight line, and it is heard from the direction of the doorway the
// sound comes through (the first cell along the route), not through the wall.
import { sound } from '../../audio/sound'
import { dread } from '../../audio/dread'
import { Loop, rnd, type Core, type Space, type V3 } from '../../audio/core'
import * as S from '../../audio/synth'
import { CELL } from './gen'
import type { MazeMap } from './map'

type Run = (core: Core, dst: AudioNode, t: number) => void
export type Sfx = 'step' | 'stepMetal' | 'heavy' | 'growl' | 'alert' | 'bang' | 'creak' | 'slam' | 'doorOpen' | 'slide' | 'scrape' | 'snap' | 'hiss' | 'screech' | 'rattle'
  | 'beep' | 'deny' | 'unlock' | 'pickup' | 'zap' | 'hurt' | 'medkit' | 'battery' | 'powerOn' | 'powerOut' | 'chime' | 'impact' | 'click' | 'gasp' | 'miss'
  | 'plasma' | 'plasmaHit' | 'boost' | 'roar' | 'beacon' | 'key'

const now = () => sound.core.now
function osc(c: AudioContext, type: OscillatorType, f: number, to: AudioNode, t0: number, t1: number) { const o = c.createOscillator(); o.type = type; o.frequency.value = f; o.connect(to); o.start(t0); o.stop(t1); return o }
function env(c: AudioContext, to: AudioNode, t: number, peak: number, a: number, d: number) { const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); g.connect(to); return g }
function filt(c: AudioContext, type: BiquadFilterType, f: number, q: number, to: AudioNode) { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b }
function noise(core: Core, buf: AudioBuffer, to: AudioNode, t: number, dur: number, rate = 1) { const s = core.ctx!.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate; s.loop = true; s.connect(to); s.start(t, Math.random() * (buf.duration - 0.2)); s.stop(t + dur + 0.05); return s }

/** one-shot recipes: [bus, volume, seconds held, reverb send, recipe] */
const R: Record<Sfx, [ 'sfx' | 'horror' | 'life', number, number, number, Run]> = {
  step: ['life', 0.55, 0.2, 0.35, (k, d, t) => S.foot(k, d, t, 'stone', 0.5)],
  stepMetal: ['life', 0.5, 0.2, 0.3, (k, d, t) => { S.foot(k, d, t, 'stone', 0.4); S.clank(k, d, t, 0.12) }],
  heavy: ['horror', 0.8, 0.4, 0.6, (k, d, t) => { const c = k.ctx!; S.thud(k, d, t, 0.9); noise(k, k.brown, filt(c, 'lowpass', 380, 0.7, env(c, d, t, 0.5, 0.01, 0.18)), t, 0.2); noise(k, k.white, filt(c, 'bandpass', 2600, 2, env(c, d, t + 0.02, 0.12, 0.005, 0.08)), t, 0.1) }],
  growl: ['horror', 0.9, 1.6, 0.7, (k, d, t) => {
    const c = k.ctx!, len = 1.2 + Math.random() * 0.4, g = env(c, d, t, 0.55, 0.15, len), f1 = filt(c, 'bandpass', 420, 4, g), f2 = filt(c, 'bandpass', 950, 5, g)
    for (const r of [1, 1.013]) { const o = osc(c, 'sawtooth', 62 * r, f1, t, t + len + 0.2); o.connect(f2); o.frequency.setValueAtTime(70 * r, t); o.frequency.linearRampToValueAtTime(52 * r, t + len) }
    const am = c.createGain(); am.gain.value = 0.4; am.connect(g.gain); osc(c, 'sine', 13 + Math.random() * 6, am, t, t + len + 0.2)
    noise(k, k.white, filt(c, 'bandpass', 1300, 1.5, env(c, d, t, 0.18, 0.2, len)), t, len)
  }],
  alert: ['horror', 1, 1.8, 0.9, (k, d, t) => { // the shriek when it sees you
    const c = k.ctx!, len = 1.3, g = env(c, d, t, 0.5, 0.06, len), f = filt(c, 'bandpass', 1500, 2.5, g)
    for (const r of [1, 1.02, 0.5]) { const o = osc(c, 'sawtooth', 210 * r, f, t, t + len + 0.1); o.frequency.setValueAtTime(190 * r, t); o.frequency.exponentialRampToValueAtTime(460 * r, t + 0.3); o.frequency.exponentialRampToValueAtTime(260 * r, t + len) }
    const vib = c.createGain(); vib.gain.value = 18; osc(c, 'sine', 7, vib, t, t + len)
    noise(k, k.white, filt(c, 'highpass', 2500, 0.7, env(c, d, t, 0.2, 0.03, len * 0.8)), t, len)
    R.growl[4](k, d, t + 0.25)
  }],
  bang: ['horror', 1, 0.8, 0.9, (k, d, t) => { S.impact(k, d, t, 1, true); S.thud(k, d, t, 1); noise(k, k.brown, filt(k.ctx!, 'lowpass', 600, 0.6, env(k.ctx!, d, t, 0.6, 0.004, 0.4)), t, 0.5) }],
  creak: ['sfx', 0.7, 1, 0.6, (k, d, t) => S.door(k, d, t, true)],
  slam: ['sfx', 0.9, 0.6, 0.8, (k, d, t) => { S.door(k, d, t, false); S.impact(k, d, t, 0.6, true) }],
  doorOpen: ['sfx', 0.6, 0.9, 0.5, (k, d, t) => { S.door(k, d, t, true); S.clunk(k, d, t, 0.3) }],
  slide: ['sfx', 0.75, 1.4, 0.6, (k, d, t) => { // a heavy security door grinding on its rail
    const c = k.ctx!, g = env(c, d, t, 0.45, 0.1, 1.1); noise(k, k.brown, filt(c, 'lowpass', 520, 1.2, g), t, 1.3); noise(k, k.white, filt(c, 'bandpass', 1800, 6, env(c, d, t, 0.06, 0.1, 1)), t, 1.2)
    S.clunk(k, d, t, 0.5); S.impact(k, d, t + 1.15, 0.5, true)
  }],
  scrape: ['horror', 0.75, 0.5, 0.5, (k, d, t) => { // porcelain grinding on concrete
    const c = k.ctx!, len = 0.32 + Math.random() * 0.15, g = env(c, d, t, 0.5, 0.03, len), am = c.createGain(); am.gain.value = 0.45; am.connect(g.gain); osc(c, 'square', 38 + Math.random() * 20, am, t, t + len)
    noise(k, k.white, filt(c, 'bandpass', 2100 + Math.random() * 800, 3, g), t, len); noise(k, k.pink, filt(c, 'bandpass', 700, 2, env(c, d, t, 0.25, 0.02, len)), t, len)
    for (let i = 0; i < 4; i++) S.clank(k, d, t + Math.random() * len, 0.04)
  }],
  snap: ['horror', 1, 0.6, 0.6, (k, d, t) => { const c = k.ctx!; noise(k, k.white, filt(c, 'highpass', 1800, 0.7, env(c, d, t, 0.9, 0.001, 0.05)), t, 0.08); S.thud(k, d, t, 1); for (let i = 0; i < 5; i++) noise(k, k.white, filt(c, 'bandpass', 3000 + i * 400, 4, env(c, d, t + 0.02 + i * 0.015, 0.3, 0.001, 0.02)), t, 0.2) }],
  hiss: ['horror', 0.7, 1, 0.5, (k, d, t) => { const c = k.ctx!; noise(k, k.white, filt(c, 'bandpass', 3600, 1.3, env(c, d, t, 0.45, 0.08, 0.8)), t, 0.95); noise(k, k.white, filt(c, 'bandpass', 6200, 3, env(c, d, t, 0.2, 0.05, 0.6)), t, 0.7) }],
  screech: ['horror', 0.9, 0.9, 0.6, (k, d, t) => { const c = k.ctx!, g = env(c, d, t, 0.4, 0.02, 0.65), f = filt(c, 'bandpass', 2400, 3, g); for (const r of [1, 1.06]) { const o = osc(c, 'sawtooth', 900 * r, f, t, t + 0.75); o.frequency.exponentialRampToValueAtTime(2300 * r, t + 0.2); o.frequency.exponentialRampToValueAtTime(1300 * r, t + 0.65) } }],
  rattle: ['sfx', 0.8, 0.9, 0.5, (k, d, t) => { for (let i = 0; i < 9; i++) S.clank(k, d, t + i * 0.07 + Math.random() * 0.03, 0.18 + Math.random() * 0.1); noise(k, k.pink, filt(k.ctx!, 'bandpass', 600, 1, env(k.ctx!, d, t, 0.25, 0.05, 0.6)), t, 0.7) }],
  beep: ['sfx', 0.35, 0.3, 0.2, (k, d, t) => { const c = k.ctx!; osc(c, 'sine', 1480, env(c, d, t, 0.5, 0.004, 0.08), t, t + 0.1); osc(c, 'sine', 1980, env(c, d, t + 0.11, 0.5, 0.004, 0.1), t + 0.11, t + 0.24) }],
  deny: ['sfx', 0.35, 0.5, 0.2, (k, d, t) => { const c = k.ctx!; osc(c, 'square', 180, filt(c, 'lowpass', 900, 1, env(c, d, t, 0.4, 0.005, 0.35)), t, t + 0.42) }],
  unlock: ['sfx', 0.9, 0.6, 0.4, () => dread.unlock()],
  pickup: ['sfx', 0.9, 0.6, 0.2, () => dread.pickup()],
  zap: ['sfx', 0.85, 0.7, 0.6, (k, d, t) => { const c = k.ctx!, o = osc(c, 'sine', 280, env(c, d, t, 0.6, 0.01, 0.35), t, t + 0.4); o.frequency.exponentialRampToValueAtTime(2600, t + 0.3); noise(k, k.white, filt(c, 'bandpass', 2600, 1.2, env(c, d, t, 0.5, 0.002, 0.25)), t, 0.3); S.thud(k, d, t, 0.6) }],
  hurt: ['horror', 1, 1.2, 0.3, (k, d, t) => { S.thud(k, d, t, 1); S.impact(k, d, t, 0.8, false); dread.grab() }],
  miss: ['horror', 0.8, 0.5, 0.3, (k, d, t) => { S.whoosh(k, d, t, 0.6, 0.35, 300, 1400) }],
  medkit: ['sfx', 0.7, 1.2, 0.2, (k, d, t) => { S.rustle(k, d, t, 0.5, 0.5); S.rustle(k, d, t + 0.55, 0.4, 0.4); noise(k, k.white, filt(k.ctx!, 'highpass', 3000, 0.7, env(k.ctx!, d, t + 0.3, 0.2, 0.01, 0.15)), t + 0.3, 0.2) }],
  battery: ['sfx', 0.7, 0.6, 0.2, (k, d, t) => { S.clunk(k, d, t, 0.4); S.clank(k, d, t + 0.18, 0.15); S.clunk(k, d, t + 0.36, 0.5) }],
  plasma: ['sfx', 0.9, 0.7, 0.7, (k, d, t) => { // the plasma gun: a charged crack, a falling whine, a thump in the chest
    const c = k.ctx!, o = osc(c, 'sawtooth', 1900, filt(c, 'lowpass', 5200, 1, env(c, d, t, 0.45, 0.004, 0.32)), t, t + 0.36); o.frequency.exponentialRampToValueAtTime(140, t + 0.32)
    const o2 = osc(c, 'square', 95, filt(c, 'lowpass', 400, 1, env(c, d, t, 0.6, 0.004, 0.18)), t, t + 0.2); o2.frequency.exponentialRampToValueAtTime(40, t + 0.18)
    noise(k, k.white, filt(c, 'bandpass', 4200, 1.5, env(c, d, t, 0.35, 0.002, 0.12)), t, 0.15)
  }],
  plasmaHit: ['sfx', 0.9, 0.9, 0.8, (k, d, t) => { const c = k.ctx!; S.impact(k, d, t, 0.6, false); noise(k, k.white, filt(c, 'bandpass', 2600, 2, env(c, d, t, 0.5, 0.002, 0.6)), t, 0.65); const o = osc(c, 'sine', 900, env(c, d, t, 0.3, 0.005, 0.5), t, t + 0.55); o.frequency.exponentialRampToValueAtTime(3200, t + 0.5) }],
  boost: ['sfx', 0.7, 1.2, 0.2, (k, d, t) => { const c = k.ctx!; noise(k, k.white, filt(c, 'highpass', 2500, 0.7, env(c, d, t, 0.3, 0.01, 0.12)), t, 0.15); S.thud(k, d, t + 0.15, 0.7); S.thud(k, d, t + 0.5, 0.8); const o = osc(c, 'sine', 180, env(c, d, t + 0.1, 0.25, 0.3, 0.7), t + 0.1, t + 1.1); o.frequency.exponentialRampToValueAtTime(520, t + 1) }],
  roar: ['horror', 1, 2, 0.9, (k, d, t) => { // the raptor: a bark that tears into a rattling honk
    const c = k.ctx!, len = 1.4, g = env(c, d, t, 0.6, 0.05, len), f = filt(c, 'bandpass', 700, 2, g), f2 = filt(c, 'bandpass', 1900, 4, g)
    for (const r of [1, 1.03, 1.51]) { const o = osc(c, 'sawtooth', 160 * r, f, t, t + len + 0.1); o.connect(f2); o.frequency.setValueAtTime(120 * r, t); o.frequency.exponentialRampToValueAtTime(340 * r, t + 0.25); o.frequency.exponentialRampToValueAtTime(95 * r, t + len) }
    const am = c.createGain(); am.gain.value = 0.55; am.connect(g.gain); osc(c, 'square', 31, am, t, t + len + 0.1)
    noise(k, k.white, filt(c, 'bandpass', 3000, 1, env(c, d, t, 0.25, 0.03, len * 0.7)), t, len)
  }],
  beacon: ['sfx', 0.3, 0.4, 0.5, (k, d, t) => { const c = k.ctx!; osc(c, 'sine', 2350, env(c, d, t, 0.3, 0.003, 0.09), t, t + 0.12); osc(c, 'sine', 2350, env(c, d, t + 0.16, 0.18, 0.003, 0.07), t + 0.16, t + 0.26) }],
  key: ['sfx', 0.8, 1.6, 0.6, (k, d, t) => { const c = k.ctx!; [523, 784, 1047].forEach((f, i) => osc(c, 'triangle', f, env(c, d, t + i * 0.11, 0.3, 0.005, 0.9), t + i * 0.11, t + i * 0.11 + 1)); dread.pickup() }],
  powerOn: ['sfx', 0.9, 2.2, 0.9, (k, d, t) => { const c = k.ctx!; S.impact(k, d, t, 1, true); const o = osc(c, 'sawtooth', 40, filt(c, 'lowpass', 300, 1, env(c, d, t, 0.25, 0.6, 1.4)), t, t + 2.1); o.frequency.exponentialRampToValueAtTime(120, t + 1.8); for (let i = 0; i < 6; i++) S.relay(k, d, t + 0.2 + i * 0.13, 0.6, true) }],
  powerOut: ['sfx', 0.9, 1.6, 0.8, (k, d, t) => { const c = k.ctx!, o = osc(c, 'sawtooth', 120, filt(c, 'lowpass', 400, 1, env(c, d, t, 0.25, 0.02, 1.3)), t, t + 1.4); o.frequency.exponentialRampToValueAtTime(30, t + 1.3); for (let i = 0; i < 12; i++) noise(k, k.white, filt(c, 'highpass', 3000, 0.7, env(c, d, t + Math.random() * 0.8, 0.25, 0.001, 0.02)), t, 1) }],
  chime: ['sfx', 0.45, 2.5, 1, (k, d, t) => { const c = k.ctx!; [659, 523, 440].forEach((f, i) => { osc(c, 'sine', f, env(c, d, t + i * 0.32, 0.35, 0.01, 1.2), t + i * 0.32, t + i * 0.32 + 1.3); osc(c, 'sine', f * 2, env(c, d, t + i * 0.32, 0.06, 0.01, 0.5), t + i * 0.32, t + i * 0.32 + 0.6) }) }],
  impact: ['sfx', 0.9, 0.8, 1, (k, d, t) => { S.impact(k, d, t, 0.7 + Math.random() * 0.3, true) }],
  click: ['sfx', 0.5, 0.1, 0.1, (k, d, t) => { S.relay(k, d, t, 0.8, true) }],
  gasp: ['horror', 0.6, 0.8, 0.1, (k, d, t) => { const c = k.ctx!, g = env(c, d, t, 0.5, 0.06, 0.45), f = filt(c, 'bandpass', 1400, 1.2, g); noise(k, k.white, f, t, 0.6); f.frequency.setValueAtTime(900, t); f.frequency.linearRampToValueAtTime(2100, t + 0.4) }],
}

/* ---------------------------------------------------------------- loops ---------------------------------------------------------------- */

type B = (dst: AudioNode, c: AudioContext, L: Loop) => AudioScheduledSourceNode[] | null
const lpIn = (c: AudioContext, dst: AudioNode, L: Loop) => { const f = filt(c, 'lowpass', 20000, 0.5, dst); L.nodes.lp = f.frequency; return f }
const loopN = (core: Core, buf: AudioBuffer, to: AudioNode, rate = 1) => { const s = core.ctx!.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; s.connect(to); s.start(core.ctx!.currentTime, Math.random() * buf.duration); return s }
const lfo = (c: AudioContext, f: number, depth: number, p: AudioParam, type: OscillatorType = 'sine') => { const o = c.createOscillator(); o.type = type; o.frequency.value = f; const g = c.createGain(); g.gain.value = depth; o.connect(g); g.connect(p); o.start(); return o }

/** the building breathing: mains hum, a distant air handler, slow pressure swells */
const hum = (core: Core): B => (dst, c) => {
  const g = c.createGain(); g.gain.value = 1; g.connect(dst)
  const os = [50, 100, 150, 200].map((f, i) => { const o = c.createOscillator(); o.frequency.value = f; const og = c.createGain(); og.gain.value = [0.05, 0.03, 0.012, 0.006][i]; o.connect(og); og.connect(g); o.start(); return o })
  const air = loopN(core, core.brown, filt(c, 'lowpass', 260, 0.6, g)), hiss = loopN(core, core.pink, filt(c, 'bandpass', 900, 0.5, (() => { const q = c.createGain(); q.gain.value = 0.15; q.connect(g); return q })()))
  return [...os, air, hiss, lfo(c, 0.05, 0.3, g.gain), lfo(c, 0.13, 0.15, g.gain)]
}
/** air rushing through a duct (positional) */
const vent = (core: Core): B => (dst, c, L) => { const f = filt(c, 'bandpass', 520, 0.9, lpIn(c, dst, L)); const s = loopN(core, core.pink, f); return [s, lfo(c, 0.21, 180, f.frequency)] }
/** a failing ballast buzzing (positional) */
const buzz: B = (dst, c, L) => { const g = c.createGain(); g.gain.value = 0.5; g.connect(lpIn(c, dst, L)); L.nodes.amp = g.gain; const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 100; o.connect(filt(c, 'bandpass', 2400, 1.5, g)); o.start(); return [o] }
/** the tall one's breath, a rasp that rises and falls (positional) */
const rasp = (core: Core): B => (dst, c, L) => {
  const g = c.createGain(); g.gain.value = 0.6; g.connect(lpIn(c, dst, L)); L.nodes.rate = g.gain
  const n = loopN(core, core.white, filt(c, 'bandpass', 760, 2.2, g)), o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 58; o.connect(filt(c, 'lowpass', 220, 1, g)); o.start()
  return [n, o, lfo(c, 0.32, 0.55, g.gain), lfo(c, 0.11, 8, o.frequency)]
}
/** the crawler's claws on concrete: a fast irregular ticking (positional; nodes.rate follows its speed) */
let clicks: AudioBuffer | null = null
const skitter = (): B => (dst, c, L) => {
  if (!clicks) { const sr = c.sampleRate; clicks = c.createBuffer(1, sr, sr); const d = clicks.getChannelData(0); for (let t = 0; t < sr;) { const len = 60 + Math.random() * 90; for (let i = 0; i < len && t + i < sr; i++) d[t + i] = (Math.random() * 2 - 1) * Math.exp(-i / 18); t += Math.floor(sr * (0.025 + Math.random() * 0.06)) } }
  const s = c.createBufferSource(); s.buffer = clicks; s.loop = true; s.connect(filt(c, 'highpass', 900, 0.7, lpIn(c, dst, L))); s.start(); L.nodes.rate = s.playbackRate
  return [s]
}
/** the facility alarm: a two-tone siren through the PA's tinny horns */
const alarm: B = (dst, c) => { const o = c.createOscillator(); o.type = 'square'; o.frequency.value = 740; const f = filt(c, 'bandpass', 1100, 1.4, dst); const g = c.createGain(); g.gain.value = 0.35; o.connect(g); g.connect(f); o.start(); return [o, lfo(c, 0.9, 120, o.frequency, 'square')] }

export interface Mix { fear: number; chase: number; near: number; breath: number; silence: number; wind: number }

export class MazeAudio {
  private core = sound.core
  private map: MazeMap
  private ear = { x: 0, y: 1.6, z: 0 }; private earCell = -1; private field: Int16Array | null = null
  private bed: Loop; private alarmL: Loop; private loops = new Map<string, Loop>()
  private spaceT = 0
  constructor(map: MazeMap) {
    this.map = map
    this.bed = new Loop(this.core, 'env', hum(this.core), { linger: 2 })
    this.alarmL = new Loop(this.core, 'sfx', alarm, { linger: 1 })
  }
  start() { sound.setScene('maze'); dread.active(true) }
  stop() { dread.active(false); this.bed.kill(); this.alarmL.kill(); for (const l of this.loops.values()) l.kill(); this.loops.clear(); this.core.setSpace('open'); this.core.filters(0, 0) }

  /** the camera is the ears; the reverb follows the space round them */
  listen(px: number, py: number, pz: number, fx: number, fy: number, fz: number, dt: number, space: Space) {
    this.core.listen(px, py, pz, fx, fy, fz, 0, 1, 0)
    this.ear.x = px; this.ear.y = py; this.ear.z = pz
    const c = this.map.cellAt(px, pz); if (c >= 0 && c !== this.earCell) { this.earCell = c; this.field = null }
    if (c >= 0) this.field = this.map.flow(c, 'sound') // cached by the map until a door changes
    if ((this.spaceT -= dt) <= 0) { this.spaceT = 0.4; this.core.setSpace(space) }
  }

  /** where a source is heard from and how: in sight it is itself; round corners quieter, duller, from the doorway's way */
  occlude(x: number, y: number, z: number): { at: V3; k: number; lp: number } {
    const e = this.ear, d = Math.hypot(x - e.x, z - e.z)
    if (d < 0.5 || this.map.los(e.x, e.z, x, z)) return { at: { x, y, z }, k: 1, lp: 20000 }
    const c = this.map.cellAt(x, z), f = this.field
    if (c < 0 || !f || f[c] < 0) return { at: { x, y, z }, k: 0.2, lp: 380 }
    const path = f[c] * CELL, extra = Math.max(0, path - d)
    let q = c; for (let i = 0; i < 64 && f[q] > 1; i++) { const n = this.map.next(q, f, 'sound'); if (n < 0) break; q = n }
    const p = this.map.center(q), dx = p.x - e.x, dz = p.z - e.z, l = Math.hypot(dx, dz) || 1, r = Math.max(d, path * 0.85)
    return { at: { x: e.x + (dx / l) * r, y, z: e.z + (dz / l) * r }, k: Math.max(0.16 * Math.exp(-d / 9), 0.8 * Math.exp(-extra / 15)), lp: 380 + 4200 * Math.exp(-extra / 8) }
  }

  /** a one-shot, at a place (occluded) or at the ears */
  play(s: Sfx, at?: V3 | null, vol = 1, o: { max?: number; ref?: number } = {}) {
    const [bus, v, len, verb, run] = R[s]
    if (!at) { sound.fx(bus, v * vol, len, null, (dst, t) => run(this.core, dst, t), { verb, prio: 3 }); return }
    const oc = this.occlude(at.x, at.y, at.z)
    sound.fx(bus, v * vol * oc.k, len, oc.at, (dst, t) => { const f = this.core.ctx!.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = oc.lp; f.connect(dst); run(this.core, f, t) }, { verb, ref: o.ref ?? 2.5, max: o.max ?? 60, prio: 2 })
  }

  /** a positional loop (creature breath, a duct, a buzzing lamp, a generator), occluded, set a few times a second */
  loop(key: string, kind: 'vent' | 'buzz' | 'rasp' | 'skitter' | 'gen', level: number, at: V3 | null, dt: number, param = 1) {
    let L = this.loops.get(key)
    if (!L) {
      if (level <= 0.001) return
      const b: B = kind === 'vent' ? vent(this.core) : kind === 'buzz' ? buzz : kind === 'rasp' ? rasp(this.core) : kind === 'skitter' ? skitter() : (S.motor(this.core, 2) as unknown as B)
      L = new Loop(this.core, kind === 'gen' ? 'sfx' : kind === 'rasp' || kind === 'skitter' ? 'horror' : 'env', (dst, c, LL) => { const f = kind === 'gen' ? lpIn(c, dst, LL) : dst; return b(f, c, LL) }, { positional: true, ref: kind === 'gen' ? 3 : 2, max: kind === 'gen' ? 45 : 30, linger: 2 })
      this.loops.set(key, L)
    }
    if (!at) { L.set(0, null, dt); return }
    const oc = this.occlude(at.x, at.y, at.z)
    if (L.set(level * oc.k, oc.at, dt, 0.15)) {
      L.param('lp', oc.lp, 0.15)
      if (kind === 'skitter') L.param('rate', 0.6 + param * 0.9, 0.1)
      if (kind === 'buzz') L.param('amp', param, 0.03)
      if (kind === 'gen') { L.param('f', 24 + param * 4, 0.5); L.param('cut', 400 + param * 300, 0.5) }
    }
  }

  /** every frame: the bed, the alarm, and the dread mix */
  update(dt: number, mix: Mix, o: { alarm: boolean; hum: number; under: number }) {
    sound.update(dt)
    this.bed.set(0.55 * o.hum, null, dt, 1.2)
    this.alarmL.set(o.alarm ? 0.5 : 0, null, dt, 0.2)
    dread.set(mix)
    this.core.filters(0, o.under)
  }
  scream(dist: number) { dread.scream(dist) }
  whisper() { dread.whisper(rnd(-0.9, 0.9)) }
  steps(pan: number) { dread.footsteps(pan) }
  stinger() { dread.stinger() }
  near() { dread.nearMiss() }
  get t() { return now() }
}
