/* The living soundscape, run once a frame from Game.step (after the camera has moved, so the ears are where the eyes are).
   It reads the game's already-shared state (sky, weather, positions, the pets' activity, vehicles, the crowd's plan) and
   turns it into sound locally: nothing here is sent over the network, and both partners hear the same world because
   they already see the same world.

   - beds: ambience layers eased toward what scape.ts says this spot sounds like (birds, crickets, jungle, surf, wind, rain, cave)
   - emitters: positional loops at real places (the river beside you, waterfalls, the fireplace, a crowd's chatter)
   - creatures: one-shot calls placed in trees, over the water, across the fields, at rates the scape sets
   - the body: footsteps by surface and pace, jumps and landings, clothes when sitting or lying, swimming, splashes
   - pets, vehicles, the partner and the crowd, each from the place it really is */
import * as THREE from 'three'
import type { Game } from '../three/game'
import { sound } from './sound'
import { Loop, bufferLoop, rnd, type Core, type Src, type V3 } from './core'
import { mixScape, type ScapeIn, type ScapeOut } from './scape'
import * as S from './synth'
import { surfaceAt } from './surface'
import { jungleK, forestK, height, waterDepth, waterLevel, riverAt, POND } from '../three/terrain'
import { snowK, COVE, FARMSTEAD } from '../three/outer'
import { PASTURE } from '../three/landmarks'
import { VILLAGE } from '../three/village'
import { POOL } from '../three/terrain'
import { WATERFALL } from '../three/regions/frost'
import { placeAt } from '../three/atlas'
import { GROTTO } from '../three/caves'
import { ACT, type Paapie } from '../three/paapie'
import { PEOPLE } from '../three/npc/people'
import { getSettings, seasonNow } from '../settings'
import type { Vehicle } from '../three/vehicles/vehicle'

type Canopy = { x: number; y: number; z: number; r: number }
const cl = (x: number) => Math.min(1, Math.max(0, x))
const near = (a: V3, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z)
/** speed to step power: slow walk 0, walk .14, brisk .3, jog .56, sprint 1 */
export const stepPower = (speed: number) => cl((speed - 0.9) / 4.3)

/** a recording if there is one (at `rg`), else the synth builder (at `sg`); null while the recording is still loading */
function recOr(core: Core, rec: string | null, rg: number, synth: ((d: AudioNode, c: AudioContext, L: Loop) => Src[] | null) | null, sg: number, rate = 1) {
  return (dst: AudioNode, c: AudioContext, L: Loop): Src[] | null => {
    const b = rec ? core.buf(rec) : null
    if (b === undefined) return null
    const g = c.createGain(); g.connect(dst)
    if (b) { g.gain.value = rg; const s = bufferLoop(core, rec!, rate)(g, c); if (s) L.nodes.rate = (s[0] as AudioBufferSourceNode).playbackRate; return s }
    if (!synth) return []
    g.gain.value = sg; return synth(g, c, L)
  }
}

export class WorldAudio {
  private core = sound.core
  private t = 0; private scT = 0; private sc: ScapeOut | null = null
  private canopies: Canopy[]
  private water = { x: 0, y: 0, z: 0, d: 99, flow: 0 }
  private beds: Record<string, Loop>
  private stream: Loop; private surfL: Loop; private falls: { at: V3; L: Loop }[]; private fire: Loop; private crowdL: Loop; private ghostL: Loop
  private car: { eng: Loop; road: Loop; on: boolean; gear: number; shift: number; rpm: number }
  private motors = new Map<Vehicle, Loop>(); private heli: Loop; private burner: Loop; private steam: Loop
  private train = { next: 0, dist: 0, last: null as THREE.Vector3 | null, at: new THREE.Vector3() }
  private bike = { last: 0, next: 0 }
  private moto: { eng: Loop; road: Loop; starts: number; shifts: number; popT: number; blink: boolean; stand: boolean }
  private pets = new Map<Paapie, { act: number; pant: Loop; sleep: Loop; step: number; bell: number; baaT: number }>()
  // the body
  private posture = ''; private air = false; private fly = ''; private stroke = 0; private bubT = 0; private emoteSeq = -1
  private palPosture = ''
  private door = { open: false }
  // people
  private npcEnd: number[] = []; private chat = { x: 0, y: 0, z: 0, k: 0 }

