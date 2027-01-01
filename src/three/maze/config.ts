// Silent Maze's maps, hunters and difficulties. Pure data: the menu, the generator, the level builder, the AI and the mode
// read it. Each map is a labyrinth with its own look (textures, light, fog), dressing and hunter; the rules are shared.
import type { GenOpts, RoomKind } from './gen'

export type Rgb = [number, number, number]
export type WallStyle = 'concrete' | 'wallpaper' | 'tile' | 'brick' | 'block' | 'stone'
export type FloorStyle = 'slab' | 'carpet' | 'lino' | 'grate' | 'dirt'
export type CeilStyle = 'panel' | 'drop' | 'rock'
export type PropKind = 'desk' | 'bench' | 'shelf' | 'crates' | 'barrels' | 'bed' | 'rack' | 'cabinet' | 'cage' | 'rocks' | 'bones'

/** how a map looks: surfaces (painted at start-up), light, fog and dressing */
export interface Theme {
  id: string
  wall: WallStyle; wallC: Rgb; band: Rgb | null; stripe: Rgb | null
  floor: FloorStyle; floorC: Rgb; floorC2: Rgb
  ceil: CeilStyle; ceilC: Rgb
  /** fog colour and density, the faint fill light (sky / ground colours) and the exposure */
  fog: string; fogD: number; sky: string; ground: string; exposure: number
  /** ceiling tubes: colour, strength, the share that works and the share of those that flicker; red emergency lamps per cell */
  tube: string; tubeI: number; tubeOn: number; flicker: number; red: number
  pipes: boolean; vines: boolean; signs: boolean
  /** blood and stains, 0..2 */
  blood: number
  door: string; frame: string
  /** what stands along the corridors */
  props: PropKind[]
}

/** the thing that hunts you on a map (speeds in m/s before difficulty and rage) */
export interface HunterDef {
  name: string; code: string
  body: 'tall' | 'beast'
  /** skin colour multiplier and size */
  tint: Rgb; scale: number
  walk: number; run: number
  /** sight (1 = 24 m toward a lit flashlight, 6.5 m in the dark), field of view (half angle, rad), hearing */
  sight: number; fov: number; hear: number
  reach: number; windup: number; recover: number; dmg: number
  /** yaw rate while running (rad/s): a low one skids wide on corners */
  turn: number
  /** seconds it keeps running after losing sight */
  persist: number
  /** seconds to get through a shut door (a short one opens it, a long one bashes it in) */
  door: number
  /** how many hunt from the start */
  count: number
}

export interface MapDef {
  id: string; name: string; tag: string; blurb: string
  /** 0 = a new random layout every run */
  seed: number
  W: number; H: number; braid: number; roomK: number; ventK: number; maxLocks: number; kinds: RoomKind[]
  /** what the access items are called (cards in a facility, keys in the ruins) */
  key: string
  theme: Theme; hunter: HunterDef
  /** other things loose down there: the porcelain one (moves unseen), the crawler (from the ducts) */
  extras: ('watcher' | 'crawler')[]
  /** the swatch on the menu card */
  swatch: [string, string]
}

const T = (t: Theme) => t
const TALL: Omit<HunterDef, 'name' | 'code' | 'tint' | 'scale'> = { body: 'tall', walk: 1.45, run: 4.2, sight: 1, fov: 1.3, hear: 1, reach: 2.1, windup: 0.5, recover: 1.4, dmg: 34, turn: 8, persist: 3, door: 0.35, count: 1 }

