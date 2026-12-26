// Meadowbrook Dairy's meshes and life (a lazy chunk, built when someone comes within reach of the farm):
// - buildings as modules that are rebuilt when the farm's upgrades change (a longer barn, a parlour, robots, a water tower,
//   a bigger tank, the factory wings, the warehouse, a truck, fenced pastures, the tractor), each one merged per material;
// - the herd: one procedural cow (cow.ts) per animal, walking between the barn, the feed fence, the troughs and its
//   pasture. Decisions are hashed from the wall clock and each cow's id, so both screens see nearly the same herd without
//   sending a single cow position; only "follow me" and petting reactions are local;
// - the people: the hired hands working their rounds, the livestock trader, the shopkeeper and the vet when called.
import * as THREE from 'three'
import type { Solid } from '../vegetation'
import { height } from '../terrain'
import { box, cyl, cone, merged, instanced, place, wall, sign, glow, disposeGroup } from '../realms/kit'
import { pitched, fence, windowAt, nightGlow, xf, tilt } from '../regions/farmScene'
import { bodyFrom, type Body } from '../npc/body'
import { PRESETS, variant } from '../../character/proc/config'
import { applyEmote, clone, POSTURES, type Posture } from '../../character/pose'
import { gait } from '../../character/gait'
import type { AvatarFrame } from '../../character/rig'
import { ADULT_DAYS, MACHINES, MACHINE_IDS, UPGRADES, VAN_SECS, type MachineId, type WorkerId } from '../../farm/data'
import type { Cow, Farm } from '../../farm/state'
import { ageDays, farmDay, hayCap, lactation, listings, troughCap, udderCap, waterCap } from '../../farm/sim'
import { CowRig, restPose, type CowPose } from './cow'
import { BARN, BAY, CALVES, FACTORY, FEED_Z, HAYBARN, MARKET, MILKROOM, OFFICE, PARLOUR, PASTURES, PUMP, SHOP, STORE, TRACTOR_AT, WATER_TOWER, YARD_TROUGH, barnRect, inRect, rectC, stalls, type Rect } from './site'

export interface FarmCtx {
  farm: Farm | null; now: number
  me: THREE.Vector3; pal: THREE.Vector3 | null; cam: THREE.Vector3
  night: number; rain: boolean; carrying: boolean
  /** the cow I am petting or milking (she stands still and looks at me) */
  busyCow: number | null
  shadows: boolean
}
export interface DairyScene {
  group: THREE.Group
  /** colliders; replaced when a building changes (`rev` moves on) */
  solids: Solid[]; rev: number
  update(dt: number, c: FarmCtx): void
  cowNear(x: number, z: number, r: number): { id: number; x: number; z: number } | null
  dispose(): void
}

const MAT = new THREE.MeshLambertMaterial({ vertexColors: true })
const g0 = (x: number, z: number) => height(x, z)
const rnd = (a: number, b = 0, c = 0) => { const v = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453; return v - Math.floor(v) }
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
const damp = (a: number, b: number, k: number, dt: number) => a + (b - a) * (1 - Math.exp(-k * dt))

/* =============================================================== buildings =============================================================== */
interface Module { group: THREE.Group; solids: Solid[]; tick?: (dt: number, c: FarmCtx, t: number) => void }
const mod = (): Module => ({ group: new THREE.Group(), solids: [] })
/** a rectangle's wall colliders, with an opening `door` wide in the middle of one side ('n' is -z, 's' +z, 'e' +x, 'w' -x) */
function walls(r: Rect, side: 'n' | 's' | 'e' | 'w' | null, door = 2.4): Solid[] {
  const { x0, x1, z0, z1 } = r, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, d = door / 2, out: Solid[] = []
  const seg = (ax: number, az: number, bx: number, bz: number) => out.push(...wall(ax, az, bx, bz))
  if (side === 'n') { seg(x0, z0, cx - d, z0); seg(cx + d, z0, x1, z0) } else seg(x0, z0, x1, z0)
  if (side === 's') { seg(x0, z1, cx - d, z1); seg(cx + d, z1, x1, z1) } else seg(x0, z1, x1, z1)
  if (side === 'w') { seg(x0, z0, x0, cz - d); seg(x0, cz + d, x0, z1) } else seg(x0, z0, x0, z1)
  if (side === 'e') { seg(x1, z0, x1, cz - d); seg(x1, cz + d, x1, z1) } else seg(x1, z0, x1, z1)
  return out
}
/** a simple gabled building over a rectangle (ridge along x), with a door on one side and windows that glow at night */
function house(m: Module, r: Rect, wallHex: string, roofHex: string, h: number, door: 'n' | 's', glass: THREE.BufferGeometry[], parts: THREE.BufferGeometry[], opts: { rise?: number; windows?: number; big?: boolean } = {}) {
  const c = rectC(r), w = r.x1 - r.x0, d = r.z1 - r.z0, y = g0(c.x, c.z), p: THREE.BufferGeometry[] = [], gl: THREE.BufferGeometry[] = []
  p.push(box(w + 0.3, 0.3, d + 0.3, '#9c958a', 0, -0.25, 0), box(w, h, d, wallHex, 0, 0, 0))
  const roof = pitched(d, w, opts.rise ?? Math.min(2.4, d * 0.28), h, wallHex, roofHex, 0.45); xf(roof, 0, 0, 0, Math.PI / 2); p.push(...roof)
  const fz = door === 's' ? d / 2 + 0.04 : -d / 2 - 0.04, dw = opts.big ? 3.2 : 1.1, dh = opts.big ? 3.0 : 2.1
  p.push(box(dw, dh, 0.1, opts.big ? '#e9e2d2' : '#5a3f2c', 0, 0, fz))
  const nw = opts.windows ?? Math.max(1, Math.floor(w / 4))
  for (let i = 0; i < nw; i++) { const x = -w / 2 + (w / (nw + 1)) * (i + 1); if (Math.abs(x) < dw / 2 + 0.6) continue; windowAt(p, gl, 0.9, 0.8, x, Math.min(h - 1.1, 1.3), fz) }
  parts.push(...xf(p, c.x, y, c.z, 0)); glass.push(...xf(gl, c.x, y, c.z, 0))
  m.solids.push(...walls(r, door, dw + 0.4))
}
function label(m: Module, text: string, x: number, y: number, z: number, yaw: number, w = 2.4) {
  const s = sign(text, w, w * 0.26, '#f3e7c8', '#4a3b28', 'italic 600 64px Lora, Georgia, serif'); s.position.set(x, y, z); s.rotation.y = yaw; m.group.add(s)
}
function finish(m: Module, parts: THREE.BufferGeometry[], glass: THREE.BufferGeometry[] = [], glowMat?: THREE.Material) {
  if (parts.length) m.group.add(merged(parts, MAT))
  if (glass.length) m.group.add(merged(glass, glowMat ?? MAT, false))
  return m
}
const strawCol = new THREE.Color()

