import { BASE_CAMP, FORD_TRAIL, inRidge, ridgeDeck } from './ridge'
import { COVE, TARN, snowK } from './outer'
import { HILLS, LAKES, POND, RIVER, RIVER_LEVEL, RIVER_W, ROADS, FIELDS, cropAt, railDist, addWalk, height, pathDist, roadDist, setPad, setRaised, slope, waterDepth, waterLevel } from './terrain'

/** Hand-placed spots that must be identical on every device. They depend only on the analytic terrain. */
function findSwingSpot() {
  let best = { x: 14, z: -6, score: 1e9 }
  const toPond = Math.atan2(POND.z, POND.x)
  for (let r = 12; r <= 26; r += 1)
    for (let a = -1.6; a <= 0.4; a += 0.05) {
      const x = Math.cos(a) * r, z = Math.sin(a) * r
      const wl = waterLevel(x, z)
      if (wl > -1e5 && height(x, z) < wl + 1.5) continue          // dry land only
      if (pathDist(x, z) < 4 || Math.hypot(x - POND.x, z - POND.z) < POND.r + 6) continue
      const sc = slope(x, z) * 12 + Math.abs(a - toPond) * 0.8 + r * 0.03
      if (sc < best.score) best = { x, z, score: sc }
    }
  return best
}
const s = findSwingSpot()
/** the swing tree. yaw: local +Z (the direction the swing travels forward) points at the pond. */
export const SWING = { x: s.x, z: s.z, y: height(s.x, s.z), yaw: Math.atan2(POND.x - s.x, POND.z - s.z) }
/** nothing else (trees, rocks, bushes) is placed inside this */
/** the calm, level stretch of the river that the rowing boat travels, start (the dock) to end */
export const BOAT_ROUTE = (() => {
  const flat = RIVER_LEVEL[RIVER_LEVEL.length - 1]
  const i0 = RIVER_LEVEL.findIndex((l) => l < flat + 0.25)
  const i1 = RIVER.findIndex((p, i) => i > i0 && Math.hypot(p[0], p[1]) > 118)
  return RIVER.slice(i0, i1)
})()
/** the little jetty on the bank that faces the meadow: where the boat waits and where you step in */
export const DOCK = (() => {
  const [x, z] = BOAT_ROUTE[0], [nx2, nz2] = BOAT_ROUTE[1]
  let nx = -(nz2 - z), nz = nx2 - x; const l = Math.hypot(nx, nz); nx /= l; nz /= l
  if (nx * -x + nz * -z < 0) { nx = -nx; nz = -nz } // the bank nearer the middle of the world
  let d = RIVER_W; while (d < RIVER_W * 2.5 && waterDepth(x + nx * d, z + nz * d) > 0.02) d += 0.25
  const sx = x + nx * (d + 1.2), sz = z + nz * (d + 1.2)
  return { x: sx, z: sz, y: height(sx, sz), nx, nz, lat: RIVER_W * 0.5, water: waterLevel(x, z) }
})()

/** an open, gentle, dry clearing close to the start where the sheep graze; trees are kept out of it */
export const PASTURE = (() => {
  let best = { x: -30, z: 30, score: 1e9 }
  for (let r = 26; r <= 70; r += 4)
    for (let a = 0; a < Math.PI * 2; a += 0.15) {
      const x = Math.cos(a) * r, z = Math.sin(a) * r
      let sc = r * 0.02, bad = false
      for (let k = 0; k < 9 && !bad; k++) {
        const px = x + (k ? Math.cos(k * 0.785) * 13 : 0), pz = z + (k ? Math.sin(k * 0.785) * 13 : 0)
        if (waterLevel(px, pz) > -1e5 || pathDist(px, pz) < 3 || Math.hypot(px - SWING.x, pz - SWING.z) < 12) bad = true
        sc += slope(px, pz)
      }
      if (!bad && sc < best.score) best = { x, z, score: sc }
    }
  return { x: best.x, z: best.z, r: 15 }
})()

/**
 * The flower garden: a round, hedged garden just off a path. yaw points local +Z out of the entrance, toward the path.
 * Layout, in the garden's own frame (lx right, lz toward the entrance): a gravel court with a heart-shaped bed in the
 * middle, four gravel walks (the entrance one runs out to the path), flower beds between the walks, a low hedge.
 */
