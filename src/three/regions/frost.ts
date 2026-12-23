// Frostcrown and Alpenrose (north-east corner): plain data for the main bundle. The meshes are frostScene.ts (lazy).
import type { RealmSpot } from '../realms/types'

/** a flat, dry landing pad just west of Alpenrose, clear of the road, the railway and the station */
export const FROST_HELIPAD = { x: 217, z: -225, yaw: 0.6 }
/** where the jeep waits in Alpenrose: beside the mountain road, facing east along it */
export const JEEP_SPOT = { x: 240, z: -273, yaw: Math.PI / 2 }
/** stand here to look through the observatory's telescope (it is one metre ahead, along yaw, aimed at the sky) */
export const TELESCOPE = { x: 277.9, z: -280, yaw: -1.09 }
/** the secret meltwater falls on the cliff behind the observatory (its foot is on the observatory's shoulder) */
export const WATERFALL = { x: 299.5, z: -288.4 }
/** the village fountain on Alpenrose's little square */
export const FOUNTAIN = { x: 228, z: -253 }

export const FROST_SPOTS: RealmSpot[] = [
  { key: 'telescope', x: TELESCOPE.x, z: TELESCOPE.z, r: 1.8, kind: 'use', label: 'Look through the telescope' },
  { key: 'valley-bench', x: 273, z: -287, r: 1.6, kind: 'sit', label: 'Sit and watch the valley', yaw: -1.09 },
  { key: 'fountain', x: FOUNTAIN.x, z: FOUNTAIN.z + 1.9, r: 1.6, kind: 'sit', label: 'Sit by the fountain', yaw: 0 },
  { key: 'hidden-falls', x: 296, z: -286.8, r: 2.2, kind: 'find', label: 'The hidden falls', note: 'Behind the observatory, a ribbon of meltwater nobody told you about.' },
  { key: 'wayside-shrine', x: 258, z: -246, r: 2, kind: 'find', label: 'A wayside shrine', note: 'A little shrine with fresh edelweiss in a jar. Someone still walks up here.' },
  { key: 'old-sled', x: 291, z: -266, r: 2, kind: 'find', label: 'An old wooden sled', note: 'Its runners are worn silver. The winters here were long, and happy.' },
]
