// Hanami Village: a cherry-blossom valley ringed by steep wooded mountains (slope 2, the natural rim). An avenue of cherry
// trees runs north from the village lane to the shrine hill, where torii gates climb stone steps to the shrine and its bell.
// Plain data and analytic land only: the meshes live in sakuraScene.ts. North is -z; the spawn looks up the avenue.
import type { RealmInfo, RealmSpot, RealmZone } from './types'
import { mix, smoothstep as ss, vnoise } from '../noise'

const rimR = (th: number) => 196 + 10 * Math.sin(3 * th + 0.4) + 6 * Math.sin(5 * th - 1)

export const HILL = { x: 0, z: -150, r: 72, top: 24, h: 16 }
/** the stone steps up the shrine hill: |x| < STAIR.w / 2 between z0 (top) and z1 (foot), 0.3 m risers */
export const STAIR = { w: 4.8, z0: -128, z1: -76, rise: 0.3 }
export const SHRINE = { x: 0, z: -158 }
export const BELL = { x: 10, z: -140 }
export const PAGODA = { x: -34, z: -118 }
export const TEA = { x: 40, z: -24, w: 12, d: 9, y: 0.9 }
export const POND = { x: 40, z: 18, rx: 20, rz: 12, y: 0.1 }
/** the red arched bridge across the pond, north to south at x */
export const BRIDGE = { x: 40, z0: 4.5, z1: 31.5, w: 2.4, y: 0.5, arch: 1.3 }
export const MOSS = { x: -138, z: -62, r: 16 }
const md = Math.hypot(MOSS.x, MOSS.z)
/** the little waterfall comes down the mountainside just behind the moss garden */
export const FALLS = { x: MOSS.x * (md + 17) / md, z: MOSS.z * (md + 17) / md, r: 4.5, ux: MOSS.x / md, uz: MOSS.z / md }
export const OLD_TREE = { x: 95, z: -60 }
/** the hidden way through the bamboo, from the avenue side to the moss garden */
export const BAMBOO_PATH: [number, number][] = [[-58, -14], [-74, -26], [-90, -20], [-104, -34], [-116, -48], [-128, -56], [-136, -60]]
export const GROVE = { x: -100, z: -32, r: 44 }
/** village houses: centre, yaw (door side faces the lane at z ≈ 75) */
export const HOUSES: { x: number; z: number; yaw: number }[] = [
  ...[-40, -58, -76, -94].map((x) => ({ x, z: 62, yaw: 0 })), ...[-48, -68, -88].map((x) => ({ x, z: 89, yaw: Math.PI })),
  ...[40, 58, 76, 94].map((x) => ({ x, z: 62, yaw: 0 })), ...[50, 70, 90].map((x) => ({ x, z: 89, yaw: Math.PI })),
]
export const HOUSE = { w: 8, d: 6, y: 0.35 }

function hillH(x: number, z: number) { const d = Math.hypot(x - HILL.x, z - HILL.z); return d < HILL.r ? HILL.h * ss(HILL.r, HILL.top, d) : 0 }

/** the valley floor, the hills and the rim, before anything is levelled */
function base(x: number, z: number): number {
  const d = Math.hypot(x, z), th = Math.atan2(z, x), r0 = rimR(th)
  let h = 1.2 * (vnoise(x * 0.02, z * 0.02) - 0.5) + 0.5 * vnoise(x * 0.06 + 7, z * 0.06) + 6 * ss(r0 - 50, r0, d)
  const e = d - r0
  // a ring of mountains: steep inside (slope 2), cresting near 120 m, falling away behind so the far snowy peak shows
  if (e > 0) h += (e < 50 ? 2 * e : e < 90 ? 100 + 0.4 * (e - 50) : Math.max(40, 116 - 0.5 * (e - 90))) * (0.9 + 0.2 * vnoise(x * 0.015, z * 0.015))
  h += hillH(x, z)
  const ox = x - OLD_TREE.x, oz = z - OLD_TREE.z
  if (ox * ox + oz * oz < 400) h += 4 * ss(20, 4, Math.hypot(ox, oz))
  return h
}

const PAGODA_L = base(PAGODA.x, PAGODA.z)
export const MOSS_L = base(MOSS.x, MOSS.z)
export const FALLS_W = MOSS_L - 0.15
const HOUSE_Y = HOUSES.map((o) => base(o.x, o.z) + HOUSE.y)