/** the cow barn: open front with the feed fence and trough, cubicles, a pitched roof; the feed rail and robots when built */
function barnModule(lvl: number, feeder: number, robots: boolean): Module {
  const m = mod(), parts: THREE.BufferGeometry[] = [], L = BARN.len[lvl], D = BARN.z1 - BARN.z0, x0 = BARN.x0, cx = x0 + L / 2, cz = (BARN.z0 + BARN.z1) / 2, y = g0(cx, cz)
  const local: THREE.BufferGeometry[] = [] // built with the length along z, turned to run along x (local -x is the open front, facing south)
  local.push(box(D, 0.14, L, '#b6b0a3', 0, -0.06, 0), box(0.25, 2.4, L, '#a8452f', D / 2 - 0.12, 0, 0), box(0.3, 0.7, L, '#8d877c', D / 2 - 0.1, 0, 0))
  for (const s of [1, -1]) local.push(box(D, 3.6, 0.25, '#a8452f', 0, 0, s * (L / 2 - 0.12)), box(D, 0.7, 0.3, '#8d877c', 0, 0, s * (L / 2 - 0.1)))
  for (let z = -L / 2 + 0.2; z <= L / 2 - 0.1; z += 4) local.push(box(0.26, 4.2, 0.26, '#7a5236', -D / 2 + 0.15, 0, z), box(0.22, 3.6, 0.22, '#7a5236', 0.6, 0, z))
  const roof = pitched(D + 0.6, L, 2.6, 4.2, '#a8452f', '#5f646b', 0.6); local.push(...roof)
  local.push(box(D * 0.5, 0.6, 0.1, '#f2ece0', 0, 4.5, L / 2 + 0.02), box(D * 0.5, 0.6, 0.1, '#f2ece0', 0, 4.5, -L / 2 - 0.02)) // white trim on the gables
  parts.push(...xf(local, cx, y, cz, Math.PI / 2))
  // the feed fence (headlock rails) along the front, with the doorway at the west end, and the trough outside it
  const doorA = x0 + 2, doorB = x0 + 5.2, rail = (a: number, b: number) => { for (const hh of [0.62, 1.25]) parts.push(box(b - a, 0.08, 0.08, '#8e979e', (a + b) / 2, y + hh, BARN.z1 - 0.2)); for (let x = a; x <= b; x += 0.6) parts.push(box(0.05, 1.3, 0.05, '#8e979e', x, y, BARN.z1 - 0.2)) }
  rail(x0 + 0.3, doorA); rail(doorB, x0 + L - 0.3)
  parts.push(box(L - 5.6, 0.55, 0.95, '#80868c', (doorB + 0.3 + x0 + L - 0.4) / 2, y, FEED_Z - 0.75))
  m.solids.push(...wall(x0, BARN.z0, x0 + L, BARN.z0), ...wall(x0, BARN.z0, x0, BARN.z1), ...wall(x0 + L, BARN.z0, x0 + L, BARN.z1), ...wall(x0, BARN.z1 - 0.2, doorA, BARN.z1 - 0.2), ...wall(doorB, BARN.z1 - 0.2, x0 + L, BARN.z1 - 0.2), ...wall(doorB + 0.4, FEED_Z - 0.75, x0 + L - 0.5, FEED_Z - 0.75, 0.5, 0.7))
  // cubicles with straw beds (their colour follows how clean the barn is)
  const beds: THREE.Matrix4[] = []
  for (const s of stalls(lvl)) { beds.push(place(s.x, y + 0.02, s.z)); parts.push(box(0.05, 1.05, 2.0, '#9aa2a8', s.x - 0.6, y, s.z), box(0.05, 0.05, 2.0, '#9aa2a8', s.x - 0.6, y + 1.05, s.z)) }
  const bedMesh = instanced(new THREE.BoxGeometry(1.15, 0.1, 2.1), new THREE.MeshLambertMaterial({ color: '#d8bd72' }), beds, false); m.group.add(bedMesh)
  // the hay in the trough (scaled by how full it is)
  const hay = new THREE.Mesh(new THREE.BoxGeometry(L - 6, 0.28, 0.7), new THREE.MeshLambertMaterial({ color: '#cfb15a' })); hay.position.set((doorB + 0.3 + x0 + L - 0.4) / 2, y + 0.4, FEED_Z - 0.75); m.group.add(hay)
  let car: THREE.Mesh | null = null
  if (feeder) { // an overhead feed rail from the hay barn end, with a carriage that runs along it
    parts.push(box(L - 2, 0.12, 0.12, '#6b7177', cx + 0.5, y + 3.3, FEED_Z - 0.75), box(1.6, 2.0, 1.4, '#c9c2b2', x0 + L + 0.6, y + 2.0, FEED_Z - 0.9), cone(0.8, 0.9, '#c9c2b2', x0 + L + 0.6, y + 1.1, FEED_Z - 0.9, 8))
    for (let x = doorB; x < x0 + L; x += 4) parts.push(box(0.1, 3.3, 0.1, '#6b7177', x, y, FEED_Z - 0.2))
    car = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.7, 0.8), new THREE.MeshLambertMaterial({ color: '#4f8a5b' })); car.position.set(cx, y + 2.85, FEED_Z - 0.75); m.group.add(car)
  }
  const robotLights: THREE.Sprite[] = []
  if (robots) for (const k of [0, 1]) { // two milking robots at the east end, inside
    const rx = x0 + L - 2 - k * 2.6, rz = BARN.z0 + 9.4
    parts.push(box(2.0, 2.2, 1.6, '#e7ebee', rx, y, rz), box(1.9, 0.3, 1.5, '#3f7bbf', rx, y + 2.2, rz), box(0.12, 1.0, 0.9, '#8e979e', rx - 1.0, y + 0.4, rz + 1.1))
    const l = glow('#7fc4ff', 0.6, 0.8); l.position.set(rx + 0.9, y + 2.0, rz + 0.81); m.group.add(l); robotLights.push(l)
    m.solids.push({ x: rx, z: rz, r: 1.1 })
  }
  label(m, 'Meadowbrook Dairy', cx, y + 5.0, BARN.z1 + 0.05, 0, 4.2)
  m.tick = (_dt, c, t) => {
    const f = c.farm; if (!f) return
    const k = Math.min(1, f.trough / troughCap(f)); hay.scale.y = Math.max(0.02, k); hay.visible = k > 0.01; hay.position.y = y + 0.28 + 0.14 * k
    strawCol.set('#d8bd72').lerp(new THREE.Color('#8a7650'), 1 - f.clean / 100); (bedMesh.material as THREE.MeshLambertMaterial).color.copy(strawCol)
    if (car) car.position.x = doorB + 1 + ((Math.sin(t * 0.12) + 1) / 2) * (L - 7)
    robotLights.forEach((l, i) => { l.material.opacity = 0.5 + 0.4 * Math.sin(t * 3 + i * 2) })
  }
  return finish(m, parts)
}

/** milking: a stool and pails at level 0, a parlour from level 1 (robots live in the barn) and the milk room with its tank */
function milkModule(milker: number, tankLvl: number, gm: THREE.Material): Module {
  const m = mod(), parts: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = []
  if (milker >= 1) {
    house(m, PARLOUR, '#efe8da', '#5f646b', 3.0, 'n', glass, parts, { big: true, windows: 2 })
    const y = g0(-338, 297); for (const x of [-342, -340, -338, -336, -334]) parts.push(box(0.06, 1.1, 5, '#a9b1b7', x, y, 297.4))
    parts.push(box(10, 0.6, 0.5, '#5d6a74', -338, y + 1.5, 293.6))
    label(m, milker >= 2 ? 'Robot milking' : 'Milking parlour', -338, y + 3.4, PARLOUR.z0 - 0.05, Math.PI, 2.8)
  } else { // the old way: a stool, a pail and a shelter over them
    const y = g0(-338, 296)
    parts.push(box(3.6, 0.1, 3, '#a39a8b', -338, y - 0.02, 296), box(0.12, 2.4, 0.12, '#7a5236', -339.7, y, 294.6), box(0.12, 2.4, 0.12, '#7a5236', -336.3, y, 294.6), box(0.12, 2.4, 0.12, '#7a5236', -339.7, y, 297.4), box(0.12, 2.4, 0.12, '#7a5236', -336.3, y, 297.4), box(4, 0.12, 3.4, '#6d5a48', -338, y + 2.4, 296))
    parts.push(cyl(0.18, 0.18, 0.4, '#7a5236', -337.4, y, 296.2, 8), cyl(0.16, 0.13, 0.32, '#b8bec4', -338.4, y, 296.4, 10), cyl(0.16, 0.13, 0.32, '#b8bec4', -338.9, y, 295.8, 10))
  }
  house(m, MILKROOM, '#efe8da', '#5f646b', 2.8, 'n', glass, parts, { windows: 1 })
  const r = [0.8, 1.15, 1.6, 2.2][tankLvl], h = [1.6, 2.2, 3.2, 5.5][tankLvl], tx = MILKROOM.x1 + r + 0.4, tz = (MILKROOM.z0 + MILKROOM.z1) / 2, ty = g0(tx, tz)
  parts.push(cyl(r, r, h, '#d9dde0', tx, ty + 0.5, tz, 16), cyl(r * 0.95, r * 0.95, 0.12, '#b5babf', tx, ty + 0.5 + h, tz, 16), box(0.1, 0.5, 0.1, '#8e979e', tx - r * 0.7, ty, tz - r * 0.7), box(0.1, 0.5, 0.1, '#8e979e', tx + r * 0.7, ty, tz + r * 0.7), box(0.1, 0.5, 0.1, '#8e979e', tx + r * 0.7, ty, tz - r * 0.7), box(0.1, 0.5, 0.1, '#8e979e', tx - r * 0.7, ty, tz + r * 0.7))
  m.solids.push({ x: tx, z: tz, r: r + 0.2 })
  return finish(m, parts, glass, gm)
}

