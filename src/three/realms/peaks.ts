// Frostfall Peaks: a snowy bowl ringed by high white mountains. A big frozen lake you can walk across, a log lodge with a
// fire, a steaming hot spring, a lone peak with a winding path to a summit cairn, an ice cave with a crystal chamber, a
// frozen waterfall, an old cable-car station and a secret passage under the snow. Land only: plain data and fast functions.
import type { RealmInfo, RealmSpot, RealmZone } from './types'
import { fbm, mix, smoothstep, vnoise } from '../noise'

type Pt = readonly [number, number]

const CX = 0, CZ = 10, AX = 220, AZ = 205
/** metres past the foot of the mountains (negative inside the bowl) */
export function edge(x: number, z: number) {
  const ex = (x - CX) / AX, ez = (z - CZ) / AZ
  return (Math.sqrt(ex * ex + ez * ez) - 1) * AZ + 6 * (vnoise(x / 50 - 4.1, z / 50 + 8.7) - 0.5)
}
function valley(x: number, z: number) { return 10 + 0.05 * (CZ - z) + 9 * (fbm(x / 95 + 11, z / 95 - 3, 3) - 0.5) }
function mountains(x: number, z: number, dr: number) {
  if (dr <= 0) return 0
  let h = dr < 4 ? 0.375 * dr * dr : dr < 45 ? 3 * (dr - 2) : 129 + 1.1 * (dr - 45)
  if (dr > 4) h += 8 * fbm(x / 45, z / 45, 3) * smoothstep(4, 40, dr)
  if (dr > 25) h += 170 * smoothstep(25, 110, dr) * (fbm(x / 70 - 5.3, z / 70 + 2.2, 3) - 0.25)
  return h
}
/** a ray from the middle of the bowl to the foot of the mountains (minus `back` metres) */
function foot(dx: number, dz: number, back: number) {
  const l = Math.hypot(dx, dz); dx /= l; dz /= l
  let r = 60; while (edge(CX + dx * r, CZ + dz * r) < 0 && r < 320) r += 0.25
  return { x: CX + dx * (r - back), z: CZ + dz * (r - back), dx, dz }
}
const ring = (f: (x: number, z: number) => number, x: number, z: number, rx0: number, rx1: number, rz0 = rx0, rz1 = rx1) => {
  let m = Infinity
  for (let a = 0; a < 32; a++) for (let k = 0; k <= 3; k++) { const t = (a / 32) * Math.PI * 2; m = Math.min(m, f(x + Math.cos(t) * mix(rx0, rx1, k / 3), z + Math.sin(t) * mix(rz0, rz1, k / 3))) }
  return m
}

// ---- the frozen lake: a flat sheet of ice you walk on (not water) ----
export const LAKE = { x: -50, z: 70, rx: 64, rz: 46 }
/** 1 at the lake's shore, less inside */
export function lakeD(x: number, z: number) {
  const dx = x - LAKE.x, dz = z - LAKE.z
  return Math.hypot(dx / LAKE.rx, dz / LAKE.rz) / (1 + 0.05 * Math.sin(dx * 0.08 + 1) + 0.05 * Math.sin(dz * 0.1 - 2))
}
export const ICE = ring(valley, LAKE.x, LAKE.z, LAKE.rx * 0.88, LAKE.rx * 1.45, LAKE.rz * 0.88, LAKE.rz * 1.45) - 0.3

// ---- the hot spring: real, warm, shallow water ----
export const SPRING = { x: 112, z: 78, r: 9 }
export const WS = ring(valley, SPRING.x, SPRING.z, SPRING.r, SPRING.r * 1.45) - 0.15

