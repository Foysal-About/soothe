/* Nightfall: every sound of the jungle survival-horror mode, synthesised (no files).
   Everything runs through one master gain and a soft limiter into the horror bus (core.ts), so the
   Sound effects slider and mute apply, and the full mix stays near the loudness of sound.thunder. */
import { sound } from './sound'

type Mix = { fear: number; chase: number; near: number; breath: number; silence: number; wind: number }
type Layers = { bus: GainNode; drone: GainNode; chase: GainNode; near: GainNode; breath: GainNode; benv: GainNode; bbp: BiquadFilterNode; wind: GainNode; srcs: AudioScheduledSourceNode[] }
type Ctx = AudioContext

const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, Number.isFinite(x) ? x : 0))
const gain = (ctx: Ctx, v: number, to: AudioNode) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g }
const filt = (ctx: Ctx, type: BiquadFilterType, f: number, q: number, to: AudioNode) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b }
const osc = (ctx: Ctx, type: OscillatorType, f: number, to: AudioNode, t0: number, t1: number) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.connect(to); o.start(t0); if (t1) o.stop(t1); return o } // t1 0 = until stopped by hand
/** a looping noise source from a random offset; dur 0 = until stopped by hand */
const noise = (ctx: Ctx, buf: AudioBuffer, to: AudioNode, t0: number, dur: number, rate = 1) => {
  const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; s.connect(to)
  s.start(t0, Math.random() * (buf.duration - 0.1)); if (dur) s.stop(t0 + dur); return s
}
/** a fresh gain with a percussive envelope (exponential attack a, decay d) */
const hit = (ctx: Ctx, to: AudioNode, t: number, peak: number, a: number, d: number) => {
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a)
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); g.connect(to); return g
}
/** a pitched-down sine thud (heartbeat, kick, boom, clunk) */
const knock = (ctx: Ctx, to: AudioNode, t: number, f: number, peak: number, d: number) => {
  const o = osc(ctx, 'sine', f, hit(ctx, to, t, peak, 0.004, d), t, t + d + 0.05); o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.45, t + d)
}
/** a filtered noise hit */
const burst = (ctx: Ctx, buf: AudioBuffer, to: AudioNode, t: number, type: BiquadFilterType, f: number, q: number, peak: number, a: number, d: number) => {
  const fl = filt(ctx, type, f, q, hit(ctx, to, t, peak, a, d)); noise(ctx, buf, fl, t, a + d + 0.03); return fl
}

const BOX = [880, 1046.5, 1318.5, 1174.7, 1046.5, 987.8, 830.6, 880, 659.3, 698.5, 880, 1046.5, 987.8, 830.6, 659.3, 0]
const SIXTEENTH = 60 / 150 / 4

class Dread {
  private ctx: Ctx | null = null
  private out!: GainNode
  /** sudden sounds (scream, slam, stinger, near miss, grab) pass this, scaled by the horror-intensity setting */
  private joltG!: GainNode
  private verb!: ConvolverNode
  private white!: AudioBuffer
  private brown!: AudioBuffer
  private on = false
  private L: Layers | null = null
  private cur: Mix = { fear: 0, chase: 0, near: 0, breath: 0, silence: 0, wind: 0 }
  private last = 0
  private timer = 0
  private nHeart = 0; private n16 = 0; private step = 0; private nBreath = 0; private nBox = 0; private boxI = 0
  private boxG: GainNode | null = null
  private flareG: GainNode | null = null; private flareSrc: AudioScheduledSourceNode[] = []

