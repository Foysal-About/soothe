// Where people spend their time: each place (a "hub") is a set of real spots taken from the world that is already
// there: bench seats, a ring by the well, café stools, a fishing stand on a dry shore, a towel on the sand, a door to go
// home through. Everything is computed from fixed data (terrain, landmarks, region layouts), never from the plants (their
// count depends on the device), so both partners get the same spots. Built lazily, the first time a place is visited.
import { BENCHES, DOCK, GARDEN, PASTURE, SCENIC, SWING, gardenKind, gardenLocal, inCottage } from '../landmarks'
import { LAKES, PATHS, POND, ROADS, ROAD_W, WALKS, anyPathDist, beyondEdge, cropAt, height, landHeight, roadDist, slope, waterDepth, waterLevel } from '../terrain'
import { inRidge } from '../ridge'
import { VILLAGE, VILLAGE_CAFE, vWorld } from '../village'
import { ALPENROSE, COVE, FARMSTEAD, MERE, OBSERVATORY } from '../outer'
import { COVE_AT } from '../regions/cove'
import { CABINS, CAMP } from '../regions/mere'
import { BARN, FARMHOUSE, HAY_SEAT, BELL } from '../regions/farm'
import { FOUNTAIN } from '../regions/frost'
import { SUN_YAW } from '../sky'

type P2 = [number, number]
/** 0 morning, 1 afternoon, 2 evening, 3 night */
export type Phase = 0 | 1 | 2 | 3
export type Post = 'stand' | 'perch' | 'sit' | 'lie' | 'crouch'
export type SpotKind = 'bench' | 'seat' | 'ring' | 'blanket' | 'fire' | 'shore' | 'view' | 'sand' | 'swim' | 'vend' | 'shop' | 'tend' | 'bar' | 'crop' | 'door' | 'free' | 'volley' | 'lamp'
/** one place for one person: where they stand (or the seat's front), which way they face, how they rest there */
export interface Slot { x: number; z: number; yaw: number; post: Post; bench?: number; bslot?: number; top?: number }
export interface Spot { kind: SpotKind; cx: number; cz: number; yaw: number; slots: Slot[]; water?: { x: number; z: number } }
export type HubKind = 'village' | 'park' | 'beach' | 'lake' | 'farm' | 'mountain' | 'view' | 'route'
export interface Hub { key: string; name: string; kind: HubKind; x: number; z: number; r: number; spots: Spot[]; exits: P2[]; block: number }

const TAU = Math.PI * 2
const face = (x: number, z: number, tx: number, tz: number) => Math.atan2(tx - x, tz - z)
/** a person can stand here: dry, gentle, inside the world, not in the house or on the mountain massif */
export const standable = (x: number, z: number) => waterDepth(x, z) < 0.03 && slope(x, z) < 0.38 && !beyondEdge(x, z, -2) && !inRidge(x, z) && !inCottage(x, z)
const benchNear = (x: number, z: number, r: number) => BENCHES.some((b) => (b.x - x) ** 2 + (b.z - z) ** 2 < r * r)
const okFree = (x: number, z: number) => standable(x, z) && !benchNear(x, z, 1.6) && Math.hypot(x - SWING.x, z - SWING.z) > 5 && Math.hypot(x - DOCK.x, z - DOCK.z) > 4 && !(Math.hypot(x - GARDEN.x, z - GARDEN.z) < GARDEN.r + 1.5 && !gardenOk(x, z))
const gardenOk = (x: number, z: number) => { const l = gardenLocal(x, z), k = gardenKind(l.lx, l.lz); return k === 0 || k === 1 }

