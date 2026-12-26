// Meadowbrook Dairy's ground plan: where every building, pasture, trough and stall stands, in world coordinates (the farm
// is laid square to the map, its barns' open fronts facing south). Plain data in the main bundle, imported by the game
// before the terrain is built: it levels pads under the buildings, keeps crops and grass off them, adds the farm lanes,
// and tells the HUD what is within reach. The meshes are a lazy chunk (scene.ts) built only when someone comes near.
// It sits in Hayfield's open south-west, between the railway and the walkable edge, across the line from Hayfield station.
import { addFlat, addWalk, CROP_FREE } from '../terrain'
import { KEEP_CLEAR, NO_GRASS } from '../landmarks'
import { BARN_CAP } from '../../farm/data'
import { ZONES } from '../village'

export interface Rect { x0: number; x1: number; z0: number; z1: number }
const R = (x0: number, x1: number, z0: number, z1: number): Rect => ({ x0, x1, z0, z1 })
export const inRect = (r: Rect, x: number, z: number, m = 0) => x > r.x0 - m && x < r.x1 + m && z > r.z0 - m && z < r.z1 + m
export const rectC = (r: Rect) => ({ x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 })

/** the whole farm (streaming centre and the zone that names it) */
export const DAIRY = { x: -276, z: 305, name: 'Meadowbrook Dairy', loadR: 240, unloadR: 300 }
/** everything the farm covers: no crops in here */
export const DAIRY_BOX = R(-356, -174, 255, 360)

/** the cow barn: west end fixed, it grows east with each level; open front (south) with the feed fence along it */
export const BARN = { x0: -346, z0: 262, z1: 276, len: [16, 24, 34, 46] }
export const barnRect = (lvl: number) => R(BARN.x0, BARN.x0 + BARN.len[lvl], BARN.z0, BARN.z1)
/** the feed trough runs along the barn's front, outside, at this z */
export const FEED_Z = 277.6
export const PARLOUR = R(-344, -332, 292.5, 301.5)
export const MILKROOM = R(-330, -323, 293, 301)
export const HAYBARN = R(-310, -298, 286, 296)
export const OFFICE = R(-291.5, -282.5, 289.5, 296.5)
export const SHOP = R(-278, -274, 298, 301)
export const CALVES = R(-340, -328, 307, 317)
export const FACTORY = [R(-323, -309, 308, 320), R(-309, -299, 308, 320), R(-323, -311, 320, 326)] // level 1, the level 2 wing, the level 3 cheese cellar
export const STORE = [R(-293, -285, 307.5, 315.5), R(-293, -281, 307.5, 315.5), R(-293, -277, 307.5, 315.5), R(-293, -273, 306.5, 316.5)] // by level
export const BAY = { x: -268, z: 311, yaw: Math.PI } // where the van waits, nose to the north
export const MARKET = R(-263, -249, 317, 327)
export const WATER_TOWER = { x: -350, z: 285 }
export const PUMP = { x: -337, z: 282 }
export const YARD_TROUGH = { x: -331, z: 282.5, yaw: 0 }
/** pastures by land level; each has a gate (on its north side) and a water trough */
export const PASTURES: { r: Rect; gate: { x: number; z: number }; trough: { x: number; z: number } }[] = [
  { r: R(-306, -276, 326, 346), gate: { x: -291, z: 326 }, trough: { x: -280, z: 329 } },
  { r: R(-272, -242, 330, 350), gate: { x: -257, z: 330 }, trough: { x: -246, z: 333 } },
  { r: R(-238, -208, 324, 348), gate: { x: -223, z: 324 }, trough: { x: -212, z: 327 } },
  { r: R(-204, -180, 326, 348), gate: { x: -192, z: 326 }, trough: { x: -184, z: 329 } },
]
/** where the tractor and hay wagon are parked */
export const TRACTOR_AT = { x: -295, z: 299, yaw: -Math.PI / 2 }

