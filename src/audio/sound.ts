// Music and ambience. Everything goes through Web Audio gain nodes (iOS ignores <audio>.volume), music streams
// from <audio> elements (no multi-megabyte decode on phones), and nothing plays until the first tap or key press.
// Sources and licences: public/audio/CREDITS.md
const BASE = `${import.meta.env.BASE_URL}audio/`
// per-track gain evens out loudness (measured median RMS of each file, aimed at about -26 dB)
const HOME = { src: 'restful-meadow.m4a', gain: 2.5 }
const WORLD = [
  { src: 'vaporware.m4a', gain: 0.52 },
  { src: 'lifewave.m4a', gain: 0.8 },
  { src: 'synthwave-4k.m4a', gain: 0.65 },
]
const MUSIC = 0.5, AMBIENCE = 1.7, WATER = 0.16, BAA = 0.5
import { getSettings, onSettings } from '../settings'
const KEY = 'soothe-muted'

type Track = { el: HTMLAudioElement; g: GainNode }

class Sound {
  muted = (() => { try { return localStorage.getItem(KEY) === '1' } catch { return false } })()
  onChange?: (muted: boolean) => void
  private ctx: AudioContext | null = null
  private master!: GainNode
  private musicBus!: GainNode; private sfxBus!: GainNode // the Music and Sounds sliders
  // one element for all music, one for the birds: iOS lets an element play later only if a tap started it once
  private music: Track | null = null
  private birds: Track | null = null
  private playing: string | null = null; private swapTimer = 0; private startedAt = 0
  private scene: 'home' | 'world' = 'home'
  private queue: typeof WORLD = []; private gapTimer = 0
  private water: GainNode | null = null
  private baaBuf: AudioBuffer | null = null
  private rainG: GainNode | null = null; private rainLevel = 0

  constructor() {
    const unlock = () => { this.start(); removeEventListener('pointerdown', unlock, true); removeEventListener('keydown', unlock, true) }
    addEventListener('pointerdown', unlock, true); addEventListener('keydown', unlock, true)
    onSettings(() => this.volumes())
    document.addEventListener('visibilitychange', () => {
      const c = this.ctx; if (!c) return
      if (document.hidden) { // silence at once, pause the streams (no lock-screen playback), then sleep
        this.master.gain.cancelScheduledValues(c.currentTime); this.master.gain.setValueAtTime(0, c.currentTime)
        for (const t of [this.music, this.birds]) if (t && !t.el.paused) { t.el.pause(); if (!this.paused.includes(t.el)) this.paused.push(t.el) }
        void c.suspend()
      } else this.wake()
    })
    // iOS leaves the context 'interrupted' after a call or Siri and refuses resume() without a gesture: retry on the next touch
    addEventListener('pointerdown', () => { if (this.ctx && this.ctx.state !== 'running' && !document.hidden) this.wake() }, true)
  }
  private paused: HTMLAudioElement[] = []
  /** back from the background: resume, restart the paused streams and fade in, never a sudden blast */
  private wake() {
    const c = this.ctx!
    void c.resume().then(() => {
      for (const e of this.paused.splice(0)) e.play().catch(() => {})
      this.fade(this.master, this.muted ? 0 : 1, 1.5)
    }).catch(() => { /* needs a gesture (iOS): the pointerdown above tries again */ })
  }

