// Hayfield (the farmland in the south-west corner): where things stand and what there is to do. Plain data, in the main bundle,
// so the HUD and the game can read it before the meshes (farmScene.ts, a lazy chunk) exist.
import type { RealmSpot } from '../realms/types'
import { FARMSTEAD, MILL_HILL } from '../outer'

/** the big red barn: centre, size (w along x, d along z), doors on its south (+z) face */
export const BARN = { x: FARMSTEAD.x + 2, z: FARMSTEAD.z - 10, w: 16, d: 11, yaw: 0 }
export const FARMHOUSE = { x: FARMSTEAD.x - 16, z: FARMSTEAD.z - 14, w: 9, d: 7, yaw: 0 }
export const SILOS = [{ x: FARMSTEAD.x + 17, z: FARMSTEAD.z - 16, r: 2.2, h: 10 }, { x: FARMSTEAD.x + 17, z: FARMSTEAD.z - 8, r: 2.2, h: 8.5 }]
/** the cows' paddock (a fenced rectangle east of the yard) */
export const PADDOCK = { x: FARMSTEAD.x + 31, z: FARMSTEAD.z + 7, w: 14, d: 18 }
/** three windmills along the crest of the mill hill; `face` is the way their sails look */
export const MILLS = [{ x: MILL_HILL.x, z: MILL_HILL.z }, { x: MILL_HILL.x + 9, z: MILL_HILL.z + 8 }, { x: MILL_HILL.x - 9, z: MILL_HILL.z - 8 }].map((m) => ({ ...m, face: 0.75 }))
export const SCARECROW = { x: -276, z: 190 }
/** a row of hay bales to sit on, by the yard */
export const HAY_SEAT = { x: FARMSTEAD.x - 4, z: FARMSTEAD.z + 9, yaw: Math.PI }
export const BELL = { x: FARMSTEAD.x - 9, z: FARMSTEAD.z + 2 }

export const FARM_HELIPAD = { x: -246, z: 212, yaw: 0 }
/** where the tractor waits, beside the barn doors */
export const TRACTOR_SPOT = { x: FARMSTEAD.x + 8, z: FARMSTEAD.z + 2, yaw: Math.PI / 2 }
/** open pasture for the hot-air balloon (flat, no crops, clear of the rail and roads) */
export const BALLOON_FIELD = { x: -346, z: 156 }

export const FARM_SPOTS: RealmSpot[] = [
  { key: 'farm-scarecrow', x: SCARECROW.x, z: SCARECROW.z, r: 2.6, kind: 'find', label: 'The scarecrow', note: 'A scarecrow in a straw hat. The crows sit on its arms anyway.' },
  { key: 'farm-millhill', x: MILL_HILL.x, z: MILL_HILL.z + 4, r: 3.5, kind: 'find', label: 'Windmill hill', note: 'Three windmills turning slowly. You can hear the sails swish.' },
  { key: 'farm-hayloft', x: BARN.x, z: BARN.z + BARN.d / 2 + 1.5, r: 2.4, kind: 'find', label: 'The hayloft', note: 'The barn smells of hay and summer. Swallows dart in and out.' },
  { key: 'farm-sunflowers', x: -248, z: 182, r: 3, kind: 'find', label: 'Sunflower field', note: 'Every sunflower is turned the same way, like they agreed on it.' },
  { key: 'farm-hay', x: HAY_SEAT.x, z: HAY_SEAT.z, r: 2, kind: 'sit', label: 'Sit on the hay bales', yaw: HAY_SEAT.yaw },
  { key: 'farm-millbench', x: MILL_HILL.x - 3, z: MILL_HILL.z + 6, r: 2, kind: 'sit', label: 'Sit and watch the sails', yaw: Math.PI * 0.9 },
  { key: 'farm-bell', x: BELL.x, z: BELL.z + 1.2, r: 2, kind: 'use', label: 'Ring the farm bell' },
  { key: 'farm-cows', x: PADDOCK.x - PADDOCK.w / 2 - 1.2, z: PADDOCK.z, r: 2.4, kind: 'use', label: 'Say hello to the cows' },
]