export function height(x: number, z: number): number {
  let h = base(x, z)
  if (Math.abs(x) < STAIR.w / 2 && z > STAIR.z0 && z < STAIR.z1) h = Math.ceil(base(0, z) / STAIR.rise) * STAIR.rise
  const px = x - PAGODA.x, pz = z - PAGODA.z
  if (px * px + pz * pz < 256) h = mix(h, PAGODA_L, ss(16, 9, Math.hypot(px, pz)))
  const ex = (x - POND.x) / POND.rx, ez = (z - POND.z) / POND.rz
  if (ex * ex + ez * ez < 2.6) {
    const e = Math.hypot(ex, ez)
    h = mix(h, 0.45, ss(1.6, 1.15, e))
    if (e < 1) h = mix(h, -0.55, ss(1, 0.7, e))
  }
  if (Math.abs(x - BRIDGE.x) < BRIDGE.w / 2 && z > BRIDGE.z0 && z < BRIDGE.z1) h = Math.max(h, BRIDGE.y + BRIDGE.arch * Math.sin(Math.PI * (z - BRIDGE.z0) / (BRIDGE.z1 - BRIDGE.z0)))
  if (Math.abs(x - TEA.x) < TEA.w / 2 + 0.6 && Math.abs(z - TEA.z) < TEA.d / 2 + 0.6) h = TEA.y
  const mx = x - MOSS.x, mz = z - MOSS.z
  if (mx > -40 && mx < 40 && mz > -40 && mz < 40) {
    const dm = Math.hypot(mx, mz)
    if (dm < MOSS.r + 7) h = mix(h, MOSS_L, ss(MOSS.r + 7, MOSS.r, dm))
    const fx = x - FALLS.x, fz = z - FALLS.z, df = Math.hypot(fx, fz)
    if (df < FALLS.r + 4) h = mix(h, Math.min(h, MOSS_L), ss(FALLS.r + 4, FALLS.r, df))
    if (df < FALLS.r) h = mix(h, MOSS_L - 0.9, ss(FALLS.r, FALLS.r - 2, df))
    const a = fx * FALLS.ux + fz * FALLS.uz, lat = Math.abs(fz * FALLS.ux - fx * FALLS.uz)
    if (a > 3 && a < 30 && lat < 9) h = Math.max(h, MOSS_L + 9 * ss(3.5, 5.5, a) * ss(9, 6.5, lat))
  }
  if (z > 54 && z < 97 && Math.abs(x) > 34 && Math.abs(x) < 100) {
    for (let i = 0; i < HOUSES.length; i++) { const o = HOUSES[i]; if (Math.abs(x - o.x) < HOUSE.w / 2 + 0.3 && Math.abs(z - o.z) < HOUSE.d / 2 + 0.3) return HOUSE_Y[i] }
  }
  return h
}

export function water(x: number, z: number): number {
  const ex = (x - POND.x) / POND.rx, ez = (z - POND.z) / POND.rz
  if (ex * ex + ez * ez < 1.1) return POND.y
  const fx = x - FALLS.x, fz = z - FALLS.z
  return fx * fx + fz * fz < (FALLS.r + 0.5) ** 2 ? FALLS_W : -Infinity
}

