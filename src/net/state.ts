// The wire format between the two partners, and the checks every incoming message passes.
// Pure (no Supabase, no DOM), so it is shared by the real channel, the dev loopback and the tests.
import { WEAR_RE } from '../character/real/catalog'
import type { Look, Role } from '../character/rig'
import { isCharId, type CharId } from '../character/charIds'
import type { FarmMsg } from '../farm/state'

export type Presence = 'connecting' | 'online' | 'reconnecting' | 'offline'
export interface NetState { x: number; y: number; z: number; yaw: number; sp: number; run: number; po: 'stand' | 'crouch' | 'sit' | 'lie' | 'perch'; em: string | null; ed: number; ei: number; br: number; sg: number; sa: number; sv: number; bt: number; bp: number; bv: number; bd: number
  /** Paapie, sent only by whichever screen runs it, and only when it changed: present, x, z, yaw, activity, following */
  pt?: number; px?: number; pz?: number; py?: number; pa?: number; pf?: number
  /** Clover the goat, the same fields as Paapie's */
  qt?: number; qx?: number; qz?: number; qy?: number; qa?: number; qf?: number
  /** the hollow's night ghost, from the screen that runs it: state (0 hidden, 1 wander, 2 chase, 3 boo), x, z, the slot it is after */
  gs?: number; gx?: number; gz?: number; gt?: number
  /** Nightfall (only while in a run, `hs: 0` once after leaving): seed, difficulty, objective bits, supplies taken, my condition (1 light, 2 hiding, 4 hurt, 8 frozen, 16 in the jeep, 32 safe at the exit), ending */
  hs?: number; hd?: number; hm?: number; hi?: number; hp?: number; he?: number
  /** flying (1) or on the ground (0); the altitude rides in `y`, so older builds simply see a body in the air */
  fl?: number
  /** the sender's own clock (ms, wraps at 1e7): the partner places snapshots on this timeline, so network jitter does not become speed jitter */
  tm?: number
  /** which body they play (bf, gf, cb, cg); absent = the one their role starts with */
  cid?: CharId
  /** a Red body's look (hair, colour, outfit, shoes, accessories), packed by encodeLook; absent for other bodies */
  rl?: number
  /** a Red body's outfit (catalog.ts encodeWear: item and colourway per slot); absent for other bodies and older builds */
  rw?: string
  /** the boat's sideways offset from the middle of the river (A/D steering) */
  bl?: number
  /** the car: which seat I am in (0 none, 1 driver, 2 passenger), and, only from whoever runs the car, where it is (x, z, heading, speed, steering, brake) */
  ct?: number; cx?: number; cz?: number; cw?: number; cv?: number; cs?: number; cb?: number
  /** the tandem: which seat I am in (0 none, 1 front, 2 back), and, only from whoever rides in front last, where it is */
  yt?: number; yx?: number; yz?: number; yw?: number; yv?: number; ys?: number
  /** Heart Peak (retired, ignored): kept so older saved states still pass */
  kb?: number; ke?: number
  /** sky (SKY_KINDS index), weather (WEATHERS index), day cycle on, and the sky change counter: the higher counter wins */
  sk?: number; wx?: number; cy?: number; sn?: number; ss?: number
  /** today's treasure hunt: (day % 1000) * 8 + stage, the higher stage wins (hunt.ts) */
  ht?: number
  /** when it was saved (seconds since 1970): set by the server or the dummy backend, so the newer of two saved states wins */
  at?: number
  /** Lumen Ridge: what I am doing on the mountain (0 none, 1 climb, 2 rope, 3 holding the rope, 4 giving a boost, 5 pull-up), how far along the wall or rope, offering a hand,
   *  chapters finished (0..6) and whether the wall's rope is down */
  am?: number; aq?: number; hh?: number; dg?: number; ac?: number; rd?: number; jc?: number
  /** my end of the chain is locked (1) */
  ch?: number
  /** the destination I am in (src/three/realms; 0 or absent = the home meadow) */
  rg?: number
  /** any other vehicle (src/three/vehicles: 1 helicopter, 2 jeep, 3 tractor, 4 motorboat, 5 motorcycle, 8 train, 9 balloon): the one I sit in and my seat (1..8),
   *  and, from whoever drove one last, which one the pose describes and the pose itself (x, y, z, heading, speed, pitch, roll, spare channel) */
  vk?: number; vs?: number; vq?: number; vx?: number; vy?: number; vz?: number; vw?: number; vv?: number; vp?: number; vr?: number; va?: number
  /** that vehicle's extra state, when it has one (the motorcycle: paint, finish, lights, indicators, engine, brake light as bits; 0..1023) */
  vm?: number }
export interface Member { userId: string; display: string; role: Role | null; appearance: Look | null; status: Presence; state: NetState | null }
/** username is null until a Google player has chosen one; the dummy backend and old accounts always have it */
export interface Me { user: { id: string; name: string; display: string; username?: string | null; avatar?: string | null; /** the body they last chose, kept with the account (real backend) */ cid?: CharId | null; /** the boutique: owned clothes, outfits, petals spent (auth metadata, cleaned by shop.ts) */ wd?: unknown }; world: { id: string; code: string; members: Member[]; myRole: Role | null } | null }