const stand = (x: number, z: number, yaw: number, post: Post = 'stand'): Slot => ({ x, z, yaw, post })
const one = (kind: SpotKind, s: Slot, extra?: Partial<Spot>): Spot => ({ kind, cx: s.x, cz: s.z, yaw: s.yaw, slots: [s], ...extra })
/** a conversation ring: its slots are laid out for however many people stand in it (ringSlot) */
const ring = (x: number, z: number, yaw = 0, kind: SpotKind = 'ring'): Spot => ({ kind, cx: x, cz: z, yaw, slots: [0, 1, 2, 3].map(() => stand(x, z, 0)) })
/** where the k-th of n people stands in a ring: a comfortable distance apart, facing the middle */
export function ringSlot(sp: Spot, k: number, n: number): Slot {
  const R = [0, 0.5, 0.62, 0.74, 0.86][Math.min(4, Math.max(1, n))] * (sp.kind === 'fire' ? 2.4 : 1), a = sp.yaw + (TAU * k) / Math.max(1, n)
  const x = sp.cx + Math.sin(a) * R, z = sp.cz + Math.cos(a) * R
  return { x, z, yaw: face(x, z, sp.cx, sp.cz), post: sp.kind === 'fire' ? 'sit' : sp.kind === 'blanket' ? 'sit' : 'stand' }
}
/** both seats of a bench (BENCHES index): the slot is the spot in front of the seat; the agent sits from there */
const bench = (i: number): Spot => { const b = BENCHES[i], c = Math.cos(b.yaw), s = Math.sin(b.yaw)
  const slots = [-0.42, 0.42].map((lx, k): Slot => ({ x: b.x + lx * c + 0.85 * s, z: b.z - lx * s + 0.85 * c, yaw: b.yaw, post: 'perch', bench: i, bslot: k }))
  return { kind: 'bench', cx: b.x, cz: b.z, yaw: b.yaw, slots } }

/** the dry shore of a body of water toward angle a: walking out from (cx, cz) until the ground is dry, a fishing stand facing the water */
function shoreAt(cx: number, cz: number, a: number, from: number, to: number): Slot | null {
  const dx = Math.cos(a), dz = Math.sin(a)
  for (let d = from; d < to; d += 0.4) {
    const x = cx + dx * d, z = cz + dz * d
    if (waterDepth(x, z) > 0.02) continue
    const sx = x + dx * 0.7, sz = z + dz * 0.7, wx = x - dx * 1.6, wz = z - dz * 1.6
    if (!standable(sx, sz) || waterDepth(wx, wz) < 0.3) return null
    return stand(sx, sz, face(sx, sz, cx, cz))
  }
  return null
}
/** from a point on land, walk toward angle a until water: the last dry ground, facing the water (a river bank) */
function bankToward(x0: number, z0: number, a: number, max: number): Slot | null {
  const dx = Math.cos(a), dz = Math.sin(a)
  for (let d = 0.4; d < max; d += 0.4) {
    const x = x0 + dx * d, z = z0 + dz * d
    if (waterDepth(x, z) < 0.02) continue
    if (waterDepth(x + dx * 1.2, z + dz * 1.2) < 0.3) return null
    const sx = x - dx * 0.9, sz = z - dz * 0.9
    return standable(sx, sz) ? stand(sx, sz, Math.atan2(dx, dz)) : null
  }
  return null
}
/** up to n spread-out points that pass `ok`, from a fixed hash (the same on every device) */
function scatter(cx: number, cz: number, r0: number, r1: number, n: number, seed: number, ok: (x: number, z: number) => boolean, gap = 3.2, keep: { x: number; z: number }[] = []): P2[] {
  const out: P2[] = []
  for (let k = 0; k < 160 && out.length < n; k++) {
    const h1 = frac(Math.sin((seed + k) * 12.9898) * 43758.5453), h2 = frac(Math.sin((seed + k) * 78.233 + 1.3) * 24634.6345)
    const a = h1 * TAU, d = r0 + (r1 - r0) * Math.sqrt(h2), x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d
    if (!ok(x, z) || out.some(([px, pz]) => (px - x) ** 2 + (pz - z) ** 2 < gap * gap) || keep.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < gap * gap)) continue
    out.push([x, z])
  }
  return out
}
const frac = (v: number) => v - Math.floor(v)
/** points along the paths near a hub where it is natural to stop (trees keep 2.4 m off the paths, so these are clear) */
const nearPath = (x: number, z: number) => { const d = anyPathDist(x, z); return d > 0.6 && d < 2.1 }
/** where people come from and go to: path or road points on the hub's rim */
function exitsFor(cx: number, cz: number, r: number): P2[] {
  const lines = [...PATHS, ...WALKS, ...ROADS.map((rd) => rd)], out: P2[] = []
  for (const L of lines) for (let i = 1; i < L.length; i++) {
    const [x0, z0] = L[i - 1], [x1, z1] = L[i], d0 = Math.hypot(x0 - cx, z0 - cz) - r, d1 = Math.hypot(x1 - cx, z1 - cz) - r
    if (d0 * d1 > 0) continue
    const t = d0 / (d0 - d1); let x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t
    if (roadDist(x, z) < ROAD_W + 0.5) { const nx = -(z1 - z0), nz = x1 - x0, l = Math.hypot(nx, nz) || 1; x += (nx / l) * (ROAD_W + 1.6); z += (nz / l) * (ROAD_W + 1.6) } // walk beside a road, not on it
    if (standable(x, z) && !out.some(([px, pz]) => Math.hypot(px - x, pz - z) < 8)) out.push([x, z])
  }
  if (!out.length) for (let a = 0; a < TAU && !out.length; a += 0.3) for (const k of [1, 0.75, 0.5]) { const x = cx + Math.cos(a) * r * k, z = cz + Math.sin(a) * r * k; if (standable(x, z)) { out.push([x, z]); break } }
  if (!out.length) out.push([cx, cz]) // a steep hilltop: people come and go from the spot itself (unseen: see crowd.ts)
  return out.slice(0, 4)
}