  private g: Game
  constructor(g: Game, o: { canopies: Canopy[] }) {
    this.g = g; const c = this.core
    this.canopies = o.canopies
    const L = (bus: Parameters<Core['shot']>[0], b: ConstructorParameters<typeof Loop>[2], opt?: ConstructorParameters<typeof Loop>[3]) => new Loop(c, bus, b, opt)
    this.beds = {
      crickets: L('env', recOr(c, 'amb/night', 0.5, S.crickets(5), 1)),
      insects: L('env', S.insects),
      jungleDay: L('env', recOr(c, 'amb/jungle-day', 0.6, S.insects, 1.6)),
      jungleNight: L('env', recOr(c, 'amb/jungle-night', 0.6, S.crickets(8), 1.3)),
      frogs: L('env', S.frogs),
      wind: L('env', recOr(c, 'amb/wind', 0.5, S.wind(c), 0.12)),
      leaves: L('env', S.leaves(c)),
      rain: L('env', (d, ctx, lp) => { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 7000; f.connect(d); lp.nodes.lp = f.frequency; return recOr(c, 'amb/rain', 0.45, S.rain(c), 0.1)(f, ctx, lp) }),
      cave: L('env', recOr(c, 'amb/cave', 0.5, S.drips(c), 0.35)),
      cavePad: L('sfx', S.cavePad),
    }
    this.stream = L('env', recOr(c, 'amb/stream', 0.55, S.brook(c), 0.35), { positional: true, ref: 5, max: 45 })
    this.surfL = L('env', recOr(c, 'amb/surf', 0.6, S.surf(c), 0.5), { positional: true, ref: 14, max: 140, roll: 0.8 })
    this.falls = [{ at: { x: POOL.x, y: 0, z: POOL.z + 17.6 }, L: L('env', S.falls(c), { positional: true, ref: 7, max: 90 }) }, { at: { x: WATERFALL.x, y: 0, z: WATERFALL.z }, L: L('env', S.falls(c), { positional: true, ref: 7, max: 90 }) }]
    for (const f of this.falls) f.at.y = waterLevel(f.at.x, f.at.z) > -1e5 ? waterLevel(f.at.x, f.at.z) + 2 : 2
    this.fire = L('sfx', recOr(c, 'amb/fire', 0.7, S.fire, 0.5), { positional: true, ref: 2, max: 30 })
    this.crowdL = L('npc', recOr(c, 'amb/crowd', 0.4, null, 0), { positional: true, ref: 8, max: 60 })
    this.ghostL = L('horror', S.ghostHum(c), { positional: true, ref: 3, max: 40 })
    this.car = { eng: L('vehicle', recOr(c, 'amb/engine-car', 0.5, S.motor(c, 12), 1), { positional: true, ref: 4, max: 110 }), road: L('vehicle', S.roadNoise(c), { positional: true, ref: 4, max: 70 }), on: false, gear: 0, shift: 0, rpm: 0 }
    this.heli = L('vehicle', recOr(c, 'amb/rotor', 0.6, S.rotor(c), 1), { positional: true, ref: 10, max: 260, roll: 0.8 })
    this.burner = L('vehicle', S.burner(c), { positional: true, ref: 6, max: 120 })
    this.steam = L('vehicle', S.steamHiss(c), { positional: true, ref: 4, max: 50 }) // a parked train's soft hiss
    this.moto = { eng: L('vehicle', S.thumper(c), { positional: true, ref: 4, max: 140 }), road: L('vehicle', S.roadNoise(c), { positional: true, ref: 3, max: 60 }), starts: 0, shifts: 0, popT: 0, blink: false, stand: true }
    // what is worth having ready before it is first heard
    c.preload(['sfx/cloth', 'sfx/step-gravel-1', 'sfx/step-gravel-2', 'sfx/step-wood-1', 'sfx/step-wood-2', 'sfx/step-water-1', 'sfx/splash', 'sfx/bark-1', 'sfx/bark-2'])
  }

  /** your own footfall (from the controller or the clip-driven body) */
  myStep(power: number) {
    const c = this.g.ctl, p = c.pos
    sound.step(this.surface(p), power, null, 'me')
  }
  /** the partner's footfall, heard from where they are */
  palStep(at: THREE.Vector3, power: number) { sound.step(this.surface(at), power, { x: at.x, y: at.y + 0.05, z: at.z }, 'pal') }
  /** a crowd member's footfall */
  npcStep(x: number, y: number, z: number, power: number) { const at = { x, y, z }; sound.step(this.surface(at), power, at, 'npc') }
  /** something went into the water (a jump, a landing, the car), size 0..1 */
  splash(x: number, z: number, size = 0.6) {
    const at = { x, y: waterLevel(x, z), z }, b = this.core.buf('sfx/splash')
    if (b) this.core.play(b, 'sfx', 0.28 * (0.5 + size), at, { rate: rnd(0.9, 1.1) * (1.15 - size * 0.3), ref: 3, max: 50, prio: 3, verb: 0.4 })
    else sound.fx('sfx', 0.5, 1.2, at, (d, t) => S.splash(this.core, d, t, size), { ref: 3, max: 50, prio: 3 })
  }
  private surface(p: V3) {
    const st = getSettings(), inside = (this.g.inHouse || this.g.boutique.inside) && near(p, this.g.ctl.pos) < 30, cave = !this.g.travel.away && !!this.g.caves.at(p.x, p.z)
    return surfaceAt(p.x, p.z, p.y, { indoor: inside, cave, winter: seasonNow(st.season) === 'winter' && !this.g.travel.away, snowing: st.weather === 'snow' && !this.g.travel.away })
  }

  /* ------------------------------------------------------------------ the frame ------------------------------------------------------------------ */

  update(dt: number) {
    const core = this.core; if (!core.ctx) return
    if (!sound.inWorld) { this.silence(dt); sound.update(dt); return }
    this.t += dt
    const g = this.g, cam = g.camera
    cam.updateMatrixWorld(); const m = cam.matrixWorld.elements
    core.listen(m[12], m[13], m[14], -m[8], -m[9], -m[10], m[4], m[5], m[6])
    if ((this.scT -= dt) <= 0) { this.scT = 0.25; this.scape(0.25) }
    sound.update(dt)
    const sc = this.sc; if (!sc) return
    this.body(dt)
    this.creatures(dt, sc)
    if (!g.travel.away) { this.petsFrame(dt); this.vehicles(dt); this.emitters(dt); this.ghost(dt) }
    else { for (const L of [this.fire, this.ghostL, this.car.eng, this.car.road, this.heli, this.burner, this.steam, this.moto.eng, this.moto.road, ...this.motors.values()]) L.set(0, null, dt) ; for (const f of this.falls) f.L.set(0, f.at, dt) }
    core.npcBg.gain.setTargetAtTime(g.crowd.chatting ? 0.3 : 1, core.now, 0.4) // talking with someone: the chatter around you fades back
  }