// ---- Lantern Peak: a steep cone with a ledge path spiralling up it ----
export const LODGE_AT = { x: 55, z: 8 }
export const PEAK = { x: -112, z: -78, r0: 36, top: 6, slope: 1.6, pitch: 11, w: 2.1 }
const PB = PEAK.pitch / (Math.PI * 2), PHI_MAX = (PEAK.r0 - PEAK.top) / PB
export const PEAK_TH0 = Math.atan2(LODGE_AT.z - PEAK.z, LODGE_AT.x - PEAK.x) // the path starts on the side facing the lodge
export const PEAK_H = PEAK.slope * (PEAK.r0 - PEAK.top)
/** the path's centre at `phi` radians along it: x, z and its height above the land */
export function peakPath(phi: number) {
  const rp = PEAK.r0 - PB * phi, a = PEAK_TH0 + phi
  return { x: PEAK.x + Math.cos(a) * rp, z: PEAK.z + Math.sin(a) * rp, y: PEAK.slope * PB * phi }
}
export const PEAK_PHI_MAX = PHI_MAX
function peak(x: number, z: number) {
  const dx = x - PEAK.x, dz = z - PEAK.z, r = Math.hypot(dx, dz)
  if (r >= PEAK.r0 + PEAK.w + 1) return 0
  const cone = PEAK.slope * Math.max(0, PEAK.r0 - Math.max(r, PEAK.top))
  let th = Math.atan2(dz, dx) - PEAK_TH0; th = ((th % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)
  let best = Infinity, hp = 0
  const k0 = Math.round(((PEAK.r0 - r) / PB - th) / (Math.PI * 2))
  for (let k = k0 - 1; k <= k0 + 1; k++) {
    const phi = th + k * Math.PI * 2; if (phi < 0 || phi > PHI_MAX) continue
    const d = Math.abs(r - (PEAK.r0 - PB * phi)); if (d < best) { best = d; hp = PEAK.slope * PB * phi }
  }
  return best < PEAK.w + 0.8 ? mix(hp, cone, smoothstep(PEAK.w, PEAK.w + 0.8, best)) : cone
}

// ---- cuts into the mountains: the ice cave and the secret passage (level floors; roofs are meshes) ----
export interface Cut { x: number; z: number; dx: number; dz: number; y: number; hw: number; len: number; room: number; rr: number; rise: number; wind: number; drift: number }
const cut = (f: ReturnType<typeof foot>, hw: number, len: number, room: number, rr: number, rise = 0, wind = 0, drift = 0): Cut => ({ x: f.x, z: f.z, dx: f.dx, dz: f.dz, y: valley(f.x, f.z), hw, len, room, rr, rise, wind, drift })
export const CAVE = cut(foot(0.62, -0.78, 1), 3, 16, 23, 7)
export const PASSAGE = cut(foot(-0.74, 0.67, 1), 2.4, 20, 28, 8.5, 0.06, 2.2, 1.3)
/** along (u) and across (v) a cut, with its winding taken out */
export function cutUV(c: Cut, x: number, z: number) {
  const ox = x - c.x, oz = z - c.z, u = ox * c.dx + oz * c.dz
  return { u, v: -ox * c.dz + oz * c.dx - (c.wind ? c.wind * Math.sin(Math.max(0, u - 2) * 0.22) : 0) }
}
/** a point on a cut's centre line, u metres in */
export function cutAt(c: Cut, u: number) {
  const v = c.wind ? c.wind * Math.sin(Math.max(0, u - 2) * 0.22) : 0
  return { x: c.x + c.dx * u - c.dz * v, z: c.z + c.dz * u + c.dx * v }
}
export const cutFloor = (c: Cut, u: number) => c.y + c.rise * Math.max(0, Math.min(u, c.room)) + c.drift * Math.exp(-(((u - 1.5) / 2.2) ** 2))
function cutH(c: Cut, x: number, z: number, h: number) {
  const ox = x - c.x, oz = z - c.z
  if (ox * ox + oz * oz > (c.room + c.rr + 14) ** 2) return h
  const { u, v } = cutUV(c, x, z)
  if (u < -1 || Math.abs(v) > c.rr + 14) return h
  const f = cutFloor(c, u)
  const corridor = f + 8 * (Math.max(0, Math.abs(v) - c.hw) + Math.max(0, u - c.len))
  const room = f + 8 * Math.max(0, Math.hypot(v, u - c.room) - c.rr)
  return Math.min(h, corridor, room)
}

// ---- buildings ----
export interface Lot { x: number; z: number; yaw: number; w: number; d: number; y: number }
export const toLot = (b: Lot, x: number, z: number) => { const c = Math.cos(b.yaw), s = Math.sin(b.yaw), dx = x - b.x, dz = z - b.z; return [dx * c - dz * s, dx * s + dz * c] as const }
export const fromLot = (b: Lot, lx: number, lz: number) => { const c = Math.cos(b.yaw), s = Math.sin(b.yaw); return [b.x + lx * c + lz * s, b.z - lx * s + lz * c] as const }
const lot = (x: number, z: number, yaw: number, w: number, d: number, y = valley(x, z) + 0.12): Lot => ({ x, z, yaw, w, d, y })
export const LODGE = lot(LODGE_AT.x, LODGE_AT.z, Math.atan2(LAKE.x - LODGE_AT.x, LAKE.z - LODGE_AT.z), 13, 10)
export const HUT = lot(-34, 84, 0.5, 2.6, 2.2, ICE)
const CS_F = foot(1, -0.12, 14)
export const STATION = lot(CS_F.x, CS_F.z, Math.atan2(-CS_F.dx, -CS_F.dz), 9, 7)
const LOTS = [LODGE, STATION]

export function height(x: number, z: number) {
  let h = valley(x, z)
  for (const b of LOTS) {
    const dx = x - b.x, dz = z - b.z; if (dx * dx + dz * dz > 225) continue
    const [lx, lz] = toLot(b, x, z), o = Math.max(Math.abs(lx) - b.w / 2, Math.abs(lz) - b.d / 2, 0)
    if (o < 3) h = mix(b.y, h, smoothstep(0, 3, o))
  }
  const ld = lakeD(x, z)
  if (ld < 1.3) h = ld < 1 ? ICE : mix(ICE, h, smoothstep(1, 1.3, ld))
  const sx = x - SPRING.x, sz = z - SPRING.z, sd = Math.sqrt(sx * sx + sz * sz) / SPRING.r
  if (sd < 1.45) h = sd < 1 ? WS - 1.25 * (1 - sd ** 4) : mix(WS, h, smoothstep(1, 1.45, sd))
  h += peak(x, z)
  const dr = edge(x, z)
  if (dr > 0) h += mountains(x, z, dr)
  h = cutH(CAVE, x, z, h)
  return cutH(PASSAGE, x, z, h)
}
export function water(x: number, z: number) {
  const sx = x - SPRING.x, sz = z - SPRING.z
  return sx * sx + sz * sz < SPRING.r * SPRING.r ? WS : -Infinity
}

// ---- paths (painted only) ----
export const SPAWN = { x: 36, z: 26, yaw: Math.atan2(LAKE.x - 36, LAKE.z - 26) }
const door = (b: Lot, out = 2) => fromLot(b, 0, b.d / 2 + out)
const start = peakPath(0), caveIn = cutAt(CAVE, 0)
export const LAKE_BENCH = { x: LAKE.x, z: LAKE.z - LAKE.rz * 1.12 }
export const PATHS: Pt[][] = [
  [[SPAWN.x, SPAWN.z], door(LODGE, 2)],
  [door(LODGE, 2), [30, 22], [LAKE_BENCH.x + 30, LAKE_BENCH.z - 4], [LAKE_BENCH.x, LAKE_BENCH.z - 2]],
  [door(LODGE, 2), [72, 40], [96, 66], [SPRING.x - 10, SPRING.z - 6]],
  [[LAKE_BENCH.x, LAKE_BENCH.z - 2], [-70, 0], [start.x + 6, start.z + 4], [start.x, start.z]],
  [door(LODGE, 2), [70, -20], [caveIn.x - CAVE.dx * 6, caveIn.z - CAVE.dz * 6], [caveIn.x, caveIn.z]],
  [door(LODGE, 2), [100, -6], door(STATION, 2)],
]

// ---- spots ----
export const FIRE = { lx: 0, lz: -4.1 }
export const FIRESIDE = { lx: 0, lz: -2.3 }
export const STOVE = { lx: 5.2, lz: -3.6 }
const lodgeSpot = (lx: number, lz: number) => { const [x, z] = fromLot(LODGE, lx, lz); return { x, z } }
export const FALLS = (() => { const m = cutAt(CAVE, 0), sx = -CAVE.dz, sz = CAVE.dx; return { x: m.x + sx * 15 - CAVE.dx * 3, z: m.z + sz * 15 - CAVE.dz * 3 } })()
const top = { x: PEAK.x + Math.cos(PEAK_TH0) * 3, z: PEAK.z + Math.sin(PEAK_TH0) * 3 }
const toLake = Math.atan2(LAKE.x - top.x, LAKE.z - top.z)
const cave1 = cutAt(CAVE, 3), chamber = cutAt(CAVE, CAVE.room), pass = cutAt(PASSAGE, 9), hollow = cutAt(PASSAGE, PASSAGE.room)
const [hx, hz] = fromLot(HUT, 0, HUT.d / 2 + 1.6), [stx, stz] = door(STATION, 2.5)
const spots: RealmSpot[] = [
  { key: 'iceCave', ...cave1, r: 3, kind: 'find', label: 'Ice cave', note: 'The light turns blue in here, and every sound goes soft.' },
  { key: 'crystalChamber', ...chamber, r: 4, kind: 'find', label: 'Crystal chamber', note: 'A hidden room of ice crystals, glowing all on their own.' },
  { key: 'frozenFalls', ...FALLS, r: 4, kind: 'find', label: 'Frozen waterfall', note: 'A waterfall caught mid-tumble, holding its breath until spring.' },
  { key: 'cableCar', x: stx, z: stz, r: 3.5, kind: 'find', label: 'Old cable-car station', note: 'The little red cabin still hangs on its cable, waiting patiently.' },
  { key: 'summit', x: PEAK.x, z: PEAK.z, r: 3, kind: 'find', label: 'Lantern Peak summit', note: 'You made it to the top. The whole white world below, and so much sky.' },
  { key: 'secretPassage', ...pass, r: 2.5, kind: 'find', label: 'Snow-buried passage', note: 'Behind the snowdrift, a narrow way between the rocks.' },
  { key: 'hiddenHollow', ...hollow, r: 4, kind: 'find', label: 'Hidden hollow', note: 'A secret snowy hollow. Someone built a snowman here and left a sled behind.' },
  { key: 'hotSpring', x: SPRING.x - SPRING.r * 1.15, z: SPRING.z, r: 3, kind: 'find', label: 'Hot spring', note: 'Warm water steaming in the snow. Cold noses, warm toes.' },
  { key: 'fishingHut', x: hx, z: hz, r: 3, kind: 'find', label: 'Ice-fishing hut', note: 'A tiny hut out on the ice, with a stool and a round hole for patient fishing.' },
  { key: 'fireside', ...lodgeSpot(FIRESIDE.lx, FIRESIDE.lz), r: 1.6, kind: 'sit', label: 'Sit by the fire', yaw: LODGE.yaw + Math.PI },
  { key: 'lakeBench', ...LAKE_BENCH, r: 2, kind: 'sit', label: 'Sit by the frozen lake', yaw: 0 },
  { key: 'summitRock', ...top, r: 2, kind: 'sit', label: 'Rest at the summit', yaw: toLake },
  { key: 'fire', ...lodgeSpot(-2.2, -3), r: 1.6, kind: 'use', label: 'Light the fire' },
  { key: 'tea', ...lodgeSpot(STOVE.lx - 0.9, STOVE.lz + 1.2), r: 1.6, kind: 'use', label: 'Brew mountain tea', mug: true },
  { key: 'lanterns', x: LAKE_BENCH.x + 3.5, z: LAKE_BENCH.z - 0.5, r: 2.5, kind: 'use', label: 'Light the lake lanterns' },
  { key: 'cairn', x: PEAK.x - Math.cos(PEAK_TH0) * 2.5, z: PEAK.z - Math.sin(PEAK_TH0) * 2.5, r: 2.5, kind: 'use', label: 'Add a stone to the cairn' },
  { key: 'crystals', ...cutAt(CAVE, CAVE.room - 2.5), r: 3, kind: 'use', label: 'Touch the crystals' },
]

const zones: RealmZone[] = [
  { x: LAKE.x, z: LAKE.z, r: 66, name: 'Mirrorfrost Lake', note: 'Ice as smooth as glass. Listen: it sings a little as it settles.' },
  { x: LODGE.x, z: LODGE.z, r: 18, name: 'Frostfall Lodge', note: 'Woodsmoke, warm lamps and a seat by the fire.' },
  { x: PEAK.x, z: PEAK.z, r: PEAK.r0 + 4, name: 'Lantern Peak', note: 'A winding path, one easy step at a time, up into the sky.' },
  { x: SPRING.x, z: SPRING.z, r: 18, name: 'The hot spring', note: 'Steam curls up into the cold air.' },
  { ...chamber, r: 20, name: 'Ice cave', note: 'Blue light and quiet. Everything glitters.' },
]

export const PEAKS: RealmInfo = {
  id: 2, key: 'peaks', name: 'Frostfall Peaks', weather: 'snow',
  blurb: 'Snowy mountains, a frozen lake to wander across and a warm lodge fire waiting.',
  spawn: SPAWN, height, water, spots, zones,
  load: () => import('./peaksScene'),
}
