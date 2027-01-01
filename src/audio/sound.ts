// The sound of Soothe. This is the face the game talks to: music, weather, one-shots placed in the world, and the
// lifecycle (the first-gesture unlock, the tab hiding, iOS interruptions, mute). The engine underneath is core.ts; the
// world's living soundscape (beds, creatures, engines, people) is run by world.ts, which calls in here.
// Music streams from <audio> elements (no multi-megabyte decode on phones) through Web Audio gains (iOS ignores
// <audio>.volume), and nothing plays until the first tap or key press. Sources and licences: public/audio/CREDITS.md
import { BASE, Core, rnd, type Bus, type V3 } from './core'
import type { ScapeOut } from './scape'
import * as S from './synth'
import { getSettings } from '../settings'

// per-track gain evens out loudness (measured median RMS of each file, aimed at about -26 dB); mood picks a track for the moment
type Mood = 'piano' | 'ambient'
const HOME = { src: 'restful-meadow.m4a', gain: 2.5, mood: 'piano' as Mood }
const WORLD = [
  { src: 'vaporware.m4a', gain: 0.52, mood: 'piano' as Mood },
  { src: 'lifewave.m4a', gain: 0.8, mood: 'ambient' as Mood },
  { src: 'synthwave-4k.m4a', gain: 0.65, mood: 'ambient' as Mood },
]
const MUSIC = 0.5, AMBIENCE = 1.7
const KEY = 'soothe-muted'

type Track = { el: HTMLAudioElement; g: GainNode; src: string | null; gain: number; pauseAt: number }

class Sound {
  readonly core = new Core()
  muted = (() => { try { return localStorage.getItem(KEY) === '1' } catch { return false } })()
  onChange?: (muted: boolean) => void
  private subs = new Set<(m: boolean) => void>()
  private startedAt = 0
  private scene: 'home' | 'world' | 'maze' = 'home'
  // two music elements so one song can fade into the next; one for the birds bed. iOS lets an element play later only if a tap started it once
  private mus: Track[] = []; private cur = 0
  private birds: Track | null = null
  private playing: string | null = null; private since = 0; private gapUntil = 0; private lastSwap = -1e9; private queue: typeof WORLD = []
  private quietFor = 0
  /** the scape's verdict on music and the birds bed (world.ts sets it a few times a second) */
  scape: ScapeOut | null = null
  /** rain level 0..1+ as the atmosphere eases it (world.ts reads it) */
  rainLevel = 0
  rain(level: number) { this.rainLevel = level }

  constructor() {
    this.core.muted = this.muted
    const unlock = () => { this.start(); removeEventListener('pointerdown', unlock, true); removeEventListener('keydown', unlock, true) }
    addEventListener('pointerdown', unlock, true); addEventListener('keydown', unlock, true)
    document.addEventListener('visibilitychange', () => {
      const c = this.core.ctx; if (!c) return
      if (document.hidden) { // silence at once, pause the streams (no lock-screen playback), then sleep
        this.core.master.gain.cancelScheduledValues(c.currentTime); this.core.master.gain.setValueAtTime(0, c.currentTime)
        for (const t of [...this.mus, this.birds]) if (t && !t.el.paused) { t.el.pause(); if (!this.paused.includes(t.el)) this.paused.push(t.el) }
        void c.suspend()
      } else this.wake()
    })
    // iOS leaves the context 'interrupted' after a call or Siri and refuses resume() without a gesture: retry on the next touch
    addEventListener('pointerdown', () => { const c = this.core.ctx; if (c && c.state !== 'running' && !document.hidden) this.wake() }, true)
  }
  private paused: HTMLAudioElement[] = []
  /** back from the background: resume, restart the paused streams and fade in, never a sudden blast */
  private wake() {
    const c = this.core.ctx!
    void c.resume().then(() => {
      for (const e of this.paused.splice(0)) e.play().catch(() => {})
      const g = this.core.master.gain, now = c.currentTime
      g.cancelScheduledValues(now); g.setValueAtTime(0, now); g.linearRampToValueAtTime(this.muted ? 0 : getSettings().master, now + 1.5)
    }).catch(() => { /* needs a gesture (iOS): the pointerdown above tries again */ })
  }

