/* The audio engine underneath `sound` (sound.ts) and Nightfall (dread.ts): one AudioContext, the mixing buses,
   the 3D listener, a small pool of positional voices, lazily loaded recordings and long-running managed loops.

   master ─ limiter ─ speakers
     ├ music ─ musicLP                         (the Music slider; dulled underwater)
     └ world ─ muffle (underwater low-pass)
          ├ env ─ outside (indoors and in caves the outside goes dull)
          ├ sfx, life, npc (npcBg: background chatter, ducked while you talk), vehicle, horror
          └ reverb (one convolver; its room changes with where you are: open air, forest, valley, house, cave)

   Nothing here allocates per frame unless a sound starts. One-shots get a fresh envelope gain and borrow a pooled
   PannerNode; loops are built when first heard and torn down after a few quiet seconds. */
import { getSettings, onSettings } from '../settings'

export type Bus = 'music' | 'env' | 'sfx' | 'life' | 'npc' | 'vehicle' | 'horror'
export type V3 = { x: number; y: number; z: number }
export type Space = 'open' | 'forest' | 'valley' | 'room' | 'cave' | 'grotto' | 'hall' | 'duct' | 'chamber'
export type Src = AudioScheduledSourceNode

export const BASE = `${import.meta.env.BASE_URL}audio/`
/** reverb per space: tail seconds, darkness (0 bright .. 1 dull), wet level */
const SPACES: Record<Space, [number, number, number]> = {
  open: [0.45, 0.55, 0.03], forest: [1.1, 0.7, 0.07], valley: [2.4, 0.75, 0.06], room: [0.55, 0.45, 0.17], cave: [1.7, 0.5, 0.26], grotto: [3.1, 0.45, 0.34],
  hall: [1.5, 0.35, 0.2], duct: [0.32, 0.12, 0.34], chamber: [2.3, 0.4, 0.27], // Site Umbra: concrete corridors, a steel vent, a big room
}
/** each bus's place in the mix at slider 1 (the sliders scale these) */
const BUS_GAIN: Record<Exclude<Bus, 'music'>, number> = { env: 1, sfx: 1, life: 1, npc: 0.9, vehicle: 0.9, horror: 1 }

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
export const rnd = (a: number, b: number) => a + Math.random() * (b - a)

type Voice = { p: PannerNode; end: number; prio: number; g: GainNode | null; bus: Bus | null }
type BufEntry = { b: AudioBuffer | null; loading: boolean; used: number }

export class Core {
  ctx: AudioContext | null = null
  readonly mobile = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches
  master!: GainNode
  readonly bus = {} as Record<Bus, GainNode>
  npcBg!: GainNode
  private muffle!: BiquadFilterNode; private musicLP!: BiquadFilterNode; private outside!: BiquadFilterNode
  private verbIn!: GainNode; private verb!: ConvolverNode; private wet!: GainNode
  private space: Space = 'open'; private nextSpace: Space | null = null; private swapAt = 0; private irs = new Map<Space, AudioBuffer>()
  white!: AudioBuffer; brown!: AudioBuffer; pink!: AudioBuffer
  private voices: Voice[] = []
  private bufs = new Map<string, BufEntry>()
  private last = new Map<string, number>()
  readonly ear = { x: 0, y: 0, z: 0 }
  muted = false