export const MAPS: MapDef[] = [
  {
    id: 'scp', name: 'SCP Underground Facility', tag: 'Site-19 · Level −4', key: 'keycard', seed: 0,
    blurb: 'Concrete service tunnels under a containment site. Ducts, security doors and something tall that learned the layout before you did.',
    W: 17, H: 15, braid: 0.32, roomK: 1 / 34, ventK: 1 / 45, maxLocks: 2, kinds: ['lab', 'server', 'storage', 'cells', 'office'],
    theme: T({ id: 'scp', wall: 'concrete', wallC: [0.47, 0.46, 0.445], band: [0.2, 0.26, 0.245], stripe: [0.55, 0.43, 0.16], floor: 'slab', floorC: [0.42, 0.405, 0.39], floorC2: [0.3, 0.3, 0.3], ceil: 'panel', ceilC: [0.28, 0.28, 0.27],
      fog: '#000000', fogD: 0.07, sky: '#7f8fa0', ground: '#2a2018', exposure: 1.15, tube: '#dfe9ff', tubeI: 9, tubeOn: 0.72, flicker: 0.22, red: 0.2, pipes: true, vines: false, signs: true, blood: 1, door: '#6c7570', frame: '#3a3d3e', props: ['crates', 'barrels', 'cabinet', 'bed'] }),
    hunter: { ...TALL, name: 'E-14 "Tallow"', code: 'E-14', tint: [1, 1, 1], scale: 1 },
    extras: ['crawler'], swatch: ['#2f3a36', '#c79a24'],
  },
  {
    id: 'backrooms', name: 'The Backrooms', tag: 'Level 0 · endless yellow', key: 'key', seed: 0,
    blurb: 'Damp carpet, yellow wallpaper, the hum of fluorescent lights for ever. Rooms of empty pillars. It hears you long before it sees you.',
    W: 19, H: 17, braid: 0.5, roomK: 1 / 30, ventK: 0, maxLocks: 2, kinds: ['hall', 'hall', 'hall', 'office'],
    theme: T({ id: 'backrooms', wall: 'wallpaper', wallC: [0.74, 0.66, 0.38], band: null, stripe: null, floor: 'carpet', floorC: [0.52, 0.43, 0.24], floorC2: [0.36, 0.29, 0.15], ceil: 'drop', ceilC: [0.78, 0.75, 0.62],
      fog: '#191405', fogD: 0.052, sky: '#d8c98a', ground: '#4a3c18', exposure: 1.05, tube: '#fff0bd', tubeI: 6.5, tubeOn: 0.9, flicker: 0.16, red: 0, pipes: false, vines: false, signs: false, blood: 0.15, door: '#8a7a52', frame: '#6d5f3c', props: [] }),
    hunter: { ...TALL, name: 'The Tenant', code: 'Entity', tint: [1.55, 1.4, 1.05], scale: 1.12, walk: 1.3, run: 4.45, sight: 0.8, hear: 1.55, persist: 4 },
    extras: [], swatch: ['#b8a45c', '#5c4a22'],
  },
  {
    id: 'hospital', name: 'Abandoned Hospital', tag: 'St. Aldric · Ward C', key: 'keycard', seed: 0,
    blurb: 'Tiled wards and gurneys left where they stopped. The patients stand very still while you look at them.',
    W: 17, H: 15, braid: 0.34, roomK: 1 / 26, ventK: 0, maxLocks: 2, kinds: ['ward', 'ward', 'medbay', 'office', 'storage'],
    theme: T({ id: 'hospital', wall: 'tile', wallC: [0.78, 0.8, 0.76], band: [0.34, 0.52, 0.47], stripe: [0.2, 0.3, 0.28], floor: 'lino', floorC: [0.62, 0.61, 0.56], floorC2: [0.24, 0.28, 0.27], ceil: 'drop', ceilC: [0.58, 0.58, 0.55],
      fog: '#010303', fogD: 0.075, sky: '#8fa8a0', ground: '#201a16', exposure: 1.12, tube: '#e6fff2', tubeI: 8, tubeOn: 0.55, flicker: 0.32, red: 0.12, pipes: false, vines: false, signs: true, blood: 1.6, door: '#8fa39b', frame: '#4d5a55', props: ['bed', 'cabinet', 'bed', 'crates'] }),
    hunter: { ...TALL, name: 'The Orderly', code: 'Patient 0', tint: [1.05, 0.9, 0.86], scale: 1.02, walk: 1.5, run: 4.1, sight: 1.1 },
    extras: ['watcher'], swatch: ['#9fb8ae', '#5a2a24'],
  },
  {
    id: 'industrial', name: 'Dark Industrial Maze', tag: 'Foundry 6 · sub-level', key: 'key', seed: 0,
    blurb: 'Soot-black brick, steel grating and sodium lamps that barely work. The ducts are full of something that skitters.',
    W: 17, H: 17, braid: 0.3, roomK: 1 / 32, ventK: 1 / 36, maxLocks: 2, kinds: ['storage', 'storage', 'server'],
    theme: T({ id: 'industrial', wall: 'brick', wallC: [0.42, 0.2, 0.14], band: null, stripe: null, floor: 'grate', floorC: [0.36, 0.35, 0.33], floorC2: [0.12, 0.12, 0.12], ceil: 'panel', ceilC: [0.16, 0.15, 0.14],
      fog: '#050302', fogD: 0.082, sky: '#8a6a50', ground: '#1a1008', exposure: 1.2, tube: '#ffcf8a', tubeI: 8, tubeOn: 0.48, flicker: 0.28, red: 0.35, pipes: true, vines: false, signs: true, blood: 0.8, door: '#5a4a3a', frame: '#2a2420', props: ['barrels', 'crates', 'barrels', 'shelf'] }),
    hunter: { ...TALL, name: 'The Stoker', code: 'Unit 6', tint: [0.62, 0.52, 0.46], scale: 1.05, run: 4.35, sight: 0.9, hear: 1.2 },
    extras: ['crawler'], swatch: ['#3a1e14', '#ffb050'],
  },
  {
    id: 'prison', name: 'Underground Prison', tag: 'Blackgate · Block D', key: 'keycard', seed: 0,
    blurb: 'Cell blocks, cinderblock and bars. Two wardens still walk their rounds, and they talk to each other through the walls.',
    W: 15, H: 15, braid: 0.36, roomK: 1 / 22, ventK: 1 / 60, maxLocks: 2, kinds: ['cells', 'cells', 'cells', 'office', 'storage'],
    theme: T({ id: 'prison', wall: 'block', wallC: [0.52, 0.52, 0.5], band: [0.23, 0.28, 0.36], stripe: [0.72, 0.68, 0.55], floor: 'slab', floorC: [0.38, 0.38, 0.37], floorC2: [0.3, 0.3, 0.3], ceil: 'panel', ceilC: [0.25, 0.25, 0.25],
      fog: '#000000', fogD: 0.075, sky: '#8090a8', ground: '#1e1c1a', exposure: 1.15, tube: '#dfe6ff', tubeI: 8.5, tubeOn: 0.6, flicker: 0.24, red: 0.25, pipes: true, vines: false, signs: true, blood: 1.2, door: '#50585e', frame: '#25292c', props: ['bed', 'cabinet', 'crates'] }),
    hunter: { ...TALL, name: 'The Wardens', code: 'Guard', tint: [0.9, 0.9, 0.95], scale: 1, walk: 1.35, run: 3.95, sight: 1.1, hear: 0.9, count: 2 },
    extras: [], swatch: ['#3a4452', '#c9c1a2'],
  },
  {
    id: 'lab', name: 'Abandoned Research Lab', tag: 'Kestrel Labs · Wing 3', key: 'keycard', seed: 0,
    blurb: 'White panels, broken specimen tanks, glass everywhere. Whatever they grew here got out, and its young live in the ducts.',
    W: 17, H: 15, braid: 0.34, roomK: 1 / 26, ventK: 1 / 40, maxLocks: 2, kinds: ['lab', 'lab', 'server', 'medbay', 'office'],
    theme: T({ id: 'lab', wall: 'tile', wallC: [0.84, 0.86, 0.87], band: [0.5, 0.56, 0.6], stripe: [0.3, 0.55, 0.52], floor: 'lino', floorC: [0.72, 0.74, 0.74], floorC2: [0.56, 0.6, 0.6], ceil: 'drop', ceilC: [0.66, 0.67, 0.67],
      fog: '#000305', fogD: 0.07, sky: '#a0b8c8', ground: '#141a1c', exposure: 1.1, tube: '#d2eaff', tubeI: 8.5, tubeOn: 0.62, flicker: 0.26, red: 0.15, pipes: true, vines: false, signs: true, blood: 1.1, door: '#a7b2b6', frame: '#5f6a6e', props: ['cabinet', 'crates', 'shelf'] }),
    hunter: { ...TALL, name: 'E-31 "Lazarus"', code: 'E-31', tint: [0.86, 1.0, 0.86], scale: 1.04, run: 4.25, hear: 1.1 },
    extras: ['crawler'], swatch: ['#c8d4d8', '#3d6b52'],
  },
  {
    id: 'dino', name: 'Dinosaur Hunting Maze', tag: 'Paddock Ruins · sector R', key: 'key', seed: 0,
    blurb: 'Overgrown stone corridors of a park that failed. The raptor outruns you on a straight; it skids on the corners and cannot open doors. Shut them.',
    W: 19, H: 15, braid: 0.38, roomK: 1 / 30, ventK: 0, maxLocks: 2, kinds: ['cave', 'cave', 'storage'],
    theme: T({ id: 'dino', wall: 'stone', wallC: [0.43, 0.41, 0.35], band: null, stripe: null, floor: 'dirt', floorC: [0.31, 0.25, 0.18], floorC2: [0.2, 0.16, 0.1], ceil: 'rock', ceilC: [0.2, 0.19, 0.17],
      fog: '#030602', fogD: 0.08, sky: '#8aa070', ground: '#1a1408', exposure: 1.2, tube: '#ffc88a', tubeI: 7.5, tubeOn: 0.45, flicker: 0.3, red: 0.08, pipes: false, vines: true, signs: false, blood: 1.3, door: '#6a5a3a', frame: '#3a3020', props: ['rocks', 'bones', 'crates', 'rocks'] }),
    hunter: { name: 'The Raptor', code: 'Specimen R', body: 'beast', tint: [1, 1, 1], scale: 0.85, walk: 1.8, run: 5.3, sight: 1.2, fov: 1.5, hear: 1.3, reach: 1.9, windup: 0.32, recover: 1.1, dmg: 30, turn: 3.4, persist: 3.5, door: 2.4, count: 1 },
    extras: [], swatch: ['#3d4a2a', '#8a5a2a'],
  },
]

