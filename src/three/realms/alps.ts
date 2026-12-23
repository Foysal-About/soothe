// Edelweiss Valley: a deep green alpine valley walled by sheer cliffs and snowy peaks. A flower-box village with a white
// church and a cheese café, a stream from a waterfall (with a grotto hidden behind it) under a covered bridge to a still lake,
// a hay barn and a cowbell pasture, and a lookout hill. Land only: plain data and fast analytic functions.
import type { RealmInfo, RealmSpot, RealmZone } from './types'
import { fbm, mix, smoothstep, vnoise } from '../noise'

type Pt = readonly [number, number]

/** the valley is an ellipse; past its edge the mountains rise steeper than anyone can walk */
const CX = 0, CZ = 40, AX = 210, AZ = 185
/** metres past the foot of the mountains (negative inside the valley) */
export function edge(x: number, z: number) {
  const ex = (x - CX) / AX, ez = (z - CZ) / AZ
  return (Math.sqrt(ex * ex + ez * ez) - 1) * AZ + 6 * (vnoise(x / 55 + 7.3, z / 55 - 2.1) - 0.5)
}

export const V = { x: 8, z: 8 } // the village square
export const LOOK = { x: 115, z: -50 } // lookout hilltop
export const WX = -30 // the waterfall's x
/** where the north cliff starts under the falls */
export const ZC = (() => { let z = -100; while (edge(WX, z) < 0 && z > -230) z -= 0.25; return z })()

function valley(x: number, z: number) {
  const dv = Math.hypot(x - V.x, z - V.z), vk = 1 - smoothstep(28, 60, dv)
  const lx = x - LOOK.x, lz = z - LOOK.z, dl = lx * lx + lz * lz
  return 6 + 0.07 * (CZ - z) + (1 - 0.75 * vk) * 9 * (fbm(x / 85, z / 85, 3) - 0.5) + (dl < 14400 ? 30 * Math.exp(-dl / 1600) : 0)
}
function mountains(x: number, z: number, dr: number) {
  if (dr <= 0) return 0
  // steeper than walkable for the first 45 m (the rim), then a gentler climb to the peaks
  let h = dr < 4 ? 0.375 * dr * dr : dr < 45 ? 3 * (dr - 2) : 129 + 0.9 * (dr - 45)
  if (dr > 4) h += 8 * fbm(x / 45, z / 45, 3) * smoothstep(4, 40, dr)
  if (dr > 25) h += 150 * smoothstep(25, 110, dr) * (fbm(x / 80 + 3.1, z / 80 - 1.7, 3) - 0.25)
  if (z < 0) { const ax = Math.abs(x - WX); if (ax < 40) h += 22 * smoothstep(0, 4, dr) * (1 - smoothstep(22, 40, ax)) }
  return h
}

// ---- water: the lake, the plunge pool and the stream between them ----
export const LAKE = { x: 60, z: 130, r: 48 }
const ring = (x: number, z: number, r0: number, r1: number, f = valley) => {
  let m = Infinity
  for (let a = 0; a < 24; a++) for (let k = 0; k <= 2; k++) { const r = mix(r0, r1, k / 2), t = (a / 24) * Math.PI * 2; m = Math.min(m, f(x + Math.cos(t) * r, z + Math.sin(t) * r)) }
  return m
}
export const WL = ring(LAKE.x, LAKE.z, LAKE.r, LAKE.r * 1.25) - 0.3
/** the valley with the lake's banks cut in (what the stream has to run down to) */
const nearLake = (x: number, z: number) => { const d = Math.hypot(x - LAKE.x, z - LAKE.z) / LAKE.r; return Math.min(valley(x, z), d < 1.3 ? WL + Math.max(0, d - 1) * LAKE.r * 0.35 : Infinity) }
export const POOL = { x: WX, z: ZC + 12, r: 7 }
export const LP = ring(POOL.x, POOL.z, POOL.r, POOL.r + 3) - 0.35
export const STREAM: Pt[] = [[POOL.x, POOL.z], [WX + 10, ZC + 24], [-6, -102], [14, -86], [40, -70], [64, -48], [78, -20], [77, 8], [72, 42], [76, 68], [74, 92]]
/** the stream's water level at each point: follows the land down, never rising, pool at the top and lake at the bottom */
export const STREAM_L: number[] = (() => {
  const out: number[] = []
  STREAM.forEach(([x, z], i) => { const v = i === 0 ? LP : Math.min(out[i - 1], ring(x, z, 0, 12, nearLake) - 0.6); out.push(v) })
  out[out.length - 1] = WL; for (let i = out.length - 2; i >= 0; i--) out[i] = Math.max(out[i], WL)
  return out
})()
export const STREAM_W = 4.2 // half width of the water
const SB = (() => { let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity; for (const [x, z] of STREAM) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, z); d = Math.max(d, z) } return [a - 30, b + 30, c - 30, d + 30] })()
/** distance to the stream's centre line and the water level there (or null far from it) */
function streamAt(x: number, z: number): { d: number; l: number } | null {
  if (x < SB[0] || x > SB[1] || z < SB[2] || z > SB[3]) return null
  let best = Infinity, l = 0
  for (let i = 0; i < STREAM.length - 1; i++) {
    const [ax, az] = STREAM[i], [bx, bz] = STREAM[i + 1], dx = bx - ax, dz = bz - az
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))), ex = ax + dx * t - x, ez = az + dz * t - z, d = ex * ex + ez * ez
    if (d < best) { best = d; l = mix(STREAM_L[i], STREAM_L[i + 1], t) }
  }
  return best < 900 ? { d: Math.sqrt(best), l } : null
}