/* ------------------------------------------------------------------ the places ------------------------------------------------------------------ */

interface Def { key: string; name: string; kind: HubKind; x: number; z: number; r: number; block: number; build: () => { spots: Spot[]; exits?: P2[] } }

/** Lindenbrook: a market stall with a baker and customers, a ring at the well, a café (village.ts), two benches, lamps for the evening, six doors */
function village(): { spots: Spot[]; exits: P2[] } {
  const Y = VILLAGE.yaw, sv = (lx: number, lz: number) => vWorld(lx, lz)
  const stallAt = (sx: number, sz: number) => { const c = Math.cos(0.3), s = Math.sin(0.3); return sv(-3.6 + sx * c + sz * s, 4.6 - sx * s + sz * c) }
  const spots: Spot[] = []
  { const v = stallAt(0, -0.3); spots.push(one('vend', stand(v.x, v.z, Y + 0.3))) }
  { const a = stallAt(-0.7, 1.95), b = stallAt(0.6, 2.0); spots.push({ kind: 'shop', cx: a.x, cz: a.z, yaw: Y + 0.3 + Math.PI, slots: [stand(a.x, a.z, Y + 0.3 + Math.PI), stand(b.x, b.z, Y + 0.3 + Math.PI)] }) }
  { const w = sv(0, 2.2); spots.push(ring(w.x, w.z, 0.4)) } // beside the well (its stones take the middle)
  { const p = sv(-1.9, -1.4); spots.push(ring(p.x, p.z, 1.1)) }
  for (const t of VILLAGE_CAFE) { // two stools face each other across each café table
    const s = Math.sin(t.yaw), c = Math.cos(t.yaw)
    spots.push({ kind: 'seat', cx: t.x, cz: t.z, yaw: t.yaw, slots: [1, -1].map((k): Slot => { const x = t.x - s * 0.62 * k, z = t.z - c * 0.62 * k; return { x, z, yaw: face(x, z, t.x, t.z), post: 'perch', top: 0.46 } }) })
  }
  BENCHES.forEach((b, i) => { if (Math.hypot(b.x - VILLAGE.x, b.z - VILLAGE.z) < 9) spots.push(bench(i)) })
  for (const [lx, lz] of [[5.2, 5.2], [-5.2, 5.2], [5.5, -4.4], [-5.5, -4.6]]) { const k = 0.82, p = sv(lx * k, lz * k); spots.push({ ...ring(p.x, p.z, Math.atan2(lx, lz)), kind: 'lamp' }) }
  for (let k = 0; k < 6; k++) { const th = ((60 + k * 52) * Math.PI) / 180, p = sv(Math.sin(th) * 10.6, Math.cos(th) * 10.6); spots.push(one('door', stand(p.x, p.z, Y + th + Math.PI))) }
  for (const [lx, lz] of [[2.6, -4.4], [-3.4, -4.9], [5.6, 1.0], [-1.6, 5.9]]) { const p = sv(lx, lz); spots.push(one('free', stand(p.x, p.z, face(p.x, p.z, VILLAGE.x, VILLAGE.z)))) }
  const e = sv(Math.sin(0.17) * 17.5, Math.cos(0.17) * 17.5)
  return { spots, exits: [[e.x, e.z]] }
}

