// The one big map. The home meadow sits in the middle (its land fills ±450 m); the six places that used to be separate
// destinations (src/three/realms) stand around it on the same map, each on its own 700 m tile, and a walkable mountain
// pass runs from the meadow's edge into each one. Between the tiles is wild mountain (`filler`) nobody walks on.
// Pure land and layout, no THREE: terrain.ts folds this into height/waterLevel, so walking, swimming, the partner's body
// and the minimap all work with nothing loaded. Each place's meshes still stream in only when you come near (travel.ts).
//
// The wire and the database clamp a position to ±400 per axis, so a position more than 400 m from the middle is sent as
// local coordinates of the nearest place plus its id (`rg`, and bits 5..8 of the saved `kb`) — the same format the old
// destinations used, so an older partner build still draws you right when you are both in one place.
import { REALMS, type RealmInfo } from './realms'
import { fbm, mix, smoothstep } from './noise'

/** the meadow's land runs to ±HOME (its terrain mesh), a place's land to ±TILE around its centre */
export const HOME = 450
export const TILE = 350
/** the wire's limit per axis */
export const WIRE = 400

export interface Place { id: number; info: RealmInfo; x: number; z: number }
/** where each place stands (realm id: centre). North is -z. Tiles never overlap: E/W ones touch the meadow's sides. */
const AT: Record<number, [number, number]> = {
  2: [0, -800], // Frostfall Peaks, north
  1: [800, -400], // Edelweiss Valley, north-east
  4: [800, 400], // Hanami Village, south-east
  3: [0, 800], // Coral Isles, south
  5: [-800, 400], // Harbourlight City, south-west
  6: [-800, -400], // Mistwood, north-west
}
export const PLACES: Place[] = REALMS.map((info) => ({ id: info.id, info, x: AT[info.id][0], z: AT[info.id][1] }))
export const placeById = (id: number) => PLACES.find((p) => p.id === id) ?? null

const cheb = (x: number, z: number) => Math.max(Math.abs(x), Math.abs(z))
/** the place whose tile holds x,z (the land there is the place's), else null */
export function placeAt(x: number, z: number, half = TILE): Place | null {
  if (cheb(x, z) <= HOME) return null
  for (const p of PLACES) if (Math.abs(x - p.x) <= half && Math.abs(z - p.z) <= half) return p
  return null
}

/** the wild mountains between and around the tiles; the meadow's rim and each place's rim ease into it at their edges */
export function filler(x: number, z: number) {
  const ridge = 1 - Math.abs(2 * fbm(x * 0.006 + 11, z * 0.006 - 5, 4) - 1)
  return 58 + ridge * 72 + (fbm(x * 0.021 + 3, z * 0.021 + 9, 2) - 0.5) * 18
}
/** a place's own land as it sits on the big map: its height eased into the mountains near the tile edge */
export function placeLand(p: Place, lx: number, lz: number, h: number) {
  const c = cheb(lx, lz)
  return c > 290 ? mix(h, filler(lx + p.x, lz + p.z), smoothstep(290, TILE, c)) : h
}

/* ---------------- the passes ---------------- */
/** a level-ish trail cut through the mountains from the meadow (`a`, world) into a place (`b`, the place's local coordinates) */
interface PassDef { id: number; a: [number, number]; b: [number, number] }
const PASS_DEFS: PassDef[] = [
  { id: 2, a: [0, -370], b: [0, 210] },
  { id: 1, a: [370, -120], b: [-204, 0] },
  { id: 4, a: [370, 150], b: [-192, 0] },
  { id: 3, a: [40, 372], b: [80, -60] },
  { id: 5, a: [-370, 150], b: [138, 0] },
  { id: 6, a: [-370, -150], b: [200, 0] },
]
/** half-width of the level floor, and how far the walls take to rise back to the land */
export const PASS_W = 8
const PASS_BLEND = 40
/** the floor runs this far past each end, so the trail eases into the land on both sides */
const RUN_IN = 16
export interface Pass {
  id: number; name: string
  /** the segment: from inside the meadow to inside the place (world) */
  ax: number; az: number; bx: number; bz: number
  /** the mouths: where the cut starts on the meadow's side and ends in the place */
  mouthA: [number, number]; mouthB: [number, number]
  len: number; dx: number; dz: number
  /** floor height every STEP metres along the segment */
  y: Float32Array
  box: [number, number, number, number]
}
const STEP = 4
let built: Pass[] | null = null, building = false
const HOOK: { land: ((x: number, z: number) => number) | null; water: ((x: number, z: number) => number) | null } = { land: null, water: null }
/** terrain.ts hands over its land without the passes (and the water) so the floors can be measured from it */
export function hookAtlas(land: (x: number, z: number) => number, water: (x: number, z: number) => number) { HOOK.land = land; HOOK.water = water }

