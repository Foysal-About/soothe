// Coral Isles: a tropical main island ringed by a shallow turquoise lagoon (1.5 to 2.3 m deep, so you can swim anywhere in it)
// and a coral reef; past the reef the sea floor drops to 14 m, which is the natural rim. Plain data and analytic land only:
// the meshes live in islesScene.ts. Angles are atan2(z, x); the beach, café and pier face south (+z).
import type { RealmInfo, RealmSpot, RealmZone } from './types'
import { mix, smoothstep as ss, vnoise } from '../noise'

const TAU = Math.PI * 2
const ang = (a: number) => a - TAU * Math.round(a / TAU)
/** the main island's shoreline radius at angle th */
export const shoreR = (th: number) => 100 + 7 * Math.sin(3 * th + 0.7) + 4 * Math.sin(5 * th - 1.2)
/** the reef crest: inside it the lagoon, outside the deep sea */
export const reefR = (th: number) => 200 + 6 * Math.sin(4 * th + 1)
const polar = (th: number, r: number) => ({ x: Math.cos(th) * r, z: Math.sin(th) * r })

export const HILL = { x: -5, z: -40, r: 58, h: 20 }
const CLIFF_TH = -Math.PI / 2, CLIFF_W = 0.55
/** the sea cave, cut into the north cliffs: its axis points out to sea along (CU) */
const CAVE_TH = -Math.PI / 2 + 0.12, CAVE_R = shoreR(CAVE_TH)
export const CAVE = { ...polar(CAVE_TH, CAVE_R), th: CAVE_TH, ux: Math.cos(CAVE_TH), uz: Math.sin(CAVE_TH) }
/** the hidden cove: a round sandy bay behind a ring of rock, open only on the landward side (the secret path) */
const COVE_TH = -0.95
export const COVE = { ...polar(COVE_TH, shoreR(COVE_TH) - 6), r: 16 }
export const COVE_IN = Math.atan2(-COVE.z, -COVE.x)
/** the lighthouse headland, poking out east */
const LH_TH = -0.12
export const LIGHT = polar(LH_TH, shoreR(LH_TH) + 10)
/** small islets in the lagoon: the first is joined to the main island by a sandbar you can wade */
export const ISLETS = [{ x: -150, z: 105, r: 20, p: 2.6 }, { x: 152, z: 92, r: 15, p: 2.2 }, { x: 35, z: 162, r: 12, p: 1.8 }]
const BAR_A = polar(Math.atan2(105, -150), shoreR(Math.atan2(105, -150)) - 4), BAR_B = { x: -138, z: 97 }
export const SANDBAR = { ax: BAR_A.x, az: BAR_A.z, bx: BAR_B.x, bz: BAR_B.z, w: 5 }
export const WRECK = { x: -132, z: -24 }
const FAR = [{ x: 335, z: -120, r: 46, p: 26 }, { x: -300, z: 225, r: 52, p: 30 }, { x: 110, z: 360, r: 40, p: 20 }]

/** the land before any made thing: sea floor, reef, island, hill, cliffs, headland, islets */
function base(x: number, z: number): number {
  const d = Math.hypot(x, z), th = Math.atan2(z, x), rr = reefR(th)
  let h = d < rr ? Math.max(-1.5 - 0.8 * vnoise(x * 0.035, z * 0.035), -0.5 - 0.25 * (rr - d)) : Math.max(-14, -0.5 - 1.2 * (d - rr))
  if (d > 270) for (const f of FAR) { const k = Math.hypot(x - f.x, z - f.z); if (k < f.r) h = Math.max(h, -14 + (f.p + 14) * ss(f.r, f.r * 0.2, k) * (0.8 + 0.4 * vnoise(x * 0.05, z * 0.05))) }
  if (d < 140) {
    const t = shoreR(th) - d
    let isl = t < 0 ? t * 0.12 : t < 22 ? t * 0.06 : 1.32 + Math.min(t - 22, 40) * 0.025
    const cf = ss(CLIFF_W, CLIFF_W - 0.25, Math.abs(ang(th - CLIFF_TH)))
    if (cf > 0) isl = mix(isl, t < 0 ? t * 0.5 : Math.min(9, t * 2.5) + Math.max(0, t - 22) * 0.025, cf)
    const dh = Math.hypot(x - HILL.x, z - HILL.z)
    if (dh < HILL.r) isl += HILL.h * ss(HILL.r, 0, dh) * ss(0, 15, t)
    isl += 0.35 * vnoise(x * 0.08, z * 0.08) * ss(2, 12, t)
    h = Math.max(h, isl)
  }
  const lx = x - LIGHT.x, lz = z - LIGHT.z
  if (lx * lx + lz * lz < 46 * 46) h = Math.max(h, -3 + 15 * ss(44, 6, Math.hypot(lx, lz)))
  for (const s of ISLETS) { const k = Math.hypot(x - s.x, z - s.z); if (k < s.r) h = Math.max(h, -2 + (s.p + 2) * ss(s.r, s.r * 0.15, k)) }
  if (x < -70 && x > -145 && z > 45 && z < 110) {
    const bx = SANDBAR.bx - SANDBAR.ax, bz = SANDBAR.bz - SANDBAR.az, u = Math.max(0, Math.min(1, ((x - SANDBAR.ax) * bx + (z - SANDBAR.az) * bz) / (bx * bx + bz * bz)))
    const k = Math.hypot(x - SANDBAR.ax - bx * u, z - SANDBAR.az - bz * u)
    if (k < SANDBAR.w + 4) h = Math.max(h, mix(-0.35 + 0.15 * vnoise(x * 0.2, z * 0.2), h, ss(SANDBAR.w, SANDBAR.w + 4, k)))
  }
  const wx = x - WRECK.x, wz = z - WRECK.z
  if (wx * wx + wz * wz < 196) h = Math.max(h, -0.8 - 0.1 * Math.hypot(wx, wz))
  return h
}