function pond() {
  const spots: Spot[] = []
  BENCHES.forEach((b, i) => { if (Math.hypot(b.x - POND.x, b.z - POND.z) < POND.r + 10 && !b.kind) spots.push(bench(i)) })
  let a = 0.35; for (let k = 0; k < 14 && spots.filter((s) => s.kind === 'shore').length < 4; k++, a += TAU / 14) {
    const s = shoreAt(POND.x, POND.z, a, POND.r - 4, POND.r + 6); if (s && okFree(s.x, s.z) && !spots.some((o) => Math.hypot(o.cx - s.x, o.cz - s.z) < 7)) spots.push(one('shore', s))
  }
  for (const [x, z] of scatter(POND.x, POND.z, POND.r + 3, POND.r + 14, 3, 11, (x, z) => okFree(x, z) && nearPath(x, z), 6)) spots.push(ring(x, z, x + z))
  for (const [x, z] of scatter(POND.x, POND.z, POND.r + 2, POND.r + 12, 4, 23, (x, z) => okFree(x, z) && anyPathDist(x, z) < 2.1 && slope(x, z) < 0.2, 4, spots.map((s) => ({ x: s.cx, z: s.cz })))) spots.push(one('free', stand(x, z, face(x, z, POND.x, POND.z))))
  return { spots }
}

function garden() {
  const spots: Spot[] = [], L = (lx: number, lz: number) => { const c = Math.cos(GARDEN.yaw), s = Math.sin(GARDEN.yaw); return { x: GARDEN.x + lx * c + lz * s, z: GARDEN.z - lx * s + lz * c } }
  BENCHES.forEach((b, i) => { if (Math.hypot(b.x - GARDEN.x, b.z - GARDEN.z) < GARDEN.r && !b.kind) spots.push(bench(i)) })
  // around the heart bed on the gravel court, looking at it (photographs, a chat); and under the rose arch looking in
  for (const a of [0.5, 2.2, 3.9, 5.4]) { const p = L(Math.sin(a) * 4.9, Math.cos(a) * 4.9); if (gardenOk(p.x, p.z)) spots.push(one('view', stand(p.x, p.z, face(p.x, p.z, GARDEN.x, GARDEN.z)))) }
  { const p = L(0, 10.9); spots.push(one('view', stand(p.x, p.z, face(p.x, p.z, GARDEN.x, GARDEN.z)))) }
  { const p = L(2.6, 6.6); if (gardenOk(p.x, p.z)) spots.push(ring(p.x, p.z, 0.3)) }
  { const p = L(-0.4, 12.9); spots.push(ring(p.x, p.z, 1.7)) }
  return { spots, exits: [[L(0, 15).x, L(0, 15).z] as P2] }
}

function river() {
  const b = BENCHES[4], spots: Spot[] = [bench(4)]
  for (const [x, z] of scatter(b.x, b.z, 4, 20, 3, 31, (x, z) => okFree(x, z), 6)) {
    let best: Slot | null = null // the bank facing the nearest open water
    for (let a = 0; a < TAU && !best; a += 0.4) { const s = bankToward(x, z, a, 9); if (s && okFree(s.x, s.z)) best = s }
    if (best && !spots.some((o) => Math.hypot(o.cx - best!.x, o.cz - best!.z) < 5)) spots.push(one('shore', best))
  }
  for (const [x, z] of scatter(b.x, b.z, 3, 16, 3, 37, (x, z) => okFree(x, z) && anyPathDist(x, z) < 2.5, 5, spots.map((s) => ({ x: s.cx, z: s.cz })))) spots.push(one('free', stand(x, z, face(x, z, b.x, b.z))))
  { const [x, z] = scatter(b.x, b.z, 5, 15, 1, 41, okFree, 5)[0] ?? [b.x + 3, b.z + 3]; spots.push(ring(x, z, 0.8)) }
  return { spots }
}

function pasture() {
  const spots: Spot[] = []
  for (const a of [0.2, 1.9, 3.6]) { const x = PASTURE.x + Math.cos(a) * (PASTURE.r + 1.5), z = PASTURE.z + Math.sin(a) * (PASTURE.r + 1.5); if (standable(x, z)) spots.push(one('view', stand(x, z, face(x, z, PASTURE.x, PASTURE.z)))) }
  { const x = PASTURE.x + PASTURE.r * 0.5, z = PASTURE.z; spots.push(one('free', stand(x, z, 2.4))) }
  return { spots }
}