  /** the shared graph, built once the sound engine has a context */
  private init(): Ctx | null {
    if (this.ctx) return this.ctx
    const a = sound.audio; if (!a) return null
    const ctx = this.ctx = a.ctx, sr = ctx.sampleRate
    const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -8; lim.knee.value = 6; lim.ratio.value = 12; lim.attack.value = 0.003; lim.release.value = 0.25; lim.connect(a.sfx)
    this.out = gain(ctx, 0.85, lim); this.joltG = gain(ctx, a.jolt, this.out)
    this.white = ctx.createBuffer(1, sr * 3, sr); this.brown = ctx.createBuffer(1, sr * 3, sr)
    const w = this.white.getChannelData(0), b = this.brown.getChannelData(0); let l = 0
    for (let i = 0; i < w.length; i++) { w[i] = Math.random() * 2 - 1; l = (l + 0.02 * w[i]) / 1.02; b[i] = l * 3.5 }
    const ir = ctx.createBuffer(2, Math.floor(sr * 2.8), sr) // a dark, decaying noise tail: the jungle at night
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3 }
    this.verb = ctx.createConvolver(); this.verb.buffer = ir; this.verb.connect(gain(ctx, 0.5, this.out))
    return ctx
  }

  /** a one-shot's output: dry to the master (panned if asked) plus a reverb send */
  private dest(ctx: Ctx, wet: number, pan = 0, jolt = false): GainNode {
    if (jolt) this.joltG.gain.value = sound.audio?.jolt ?? 1 // the Settings' horror intensity: gentler jump scares
    let to: AudioNode = jolt ? this.joltG : this.out
    if (pan) { const p = ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); p.connect(this.out); to = p }
    const g = gain(ctx, 1, to); if (wet) g.connect(gain(ctx, wet, this.verb)); return g
  }

  /** the continuous layers, rebuilt on every Nightfall so their oscillators stop between nights */
  private build(ctx: Ctx): Layers {
    const bus = gain(ctx, 0, this.out), srcs: AudioScheduledSourceNode[] = []
    const keep = <T extends AudioScheduledSourceNode>(s: T) => { srcs.push(s); return s }
    const lfo = (f: number, depth: number, ...params: AudioParam[]) => {
      const o = keep(ctx.createOscillator()); o.frequency.value = f; const g = ctx.createGain(); g.gain.value = depth; o.connect(g); for (const p of params) g.connect(p); o.start()
    }
    const saw = (f: number, to: AudioNode) => keep(osc(ctx, 'sawtooth', f, to, ctx.currentTime, 0))
    // (a) drone
    const drone = gain(ctx, 0, bus), dlp = filt(ctx, 'lowpass', 240, 1.4, drone)
    saw(41.2, dlp); saw(41.65, dlp); lfo(0.06, 110, dlp.frequency)
    // (c) chase strings: detuned saws with an 11 Hz tremolo; the pulse and drum are scheduled
    const chase = gain(ctx, 0, bus), sTrem = gain(ctx, 0.5, gain(ctx, 0.05, chase)), slp = filt(ctx, 'lowpass', 2400, 0.8, sTrem)
    for (const f of [146.8, 155.6, 220, 233.1, 311.1, 329.6]) saw(f * (1 + (Math.random() - 0.5) * 0.006), slp)
    lfo(11, 0.5, sTrem.gain)
    // (d) the ghost near: a high sine cluster with vibrato and a breathy band of noise
    const near = gain(ctx, 0, bus), vib = ctx.createOscillator(), vg = ctx.createGain(); vib.frequency.value = 5.3; vg.gain.value = 9; vib.connect(vg); vib.start(); srcs.push(vib)
    for (const f of [1046.5, 1108.7, 1396.9, 1480]) { const o = keep(osc(ctx, 'sine', f, gain(ctx, 0.15, near), ctx.currentTime, 0)); vg.connect(o.frequency) }
    const nAir = gain(ctx, 0.5, near); keep(noise(ctx, this.white, filt(ctx, 'bandpass', 1600, 3, nAir), ctx.currentTime, 0)); lfo(0.3, 0.35, nAir.gain)
    // (e) breathing: noise through a moving band, its envelope scheduled in tick()
    const breath = gain(ctx, 0, bus), benv = gain(ctx, 0, breath), bbp = filt(ctx, 'bandpass', 800, 0.9, benv)
    keep(noise(ctx, this.white, filt(ctx, 'lowpass', 2200, 0.7, bbp), ctx.currentTime, 0))
    // (f) wind: brown noise, two slow gust LFOs on level and colour
    const wind = gain(ctx, 0, bus), gust = gain(ctx, 0.6, wind), wlp = filt(ctx, 'lowpass', 420, 0.6, gust)
    keep(noise(ctx, this.brown, wlp, ctx.currentTime, 0)); lfo(0.09, 0.3, gust.gain); lfo(0.23, 0.12, gust.gain); lfo(0.13, 220, wlp.frequency)
    return { bus, drone, chase, near, breath, benv, bbp, wind, srcs }
  }

  private ensure(): Ctx | null {
    const ctx = this.init(); if (!ctx || !this.on || this.L) return ctx
    this.L = this.build(ctx); this.L.bus.gain.setTargetAtTime(1, ctx.currentTime, 0.6); sound.calm(0); this.sync()
    return ctx
  }

  /** the lookahead scheduler runs only while Nightfall or the music box needs it */
  private sync() {
    const need = !!(this.on && this.L) || !!this.boxG
    if (need && !this.timer && this.ctx) { const t = this.ctx.currentTime + 0.1; this.nHeart = this.n16 = this.nBreath = t; this.timer = window.setInterval(this.tick, 50) }
    if (!need && this.timer) { clearInterval(this.timer); this.timer = 0 }
  }

  private tick = () => {
    const ctx = this.ctx; if (!ctx) return
    const now = ctx.currentTime, ahead = now + 0.15, c = this.cur, L = this.L
    if (this.on && L) {
      // (b) heartbeat: lub-dub, 55 to 150 bpm
      this.nHeart = Math.max(this.nHeart, now)
      while (this.nHeart < ahead) {
        const iv = 60 / (55 + 95 * c.fear)
        if (c.fear > 0.15) { const p = 0.05 + 0.2 * (c.fear - 0.15) / 0.85; knock(ctx, L.bus, this.nHeart, 62, p, 0.16); knock(ctx, L.bus, this.nHeart + Math.min(0.22, iv * 0.32), 52, p * 0.7, 0.14) }
        this.nHeart += iv
      }
      // (c) chase pulse at 150 bpm: 16th hats and a square bass, a drum on each beat
      this.n16 = Math.max(this.n16, now)
      while (this.n16 < ahead) {
        const t = this.n16, s = this.step++ & 15
        if (c.chase > 0.02) {
          burst(ctx, this.white, L.chase, t, 'bandpass', 5200, 1.2, s % 2 ? 0.04 : 0.07, 0.002, 0.05)
          osc(ctx, 'square', s >= 14 ? 87.3 : 82.4, filt(ctx, 'lowpass', 520, 2, hit(ctx, L.chase, t, s % 4 ? 0.06 : 0.11, 0.003, 0.08)), t, t + 0.12)
          if (s % 4 === 0) knock(ctx, L.chase, t, 110, 0.3, 0.25)
        }
        this.n16 += SIXTEENTH
      }
      // (e) one breath per ~1.1 s: a short inhale, then a heavier exhale
      this.nBreath = Math.max(this.nBreath, now)
      while (this.nBreath < ahead) {
        const t = this.nBreath, g = L.benv.gain, f = L.bbp.frequency
        g.setValueAtTime(0.02, t); g.linearRampToValueAtTime(0.45, t + 0.3); g.linearRampToValueAtTime(0.03, t + 0.42); g.linearRampToValueAtTime(1, t + 0.55); g.linearRampToValueAtTime(0.02, t + 1)
        f.setValueAtTime(1300, t); f.linearRampToValueAtTime(1500, t + 0.4); f.setValueAtTime(800, t + 0.45); f.linearRampToValueAtTime(550, t + 1)
        this.nBreath += 1.05 + Math.random() * 0.12
      }
    }
    if (this.boxG) {
      this.nBox = Math.max(this.nBox, now)
      while (this.nBox < ahead) {
        const i = this.boxI++, f = BOX[i % BOX.length] * (0.97 + 0.012 * Math.sin(i * 0.9) + Math.random() * 0.006), t = this.nBox
        if (BOX[i % BOX.length]) {
          osc(ctx, 'sine', f, hit(ctx, this.boxG, t, 0.1, 0.004, 1.1), t, t + 1.2); osc(ctx, 'sine', f * 1.004, hit(ctx, this.boxG, t, 0.04, 0.004, 0.9), t, t + 1)
          osc(ctx, 'sine', f * 4.07, hit(ctx, this.boxG, t, 0.03, 0.002, 0.25), t, t + 0.3)
        }
        this.nBox += 0.4 + 0.05 * Math.sin(i * 0.37) // the spring winding down unevenly
      }
    }
  }

  /** Nightfall on/off: on fades the continuous layers in and calls sound.calm(0); off fades every layer to silence over ~2 s and calls sound.calm(1) */
  active(on: boolean): void {
    if (on === this.on) return
    this.on = on
    if (on) { this.ensure(); return }
    sound.calm(1); this.flare(false); this.musicBox(false)
    const ctx = this.ctx, L = this.L; this.L = null
    if (ctx && L) { const t = ctx.currentTime; L.bus.gain.setTargetAtTime(0, t, 0.45); for (const s of L.srcs) s.stop(t + 2.6) }
    this.cur = { fear: 0, chase: 0, near: 0, breath: 0, silence: 0, wind: 0 }
    this.sync()
  }

  /** called every frame while active, values 0..1, smoothed internally (setTargetAtTime) */
  set(v: Mix): void {
    const ctx = this.ensure(), L = this.L; if (!ctx || !L) return
    const t = ctx.currentTime, k = 1 - Math.exp(-clamp(t - this.last, 0, 0.5) / 0.35); this.last = t
    for (const key of Object.keys(this.cur) as (keyof Mix)[]) this.cur[key] += (clamp(v[key]) - this.cur[key]) * k
    const c = this.cur, duck = 1 - 0.93 * c.silence, s = (p: AudioParam, x: number) => p.setTargetAtTime(x, t, 0.25)
    s(L.drone.gain, (0.15 + 0.5 * c.fear) * 0.12 * duck); s(L.chase.gain, c.chase); s(L.near.gain, c.near * 0.07 * duck)
    s(L.breath.gain, c.breath * 0.5 * duck); s(L.wind.gain, c.wind * 0.25 * duck)
  }

  /** breathy, unintelligible whisper (formant-filtered noise bursts), pan -1..1 */
  whisper(pan: number): void {
    const ctx = this.init(); if (!ctx) return
    const t0 = ctx.currentTime + 0.02, m = this.dest(ctx, 0.4, pan), env = gain(ctx, 0, m), sib = gain(ctx, 0, m)
    const f1 = filt(ctx, 'bandpass', 600, 6, env), f2 = filt(ctx, 'bandpass', 1700, 9, env), src = noise(ctx, this.white, f1, t0, 3)
    src.connect(f2); src.connect(filt(ctx, 'highpass', 4500, 0.7, sib))
    let t = t0
    for (let i = 0, n = 8 + Math.floor(Math.random() * 7); i < n && t < t0 + 2.8; i++) {
      const d = 0.07 + Math.random() * 0.14
      f1.frequency.setValueAtTime(300 + Math.random() * 500, t); f2.frequency.setValueAtTime(900 + Math.random() * 1600, t)
      env.gain.setValueAtTime(0.0001, t); env.gain.exponentialRampToValueAtTime(0.6 + Math.random() * 0.6, t + d * 0.35); env.gain.exponentialRampToValueAtTime(0.0001, t + d)
      if (Math.random() < 0.25) { sib.gain.setValueAtTime(0.0001, t); sib.gain.exponentialRampToValueAtTime(0.05, t + 0.03); sib.gain.exponentialRampToValueAtTime(0.0001, t + d) }
      t += d + (Math.random() < 0.2 ? 0.15 : 0.02)
    }
  }

  /** a distant, reverberant scream/wail; dist 0..1 (1 = very far: quieter, darker) */
  scream(dist: number): void {
    const ctx = this.init(); if (!ctx) return
    const d = clamp(dist), t0 = ctx.currentTime + 0.02, dur = 1.6 + Math.random() * 0.6
    const m = this.dest(ctx, 0.3 + 0.6 * d, 0, true), lp = filt(ctx, 'lowpass', 4500 - 3700 * d, 0.7, hit(ctx, m, t0, 0.14 * (1 - 0.7 * d), 0.15, dur))
    const f1 = filt(ctx, 'bandpass', 900, 4, lp), f2 = filt(ctx, 'bandpass', 2400, 5, lp)
    const vg = ctx.createGain(); vg.gain.setValueAtTime(5, t0); vg.gain.linearRampToValueAtTime(40, t0 + dur); osc(ctx, 'sine', 6.5, vg, t0, t0 + dur + 0.2)
    for (const r of [1, 1.007]) {
      const o = osc(ctx, 'sawtooth', 520 * r, f1, t0, t0 + dur + 0.2); o.connect(f2); vg.connect(o.frequency)
      o.frequency.setValueAtTime(520 * r, t0); o.frequency.exponentialRampToValueAtTime(980 * r, t0 + 0.25); o.frequency.linearRampToValueAtTime(1150 * r, t0 + 0.9); o.frequency.exponentialRampToValueAtTime(420 * r, t0 + dur)
    }
  }

  /** 3-5 slow footsteps in leaves somewhere off to the side */
  footsteps(pan: number): void {
    const ctx = this.init(); if (!ctx) return
    const m = this.dest(ctx, 0.2, pan)
    for (let i = 0, n = 3 + Math.floor(Math.random() * 3), t = ctx.currentTime + 0.05; i < n; i++, t += 0.75 + Math.random() * 0.25) {
      burst(ctx, this.white, m, t, 'bandpass', 1400 + Math.random() * 1200, 1.2, 0.12, 0.01, 0.12)
      burst(ctx, this.white, m, t + 0.04, 'highpass', 3000, 0.7, 0.05, 0.005, 0.08)
      knock(ctx, m, t, 75, 0.1, 0.12)
    }
  }

  /** a wooden door slamming */
  slam(): void {
    const ctx = this.init(); if (!ctx) return
    const t = ctx.currentTime + 0.01, m = this.dest(ctx, 0.5, 0, true)
    knock(ctx, m, t, 95, 0.35, 0.4); burst(ctx, this.white, m, t, 'lowpass', 2200, 0.7, 0.3, 0.002, 0.12); burst(ctx, this.white, m, t + 0.07, 'bandpass', 900, 3, 0.12, 0.003, 0.18)
  }

  /** jump-scare hit: dissonant brass-like stab + low boom */
  stinger(): void {
    const ctx = this.init(); if (!ctx) return
    const t = ctx.currentTime + 0.01, m = this.dest(ctx, 0.6, 0, true), lp = filt(ctx, 'lowpass', 400, 2, hit(ctx, m, t, 0.2, 0.015, 1.6))
    lp.frequency.setValueAtTime(400, t); lp.frequency.exponentialRampToValueAtTime(3500, t + 0.04); lp.frequency.exponentialRampToValueAtTime(500, t + 1.2)
    for (const f of [98, 103.8, 138.6, 146.8, 207.7, 220]) osc(ctx, 'sawtooth', f * (1 + (Math.random() - 0.5) * 0.01), gain(ctx, 0.25, lp), t, t + 1.7)
    knock(ctx, m, t, 64, 0.35, 1.4); burst(ctx, this.brown, m, t, 'lowpass', 400, 0.7, 0.25, 0.005, 0.4)
  }

  /** a fast whoosh passing close */
  nearMiss(): void {
    const ctx = this.init(); if (!ctx) return
    const t = ctx.currentTime + 0.01, dur = 0.55, side = Math.random() < 0.5 ? -1 : 1, p = ctx.createStereoPanner(); this.joltG.gain.value = sound.audio?.jolt ?? 1; p.connect(this.joltG)
    p.pan.setValueAtTime(-side, t); p.pan.linearRampToValueAtTime(side, t + dur)
    const bp = filt(ctx, 'bandpass', 500, 1.5, hit(ctx, p, t, 0.35, 0.24, dur - 0.24)); noise(ctx, this.white, bp, t, dur + 0.05)
    bp.frequency.setValueAtTime(500, t); bp.frequency.exponentialRampToValueAtTime(2800, t + 0.25); bp.frequency.exponentialRampToValueAtTime(350, t + dur)
  }

  /** being seized: a choking low rumble and a shriek */
  grab(): void {
    const ctx = this.init(); if (!ctx) return
    const t = ctx.currentTime + 0.01, m = this.dest(ctx, 0.3, 0, true)
    const rum = filt(ctx, 'lowpass', 170, 1, hit(ctx, m, t, 0.45, 0.05, 1.4)); noise(ctx, this.brown, rum, t, 1.5); osc(ctx, 'sawtooth', 42, rum, t, t + 1.5)
    const gate = gain(ctx, 0.5, hit(ctx, m, t, 0.3, 0.02, 0.9)); noise(ctx, this.white, filt(ctx, 'bandpass', 450, 4, gate), t, 1)
    const fl = ctx.createGain(); fl.gain.value = 0.5; fl.connect(gate.gain); osc(ctx, 'square', 11, fl, t, t + 1) // choking flutter
    const sh = osc(ctx, 'sawtooth', 1300, filt(ctx, 'bandpass', 2200, 3, hit(ctx, m, t + 0.1, 0.12, 0.03, 0.8)), t + 0.1, t + 1)
    sh.frequency.setValueAtTime(1300, t + 0.1); sh.frequency.exponentialRampToValueAtTime(2300, t + 0.25); sh.frequency.exponentialRampToValueAtTime(1700, t + 0.9)
    const vg = ctx.createGain(); vg.gain.value = 60; osc(ctx, 'sine', 8, vg, t, t + 1); vg.connect(sh.frequency)
  }

  /** walkie-talkie burst of static with a click */
  static(): void {
    const ctx = this.init(); if (!ctx) return
    const t = ctx.currentTime + 0.01, dur = 0.35 + Math.random() * 0.4, m = this.dest(ctx, 0), env = gain(ctx, 0, m)
    noise(ctx, this.white, filt(ctx, 'highpass', 400, 0.7, filt(ctx, 'bandpass', 1900, 0.8, env)), t, dur + 0.05)
    for (let x = t + 0.01; x < t + dur; x += 0.02) env.gain.setValueAtTime(0.04 + Math.random() * 0.12, x)
    env.gain.setValueAtTime(0, t + dur)
    for (const c of [t, t + dur]) osc(ctx, 'square', 1800, hit(ctx, m, c, 0.12, 0.001, 0.01), c, c + 0.02)
  }

  /** an old door creaking open */
  creak(): void {
    const ctx = this.init(); if (!ctx) return
    const t = ctx.currentTime + 0.02, dur = 1.4 + Math.random() * 0.6, m = this.dest(ctx, 0.35), env = gain(ctx, 0, m)
    const o = osc(ctx, 'sawtooth', 40, filt(ctx, 'bandpass', 850, 8, env), t, t + dur + 0.05); o.connect(filt(ctx, 'bandpass', 1900, 10, env))
    const fc = new Float32Array(32), gc = new Float32Array(32); let f = 35
    for (let i = 0; i < 32; i++) { f = clamp(f + (Math.random() - 0.45) * 12, 22, 75); fc[i] = f; gc[i] = Math.sin(Math.PI * i / 31) * (0.5 + Math.random() * 0.5) + 0.0001 }
    o.frequency.setValueCurveAtTime(fc, t, dur); env.gain.setValueCurveAtTime(gc, t, dur)
  }

  /** small soft chime for picking up an item */
  pickup(): void {
    const ctx = this.init(); if (!ctx) return
    const t = ctx.currentTime + 0.01, m = this.dest(ctx, 0.25)
    for (const [f, d] of [[1318.5, 0], [1975.5, 0.09]]) { osc(ctx, 'sine', f, hit(ctx, m, t + d, 0.06, 0.005, 0.7), t + d, t + d + 0.8); osc(ctx, 'sine', f * 2, hit(ctx, m, t + d, 0.015, 0.003, 0.3), t + d, t + d + 0.4) }
  }

  /** heavy lock clunk */
  unlock(): void {
    const ctx = this.init(); if (!ctx) return
    const t = ctx.currentTime + 0.01, m = this.dest(ctx, 0.25)
    burst(ctx, this.white, m, t, 'lowpass', 700, 0.7, 0.3, 0.002, 0.09); knock(ctx, m, t, 150, 0.3, 0.15)
    burst(ctx, this.white, m, t + 0.13, 'bandpass', 3200, 4, 0.25, 0.001, 0.05)
    knock(ctx, m, t + 0.2, 110, 0.35, 0.25); burst(ctx, this.white, m, t + 0.2, 'lowpass', 500, 0.7, 0.25, 0.002, 0.12)
  }

  /** a hissing flare loop on/off */
  flare(on: boolean): void {
    const ctx = this.init(); if (!ctx) return
    const t = ctx.currentTime
    if (on && !this.flareG) {
      const g = this.flareG = gain(ctx, 0, this.out); g.gain.setTargetAtTime(0.06, t, 0.08)
      const sputter = ctx.createGain(); sputter.gain.value = 0.04; sputter.connect(g.gain)
      this.flareSrc = [noise(ctx, this.white, filt(ctx, 'highpass', 2200, 0.7, filt(ctx, 'peaking', 5000, 1, g)), t, 0), noise(ctx, this.white, sputter, t, 0, 0.004)] // slow-played noise = random sputter
      burst(ctx, this.white, this.out, t, 'bandpass', 1500, 1, 0.12, 0.02, 0.3) // ignition
    } else if (!on && this.flareG) {
      this.flareG.gain.setTargetAtTime(0, t, 0.12); for (const s of this.flareSrc) s.stop(t + 0.8)
      this.flareG = null; this.flareSrc = []
    }
  }

  /** a sharp close thunder crack */
  thunderNear(): void {
    const ctx = this.init(); if (!ctx) return
    const t = ctx.currentTime + 0.01, m = this.dest(ctx, 0.4)
    burst(ctx, this.white, m, t, 'highpass', 700, 0.7, 0.45, 0.003, 0.25); burst(ctx, this.white, m, t + 0.06, 'bandpass', 1500, 1, 0.3, 0.003, 0.3)
    const g = gain(ctx, 0, m), lo = filt(ctx, 'lowpass', 1400, 0.7, g); noise(ctx, this.brown, lo, t, 4)
    lo.frequency.setValueAtTime(1400, t); lo.frequency.exponentialRampToValueAtTime(90, t + 3)
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.08); g.gain.setTargetAtTime(0.25, t + 0.3, 0.3); g.gain.setTargetAtTime(0, t + 1, 0.8)
  }

  /** a detuned music-box melody loop (the decoy) on/off */
  musicBox(on: boolean): void {
    const ctx = this.init(); if (!ctx) return
    if (on && !this.boxG) { this.boxG = this.dest(ctx, 0.3); this.boxI = 0; this.nBox = ctx.currentTime + 0.05 }
    else if (!on && this.boxG) { this.boxG.gain.setTargetAtTime(0, ctx.currentTime, 0.15); this.boxG = null }
    this.sync()
  }

  /** a single distant, cracked bell toll */
  bell(): void {
    const ctx = this.init(); if (!ctx) return
    const t = ctx.currentTime + 0.01, lp = filt(ctx, 'lowpass', 2500, 0.7, this.dest(ctx, 0.8)), f = 196
    const P: [number, number, number][] = [[0.5, 0.5, 6], [1, 1, 4.5], [1.18, 0.6, 3.5], [1.5, 0.4, 3], [2, 0.5, 3], [2.03, 0.4, 2.6], [2.74, 0.25, 2], [3.01, 0.2, 1.6], [4.1, 0.1, 1]]
    for (const [r, a, d] of P) osc(ctx, 'sine', f * r, hit(ctx, lp, t, a * 0.05, 0.005, d), t, t + d + 0.1) // 2 vs 2.03 beat roughly: the crack
    burst(ctx, this.white, lp, t, 'bandpass', 2000, 2, 0.06, 0.001, 0.03)
  }
}

export const dread = new Dread()