  /** the first gesture: build the graph, wake every element inside the gesture, then begin whatever the screen wants */
  private start() {
    if (this.core.ctx) return
    const ctx = this.core.init(); if (!ctx) return
    this.startedAt = performance.now()
    void ctx.resume()
    const el = (src: string | null, bus: GainNode): Track => {
      const e = new Audio(); e.preload = 'auto'; e.crossOrigin = 'anonymous'; if (src) { e.src = BASE + src; e.loop = true }
      const g = ctx.createGain(); g.gain.value = 0
      try { ctx.createMediaElementSource(e).connect(g) } catch { /* an element can feed only one graph */ }
      g.connect(bus); return { el: e, g, src, gain: 1, pauseAt: 0 }
    }
    this.mus = [el(HOME.src, this.core.bus.music), el(WORLD[0].src, this.core.bus.music)]
    this.birds = el('birds-wind.m4a', this.core.bus.env)
    this.mus.forEach((t, i) => t.el.addEventListener('ended', () => { if (i === this.cur && this.playing) { this.playing = null; this.gapUntil = this.core.now + rnd(30, 70) } }))
    // play each inside the gesture (silent: gains are 0), then pause the ones this screen doesn't need yet
    for (const t of [...this.mus, this.birds]) void t.el.play().then(() => { if (t !== this.mus[this.cur] || this.scene !== 'home') t.el.pause() }).catch(() => {})
    this.core.preload(['sfx/step-grass-1', 'sfx/step-grass-2', 'sfx/step-grass-3', 'sfx/step-grass-4'])
    this.setScene(this.scene, true)
  }

  /** for the Nightfall horror audio (dread.ts): the live context, the horror bus and how hard sudden sounds may hit */
  get audio(): { ctx: AudioContext; sfx: GainNode; jolt: number } | null {
    const c = this.core.ctx; return c ? { ctx: c, sfx: this.core.bus.horror, jolt: 0.3 + 0.7 * getSettings().horror } : null
  }
  /** 1 = the world as usual, 0 = music and nature hushed (Nightfall); the scape and music ease toward it */
  calmK = 1
  calm(k: number) { this.calmK = Math.min(1, Math.max(0, k)) }

  /* ------------------------------------------------------------------ music ------------------------------------------------------------------ */