/** water: the hand pump and the yard trough, a water tower when piped, and a trough in each open pasture (water shown by level) */
function waterModule(piped: number, land: number): Module {
  const m = mod(), parts: THREE.BufferGeometry[] = [], y = g0(PUMP.x, PUMP.z)
  parts.push(box(0.3, 0.9, 0.3, '#3f5b4a', PUMP.x, y, PUMP.z), box(0.7, 0.08, 0.1, '#3f5b4a', PUMP.x + 0.25, y + 0.95, PUMP.z), box(0.08, 0.08, 0.4, '#3f5b4a', PUMP.x, y + 0.75, PUMP.z + 0.25))
  m.solids.push({ x: PUMP.x, z: PUMP.z, r: 0.35 })
  const troughs = [{ x: YARD_TROUGH.x, z: YARD_TROUGH.z }, ...PASTURES.slice(0, 1 + land).map((p) => p.trough)], wm: THREE.Mesh[] = []
  const waterMat = new THREE.MeshLambertMaterial({ color: '#5c9fb8', transparent: true, opacity: 0.85 })
  for (const t of troughs) {
    const ty = g0(t.x, t.z); parts.push(box(2.4, 0.6, 0.9, '#7f8890', t.x, ty - 0.05, t.z)); m.solids.push({ x: t.x - 0.6, z: t.z, r: 0.55 }, { x: t.x + 0.6, z: t.z, r: 0.55 })
    const w = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.04, 0.65), waterMat); w.position.set(t.x, ty + 0.48, t.z); m.group.add(w); wm.push(w)
  }
  if (piped) {
    const tx = WATER_TOWER.x, tz = WATER_TOWER.z, ty = g0(tx, tz)
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) parts.push(tilt(new THREE.BoxGeometry(0.16, 7.2, 0.16), '#6e5a46', tx + a * 0.9, ty + 3.5, tz + b * 0.9, b * 0.06, -a * 0.06))
    parts.push(cyl(1.6, 1.6, 2.2, '#8a5a3a', tx, ty + 7, tz, 14), cone(1.75, 0.9, '#5f646b', tx, ty + 9.2, tz, 14), box(0.12, 0.12, Math.abs(YARD_TROUGH.x - tx), '#6b7177', (tx + YARD_TROUGH.x) / 2, ty + 0.05, tz).rotateY(0))
    m.solids.push({ x: tx, z: tz, r: 1.3 })
  }
  m.tick = (_dt, c) => { const f = c.farm; if (!f) return; const k = Math.min(1, f.water / waterCap(f)); for (const w of wm) { w.visible = k > 0.02; w.position.y = g0(w.position.x, w.position.z) + 0.2 + 0.28 * k } }
  return finish(m, parts)
}

/** the hay barn (an open Dutch barn) with bales stacked by how much hay there is, and the tractor and wagon once bought */
function hayModule(tractor: number): Module {
  const m = mod(), parts: THREE.BufferGeometry[] = [], c = rectC(HAYBARN), w = HAYBARN.x1 - HAYBARN.x0, d = HAYBARN.z1 - HAYBARN.z0, y = g0(c.x, c.z)
  parts.push(box(w, 0.12, d, '#a59c8c', c.x, y - 0.06, c.z))
  for (const a of [-1, 1]) for (const b of [-1, 0, 1]) { parts.push(box(0.24, 5, 0.24, '#7a5236', c.x + b * (w / 2 - 0.2), y, c.z + a * (d / 2 - 0.2))); m.solids.push({ x: c.x + b * (w / 2 - 0.2), z: c.z + a * (d / 2 - 0.2), r: 0.3 }) }
  parts.push(box(0.2, 4.6, d, '#a8452f', HAYBARN.x0 + 0.1, y, c.z), tilt(new THREE.CylinderGeometry(d / 2 + 0.6, d / 2 + 0.6, w + 0.6, 16, 1, false, 0, Math.PI), '#6e737a', c.x, y + 5, c.z, 0, Math.PI / 2))
  m.solids.push(...wall(HAYBARN.x0 + 0.1, HAYBARN.z0, HAYBARN.x0 + 0.1, HAYBARN.z1))
  // bales: up to 60 visible, stacked from the back
  const slots: THREE.Matrix4[] = []
  for (let i = 0; i < 60; i++) { const col = i % 6, row = Math.floor(i / 6) % 5, lay = Math.floor(i / 30); slots.push(place(HAYBARN.x0 + 1.2 + row * 1.25, y + 0.35 + lay * 0.72, HAYBARN.z0 + 1.2 + col * 1.4)) }
  const bales = instanced(new THREE.BoxGeometry(1.15, 0.7, 1.3), new THREE.MeshLambertMaterial({ color: '#d8bb63' }), slots, true); m.group.add(bales)
  if (tractor) { // a green tractor with a hay wagon behind it
    const p: THREE.BufferGeometry[] = []
    p.push(box(1.4, 0.9, 2.2, '#3f7d3f', 0, 0.7, 0.4), box(1.2, 1.1, 1.1, '#3f7d3f', 0, 1.5, -0.3), box(1.25, 0.08, 1.2, '#2d2d2d', 0, 2.6, -0.3), cyl(0.06, 0.06, 0.8, '#2d2d2d', 0.4, 1.6, 1.1, 6))
    for (const s of [1, -1]) { p.push(tilt(new THREE.CylinderGeometry(0.75, 0.75, 0.45, 14), '#222', s * 0.85, 0.75, -0.5, 0, Math.PI / 2), tilt(new THREE.CylinderGeometry(0.45, 0.45, 0.3, 12), '#222', s * 0.75, 0.45, 1.2, 0, Math.PI / 2)) }
    p.push(box(2.2, 0.3, 3.6, '#8a6a46', 0, 0.75, -4.2), box(2.2, 0.6, 0.1, '#8a6a46', 0, 1.05, -2.45), box(1.9, 0.7, 1.2, '#d8bb63', 0, 1.05, -3.6), box(1.9, 0.7, 1.2, '#d8bb63', 0, 1.05, -4.9), box(1.9, 0.7, 1.2, '#d8bb63', 0, 1.75, -4.2))
    for (const s of [1, -1]) p.push(tilt(new THREE.CylinderGeometry(0.45, 0.45, 0.25, 12), '#222', s * 1.0, 0.45, -4.2, 0, Math.PI / 2))
    parts.push(...xf(p, TRACTOR_AT.x, g0(TRACTOR_AT.x, TRACTOR_AT.z), TRACTOR_AT.z, TRACTOR_AT.yaw))
    const fx = Math.sin(TRACTOR_AT.yaw), fz = Math.cos(TRACTOR_AT.yaw)
    for (const k of [0.4, -2.2, -4.2]) m.solids.push({ x: TRACTOR_AT.x + fx * k, z: TRACTOR_AT.z + fz * k, r: 1.2 })
  }
  label(m, 'Hay barn', c.x, y + 4.4, HAYBARN.z1 - 0.1, 0, 2.2)
  let shown = -1
  m.tick = (_dt, c) => { const f = c.farm; if (!f) return; const n = Math.min(60, Math.ceil(f.hay / Math.max(5, hayCap(f) / 60))); if (n !== shown) { shown = n; bales.count = n; bales.instanceMatrix.needsUpdate = true } }
  return finish(m, parts)
}

