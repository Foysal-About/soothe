// The contract every place round the meadow (realm) follows. Each stands on its own 700 m tile of the one big map (atlas.ts
// says where, and cuts a mountain pass in from the meadow): its land is analytic (cheap, in the main bundle, so walking,
// swimming and the partner's body all work at once) and its meshes are a lazy chunk streamed in when you come near and thrown
// away when you leave (travel.ts). Coordinates here are local to the tile, centred on the origin and inside ±350 m (past 290 m
// the land is eased into the mountains); give each place a natural rim (mountains, cliffs or open sea) well inside that.
import type * as THREE from 'three'
import type { Solid } from '../vegetation'
import type { Sphere } from '../camera'
import type { Weather } from '../../settings'

export interface RealmLand {
  /** where you stand: the ground, plus any walkable floor, deck, bridge or stairs (keep it fast: called many times a frame) */
  height(x: number, z: number): number
  /** water surface at x,z, or -Infinity where there is none (deeper than 0.95 m you swim) */
  water(x: number, z: number): number
}

export interface RealmInfo extends RealmLand {
  /** wire value: stable forever, 1..15, never reused */
  id: number
  key: string
  name: string
  /** one line on the travel card */
  blurb: string
  spawn: { x: number; z: number; yaw: number }
  /** a weather this place always has on your screen (snow in the peaks); otherwise the shared sky */
  weather?: Weather
  /** follows the shared season (its ground and trees turn; see `seasonal` in vegetation.ts); places like the peaks or the isles do not */
  seasonal?: boolean
  /** a weather this place takes in a given season when it has no fixed one (snow in the valley in winter) */
  seasonWeather?: Partial<Record<'spring' | 'summer' | 'autumn' | 'winter', Weather>>
  /** what there is to find and do here (plain data, so tests and the HUD can read it before the meshes exist) */
  spots: RealmSpot[]
  zones: RealmZone[]
  /** the meshes, fetched on arrival */
  load: () => Promise<{ build: (q: RealmQuality) => RealmScene }>
}

export interface RealmQuality { mobile: boolean; trees: number }

/**
 * Something to do at a spot. `find`: walked onto, it is discovered (once, written in the journal; the game draws the sparkle).
 * `sit`: a chip that sits you down facing `yaw` (two seats side by side). `use`: a chip that runs `use` on both screens.
 */
export interface RealmSpot {
  /** unique inside the realm; a find's key is what the journal keeps, a use spot's key names its action in `RealmScene.actions` */
  key: string
  x: number; z: number
  /** how close counts (metres) */
  r: number
  kind: 'find' | 'sit' | 'use'
  /** chip text for sit/use ("Ring the bell"), the discovery's name for find ("Hidden falls cave") */
  label: string
  /** find: a short line said when discovered */
  note?: string
  /** sit: the way you face once seated */
  yaw?: number
  /** use: also hands the presser a warm mug (cafés, tea houses) */
  mug?: boolean
}

/** a named area: entering it says `note` once and adds `name` to the journal's places */
export interface RealmZone { x: number; z: number; r: number; name: string; note: string }

export interface RealmScene {
  group: THREE.Group
  /** circle colliders for people and the camera boom (trunks, posts, walls as rows of circles) */
  solids: Solid[]
  /** foliage the camera boom keeps out of (optional) */
  canopies?: Sphere[]
  /** where butterflies like to be (optional) */
  flowers?: THREE.Vector3[]
  /** the `use` spots' actions by key: animate the scene and return the line to show. `who` is 'pal' when it is your partner's press replayed on this screen */
  actions: Record<string, (who: 'me' | 'pal') => string>
  /** per frame while you are here: me = the player's position, night 0..1 */
  update?(dt: number, t: number, me: THREE.Vector3, night: number): void
}