// ---- buildings: a flat floor under each footprint ----
export interface Lot { key: string; x: number; z: number; yaw: number; w: number; d: number; y: number }
const yawTo = (x: number, z: number) => Math.atan2(V.x - x, V.z - z)
const lot = (key: string, x: number, z: number, yaw: number, w: number, d: number): Lot => ({ key, x, z, yaw, w, d, y: valley(x, z) + 0.12 })
export const CHURCH = lot('church', 40, -16, yawTo(40, -16), 9, 20) // nave 15 m plus the tower behind it
export const CAFE = lot('cafe', -16, 22, yawTo(-16, 22), 11, 9)
export const BARN = lot('barn', -92, -18, Math.PI / 2, 13, 11)
export const CHALETS: Lot[] = ([[-22, -14], [6, -28], [34, 32], [10, 44], [-42, 6], [-36, 42]] as const).map(([x, z], i) => lot(`chalet${i}`, x, z, yawTo(x, z), 8.5 + (i % 3) * 0.6, 7.5 + (i % 2) * 0.6))
const LOTS = [CHURCH, CAFE, BARN, ...CHALETS]
/** a point in a lot's own frame (+z is the front) */
export const toLot = (b: Lot, x: number, z: number) => { const c = Math.cos(b.yaw), s = Math.sin(b.yaw), dx = x - b.x, dz = z - b.z; return [dx * c - dz * s, dx * s + dz * c] as const }
export const fromLot = (b: Lot, lx: number, lz: number) => { const c = Math.cos(b.yaw), s = Math.sin(b.yaw); return [b.x + lx * c + lz * s, b.z - lx * s + lz * c] as const }

// ---- decks: the covered bridge and the jetty ----
export const BRIDGE = { x: 77.4, z: -5, len: 15, w: 3.4, y: Math.max(valley(69.9, -5), valley(84.9, -5)) + 0.25 }
const toLake = Math.atan2(LAKE.x - 20, LAKE.z - 40) // the jetty points from the village side out into the lake
export const JETTY = { x0: LAKE.x - Math.sin(toLake) * (LAKE.r + 2), z0: LAKE.z - Math.cos(toLake) * (LAKE.r + 2), yaw: toLake, len: 16, w: 2.4, y: WL + 0.55 }

// ---- the grotto behind the falls: a level passage cut into the cliff, its rock roof is a mesh ----
export const GROTTO = { hw: 2.6, len: 11, room: 13.5, rr: 4.5, y: valley(WX, ZC + 3) }

function base(x: number, z: number) {
  let h = valley(x, z)
  for (const b of LOTS) {
    const dx = x - b.x, dz = z - b.z; if (dx * dx + dz * dz > 400) continue
    const [lx, lz] = toLot(b, x, z), o = Math.max(Math.abs(lx) - b.w / 2, Math.abs(lz) - b.d / 2, 0)
    if (o < 2.5) h = mix(b.y, h, smoothstep(0, 2.5, o))
  }
  return h
}