/** the farmhouse office, the farm shop kiosk, the calf pen with hutches, the market pen and the lane signs */
function yardModule(gm: THREE.Material): Module {
  const m = mod(), parts: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = []
  house(m, OFFICE, '#f1e6cc', '#6f3f32', 2.7, 's', glass, parts, { windows: 3 })
  label(m, 'Farm office', rectC(OFFICE).x, g0(-287, 293) + 3.1, OFFICE.z1 + 0.08, 0, 2)
  { const c = rectC(SHOP), y = g0(c.x, c.z) // the farm shop: a striped awning over a counter
    parts.push(box(4, 1.0, 1.0, '#8a6a46', c.x, y, c.z + 0.6), box(4, 0.06, 1.1, '#efe6d3', c.x, y + 1.0, c.z + 0.6), box(0.1, 2.6, 0.1, '#6a4a2e', c.x - 1.9, y, c.z - 1.2), box(0.1, 2.6, 0.1, '#6a4a2e', c.x + 1.9, y, c.z - 1.2), box(4, 1.6, 0.1, '#8a6a46', c.x, y, c.z - 1.3))
    for (let i = 0; i < 5; i++) parts.push(tilt(new THREE.BoxGeometry(0.8, 0.05, 2.6), i % 2 ? '#f4efe4' : '#4f8a5b', c.x - 1.6 + i * 0.8, y + 2.6, c.z - 0.1, 0.3))
    parts.push(cyl(0.12, 0.12, 0.3, '#f4f4f0', c.x - 1, y + 1.05, c.z + 0.6, 8), cyl(0.12, 0.12, 0.3, '#f4f4f0', c.x - 0.7, y + 1.05, c.z + 0.6, 8), cyl(0.25, 0.25, 0.15, '#e8c35a', c.x + 0.8, y + 1.05, c.z + 0.6, 12))
    m.solids.push(...wall(c.x - 2, c.z + 0.6, c.x + 2, c.z + 0.6), ...wall(c.x - 2, c.z - 1.3, c.x + 2, c.z - 1.3))
    label(m, 'Farm shop', c.x, y + 2.95, c.z + 1.1, 0, 1.8) }
  { const c = rectC(CALVES), y = g0(c.x, c.z) // calf pen: a low fence, three hutches, a milk bucket rack
    fence(parts, CALVES.x0, CALVES.z0, CALVES.x1, CALVES.z0); fence(parts, CALVES.x1, CALVES.z0, CALVES.x1, CALVES.z1); fence(parts, CALVES.x1, CALVES.z1, CALVES.x0, CALVES.z1); fence(parts, CALVES.x0, CALVES.z1, CALVES.x0, CALVES.z0)
    for (let i = 0; i < 3; i++) { const hx = CALVES.x0 + 2 + i * 4, hz = CALVES.z1 - 1.6; parts.push(box(1.6, 1.3, 2.0, '#f2f0ea', hx, y, hz), tilt(new THREE.CylinderGeometry(0.85, 0.85, 2.0, 12, 1, false, 0, Math.PI), '#f2f0ea', hx, y + 1.3, hz, Math.PI / 2, 0, Math.PI / 2)); m.solids.push({ x: hx, z: hz, r: 1 }) }
    parts.push(box(3, 0.9, 0.2, '#8a6a46', c.x, y, CALVES.z0 + 0.6)); for (let i = 0; i < 4; i++) parts.push(cyl(0.15, 0.12, 0.3, '#e8e8e8', c.x - 1.1 + i * 0.75, y + 0.9, CALVES.z0 + 0.6, 8))
    m.solids.push(...walls(CALVES, 'n', 1.8))
    label(m, 'Calves', c.x, y + 1.7, CALVES.z0 - 0.05, Math.PI, 1.4) }
  { const c = rectC(MARKET), y = g0(c.x, c.z) // the livestock market: rail pen, an auction board, the trader's stand
    for (const [ax, az, bx, bz] of [[MARKET.x0, MARKET.z0, c.x - 1.6, MARKET.z0], [c.x + 1.6, MARKET.z0, MARKET.x1, MARKET.z0], [MARKET.x1, MARKET.z0, MARKET.x1, MARKET.z1], [MARKET.x1, MARKET.z1, MARKET.x0, MARKET.z1], [MARKET.x0, MARKET.z1, MARKET.x0, MARKET.z0]]) { fence(parts, ax, az, bx, bz, '#9a7a56'); m.solids.push(...wall(ax, az, bx, bz)) }
    parts.push(box(2.6, 1.6, 0.12, '#3d4a3f', c.x + 3.5, y + 0.9, MARKET.z0 - 0.4), box(0.12, 2.5, 0.12, '#6a4a2e', c.x + 2.3, y, MARKET.z0 - 0.4), box(0.12, 2.5, 0.12, '#6a4a2e', c.x + 4.7, y, MARKET.z0 - 0.4))
    m.solids.push({ x: c.x + 3.5, z: MARKET.z0 - 0.4, r: 1.2 })
    label(m, 'Livestock market', c.x, y + 2.2, MARKET.z0 - 0.06, 0, 3) }
  { const y = g0(-275, 283) // the entrance sign on the lane from the station
    parts.push(box(0.14, 2.2, 0.14, '#6a4a2e', -276.2, y - 0.2, 283.5), box(0.14, 2.2, 0.14, '#6a4a2e', -273.8, y - 0.2, 283.5))
    label(m, 'Meadowbrook Dairy', -275, y + 1.6, 283.5, Math.PI * 0.75, 2.6) }
  return finish(m, parts, glass, gm)
}

/** the factory: a creamery hall at level 1, a wing at level 2, a cheese cellar at level 3; machines visible through the big door */
function factoryModule(lvl: number, gm: THREE.Material): Module {
  const m = mod(), parts: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = []
  const lights = new Map<MachineId, { s: THREE.Sprite; spin?: THREE.Object3D }>()
  if (lvl < 1) { // a plot waiting for it
    const c = rectC(FACTORY[0]), y = g0(c.x, c.z); parts.push(box(14, 0.1, 12, '#a99f8f', c.x, y - 0.03, c.z))
    for (const [x, z] of [[FACTORY[0].x0, FACTORY[0].z0], [FACTORY[0].x1, FACTORY[0].z0], [FACTORY[0].x1, FACTORY[0].z1], [FACTORY[0].x0, FACTORY[0].z1]]) parts.push(box(0.12, 0.7, 0.12, '#c96f3a', x, y, z))
    label(m, 'Dairy factory site', c.x, y + 1.2, FACTORY[0].z0 - 0.1, Math.PI, 2.6)
    return finish(m, parts)
  }
  const parts0 = parts
  house(m, FACTORY[0], '#e9e4d8', '#4e5a63', 4.2, 'n', glass, parts0, { big: true, windows: 3 })
  if (lvl >= 2) house(m, FACTORY[1], '#e9e4d8', '#4e5a63', 4.0, 'n', glass, parts0, { big: true, windows: 2 })
  if (lvl >= 3) house(m, FACTORY[2], '#d8cdb8', '#6f3f32', 3.0, 'n', glass, parts0, { windows: 0 })
  const c0 = rectC(FACTORY[0]), y = g0(c0.x, c0.z)
  // the machines, along the back wall of each hall
  const spots: Record<MachineId, [number, number]> = { bottle: [-320, 316], cream: [-313, 316], butter: [-306.5, 316], yogurt: [-302, 316], choco: [-306.5, 311.5], cheese: [-317, 323.5] }
  for (const id of MACHINE_IDS) {
    if (MACHINES[id].factory > lvl) continue
    const [x, z] = spots[id]
    if (id === 'bottle') { parts.push(box(4.2, 0.9, 1.0, '#9aa3aa', x, y, z)); for (let i = 0; i < 8; i++) parts.push(cyl(0.07, 0.07, 0.28, '#f4f4f0', x - 1.8 + i * 0.5, y + 0.9, z, 6)) }
    else if (id === 'cream') { parts.push(cyl(0.7, 0.5, 1.6, '#c7ccd0', x, y, z, 14), box(1.6, 0.3, 1.0, '#7d868d', x, y, z)) }
    else if (id === 'butter') parts.push(box(1.0, 1.0, 1.0, '#7d868d', x, y, z), tilt(new THREE.CylinderGeometry(0.6, 0.6, 1.2, 12), '#b9864a', x, y + 1.5, z, 0, Math.PI / 2))
    else if (id === 'yogurt') parts.push(cyl(0.8, 0.8, 1.4, '#d9dde0', x, y, z, 14), cyl(0.82, 0.82, 0.08, '#9aa3aa', x, y + 1.4, z, 14))
    else if (id === 'choco') parts.push(cyl(0.6, 0.6, 1.3, '#7a4a2a', x, y, z, 12), box(1.4, 0.2, 1.0, '#9aa3aa', x, y, z))
    else if (id === 'cheese') { for (let i = 0; i < 4; i++) parts.push(box(3.2, 0.06, 0.8, '#8a6a46', x, y + 0.5 + i * 0.5, z)); for (let i = 0; i < 6; i++) parts.push(cyl(0.3, 0.3, 0.2, '#e3c26a', x - 1.2 + (i % 3) * 1.2, y + 0.56 + Math.floor(i / 3) * 0.5, z, 12)) }
    const s = glow('#9a9a9a', 0.45, 0.9); s.position.set(x, y + 2.3, z - 0.3); m.group.add(s)
    let spin: THREE.Object3D | undefined
    if (id === 'cream' || id === 'butter') { spin = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 1.3), new THREE.MeshLambertMaterial({ color: '#8e979e' })); spin.position.set(x, y + (id === 'cream' ? 1.75 : 1.5), z); m.group.add(spin) }
    lights.set(id, { s, spin })
  }
  label(m, 'Creamery', c0.x, y + 4.6, FACTORY[0].z0 - 0.06, Math.PI, 2.6)
  const green = new THREE.Color('#7ce08a'), amber = new THREE.Color('#ffc65a'), grey = new THREE.Color('#9a9a9a')
  m.tick = (dt, c) => {
    const f = c.farm; if (!f) return
    for (const [id, l] of lights) { const j = f.jobs[id], run = j && j.t1 > c.now; l.s.material.color.copy(run ? green : j ? amber : grey); if (l.spin && run) l.spin.rotation.y += dt * 6 }
  }
  return finish(m, parts, glass, gm)
}

