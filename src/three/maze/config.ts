// Site Umbra's facilities and difficulties. Pure data: the menu, the generator and the AI read it.
import type { GenOpts, RoomKind } from './gen'

export interface Facility {
  id: string; name: string; sector: string; blurb: string
  /** 0 = a new random seed every run */
  seed: number
  W: number; H: number; braid: number; roomK: number; ventK: number; maxLocks: number; kinds: RoomKind[]
}
export const FACILITIES: Facility[] = [
  { id: 'holding', name: 'Holding Wing', sector: 'Level −2', blurb: 'Cell blocks and narrow service halls. The smallest wing, and the one that knows you best.', seed: 31307, W: 13, H: 13, braid: 0.55, roomK: 1 / 22, ventK: 1 / 50, maxLocks: 2, kinds: ['cells', 'cells', 'storage', 'office', 'medbay'] },
  { id: 'labs', name: 'Research Labs', sector: 'Level −4', blurb: 'Glass-walled labs, server rooms and long dark corridors between them.', seed: 44207, W: 17, H: 15, braid: 0.4, roomK: 1 / 24, ventK: 1 / 42, maxLocks: 2, kinds: ['lab', 'lab', 'server', 'office', 'medbay', 'storage'] },
  { id: 'deep', name: 'Deep Containment', sector: 'Level −7', blurb: 'A sprawling maze of vents and dead ends. Everything down here is awake.', seed: 90917, W: 21, H: 19, braid: 0.28, roomK: 1 / 26, ventK: 1 / 34, maxLocks: 3, kinds: ['cells', 'lab', 'server', 'storage', 'medbay'] },
  { id: 'random', name: 'Unmapped Sector', sector: 'Level ?', blurb: 'A different layout every time you go down.', seed: 0, W: 17, H: 17, braid: 0.38, roomK: 1 / 25, ventK: 1 / 40, maxLocks: 2, kinds: ['lab', 'office', 'storage', 'cells', 'server', 'medbay'] },
]

export interface Diff {
  id: string; name: string; blurb: string
  /** the tall one: walk, chase (m/s), sight and hearing multipliers, how quickly it reacts, chance it checks a locker it passes */
  walk: number; chase: number; sight: number; hear: number; react: number; check: number
  /** how long it keeps chasing after losing sight (s) */
  persist: number
  /** damage: claw, snap (the porcelain one), bite (the crawler) */
  hit: number; snap: number; bite: number
  /** the porcelain one's rush and the crawler's hunt speed (m/s); seconds the crawler lurks between hunts */
  watch: number; crawl: number; lurk: [number, number]
  /** flashlight drain per second (1 = a full battery), seconds of sprint on a full stamina bar */
  drain: number; sprint: number
  /** faint ambient light so the dark is never quite black (hemisphere light intensity) */
  ambient: number
  /** pickups for a 17×15 facility, and what you start with */
  items: { battery: number; medkit: number; cell: number }; kit: { battery: number; medkit: number; cell: number }
  /** a safe room holds its seal this long (s); the tall one waits this long before it starts to roam */
  safe: number; grace: number
}
export const DIFFS: Diff[] = [
  { id: 'survivor', name: 'Survivor', blurb: 'More supplies, slower hunters. Still not safe.', walk: 1.25, chase: 3.7, sight: 0.85, hear: 0.8, react: 0.75, check: 0.12, persist: 0.8, hit: 24, snap: 40, bite: 12, watch: 4.4, crawl: 3.6, lurk: [32, 50], drain: 1 / 260, sprint: 7.5, ambient: 0.05, items: { battery: 7, medkit: 4, cell: 4 }, kit: { battery: 1, medkit: 1, cell: 2 }, safe: 60, grace: 32 },
  { id: 'operative', name: 'Operative', blurb: 'The intended experience.', walk: 1.45, chase: 4.15, sight: 1, hear: 1, react: 1, check: 0.25, persist: 1, hit: 34, snap: 55, bite: 18, watch: 5.4, crawl: 4.2, lurk: [22, 38], drain: 1 / 190, sprint: 6, ambient: 0.032, items: { battery: 5, medkit: 3, cell: 3 }, kit: { battery: 1, medkit: 0, cell: 1 }, safe: 45, grace: 20 },
  { id: 'nightmare', name: 'Nightmare', blurb: 'It hears everything. Your light will not last.', walk: 1.65, chase: 4.55, sight: 1.15, hear: 1.3, react: 1.4, check: 0.42, persist: 1.35, hit: 45, snap: 80, bite: 25, watch: 6.4, crawl: 4.9, lurk: [14, 28], drain: 1 / 140, sprint: 5, ambient: 0.018, items: { battery: 3, medkit: 2, cell: 2 }, kit: { battery: 0, medkit: 0, cell: 1 }, safe: 30, grace: 12 },
]

/** the generator's options for a facility at a difficulty (the layout depends only on the facility and seed) */
export function genOpts(f: Facility, d: Diff, seed: number): GenOpts {
  return { W: f.W, H: f.H, seed, braid: f.braid, roomK: f.roomK, ventK: f.ventK, maxLocks: f.maxLocks, kinds: f.kinds, items: d.items }
}

export const SECTORS = ['Sector A · Holding', 'Sector B · Research', 'Sector C · Containment', 'Sector D · Lift access']

/** recovered pages; they teach the rules in the facility's own voice */
export const NOTES: { title: string; text: string }[] = [
  { title: 'Shift log, day 3 after the breach', text: 'The tall one doesn\'t run until it sees you. Your light gives you away from forty metres. Keep it low, keep it off when you can, and never run past a corner you haven\'t checked.' },
  { title: 'Memo · Subject E-09', text: 'E-09 does not move while it is seen. Seen means lit: in the dark it is already moving. If you hear porcelain grinding, turn round and put your light on it.' },
  { title: 'Maintenance ticket #4471', text: 'Something is nesting in the ducts. It hates the beam: hold your light on it and it bolts. Don\'t crawl through the vents unless you have to.' },
  { title: 'Power room notice', text: 'Reserve power is out. Generators B, C and D must all run before the lift will open. Card readers still work on battery. Starting a generator is LOUD.' },
  { title: 'Safe room placard', text: 'Seals hold on reserve power for about a minute. The room will treat your wounds while sealed. Do not wait for the seal to fail.' },
  { title: 'Unsigned, written in a hurry', text: 'The lockers work if it didn\'t see you get in. If it did, it will open the door. The pulse emitter slows them for a few seconds. That is all it does. Run.' },
]