  /** build the graph on the first gesture (iOS and Chrome need one) */
  init(): AudioContext | null {
    if (this.ctx) return this.ctx
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return null
    let ctx: AudioContext
    try { ctx = new AC({ latencyHint: 'interactive' }) } catch { try { ctx = new AC() } catch { return null } }
    this.ctx = ctx
    const g = (v: number, to: AudioNode) => { const n = ctx.createGain(); n.gain.value = v; n.connect(to); return n }
    const lp = (f: number, to: AudioNode) => { const n = ctx.createBiquadFilter(); n.type = 'lowpass'; n.frequency.value = f; n.Q.value = 0.5; n.connect(to); return n }
    // a gentle limiter keeps a thunderclap or a pile-up of sounds from clipping
    const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -6; lim.knee.value = 8; lim.ratio.value = 8; lim.attack.value = 0.004; lim.release.value = 0.3; lim.connect(ctx.destination)
    this.master = g(this.muted ? 0 : 1, lim)
    this.musicLP = lp(20000, this.master); this.bus.music = g(1, this.musicLP)
    this.muffle = lp(20000, this.master); const world = g(1, this.muffle)
    this.outside = lp(20000, world); this.bus.env = g(1, this.outside)
    for (const k of ['sfx', 'life', 'npc', 'vehicle', 'horror'] as const) this.bus[k] = g(1, world)
    this.npcBg = g(1, this.bus.npc)
    const sr = ctx.sampleRate, mk = (secs: number) => ctx.createBuffer(1, Math.floor(sr * secs), sr)
    this.white = mk(2); this.brown = mk(4); this.pink = mk(3)
    { const w = this.white.getChannelData(0); for (let i = 0; i < w.length; i++) w[i] = Math.random() * 2 - 1 }
    { const b = this.brown.getChannelData(0); let l = 0; for (let i = 0; i < b.length; i++) { l = (l + 0.02 * (Math.random() * 2 - 1)) / 1.02; b[i] = l * 3.5 } seam(b) }
    { const p = this.pink.getChannelData(0); let b0 = 0, b1 = 0, b2 = 0; for (let i = 0; i < p.length; i++) { const w = Math.random() * 2 - 1; b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913; p[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2 } seam(p) }
    this.verbIn = ctx.createGain(); this.wet = g(SPACES.open[2], world)
    this.verb = ctx.createConvolver(); this.verb.buffer = this.ir('open'); this.verbIn.connect(this.verb); this.verb.connect(this.wet)
    for (const k of ['sfx', 'life', 'npc'] as const) { const s = g(0.6, this.verbIn); this.bus[k].connect(s) } // the near, dry-ish world feeds the room
    const n = this.mobile ? 12 : 20
    for (let i = 0; i < n; i++) this.voices.push({ p: this.panner(), end: 0, prio: 0, g: null, bus: null })
    this.volumes(); onSettings(() => this.volumes())
    return ctx
  }

  /** a panner set up the same way everywhere: HRTF where there is CPU to spare, equal-power on phones */
  panner(ref = 2, max = 60, roll = 1): PannerNode {
    const p = this.ctx!.createPanner()
    p.panningModel = this.mobile ? 'equalpower' : 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = ref; p.maxDistance = max; p.rolloffFactor = roll
    return p
  }

  volumes() {
    const c = this.ctx; if (!c) return
    const s = getSettings(), t = c.currentTime
    this.master.gain.setTargetAtTime(this.muted ? 0 : s.master, t, this.muted ? 0.01 : 0.05)
    this.bus.music.gain.setTargetAtTime(s.music, t, 0.05)
    const lv: Record<Exclude<Bus, 'music'>, number> = { env: s.env, sfx: s.sound, life: s.life, npc: s.npc, vehicle: s.vehicle, horror: s.sound }
    for (const k of Object.keys(lv) as (keyof typeof lv)[]) this.bus[k].gain.setTargetAtTime(lv[k] * BUS_GAIN[k], t, 0.05)
  }
  setMuted(m: boolean) { this.muted = m; this.volumes() }

  get now() { return this.ctx?.currentTime ?? 0 }
  dist(p: V3) { return Math.hypot(p.x - this.ear.x, p.y - this.ear.y, p.z - this.ear.z) }

  /** the camera is the ears: position, where it faces and which way is up */
  listen(px: number, py: number, pz: number, fx: number, fy: number, fz: number, ux: number, uy: number, uz: number) {
    const c = this.ctx; if (!c) return
    this.ear.x = px; this.ear.y = py; this.ear.z = pz
    const L = c.listener
    if (L.positionX) {
      L.positionX.value = px; L.positionY.value = py; L.positionZ.value = pz
      L.forwardX.value = fx; L.forwardY.value = fy; L.forwardZ.value = fz; L.upX.value = ux; L.upY.value = uy; L.upZ.value = uz
    } else { L.setPosition(px, py, pz); L.setOrientation(fx, fy, fz, ux, uy, uz) } // older Safari and Firefox
  }

  /** where the sound is: muffled underwater (0..1), how much the outside is shut out (0 open .. 1 indoors) */
  filters(under: number, shut: number) {
    const c = this.ctx; if (!c) return
    const t = c.currentTime, mf = under > 0.5 ? 520 : 20000, of = 20000 * Math.pow(900 / 20000, Math.min(1, shut))
    this.muffle.frequency.setTargetAtTime(mf, t, 0.12); this.musicLP.frequency.setTargetAtTime(under > 0.5 ? 700 : 20000, t, 0.2)
    this.outside.frequency.setTargetAtTime(of, t, 0.25)
  }

  /** the room the reverb models; a change fades the old tail out and swaps in a new convolver */
  setSpace(s: Space) {
    const c = this.ctx; if (!c || s === (this.nextSpace ?? this.space)) return
    this.nextSpace = s; this.swapAt = c.currentTime + 0.35; this.wet.gain.setTargetAtTime(0, c.currentTime, 0.08)
  }
  private ir(s: Space): AudioBuffer {
    let b = this.irs.get(s); if (b) return b
    const c = this.ctx!, [secs, dark] = SPACES[s], sr = c.sampleRate, n = Math.floor(sr * secs), pre = Math.floor(sr * (s === 'room' ? 0.006 : s === 'open' ? 0.02 : 0.012))
    b = c.createBuffer(2, n + pre, sr)
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch); let lp = 0
      for (let i = 0; i < n; i++) {
        const u = i / n, a = Math.exp(-6.9 * u) * (i < sr * 0.004 ? i / (sr * 0.004) : 1), k = 0.9 - dark * 0.75 * Math.min(1, u * 1.6) // later reflections lose their highs
        lp += (Math.random() * 2 - 1 - lp) * k; d[i + pre] = lp * a
      }
    }
    this.irs.set(s, b); return b
  }

  /** a few times a second: reverb swaps, cache eviction */
  private evictT = 0
  tick(dt: number) {
    const c = this.ctx; if (!c) return
    if (this.nextSpace && c.currentTime >= this.swapAt) {
      const s = this.nextSpace; this.nextSpace = null; this.space = s
      const v = c.createConvolver(); v.buffer = this.ir(s)
      try { this.verbIn.disconnect(this.verb); this.verb.disconnect() } catch { /* already gone */ }
      this.verb = v; this.verbIn.connect(v); v.connect(this.wet)
      this.wet.gain.setTargetAtTime(SPACES[s][2], c.currentTime + 0.05, 0.25)
    }
    if ((this.evictT -= dt) <= 0) { // long recordings nobody has used for two minutes are let go (phones have little memory)
      this.evictT = 10; const now = c.currentTime
      for (const [k, e] of this.bufs) if (e.b && e.b.duration > 6 && now - e.used > 120) this.bufs.delete(k)
    }
  }

  /* ------------------------------------------------------------------ recordings ------------------------------------------------------------------ */

  /** a recording by name ('sfx/bark-1'): the buffer, undefined while it loads (asking starts the load), null if it is missing */
  buf(name: string): AudioBuffer | null | undefined {
    const c = this.ctx; if (!c) return undefined
    const e = this.bufs.get(name)
    if (e) { if (e.b) e.used = c.currentTime; return e.loading ? undefined : e.b }
    const n: BufEntry = { b: null, loading: true, used: c.currentTime }; this.bufs.set(name, n)
    fetch(`${BASE}${name}.m4a`).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer() })
      .then((a) => c.decodeAudioData(a)).then((b) => { n.b = b }).catch(() => { n.b = null }).finally(() => { n.loading = false })
    return undefined
  }
  /** start loading a set of recordings now, so they are ready when first needed */
  preload(names: string[]) { for (const n of names) this.buf(n) }
  /** one of `name-1` .. `name-n` at random, never the same twice running; undefined while none has loaded, null if none exist */
  pick(name: string, n: number): AudioBuffer | null | undefined {
    const ok: number[] = []; let waiting = false
    for (let i = 1; i <= n; i++) { const b = this.buf(`${name}-${i}`); if (b) ok.push(i); else if (b === undefined) waiting = true }
    if (!ok.length) return waiting ? undefined : null
    const prev = this.last.get(name), pool = ok.length > 1 ? ok.filter((i) => i !== prev) : ok, i = pool[Math.floor(Math.random() * pool.length)]
    this.last.set(name, i); return this.buf(`${name}-${i}`)!
  }

  /* ------------------------------------------------------------------ one-shots ------------------------------------------------------------------ */

  /**
   * The input of a one-shot: connect sources to the returned gain (already at `vol`). With `at` it is placed in the world
   * through a pooled panner (quieter with distance, from its direction), or skipped past `max` metres or when every voice is
   * busy with something at least as important. `dur` is how long it holds its voice.
   */
  shot(bus: Bus, vol: number, dur: number, at?: V3 | null, o: { ref?: number; max?: number; prio?: number; verb?: number; bg?: boolean } = {}): GainNode | null {
    const c = this.ctx; if (!c || c.state !== 'running' || vol <= 0.0003) return null
    const now = c.currentTime, g = c.createGain()
    let d = 0
    if (at) {
      const max = o.max ?? 45; d = this.dist(at); if (d > max) return null
      const v = this.voice(now, dur, o.prio ?? 1); if (!v) return null
      const to = bus === 'npc' && o.bg ? this.npcBg : this.bus[bus]
      if (v.bus !== bus || o.bg) { try { v.p.disconnect() } catch { /* fresh */ } v.p.connect(to); v.bus = o.bg ? null : bus }
      v.p.refDistance = o.ref ?? 2; v.p.maxDistance = max
      setPos(v.p, at, 0)
      g.gain.value = vol * (1 - smooth(max * 0.7, max, d)); g.connect(v.p); v.g = g
    } else { g.gain.value = vol; g.connect(bus === 'npc' && o.bg ? this.npcBg : this.bus[bus]) }
    if (o.verb) { const s = c.createGain(); s.gain.value = o.verb / (1 + d / 12); g.connect(s); s.connect(this.verbIn) }
    return g
  }
  private voice(now: number, dur: number, prio: number): Voice | null {
    let best: Voice | null = null
    for (const v of this.voices) {
      if (v.end <= now) { best = v; break }
      if (v.prio <= prio && (!best || v.end < best.end)) best = v
    }
    if (!best) return null
    if (best.end > now && best.g) { best.g.gain.cancelScheduledValues(now); best.g.gain.setTargetAtTime(0, now, 0.012) } // steal: the old sound ducks out
    best.end = now + dur; best.prio = prio; return best
  }
  /** play a recording as a one-shot; returns false if it could not (not loaded, culled) */
  play(b: AudioBuffer | null | undefined, bus: Bus, vol: number, at?: V3 | null, o: { rate?: number; ref?: number; max?: number; prio?: number; verb?: number; lp?: number; bg?: boolean; delay?: number } = {}) {
    if (!b || !this.ctx) return false
    const rate = o.rate ?? 1, dur = b.duration / rate, g = this.shot(bus, vol, dur + 0.05, at, o); if (!g) return false
    const c = this.ctx, s = c.createBufferSource(); s.buffer = b; s.playbackRate.value = rate
    let to: AudioNode = g
    if (o.lp) { const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; f.connect(g); to = f }
    s.connect(to); s.start(c.currentTime + (o.delay ?? 0)); return true
  }
}