/** the waterfall glen: a level terrace in the hill's south flank, a pool, and the cliff the water comes over */
export const POOL = { x: -5, z: -2 }
export const POOL_L = base(POOL.x, POOL.z)
export const POOL_W = POOL_L - 0.25
/** the pier: a deck from the beach straight out into the lagoon (x 8.4..11.6), and a wider landing at the end */
const SOUTH = shoreR(Math.PI / 2)
export const PIER = { x: 10, z0: SOUTH - 10, z1: SOUTH + 46, w: 3.2, y: 1.3 }
/** the beach bar: a hut on a low wooden floor, its open front to the sea */
export const CAFE = { x: -16, z: SOUTH - 17, w: 9, d: 7, y: 1.3 }
export const HAMMOCK_TH = 2.3
export const HAMMOCK = polar(HAMMOCK_TH, shoreR(HAMMOCK_TH) - 12)

export function height(x: number, z: number): number {
  let h = base(x, z)
  const px = x - POOL.x, pz = z - POOL.z
  if (px > -26 && px < 26 && pz > -26 && pz < 26) {
    const dp = Math.hypot(px, pz)
    h = mix(h, POOL_L, ss(24, 14, dp))
    if (dp < 9) h = mix(h, POOL_L - 1.7, ss(9, 5, dp))
    const cliff = 8 * ss(7, 5, Math.abs(px)) * ss(3.5, 2, Math.abs(pz + 12))
    if (cliff > 0) h = Math.max(h, POOL_L + cliff)
  }
  if (z < -60 && x > -50 && x < 30) { // the sea cave
    const ct = CAVE_R - (x * CAVE.ux + z * CAVE.uz), cl = Math.abs(-x * CAVE.uz + z * CAVE.ux)
    if (ct > -6 && ct < 20 && cl < 5) h = mix(h, Math.min(h, -0.4 + 0.09 * (ct + 5)), ss(5, 3.2, cl) * ss(-6, -3, ct) * ss(20, 17, ct))
  }
  const kx = x - COVE.x, kz = z - COVE.z
  if (kx > -26 && kx < 26 && kz > -26 && kz < 26) {
    const dc = Math.hypot(kx, kz)
    if (dc < 17.5) h = mix(h, -1.3 + 2.7 * ss(3, 17, dc), ss(17.5, 16, dc))
    const ridge = dc > 16 && dc < 26 ? 6.5 * ss(16.5, 19.5, dc) * ss(25.5, 22, dc) * ss(0.14, 0.24, Math.abs(ang(Math.atan2(kz, kx) - COVE_IN))) : 0
    if (ridge > 0) h = Math.max(h, ridge)
  }
  if (z > PIER.z0 && z < PIER.z1 + 4 && x > 4 && x < 16) {
    if (Math.abs(x - PIER.x) < PIER.w / 2 || (z > PIER.z1 - 4 && Math.abs(x - PIER.x) < 4)) h = Math.max(h, PIER.y)
  }
  if (Math.abs(x - CAFE.x) < CAFE.w / 2 + 0.3 && Math.abs(z - CAFE.z) < CAFE.d / 2 + 0.3) h = CAFE.y
  return h
}

export function water(x: number, z: number): number {
  const px = x - POOL.x, pz = z - POOL.z
  return px * px + pz * pz < 100 ? POOL_W : 0
}

const yawTo = (dx: number, dz: number) => Math.atan2(dx, dz)
const caveIn = { x: CAVE.x - CAVE.ux * 10, z: CAVE.z - CAVE.uz * 10 }
const coveBeach = { x: COVE.x + Math.cos(COVE_IN) * 12, z: COVE.z + Math.sin(COVE_IN) * 12 }
const coveGap = { x: COVE.x + Math.cos(COVE_IN) * 21, z: COVE.z + Math.sin(COVE_IN) * 21 }