  /** the first gesture: build the graph, wake both elements inside the gesture, then begin whatever the screen wants */
  private start() {
    if (this.ctx) return
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AC) return
    const ctx = this.ctx = new AC(); this.startedAt = performance.now()
    this.master = ctx.createGain(); this.master.gain.value = this.muted ? 0 : 1; this.master.connect(ctx.destination)
    this.musicBus = ctx.createGain(); this.musicBus.connect(this.master); this.sfxBus = ctx.createGain(); this.sfxBus.connect(this.master); this.volumes()
    void ctx.resume()
    const el = (src: string, bus: GainNode): Track => {
      const e = new Audio(BASE + src); e.loop = true; e.preload = 'auto'; e.crossOrigin = 'anonymous'
      const g = ctx.createGain(); g.gain.value = 0; ctx.createMediaElementSource(e).connect(g); g.connect(bus)
      return { el: e, g }
    }
    this.music = el(HOME.src, this.musicBus); this.birds = el('birds-wind.m4a', this.sfxBus)
    this.music.el.addEventListener('ended', () => { this.playing = null; this.nextLater() })
    // play both inside the gesture (silent: gains are 0), then pause whichever this screen doesn't need yet
    for (const t of [this.music, this.birds]) void t.el.play().then(() => { if (t === this.birds ? this.scene === 'home' : !this.playing) t.el.pause() }).catch(() => {})
    this.water = this.makeWater(ctx); this.rainG = this.makeRain(ctx); this.rain(this.rainLevel)
    fetch(BASE + 'sheep-baa.m4a').then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)).then((b) => { this.baaBuf = b }).catch(() => {})
    this.setScene(this.scene, true)
  }

  /** for the Nightfall horror audio (src/audio/dread.ts): the live context and the Sounds bus, once the first gesture built them */
  get audio(): { ctx: AudioContext; sfx: GainNode } | null { return this.ctx && this.sfxBus ? { ctx: this.ctx, sfx: this.sfxBus } : null }
  /** 1 = the meadow as usual, 0 = music, birds and brook silenced (Nightfall); eased over a few seconds */
  private calmK = 1
  calm(k: number) {
    if (Math.abs(k - this.calmK) < 0.01 || !this.ctx) return
    this.calmK = k; const t = this.ctx.currentTime
    if (this.music) this.music.g.gain.setTargetAtTime(k > 0.5 && this.playing ? MUSIC : 0, t, 1.5)
    if (this.birds && this.scene === 'world') this.birds.g.gain.setTargetAtTime(AMBIENCE * k, t, 1.5)
  }

  private volumes() {
    if (!this.ctx) return
    const t = this.ctx.currentTime, { music, sound } = getSettings()
    this.musicBus.gain.setTargetAtTime(music, t, 0.05); this.sfxBus.gain.setTargetAtTime(sound, t, 0.05)
  }

  private fade(g: GainNode, to: number, secs: number) {
    const now = this.ctx!.currentTime
    g.gain.cancelScheduledValues(now); g.gain.setValueAtTime(g.gain.value, now); g.gain.linearRampToValueAtTime(to, now + secs)
  }
  /** fade the current song out (if any), then swap the source and fade the new one in */
  private play(src: string, gain: number, loop = false) {
    const m = this.music; if (!m) return
    clearTimeout(this.swapTimer)
    const go = () => {
      this.playing = src; m.el.loop = loop
      if (!m.el.src.endsWith(src)) m.el.src = BASE + src
      m.el.currentTime = 0; void m.el.play().catch(() => {}); this.fade(m.g, this.calmK > 0.5 ? gain * MUSIC : 0, 4)
    }
    if (this.playing && this.playing !== src) { this.fade(m.g, 0, 3); this.swapTimer = window.setTimeout(go, 3100) } else go()
  }
  private stop(secs: number) {
    const m = this.music; if (!m) return
    clearTimeout(this.swapTimer); this.playing = null
    this.fade(m.g, 0, secs); this.swapTimer = window.setTimeout(() => m.el.pause(), secs * 1000 + 100)
  }
  /** in the meadow, songs come and go: a stretch of only birds and water between them */
  private nextLater(first = false) {
    clearTimeout(this.gapTimer)
    if (this.scene !== 'world') return
    this.gapTimer = window.setTimeout(() => {
      if (!this.queue.length) this.queue = [...WORLD].sort(() => Math.random() - 0.5)
      const n = this.queue.shift()!; this.play(n.src, n.gain)
    }, (first ? 6 : 30 + Math.random() * 40) * 1000)
  }

  setScene(s: 'home' | 'world', force = false) {
    if (s === this.scene && !force) return
    this.scene = s
    if (!this.ctx || !this.birds) return
    clearTimeout(this.gapTimer)
    if (s === 'home') { this.play(HOME.src, HOME.gain, true); this.fade(this.birds.g, 0, 3) }
    else {
      if (this.playing === HOME.src) this.stop(4)
      void this.birds.el.play().catch(() => {}); this.fade(this.birds.g, AMBIENCE, 5)
      this.nextLater(true)
    }
  }

  /** a soft brook: looping brown noise through gentle filters, its level slowly breathing */
  private makeWater(ctx: AudioContext) {
    const len = ctx.sampleRate * 4, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0)
    let b = 0
    for (let i = 0; i < len; i++) { b = (b + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = b * 3.5 }
    for (let i = 0; i < 2000; i++) { const k = i / 2000; d[i] = d[i] * k + d[len - 2000 + i] * (1 - k) } // crossfade the loop seam
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true
    const lo = ctx.createBiquadFilter(); lo.type = 'lowpass'; lo.frequency.value = 1100
    const hi = ctx.createBiquadFilter(); hi.type = 'highpass'; hi.frequency.value = 160
    const babble = ctx.createBiquadFilter(); babble.type = 'bandpass'; babble.frequency.value = 650; babble.Q.value = 1.2
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.21; const lfoAmt = ctx.createGain(); lfoAmt.gain.value = 260
    lfo.connect(lfoAmt); lfoAmt.connect(babble.frequency); lfo.start()
    const out = ctx.createGain(); out.gain.value = 0
    src.connect(hi); hi.connect(lo); lo.connect(out); src.connect(babble); babble.connect(out)
    out.connect(this.sfxBus); src.start()
    return out
  }

  /** gentle rain: looping white noise, band-limited, level 0..1 */
  private makeRain(ctx: AudioContext) {
    const len = ctx.sampleRate * 3, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0)
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true
    const hi = ctx.createBiquadFilter(); hi.type = 'highpass'; hi.frequency.value = 900
    const lo = ctx.createBiquadFilter(); lo.type = 'lowpass'; lo.frequency.value = 6500
    const out = ctx.createGain(); out.gain.value = 0
    src.connect(hi); hi.connect(lo); lo.connect(out); out.connect(this.sfxBus); src.start()
    return out
  }
  rain(level: number) {
    this.rainLevel = level
    if (this.rainG && this.ctx) this.rainG.gain.setTargetAtTime(level * 0.09, this.ctx.currentTime, 1.2)
  }

  /** distant thunder: a low brown-noise rumble after `delay` seconds; `k` 0..1 is how stormy it is */
  thunder(delay: number, k: number) {
    const ctx = this.ctx; if (!ctx || !this.sfxBus || this.scene !== 'world') return
    const len = Math.floor(ctx.sampleRate * 4.5), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0)
    let last = 0
    for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5 }
    const t0 = ctx.currentTime + delay, src = ctx.createBufferSource(); src.buffer = buf
    const lo = ctx.createBiquadFilter(); lo.type = 'lowpass'; lo.frequency.setValueAtTime(420, t0); lo.frequency.exponentialRampToValueAtTime(90, t0 + 3.5)
    const g = ctx.createGain(), peak = 0.5 * k
    g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(peak, t0 + 0.12); g.gain.setTargetAtTime(peak * 0.55, t0 + 0.3, 0.4); g.gain.setTargetAtTime(0, t0 + 1.2, 0.9)
    src.connect(lo); lo.connect(g); g.connect(this.sfxBus); src.start(t0); src.stop(t0 + 4.5)
  }

  /** the hollow's ghost: an airy, wavering hum while it is about; k 0..1 (near and visible) */
  private ghostG: GainNode | null = null
  ghost(k: number) {
    const ctx = this.ctx; if (!ctx || !this.sfxBus) return
    if (!this.ghostG) {
      if (k < 0.01) return
      const g = this.ghostG = ctx.createGain(); g.gain.value = 0; g.connect(this.sfxBus)
      const vib = ctx.createOscillator(); vib.frequency.value = 4.6; const vg = ctx.createGain(); vg.gain.value = 7; vib.connect(vg); vib.start()
      for (const f of [196, 207.7, 293.7]) { const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f; vg.connect(o.frequency); const og = ctx.createGain(); og.gain.value = f > 250 ? 0.25 : 0.5; o.connect(og); og.connect(g); o.start() }
      const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
      const ns = ctx.createBufferSource(); ns.buffer = nb; ns.loop = true; const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 1.5
      const ng = ctx.createGain(); ng.gain.value = 0.35; ns.connect(bp); bp.connect(ng); ng.connect(g); ns.start()
    }
    this.ghostG.gain.setTargetAtTime(this.scene === 'world' ? k * 0.045 : 0, ctx.currentTime, 0.5)
  }
  /** "Boo!": a wavering glide down with a breathy burst */
  boo(vol = 1) {
    const ctx = this.ctx; if (!ctx || this.scene !== 'world') return
    const t0 = ctx.currentTime, dur = 1.1
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(520, t0); o.frequency.exponentialRampToValueAtTime(170, t0 + dur)
    const vib = ctx.createOscillator(); vib.frequency.value = 9; const vg = ctx.createGain(); vg.gain.value = 22; vib.connect(vg); vg.connect(o.frequency)
    const lo = ctx.createBiquadFilter(); lo.type = 'lowpass'; lo.frequency.value = 1400
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.2 * vol, t0 + 0.06); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
    o.connect(lo); lo.connect(g); g.connect(this.sfxBus); o.start(t0); vib.start(t0); o.stop(t0 + dur + 0.05); vib.stop(t0 + dur + 0.05)
    this.thump(0.6 * vol)
  }

  /** called a few times a second by the game: metres to the nearest open water */
  near(waterDist: number) {
    if (!this.water || !this.ctx) return
    const k = 1 - Math.min(1, Math.max(0, (waterDist - 1) / 22))
    this.water.gain.setTargetAtTime(WATER * k * k, this.ctx.currentTime, 0.6)
  }

  /** a songbird's little phrase (voice 0..2), quieter with distance */
  chirp(dist: number, voice = 0) {
    const ctx = this.ctx; if (!ctx || this.scene !== 'world' || dist > 40) return
    const vol = 0.045 * (1 - dist / 40) ** 2, notes = 2 + Math.floor(Math.random() * 4), base = [3200, 2500, 4100][voice % 3]
    for (let i = 0; i < notes; i++) {
      const t0 = ctx.currentTime + i * (0.09 + Math.random() * 0.05), f0 = base * (0.85 + Math.random() * 0.35)
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(f0 * (voice === 1 ? 0.7 : 1.35), t0 + 0.07)
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.08)
      o.connect(g); g.connect(this.sfxBus); o.start(t0); o.stop(t0 + 0.1)
    }
  }

  /** the outer regions' sound beds: surf at Palm Cove, wind on Frostcrown (each 0..1), built on first use */
  private beds: { surf: GainNode; wind: GainNode; lfo: GainNode; roar: GainNode } | null = null
  /** surf and wind beds, plus `roar`: the balloon's burner (0..1, already scaled by distance) */
  zones(surf: number, wind: number, roar = 0) {
    const ctx = this.ctx; if (!ctx) return
    if (!this.beds) {
      if (surf <= 0.001 && wind <= 0.001 && roar <= 0.001) return
      const len = ctx.sampleRate * 4, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0); let last = 0
      for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5 } // brown noise
      const mk = (type: BiquadFilterType, f: number, q: number) => { const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true; const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = ctx.createGain(); g.gain.value = 0; src.connect(fl); fl.connect(g); g.connect(this.sfxBus); src.start(); return { g, fl } }
      const surf0 = mk('lowpass', 700, 0.4), wind0 = mk('bandpass', 420, 0.7), roar0 = mk('lowpass', 260, 0.9)
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.11; const lg = ctx.createGain(); lg.gain.value = 0; lfo.connect(lg); lg.connect(surf0.g.gain); lfo.start() // waves: the surf swells and falls
      const w2 = ctx.createOscillator(); w2.frequency.value = 0.07; const wg = ctx.createGain(); wg.gain.value = 160; w2.connect(wg); wg.connect(wind0.fl.frequency); w2.start() // gusts sweep the wind's pitch
      this.beds = { surf: surf0.g, wind: wind0.g, lfo: lg, roar: roar0.g }
    }
    const t = ctx.currentTime
    this.beds.surf.gain.setTargetAtTime(0.05 * surf, t, 0.8); this.beds.lfo.gain.setTargetAtTime(0.04 * surf, t, 0.8); this.beds.wind.gain.setTargetAtTime(0.06 * wind, t, 1.2); this.beds.roar.gain.setTargetAtTime(0.16 * roar, t, 0.15)
  }

  /** the little train's steam whistle (two notes over a hiss), quieter with distance */
  toot(dist: number) {
    const ctx = this.ctx; if (!ctx || this.scene !== 'world' || dist > 160) return
    const vol = 0.09 * (1 - dist / 160) ** 2, t0 = ctx.currentTime, dur = 1.1
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.06); g.gain.setValueAtTime(Math.max(0.0002, vol), t0 + dur - 0.25); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
    const lo = ctx.createBiquadFilter(); lo.type = 'lowpass'; lo.frequency.value = 2200; lo.connect(g); g.connect(this.sfxBus)
    for (const f of [466, 587, 698]) { const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(f * 0.97, t0); o.frequency.linearRampToValueAtTime(f, t0 + 0.12); o.connect(lo); o.start(t0); o.stop(t0 + dur + 0.05) }
  }

  /** Paapie: a small synthesized yip ('yip': one, 'happy': two quick ones); quieter with distance */
  pup(kind: 'yip' | 'happy', dist: number) {
    const ctx = this.ctx; if (!ctx || this.scene !== 'world' || dist > 30) return
    const vol = 0.07 * (1 - Math.max(0, dist - 3) / 27) ** 2, n = kind === 'happy' ? 2 : 1
    for (let i = 0; i < n; i++) {
      const t0 = ctx.currentTime + i * 0.16, f0 = 640 + Math.random() * 120
      const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(f0 * 1.7, t0 + 0.07); o.frequency.exponentialRampToValueAtTime(f0 * 1.15, t0 + 0.17)
      const lo = ctx.createBiquadFilter(); lo.type = 'lowpass'; lo.frequency.value = 2400
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2)
      o.connect(lo); lo.connect(g); g.connect(this.sfxBus); o.start(t0); o.stop(t0 + 0.24)
    }
  }

  /** a two-note whistle (rising, then a small fall), a little airy; vol 0..1 */
  whistle(vol = 1) {
    const ctx = this.ctx; if (!ctx || this.scene !== 'world') return
    const t0 = ctx.currentTime, dur = 0.85
    const o = ctx.createOscillator(); o.type = 'sine'
    o.frequency.setValueAtTime(1500, t0); o.frequency.exponentialRampToValueAtTime(2500, t0 + 0.28); o.frequency.setValueAtTime(2500, t0 + 0.3); o.frequency.exponentialRampToValueAtTime(2050, t0 + dur)
    const vib = ctx.createOscillator(); vib.frequency.value = 7; const vg = ctx.createGain(); vg.gain.value = 40; vib.connect(vg); vg.connect(o.frequency)
    const nb = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    const ns = ctx.createBufferSource(); ns.buffer = nb; const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2300; bp.Q.value = 6
    const ng = ctx.createGain(); ng.gain.value = 0.06
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.14 * vol, t0 + 0.05); g.gain.setValueAtTime(0.14 * vol, t0 + dur - 0.2); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
    o.connect(g); ns.connect(bp); bp.connect(ng); ng.connect(g); g.connect(this.sfxBus)
    o.start(t0); vib.start(t0); ns.start(t0); o.stop(t0 + dur + 0.05); vib.stop(t0 + dur + 0.05); ns.stop(t0 + dur + 0.05)
  }

  /** a soft footfall: padded noise through a low filter (grass) or a wet slap (water); power 0 walk .. 1 run, dist metres from the listener */
  private stepBuf: AudioBuffer | null = null; private stepLast = 0
  step(kind: 'grass' | 'water', side: number, power: number, dist: number) {
    const ctx = this.ctx; if (!ctx || this.scene !== 'world' || dist > 22) return
    const t0 = ctx.currentTime; if (t0 - this.stepLast < 0.05) return; this.stepLast = t0 // two feet at nearly one moment sound as one
    if (!this.stepBuf) { const b = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.25), ctx.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; this.stepBuf = b }
    const wet = kind === 'water', near = (1 - dist / 22) ** 2, vol = (0.05 + 0.05 * power) * near * (wet ? 1.5 : 1) * (0.85 + Math.random() * 0.3)
    const s = ctx.createBufferSource(); s.buffer = this.stepBuf; s.playbackRate.value = 0.9 + Math.random() * 0.25
    const f = ctx.createBiquadFilter(); f.type = wet ? 'bandpass' : 'lowpass'; f.frequency.value = (wet ? 1400 : 520 + 220 * power) * (side ? 1.06 : 0.95); f.Q.value = wet ? 0.8 : 0.5
    const g = ctx.createGain(), dur = wet ? 0.16 : 0.09
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
    s.connect(f); f.connect(g); g.connect(this.sfxBus); s.start(t0, Math.random() * 0.1, dur + 0.02)
  }

  /** a soft two-note chime (a step of the climb done) or a deep bronze bell (the summit) */
  chime(kind: 'soft' | 'bell') {
    const ctx = this.ctx; if (!ctx || this.scene !== 'world') return
    const t0 = ctx.currentTime
    const notes = kind === 'bell' ? [[196, 0, 4, 0.12], [392, 0, 3, 0.05], [541, 0, 2.2, 0.04], [1058, 0, 1.2, 0.02]] : [[784, 0, 1.2, 0.05], [1175, 0.13, 1.5, 0.04]]
    for (const [f, d, len, v] of notes) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0 + d); g.gain.exponentialRampToValueAtTime(v, t0 + d + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + len)
      o.connect(g); g.connect(this.sfxBus); o.start(t0 + d); o.stop(t0 + d + len + 0.05)
    }
  }

  /* ---- the car: a low, smooth engine, road and wind noise, a two-tone horn, a thump when it hits something ---- */
  private eng: { o: OscillatorNode[]; g: GainNode; f: BiquadFilterNode; n: GainNode; nf: BiquadFilterNode } | null = null
  private makeEngine(ctx: AudioContext) {
    const g = ctx.createGain(); g.gain.value = 0; const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 400; f.Q.value = 0.7
    const o = [ctx.createOscillator(), ctx.createOscillator(), ctx.createOscillator()]
    o[0].type = 'sawtooth'; o[1].type = 'triangle'; o[2].type = 'square'
    const mix = o.map((x, i) => { const m = ctx.createGain(); m.gain.value = [0.5, 0.7, 0.12][i]; x.connect(m); m.connect(f); x.start(); return m })
    void mix; f.connect(g); g.connect(this.sfxBus)
    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    const ns = ctx.createBufferSource(); ns.buffer = nb; ns.loop = true
    const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 700; nf.Q.value = 0.5; const n = ctx.createGain(); n.gain.value = 0
    ns.connect(nf); nf.connect(n); n.connect(this.sfxBus); ns.start()
    return { o, g, f, n, nf }
  }
  /** level 0..1 (0 = engine off or out of earshot), rpm 0..1, throttle load 0..1, speed in m/s; called every frame while a car is about */
  engine(level: number, rpm: number, load: number, speed: number) {
    const ctx = this.ctx; if (!ctx || this.scene !== 'world') return
    if (!this.eng) { if (level < 0.01) return; this.eng = this.makeEngine(ctx) }
    const e = this.eng, t = ctx.currentTime
    // a six-speed feel: engine speed climbs in each gear, then drops as the next one is picked
    const gear = Math.min(5, Math.floor(speed / 4.6)), within = Math.min(1, (speed - gear * 4.6) / 4.6), r = speed < 0.4 ? 0.1 + load * 0.2 : 0.2 + within * 0.5 + load * 0.15 + rpm * 0.1
    const f0 = 34 + r * 70
    e.o[0].frequency.setTargetAtTime(f0, t, 0.06); e.o[1].frequency.setTargetAtTime(f0 * 0.5, t, 0.06); e.o[2].frequency.setTargetAtTime(f0 * 1.5, t, 0.06)
    e.f.frequency.setTargetAtTime(240 + load * 520 + r * 380, t, 0.08)
    e.g.gain.setTargetAtTime(level * (0.05 + load * 0.045), t, 0.12)
    e.n.gain.setTargetAtTime(level * Math.min(1, speed / 24) * 0.075, t, 0.15); e.nf.frequency.setTargetAtTime(500 + speed * 38, t, 0.2)
  }
  horn(vol = 1) {
    const ctx = this.ctx; if (!ctx || this.scene !== 'world') return
    const t0 = ctx.currentTime, g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.09 * vol, t0 + 0.03); g.gain.setValueAtTime(0.09 * vol, t0 + 0.4); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.55)
    const lo = ctx.createBiquadFilter(); lo.type = 'lowpass'; lo.frequency.value = 1800; lo.connect(g); g.connect(this.sfxBus)
    for (const f of [415, 523]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.connect(lo); o.start(t0); o.stop(t0 + 0.6) }
  }
  thump(strength: number) {
    const ctx = this.ctx; if (!ctx || this.scene !== 'world') return
    const t0 = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(120, t0); o.frequency.exponentialRampToValueAtTime(45, t0 + 0.25)
    g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.18 * Math.max(0.2, strength), t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.3)
    o.connect(g); g.connect(this.sfxBus); o.start(t0); o.stop(t0 + 0.35)
  }

  /** helicopter: low noise chopped by the blades plus a turbine whine; vol 0..1 (0 = silent, nothing built), rate 0..1 (rotor speed and load) */
  private rot: { g: GainNode; lfo: OscillatorNode; chop: GainNode; lo: BiquadFilterNode; whine: OscillatorNode; wg: GainNode } | null = null
  rotor(vol: number, rate: number) {
    const ctx = this.ctx; if (!ctx || !this.sfxBus) return
    if (!this.rot) {
      if (vol < 0.01) return
      const g = ctx.createGain(); g.gain.value = 0; g.connect(this.sfxBus)
      const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = nb.getChannelData(0); let last = 0
      for (let i = 0; i < d.length; i++) { last = (last + 0.04 * (Math.random() * 2 - 1)) / 1.04; d[i] = last * 4 }
      const ns = ctx.createBufferSource(); ns.buffer = nb; ns.loop = true
      const lo = ctx.createBiquadFilter(); lo.type = 'lowpass'; lo.frequency.value = 300
      const chop = ctx.createGain(); chop.gain.value = 0.5 // the blade slap: the noise level swings with an LFO at blade rate
      const lfo = ctx.createOscillator(); lfo.type = 'sawtooth'; lfo.frequency.value = 10; const lg = ctx.createGain(); lg.gain.value = 0.5; lfo.connect(lg); lg.connect(chop.gain)
      const whine = ctx.createOscillator(); whine.type = 'triangle'; whine.frequency.value = 900; const wg = ctx.createGain(); wg.gain.value = 0
      ns.connect(lo); lo.connect(chop); chop.connect(g); whine.connect(wg); wg.connect(g); ns.start(); lfo.start(); whine.start()
      this.rot = { g, lfo, chop, lo, whine, wg }
    }
    const r = this.rot, t = ctx.currentTime, on = this.scene === 'world' ? vol : 0
    r.g.gain.setTargetAtTime(on * 0.16, t, 0.2)
    r.lfo.frequency.setTargetAtTime(6 + rate * 14, t, 0.3); r.lo.frequency.setTargetAtTime(180 + rate * 420, t, 0.3)
    r.whine.frequency.setTargetAtTime(500 + rate * 900, t, 0.4); r.wg.gain.setTargetAtTime(0.05 * rate, t, 0.4)
  }
  /** small engines (jeep, tractor, motorboat): one shared graph, timbre by kind; vol 0..1 (0 = silent), rate 0..1 (revs) */
  private mot: { g: GainNode; o: OscillatorNode; o2: OscillatorNode; lo: BiquadFilterNode } | null = null
  motor(vol: number, rate: number, kind: 'jeep' | 'tractor' | 'boat') {
    const ctx = this.ctx; if (!ctx || !this.sfxBus) return
    if (!this.mot) {
      if (vol < 0.01) return
      const g = ctx.createGain(); g.gain.value = 0; g.connect(this.sfxBus)
      const lo = ctx.createBiquadFilter(); lo.type = 'lowpass'; lo.frequency.value = 500; lo.connect(g)
      const o = ctx.createOscillator(); o.type = 'sawtooth'; const o2 = ctx.createOscillator(); o2.type = 'square'
      const g2 = ctx.createGain(); g2.gain.value = 0.35; o.connect(lo); o2.connect(g2); g2.connect(lo); o.start(); o2.start()
      this.mot = { g, o, o2, lo }
    }
    const m = this.mot, t = ctx.currentTime, on = this.scene === 'world' ? vol : 0
    const [f0, span, cut, lvl] = kind === 'tractor' ? [22, 26, 280, 0.08] : kind === 'boat' ? [48, 80, 900, 0.05] : [32, 70, 520, 0.06]
    const f = f0 + rate * span
    m.o.frequency.setTargetAtTime(f, t, 0.08); m.o2.frequency.setTargetAtTime(f * (kind === 'tractor' ? 0.5 : 1.5), t, 0.08)
    m.lo.frequency.setTargetAtTime(cut + rate * cut, t, 0.1); m.g.gain.setTargetAtTime(on * lvl * (0.6 + 0.4 * rate), t, 0.15)
  }

  /** a sheep somewhere nearby: quieter with distance, panned to where it is relative to the camera */
  baa(dist: number, pan: number, rate = 1) {
    if (!this.ctx || !this.baaBuf || dist > 45 || this.scene !== 'world') return
    const s = this.ctx.createBufferSource(); s.buffer = this.baaBuf; s.playbackRate.value = rate * (0.88 + Math.random() * 0.25)
    const g = this.ctx.createGain(); g.gain.value = BAA * (1 - Math.max(0, (dist - 4) / 41)) ** 2
    const p = this.ctx.createStereoPanner(); p.pan.value = Math.max(-0.8, Math.min(0.8, pan))
    s.connect(g); g.connect(p); p.connect(this.sfxBus); s.start()
  }

  toggle() {
    if (!this.muted && performance.now() - this.startedAt < 400) return // this tap just started the sound; it wasn't a request for silence
    this.muted = !this.muted
    try { localStorage.setItem(KEY, this.muted ? '1' : '0') } catch { /* private mode */ }
    if (this.ctx) this.fade(this.master, this.muted ? 0 : 1, 0.4)
    else this.start()
    this.onChange?.(this.muted)
  }
}

export const sound = new Sound()