/** the cold store / warehouse, longer with each level, with crates on its loading dock */
function storeModule(lvl: number, gm: THREE.Material): Module {
  const m = mod(), parts: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [], r = STORE[lvl]
  house(m, r, lvl ? '#dfe3e6' : '#e9e2d0', '#5f646b', lvl >= 2 ? 4.4 : 3.2, 'n', glass, parts, { big: lvl >= 2, windows: 1 })
  const c = rectC(r), y = g0(c.x, c.z)
  parts.push(box(3, 0.9, 2, '#9c958a', r.x1 + 1.5, y, r.z0 + 1.6)) // loading dock
  for (let i = 0; i < 3 + lvl * 2; i++) parts.push(box(0.6, 0.45, 0.45, i % 2 ? '#a9845a' : '#8f6f4a', r.x1 + 0.6 + (i % 4) * 0.7, y + 0.9, r.z0 + 1.0 + Math.floor(i / 4) * 0.6))
  m.solids.push({ x: r.x1 + 1.5, z: r.z0 + 1.6, r: 1.2 })
  label(m, lvl ? 'Cold store' : 'Store', c.x, y + (lvl >= 2 ? 4.8 : 3.6), r.z0 - 0.06, Math.PI, 2)
  return finish(m, parts, glass, gm)
}

/** the delivery vehicle: a van, a truck or a lorry; it drives out on a round and comes back */
function vanModule(lvl: number): Module {
  const m = mod(), p: THREE.BufferGeometry[] = []
  const len = [3.6, 5.6, 8][lvl], hgt = [1.9, 2.6, 3.0][lvl], body = ['#f2efe6', '#4f8a5b', '#3d5a7a'][lvl]
  p.push(box(1.9, hgt - 0.5, len - 1.3, body, 0, 0.5, -0.5), box(1.9, 1.3, 1.3, body, 0, 0.5, len / 2 - 0.7), box(1.7, 0.6, 0.06, '#9fc4d8', 0, 1.15, len / 2 - 0.02))
  for (const s of [1, -1]) for (const z of lvl === 2 ? [len / 2 - 1, -len / 2 + 1, -len / 2 + 2.3] : [len / 2 - 0.9, -len / 2 + 0.9]) p.push(tilt(new THREE.CylinderGeometry(0.4, 0.4, 0.3, 12), '#222', s * 0.9, 0.4, z, 0, Math.PI / 2))
  const v = new THREE.Mesh(merged(p).geometry, MAT); v.castShadow = true; m.group.add(v)
  const s = sign('Meadowbrook Dairy', len - 1.6, 0.5, body, '#ffffff'); s.position.set(0.97, hgt * 0.6, -0.5); s.rotation.y = Math.PI / 2; v.add(s)
  const s2 = s.clone(); s2.position.x = -0.97; s2.rotation.y = -Math.PI / 2; v.add(s2)
  const route: [number, number][] = [[BAY.x, BAY.z], [-266, 302], [-268, 290], [-262, 270], [-252, 258]]
  const at = (u: number) => { // a point along the route (0 = at the bay) and its heading
    const seg = route.length - 1, k = Math.min(seg - 1e-6, Math.max(0, u * seg)), i = Math.floor(k), t = k - i, a = route[i], b = route[i + 1]
    return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, yaw: Math.atan2(b[0] - a[0], b[1] - a[1]) }
  }
  m.solids.push({ x: BAY.x, z: BAY.z, r: 1.4 }, { x: BAY.x, z: BAY.z + len / 3, r: 1.3 }, { x: BAY.x, z: BAY.z - len / 3, r: 1.3 })
  m.tick = (_dt, c) => {
    const f = c.farm; if (!f) return
    let u = 0, back = false
    if (f.van.t1 > c.now) { const T = VAN_SECS[f.up.truck] * 1000, k = 1 - (f.van.t1 - c.now) / T; if (k < 0.35) u = k / 0.35; else if (k > 0.65) { u = (1 - k) / 0.35; back = true } else u = 1 }
    v.visible = u < 0.98
    const p = at(u); v.position.set(p.x, g0(p.x, p.z), p.z); v.rotation.y = u === 0 ? BAY.yaw : back ? p.yaw + Math.PI : p.yaw
  }
  return m
}

/** pastures: open ones fenced with a gate, the rest shown as meadow with a "for sale" board */
function pastureModule(land: number): Module {
  const m = mod(), parts: THREE.BufferGeometry[] = []
  PASTURES.forEach((P, i) => {
    const r = P.r
    if (i > land) {
      const y = g0(r.x0 + 3, r.z0 + 2); parts.push(box(0.12, 1.4, 0.12, '#6a4a2e', r.x0 + 3, y - 0.2, r.z0 + 2))
      const cost = UPGRADES.land.levels[i - 1]?.cost ?? 0; label(m, `Pasture for sale · ${cost}`, r.x0 + 3, y + 1.5, r.z0 + 2, Math.PI, 2.6); return
    }
    const g = P.gate, sides: [number, number, number, number][] = [[r.x0, r.z0, g.x - 1.6, r.z0], [g.x + 1.6, r.z0, r.x1, r.z0], [r.x1, r.z0, r.x1, r.z1], [r.x1, r.z1, r.x0, r.z1], [r.x0, r.z1, r.x0, r.z0]]
    for (const [ax, az, bx, bz] of sides) { fence(parts, ax, az, bx, bz, '#8a6a48'); m.solids.push(...wall(ax, az, bx, bz, 0.3, 0.6)) }
    const gy = g0(g.x, g.z); parts.push(box(0.2, 1.5, 0.2, '#6a4a2e', g.x - 1.6, gy - 0.2, g.z), box(0.2, 1.5, 0.2, '#6a4a2e', g.x + 1.6, gy - 0.2, g.z), box(1.4, 0.08, 0.06, '#c9c2b2', g.x - 0.9, gy + 0.9, g.z).rotateY(0))
  })
  return finish(m, parts)
}