export const GARDEN = (() => {
  let best = { x: 20, z: 30, score: 1e9 }
  for (let r = 18; r <= 62; r += 2)
    for (let a = 0; a < Math.PI * 2; a += 0.1) {
      const x = Math.cos(a) * r, z = Math.sin(a) * r
      if (Math.hypot(x - SWING.x, z - SWING.z) < 24 || Math.hypot(x - PASTURE.x, z - PASTURE.z) < PASTURE.r + 16) continue
      if (Math.hypot(x - DOCK.x, z - DOCK.z) < 24 || Math.hypot(x - POND.x, z - POND.z) < POND.r + 16) continue
      const pd = pathDist(x, z); if (pd < 11 || pd > 15) continue
      let sc = r * 0.015 + Math.abs(pd - 12.5) * 0.1, bad = false
      for (let k = 0; k < 13 && !bad; k++) {
        const rr = k ? (k > 6 ? 5.5 : 11) : 0, aa = k * 0.9
        const px = x + Math.cos(aa) * rr, pz = z + Math.sin(aa) * rr
        if (waterLevel(px, pz) > -1e5 || (rr > 0 && pathDist(px, pz) < 2)) bad = true
        sc += slope(px, pz)
      }
      if (!bad && sc < best.score) best = { x, z, score: sc }
    }
  let yaw = 0, nearest = 1e9 // the entrance faces the closest bit of path
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 32) {
    const d = pathDist(best.x + Math.sin(a) * 12, best.z + Math.cos(a) * 12); if (d < nearest) { nearest = d; yaw = a }
  }
  return { x: best.x, z: best.z, y: height(best.x, best.z), yaw, r: 10.4 }
})()
const GC = Math.cos(GARDEN.yaw), GS = Math.sin(GARDEN.yaw)
/** world to garden-local (lx right, lz toward the entrance) and back */
export const gardenLocal = (x: number, z: number) => { const dx = x - GARDEN.x, dz = z - GARDEN.z; return { lx: dx * GC - dz * GS, lz: dx * GS + dz * GC } }
export const gardenWorld = (lx: number, lz: number) => ({ x: GARDEN.x + lx * GC + lz * GS, z: GARDEN.z - lx * GS + lz * GC })
/**
 * The cottage: a small wooden house a little off a path, door and porch toward it. Local frame like the garden's
 * (lx right, lz toward the porch). The land under it is levelled (setPad), so the floor, the porch and the ground agree.
 * House: lx -2.8..2.8, lz -2.3..2.3; porch lz 2.3..3.9; door at lx 1.0.
 */
/** the whole cottage (house, annex, back wing, yard) is built in its own local units and drawn this much bigger */
/** the cottage is drawn COTTAGE_K times bigger across the floor and COTTAGE_KV times taller (furniture keeps human heights);
 * walls, gables, roof and chimney get a further COTTAGE_LIFT for high old ceilings */