/** a bench with a view, and places to stand and look (or lie and watch the stars) */
function viewpoint(bi: number, out: number) {
  const b = BENCHES[bi], spots: Spot[] = [bench(bi)]
  for (const da of [-0.9, 0.9]) { const a = b.yaw + da, x = b.x + Math.sin(a) * 3.2, z = b.z + Math.cos(a) * 3.2; if (standable(x, z)) spots.push(one('view', stand(x, z, b.yaw))) }
  for (const da of [-1.9, 1.9]) { const a = b.yaw + da, x = b.x + Math.sin(a) * out, z = b.z + Math.cos(a) * out; if (standable(x, z) && slope(x, z) < 0.25) spots.push(one('sand', stand(x, z, b.yaw, 'lie'))) }
  return { spots }
}

/** a picnic spot (SCENIC): its bench, two blankets, a ring for a game of catch, and the lake's shore if it is by one */
function picnic(si: number) {
  const S = SCENIC[si], bi = BENCHES.findIndex((b) => Math.abs(b.x - S.x) < 0.01 && Math.abs(b.z - S.z) < 0.01), spots: Spot[] = []
  if (bi >= 0) spots.push(bench(bi))
  const back = (d: number, side: number) => { const a = S.yaw + Math.PI + side, x = S.x + Math.sin(a) * d, z = S.z + Math.cos(a) * d; return { x, z } }
  for (const [d, sd] of [[4.2, 0.8], [4.6, -0.8]]) { const p = back(d, sd); if (standable(p.x, p.z)) spots.push({ ...ring(p.x, p.z, S.yaw), kind: 'blanket' }) }
  { const p = back(6.6, 0.05); if (standable(p.x, p.z)) spots.push(ring(p.x, p.z, S.yaw + 0.5)) }
  const L = LAKES.find((q) => Math.hypot(q.x - S.x, q.z - S.z) < q.r * 2.4)
  if (L) {
    const a0 = Math.atan2(S.z - L.z, S.x - L.x)
    for (const da of [-0.12, 0.14]) { const s = shoreAt(L.x, L.z, a0 + da, L.r * 0.7, L.r * 2.2); if (s && okFree(s.x, s.z)) spots.push(one('shore', s)) }
    const s = shoreAt(L.x, L.z, a0 + 0.3, L.r * 0.7, L.r * 2.2) // a swim: in from the shore to a point of deep water and round in slow circles
    if (s) { const wx = L.x + Math.cos(a0 + 0.3) * L.r * 0.62, wz = L.z + Math.sin(a0 + 0.3) * L.r * 0.62; if (waterDepth(wx, wz) > 1.2) spots.push(one('swim', s, { water: { x: wx, z: wz } })) }
  }
  { const p = back(2.6, 1.9); if (standable(p.x, p.z)) spots.push(one('free', stand(p.x, p.z, S.yaw))) }
  return { spots }
}