/* =============================================================== people =============================================================== */
interface Stop { x: number; z: number; wait: number; post?: Posture; emote?: string; face?: number }
class Walker {
  body: Body | null = null; pos: THREE.Vector3; yaw = 0; i = 0; t = 0; phase = 0; walkW = 0; speed = 0; frame = 0
  private pose = clone(POSTURES.stand); private emoteT = 0
  cfg: () => Body; route: Stop[]; pace: number
  constructor(cfg: () => Body, route: Stop[], start = 0, pace = 1.15) { this.cfg = cfg; this.route = route; this.pace = pace; const s = route[start % route.length]; this.pos = new THREE.Vector3(s.x, g0(s.x, s.z), s.z); this.i = start % route.length }
  ensure(parent: THREE.Object3D) { if (!this.body) { this.body = this.cfg(); parent.add(this.body.rig.root) } return this.body }
  drop() { if (this.body) { this.body.rig.root.removeFromParent(); this.body.dispose(); this.body = null } }
  update(dt: number, look: THREE.Vector3 | null, full: boolean) {
    const s = this.route[this.i], dx = s.x - this.pos.x, dz = s.z - this.pos.z, d = Math.hypot(dx, dz)
    let post: Posture = 'stand', emote: string | null = null
    if (d > 0.25) { this.speed = damp(this.speed, this.pace, 4, dt); const st = Math.min(d, this.speed * dt); this.pos.x += (dx / d) * st; this.pos.z += (dz / d) * st; this.yaw += angDiff(this.yaw, Math.atan2(dx, dz)) * Math.min(1, dt * 6); this.t = 0 }
    else {
      this.speed = damp(this.speed, 0, 8, dt); this.t += dt; post = s.post ?? 'stand'; emote = s.emote ?? null
      const face = s.face ?? (look ? Math.atan2(look.x - this.pos.x, look.z - this.pos.z) : this.yaw); this.yaw += angDiff(this.yaw, face) * Math.min(1, dt * 3)
      if (this.t > s.wait && this.route.length > 1) { this.i = (this.i + 1) % this.route.length; this.t = 0 }
    }
    this.pos.y = g0(this.pos.x, this.pos.z)
    const b = this.body; if (!b) return
    const rig = b.rig; rig.root.position.copy(this.pos); rig.root.rotation.y = this.yaw
    this.walkW = damp(this.walkW, this.speed > 0.15 ? 1 : 0, 7, dt)
    this.phase += gait(this.speed, rig.legLen, 0, true).rate * dt * (this.walkW > 0.01 ? 1 : 0)
    this.emoteT += dt
    if (!full && this.frame++ % 3) { rig.root.updateMatrixWorld(true); b.sync(); return }
    const p = this.pose; Object.assign(p, POSTURES[post]); p.smile = 0.6
    if (emote) applyEmote(p, emote, this.emoteT % 2.4, 2.4)
    const f: AvatarFrame = { p, walkW: this.walkW, phase: this.phase, run: 0, speed: this.speed, swim: 0, swimCycle: 0, swimSpeed: 0, t: this.emoteT, blink: (this.emoteT % 3.7) < 0.15 ? 1 : 0, idleBreath: Math.sin(this.emoteT * 1.4), lookYaw: 0, lookPitch: 0, turnLean: 0, speedLean: 0, dt, post, emote: emote ? { n: emote, t: this.emoteT % 2.4, d: 2.4 } : null }
    rig.apply(f); b.sync()
  }
}
const person = (id: string, sex: 'f' | 'm', top: string, bottom: string, hair: string, hairStyle: 'fluffy' | 'bob' | 'long' | 'bun' | 'none', acc: ('beanie' | 'scarf' | 'glasses' | 'satchel')[] = [], skin?: string) => () =>
  bodyFrom(variant(PRESETS[sex === 'f' ? 'cg' : 'cb'], { id, hair: { style: hairStyle, color: hair, tip: hair, length: 1, fringe: false }, top: { style: 'sweater', color: top, trim: '#efe4d0', oversize: 0.3, pocket: false }, bottom: { style: 'trousers', color: bottom, length: 1 }, shoes: { style: 'boot', color: '#4a3424', sole: '#2a1d15', accent: '#c9a24a' }, accessories: acc, ...(skin ? { skin: { tone: skin, blush: '#e89a8a' } } : {}) }))
const WORKER_LOOK: Record<WorkerId, () => Body> = {
  farmhand: person('tess', 'f', '#c96f3a', '#4a5d78', '#7a4a2a', 'bun'),
  cleaner: person('owen', 'm', '#5b7f4a', '#4a4036', '#2f2520', 'fluffy', ['beanie']),
  milker: person('mira', 'f', '#e8e4dc', '#3d5a7a', '#1f1915', 'long', [], '#a8724f'),
  driver: person('joss', 'm', '#3d5a7a', '#2f3a46', '#6a4a30', 'fluffy'),
  herdsman: person('ada', 'f', '#7a5a8a', '#4a4036', '#c9c2b2', 'bob', ['glasses', 'scarf']),
}
function workerRoute(w: WorkerId, lvl: number): Stop[] {
  const L = BARN.len[lvl]
  switch (w) {
    case 'farmhand': return [{ x: -304, z: 284.4, wait: 3, emote: 'reach' }, { x: BARN.x0 + L - 2.5, z: 279.2, wait: 4, post: 'crouch', face: Math.PI }, { x: BARN.x0 + 8, z: 279.2, wait: 3, post: 'crouch', face: Math.PI }, { x: YARD_TROUGH.x, z: YARD_TROUGH.z - 1.2, wait: 3, emote: 'reach', face: 0 }]
    case 'cleaner': return [{ x: BARN.x0 + 3.5, z: 273, wait: 4, post: 'crouch' }, { x: BARN.x0 + L * 0.5, z: 270.5, wait: 5, emote: 'reach' }, { x: BARN.x0 + L - 2, z: 272.5, wait: 4, post: 'crouch' }, { x: BARN.x0 + L * 0.3, z: 271, wait: 3, emote: 'reach' }]
    case 'milker': return [{ x: -338, z: 295.5, wait: 6, emote: 'reach', face: Math.PI / 2 }, { x: -334, z: 299, wait: 5, post: 'crouch', face: 0 }, { x: -326.5, z: 292, wait: 3, emote: 'reach', face: Math.PI }]
    case 'driver': return [{ x: BAY.x - 2.2, z: BAY.z - 1, wait: 5, emote: 'reach', face: Math.PI / 2 }, { x: -289, z: 306, wait: 4, emote: 'reach', face: 0 }]
    case 'herdsman': { const r = PASTURES[0].r; return [{ x: r.x0 + 6, z: r.z0 + 6, wait: 6 }, { x: r.x1 - 6, z: r.z0 + 10, wait: 5, post: 'crouch' }, { x: (r.x0 + r.x1) / 2, z: r.z1 - 5, wait: 6 }, { x: CALVES.x0 + 6, z: CALVES.z0 - 1.5, wait: 5 }] }
  }
}

/* =============================================================== the herd =============================================================== */
type Zone = 'barn' | 'yard' | 'calves' | 'market' | `p${number}`
const BARN_IN = { x: BARN.x0 + 3.6, z: 271.5 }, BARN_DOOR = { x: BARN.x0 + 3.6, z: 280 }
/** the way from inside the barn door to each place (cows walk through the gates, never through a fence) */
function pathTo(z: Zone): { x: number; z: number }[] {
  const head = [BARN_IN, BARN_DOOR, { x: -318, z: 284 }]
  if (z === 'barn') return [BARN_IN]
  if (z === 'yard') return head
  const i = Number(z.slice(1)), P = PASTURES[i]; if (!P) return head
  const lane = [...head, { x: -296, z: 284 }, { x: -296, z: 303 }, { x: -296.5, z: 322 }]
  const tail: { x: number; z: number }[] = i === 0 ? [] : i === 1 ? [{ x: -266, z: 322 }, { x: -266, z: 328.5 }] : [{ x: -266, z: 322 }, { x: -266, z: 314 }, { x: -240, z: 314 }, ...(i === 3 ? [{ x: -223, z: 322.5 }] : [])]
  return [...lane, ...tail, { x: P.gate.x, z: P.gate.z - 1.6 }, { x: P.gate.x, z: P.gate.z + 1.8 }]
}
function route(from: Zone, to: Zone) {
  if (from === to) return []
  const a = pathTo(from), b = pathTo(to); let k = 0
  while (k < a.length && k < b.length && a[k].x === b[k].x && a[k].z === b[k].z) k++
  k = Math.max(0, k - 1)
  return [...a.slice(k).reverse(), ...b.slice(k + 1)]
}

interface Agent {
  id: number; rig: CowRig | null; pos: THREE.Vector3; yaw: number; zone: Zone; path: { x: number; z: number }[]
  goal: { x: number; z: number; face?: number } | null; act: 'graze' | 'walk' | 'eat' | 'drink' | 'lie' | 'stand' | 'social' | 'follow'
  slot: number; dest: Zone; speed: number; pose: CowPose; placed: boolean; seen: number; frame: number; market: boolean
}