export const COTTAGE_K = 1.8, COTTAGE_KV = 1.2, COTTAGE_LIFT = 1.4
export const COTTAGE = (() => {
  let best = { x: -40, z: -40, score: 1e9 }
  for (let r = 28; r <= 72; r += 2)
    for (let a = 0; a < Math.PI * 2; a += 0.08) {
      const x = Math.cos(a) * r, z = Math.sin(a) * r
      if (Math.hypot(x - SWING.x, z - SWING.z) < 24 || Math.hypot(x - PASTURE.x, z - PASTURE.z) < PASTURE.r + 14) continue
      if (Math.hypot(x - DOCK.x, z - DOCK.z) < 26 || Math.hypot(x - POND.x, z - POND.z) < POND.r + 16) continue
      if (Math.hypot(x - GARDEN.x, z - GARDEN.z) < GARDEN.r + 18) continue
      const pd = pathDist(x, z); if (pd < 10 || pd > 15) continue
      let sc = r * 0.012 + Math.abs(pd - 12) * 0.1, bad = false
      for (let k = 0; k < 13 && !bad; k++) {
        const rr = k ? (k > 6 ? 6 : 11) : 0, aa = k * 0.9
        const px = x + Math.cos(aa) * rr, pz = z + Math.sin(aa) * rr
        if (waterLevel(px, pz) > -1e5 || (rr > 0 && pathDist(px, pz) < 2)) bad = true
        sc += slope(px, pz) * 2
      }
      if (!bad && sc < best.score) best = { x, z, score: sc }
    }
  let yaw = 0, nearest = 1e9
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 32) {
    const d = pathDist(best.x + Math.sin(a) * 12, best.z + Math.cos(a) * 12); if (d < nearest) { nearest = d; yaw = a }
  }
  let y = 0; for (const [dx, dz] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3], [2, 4], [-2, 4]]) y += height(best.x + dx, best.z + dz) / 7
  { const c = Math.cos(yaw), n = Math.sin(yaw); setPad(best.x + COTTAGE_K * (-2.75 * c + -4.65 * n), best.z + COTTAGE_K * (2.75 * n + -4.65 * c), y, 11 * COTTAGE_K, 6) } // level under the house, annex and back wing (centre of the whole footprint)
  return { x: best.x, z: best.z, y, yaw, r: 5.6, pathLen: Math.min(14, Math.max(8, nearest + 11)) / COTTAGE_K }
})()
const CC = Math.cos(COTTAGE.yaw), CS = Math.sin(COTTAGE.yaw)
export const cottageLocal = (x: number, z: number) => { const dx = x - COTTAGE.x, dz = z - COTTAGE.z; return { lx: (dx * CC - dz * CS) / COTTAGE_K, lz: (dx * CS + dz * CC) / COTTAGE_K } }
export const cottageWorld = (lx: number, lz: number) => ({ x: COTTAGE.x + (lx * CC + lz * CS) * COTTAGE_K, z: COTTAGE.z + (-lx * CS + lz * CC) * COTTAGE_K })
/** inside the walls */
export const inCottage = (x: number, z: number) => { const l = cottageLocal(x, z); return l.lx > -8.05 && l.lx < 2.55 && l.lz > -11.35 && l.lz < 2.15 }

export const G = { court: 5.8, bedOut: 9.2, hedge: 9.6, hedgeOut: 10.3, walk: 0.8, pad: 1.4, padFrom: 7.6, entrance: 12.2 }
/** inside the heart-shaped bed: the point toward the entrance, so it reads the right way up as you walk in */
export function inHeart(lx: number, lz: number) {
  const x = lx / 2.55, y = -lz / 2.55 + 0.12
  const q = x * x + y * y - 1
  return q * q * q - x * x * y * y * y < 0
}
/** what the ground is at a garden-local point: 0 outside, 1 gravel, 2 flower bed, 3 heart bed, 4 hedge */
export function gardenKind(lx: number, lz: number) {
  const r = Math.hypot(lx, lz)
  // the entrance walk, with the hedge opening a little wider than the walk so the arch posts mark its ends
  if (lz > 0 && Math.abs(lx) < (r > G.hedge - 0.2 ? 1.3 : G.walk) && r < G.entrance) return r < G.court ? (inHeart(lx, lz) ? 3 : 1) : 1
  if (r > G.hedgeOut) return 0
  if (r < G.court) return inHeart(lx, lz) ? 3 : 1
  // the four walks: along +-lx and +-lz, widening into a little paved alcove for a bench at the end
  const w = r > G.padFrom ? G.pad : G.walk
  if (Math.abs(lx) < w || Math.abs(lz) < w) return r < G.hedge ? 1 : 4
  return r < G.bedOut ? 2 : r < G.hedge ? 1 : 4
}

