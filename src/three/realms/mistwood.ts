// Mistwood: an old enchanted forest in a bowl of steep ridges. Soft rolling floor, a giant hollow tree in the middle, a ravine
// across the north crossed by a rope bridge, a rock knoll with a crystal grotto inside, a cliff whose waterfall hides a cave,
// a moonwell, a stone circle, and a narrow cleft behind roots that leads out to a glade where a stone giant sleeps.
// Caves are carved into the heightfield (walkable floor, steep walls); the scene puts a rock roof over them.
import type { RealmInfo } from './types'
import { fbm, mix, smoothstep, vnoise } from '../noise'

const floorAt = (x: number, z: number) => 2.2 * fbm(x * 0.018, z * 0.018, 2) + 0.5 * vnoise(x * 0.07 + 3, z * 0.07)

/** flat pads blended into the floor: r flat, R where the blend ends */
const pad = (x: number, z: number, r: number, R: number) => ({ x, z, r, R, y: floorAt(x, z) })
export const HOLLOW_TREE = { ...pad(0, 0, 10, 16), outer: 8, inner: 5.5 }
export const MOONWELL = { ...pad(-70, 25, 7, 12), w: 4.5 }
export const FALLS_POOL = { ...pad(-60, -129, 14, 18), w: 8 }
export const STONES = { ...pad(70, 70, 13, 18), ring: 11 }
const PADS = [HOLLOW_TREE, MOONWELL, FALLS_POOL, STONES]

/** the rock knoll with the crystal grotto: tunnel along z = 10 from the west, chamber at its end */
export const KNOLL = { x: 125, z: 10, r: 30, h: 16, tx0: 95, tw: 2.6, cx: 128, cr: 7 }
/** the waterfall cliff (a rock block); the falls drop off its south face at x = -60 and a cave runs in behind them */
export const MASSIF = { x0: -90, x1: -30, z0: -185, z1: -138, h: 24, cx: -60, tz0: -147, tw: 2.6, chz: -151, cr: 6 }
/** the ravine across the north: centre line z(x), wall-to-wall, shallowing to a gully at its east end */
export const ravineZ = (x: number) => -95 + 7 * Math.sin(x * 0.021)
const ravineD = (x: number) => 13 * (1 - smoothstep(110, 160, x))
export const BRIDGE = { x0: 27.6, x1: 32.4, x: 30, z0: ravineZ(30) - 10, z1: ravineZ(30) + 10, a: 0, b: 0 }
/** the rim: walkable bowl radius (wobbled), and the hidden cleft out to the giant's glade */
const RIM = 200
export const GLADE = { x: -238, z: -50, r: 20 }
export const CLEFT = { ax: -186, az: -38, bx: -222, bz: -46, w: 2.8 }

function segDist(x: number, z: number, ax: number, az: number, bx: number, bz: number) {
  const vx = bx - ax, vz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)))
  return Math.hypot(x - ax - vx * t, z - az - vz * t)
}
/** knoll and massif carving: 1 on rock, 0 inside a tunnel or chamber (steep walls) */
const carve = (c: number) => 1 - smoothstep(-1.2, 0.4, c)