/** Palm Cove: towels on the sand, a volleyball court, swims in the lagoon, the tiki bar (a barman and his stools) */
export const COVE_SHORE = (a: number) => { let rr = 38; while (rr < 140 && landHeight(COVE.x + Math.cos(a) * rr, COVE.z + Math.sin(a) * rr) < COVE.level) rr += 0.5; return rr }
const coveAt = (a: number, r: number) => ({ x: COVE.x + Math.cos(a) * r, z: COVE.z + Math.sin(a) * r })
const toLagoon = (a: number) => Math.atan2(-Math.cos(a), -Math.sin(a))
/** the volleyball court: centre on the sand, its long axis along the shore (net across it); `yaw` faces along the axis */
export const VOLLEY = (() => { const a = 0.74, c = coveAt(a, COVE_SHORE(a) + 3.2); return { ...c, yaw: toLagoon(a) + Math.PI / 2, a } })()
function cove() {
  const spots: Spot[] = []
  { // tiki: the bar stands 2.6 m landward of its spot; the barman behind the counter, three stools on the water side
    const a = COVE_AT.tiki, o = coveAt(a, 79 + 2.6 + 1.2), y = toLagoon(a)
    spots.push(one('tend', stand(o.x, o.z, y)))
    const t = Math.atan2(Math.sin(a), -Math.cos(a)) // tangent
    spots.push({ kind: 'bar', cx: o.x, cz: o.z, yaw: y + Math.PI, slots: [-1.1, 0, 1.1].map((k) => { const p = coveAt(a, 79.6); return stand(p.x + Math.sin(t) * k * 0.9, p.z + Math.cos(t) * k * 0.9, y + Math.PI) }) })
  }
  { const V = VOLLEY, s = Math.sin(V.yaw), c = Math.cos(V.yaw), px = Math.cos(V.yaw), pz = -Math.sin(V.yaw) // two a side, across the net
    const slots = [[-3, -0.9], [-2.2, 0.9], [3, 0.9], [2.2, -0.9]].map(([along, side]) => { const x = V.x + s * along + px * side, z = V.z + c * along + pz * side; return stand(x, z, along < 0 ? V.yaw : V.yaw + Math.PI) })
    spots.push({ kind: 'volley', cx: V.x, cz: V.z, yaw: V.yaw, slots }) }
  for (let k = 0; k < 6; k++) { const a = 0.98 + k * 0.1, p = coveAt(a, COVE_SHORE(a) + 4.6 + (k % 2) * 1.2); spots.push(one('sand', stand(p.x, p.z, toLagoon(a) + Math.PI, 'lie'))) }
  for (const a of [0.5, 0.9, 1.25]) { const sr = COVE_SHORE(a), s = coveAt(a, sr + 1.2), w = coveAt(a, sr - 9); if (waterDepth(w.x, w.z) > 1.1) spots.push(one('swim', stand(s.x, s.z, toLagoon(a)), { water: w })) }
  for (const a of [0.55, 0.95]) { const p = coveAt(a, COVE_SHORE(a) + 9); spots.push(ring(p.x, p.z, a)) }
  for (const a of [0.42, 1.12, 1.45]) { const p = coveAt(a, COVE_SHORE(a) + 2.2); spots.push(one('view', stand(p.x, p.z, toLagoon(a)))) }
  const e = coveAt(0.8, COVE_SHORE(0.8) + 34)
  return { spots, exits: [[e.x, e.z] as P2] }
}

function mere() {
  const spots: Spot[] = [], c = Math.cos(CAMP.yaw), s = Math.sin(CAMP.yaw)
  spots.push({ ...ring(CAMP.x, CAMP.z, CAMP.yaw), kind: 'fire' }) // campers sit round the fire ring (logs and a fire you can light)
  { const x = CAMP.x + -6 * c + 2 * s, z = CAMP.z - -6 * s + 2 * c; if (standable(x, z)) spots.push(ring(x, z, 0.4)) }
  for (const cab of CABINS) { if (Math.hypot(cab.x - CAMP.x, cab.z - CAMP.z) > 40) continue
    const x = cab.x + Math.sin(cab.yaw) * 4.4, z = cab.z + Math.cos(cab.yaw) * 4.4; if (standable(x, z)) spots.push(one('door', stand(x, z, cab.yaw + Math.PI))) }
  const a0 = Math.atan2(CAMP.z - MERE.z, CAMP.x - MERE.x)
  for (const da of [-0.2, 0.22]) { const sh = shoreAt(MERE.x, MERE.z, a0 + da, MERE.r * 0.6, MERE.r * 1.8); if (sh) spots.push(one('shore', sh)) }
  for (const [x, z] of scatter(CAMP.x, CAMP.z, 6, 22, 3, 53, (x, z) => standable(x, z) && !CABINS.some((q) => Math.hypot(q.x - x, q.z - z) < 6.5), 5)) spots.push(one('free', stand(x, z, face(x, z, MERE.x, MERE.z))))
  return { spots }
}

function farm() {
  const spots: Spot[] = []
  for (const [x, z] of scatter(FARMSTEAD.x, FARMSTEAD.z, 35, 52, 4, 61, (x, z) => standable(x, z) && (cropAt(x, z)?.kind ?? 5) < 3 || cropAt(x, z)?.kind === 4, 5)) spots.push(one('crop', stand(x, z, face(x, z, FARMSTEAD.x, FARMSTEAD.z) + 1.2, 'crouch')))
  spots.push(ring(BELL.x + 1.5, BELL.z + 1.5, 0.5))
  { const x = HAY_SEAT.x + 2.2, z = HAY_SEAT.z; spots.push(ring(x, z, 1.2)) }
  spots.push(one('door', stand(FARMHOUSE.x, FARMHOUSE.z + FARMHOUSE.d / 2 + 1.3, Math.PI)))
  spots.push(one('free', stand(BARN.x - 3, BARN.z + BARN.d / 2 + 1.6, Math.PI)))
  return { spots }
}