export function build(q: { mobile: boolean }): DairyScene {
  const group = new THREE.Group(), gm = nightGlow()
  const mods = new Map<string, { key: string; m: Module }>()
  const api: DairyScene = { group, solids: [], rev: 0, update, cowNear, dispose }
  const people = new THREE.Group(); group.add(people)
  const agents = new Map<number, Agent>()
  const walkers = new Map<string, Walker>()
  let t = 0, builtThisFrame = 0, sepT = 0, listDay = -1, dayListAll: ReturnType<typeof listings> = []
  const trader = new Walker(person('trader', 'm', '#6f4a2e', '#3a3836', '#b8b2a6', 'fluffy', ['satchel'], '#c98f6a'), [{ x: rectC(MARKET).x - 2.6, z: MARKET.z0 - 1.1, wait: 1e9 }])
  const keeper = new Walker(person('shop', 'f', '#f2b8c6', '#4a5d78', '#e0c070', 'bun'), [{ x: rectC(SHOP).x, z: SHOP.z0 + 0.4, wait: 1e9, face: 0 }])
  const vet = new Walker(person('vet', 'f', '#f4f4f0', '#3d5a7a', '#3a2a22', 'bob', ['glasses']), [{ x: -262, z: 270, wait: 0 }], 0, 1.6)
  const VET_PATH: [number, number][] = [[-262, 270], [-280, 282], [-312, 283], [BARN.x0 + 3.6, 280], [BARN.x0 + 3.6, 273]]

  function setModule(name: string, key: string, make: () => Module) {
    const cur = mods.get(name); if (cur?.key === key) return false
    if (cur) { group.remove(cur.m.group); disposeGroup(cur.m.group) }
    const m = make(); group.add(m.group); mods.set(name, { key, m }); return true
  }
  function rebuild(f: Farm) {
    const u = f.up; let changed = false
    changed = setModule('barn', `${u.barn}|${u.feeder}|${u.milker >= 2}`, () => barnModule(u.barn, u.feeder, u.milker >= 2)) || changed
    changed = setModule('milk', `${u.milker}|${u.tank}`, () => milkModule(u.milker, u.tank, gm.m)) || changed
    changed = setModule('water', `${u.water}|${u.land}`, () => waterModule(u.water, u.land)) || changed
    changed = setModule('hay', `${u.tractor}`, () => hayModule(u.tractor)) || changed
    changed = setModule('yard', '1', () => yardModule(gm.m)) || changed
    changed = setModule('factory', `${u.factory}`, () => factoryModule(u.factory, gm.m)) || changed
    changed = setModule('store', `${u.store}`, () => storeModule(u.store, gm.m)) || changed
    changed = setModule('van', `${u.truck}`, () => vanModule(u.truck)) || changed
    changed = setModule('pasture', `${u.land}`, () => pastureModule(u.land)) || changed
    if (changed) { api.solids = [...mods.values()].flatMap((x) => x.m.solids); api.rev++ }
  }

  /* ---------------- where each cow wants to be ---------------- */
  function zoneOf(x: number, z: number): Zone {
    if (inRect(barnRect(3), x, z, -0.2) && z < BARN.z1) return 'barn'
    if (inRect(CALVES, x, z)) return 'calves'
    if (inRect(MARKET, x, z)) return 'market'
    for (let i = 0; i < PASTURES.length; i++) if (inRect(PASTURES[i].r, x, z, -0.3)) return `p${i}`
    return 'yard'
  }
  function decide(a: Agent, cow: Cow, f: Farm, c: FarmCtx, idx: number) {
    const now = c.now, calf = ageDays(cow, now) < ADULT_DAYS, lvl = f.up.barn
    const slot = Math.floor(now / 22000 + rnd(cow.id) * 7), h = (k: number) => rnd(cow.id, slot, k)
    if (a.slot === slot && a.goal && a.act !== 'walk') return
    a.slot = slot
    const pick = (r: Rect, m = 2) => ({ x: r.x0 + m + h(1) * (r.x1 - r.x0 - 2 * m), z: r.z0 + m + h(2) * (r.z1 - r.z0 - 2 * m) })
    let zone: Zone, goal: Agent['goal'], act: Agent['act']
    if (calf) { zone = 'calves'; goal = pick(CALVES, 1.5); act = h(3) < 0.3 ? 'lie' : 'graze' }
    else if (c.night > 0.55 || c.rain) { // the barn: each to her own stall, lying down
      const st = stalls(lvl), s = st[idx % st.length]; zone = 'barn'; goal = { x: s.x, z: s.z, face: s.yaw }; act = 'lie'
    } else if (cow.hunger < 45 && f.trough > 0.5) { zone = 'barn'; const L = BARN.len[lvl]; goal = { x: BARN.x0 + 6 + ((idx * 1.2) % Math.max(1, L - 7)), z: BARN.z1 - 0.9, face: 0 }; act = 'eat' }
    else {
      const p = idx % (1 + f.up.land), P = PASTURES[p]
      if (cow.thirst < 45) { zone = `p${p}`; goal = { x: P.trough.x + (h(4) - 0.5) * 1.6, z: P.trough.z + 1.2, face: Math.PI }; act = 'drink' }
      else {
        zone = `p${p}`; const r = h(5)
        if (r < 0.18) { act = 'lie'; goal = pick(P.r, 3) }
        else if (r < 0.28) { // wander over to a friend
          const other = [...agents.values()].find((o) => o !== a && o.zone === zone && !o.market && rnd(o.id, slot) < 0.5)
          act = 'social'; goal = other ? { x: other.pos.x + (h(6) - 0.5) * 2.2, z: other.pos.z + 1.6 } : pick(P.r, 3)
        } else if (r < 0.36) { act = 'stand'; goal = pick(P.r, 3) }
        else { act = 'graze'; goal = pick(P.r, 2.5) }
      }
    }
    if (a.path.length) { if (zone === a.dest) { a.goal = goal; a.act = act } return } // finish the walk first; a new plan starts from where it ends
    a.dest = zone; a.path = zone !== a.zone ? route(a.zone, zone) : []
    a.goal = goal; a.act = act
  }

  function update(dt: number, c: FarmCtx) {
    t += dt; builtThisFrame = 0
    const f = c.farm
    gm.set(c.night)
    if (f) rebuild(f)
    for (const { m } of mods.values()) m.tick?.(dt, c, t)
    if (!f) return
    // ---- the herd, plus the trader's animals in the market pen
    const day = farmDay(c.now); if (day !== listDay) { listDay = day; dayListAll = listings(day) }
    const seen = Math.floor(t * 10), dayList = dayListAll.filter((l) => !f.bought.includes(l.id))
    const wanted: { cow: Cow; market: boolean }[] = [...f.cows.map((cow) => ({ cow, market: false })), ...dayList.map((l) => ({ cow: { ...l.cow, id: -l.id }, market: true }))]
    wanted.forEach(({ cow, market }, idx) => {
      let a = agents.get(cow.id)
      const calf = ageDays(cow, c.now) < ADULT_DAYS
      if (a && a.rig && a.rig.calf !== calf) { a.rig.mesh.removeFromParent(); a.rig.dispose(); a.rig = null } // grown up: a new body
      if (!a) { a = { id: cow.id, rig: null, pos: new THREE.Vector3(), yaw: rnd(cow.id) * 6.28, zone: 'yard', dest: 'yard', path: [], goal: null, act: 'stand', slot: -1, speed: 0, pose: restPose(), placed: false, seen, frame: 0, market }; agents.set(cow.id, a) }
      a.seen = seen
      const camD = Math.hypot(a.pos.x - c.cam.x, a.pos.z - c.cam.z)
      if (!a.rig && builtThisFrame < (q.mobile ? 1 : 2) && (camD < 160 || !a.placed)) {
        a.rig = new CowRig(cow.breed, cow.seed, cow.sex, calf); group.add(a.rig.mesh); builtThisFrame++
      }
      if (market) {
        if (!a.goal || a.slot !== Math.floor(c.now / 15000)) { a.slot = Math.floor(c.now / 15000); const k = (n: number) => rnd(cow.id, a!.slot, n); a.goal = { x: MARKET.x0 + 2 + k(1) * (MARKET.x1 - MARKET.x0 - 4), z: MARKET.z0 + 2 + k(2) * (MARKET.z1 - MARKET.z0 - 4) }; a.act = k(3) < 0.5 ? 'stand' : 'graze'; a.zone = 'market' }
      } else decide(a, cow, f, c, idx)
      if (!a.placed && a.goal) { a.pos.set(a.goal.x, 0, a.goal.z); a.path = []; a.zone = a.dest = market ? 'market' : zoneOf(a.goal.x, a.goal.z); a.placed = true; if (a.act === 'social' || a.act === 'walk') a.act = 'graze' }
      step(a, cow, c, dt, camD, idx)
    })
    for (const [id, a] of agents) if (a.seen !== seen) { if (a.rig) { a.rig.mesh.removeFromParent(); a.rig.dispose() } agents.delete(id) } // sold, or bought from the market pen
    if ((sepT += dt) > 0.2) { sepT = 0; separate() }
    // ---- people
    const hired = new Set(f.staff.filter((w) => !f.unpaid.includes(w)))
    for (const w of Object.keys(WORKER_LOOK) as WorkerId[]) {
      let k = walkers.get(w)
      if (hired.has(w) && !k) { k = new Walker(WORKER_LOOK[w], workerRoute(w, f.up.barn), Math.floor(rnd(w.length) * 3)); walkers.set(w, k) }
      if (!hired.has(w) && k) { k.drop(); walkers.delete(w) }
    }
    const everyone: Walker[] = [...walkers.values(), trader, keeper]
    if (f.vet > c.now) { // the vet walks from the station to the barn over the 45 s it takes her to come
      const u = Math.min(1, Math.max(0, 1 - (f.vet - c.now) / 45000)) * (VET_PATH.length - 1), i = Math.min(VET_PATH.length - 2, Math.floor(u)), a = VET_PATH[i], b = VET_PATH[i + 1]
      vet.route = [{ x: a[0] + (b[0] - a[0]) * (u - i), z: a[1] + (b[1] - a[1]) * (u - i), wait: 0 }]; everyone.push(vet)
    } else vet.drop()
    for (const w of everyone) {
      const d = Math.hypot(w.pos.x - c.cam.x, w.pos.z - c.cam.z)
      if (d > 110) { w.drop(); continue }
      w.ensure(people).shadows(c.shadows && d < 40)
      const look = Math.hypot(c.me.x - w.pos.x, c.me.z - w.pos.z) < 8 ? c.me : null
      w.update(dt, look, d < 35)
    }
  }

  const tmpV = new THREE.Vector3()
  function step(a: Agent, cow: Cow, c: FarmCtx, dt: number, camD: number, idx: number) {
    const f = c.farm!, me = c.me, toMe = Math.hypot(me.x - a.pos.x, me.z - a.pos.z)
    let target: { x: number; z: number } | null = a.path[0] ?? a.goal, speed = a.act === 'graze' ? 0.35 : a.path.length ? 1.0 : 0.8
    // carrying hay: hungry cows nearby in the same field come along behind you
    const follow = !a.market && c.carrying && toMe < 13 && toMe > 0 && zoneOf(me.x, me.z) === a.zone && ageDays(cow, c.now) >= ADULT_DAYS
    if (follow) { const k = 2.0 / toMe; target = { x: me.x - (me.x - a.pos.x) * k, z: me.z - (me.z - a.pos.z) * k }; speed = 1.1 }
    const busy = c.busyCow === cow.id
    let moving = false
    if (target && !busy) {
      const dx = target.x - a.pos.x, dz = target.z - a.pos.z, d = Math.hypot(dx, dz), stopAt = follow ? 0.4 : a.path.length ? 0.45 : 0.3
      if (d > stopAt) {
        a.speed = damp(a.speed, speed, 2.5, dt); const st = Math.min(d, a.speed * dt)
        a.pos.x += (dx / d) * st; a.pos.z += (dz / d) * st; a.yaw += angDiff(a.yaw, Math.atan2(dx, dz)) * Math.min(1, dt * 2.6); moving = true
      } else if (a.path.length) { a.path.shift(); if (!a.path.length) { a.zone = zoneOf(a.pos.x, a.pos.z); a.slot = -1 } }
      else { a.zone = a.market ? 'market' : zoneOf(a.pos.x, a.pos.z); if (a.goal?.face !== undefined) a.yaw += angDiff(a.yaw, a.goal.face) * Math.min(1, dt * 1.5) }
    }
    if (!moving) a.speed = damp(a.speed, 0, 5, dt)
    if (busy || (follow && toMe < 2.6)) a.yaw += angDiff(a.yaw, Math.atan2(me.x - a.pos.x, me.z - a.pos.z)) * Math.min(1, dt * 1.6)
    a.pos.y = g0(a.pos.x, a.pos.z)
    const rig = a.rig; if (!rig) return
    const m = rig.mesh, vis = camD < (q.mobile ? 110 : 150); m.visible = vis
    if (!vis) return
    m.position.copy(a.pos); m.rotation.y = a.yaw
    m.castShadow = c.shadows && camD < 40
    if (camD > 60 && (a.frame++ + idx) % 3) return
    // the pose: walk cycle from the speed, head down to graze or eat, lying when resting, a swishing tail
    const p = a.pose, settled = !moving && !a.path.length && a.speed < 0.08, rate = q.mobile && camD > 60 ? 3 : 1
    p.walk = damp(p.walk, Math.min(1, a.speed / 0.5), 6, dt * rate); p.phase += a.speed * 3.2 * dt * rate
    const lie = settled && a.act === 'lie' && !busy && !follow ? 1 : 0
    p.lie = damp(p.lie, lie, 1.2, dt * rate)
    const graze = a.act === 'graze' && !follow && !busy ? (settled ? 1.15 : 0.95) : a.act === 'eat' && settled ? 0.55 : a.act === 'drink' && settled ? 0.8 : a.act === 'social' && settled ? 0.35 : 0
    p.head = damp(p.head, p.lie > 0.5 ? -0.1 : graze * (0.85 + 0.15 * Math.sin(t * 0.7 + a.id)), 2.4, dt * rate)
    const lookAt = (busy || toMe < 5) && p.lie < 0.5 ? angDiff(a.yaw, Math.atan2(me.x - a.pos.x, me.z - a.pos.z)) : 0.25 * Math.sin(t * 0.21 + a.id * 1.7)
    p.headYaw = damp(p.headYaw, Math.max(-0.7, Math.min(0.7, lookAt)), 3, dt * rate)
    p.tail = Math.sin(t * (1.3 + rnd(a.id) * 0.6) + a.id) * (0.25 + 0.35 * Math.max(0, Math.sin(t * 0.3 + a.id)))
    p.chew += dt * rate * (p.head > 0.4 || p.lie > 0.5 ? 9 : 0)
    p.udder = cow.sex === 'f' && lactation(cow, c.now) > 0 ? Math.min(1.2, cow.udder / udderCap(cow) + 0.25) : 0.2
    rig.pose(p)
    void f; void tmpV
  }
  function separate() {
    const list = [...agents.values()].filter((a) => a.rig && a.pose.lie < 0.5)
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j]; if (a.zone !== b.zone || a.zone === 'barn') continue
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dz); if (d > 1.5 || d < 1e-4) continue
      const push = (1.5 - d) * 0.25; a.pos.x -= (dx / d) * push; a.pos.z -= (dz / d) * push; b.pos.x += (dx / d) * push; b.pos.z += (dz / d) * push
    }
  }
  function cowNear(x: number, z: number, r: number) {
    let best: { id: number; x: number; z: number } | null = null, bd = r
    for (const a of agents.values()) { if (a.market || !a.rig) continue; const d = Math.hypot(a.pos.x - x, a.pos.z - z); if (d < bd) { bd = d; best = { id: a.id, x: a.pos.x, z: a.pos.z } } }
    return best
  }
  function dispose() {
    for (const a of agents.values()) a.rig?.dispose()
    for (const w of [...walkers.values(), trader, keeper, vet]) w.drop()
    disposeGroup(group)
  }
  return api
}