/** the stall each animal sleeps in: rows of cubicles inside the barn (two rows from the big barn), heads to the walls */
export function stalls(lvl: number) {
  const L = BARN.len[lvl], rows = lvl >= 2 ? 2 : 1, per = Math.floor((L - 2) / 1.25), out: { x: number; z: number; yaw: number }[] = []
  for (let r = 0; r < rows; r++) for (let i = 0; i < per; i++) out.push({ x: BARN.x0 + 1.6 + i * 1.25, z: r === 0 ? BARN.z0 + 1.8 : BARN.z0 + 6.4, yaw: r === 0 ? Math.PI : Math.PI })
  return out.slice(0, Math.max(BARN_CAP[lvl], 8))
}
/** a place at the feed fence for each animal that comes to eat */
export const feedSlot = (i: number, lvl: number) => ({ x: BARN.x0 + 1.4 + ((i * 1.15) % (BARN.len[lvl] - 2.4)), z: FEED_Z - 1.4, yaw: 0 })

/** things to do on the farm, by where you stand */
export type SpotKind = 'hay' | 'trough' | 'pump' | 'barn' | 'parlour' | 'milkroom' | 'factory' | 'store' | 'bay' | 'market' | 'office' | 'shop' | 'calves'
export interface Spot { kind: SpotKind; x: number; z: number; r: number; label: string }
export const SPOTS: Spot[] = [
  { kind: 'hay', x: -304, z: 284.6, r: 3.2, label: 'Hay barn' },
  { kind: 'trough', x: -337, z: 279.6, r: 3.4, label: 'Feed trough' },
  { kind: 'trough', x: -318, z: 279.6, r: 3.4, label: 'Feed trough' },
  { kind: 'pump', x: PUMP.x, z: PUMP.z + 1.1, r: 2.2, label: 'Water pump' },
  { kind: 'barn', x: -338, z: 271, r: 4.2, label: 'Stalls' },
  { kind: 'parlour', x: -338, z: 291, r: 3, label: 'Milking parlour' },
  { kind: 'milkroom', x: -326.5, z: 291.6, r: 2.6, label: 'Milk tank' },
  { kind: 'factory', x: -316, z: 306.4, r: 3.4, label: 'Dairy factory' },
  { kind: 'store', x: -289, z: 305.8, r: 3, label: 'Cold store' },
  { kind: 'bay', x: -271.5, z: 308, r: 3.6, label: 'Delivery bay' },
  { kind: 'market', x: -256, z: 315.4, r: 3.6, label: 'Livestock market' },
  { kind: 'office', x: -287, z: 298.2, r: 2.6, label: 'Farm office' },
  { kind: 'shop', x: -276, z: 302.4, r: 2.4, label: 'Farm shop' },
  { kind: 'calves', x: -334, z: 305.6, r: 2.8, label: 'Calf pen' },
]

/* ---------------- shaping the land (at load, before the terrain is built) ---------------- */
addFlat(-323, 271, 25, 8) // the barn and its yard
addFlat(-333, 297, 10, 6); addFlat(-304, 291, 8, 5); addFlat(-287, 293, 6, 5); addFlat(-310, 316, 14, 6); addFlat(-283, 311, 10, 5); addFlat(-256, 322, 8, 5); addFlat(-334, 312, 7, 4)
for (const r of [barnRect(3), PARLOUR, MILKROOM, HAYBARN, OFFICE, SHOP, ...FACTORY, STORE[3], MARKET]) NO_GRASS.push((x, z) => inRect(r, x, z, 0.8))
NO_GRASS.push((x, z) => z > FEED_Z - 1 && z < FEED_Z + 2.4 && x > BARN.x0 - 1 && x < BARN.x0 + BARN.len[3] + 1) // the trampled apron at the feed fence
CROP_FREE.push((x, z) => inRect(DAIRY_BOX, x, z))
KEEP_CLEAR.push({ x: -323, z: 285, r: 34 }, { x: -290, z: 312, r: 22 })
// farm lanes: from Hayfield station across the yard to the factory, the bay, the market and the pastures
addWalk([[-262, 268], [-275, 280], [-292, 283], [-312, 283], [-334, 285]])
addWalk([[-292, 283], [-296, 300], [-300, 304], [-316, 305], [-332, 305]])
addWalk([[-296, 300], [-280, 304], [-266, 306], [-257, 314]])
addWalk([[-266, 306], [-268, 320], [-291, 323], [-257, 328], [-223, 321], [-192, 323]])
ZONES.push({ name: DAIRY.name, note: 'Meadowbrook Dairy. Cows lowing, the smell of hay, a farm that could be yours.', x: DAIRY.x - 20, z: DAIRY.z - 5, r: 62 })
