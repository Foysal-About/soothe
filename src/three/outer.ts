// The outer ring of the home world: four new regions in the corners beyond the old 300 m circle, all pure analytic land
// (imported by terrain.ts, like ridge.ts). The wire and the database clamp positions to ±400 per axis, so the walkable
// edge is a rounded square (a superellipse) at EDGE, not a bigger circle: the corners are where the new room is.
// Nothing here touches the land inside the old circle (r < 300), so every old position, tree and landmark stays put.
import { fbm, mix, smoothstep } from './noise'

/** the walkable edge: |x|^8 + |z|^8 = EDGE^8 (a rounded square, every point of it inside the ±400 clamp) */
export const EDGE = 372
/** the superellipse "radius" of a point: EDGE on the walkable edge, equal to max(|x|,|z|) on the axes */
export function edgeR(x: number, z: number) {
  const a = Math.abs(x) / 100, b = Math.abs(z) / 100
  return 100 * Math.pow(a ** 8 + b ** 8, 1 / 8)
}
/** past the walkable edge (plus a margin) */
export const beyondEdge = (x: number, z: number, m = 0) => edgeR(x, z) > EDGE + m
/** where the mountain rim at the edge of the world starts and tops out (in edgeR) */
export const RIM = { m0: 395, m1: 455 }

/* ---------------- the four regions ---------------- */
/** Frostcrown: a snow mountain in the north-east corner; its peak stands just past the walkable corner */
export const FROST = { x: 352, z: -352, h: 125, r: 152 }
/** a level shoulder on Frostcrown for the observatory, reached by the mountain road */
export const OBSERVATORY = { x: 282, z: -282, r: 14 }
/** Glass Tarn: a frozen lake on the mountain's flank (level ice you can walk on) */
export const TARN = { x: 266, z: -324, r: 19 }
/** Alpenrose: an alpine hamlet at the foot of Frostcrown */
export const ALPENROSE = { x: 232, z: -256, r: 26 }
/** Hayfield: farmland in the south-west corner (barns, windmills, crop fields, the balloon field) */
export const FARM = { x: -262, z: 262, r: 140 }
export const FARMSTEAD = { x: -246, z: 246 }
export const MILL_HILL = { x: -300, z: 212, h: 8, r: 24 }
/** Long Mere: the lake district in the south-east corner */
export const MERE = { x: 290, z: 292, r: 44 }
/** Palm Cove: a warm lagoon ringed by sand in the north-west corner, with an island in it */
export const COVE = { x: -318, z: -318, r: 54, level: -1.2, depth: 5.5 }
export const COVE_ISLE = { x: -326, z: -334, r: 9, top: COVE.level + 1.35 }

export type RegionKey = 'frost' | 'farm' | 'mere' | 'cove'
export interface Region { key: RegionKey; name: string; note: string; x: number; z: number; r: number }
/** the named regions (a zone each: entering says its name once and writes it in the journal) */
export const REGIONS: Region[] = [
  { key: 'frost', name: 'Frostcrown', note: 'Frostcrown. Snow on the high slopes and a hush over everything.', x: 286, z: -290, r: 95 },
  { key: 'farm', name: 'Hayfield', note: 'Hayfield. Barns, windmills and fields in long stripes.', x: FARM.x, z: FARM.z, r: 110 },
  { key: 'mere', name: 'Long Mere', note: 'Long Mere. Cabins, jetties and water as calm as glass.', x: MERE.x, z: MERE.z, r: 80 },
  { key: 'cove', name: 'Palm Cove', note: 'Palm Cove. Warm sand, palm shade and a lagoon so clear you can see the reef.', x: COVE.x, z: COVE.z, r: 105 },
]
export const regionAt = (x: number, z: number) => REGIONS.find((r) => (x - r.x) ** 2 + (z - r.z) ** 2 < r.r * r.r) ?? null