  /** where are we and what does it sound like: fills ScapeIn, mixes, and eases every bed toward it */
  private scape(dt: number) {
    const g = this.g, p = g.ctl.pos, st = getSettings(), away = g.travel.away, cam = g.camera.position
    const place = placeAt(p.x, p.z)?.info.key ?? null
    const weather = g.travel.weather ?? g.outer.weather ?? st.weather
    this.findWater(p)
    const w = this.water, wn = cl(1 - (w.d - 1) / 24)
    const inn: ScapeIn = {
      night: g.nightK, dawn: st.sky === 'sunset' || st.sky === 'sunrise' ? 1 : 0,
      rain: cl(sound.rainLevel), storm: weather === 'storm' ? 1 : 0, snow: weather === 'snow' ? 1 : 0, mist: weather === 'mist' ? 1 : 0,
      season: seasonNow(st.season),
      jungle: away ? 0 : jungleK(p.x, p.z),
      forest: place === 'mistwood' ? 0.95 : place === 'alps' ? 0.45 : place ? 0.3 : Math.max(0.3, forestK(p.x, p.z)),
      beach: place === 'isles' ? 0.9 : cl(1 - (near(p, COVE) - COVE.r) / 70),
      village: place === 'city' ? 0.9 : place === 'sakura' ? 0.6 : place === 'alps' ? 0.35 : cl(1 - near(p, VILLAGE) / 70),
      farm: place ? 0 : Math.max(cl(1 - near(p, FARMSTEAD) / 130), cl(1 - near(p, PASTURE) / 60) * 0.4),
      mountain: place === 'peaks' ? 1 : place === 'alps' ? 0.35 : cl(snowK(p.x, p.z, p.y) * 1.6),
      alt: p.y, water: wn, flow: w.flow, pond: away ? 0 : cl(1 - near(p, POND) / 45),
      indoor: g.inHouse || g.boutique.inside ? 1 : 0, cave: away ? 0 : g.caves.k, grotto: !away && g.caves.at(p.x, p.z) === GROTTO,
      under: cam.y < waterLevel(cam.x, cam.z) - 0.05 ? 1 : 0,
      crowd: this.chat.k, flying: g.ctl.flying ? g.ctl.speed : 0, cabin: g.ctl.inCar ? 1 : 0, calm: sound.calmK,
    }
    const sc = this.sc = mixScape(inn); sound.scape = sc
    const core = this.core
    core.filters(sc.under, sc.shut); core.setSpace(sc.space)
    const B = this.beds, tc = 1.6
    B.crickets.set(sc.crickets * 0.8, null, dt, tc); B.insects.set(sc.insects * 0.5, null, dt, tc)
    B.jungleDay.set(sc.jungleDay * 0.8, null, dt, tc); B.jungleNight.set(sc.jungleNight * 0.8, null, dt, tc)
    B.frogs.set(sc.frogs * 0.5, null, dt, tc)
    B.wind.set(sc.wind * 0.9, null, dt, 1.2); B.wind.param('f', sc.windF, 1); B.wind.param('rate', 0.85 + sc.wind * 0.3, 2)
    B.leaves.set(sc.leaves * 0.06, null, dt, tc)
    B.rain.set(sc.rain, null, dt, 1.2); B.rain.param('lp', sc.rainLP, 0.6)
    B.cave.set(sc.cave * 0.9, null, dt, 1); B.cavePad.set(sc.cavePad * 0.55, null, dt, 2)
    this.stream.set(sc.stream * 0.9, w.d < 40 ? w : null, dt, 0.8); this.stream.param('flow', 0.02 + w.flow * 0.05, 1)
    // the sea: at the shore point nearest to you (the water search finds it), or straight ahead of the coast when it is out of reach
    this.surfL.set(sc.surf, w.d < 60 && sc.surf > 0.01 ? w : { x: p.x, y: p.y, z: p.z }, dt, 1.2)
    this.crowdL.set(sc.crowd * 0.8, this.chat.k > 0.01 ? this.chat : null, dt, 1.5)
    this.chat.k = Math.max(0, this.chat.k - dt * 0.05)
  }
  /** the nearest open water: rings of samples round you, the closest wet one wins (gives the river a direction, not just a distance) */
  private findWater(p: THREE.Vector3) {
    const w = this.water
    if (waterDepth(p.x, p.z) > 0.05) { w.x = p.x; w.z = p.z; w.d = 0 }
    else {
      w.d = 99
      outer: for (const r of [2.5, 5, 9, 15, 23, 34, 50]) {
        for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2 + r, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r; if (waterDepth(x, z) > 0.05) { w.x = x; w.z = z; w.d = r; break outer } }
      }
    }
    w.y = w.d < 99 ? waterLevel(w.x, w.z) + 0.3 : p.y; w.flow = w.d < 99 && !this.g.travel.away && riverAt(w.x, w.z) ? 1 : 0
  }

  /* ------------------------------------------------------------------ the body ------------------------------------------------------------------ */

  private body(dt: number) {
    const g = this.g, c = g.ctl, p = c.pos
    // sitting, lying, standing up: the rustle of clothes (and the bench or ground under you)
    const po = c.posture
    if (po !== this.posture) { if (this.posture) this.cloth(null, po === 'stand' ? 0.7 : 1, po === 'lie' ? 0.55 : 0.38); this.posture = po }
    // a jump: a breath of air; the landing: weight on the surface
    if (c.air !== this.air) {
      if (c.air && !c.flying) sound.fx('life', 0.06, 0.4, null, (d, t) => S.whoosh(this.core, d, t, 1, 0.28))
      if (!c.air && this.air && !c.swimming && waterDepth(p.x, p.z) < 0.3) { sound.step(this.surface(p), 1, null, 'me'); sound.fx('life', 0.3, 0.2, null, (d, t) => S.thud(this.core, d, t, 1)) }
      this.air = c.air
    }
    // wings: a big beat on take-off, a soft one on landing
    if (c.flyPhase !== this.fly) { if (c.flyPhase === 'air' && this.fly === 'takeoff') sound.fx('life', 0.2, 0.6, null, (d, t) => S.whoosh(this.core, d, t, 1, 0.55, 250, 900)); if (c.flyPhase === 'none' && this.fly === 'landing') sound.fx('life', 0.1, 0.5, null, (d, t) => S.whoosh(this.core, d, t, 1, 0.4, 300, 700)); this.fly = c.flyPhase }
    // swimming: a slosh with each arm stroke; under water, breaths of bubbles
    const half = Math.floor(c.swimCycle * 2)
    if (c.swimming && c.speed > 0.35 && half !== this.stroke && c.dive < 0.4) sound.fx('life', 0.09 + 0.04 * Math.min(1, c.speed / 1.4), 0.5, null, (d, t) => S.stroke(this.core, d, t, 1))
    this.stroke = half
    if (c.dive > 0.4 && (this.bubT -= dt) <= 0) { this.bubT = rnd(1.4, 3.2); sound.fx('life', 0.05, 0.8, null, (d, t) => S.bubbles(this.core, d, t, 1)) }
    // a hug, a kiss, a slow dance: the soft sound of holding someone
    if (c.emoteSeq !== this.emoteSeq) { const n = c.emote?.n; if (this.emoteSeq >= 0 && (n === 'hug' || n === 'smooch' || n === 'sway' || n === 'kiss')) this.cloth(null, 0.7, 0.6); this.emoteSeq = c.emoteSeq }
    // the partner sits, lies or stands up near you
    const r = g.mp?.remote
    if (r && r.live && r.here) { const pp = r.posture ?? ''; if (pp !== this.palPosture) { if (this.palPosture && near(r.pos, p) < 15) this.cloth({ x: r.pos.x, y: r.pos.y + 0.6, z: r.pos.z }, 0.9, 0.4); this.palPosture = pp } }
    // the cottage door: a creak as it swings open, a soft thud when it shuts
    if (!g.travel.away) {
      const ck = g.cottage, open = ck.doorOpen > 0.5
      if (open !== this.door.open && (open ? ck.doorOpen > 0.15 : ck.doorOpen < 0.06)) {
        this.door.open = open; const at = { x: ck.doorPos.x, y: ck.doorPos.y + 1.1, z: ck.doorPos.z }, b = this.core.buf(open ? 'sfx/door-open' : 'sfx/door-close')
        if (b) this.core.play(b, 'sfx', 0.35, at, { ref: 2.5, max: 30, prio: 2, verb: 0.6 }); else sound.fx('sfx', open ? 0.05 : 0.25, 1, at, (d, t) => S.door(this.core, d, t, open), { ref: 2.5, max: 30, prio: 2, verb: 0.6 })
      }
    }
  }

  /** clothes moving (sitting, lying, standing up, an embrace): the recording, pitched a little each time, or noise */
  private cloth(at: V3 | null, vol: number, len: number) {
    const b = this.core.buf('sfx/cloth'), o = { ref: 2, max: 15, prio: at ? 2 : 4, verb: 0.4 }
    if (b) this.core.play(b, 'life', 0.22 * vol, at, { ...o, rate: rnd(0.85, 1.15) * (len > 0.5 ? 0.85 : 1) })
    else sound.fx('life', 0.15 * vol, len + 0.2, at, (d, t) => S.rustle(this.core, d, t, 1, len), o)
  }

  /* ------------------------------------------------------------------ creatures ------------------------------------------------------------------ */

  private creatures(dt: number, sc: ScapeOut) {
    const r = sc.rates, p = this.g.ctl.pos, roll = (perMin: number) => Math.random() < (perMin / 60) * dt
    if (roll(r.song)) { const a = this.inTree(p, 10, 38); sound.bird(a, pickSong(seasonNow(getSettings().season)), rnd(0.25, 0.45)) }
    if (roll(r.owl)) { const a = this.inTree(p, 18, 55); this.rec('sfx/owl', 1, a, 0.5, () => sound.bird(a, 'owl', 0.4), { ref: 6, max: 90 }) }
    if (roll(r.woodpecker)) { const a = this.inTree(p, 18, 45); this.rec('sfx/woodpecker', 1, a, 0.4, () => sound.bird(a, 'woodpecker', 0.35), { ref: 5, max: 70 }) }
    if (roll(r.cuckoo)) sound.bird(this.inTree(p, 30, 70), 'cuckoo', 0.35)
    if (roll(r.crow)) sound.bird(this.ring(p, 35, 70, 8, 20), 'crow', 0.35)
    if (roll(r.gull)) { const a = this.ring(p, 14, 45, 10, 26); this.rec('sfx/gull', 2, a, 0.5, () => sound.bird(a, 'gull', 0.4), { ref: 6, max: 90 }) }
    if (roll(r.jungle)) { const k = pickJungle(this.g.nightK), a = this.ring(p, k === 'whoop' ? 40 : 14, k === 'whoop' ? 85 : 45, 5, 16); sound.bird(a, k, k === 'whoop' ? 0.35 : 0.4) }
    if (roll(r.frog) && this.water.d < 30) { const w = this.water, a = { x: w.x + rnd(-4, 4), y: w.y, z: w.z + rnd(-4, 4) }; this.rec('sfx/frog', 2, a, 0.45, () => sound.fx('life', 0.4, 0.5, a, (d, t) => S.frog(this.core, d, t, 1), { ref: 2, max: 35 }), { ref: 2, max: 35, rate: rnd(0.85, 1.2) }) }
    if (roll(r.dog)) { const a = this.ring(VILLAGE, 6, 30, 0.5, 0.6, true); this.bark(a, rnd(0.3, 0.7), rnd(0.25, 0.4)) }
    if (roll(r.cow)) { const a = { x: FARMSTEAD.x + rnd(-35, 35), y: p.y, z: FARMSTEAD.z + rnd(-35, 35) }; this.rec('sfx/cow', 1, a, 0.6, () => sound.fx('life', 0.35, 1.6, a, (d, t) => moo(this.core, d, t), { ref: 8, max: 120 }), { ref: 8, max: 120, rate: rnd(0.9, 1.08) }) }
    if (roll(r.duck)) { const a = { x: POND.x + rnd(-8, 8), y: waterLevel(POND.x, POND.z) + 0.2, z: POND.z + rnd(-8, 8) }; this.rec('sfx/duck', 1, a, 0.4, () => sound.bird(a, 'duck', 0.35), { ref: 3, max: 50 }) }
  }
  /** a recording one-shot (one of n variants) if it exists, else the fallback */
  private rec(name: string, n: number, at: V3, vol: number, fallback: () => void, o: { ref?: number; max?: number; rate?: number } = {}) {
    const b = n > 1 ? this.core.pick(name, n) : this.core.buf(name)
    if (b) this.core.play(b, 'life', vol, at, { rate: o.rate ?? rnd(0.93, 1.07), ref: o.ref ?? 4, max: o.max ?? 60, prio: 0, verb: 0.5 })
    else if (b === null) fallback()
  }
  private bark(at: V3, vol: number, size: number, kind: 'bark' | 'yip' = 'bark') {
    const b = this.core.pick('sfx/bark', 3)
    if (b && kind === 'bark') this.core.play(b, 'life', vol, at, { rate: rnd(1.05, 1.25) - size * 0.3, ref: 3, max: 70, prio: 1, verb: 0.5 })
    else if (b !== undefined) sound.fx('life', vol, 0.3, at, (d, t) => S.dog(this.core, d, t, kind, 1, size), { ref: 3, max: 70, prio: 1, verb: 0.5 })
  }
  /** a spot up in a tree canopy round you (or in the air at tree height when no tree is close) */
  private inTree(p: V3, r0: number, r1: number): V3 {
    const cs = this.canopies
    if (cs.length && !this.g.travel.away) for (let k = 0; k < 10; k++) { const c = cs[Math.floor(Math.random() * cs.length)], d = near(p, c); if (d > r0 && d < r1) return { x: c.x + rnd(-1, 1), y: c.y + rnd(-0.5, 1), z: c.z + rnd(-1, 1) } }
    return this.ring(p, r0, r1, 4, 9)
  }
  private ring(p: { x: number; y?: number; z: number }, r0: number, r1: number, h0: number, h1: number, ground = false): V3 {
    const a = Math.random() * Math.PI * 2, r = rnd(r0, r1), x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r
    return { x, y: (ground ? Math.max(waterLevel(x, z), this.g.ctl.pos.y) : (p.y ?? this.g.ctl.pos.y)) + rnd(h0, h1), z }
  }

  /* ------------------------------------------------------------------ pets ------------------------------------------------------------------ */

  private petsFrame(dt: number) {
    for (const pet of [this.g.paapie, this.g.clover]) {
      if (!pet) continue
      const goat = pet.kind.key === 'q'
      let s = this.pets.get(pet)
      if (!s) { s = { act: pet.act, pant: new Loop(this.core, 'life', recOr(this.core, 'sfx/pant', 0.5, S.pant(this.core), 0.05), { positional: true, ref: 1.5, max: 14 }), sleep: new Loop(this.core, 'life', S.sleepy(this.core), { positional: true, ref: 1.2, max: 10 }), step: 0, bell: 0, baaT: rnd(20, 40) }; this.pets.set(pet, s) }
      const at = { x: pet.pos.x, y: pet.pos.y + (goat ? 0.7 : 0.45), z: pet.pos.z }
      // a new activity says something: alert, greeting, play, being petted, bringing the ball back
      if (pet.act !== s.act) {
        const a = pet.act; s.act = a
        if (goat) { if (a === ACT.ALERT || a === ACT.GREET || a === ACT.PET) sound.baa(at, a === ACT.PET ? 1.7 : 1.5) }
        else if (a === ACT.ALERT) this.bark(at, 0.35, 0.25)
        else if (a === ACT.GREET) { this.bark(at, 0.4, 0.2, 'yip'); sound.fx('life', 0.4, 0.4, at, (d, t) => S.dog(this.core, d, t + 0.22, 'yip', 1, 0.2), { ref: 3, max: 40, prio: 2 }) }
        else if (a === ACT.PLAY || a === ACT.DROP) this.bark(at, 0.45, 0.25)
        else if (a === ACT.PET) { const b = this.core.buf('sfx/whine'); if (b) this.core.play(b, 'life', 0.3, at, { rate: rnd(1, 1.15), ref: 2, max: 25, prio: 2 }); else sound.fx('life', 0.35, 0.8, at, (d, t) => S.dog(this.core, d, t, 'whine', 1), { ref: 2, max: 25, prio: 2 }) }
      }
      if (goat && (s.baaT -= dt) <= 0) { s.baaT = rnd(25, 60); if (pet.act !== ACT.SLEEP && near(at, this.g.ctl.pos) < 30) sound.baa(at, 1.45) }
      s.pant.set(!goat && pet.panting ? 0.5 : 0, at, dt, 0.3); s.pant.param('pace', 2.6 + Math.min(2, pet.moveSpeed) * 0.5, 0.5)
      s.sleep.set(pet.act === ACT.SLEEP ? 0.08 : 0, at, dt, 1.5)
      // paws on the ground when it runs, and the goat's little collar bell
      const sp = pet.moveSpeed
      if (sp > 2.2 && (s.step -= dt * sp * 2.2) <= 0) { s.step = 1; sound.fx('life', 0.05, 0.12, at, (d, t) => S.foot(this.core, d, t, 'grass', 0.2), { ref: 1.5, max: 14 }) }
      if (goat && sp > 0.3 && (s.bell -= dt * (1 + sp * 1.5)) <= 0) { s.bell = rnd(0.5, 1.1); sound.fx('life', 0.03, 0.6, at, (d, t) => ding(this.core, d, t), { ref: 1.5, max: 18 }) }
    }
  }

  /* ------------------------------------------------------------------ vehicles ------------------------------------------------------------------ */

  /** the Classic 350: the thump of the single, its start, gear changes, pops on the overrun, tyres on each surface, wind, the relay, the stand */
  private motoFrame(dt: number) {
    const g = this.g, m = g.outer.moto, M = this.moto, at = { x: m.x, y: m.y + 0.45, z: m.z }, mine = g.outer.me?.v === m
    if (m.starts !== M.starts) { M.starts = m.starts; sound.fx('vehicle', 0.3, 1.4, at, (d, t) => S.enfieldStart(this.core, d, t, 1), { ref: 4, max: 70, prio: 3 }) }
    if (m.shifts !== M.shifts) { M.shifts = m.shifts; if (m.running) sound.fx('vehicle', 0.12, 0.1, at, (d, t) => S.clunk(this.core, d, t, 1), { ref: 2.5, max: 30 }) }
    const rpm = m.rpm, run = m.running, k = cl((rpm - 1300) / 1900), x = k * k * (3 - 2 * k)
    if (M.eng.set(run ? 0.3 + 0.35 * m.thr + 0.15 * Math.min(1, rpm / 5000) : 0, at, dt, run ? 0.08 : 0.35)) {
      M.eng.param('rLo', Math.max(0.3, rpm / 900), 0.03); M.eng.param('rHi', Math.max(0.3, rpm / 3000), 0.03)
      M.eng.param('gLo', 1 - x * 0.85, 0.05); M.eng.param('gHi', x, 0.05)
      M.eng.param('cut', (380 + rpm * 0.2 + m.thr * 1700) * (m.thr < 0.05 && rpm > 2200 ? 0.7 : 1), 0.06) // shut, the note goes soft and burbly
      M.eng.param('intake', m.thr * Math.min(1, rpm / 5000) * 0.18, 0.08); M.eng.param('inF', 400 + rpm * 0.18, 0.1)
    }
    // closing the throttle from high revs: now and then a pop in the silencer
    if (run && m.thr < 0.05 && rpm > 2400 && m.v > 4 && (M.popT -= dt) <= 0) { M.popT = 0.12 + Math.random() * 0.5; if (Math.random() < 0.55) sound.fx('vehicle', 0.06 + 0.16 * Math.random(), 0.08, at, (d, t) => S.pop(this.core, d, t, 1), { ref: 3, max: 50 }) }
    // tyres: a hum on asphalt, crunch on gravel, swish through grass, wet hiss in water; the wind grows with speed
    const sp = Math.abs(m.v)
    if (M.road.set(sp > 0.4 ? 1 : 0, at, dt, 0.2)) {
      const sf = m.surf, [lv, f] = sf === 'stone' ? [0.16, 320 + sp * 14] : sf === 'gravel' ? [0.45, 2100] : sf === 'grass' || sf === 'leaf' ? [0.3, 1300] : sf === 'sand' ? [0.35, 1700] : sf === 'snow' ? [0.3, 2500] : sf === 'wood' ? [0.32, 700] : sf === 'mud' ? [0.3, 450] : [0.4, 900]
      M.road.param('road', Math.min(1, sp / 22) * lv, 0.15); M.road.param('roadF', f, 0.2)
      M.road.param('wind', (sp / 30) ** 2 * (mine ? 0.45 : 0.15), 0.2); M.road.param('squeal', m.skid * 0.1, 0.05)
    }
    // the indicator relay, for the rider; the stand clanks down when it is parked
    const b = m.blinkOn; if (mine && m.ind && b !== M.blink) sound.fx('vehicle', 0.05, 0.03, at, (d, t) => S.relay(this.core, d, t, 1, b), { ref: 1.5, max: 10 }); M.blink = b
    const down = m.standK > 0.9; if (down && !M.stand && near(this.core.ear, at) < 30) sound.fx('vehicle', 0.12, 0.15, { x: m.x, y: m.y + 0.2, z: m.z }, (d, t) => S.clank(this.core, d, t, 1), { ref: 2, max: 25 }); M.stand = down
  }

  private vehicles(dt: number) {
    const g = this.g, car = g.car, r = g.mp?.remote
    // the car: starter, a smooth V12 that climbs through seven gears, road and wind noise, a squeal when the tyres slide
    const on = g.driving || (r?.carSeat === 1)
    const at = { x: car.x, y: height(car.x, car.z) + 0.6, z: car.z }
    const C = this.car
    if (on && !C.on) sound.fx('vehicle', 0.25, 1, at, (d, t) => S.starter(this.core, d, t, 1), { ref: 4, max: 60, prio: 3 })
    C.on = on
    const sp = car.speed, gears = [0, 4.5, 9, 14, 20, 27, 35, 99], gi = Math.max(0, gears.findIndex((v, i) => sp >= v && sp < gears[i + 1]))
    if (gi > C.gear && gi > 1) C.shift = 0.22
    C.gear = gi; C.shift = Math.max(0, C.shift - dt)
    const within = cl((sp - gears[gi]) / (gears[gi + 1] - gears[gi])), load = cl(car.load)
    const rpmT = on ? (sp < 0.4 ? 0.12 + load * 0.25 : 0.2 + within * 0.5 + load * 0.12) - (C.shift > 0 ? 0.18 : 0) : 0
    C.rpm += (rpmT - C.rpm) * (1 - Math.exp(-dt * (on ? 6 : 1.5)))
    const rpmHz = (650 + C.rpm * 5000) / 60, inCar = g.ctl.inCar
    if (C.eng.set(on || C.rpm > 0.03 ? (0.32 + load * 0.4) * (on ? 1 : C.rpm * 8) : 0, at, dt, 0.12)) {
      C.eng.param('f', rpmHz * 3, 0.05); C.eng.param('f2', rpmHz * 1.5, 0.05); C.eng.param('cut', (300 + load * 900 + C.rpm * 1400) * (inCar ? 0.6 : 1) * (C.shift > 0 ? 0.6 : 1), 0.06)
      C.eng.param('rate', 0.55 + C.rpm * 1.4, 0.05)
    }
    const offroad = sp > 0.5 && surfaceAt(car.x, car.z, at.y) === 'grass'
    if (C.road.set(sp > 0.5 ? 1 : 0, at, dt, 0.2)) {
      C.road.param('road', Math.min(1, sp / 30) * (offroad ? 0.5 : 0.28) * (inCar ? 0.5 : 1), 0.15); C.road.param('roadF', offroad ? 1600 : 380 + sp * 22, 0.2)
      C.road.param('wind', (sp / 36) ** 2 * (inCar ? 0.1 : 0.4), 0.2); C.road.param('squeal', car.skid * 0.12, 0.05)
    }
    // the tandem: tyres hiss, and the freewheel ticks while it coasts
    const b = g.bike, bs = b.speed
    if (bs > 1 && bs <= this.bike.last + 0.01 && near(this.core.ear, b) < 25) {
      const now = this.core.now; if (this.bike.next < now) this.bike.next = now
      while (this.bike.next < now + 0.1) { const t0 = this.bike.next - now; sound.fx('vehicle', 0.08, 0.05, { x: b.x, y: height(b.x, b.z) + 0.4, z: b.z }, (d, t) => S.tick(this.core, d, t, 1), { ref: 2, max: 25, delay: t0 }); this.bike.next += 1 / (bs * 4) }
    }
    this.bike.last = bs
    // the outer ring's vehicles: each its own engine where it stands
    const o = g.outer; if (!o) return
    const heli = o.heli.engine()
    if (this.heli.set(heli.vol, o.heli.group.position, dt, 0.2)) { this.heli.param('blade', 6 + heli.rate * 14, 0.3); this.heli.param('rate', 0.75 + heli.rate * 0.4, 0.3); this.heli.param('lo', 180 + heli.rate * 420, 0.3); this.heli.param('whine', 500 + heli.rate * 900, 0.4); this.heli.param('wg', 0.05 * heli.rate, 0.4); this.heli.param('hum', 30 + heli.rate * 15, 0.4) }
    const kinds: [Vehicle, number, number][] = [[o.jeep, 4, 0.13], [o.tractor, 2, 0.16], [o.motorboat, 3, 0.11]]
    for (const [v, cyl, lvl] of kinds) {
      let L = this.motors.get(v); if (!L) { L = new Loop(this.core, 'vehicle', S.motor(this.core, cyl), { positional: true, ref: 4, max: 120 }); this.motors.set(v, L) }
      const e = v.engine(), f = cyl <= 2 ? 11 + e.rate * 18 : cyl === 3 ? 40 + e.rate * 95 : 22 + e.rate * 60
      if (L.set(e.vol * lvl * (0.6 + 0.4 * e.rate), v.group.position, dt, 0.15)) { L.param('f', f, 0.08); L.param('f2', f * 0.5, 0.08); L.param('cut', (cyl <= 2 ? 260 : 500) + e.rate * (cyl === 3 ? 1400 : 700), 0.1) }
    }
    this.motoFrame(dt)
    const bal = o.balloon; this.burner.set(bal.burner * 0.22, { x: bal.group.position.x, y: bal.group.position.y + 6, z: bal.group.position.z }, dt, 0.12)
    // the train: chuffs in time with the wheels, clacks over the rail joints, a soft hiss at a station
    const tr = o.train, ts = tr.speed, loco = tr.locoAt(this.train.at)
    const dl = near(this.core.ear, loco)
    this.steam.set(ts < 0.5 && dl < 50 ? 0.04 : 0, loco, dt, 0.8)
    if (ts > 0.3 && dl < 150) {
      const now = this.core.now; if (this.train.next < now) this.train.next = now
      const gap = Math.max(0.11, 1 / (ts * 0.9))
      while (this.train.next < now + 0.12) { const t0 = this.train.next - now, k = cl(ts / 12); sound.fx('vehicle', 0.3 * (0.5 + k * 0.5), 0.25, loco, (d, t) => S.chuff(this.core, d, t, 1, k), { ref: 6, max: 150, prio: 2, delay: t0 }); this.train.next += gap }
      this.train.dist += ts * dt
      if (this.train.dist > 12) { this.train.dist = 0; for (const dd of [0, 0.14]) sound.fx('vehicle', 0.12, 0.1, loco, (d, t) => S.clack(this.core, d, t, 1), { ref: 4, max: 60, delay: dd }) }
    }
  }

  /* ------------------------------------------------------------------ places ------------------------------------------------------------------ */

  private emitters(dt: number) {
    const g = this.g
    for (const f of this.falls) f.L.set(0.3, f.at, dt, 0.6)
    const fa = g.cottage.fireAt
    this.fire.set(g.cottage.fireLit ? (g.inHouse ? 0.7 : 0.35) : 0, fa, dt, 0.6)
  }
  private ghost(dt: number) {
    const gh = this.g.ghost, k = gh.visible ? Math.max(0, 1 - gh.pos.distanceTo(this.g.ctl.pos) / 32) : 0
    this.ghostL.set(k * 0.12, { x: gh.pos.x, y: gh.pos.y + 1.4, z: gh.pos.z }, dt, 0.5)
  }

  /* ------------------------------------------------------------------ people ------------------------------------------------------------------ */

  /** the crowd speaks (crowd.ts calls this): talk in a group, a laugh, a greeting, an answer to you, a walker's dog */
  npc(kind: 'talk' | 'laugh' | 'greet' | 'reply' | 'bark', x: number, y: number, z: number, id: number, len = 2) {
    const at = { x, y, z }, d = this.core.dist(at), now = this.core.now
    if (kind === 'bark') { if (d < 45) this.bark(at, 0.3, 0.35); return }
    const focus = kind === 'reply' || kind === 'greet'
    if (!focus) { // the background: a few voices at a time, the nearest ones
      this.npcEnd = this.npcEnd.filter((e) => e > now)
      if (this.npcEnd.length >= (this.core.mobile ? 2 : 3) || d > 26) { if (d < 45) this.bumpChat(at); return }
      this.bumpChat(at)
    }
    const P = PEOPLE[id]?.look, f0 = voiceF0(id, P?.sex ?? 'f', P?.age ?? 1), rate = P?.age === 2 ? 4.2 : P?.age === 0 ? 5.6 : 5
    const o = { ref: focus ? 1.6 : 2.2, max: focus ? 20 : 26, prio: focus ? 3 : 1, bg: !focus, verb: 0.5 }
    if (kind === 'laugh') {
      const b = this.core.pick('sfx/laugh', 2)
      if (b) this.core.play(b, 'npc', 0.3, at, { ...o, rate: f0 / (P?.sex === 'm' ? 125 : 210) }); else if (b === null) sound.fx('npc', 0.3, 1, at, (dd, t) => S.laugh(this.core, dd, t, f0, 1), o)
      this.npcEnd.push(now + 1); return
    }
    const dur = kind === 'greet' ? rnd(0.7, 1.1) : kind === 'reply' ? rnd(1.2, 2.4) : Math.min(5, len)
    if (sound.fx('npc', focus ? 0.32 : 0.26, dur + 0.5, at, (dd, t) => S.babble(this.core, dd, t, dur, f0, 1, rate), o)) this.npcEnd.push(now + dur)
  }
  private bumpChat(at: V3) { const c = this.chat, k = c.k > 0.01 ? 0.3 : 1; c.x += (at.x - c.x) * k; c.y += (at.y - c.y) * k; c.z += (at.z - c.z) * k; c.k = Math.min(1, c.k + 0.2) }

  /** the home screen: every world sound fades out (the loops free themselves after a few quiet seconds) */
  private silence(dt: number) { for (const L of this.loops()) L.set(0, null, dt, 0.8) }
  private loops() { return [...Object.values(this.beds), this.stream, this.surfL, this.fire, this.crowdL, this.ghostL, this.car.eng, this.car.road, this.heli, this.burner, this.steam, this.moto.eng, this.moto.road, ...this.motors.values(), ...this.falls.map((f) => f.L), ...[...this.pets.values()].flatMap((s) => [s.pant, s.sleep])] }

  dispose() { for (const L of this.loops()) L.kill() }

}