/** Alpenrose's chalets, barn and chapel (x, z, yaw, half-size), as frostScene.ts builds them: keep in step with it */
const ALPEN_HOUSES: [number, number, number, number][] = [[212, -278, 0, 5], [231, -280, 0, 5], [252, -280, 0, 5], [246, -249, Math.PI, 5], [262, -247, Math.PI + 0.2, 5], [279, -246, Math.PI - 0.35, 6], [207, -265, Math.PI / 2 + 0.55, 6]]
function alpen() {
  const clear = (x: number, z: number) => standable(x, z) && ALPEN_HOUSES.every(([hx, hz, , r]) => Math.hypot(x - hx, z - hz) > r + 2) && Math.hypot(x - FOUNTAIN.x, z - FOUNTAIN.z) > 3.5
  const spots: Spot[] = [ring(FOUNTAIN.x + 3.4, FOUNTAIN.z + 0.6, 0.3)]
  for (const [x, z] of scatter(ALPENROSE.x, ALPENROSE.z, 4, ALPENROSE.r * 0.85, 4, 71, clear, 5)) spots.push(one('free', stand(x, z, face(x, z, FOUNTAIN.x, FOUNTAIN.z))))
  for (const [x, z] of scatter(FOUNTAIN.x, FOUNTAIN.z, 6, 16, 1, 73, clear, 5)) spots.push(ring(x, z, 1))
  for (const [hx, hz, yaw] of ALPEN_HOUSES.slice(0, 5)) { const x = hx + Math.sin(yaw) * 4.6, z = hz + Math.cos(yaw) * 4.6; if (standable(x, z)) spots.push(one('door', stand(x, z, yaw + Math.PI))) } // the front of each chalet
  return { spots }
}

function observatory() {
  const spots: Spot[] = []
  for (const a of [-2.6, -1.9, 2.4]) { const x = OBSERVATORY.x + Math.cos(a) * (OBSERVATORY.r - 2.5), z = OBSERVATORY.z + Math.sin(a) * (OBSERVATORY.r - 2.5); if (standable(x, z)) spots.push(one('view', stand(x, z, face(OBSERVATORY.x, OBSERVATORY.z, x, z)))) }
  { const x = OBSERVATORY.x - 5, z = OBSERVATORY.z + 3; if (standable(x, z)) spots.push(ring(x, z, 0.2)) }
  for (const a of [-2.2, 2.0]) { const x = OBSERVATORY.x + Math.cos(a) * (OBSERVATORY.r - 6), z = OBSERVATORY.z + Math.sin(a) * (OBSERVATORY.r - 6); if (standable(x, z) && slope(x, z) < 0.2) spots.push(one('sand', stand(x, z, SUN_YAW, 'lie'))) }
  return { spots }
}

const DEFS: Def[] = [
  { key: 'village', name: 'Lindenbrook', kind: 'village', x: VILLAGE.x, z: VILLAGE.z, r: 20, block: 110, build: village },
  { key: 'pond', name: 'the pond', kind: 'park', x: POND.x, z: POND.z, r: 30, block: 95, build: pond },
  { key: 'garden', name: 'the flower garden', kind: 'park', x: GARDEN.x, z: GARDEN.z, r: 15, block: 100, build: garden },
  { key: 'river', name: 'the river bank', kind: 'lake', x: BENCHES[4].x, z: BENCHES[4].z, r: 22, block: 105, build: river },
  { key: 'pasture', name: 'the pasture', kind: 'farm', x: PASTURE.x, z: PASTURE.z, r: PASTURE.r + 6, block: 120, build: pasture },
  { key: 'hill', name: 'the hilltop', kind: 'view', x: BENCHES[5].x, z: BENCHES[5].z, r: 10, block: 115, build: () => viewpoint(5, 5.5) },
  ...[0, 1, 2].map((i): Def => { const S = SCENIC[i], bi = BENCHES.findIndex((b) => b.x === S.x && b.z === S.z); return { key: `look${i}`, name: S.name, kind: 'view', x: S.x, z: S.z, r: 10, block: 120, build: () => viewpoint(bi, 5) } }),
  ...[3, 4, 5, 6].map((i): Def => ({ key: `pic${i - 3}`, name: SCENIC[i].name.replace(' picnic', ''), kind: i < 5 ? 'lake' : 'park', x: SCENIC[i].x, z: SCENIC[i].z, r: 18, block: 105, build: () => picnic(i) })),
  { key: 'cove', name: 'Palm Cove', kind: 'beach', ...coveAt(0.85, COVE_SHORE(0.85) + 6), r: 34, block: 100, build: cove },
  { key: 'mere', name: 'Long Mere', kind: 'lake', x: CAMP.x, z: CAMP.z, r: 30, block: 110, build: mere },
  { key: 'farm', name: 'Hayfield', kind: 'farm', x: FARMSTEAD.x, z: FARMSTEAD.z, r: 50, block: 115, build: farm },
  { key: 'alpen', name: 'Alpenrose', kind: 'mountain', x: ALPENROSE.x, z: ALPENROSE.z, r: 24, block: 110, build: alpen },
  { key: 'observatory', name: 'the observatory', kind: 'mountain', x: OBSERVATORY.x, z: OBSERVATORY.z, r: 16, block: 120, build: observatory },
]