function ground(x: number, z: number) {
  let h = floorAt(x, z)
  for (const p of PADS) {
    const dx = x - p.x, dz = z - p.z
    if (dx > -p.R && dx < p.R && dz > -p.R && dz < p.R) { const d = Math.hypot(dx, dz); if (d < p.R) h = mix(h, p.y, smoothstep(p.R, p.r, d)) }
  }
  // pools: the moonwell and the falls pool are bowls in their pads
  { const d = Math.hypot(x - MOONWELL.x, z - MOONWELL.z); if (d < MOONWELL.w) h -= 1.2 * (1 - (d / MOONWELL.w) ** 2) }
  { const d = Math.hypot(x - FALLS_POOL.x, z - FALLS_POOL.z); if (d < FALLS_POOL.w) h -= 1.7 * (1 - (d / FALLS_POOL.w) ** 2) }
  // the knoll and its grotto
  { const dx = x - KNOLL.x, dz = z - KNOLL.z
    if (dx > -KNOLL.r && dx < KNOLL.r && dz > -KNOLL.r && dz < KNOLL.r) {
      const d = Math.hypot(dx, dz)
      if (d < KNOLL.r) {
        const tun = x > KNOLL.tx0 && x < KNOLL.cx ? KNOLL.tw - Math.abs(dz) : -9
        h += KNOLL.h * smoothstep(KNOLL.r, KNOLL.r - 9, d) * (1 + 0.15 * vnoise(x * 0.2, z * 0.2)) * carve(Math.max(tun, KNOLL.cr - Math.hypot(x - KNOLL.cx, dz)))
      }
    } }
  // the waterfall cliff and the cave behind the falls
  if (x > MASSIF.x0 && x < MASSIF.x1 && z > MASSIF.z0 && z < MASSIF.z1) {
    const inside = Math.min(x - MASSIF.x0, MASSIF.x1 - x, z - MASSIF.z0, MASSIF.z1 - z)
    const tun = z > MASSIF.tz0 ? MASSIF.tw - Math.abs(x - MASSIF.cx) : -9
    h += (MASSIF.h + 3 * vnoise(x * 0.15, z * 0.15)) * smoothstep(0, 4, inside) * carve(Math.max(tun, MASSIF.cr - Math.hypot(x - MASSIF.cx, z - MASSIF.chz)))
  }
  // the ravine
  if (z > -115 && z < -75 && x < 160) {
    const dz = Math.abs(z - ravineZ(x))
    if (dz < 8) h -= ravineD(x) * (1 - smoothstep(3, 8, dz))
  }
  // the rim of ridges, with the cleft and the glade let into it
  const r2 = x * x + z * z
  if (r2 > 188 * 188) {
    let o = Math.sqrt(r2) - RIM - 12 * (fbm(x * 0.012 + 7, z * 0.012 - 3, 2) - 0.5)
    if (x < -170 && z > -90 && z < -10) o = Math.min(o, Math.hypot(x - GLADE.x, z - GLADE.z) - GLADE.r, segDist(x, z, CLEFT.ax, CLEFT.az, CLEFT.bx, CLEFT.bz) - CLEFT.w)
    if (o > 0) { const cap = 42 + 26 * vnoise(x * 0.012, z * 0.012); h += Math.min(2.3 * o, cap) + (2.3 * o > cap ? 8 * fbm(x * 0.03, z * 0.03, 2) : 0) }
  }
  return h
}
BRIDGE.a = ground(BRIDGE.x, BRIDGE.z0); BRIDGE.b = ground(BRIDGE.x, BRIDGE.z1)
/** the rope bridge's walking line: straight between its two ends with a gentle sag */
export const bridgeY = (z: number) => { const u = (z - BRIDGE.z0) / (BRIDGE.z1 - BRIDGE.z0); return mix(BRIDGE.a, BRIDGE.b, u) - 0.8 * Math.sin(Math.PI * u) }

function height(x: number, z: number) {
  const h = ground(x, z)
  if (x >= BRIDGE.x0 && x <= BRIDGE.x1 && z >= BRIDGE.z0 && z <= BRIDGE.z1) return Math.max(h, bridgeY(z))
  return h
}

function water(x: number, z: number) {
  const mx = x - MOONWELL.x, mz = z - MOONWELL.z
  if (mx * mx + mz * mz < (MOONWELL.w + 0.5) ** 2) return MOONWELL.y - 0.12
  const fx = x - FALLS_POOL.x, fz = z - FALLS_POOL.z
  if (fx * fx + fz * fz < (FALLS_POOL.w + 0.5) ** 2) return FALLS_POOL.y - 0.15
  if (z > -110 && z < -78 && x < 140) { const zr = ravineZ(x); if (Math.abs(z - zr) < 4) return floorAt(x, zr) - ravineD(x) + 0.35 }
  return -Infinity
}

const toYaw = (dx: number, dz: number) => Math.atan2(dx, dz)