  private music(i: number, src: string, gain: number, fadeIn: number, loop = false) {
    const m = this.mus[i], c = this.core.ctx!; if (!m) return
    if (m.src !== src) { m.el.src = BASE + src; m.src = src }
    m.el.loop = loop; m.gain = gain; m.pauseAt = 0
    try { m.el.currentTime = 0 } catch { /* not seekable yet */ }
    void m.el.play().catch(() => {})
    m.g.gain.cancelScheduledValues(c.currentTime); m.g.gain.setValueAtTime(m.g.gain.value, c.currentTime); m.g.gain.setTargetAtTime(gain * MUSIC, c.currentTime, fadeIn / 3)
  }
  private fadeOut(i: number, secs: number) {
    const m = this.mus[i], c = this.core.ctx!; if (!m) return
    m.g.gain.cancelScheduledValues(c.currentTime); m.g.gain.setValueAtTime(m.g.gain.value, c.currentTime); m.g.gain.setTargetAtTime(0, c.currentTime, secs / 3); m.pauseAt = c.currentTime + secs + 0.5
  }
  /** a song for the moment: the mood's tracks first, never the one just heard */
  private choose(mood: 'piano' | 'ambient' | 'any') {
    if (!this.queue.length) this.queue = [...WORLD].sort(() => Math.random() - 0.5)
    const fits = this.queue.filter((t) => (mood === 'any' || t.mood === mood) && t.src !== this.playing)
    const n = fits[0] ?? this.queue.find((t) => t.src !== this.playing) ?? this.queue[0]
    this.queue.splice(this.queue.indexOf(n), 1); return n
  }
  /** crossfade from the current song into a new one on the other element (both fade over `secs`) */
  private crossTo(n: { src: string; gain: number }, secs: number, loop = false) {
    if (this.playing) this.fadeOut(this.cur, secs)
    this.cur = 1 - this.cur; this.music(this.cur, n.src, n.gain, secs, loop)
    this.playing = n.src; this.since = this.core.now; this.lastSwap = this.core.now
  }
  /** in the world: songs come and go by mood, with long stretches of only nature between them */
  private updateMusic(dt: number) {
    const c = this.core.ctx; if (!c) return
    const now = c.currentTime
    for (const m of this.mus) if (m.pauseAt && now >= m.pauseAt) { m.pauseAt = 0; m.el.pause() }
    if (this.scene !== 'world') return
    const sc = this.scape, allow = (sc ? sc.music.allow : 1) * this.calmK, mood = sc?.music.mood ?? 'any'
    const m = this.mus[this.cur]
    if (this.playing) {
      // the level follows what the moment allows (rain softens it); nothing allowed for a while lets the song go
      m.g.gain.setTargetAtTime(m.gain * MUSIC * allow, now, allow < 0.05 ? 2.2 : 1.5)
      if (allow < 0.05) { if ((this.quietFor += dt) > 9) { this.fadeOut(this.cur, 1); this.playing = null; this.gapUntil = now + rnd(8, 20) } } else this.quietFor = 0
      // the light changed (sunset, night): a song that doesn't suit it gives way, gently, at most every couple of minutes
      const t = WORLD.find((w) => w.src === this.playing)
      if (t && mood !== 'any' && t.mood !== mood && now - this.since > 45 && now - this.lastSwap > 150 && allow > 0.3) this.crossTo(this.choose(mood), 9)
    } else if (now > this.gapUntil && allow > 0.25) this.crossTo(this.choose(mood), 6)
  }

  setScene(s: 'home' | 'world' | 'maze', force = false) {
    if (s === this.scene && !force) return
    this.scene = s
    const c = this.core.ctx; if (!c || !this.birds) return
    if (s === 'maze') { // Silent Maze brings its own sound (maze/audio.ts): no songs, no birds
      if (this.playing) { this.fadeOut(this.cur, 2.5); this.playing = null }
      this.birds.g.gain.setTargetAtTime(0, c.currentTime, 0.6)
    } else if (s === 'home') {
      if (this.playing !== HOME.src) this.crossTo(HOME, 4, true)
      this.birds.g.gain.setTargetAtTime(0, c.currentTime, 1)
    } else {
      if (this.playing === HOME.src) { this.fadeOut(this.cur, 4); this.playing = null }
      this.gapUntil = c.currentTime + 6
      void this.birds.el.play().catch(() => {})
    }
  }
  get inWorld() { return this.scene === 'world' }

  /** a few times a second from world.ts (also when far from the meadow): music, the birds bed, the engine's housekeeping */
  update(dt: number) {
    const c = this.core.ctx; if (!c) return
    this.core.tick(dt); this.updateMusic(dt)
    if (this.birds && this.scene === 'world') this.birds.g.gain.setTargetAtTime(AMBIENCE * (this.scape?.birds ?? 0), c.currentTime, 1.5)
  }

  /* ------------------------------------------------------------------ one-shots ------------------------------------------------------------------ */

  private ok() { return !!this.core.ctx && this.scene !== 'home' }
  /** run a synth recipe as a one-shot (`len` how long it holds its voice) */
  fx(bus: Bus, vol: number, len: number, at: V3 | null | undefined, run: (dst: GainNode, t: number) => void, o: { ref?: number; max?: number; prio?: number; verb?: number; bg?: boolean; delay?: number } = {}) {
    if (!this.ok()) return false
    const g = this.core.shot(bus, vol, len + (o.delay ?? 0), at, o); if (!g) return false
    run(g, this.core.now + (o.delay ?? 0)); return true
  }