export function height(x: number, z: number) {
  let h = base(x, z)
  // lake bowl
  const lx = x - LAKE.x, lz = z - LAKE.z, ld = lx * lx + lz * lz
  if (ld < (LAKE.r * 1.3) ** 2) { const d = Math.sqrt(ld) / LAKE.r; h = Math.min(h, d < 1 ? WL - 2.6 * (1 - d * d) : WL + (d - 1) * LAKE.r * 0.35) }
  // plunge pool
  const px = x - POOL.x, pz = z - POOL.z, pd = px * px + pz * pz
  if (pd < 144) { const d = Math.sqrt(pd) / POOL.r; h = Math.min(h, d < 1 ? LP - 1.5 * (1 - d * d) : LP + (d - 1) * POOL.r * 0.4) }
  // stream channel
  const s = streamAt(x, z)
  if (s) h = Math.min(h, s.d < STREAM_W ? s.l - 1.1 * (1 - (s.d / STREAM_W) ** 2) : s.l + (s.d - STREAM_W) * 0.45 + Math.max(0, s.d - STREAM_W - 4) ** 2 * 0.05)
  // the mountains
  const dr = edge(x, z)
  if (dr > 0) h += mountains(x, z, dr)
  // grotto: corridor north into the cliff, a round room at its end
  const gu = ZC + 1 - z, gv = Math.abs(x - WX)
  if (gu > -1 && gu < 30 && gv < 14) {
    const corridor = GROTTO.y + 8 * (Math.max(0, gv - GROTTO.hw) + Math.max(0, gu - GROTTO.len))
    const room = GROTTO.y + 8 * Math.max(0, Math.hypot(gv, gu - GROTTO.room) - GROTTO.rr)
    h = Math.min(h, corridor, room)
  }
  // covered bridge deck (ramps at the ends)
  const bx = Math.abs(x - BRIDGE.x), bz = Math.abs(z - BRIDGE.z)
  if (bz < BRIDGE.w / 2 && bx < BRIDGE.len / 2 + 3) h = Math.max(h, BRIDGE.y - Math.max(0, bx - BRIDGE.len / 2) * 0.5)
  // jetty
  const jx = x - JETTY.x0, jz = z - JETTY.z0
  if (jx * jx + jz * jz < 400) { const c = Math.cos(JETTY.yaw), sn = Math.sin(JETTY.yaw), u = jx * sn + jz * c, v = jx * c - jz * sn; if (u > -2 && u < JETTY.len && Math.abs(v) < JETTY.w / 2) h = Math.max(h, JETTY.y) }
  return h
}

export function water(x: number, z: number) {
  const lx = x - LAKE.x, lz = z - LAKE.z
  if (lx * lx + lz * lz < LAKE.r * LAKE.r) return WL
  const px = x - POOL.x, pz = z - POOL.z
  if (px * px + pz * pz < POOL.r * POOL.r) return LP
  const s = streamAt(x, z)
  return s && s.d < STREAM_W ? s.l : -Infinity
}

// ---- paths (painted only) ----
const door = (b: Lot, out = 2) => fromLot(b, 0, b.d / 2 + out)
export const SPAWN = { x: 14, z: 68, yaw: Math.PI }
export const PATHS: Pt[][] = [
  [[SPAWN.x, SPAWN.z], [22, 50], [16, 24], [V.x, V.z]],
  [[V.x, V.z], [26, -2], door(CHURCH, 3)],
  [[V.x, V.z], door(CAFE, 3)],
  [[V.x, V.z], [40, 4], [68, -5], [BRIDGE.x - 9, BRIDGE.z], [BRIDGE.x + 9, BRIDGE.z], [94, -12], [106, -32], [LOOK.x, LOOK.z]],
  [[V.x, V.z], [-6, -30], [-20, -62], [-34, -96], [WX - 14, ZC + 8], [WX - 6, ZC + 3], [WX, ZC + 1]],
  [[V.x, V.z], [-30, -2], [-60, -14], door(BARN, 3)],
  [[-60, -14], [-76, -30], [-89, -60]],
  [[V.x, V.z], [24, 30], [34, 62], [JETTY.x0, JETTY.z0]],
]
for (const c of CHALETS) PATHS.push([[V.x, V.z], door(c, 2)])