/** Frostcrown's own rise: a broad cone with ridged crags near the top (0 well inside the old circle) */
export function frostRise(x: number, z: number) {
  const d = Math.hypot(x - FROST.x, z - FROST.z); if (d > FROST.r) return 0
  const t = 1 - smoothstep(0, FROST.r, d)
  const crag = 1 - Math.abs(2 * fbm(x * 0.018 + 51, z * 0.018 + 7, 4) - 1)
  return FROST.h * Math.pow(t, 1.6) + crag * 24 * t * t
}
/** 0..1: how snowy the ground is at this height on the mountain (the snow line sits lower on its shaded side) */
export function snowK(x: number, z: number, y: number) {
  if (x < 150 || z > -150) return 0
  const d = Math.hypot(x - FROST.x, z - FROST.z); if (d > FROST.r + 30) return 0
  const line = 20 + (fbm(x * 0.03, z * 0.03, 2) - 0.5) * 10
  return smoothstep(line - 4, line + 5, y) * (1 - smoothstep(FROST.r - 10, FROST.r + 30, d))
}

/**
 * Shape the base land of the outer ring (called by terrain.ts on the land before lakes and the river are cut in).
 * Cheap early-out for the old circle: every term below is zero there.
 */
export function outerShape(x: number, z: number, h: number) {
  if (Math.abs(x) < 150 && Math.abs(z) < 150) return h
  const ring = smoothstep(298, 322, Math.hypot(x, z)) // never inside the old circle
  if (ring <= 0) return h
  // Frostcrown and its foothills
  if (x > 120 && z < -120) h += frostRise(x, z)
  // Hayfield: the land settles into long gentle swells, with a low hill for the windmills
  if (x < -110 && z > 110) {
    const d = Math.hypot(x - FARM.x, z - FARM.z), k = (1 - smoothstep(FARM.r * 0.68, FARM.r, d)) * ring
    if (k > 0) {
      const swell = 1.6 + (fbm(x * 0.006 + 31, z * 0.006 + 9, 2) - 0.5) * 6
      h = mix(h, swell + (h - swell) * 0.25, k)
      const m = Math.hypot(x - MILL_HILL.x, z - MILL_HILL.z) / MILL_HILL.r
      h += MILL_HILL.h * Math.exp(-m * m * 1.4) * k
    }
  }
  // Palm Cove: the land slopes gently down to the lagoon (the lake basin itself is cut by terrain.ts)
  if (x < -150 && z < -150) {
    const d = Math.hypot(x - COVE.x, z - COVE.z), k = (1 - smoothstep(95, 150, d)) * ring
    if (k > 0) h = mix(h, COVE.level + 0.35 + Math.max(0, d - COVE.r * 1.15) * 0.065, k)
  }
  return h
}
/** the island in the lagoon: raised after the lake basin is cut (terrain.ts calls this from landHeight) */
export function outerIsland(x: number, z: number, h: number) {
  const dx = x - COVE_ISLE.x, dz = z - COVE_ISLE.z; if (dx * dx + dz * dz > (COVE_ISLE.r * 2.2) ** 2) return h
  const d = Math.hypot(dx, dz) * (1 + 0.12 * Math.sin(Math.atan2(dz, dx) * 3 + 1))
  return Math.max(h, mix(COVE_ISLE.top, h, smoothstep(COVE_ISLE.r * 0.55, COVE_ISLE.r * 2.1, d)))
}

/* ---------------- the railway and the mountain road ---------------- */
type P2 = [number, number]
/**
 * The countryside railway: one line just outside the old circle, from Hayfield in the south-west round the south and east
 * to Alpenrose under Frostcrown (the west is Lumen Ridge's, so the line does not loop). Waypoints only; terrain.ts splines
 * and grades it (a level bed cut into the hills), and train.ts runs a timetable on it.
 */
export const RAIL_PTS: P2[] = [
  [-276, 250], [-246, 278], [-200, 300], [-140, 318], [-70, 326], [0, 328], [70, 326], [130, 318], [190, 300],
  [236, 262], [272, 226], [306, 180], [318, 120], [324, 60], [326, 0], [322, -60], [310, -120], [290, -170], [262, -210], [238, -234],
]
/** the road up from the road loop to Alpenrose, then in switchbacks to the observatory shoulder */
export const MOUNTAIN_ROAD_PTS: P2[] = [[140, -204], [168, -226], [196, -246], [222, -262], [244, -268], [262, -262], [278, -262], [288, -272], [282, -282]]
/** the stations along the railway, by distance along it (metres), filled in by terrain.ts once the line is splined */
export const STATIONS: { key: string; name: string; s: number; x: number; z: number; yaw: number }[] = []