export interface Welcome { t: 'welcome'; me: Member; partner: Member | null; code: string }
export type ServerMsg =
  | Welcome
  | { t: 'presence'; status: Presence; state: NetState | null }
  | { t: 'partner'; partner: Member }
  | { t: 's'; s: NetState }
  | { t: 'e'; n: string; d: { x?: number; z?: number } }
  /** the dairy (src/farm/hub.ts): a snapshot, an action for the screen that runs the farm, or its answer; cleaned by cleanFarmMsg */
  | { t: 'f'; f: FarmMsg }

/* ---------------- shapes ---------------- */
const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null)
const POST = ['stand', 'crouch', 'sit', 'lie', 'perch']
const EMOTES = ['wave', 'giggle', 'gaze', 'look', 'reach', 'doze', 'hug', 'kiss', 'offer', 'whistle', 'throw', 'dance', 'smooch', 'sway']
export const EVENTS = ['wave', 'heart', 'hug', 'breathe', 'sunset', 'push', 'kiss', 'flower', 'picnic', 'stars', 'fetch', 'pet', 'whistle', 'throw', 'ball', 'horn', 'boost', 'rope', 'photo', 'snooze', 'smooch', 'bell', 'drag', 'chain', 'coffee', 'weather', 'campfire', 'fireout', 'slowdance', 'letgo',
  // Nightfall (append only)
  'hstart', 'hquit', 'hdoor', 'hfire', 'hlever', 'hflare', 'hdecoy', 'hend', 'hping', 'htree', 'hslam', 'hfake', 'hforce',
  // destinations (append only): `ruse` = a realm spot used (x spot index, z realm id)
  'ruse',
  // home (append only): `cook` = started a dish (x index in DISHES)
  'cook',
  // caves (append only): `cave` = took the passage holding hands or chained (x index in CAVES)
  'cave',
  // shared journal (append only): `jnote` = I wrote or took out a page (no text: the partner fetches)
  'jnote',
  // vehicles (append only): `rotor` = the helicopter's engine started (x 1) or stopped (x 0); `toot` = the train whistle, `burner` = the balloon's burner
  'rotor', 'toot', 'burner', 'telescope',
  // characters (append only): `dress` = I chose a body for you (x index in CHAR_IDS); an older build ignores it
  'dress',
  // the crowd (append only): `npc` = I started (z 1) or ended (z 0) a conversation with person x (index in npc/people.ts PEOPLE)
  'npc']

