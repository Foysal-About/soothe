// Harbourlight City: a small, friendly harbour town on a flat shelf above the sea. Streets run on a 40 m grid (arithmetic, no
// lists), a park takes the middle four blocks, the promenade and a pier face the sea to the south (+z), and steep green hills
// close the other three sides. Decks (pier, breakwater), the outdoor stair and the rooftop garden are part of `height`.
import type { RealmInfo } from './types'
import { fbm, smoothstep, vnoise } from '../noise'

/** street level, kerb rise, and the level of every pavement, plaza and lawn */
export const G = 2.5, KERB = 0.12, LOT = G + KERB
/** streets: north-south at x = 40k (|k| <= 3), east-west at z = -100 + 40m (m 0..4); half road width */
export const PITCH = 40, ROAD = 3
/** the city shelf: |x| <= HALF_X, z from NORTH to the quay at QUAY */
export const HALF_X = 138, NORTH = -125, QUAY = 108
export const PARK = { x0: -37, x1: 37, z0: -17, z1: 57 }
export const POND = { x: 18, z: 40, r: 8, y: LOT - 0.1 }
export const FOUNTAIN = { x: 0, z: 20, r: 4.2 }
export const PIER = { x0: 15.5, x1: 20.5, z0: 104, z1: 160, y: G + 0.3 }
/** the breakwater, with the lighthouse on its round end */
export const MOLE = { x0: 96, x1: 104, z0: 104, z1: 172, y: G + 0.1, ex: 100, ez: 174, er: 7 }
/** the rooftop-garden building and its outdoor stair (a ramp up its west side, climbing northward) */
export const TOWER = { x0: 92, x1: 112, z0: -12, z1: 8, y: LOT + 10 }
export const STAIR = { x0: 87.6, x1: 92, zBot: 14, zTop: -4 }
/** enterable shops: centre, yaw (door in the local +z wall), w along local x, d along local z */
export const CAFE = { x: -56, z: 40, yaw: Math.PI / 2, w: 14, d: 12 }
export const MARKET = { x: 56, z: 40, yaw: -Math.PI / 2, w: 14, d: 12 }
export const WHEEL = { x: -60, z: 88, r: 14, hub: LOT + 16.5 }
/** the hidden courtyard and its mural alley, which leaves the pavement of the z = -20 street and runs toward -z */
export const COURT = { x0: -107, x1: -93, z0: -47, z1: -33 }
export const ALLEY = { x0: -101.5, x1: -98.5, z0: -33, z1: -25 }

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)

export function inPark(x: number, z: number) { return x >= PARK.x0 && x <= PARK.x1 && z >= PARK.z0 && z <= PARK.z1 }
/** on the asphalt (street or crossing), not a pavement */
export function isRoad(x: number, z: number) {
  if (Math.abs(x) > HALF_X || z < NORTH || z > 63 || inPark(x, z)) return false
  const kx = Math.round(x / PITCH)
  if (Math.abs(x - kx * PITCH) <= ROAD && Math.abs(kx) <= 3 && z >= -103) return true
  const kz = Math.round((z + 100) / PITCH)
  return Math.abs(z + 100 - kz * PITCH) <= ROAD && kz >= 0 && kz <= 4 && Math.abs(x) <= (kz === 4 ? HALF_X : 123)
}

/** the land without decks: the city shelf, the hills around it and the sea floor */
function land(x: number, z: number) {
  const ax = Math.abs(x)
  if (ax <= HALF_X && z >= NORTH && z <= QUAY) {
    if (isRoad(x, z)) return G
    const px = x - POND.x, pz = z - POND.z, pd = px * px + pz * pz
    if (pd < POND.r * POND.r) return LOT - 1.0 * (1 - pd / (POND.r * POND.r))
    return LOT
  }
  const base = z > QUAY ? G - 9 * smoothstep(QUAY, QUAY + 1.5, z) : G
  const d = Math.hypot(Math.max(0, ax - HALF_X), Math.max(0, NORTH - z))
  if (d < 1) return base
  const e = d - 4 + 8 * (fbm(x * 0.015, z * 0.015, 2) - 0.5)
  if (e <= 0) return base
  const cap = 48 + 30 * vnoise(x * 0.01 + 4, z * 0.01)
  return base + Math.min(2.1 * e, cap) + (2.1 * e > cap ? 6 * fbm(x * 0.03, z * 0.03, 2) : 0)
}