const spots: RealmSpot[] = [
  { key: 'falls', kind: 'find', x: POOL.x + 9, z: POOL.z + 6, r: 6, label: 'Jungle falls', note: 'Cool spray, and the whole glen hums with it.' },
  { key: 'cave', kind: 'find', x: caveIn.x, z: caveIn.z, r: 4, label: 'Sea cave', note: 'The sea talks quietly to itself in here.' },
  { key: 'cove', kind: 'find', x: COVE.x + Math.cos(COVE_IN + 1.6) * 12, z: COVE.z + Math.sin(COVE_IN + 1.6) * 12, r: 5, label: 'Hidden cove', note: 'A little bay all of its own.' },
  { key: 'secret-path', kind: 'find', x: coveGap.x, z: coveGap.z, r: 3, label: 'Path through the palms', note: 'Someone left the way open, just a crack.' },
  { key: 'wreck', kind: 'find', x: WRECK.x + 6, z: WRECK.z + 4, r: 6, label: 'Old shipwreck', note: 'Its sailing days are done. The fish moved in.' },
  { key: 'lighthouse', kind: 'find', x: LIGHT.x - 4, z: LIGHT.z + 4, r: 6, label: 'Lighthouse point', note: 'From here the whole lagoon looks like glass.' },
  { key: 'sandbar', kind: 'find', x: (SANDBAR.ax + SANDBAR.bx) / 2, z: (SANDBAR.az + SANDBAR.bz) / 2, r: 4, label: 'The sandbar', note: 'Ankle-deep all the way across.' },
  { key: 'turtle-rock', kind: 'find', x: ISLETS[1].x, z: ISLETS[1].z, r: 6, label: 'Turtle rock', note: 'It does look a bit like a sleepy turtle.' },
  { key: 'shell', kind: 'find', x: ISLETS[2].x + 2, z: ISLETS[2].z, r: 5, label: 'The great shell', note: 'Hold it close and the sea is in there too.' },
  { key: 'summit', kind: 'find', x: HILL.x, z: HILL.z, r: 7, label: 'Island summit', note: 'Every islet at once, and the reef beyond.' },
  { key: 'pier-end', kind: 'sit', x: PIER.x, z: PIER.z1 + 2.5, r: 2.5, label: 'Sit at the end of the pier', yaw: 0 },
  { key: 'hammock', kind: 'sit', x: HAMMOCK.x, z: HAMMOCK.z, r: 3, label: 'Rest by the hammocks', yaw: yawTo(Math.cos(HAMMOCK_TH), Math.sin(HAMMOCK_TH)) },
  { key: 'cove-log', kind: 'sit', x: coveBeach.x, z: coveBeach.z, r: 3, label: 'Sit on the driftwood', yaw: yawTo(Math.cos(COVE_IN + Math.PI), Math.sin(COVE_IN + Math.PI)) },
  { key: 'cafe-step', kind: 'sit', x: CAFE.x - 2.5, z: CAFE.z + CAFE.d / 2 + 1.4, r: 2.5, label: 'Sit on the café step', yaw: 0 },
  { key: 'drinks', kind: 'use', x: CAFE.x, z: CAFE.z - 0.6, r: 2.6, label: 'Order coconut drinks', mug: true },
  { key: 'lamp', kind: 'use', x: LIGHT.x - 1, z: LIGHT.z + 4.5, r: 3, label: 'Light the lighthouse lamp' },
  { key: 'lantern', kind: 'use', x: PIER.x + 2.5, z: PIER.z1 - 1, r: 2.5, label: 'Release a sky lantern' },
  { key: 'fish', kind: 'use', x: PIER.x - 2.5, z: PIER.z1 - 1, r: 2.5, label: 'Feed the fish' },
]

const zones: RealmZone[] = [
  { x: 0, z: SOUTH - 8, r: 34, name: 'Palm Beach', note: 'Warm sand, and the water the colour of glass.' },
  { x: POOL.x, z: POOL.z - 4, r: 22, name: 'Waterfall Glen', note: 'Ferns and falling water. It is cooler here.' },
  { x: LIGHT.x, z: LIGHT.z, r: 30, name: 'Lighthouse Point', note: 'Wind in your hair, the lagoon below.' },
  { x: CAVE.x, z: CAVE.z + 8, r: 30, name: 'North Cliffs', note: 'Tall rock and deep blue. Listen to the sea.' },
  { x: COVE.x, z: COVE.z, r: 18, name: 'Hidden Cove', note: 'Nobody else knows about this place.' },
  { x: ISLETS[0].x, z: ISLETS[0].z, r: 26, name: 'Heron Islet', note: 'A tiny island, just for the two of you.' },
  { x: WRECK.x, z: WRECK.z, r: 20, name: 'Wreck Shallows', note: 'Warm shallows around an old hull.' },
]

export const ISLES: RealmInfo = {
  id: 3, key: 'isles', name: 'Coral Isles',
  blurb: 'White sand, a warm turquoise lagoon, palms and a lighthouse. Swim out to the little islets.',
  spawn: { x: -2, z: SOUTH - 13, yaw: 0 },
  height, water, spots, zones,
  load: () => import('./islesScene'),
}