// ---- spots ----
export const SHRINE = { x: -23, z: -66 }
export const GATE = { x: -91, z: -62 } // the pasture gate with the cowbell
export const PASTURE = { x: -118, z: -62, rx: 26, rz: 20 }
export const EDELWEISS = (() => { const dx = -0.82, dz = -0.57; let r = 60; while (edge(CX + dx * r, CZ + dz * r) < 0 && r < 300) r += 0.5; r -= 5; return { x: CX + dx * r, z: CZ + dz * r } })()
const inLot = (b: Lot, lx: number, lz: number, extra: Partial<RealmSpot>, key: string, kind: RealmSpot['kind'], label: string, r: number): RealmSpot => {
  const [x, z] = fromLot(b, lx, lz); return { key, x, z, r, kind, label, ...extra }
}
const churchDoor = door(CHURCH, 3), behind = { x: WX - 3, z: ZC + 3 }, jEnd = [JETTY.x0 + Math.sin(JETTY.yaw) * (JETTY.len - 2), JETTY.z0 + Math.cos(JETTY.yaw) * (JETTY.len - 2)]
export const CAFE_SEAT = { lx: -2.5, lz: -3.4 }
export const CUCKOO = { lx: -5.2, lz: 1.2 } // on the inside of the left wall
export const COUNTER = { lx: 2, lz: -3.3 }
export const CAT = { lx: -3.6, lz: -3 } // asleep on the hay in the barn
const spots: RealmSpot[] = [
  { key: 'grotto', x: WX, z: ZC + 1 - GROTTO.room, r: 3, kind: 'find', label: 'Grotto behind the falls', note: 'A hidden grotto, mossy and still. The roar of the water sounds far away in here.' },
  { key: 'behindFalls', x: behind.x, z: behind.z, r: 2.5, kind: 'find', label: 'Behind the waterfall', note: 'You slipped behind the falling water. A cool mist on your cheeks.' },
  { key: 'coveredBridge', x: BRIDGE.x, z: BRIDGE.z, r: 3, kind: 'find', label: 'The covered bridge', note: 'An old wooden bridge with its own roof, so even rainy crossings stay dry.' },
  { key: 'lookout', x: LOOK.x, z: LOOK.z, r: 6, kind: 'find', label: 'Lookout hill', note: 'The whole valley at once: the lake, the village and the peaks.' },
  { key: 'edelweiss', x: EDELWEISS.x, z: EDELWEISS.z, r: 3, kind: 'find', label: 'Edelweiss', note: 'Little white stars of felted petals, tucked among the rocks.' },
  inLot(BARN, CAT.lx, CAT.lz + 1.2, { note: 'Curled up on the hay, purring in its sleep.' }, 'barnCat', 'find', 'The barn cat', 2.5),
  { key: 'fountain', x: V.x, z: V.z, r: 4, kind: 'find', label: 'Village fountain', note: 'Cold, clear mountain water, and geraniums spilling over the trough.' },
  { key: 'shrine', x: SHRINE.x + 1.5, z: SHRINE.z + 1.5, r: 3, kind: 'find', label: 'Wayside shrine', note: 'Someone leaves a fresh flower here every morning.' },
  { key: 'lookoutBench', x: LOOK.x - 3, z: LOOK.z + 4, r: 2, kind: 'sit', label: 'Sit on the bench', yaw: Math.atan2(30 - LOOK.x, 60 - LOOK.z) },
  { key: 'jettyBench', x: jEnd[0], z: jEnd[1], r: 2, kind: 'sit', label: 'Sit by the water', yaw: JETTY.yaw },
  inLot(CAFE, CAFE_SEAT.lx, CAFE_SEAT.lz, { yaw: CAFE.yaw }, 'cafeBench', 'sit', 'Sit at the table', 1.6),
  { key: 'bell', x: churchDoor[0], z: churchDoor[1], r: 3, kind: 'use', label: 'Ring the church bell' },
  inLot(CAFE, CUCKOO.lx + 1.2, CUCKOO.lz, {}, 'cuckoo', 'use', 'Wind the cuckoo clock', 1.6),
  inLot(CAFE, COUNTER.lx, COUNTER.lz + 1.1, { mug: true }, 'cocoa', 'use', 'Order a hot chocolate', 1.6),
  { key: 'cowbell', x: GATE.x + 2.5, z: GATE.z, r: 2.5, kind: 'use', label: 'Ring the cowbell' },
]

const zones: RealmZone[] = [
  { x: V.x, z: V.z, r: 48, name: 'Edelweiss village', note: 'Flower boxes on every balcony, and the smell of warm bread.' },
  { x: LAKE.x, z: LAKE.z, r: 58, name: 'Lake Seeli', note: 'Still water that holds the mountains upside down.' },
  { x: PASTURE.x, z: PASTURE.z, r: 36, name: 'Cowbell pasture', note: 'Soft bells and slow, contented cows.' },
  { x: WX, z: ZC + 14, r: 22, name: 'Silver falls', note: 'Cool spray drifts across the rocks.' },
  { x: LOOK.x, z: LOOK.z, r: 22, name: 'Lookout hill', note: 'Up here the valley feels close enough to hold.' },
]

export const ALPS: RealmInfo = {
  id: 1, key: 'alps', name: 'Edelweiss Valley', seasonal: true, seasonWeather: { winter: 'snow' },
  blurb: 'Green alpine meadows, a flower-box village and a waterfall that keeps a secret.',
  spawn: SPAWN, height, water, spots, zones,
  load: () => import('./alpsScene'),
}