const mid = BAMBOO_PATH[3], toFalls = Math.atan2(FALLS.x - MOSS.x, FALLS.z - MOSS.z)
const spots: RealmSpot[] = [
  { key: 'torii-path', kind: 'find', x: 0, z: STAIR.z0 + 3, r: 4, label: 'Path of gates', note: 'A hundred steps, every one of them easy.' },
  { key: 'pagoda', kind: 'find', x: PAGODA.x, z: PAGODA.z + 8, r: 5, label: 'Five-storey pagoda', note: 'Five roofs, and a bell at every corner.' },
  { key: 'bamboo-path', kind: 'find', x: mid[0], z: mid[1], r: 4, label: 'The hidden bamboo path', note: 'The stalks lean in and whisper.' },
  { key: 'moss-garden', kind: 'find', x: MOSS.x, z: MOSS.z, r: 6, label: 'Quiet moss garden', note: 'Soft green everywhere. Even sound slows down.' },
  { key: 'falls', kind: 'find', x: MOSS.x + (FALLS.x - MOSS.x) * 0.55, z: MOSS.z + (FALLS.z - MOSS.z) * 0.55, r: 4, label: 'Little waterfall', note: 'A thin silver thread of water.' },
  { key: 'red-bridge', kind: 'find', x: BRIDGE.x, z: (BRIDGE.z0 + BRIDGE.z1) / 2, r: 3, label: 'The red bridge', note: 'Koi drift underneath like slow flames.' },
  { key: 'old-tree', kind: 'find', x: OLD_TREE.x, z: OLD_TREE.z + 6, r: 5, label: 'The old cherry', note: 'It has bloomed here for three hundred springs.' },
  { key: 'lookout', kind: 'find', x: -14, z: -132, r: 5, label: 'Shrine lookout', note: 'The whole village, pink from end to end.' },
  { key: 'fox-statues', kind: 'find', x: SHRINE.x, z: SHRINE.z + 10, r: 4, label: 'The fox guardians', note: 'Two stone foxes, keeping a kind watch.' },
  { key: 'tea-cushion', kind: 'sit', x: TEA.x - 2, z: TEA.z + 0.5, r: 2.5, label: 'Sit on a cushion', yaw: 0 },
  { key: 'lookout-bench', kind: 'sit', x: -14, z: -136, r: 3, label: 'Sit and look out', yaw: 0.25 },
  { key: 'moss-stone', kind: 'sit', x: MOSS.x - Math.sin(toFalls) * 6, z: MOSS.z - Math.cos(toFalls) * 6, r: 3, label: 'Sit on the moss', yaw: toFalls },
  { key: 'pond-edge', kind: 'sit', x: POND.x - POND.rx - 2.5, z: POND.z, r: 3, label: 'Sit by the koi pond', yaw: Math.PI / 2 },
  { key: 'bell', kind: 'use', x: BELL.x - 3.2, z: BELL.z, r: 3, label: 'Ring the bell' },
  { key: 'offering', kind: 'use', x: SHRINE.x, z: SHRINE.z + 7, r: 3, label: 'Leave a wish' },
  { key: 'lanterns', kind: 'use', x: 3, z: 94, r: 3, label: 'Light the stone lanterns' },
  { key: 'koi', kind: 'use', x: BRIDGE.x, z: (BRIDGE.z0 + BRIDGE.z1) / 2 + 3, r: 3.5, label: 'Feed the koi' },
  { key: 'matcha', kind: 'use', x: TEA.x + 3, z: TEA.z - 2, r: 2.5, label: 'Whisk some matcha', mug: true },
  { key: 'sky-lantern', kind: 'use', x: -9, z: -134, r: 3, label: 'Release a paper lantern' },
]

const zones: RealmZone[] = [
  { x: 0, z: -146, r: 28, name: 'Shrine Hill', note: 'Wind in the bell rope, and incense on the air.' },
  { x: PAGODA.x, z: PAGODA.z, r: 14, name: 'The Pagoda', note: 'Old wood, warm in the sun.' },
  { x: POND.x, z: 0, r: 34, name: 'Koi Garden', note: 'Still water, slow fish, a cup of tea nearby.' },
  { x: GROVE.x, z: GROVE.z, r: 36, name: 'Bamboo Grove', note: 'Tall green hush. Listen to it creak.' },
  { x: MOSS.x, z: MOSS.z, r: 20, name: 'Moss Garden', note: 'A small, quiet place. Stay as long as you like.' },
  { x: 0, z: 30, r: 26, name: 'Sakura Avenue', note: 'Petals falling everywhere. No hurry at all.' },
  { x: 0, z: 76, r: 62, name: 'Village Lane', note: 'Wooden houses, tiled roofs, a cat somewhere.' },
]

export const SAKURA: RealmInfo = {
  id: 4, key: 'sakura', name: 'Hanami Village', seasonal: true, seasonWeather: { winter: 'snow' },
  blurb: 'Cherry blossom in full bloom: a shrine up the hill, a koi pond, a tea house and a hidden bamboo path.',
  spawn: { x: 0, z: 112, yaw: Math.PI },
  height, water, spots, zones,
  load: () => import('./sakuraScene'),
}