  /** distant thunder: a rumble after `delay` seconds (the light comes first); `k` 0..1 how stormy */
  thunder(delay: number, k: number) {
    if (!this.ok()) return
    const near = Math.random() < 0.25 ? rnd(0.5, 1) : rnd(0, 0.4), jolt = 0.4 + 0.6 * getSettings().horror
    const b = this.core.pick('sfx/thunder', 2)
    if (b) this.core.play(b, 'env', 0.7 * k * (0.6 + near * 0.4) * (near > 0.5 ? jolt : 1), null, { delay, rate: rnd(0.85, 1.05), lp: 1500 + near * 4000 })
    else this.fx('env', 0.5 * k * (near > 0.5 ? jolt : 1), 7, null, (d, t) => S.thunder(this.core, d, t, 1, near), { delay })
  }
  /** "Boo!": a wavering glide down with a breathy burst */
  boo(vol = 1) {
    const v = vol * (0.4 + 0.6 * getSettings().horror)
    this.fx('horror', 0.2 * v, 1.2, null, (d, t) => {
      const c = this.core.ctx!, o = c.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(520, t); o.frequency.exponentialRampToValueAtTime(170, t + 1.1)
      const vib = c.createOscillator(); vib.frequency.value = 9; const vg = c.createGain(); vg.gain.value = 22; vib.connect(vg); vg.connect(o.frequency)
      const lo = c.createBiquadFilter(); lo.type = 'lowpass'; lo.frequency.value = 1400
      const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(1, t + 0.06); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1)
      o.connect(lo); lo.connect(g); g.connect(d); o.start(t); vib.start(t); o.stop(t + 1.15); vib.stop(t + 1.15)
    })
    this.thump(0.6 * v)
  }
  /** a bird's call at a spot in the world */
  bird(at: V3, kind: S.Bird, vol = 0.5) { return this.fx('life', vol, 2.2, at, (d, t) => S.bird(this.core, d, t, kind, 1), { ref: kind === 'owl' || kind === 'crow' || kind === 'gull' || kind === 'whoop' ? 6 : 3, max: kind === 'whoop' || kind === 'owl' ? 90 : 55, prio: 0 }) }
  /** the songbird flocks' voices (wildlife.ts): voice 0..2 maps to a species */
  chirp(at: V3, voice = 0) { this.bird(at, (['warbler', 'robin', 'finch'] as const)[voice % 3], 0.35) }
  /** the little train's steam whistle (two notes over a hiss) */
  toot(at: V3 | null) {
    this.fx('vehicle', 0.25, 1.3, at, (d, t) => {
      const c = this.core.ctx!, dur = 1.1, lo = c.createBiquadFilter(); lo.type = 'lowpass'; lo.frequency.value = 2200; lo.connect(d)
      for (const f of [466, 587, 698]) { const o = c.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(f * 0.97, t); o.frequency.linearRampToValueAtTime(f, t + 0.12); const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3, t + 0.06); g.gain.setValueAtTime(0.3, t + dur - 0.25); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g); g.connect(lo); o.start(t); o.stop(t + dur + 0.05) }
    }, { ref: 10, max: 220, prio: 2 })
  }
  /** a two-note whistle (rising, then a small fall), a little airy; vol 0..1; at = the whistler (null = you) */
  whistle(vol = 1, at?: V3 | null) {
    this.fx('sfx', 0.14 * vol, 0.9, at, (d, t) => {
      const c = this.core.ctx!, dur = 0.85, o = c.createOscillator()
      o.frequency.setValueAtTime(1500, t); o.frequency.exponentialRampToValueAtTime(2500, t + 0.28); o.frequency.setValueAtTime(2500, t + 0.3); o.frequency.exponentialRampToValueAtTime(2050, t + dur)
      const vib = c.createOscillator(); vib.frequency.value = 7; const vg = c.createGain(); vg.gain.value = 40; vib.connect(vg); vg.connect(o.frequency)
      const ns = c.createBufferSource(); ns.buffer = this.core.white; const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2300; bp.Q.value = 6; const ng = c.createGain(); ng.gain.value = 0.06
      const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(1, t + 0.05); g.gain.setValueAtTime(1, t + dur - 0.2); g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
      o.connect(g); ns.connect(bp); bp.connect(ng); ng.connect(g); g.connect(d); o.start(t); vib.start(t); ns.start(t); o.stop(t + dur + 0.05); vib.stop(t + dur + 0.05); ns.stop(t + dur + 0.05)
    }, { ref: 4, max: 80, prio: 3, verb: 0.6 })
  }
  /**
   * A footfall on a surface. power 0 (slow walk) .. 1 (sprint) sets weight, pitch and loudness; at = where the foot is
   * (null for your own, heard close and centred); who sets the mix priority (your own steps are never dropped).
   */
  private stepLast: Record<string, number> = {}
  step(surface: S.Surface, power: number, at: V3 | null, who: 'me' | 'pal' | 'npc' = 'me') {
    if (!this.ok()) return
    const now = this.core.now; if (now - (this.stepLast[who] ?? 0) < 0.06) return; this.stepLast[who] = now // two feet at one moment sound as one
    const p = Math.min(1, Math.max(0, power)), vol = (who === 'npc' ? 0.6 : 1) * (0.07 + 0.15 * p) * rnd(0.85, 1.12) // the recordings peak near full scale: a step sits well under the music
    const o = { ref: 2.5, max: who === 'npc' ? 18 : 30, prio: who === 'me' ? 4 : who === 'pal' ? 3 : 1, verb: 0.5 }
    const name = surface === 'leaf' || surface === 'mud' ? 'grass' : surface
    const b = this.core.pick(`sfx/step-${name}`, surface === 'water' ? 3 : 4)
    const rate = rnd(0.92, 1.06) * (1 + 0.08 * p) * (who === 'npc' ? 1.05 : 1)
    const lp = 2600 + 6000 * p // a soft slow step loses its highs; a sprint is sharp
    if (b) this.core.play(b, 'life', vol * 0.9, at, { ...o, rate, lp })
    else this.fx('life', vol, 0.25, at, (d, t) => S.foot(this.core, d, t, surface, p), o)
    if (surface === 'leaf' || surface === 'mud') this.fx('life', vol * 0.6, 0.25, at, (d, t) => S.foot(this.core, d, t, surface, p), o)
    if (p > 0.55 && who !== 'npc') this.fx('life', vol * 0.8 * p, 0.2, at, (d, t) => S.thud(this.core, d, t, 1), o) // a running stride has weight behind it
  }
  /** a soft two-note chime (a step of the climb done) or a deep bronze bell (the summit, a bike bell) */
  chime(kind: 'soft' | 'bell', at?: V3 | null) {
    this.fx('sfx', 1, kind === 'bell' ? 4.2 : 1.8, at, (d, t) => {
      const c = this.core.ctx!, notes = kind === 'bell' ? [[196, 0, 4, 0.12], [392, 0, 3, 0.05], [541, 0, 2.2, 0.04], [1058, 0, 1.2, 0.02]] : [[784, 0, 1.2, 0.05], [1175, 0.13, 1.5, 0.04]]
      for (const [f, dl, len, v] of notes) { const o = c.createOscillator(); o.frequency.value = f; const g = c.createGain(); g.gain.setValueAtTime(0.0001, t + dl); g.gain.exponentialRampToValueAtTime(v, t + dl + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dl + len); o.connect(g); g.connect(d); o.start(t + dl); o.stop(t + dl + len + 0.05) }
    }, { ref: 4, max: 60, prio: 3, verb: 0.8 })
  }
  /** a car horn (a two-tone, a little nasal), at the car */
  horn(vol = 1, at?: V3 | null) {
    this.fx('vehicle', 0.16 * vol, 0.7, at, (d, t) => {
      const c = this.core.ctx!, g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(1, t + 0.03); g.gain.setValueAtTime(1, t + 0.42); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.58)
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1300; bp.Q.value = 0.9; bp.connect(g); g.connect(d)
      for (const f of [415, 523]) { const o = c.createOscillator(); o.type = 'square'; o.frequency.value = f; o.connect(bp); o.start(t); o.stop(t + 0.62) }
    }, { ref: 6, max: 150, prio: 3, verb: 0.5 })
  }
  /** something hit: strength 0..1; metal for a vehicle */
  /** a motorcycle's electric horn: one bright, slightly buzzy note */
  mhorn(at?: V3 | null) {
    this.fx('vehicle', 0.15, 0.5, at, (d, t) => {
      const c = this.core.ctx!, g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(1, t + 0.012); g.gain.setValueAtTime(1, t + 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.42)
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1900; bp.Q.value = 1.2; bp.connect(g); g.connect(d)
      for (const f of [438, 445]) { const o = c.createOscillator(); o.type = 'square'; o.frequency.value = f; o.connect(bp); o.start(t); o.stop(t + 0.45) }
    }, { ref: 6, max: 140, prio: 3, verb: 0.4 })
  }
  thump(strength: number, at?: V3 | null, metal = false) { this.fx(metal ? 'vehicle' : 'sfx', 0.35, 0.7, at, (d, t) => S.impact(this.core, d, t, strength, metal), { ref: 4, max: 70, prio: 3, verb: 0.6 }) }
  /** a sheep (or Clover, faster): the recording, or a synthesised bleat if it is missing */
  baa(at: V3, rate = 1) {
    if (!this.ok()) return
    const rec = this.core.buf('sheep-baa') // the original recording stays at public/audio/sheep-baa.m4a
    if (rec) this.core.play(rec, 'life', 0.55, at, { rate: rate * rnd(0.88, 1.13), ref: 4, max: 60, prio: 1, verb: 0.4 })
  }

  /** a taste of a slider's sound while it is being set (Settings), heard even on the home screen */
  preview(k: string) {
    const c = this.core.ctx; if (!c || c.state !== 'running' || this.muted) return
    const shot = (bus: Bus, vol: number, len: number, run: (d: GainNode, t: number) => void) => { const g = this.core.shot(bus, vol, len); if (g) run(g, c.currentTime + 0.02) }
    if (k === 'sound' || k === 'master') shot('sfx', 1, 1.6, (d, t) => { for (const [f, dl, v] of [[784, 0, 0.05], [1175, 0.13, 0.04]]) { const o = c.createOscillator(); o.frequency.value = f; const g = c.createGain(); g.gain.setValueAtTime(0.0001, t + dl); g.gain.exponentialRampToValueAtTime(v, t + dl + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dl + 1.2); o.connect(g); g.connect(d); o.start(t + dl); o.stop(t + dl + 1.3) } })
    else if (k === 'life') shot('life', 0.3, 1.2, (d, t) => S.bird(this.core, d, t, 'robin', 1))
    else if (k === 'npc') shot('npc', 0.3, 1.6, (d, t) => S.babble(this.core, d, t, 1.2, 200, 1))
    else if (k === 'vehicle') shot('vehicle', 0.1, 0.4, (d, t) => { const o = c.createOscillator(); o.type = 'square'; o.frequency.value = 415; const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(1, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3); const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1300; o.connect(bp); bp.connect(g); g.connect(d); o.start(t); o.stop(t + 0.32) })
    else if (k === 'horror') shot('horror', 0.12 * (0.3 + 0.7 * getSettings().horror), 0.5, (d, t) => S.impact(this.core, d, t, 1, false))
  }
  /** for React: whether everything is muted */
  get mutedNow() { return this.muted }

  toggle() {
    if (!this.muted && performance.now() - this.startedAt < 400) return // this tap just started the sound; it wasn't a request for silence
    this.setMuted(!this.muted)
  }
  /** mute is instant (no tail), unmute fades in over a moment */
  setMuted(m: boolean) {
    this.muted = m
    try { localStorage.setItem(KEY, m ? '1' : '0') } catch { /* private mode */ }
    this.core.setMuted(m)
    if (!this.core.ctx) this.start()
    this.onChange?.(m); this.subs.forEach((f) => f(m))
  }
  onMute(f: (m: boolean) => void) { this.subs.add(f); return () => { this.subs.delete(f) } }
}

export const sound = new Sound()