export const MISTWOOD: RealmInfo = {
  id: 6, key: 'mistwood', name: 'Mistwood', seasonal: true,
  blurb: 'An old misty forest of giant trees and glowing mushrooms, with a crystal cave and a secret behind the waterfall.',
  spawn: { x: 0, z: 70, yaw: Math.PI },
  weather: 'mist',
  height, water,
  spots: [
    { key: 'stoneCircle', kind: 'find', x: 70, z: 70, r: 8, label: 'Ancient stone circle', note: 'The stones have stood here longer than anyone remembers.' },
    { key: 'fairyRing', kind: 'find', x: -60, z: 95, r: 4, label: 'Fairy ring', note: 'A perfect ring of mushrooms. Step softly.' },
    { key: 'hollowTree', kind: 'find', x: 0, z: -1, r: 3, label: 'Inside the hollow tree', note: 'Warm and dry, like the tree is holding you.' },
    { key: 'grotto', kind: 'find', x: KNOLL.cx, z: KNOLL.z, r: 5, label: 'Crystal grotto', note: 'The crystals hum very quietly.' },
    { key: 'fallsCave', kind: 'find', x: MASSIF.cx, z: MASSIF.chz, r: 4, label: 'Cave behind the falls', note: 'The world sounds soft through the water.' },
    { key: 'giant', kind: 'find', x: GLADE.x, z: GLADE.z, r: 8, label: 'The sleeping stone giant', note: 'Moss for a blanket. Best not to wake him.' },
    { key: 'rootPath', kind: 'find', x: -192, z: -39, r: 3, label: 'Hidden path behind the roots', note: 'The roots part just enough to let you through.' },
    { key: 'bridge', kind: 'find', x: BRIDGE.x, z: ravineZ(BRIDGE.x), r: 2.5, label: 'Rope bridge', note: 'It sways a little. Hold on to each other.' },
    { key: 'owl', kind: 'find', x: -241, z: -37, r: 4, label: 'The owl tree', note: 'Two round eyes blink at you from the branches.' },
    { key: 'log', kind: 'sit', x: -25, z: 52, r: 1.6, label: 'Sit on the mossy log', yaw: Math.PI },
    { key: 'moonwellSit', kind: 'sit', x: -64, z: 30, r: 1.6, label: 'Sit by the moonwell', yaw: toYaw(-6, -5) },
    { key: 'fallsSit', kind: 'sit', x: -52, z: -121, r: 1.6, label: 'Sit by the falls', yaw: toYaw(-8, -16) },
    { key: 'gladeSit', kind: 'sit', x: -226, z: -44, r: 1.6, label: 'Sit with the giant', yaw: -Math.PI / 2 },
    { key: 'wisps', kind: 'use', x: 40, z: -45, r: 4, label: 'Wake the wisps' },
    { key: 'moonwell', kind: 'use', x: MOONWELL.x, z: MOONWELL.z + 5, r: 3, label: 'Touch the moonwell' },
    { key: 'chimes', kind: 'use', x: STONES.x, z: STONES.z, r: 3, label: 'Play the stone chimes' },
    { key: 'crystals', kind: 'use', x: KNOLL.cx - 2, z: KNOLL.z, r: 4, label: 'Wake the crystals' },
  ],
  zones: [
    { x: 0, z: 0, r: 40, name: 'Heartwood', note: 'The oldest tree in the forest, and it is hollow.' },
    { x: 70, z: 70, r: 22, name: 'The Stone Circle', note: 'Old stones in a quiet ring.' },
    { x: -70, z: 25, r: 18, name: 'Moonwell', note: 'A still spring that remembers the moon.' },
    { x: -60, z: -132, r: 28, name: 'Mossfall', note: 'Listen: a waterfall, somewhere close.' },
    { x: 118, z: 10, r: 24, name: 'Crystal Knoll', note: 'Something glimmers inside the rock.' },
    { x: GLADE.x, z: GLADE.z, r: 24, name: "Giant's Glade", note: 'A hidden glade, very still.' },
  ],
  load: () => import('./mistwoodScene'),
}