/** Benches (Stockholm-style park benches): where they stand and which way a sitter faces (+Z at yaw 0). */
export interface BenchSpot { x: number; z: number; y: number; yaw: number; kind?: 'porch' | 'sofa' | 'bed' | 'kbed' | 'chair'; approach?: { x: number; z: number } }
export const BENCHES: BenchSpot[] = (() => {
  const out: BenchSpot[] = []
  const add = (x: number, z: number, lookX: number, lookZ: number) => out.push({ x, z, y: height(x, z), yaw: Math.atan2(lookX - x, lookZ - z) })
  // three alcoves at the ends of the garden walks, looking back at the heart
  for (const [lx, lz] of [[-1, 0], [0, -1], [1, 0]]) { const p = gardenWorld(lx * 8.55, lz * 8.55); add(p.x, p.z, GARDEN.x, GARDEN.z) }
  // the pond: on the dry shore nearest the start, looking out over the water
  let bp = { x: 0, z: 0, s: 1e9 }
  for (let a = 0; a < Math.PI * 2; a += 0.05) for (let d = POND.r + 1; d < POND.r + 9; d += 0.5) {
    const x = POND.x + Math.cos(a) * d, z = POND.z + Math.sin(a) * d
    if (waterLevel(x, z) > -1e5 && height(x, z) < waterLevel(x, z) + 0.35) continue
    if (pathDist(x, z) < 2.6 || Math.hypot(x - SWING.x, z - SWING.z) < 9 || Math.hypot(x - DOCK.x, z - DOCK.z) < 12) continue
    const s = slope(x, z) * 10 + Math.hypot(x, z) * 0.05 + d * 0.3
    if (s < bp.s) bp = { x, z, s }
  }
  add(bp.x, bp.z, POND.x, POND.z)
  // the river: on the meadow bank a little downstream of the jetty, looking across the water
  let br = { x: 0, z: 0, lx: 0, lz: 0, s: 1e9 }
  for (let i = 8; i < BOAT_ROUTE.length - 1; i++) {
    const [x0, z0] = BOAT_ROUTE[i], [x1, z1] = BOAT_ROUTE[i + 1]
    let nx = -(z1 - z0), nz = x1 - x0; const l = Math.hypot(nx, nz); nx /= l; nz /= l
    if (nx * -x0 + nz * -z0 < 0) { nx = -nx; nz = -nz }
    for (let d = RIVER_W + 1.5; d < RIVER_W + 7; d += 0.5) {
      const x = x0 + nx * d, z = z0 + nz * d
      if (waterLevel(x, z) > -1e5 && height(x, z) < waterLevel(x, z) + 0.35) continue
      if (pathDist(x, z) < 2.6 || Math.hypot(x - DOCK.x, z - DOCK.z) < 14) continue
      const s = slope(x, z) * 10 + Math.abs(Math.hypot(x - DOCK.x, z - DOCK.z) - 28) * 0.08 + d * 0.15
      if (s < br.s) br = { x, z, lx: x0, lz: z0, s }
    }
  }
  add(br.x, br.z, br.lx, br.lz)
  // the top of the hill at the end of the long path: a bench with a view back over the whole meadow
  const hl = HILLS[1], k = 2.6 / Math.hypot(hl.x, hl.z)
  add(hl.x - hl.x * k, hl.z - hl.z * k, 0, 0)
  // the cottage: a bench on the porch, a sofa facing the fire, the edge of the bed
  const seat = (lx: number, lz: number, yawAdd: number, kind: 'porch' | 'sofa' | 'bed' | 'kbed' | 'chair', app?: [number, number]) => {
    const p = cottageWorld(lx, lz), a = app ? cottageWorld(app[0], app[1]) : undefined
    out.push({ x: p.x, z: p.z, y: COTTAGE.y, yaw: COTTAGE.yaw + yawAdd, kind, approach: a })
  }
  seat(-1.4, 2.78, 0, 'porch')
  seat(-1.2, 0.35, Math.PI, 'sofa', [0.1, -0.45])
  seat(1.0, -1.05, -Math.PI / 2, 'bed', [0.5, 0.0])
  // the gaming room (metres from the room origin, see gameroom.ts): the king bed's foot edge and two gaming chairs, all facing east at the monitor
  const gr = (mx: number, mz: number): [number, number] => [-2.75 + mx / COTTAGE_K, -3.85 + mz / COTTAGE_K]
  // the room's side walls are at x = ±1.79 K: the headboard's back stands 4 cm off the west one, the chairs move east with the desk
  const bedX = 2.3 - 1.79 * COTTAGE_K, deskX = 1.79 * COTTAGE_K - 2.685
  seat(...gr(bedX, -3.5), Math.PI / 2, 'kbed', [...gr(bedX + 1.45, -3.5)])
  seat(...gr(1.0 + deskX, -7.5), Math.PI / 2, 'chair', [...gr(-0.4 + deskX, -7.5)])
  // the bed top is walkable (for lying down)
  { const b = cottageWorld(...gr(bedX - 1.05, -3.5)); setRaised(b.x, b.z, COTTAGE.yaw + Math.PI / 2, 1.1, 1.05, COTTAGE.y + 0.46, 0.9) }
  return out
})()