/** a speaking pitch per person: the same every time you meet them */
function voiceF0(id: number, sex: 'm' | 'f', age: number) { const h = Math.sin(id * 91.7) * 0.5 + 0.5; return (sex === 'm' ? 102 + h * 30 : 188 + h * 40) * (age === 0 ? 1.08 : age === 2 ? 0.93 : 1) }
const SONG: Record<string, S.Bird[]> = { spring: ['robin', 'warbler', 'chickadee', 'finch', 'wren', 'robin', 'dove'], summer: ['robin', 'warbler', 'finch', 'dove', 'chickadee', 'wren'], autumn: ['robin', 'chickadee', 'dove', 'wren'], winter: ['chickadee', 'robin'] }
function pickSong(season: string): S.Bird { const a = SONG[season] ?? SONG.summer; return a[Math.floor(Math.random() * a.length)] }
function pickJungle(night: number): S.Bird { const a: S.Bird[] = night > 0.5 ? ['whoop', 'owl', 'toucan'] : ['tropical', 'tropical', 'toucan', 'parrot', 'whoop', 'warbler']; return a[Math.floor(Math.random() * a.length)] }
/** a cow's low moo (when the recording is missing) */
function moo(core: Core, dst: AudioNode, t: number) {
  const c = core.ctx!, o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(105, t); o.frequency.linearRampToValueAtTime(135, t + 0.5); o.frequency.linearRampToValueAtTime(95, t + 1.4)
  const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 3; f.frequency.setValueAtTime(400, t); f.frequency.linearRampToValueAtTime(800, t + 0.6); f.frequency.linearRampToValueAtTime(350, t + 1.4)
  const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(1, t + 0.2); g.gain.setValueAtTime(1, t + 1.1); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.5)
  o.connect(f); f.connect(g); g.connect(dst); o.start(t); o.stop(t + 1.55)
}
/** the goat's collar bell */
function ding(core: Core, dst: AudioNode, t: number) {
  const c = core.ctx!
  for (const [f, v] of [[2900, 1], [4650, 0.4], [7100, 0.15]] as const) { const o = c.createOscillator(); o.frequency.value = f * rnd(0.99, 1.01); const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5); o.connect(g); g.connect(dst); o.start(t); o.stop(t + 0.55) }
}