/** the passes, measured on first use */
export function passes(): Pass[] {
  if (built) return built
  if (building || !HOOK.land || !HOOK.water) return []
  building = true
  const land = HOOK.land, water = HOOK.water
  built = PASS_DEFS.map((d) => {
    const p = placeById(d.id)!, bx0 = p.x + d.b[0], bz0 = p.z + d.b[1], L0 = Math.hypot(bx0 - d.a[0], bz0 - d.a[1])
    const dx = (bx0 - d.a[0]) / L0, dz = (bz0 - d.a[1]) / L0
    const ax = d.a[0] - dx * RUN_IN, az = d.a[1] - dz * RUN_IN, bx = bx0 + dx * RUN_IN, bz = bz0 + dz * RUN_IN, len = L0 + 2 * RUN_IN
    const yA = land(d.a[0], d.a[1]), yB = land(bx0, bz0), n = Math.ceil(len / STEP) + 1, y = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const s = Math.min(len, i * STEP), t = smoothstep(RUN_IN, len - RUN_IN, s), x = ax + dx * s, z = az + dz * s
      y[i] = Math.max(mix(yA, yB, t), water(x, z) + 0.7) // over water it becomes a causeway
    }
    for (let k = 0; k < 40; k++) for (let i = 1; i < n - 1; i++) y[i] = Math.max(y[i], (y[i - 1] + 2 * y[i] + y[i + 1]) / 4) // never lower (it would sink into the water)
    const m = PASS_W + PASS_BLEND
    return { id: d.id, name: p.info.name, ax, az, bx, bz, mouthA: d.a, mouthB: [bx0, bz0], len, dx, dz, y,
      box: [Math.min(ax, bx) - m, Math.min(az, bz) - m, Math.max(ax, bx) + m, Math.max(az, bz) + m] }
  })
  building = false
  return built
}
/** distance from x,z to a pass's segment, and the floor height there */
function onPass(p: Pass, x: number, z: number) {
  const s = Math.max(0, Math.min(p.len, (x - p.ax) * p.dx + (z - p.az) * p.dz))
  const d = Math.hypot(x - (p.ax + p.dx * s), z - (p.az + p.dz * s)), f = s / STEP, i = Math.min(p.y.length - 2, Math.floor(f))
  return { d, y: p.y[i] + (p.y[i + 1] - p.y[i]) * (f - i), s }
}
/** the land with the passes cut (or built up) into it */
export function passCarve(x: number, z: number, h: number) {
  for (const p of passes()) {
    if (x < p.box[0] || z < p.box[1] || x > p.box[2] || z > p.box[3]) continue
    const o = onPass(p, x, z); if (o.d >= PASS_W + PASS_BLEND) continue
    h = mix(h, o.y, 1 - smoothstep(PASS_W, PASS_W + PASS_BLEND, o.d))
  }
  return h
}
/** how far x,z is from the nearest pass's centre line (Infinity when nowhere near one) */
export function passDist(x: number, z: number) {
  let best = Infinity
  for (const p of passes()) { if (x < p.box[0] || z < p.box[1] || x > p.box[2] || z > p.box[3]) continue; best = Math.min(best, onPass(p, x, z).d) }
  return best
}

/** may a person walk here, past the meadow's own edge? (inside a place's tile, or on a pass floor) */
export const walkOK = (x: number, z: number) => passDist(x, z) < PASS_W + 1 || !!placeAt(x, z, TILE - 8)
/** may a flyer be here, past the meadow's edge? (over a place, or above a pass with some room either side) */
export const airOK = (x: number, z: number) => passDist(x, z) < PASS_W + 28 || !!placeAt(x, z, TILE - 20)

/* ---------------- the wire ---------------- */
/** the place a position is sent relative to: within ±WIRE of its centre (and not in the meadow's ±WIRE) */
export function wirePlace(x: number, z: number): Place | null {
  if (cheb(x, z) <= WIRE) return null
  for (const p of PLACES) if (Math.abs(x - p.x) <= WIRE && Math.abs(z - p.z) <= WIRE) return p
  return null
}
/** a world position as it goes on the wire: local to its place when far out, with the place's id */
export function toWire(x: number, z: number) { const p = wirePlace(x, z); return p ? { x: x - p.x, z: z - p.z, rg: p.id } : { x, z, rg: 0 } }
/** back from the wire: rg is the place id it was sent relative to (0 = the meadow) */
export function fromWire(x: number, z: number, rg: number | undefined) { const p = rg ? placeById(rg) : null; return p ? { x: x + p.x, z: z + p.z } : { x, z } }