/** Anything arriving from the other browser is clamped and whitelisted before it touches the scene. */
export function cleanState(s: unknown): NetState | null {
  if (!s || typeof s !== 'object') return null
  const o = s as Record<string, unknown>
  const x = num(o.x, -400, 400), y = num(o.y, -50, 200), z = num(o.z, -400, 400), yaw = num(o.yaw, -10, 10)
  if (x === null || y === null || z === null || yaw === null) return null
  const em = typeof o.em === 'string' && EMOTES.includes(o.em) ? o.em : null
  return {
    x, y, z, yaw, sp: num(o.sp, 0, 40) ?? 0, run: num(o.run, 0, 1) ?? 0, po: POST.includes(o.po as string) ? (o.po as NetState['po']) : 'stand',
    em, ed: em ? num(o.ed, 0, 60) ?? 3 : 0, ei: Math.floor(num(o.ei, 0, 1e9) ?? 0), br: o.br ? 1 : 0, sg: o.sg === 1 || o.sg === 2 ? o.sg : 0, sa: num(o.sa, -1, 1) ?? 0, sv: num(o.sv, -8, 8) ?? 0,
    bt: o.bt === 1 || o.bt === 2 ? o.bt : 0, bp: num(o.bp, 0, 500) ?? 0, bv: num(o.bv, -3, 3) ?? 0, bd: o.bd === -1 ? -1 : 1,
    pt: o.pt === 1 ? 1 : 0, px: num(o.px, -400, 400) ?? 0, pz: num(o.pz, -400, 400) ?? 0, py: num(o.py, -10, 10) ?? 0, pa: Math.floor(num(o.pa, 0, 31) ?? 0), pf: o.pf ? 1 : 0, fl: o.fl ? 1 : 0, ...(isCharId(o.cid) ? { cid: o.cid } : {}), ...(Number.isInteger(o.rl) && (o.rl as number) >= 0 && (o.rl as number) < 1 << 19 ? { rl: o.rl as number } : {}), ...(typeof o.rw === 'string' && WEAR_RE.test(o.rw) ? { rw: o.rw } : {}), bl: num(o.bl, -6, 6) ?? 0,
    ct: o.ct === 1 || o.ct === 2 ? o.ct : 0, ...(o.ch === 1 ? { ch: 1 } : {}),
    ...(o.yt === 1 || o.yt === 2 ? { yt: o.yt } : {}),
    ...(typeof o.yx === 'number' && typeof o.yz === 'number' ? { yx: num(o.yx, -460, 460) ?? 0, yz: num(o.yz, -460, 460) ?? 0, yw: num(o.yw, -1e4, 1e4) ?? 0, yv: num(o.yv, -10, 10) ?? 0, ys: num(o.ys, -1, 1) ?? 0 } : {}),
    ...(o.qt === 1 ? { qt: 1, qx: num(o.qx, -400, 400) ?? 0, qz: num(o.qz, -400, 400) ?? 0, qy: num(o.qy, -10, 10) ?? 0, qa: Math.floor(num(o.qa, 0, 31) ?? 0), qf: o.qf ? 1 : 0 } : {}),
    ...(typeof o.jc === 'number' ? { jc: Math.floor(num(o.jc, 0, 0x7fff) ?? 0) } : {}),
    ...(typeof o.ac === 'number' ? { am: Math.floor(num(o.am, 0, 5) ?? 0), aq: num(o.aq, 0, 8) ?? 0, hh: o.hh ? 1 : 0, ...(o.dg ? { dg: 1 } : {}), ac: Math.floor(num(o.ac, 0, 6) ?? 0), ...(o.rd ? { rd: 1 } : {}) } : {}),
    ...(typeof o.hs === 'number' ? { hs: Math.floor(num(o.hs, 0, 399) ?? 0), hd: Math.floor(num(o.hd, 0, 2) ?? 0), hm: Math.floor(num(o.hm, 0, 0xfffffff) ?? 0), hi: Math.floor(num(o.hi, 0, 0xffff) ?? 0), hp: Math.floor(num(o.hp, 0, 63) ?? 0), he: Math.floor(num(o.he, 0, 5) ?? 0) } : {}),
    ...(typeof o.gs === 'number' ? { gs: Math.floor(num(o.gs, 0, 7) ?? 0), gx: num(o.gx, -460, 460) ?? 0, gz: num(o.gz, -460, 460) ?? 0, gt: o.gt === 1 ? 1 : 0 } : {}),
    ...(typeof o.sn === 'number' ? { sn: Math.floor(num(o.sn, 0, 1e9) ?? 0), sk: Math.floor(num(o.sk, 0, 7) ?? 0), wx: Math.floor(num(o.wx, 0, 15) ?? 0), cy: o.cy === 1 ? 1 : 0, ...(typeof o.ss === 'number' ? { ss: Math.floor(num(o.ss, 0, 7) ?? 0) } : {}) } : {}),
    ...(typeof o.rg === 'number' ? { rg: Math.floor(num(o.rg, 0, 15) ?? 0) } : {}),
    ...(typeof o.vk === 'number' && o.vk >= 1 ? { vk: Math.floor(num(o.vk, 1, 15) ?? 1), vs: Math.floor(num(o.vs, 1, 8) ?? 1) } : {}),
    ...(typeof o.vq === 'number' && o.vq >= 1 && typeof o.vx === 'number' && typeof o.vz === 'number' ? { vq: Math.floor(num(o.vq, 1, 15) ?? 1), vx: num(o.vx, -460, 460) ?? 0, vy: num(o.vy, -50, 200) ?? 0, vz: num(o.vz, -460, 460) ?? 0, vw: num(o.vw, -10, 10) ?? 0, vv: num(o.vv, -40, 40) ?? 0, vp: num(o.vp, -1.5, 1.5) ?? 0, vr: num(o.vr, -1.5, 1.5) ?? 0, va: num(o.va, -2, 2) ?? 0, ...(typeof o.vm === 'number' ? { vm: Math.floor(num(o.vm, 0, 1023) ?? 0) } : {}) } : {}),
    ...(typeof o.tm === 'number' ? { tm: Math.floor(num(o.tm, 0, 1e7) ?? 0) } : {}),
    ...(typeof o.ht === 'number' ? { ht: Math.floor(num(o.ht, 0, 7999) ?? 0) } : {}),
    ...(typeof o.at === 'number' ? { at: num(o.at, 0, 1e11) ?? 0 } : {}),
    ...(typeof o.kb === 'number' ? { kb: Math.floor(num(o.kb, 0, 4095) ?? 0), ke: Math.floor(num(o.ke, 0, 1e6) ?? 0) } : {}),
    ...(typeof o.cx === 'number' && typeof o.cz === 'number' ? { cx: num(o.cx, -460, 460) ?? 0, cz: num(o.cz, -460, 460) ?? 0, cw: num(o.cw, -1e4, 1e4) ?? 0, cv: num(o.cv, -40, 40) ?? 0, cs: num(o.cs, -1, 1) ?? 0, cb: o.cb ? 1 : 0 } : {}),
  }
}

/** A couple event ("e"): only whitelisted names, and a clamped spot if it carries one. */
export function cleanEvent(p: unknown): { t: 'e'; n: string; d: { x?: number; z?: number } } | null {
  const o = p as { n?: unknown; d?: { x?: unknown; z?: unknown } } | null
  if (!o || typeof o.n !== 'string' || !EVENTS.includes(o.n)) return null
  return { t: 'e', n: o.n, d: { x: num(o.d?.x, -400, 400) ?? undefined, z: num(o.d?.z, -400, 400) ?? undefined } }
}