/** place a panner (t 0: at once; else glide from time t). Older Safari has no positionX: setPosition instead */
function setPos(p: PannerNode, at: V3, t: number) {
  if (!p.positionX) { p.setPosition(at.x, at.y, at.z); return }
  if (!t) { p.positionX.value = at.x; p.positionY.value = at.y; p.positionZ.value = at.z; return }
  p.positionX.setTargetAtTime(at.x, t, 0.04); p.positionY.setTargetAtTime(at.y, t, 0.04); p.positionZ.setTargetAtTime(at.z, t, 0.04)
}
/** crossfade a noise buffer's ends so it loops without a click */
function seam(d: Float32Array) { const n = Math.min(2000, d.length >> 2); for (let i = 0; i < n; i++) { const k = i / n; d[i] = d[i] * k + d[d.length - n + i] * (1 - k) } }

/**
 * A long-running sound (an ambience bed, an engine, a fire) built only while it can be heard. `set` it a few times a second;
 * after `linger` seconds at zero (or out of range) its sources stop and its nodes are let go. With `at`, it is positional.
 */
export class Loop {
  private out: GainNode | null = null; private p: PannerNode | null = null; private srcs: Src[] = []; private quiet = 0
  /** extra parameters the builder handed back (filters, oscillators) for `live` to steer */
  nodes: Record<string, AudioNode | AudioParam> = {}
  private core: Core; private bus: Bus; private build: (dst: AudioNode, ctx: AudioContext, L: Loop) => Src[] | null
  private o: { positional?: boolean; ref?: number; max?: number; linger?: number; roll?: number }
  constructor(core: Core, bus: Bus, build: (dst: AudioNode, ctx: AudioContext, L: Loop) => Src[] | null, o: { positional?: boolean; ref?: number; max?: number; linger?: number; roll?: number } = {}) {
    this.core = core; this.bus = bus; this.build = build; this.o = o
  }
  get on() { return !!this.out }
  /** level 0..1 (already including distance if not positional), position when positional, dt since the last call, smoothing seconds */
  set(level: number, at?: V3 | null, dt = 0.25, tc = 0.3): boolean {
    const c = this.core.ctx; if (!c) return false
    const max = this.o.max ?? 60
    if (this.o.positional && at && this.core.dist(at) > max) level = 0
    if (level <= 0.0005) {
      if (this.out) { this.out.gain.setTargetAtTime(0, c.currentTime, tc); if ((this.quiet += dt) > (this.o.linger ?? 6)) this.kill() }
      return false
    }
    this.quiet = 0
    if (!this.out) {
      const out = c.createGain(); out.gain.value = 0
      let to: AudioNode = this.core.bus[this.bus]
      if (this.o.positional) { this.p = this.core.panner(this.o.ref ?? 3, max, this.o.roll ?? 1); this.p.connect(to); to = this.p; if (at) this.place(at, true) }
      out.connect(to)
      const s = this.build(out, c, this)
      if (!s) { out.disconnect(); this.p?.disconnect(); this.p = null; return false } // not ready yet (a recording still loading): try again next time
      this.srcs = s; this.out = out
    }
    if (at && this.p) this.place(at)
    const fade = this.o.positional && at ? 1 - smooth(max * 0.75, max, this.core.dist(at)) : 1
    this.out.gain.setTargetAtTime(level * fade, c.currentTime, tc)
    return true
  }
  private place(at: V3, now = false) {
    setPos(this.p!, at, now ? 0 : this.core.ctx!.currentTime)
  }
  /** steer a parameter the builder stored in `nodes` (smoothly) */
  param(name: string, v: number, tc = 0.1) { const p = this.nodes[name]; if (p instanceof AudioParam && this.core.ctx) p.setTargetAtTime(v, this.core.ctx.currentTime, tc) }
  kill() {
    for (const s of this.srcs) { try { s.stop() } catch { /* never started */ } }
    this.srcs = []; this.nodes = {}
    try { this.out?.disconnect(); this.p?.disconnect() } catch { /* gone */ }
    this.out = null; this.p = null; this.quiet = 0
  }
}

/** a recording looped from a random point (undefined while it loads, so a Loop retries; null if missing so a fallback can take over) */
export function bufferLoop(core: Core, name: string, rate = 1) {
  return (dst: AudioNode, c: AudioContext): Src[] | null => {
    const b = core.buf(name); if (!b) return null
    const s = c.createBufferSource(); s.buffer = b; s.loop = true; s.playbackRate.value = rate; s.connect(dst); s.start(c.currentTime, Math.random() * b.duration)
    return [s]
  }
}