export const KEEP_CLEAR = [{ x: SWING.x, z: SWING.z, r: 7 }, { x: DOCK.x, z: DOCK.z, r: 6 }, { x: PASTURE.x, z: PASTURE.z, r: PASTURE.r + 2 },
  { x: GARDEN.x, z: GARDEN.z, r: GARDEN.r + 1.5 }, { x: COTTAGE.x, z: COTTAGE.z, r: 11 * COTTAGE_K }, { ...cottageWorld(-2.75, -4.65), r: 13.5 * COTTAGE_K }, ...BENCHES.map((b) => ({ x: b.x, z: b.z, r: 2.6 }))]
export const inKeepClear = (x: number, z: number) => inRidge(x, z) || KEEP_CLEAR.some((k) => (x - k.x) ** 2 + (z - k.z) ** 2 < k.r * k.r)

/* ------------------------------------------------------------------ the countryside ------------------------------------------------------------------ */

/** lookouts on the far hills and picnic spots by the lakes and in the flower fields; each has one bench (two seats) and a path from the road */
export interface Scenic { kind: 'lookout' | 'picnic'; name: string; x: number; z: number; y: number; yaw: number; icon: string }
export const SCENIC: Scenic[] = []
const nearRoad = (x: number, z: number) => { let b: [number, number] = ROADS[1][0], d = 1e9; for (const p of ROADS[1]) { const e = Math.hypot(p[0] - x, p[1] - z); if (e < d) { d = e; b = p } } return b }
function addScenic(kind: Scenic['kind'], name: string, x: number, z: number, yaw: number, icon: string) {
  const y = height(x, z); SCENIC.push({ kind, name, x, z, y, yaw, icon }); BENCHES.push({ x, z, y, yaw })
  const r = nearRoad(x, z), mx = (r[0] + x) / 2 + (z - r[1]) * 0.12, mz = (r[1] + z) / 2 - (x - r[0]) * 0.12
  addWalk([[r[0], r[1]], [mx, mz], [x - Math.sin(yaw) * 1.5, z - Math.cos(yaw) * 1.5]])
}
{
  const top = (hx: number, hz: number) => { let b = { x: hx, z: hz, y: -1e9 }; for (let dx = -9; dx <= 9; dx += 1) for (let dz = -9; dz <= 9; dz += 1) { const y = height(hx + dx, hz + dz); if (y > b.y) b = { x: hx + dx, z: hz + dz, y } } return b }
  const lookouts: [number, string][] = [[4, 'Sunset Lookout'], [5, 'Sunrise Lookout'], [7, 'Starlit Lookout']]
  for (const [hi, name] of lookouts) { const t = top(HILLS[hi].x, HILLS[hi].z); addScenic('lookout', name, t.x, t.z, Math.atan2(-t.x, -t.z), '▲') }
  // lake shores: dry, gentle, a short walk from the road, the bench looking out over the water
  LAKES.forEach((L, li) => {
    let best = { x: 0, z: 0, s: 1e9 }
    for (let a = 0; a < Math.PI * 2; a += 0.05) for (let d = L.r * 1.45; d < L.r * 2.1; d += 1.5) {
      const x = L.x + Math.cos(a) * d, z = L.z + Math.sin(a) * d, w = waterLevel(x, z)
      if ((w > -1e5 && height(x, z) < w + 0.5) || waterLevel(x + Math.cos(a) * -2, z + Math.sin(a) * -2) < -1e5) continue
      const rd = roadDist(x, z); if (rd < 14) continue
      const sc = slope(x, z) * 14 + Math.abs(rd - 34) * 0.05
      if (sc < best.s) best = { x, z, s: sc }
    }
    addScenic('picnic', li ? 'Mirror Lake picnic' : 'Willow Lake picnic', best.x, best.z, Math.atan2(L.x - best.x, L.z - best.z), '☘')
  })
  // the flower fields: the flattest spot near the middle
  ;[[0, 'Clover Field picnic'], [1, 'Bluebell Field picnic']].forEach(([fi, name]) => {
    const F = FIELDS[fi as number]; let best = { x: F.x, z: F.z, s: 1e9 }
    for (let dx = -F.r * 0.5; dx <= F.r * 0.5; dx += 3) for (let dz = -F.r * 0.5; dz <= F.r * 0.5; dz += 3) {
      const x = F.x + dx, z = F.z + dz; if (waterLevel(x, z) > -1e5 || roadDist(x, z) < 12) continue
      const sc = slope(x, z) * 10 + Math.hypot(dx, dz) * 0.01; if (sc < best.s) best = { x, z, s: sc }
    }
    const r = nearRoad(best.x, best.z); addScenic('picnic', name as string, best.x, best.z, Math.atan2(F.x - r[0], F.z - r[1]), '✿')
  })
}
/** where the car is parked at the start: on the spur road, a few strides from the spawn (the game moves it clear of trees and rocks) */
export const CAR_SPOT = (() => { const r = ROADS[0], a = r[1], b = r[4]; return { x: a[0], z: a[1], yaw: Math.atan2(b[0] - a[0], b[1] - a[1]) } })()
/** the old keep-clear zones (the meadow's trees were placed against exactly these) plus the countryside's scenic spots */
export const inKeepClearAll = (x: number, z: number) => inKeepClear(x, z) || SCENIC.some((s) => (x - s.x) ** 2 + (z - s.z) ** 2 < (s.kind === 'lookout' ? 5 : 8) ** 2)