export interface Diff {
  id: string; name: string; blurb: string
  /** hunter multipliers: speed, sight, hearing, damage, how quickly it reacts, how long it keeps chasing blind */
  speed: number; sight: number; hear: number; dmg: number; react: number; persist: number
  /** seconds before the hunter starts to move; seconds until it reaches full aggression */
  grace: number; ramp: number
  /** seconds between the times it senses where you are (at no rage, at full rage) */
  sense: [number, number]
  /** seconds until another hunter wakes (0 = never) */
  second: number
  /** flashlight drain per second (1 = a full battery), seconds of sprint on a full bar */
  drain: number; sprint: number
  /** a faint fill light so the dark is never quite black (hemisphere light intensity) */
  ambient: number
  /** pickups for a 17×15 maze, and what you start with */
  items: { battery: number; medkit: number; cell: number; boost: number }; kit: { battery: number; medkit: number; cell: number; boost: number }
  /** the extras: the porcelain one's rush and snap, the crawler's hunt speed, bite and lurk */
  watch: number; snap: number; crawl: number; bite: number; lurk: [number, number]
}
export const DIFFS: Diff[] = [
  { id: 'survivor', name: 'Survivor', blurb: 'More supplies, a slower hunter, time to learn the maze.', speed: 0.88, sight: 0.85, hear: 0.8, dmg: 0.7, react: 0.75, persist: 0.8, grace: 14, ramp: 600, sense: [110, 55], second: 0,
    drain: 1 / 260, sprint: 7.5, ambient: 0.05, items: { battery: 6, medkit: 4, cell: 5, boost: 4 }, kit: { battery: 1, medkit: 1, cell: 3, boost: 1 }, watch: 4.4, snap: 40, crawl: 3.6, bite: 12, lurk: [32, 50] },
  { id: 'hunted', name: 'Hunted', blurb: 'The intended experience. It gets faster the longer you last.', speed: 1, sight: 1, hear: 1, dmg: 1, react: 1, persist: 1, grace: 8, ramp: 420, sense: [80, 35], second: 300,
    drain: 1 / 190, sprint: 6, ambient: 0.032, items: { battery: 5, medkit: 3, cell: 4, boost: 3 }, kit: { battery: 1, medkit: 0, cell: 2, boost: 1 }, watch: 5.4, snap: 55, crawl: 4.2, bite: 18, lurk: [22, 38] },
  { id: 'nightmare', name: 'Nightmare', blurb: 'It hears everything, it never tires, and it is not alone for long.', speed: 1.1, sight: 1.15, hear: 1.3, dmg: 1.35, react: 1.4, persist: 1.35, grace: 4, ramp: 300, sense: [60, 25], second: 150,
    drain: 1 / 140, sprint: 5, ambient: 0.018, items: { battery: 3, medkit: 2, cell: 3, boost: 2 }, kit: { battery: 0, medkit: 0, cell: 1, boost: 0 }, watch: 6.4, snap: 80, crawl: 4.9, bite: 25, lurk: [14, 28] },
]

/** the generator's options for a map at a difficulty (the layout depends only on the map and seed) */
export function genOpts(f: MapDef, d: Diff, seed: number): GenOpts {
  return { W: f.W, H: f.H, seed, braid: f.braid, roomK: f.roomK, ventK: f.ventK, maxLocks: f.maxLocks, kinds: f.kinds, items: d.items, lampK: f.id === 'backrooms' ? 2.4 : 1 }
}

export const ZONES = ['Zone A', 'Zone B', 'Zone C', 'Zone D · Exit']