function height(x: number, z: number) {
  if (z > MOLE.z0) {
    if (x >= PIER.x0 && x <= PIER.x1 && z <= PIER.z1) return PIER.y
    if (x >= MOLE.x0 && x <= MOLE.x1 && z <= MOLE.z1) return MOLE.y
    const ex = x - MOLE.ex, ez = z - MOLE.ez
    if (ex * ex + ez * ez < MOLE.er * MOLE.er) return MOLE.y
  }
  if (x >= STAIR.x0 && x <= TOWER.x1 && z >= TOWER.z0 && z <= STAIR.zBot) {
    if (x >= TOWER.x0) { if (z <= TOWER.z1) return TOWER.y }
    else return LOT + 10 * clamp01((STAIR.zBot - z) / (STAIR.zBot - STAIR.zTop))
  }
  return land(x, z)
}

function water(x: number, z: number) {
  if (z > QUAY - 1) return 0
  const px = x - POND.x, pz = z - POND.z
  return px * px + pz * pz < (POND.r + 0.5) ** 2 ? POND.y : -Infinity
}

export const CITY: RealmInfo = {
  id: 5, key: 'city', name: 'Harbourlight City', seasonal: true, seasonWeather: { winter: 'snow' },
  blurb: 'A small harbour city: a café, a park with a fountain, a pier, a Ferris wheel and a garden on a roof.',
  spawn: { x: 0, z: 76, yaw: 0 },
  height, water,
  spots: [
    { key: 'alley', kind: 'find', x: -100, z: -29, r: 2.5, label: 'Mural alley', note: 'Someone painted the sea on these walls, wave by wave.' },
    { key: 'courtyard', kind: 'find', x: -100, z: -40, r: 5, label: 'Secret courtyard garden', note: 'A quiet garden, hidden behind the houses.' },
    { key: 'rooftop', kind: 'find', x: 104, z: -2, r: 6, label: 'Rooftop garden', note: 'The whole harbour, all at once.' },
    { key: 'lighthouse', kind: 'find', x: 100, z: 168, r: 4, label: 'Harbour lighthouse', note: 'It has kept boats safe for a long time.' },
    { key: 'bookcat', kind: 'find', x: -20, z: -24, r: 2.5, label: 'The bookshop cat', note: 'Asleep in the window, on a pile of poems.' },
    { key: 'ducks', kind: 'find', x: 18, z: 30.5, r: 3, label: 'Duck pond', note: 'The ducks drift by without a care.' },
    { key: 'library', kind: 'find', x: -28, z: 50, r: 2.5, label: 'Little free library', note: 'Take a book, leave a book.' },
    { key: 'locks', kind: 'find', x: 18, z: 132, r: 3, label: 'Love locks on the pier', note: 'Little padlocks, each one a promise.' },
    { key: 'parkBench', kind: 'sit', x: 9, z: 29, r: 1.6, label: 'Sit by the fountain', yaw: -0.75 * Math.PI },
    { key: 'pierEnd', kind: 'sit', x: 18, z: 157, r: 1.6, label: 'Sit at the end of the pier', yaw: 0 },
    { key: 'cafeTable', kind: 'sit', x: -47, z: 37, r: 1.6, label: 'Sit at a café table', yaw: Math.PI / 2 },
    { key: 'roofBench', kind: 'sit', x: 104, z: 5.5, r: 1.6, label: 'Sit on the roof', yaw: 0 },
    { key: 'courtBench', kind: 'sit', x: -100, z: -45, r: 1.6, label: 'Sit in the courtyard', yaw: 0 },
    { key: 'coffee', kind: 'use', x: -58.3, z: 40, r: 2.5, label: 'Order a coffee', mug: true },
    { key: 'flowers', kind: 'use', x: 20, z: -24, r: 2.5, label: 'Buy a bunch of flowers' },
    { key: 'coin', kind: 'use', x: 0, z: 25.5, r: 2.5, label: 'Toss a coin in the fountain' },
    { key: 'wheel', kind: 'use', x: -60, z: 80, r: 4, label: 'Light up the wheel' },
    { key: 'fruit', kind: 'use', x: 53, z: 43, r: 2.5, label: 'Buy a bag of fruit' },
  ],
  zones: [
    { x: 0, z: 88, r: 60, name: 'Harbour Promenade', note: 'Salt air, gulls and the slow turn of the wheel.' },
    { x: 0, z: 20, r: 36, name: 'Fountain Park', note: 'Green paths and a fountain in the middle.' },
    { x: -56, z: 40, r: 16, name: 'Lantern Corner', note: 'Coffee, warm light and the smell of bread.' },
    { x: -100, z: -40, r: 12, name: 'Hidden Courtyard', note: 'A garden only the curious find.' },
    { x: 100, z: 145, r: 30, name: 'The Breakwater', note: 'Out where the sea is wide and calm.' },
  ],
  load: () => import('./cityScene'),
}