// the way to the mountain: a path from the road loop to base camp, then the forest trail down to the ford
{ const r = nearRoad(BASE_CAMP.x, BASE_CAMP.z); addWalk([[r[0], r[1]], [(r[0] + BASE_CAMP.x) / 2 + 6, (r[1] + BASE_CAMP.z) / 2], [BASE_CAMP.x, BASE_CAMP.z]]); addWalk(FORD_TRAIL) }

/** no meadow grass here: the garden's gravel and beds, and the ground under each bench */
/** extra no-grass areas other modules register at load (the village green) */
export const NO_GRASS: ((x: number, z: number) => boolean)[] = []
export function noGrass(x: number, z: number) {
  if (NO_GRASS.some((f) => f(x, z))) return true
  if (x * x + z * z > 290 * 290 && outerBare(x, z)) return true
  if (inRidge(x, z)) return slope(x, z) > 0.7 || ridgeDeck(x, z) !== null // no grass on the cliffs (the tops and the valley keep theirs)
  if ((x - GARDEN.x) ** 2 + (z - GARDEN.z) ** 2 < 13 * 13) { const { lx, lz } = gardenLocal(x, z); if (gardenKind(lx, lz)) return true }
  if ((x - COTTAGE.x) ** 2 + (z - COTTAGE.z) ** 2 < (6.4 * COTTAGE_K) ** 2) return true
  { const l = cottageLocal(x, z); if (l.lx > -9.4 && l.lx < 4 && l.lz > -12.7 && l.lz < 3.4 && (l.lx < 0 || l.lz < -2)) return true } // the annex and back wing
  for (const s of SCENIC) if ((x - s.x) ** 2 + (z - s.z) ** 2 < (s.kind === 'lookout' ? 4.2 : 3.2) ** 2) return true // the lookout deck and the picnic blanket // the house, its porch and the lawn round it are a clean carpet of ground
  return BENCHES.some((b) => (x - b.x) ** 2 + (z - b.z) ** 2 < 1.6 * 1.6)
}

/** the outer regions' bare ground: snow, the frozen tarn, the lagoon's sand, the crop fields (not the pasture) and the railway bed */
function outerBare(x: number, z: number) {
  if (railDist(x, z) < 3.2) return true
  if (x > 120 && z < -120) { if (Math.hypot(x - TARN.x, z - TARN.z) < TARN.r * 1.25) return true; if (snowK(x, z, height(x, z)) > 0.35) return true }
  if (x < -150 && z < -150 && Math.hypot(x - COVE.x, z - COVE.z) < 140 && height(x, z) < COVE.level + 3.6) return true
  const c = cropAt(x, z); if (c && c.kind !== 5) return true
  return false
}