const built = new Map<string, Hub>()
export const HUB_DEFS = DEFS.map(({ key, name, kind, x, z, r, block }) => ({ key, name, kind, x, z, r, block }))
/** a place's spots, built the first time someone comes near (a few hundred terrain samples) */
export function hub(key: string): Hub {
  let h = built.get(key); if (h) return h
  const d = DEFS.find((q) => q.key === key)!, b = d.build()
  h = { key, name: d.name, kind: d.kind, x: d.x, z: d.z, r: d.r, block: d.block, spots: b.spots, exits: b.exits ?? exitsFor(d.x, d.z, d.r + 6) }
  built.set(key, h); return h
}

/* ------------------------------------------------------------------ routes for people passing through ------------------------------------------------------------------ */

export interface Route { key: string; pts: P2[]; loop: boolean; len: number; cum: number[] }
function route(key: string, pts: P2[], loop: boolean, side = 0): Route {
  let P = pts
  if (side) P = pts.map(([x, z], i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; return [x - (dz / l) * side, z + (dx / l) * side] as P2 })
  const cum = [0]; for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]))
  let len = cum[cum.length - 1]; if (loop) len += Math.hypot(P[0][0] - P[P.length - 1][0], P[0][1] - P[P.length - 1][1])
  return { key, pts: P, loop, len, cum }
}
/** the road loop's verge (joggers keep to the side, off the tarmac) and the meadow paths (walkers go there and back) */
export const ROUTES: Route[] = [
  route('road', ROADS[1], true, ROAD_W + 1.7),
  route('path0', PATHS[0], false), route('path1', PATHS[1], false), route('path2', PATHS[2], false),
  ...WALKS.slice(0, 3).map((w, i) => route(`walk${i}`, w, false)),
]
/** a point s metres along a route (looping, or there and back), and the heading of travel there */
export function along(R: Route, s: number, out = { x: 0, z: 0, yaw: 0 }) {
  let back = false
  if (R.loop) s = ((s % R.len) + R.len) % R.len
  else { const m = ((s % (2 * R.len)) + 2 * R.len) % (2 * R.len); back = m > R.len; s = back ? 2 * R.len - m : m }
  const P = R.pts, C = R.cum
  let i = 1; while (i < C.length && C[i] < s) i++
  let a: P2, b: P2, t: number
  if (i >= C.length) { a = P[P.length - 1]; b = P[0]; t = (s - C[C.length - 1]) / Math.max(1e-6, R.len - C[C.length - 1]) } else { a = P[i - 1]; b = P[i]; t = (s - C[i - 1]) / Math.max(1e-6, C[i] - C[i - 1]) }
  out.x = a[0] + (b[0] - a[0]) * t; out.z = a[1] + (b[1] - a[1]) * t; out.yaw = Math.atan2(b[0] - a[0], b[1] - a[1]) + (back ? Math.PI : 0)
  return out
}

/** water a person can wade into here, for swimmers: level at the point (the pond, a lake, the cove) */
export const swimDepth = (x: number, z: number) => waterLevel(x, z) - height(x, z)
