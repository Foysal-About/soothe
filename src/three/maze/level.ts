// Silent Maze's meshes, built from a Layout in a map's theme. Static geometry (walls, floor, ceiling, furniture, pipes, decals, signs) is
// merged per material per 4×4-cell chunk, so a frame draws a few dozen meshes that frustum- and distance-cull as blocks.
// UVs are baked from world position (triplanar by face), so walls run seamlessly and props need no unwrapping. Doors,
// items, the exit's blast doors and the lamp fixtures stay separate because they change.
import * as THREE from 'three'
import { CEIL, CELL, DOOR, DOOR_H, DOOR_W, DX, DZ, EXIT, EXIT_W, LOCK, OPEN, VENT, VENT_H, VENT_W, WALL, WALL_T, cellsOf, cx, cz, edgeMid, edgeOf, nbOf, type Item, type Layout, type RoomKind } from './gen'
import type { PropKind, Theme } from './config'
import type { Box, MazeMap } from './map'
import { DECAL, SIGNS, WRITING, textures } from './textures'

const CH = 4 // cells per chunk side
type MatKey = 'wall' | 'floor' | 'ceil' | 'metal' | 'paint' | 'glow' | 'glass' | 'decal' | 'sign'
const UVS: Record<MatKey, [number, number]> = { wall: [CELL, CEIL], floor: [CELL, CELL], ceil: [CELL / 2, CELL / 2], metal: [1.2, 1.2], paint: [1, 1], glow: [1, 1], glass: [1, 1], decal: [1, 1], sign: [1, 1] }

/** vertices for one merged mesh: positions, normals, UVs (from world position) and colours */
class Bag {
  p: number[] = []; n: number[] = []; u: number[] = []; c: number[] = []; i: number[] = []
  readonly su: number; readonly sv: number
  constructor(su: number, sv: number) { this.su = su; this.sv = sv }
  private uv(x: number, y: number, z: number, nx: number, ny: number, nz: number) {
    const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz)
    if (ay >= ax && ay >= az) this.u.push(x / this.su, z / this.su); else if (ax >= az) this.u.push(z / this.su, y / this.sv); else this.u.push(x / this.su, y / this.sv)
  }
  /** a box centred at (x,y,z), size (sx,sy,sz), turned by yaw about its centre */
  box(x: number, y: number, z: number, sx: number, sy: number, sz: number, col: THREE.Color, yaw = 0) {
    const cs = Math.cos(yaw), sn = Math.sin(yaw), hx = sx / 2, hy = sy / 2, hz = sz / 2
    const F: [number, number, number, number[][]][] = [
      [1, 0, 0, [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz]]], [-1, 0, 0, [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]]],
      [0, 1, 0, [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz]]], [0, -1, 0, [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]]],
      [0, 0, 1, [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]]], [0, 0, -1, [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]]],
    ]
    for (const [fx, fy, fz, vs] of F) {
      const b = this.p.length / 3, nx = fx * cs + fz * sn, nz = -fx * sn + fz * cs
      for (const [a, bb, c] of vs) {
        const wx = x + a * cs + c * sn, wy = y + bb, wz = z - a * sn + c * cs
        this.p.push(wx, wy, wz); this.n.push(nx, fy, nz); this.uv(wx, wy, wz, nx, fy, nz); this.c.push(col.r, col.g, col.b)
      }
      this.i.push(b, b + 1, b + 2, b, b + 2, b + 3)
    }
  }
  /** any three geometry, placed by a matrix (UVs rebuilt from world position) */
  geo(g: THREE.BufferGeometry, m: THREE.Matrix4, col: THREE.Color) {
    const P = g.getAttribute('position'), Nn = g.getAttribute('normal'), b = this.p.length / 3, v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(m), nv = new THREE.Vector3()
    for (let k = 0; k < P.count; k++) {
      v.fromBufferAttribute(P, k).applyMatrix4(m); nv.fromBufferAttribute(Nn, k).applyMatrix3(nm).normalize()
      this.p.push(v.x, v.y, v.z); this.n.push(nv.x, nv.y, nv.z); this.uv(v.x, v.y, v.z, nv.x, nv.y, nv.z); this.c.push(col.r, col.g, col.b)
    }
    const I = g.getIndex(); if (I) for (let k = 0; k < I.count; k++) this.i.push(b + I.getX(k)); else for (let k = 0; k < P.count; k++) this.i.push(b + k)
  }
  /** a flat quad with explicit UVs (decals, signs): corners in order, normal, uv rect [u0, v0, u1, v1] */
  quad(q: THREE.Vector3[], n: THREE.Vector3, r: [number, number, number, number], col: THREE.Color) {
    const b = this.p.length / 3, uv = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]]
    q.forEach((p, k) => { this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.u.push(uv[k][0], uv[k][1]); this.c.push(col.r, col.g, col.b) })
    this.i.push(b, b + 1, b + 2, b, b + 2, b + 3)
  }
  build(): THREE.BufferGeometry | null {
    if (!this.i.length) return null
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3))
    g.setIndex(this.p.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1))
    g.computeBoundingSphere(); return g
  }
}

const C = (h: string, k = 1) => new THREE.Color(h).multiplyScalar(k)
const COL = {
  white: C('#ffffff'), wallRoom: C('#ffffff', 1.12), wallCell: C('#d9d4cc', 0.85), steel: C('#8c9294'), dark: C('#3a3d3e'), olive: C('#5d6650'), locker: C('#6f7a74'),
  wood: C('#6b5440'), crate: C('#7d6446'), desk: C('#8a8578'), sheet: C('#d8d3c4'), mattress: C('#8d8a7c'), black: C('#1c1d1f'), red: C('#8a2219'), yellow: C('#c79a24'),
  pipe: C('#7a6a52'), pipe2: C('#556066'), gen: C('#4b5a45'), rack: C('#232628'), paper: C('#e6e0cf'), glass: C('#9fc4bc'), liquid: C('#3d6b52'), screen: C('#1f3a36'),
  led: C('#53ff9a'), ledR: C('#ff4636'), tube: C('#fff6df'), cross: C('#b3261e'), blue: C('#6ab8ff'),
}

export interface DoorView { e: number; kind: number; x: number; z: number; alongZ: boolean; leaf: THREE.Object3D; leaf2?: THREE.Object3D; reader: THREE.MeshBasicMaterial[]; open: number }
export interface ItemView { it: Item; mesh: THREE.Object3D; taken: boolean; glow?: THREE.Sprite }
export interface Level {
  group: THREE.Group
  chunks: { obj: THREE.Object3D; x: number; z: number }[]
  doors: DoorView[]; doorAt: Map<number, DoorView>
  items: ItemView[]
  /** lamp fixtures: one instance per Layout lamp (tubes and wall lamps in separate meshes) */
  tubes: THREE.InstancedMesh; wallLamps: THREE.InstancedMesh; lampSlot: number[]
  glints: THREE.Points
  exitLight: THREE.PointLight
  dispose(): void
}

const SIGN_OF: Partial<Record<RoomKind, string>> = { medbay: 'MEDICAL', ward: 'MEDICAL', lab: 'LABORATORY', office: 'RECORDS', storage: 'STORAGE', server: 'SERVERS', cells: 'HOLDING' }

export function buildLevel(L: Layout, map: MazeMap, th: Theme, opts: { lite: boolean; aniso: number }): Level {
  const T = textures(opts.lite ? 256 : 512, opts.aniso, th)
  const DOORC = C(th.door), FRAME = C(th.frame)
  /* ---------------- materials ---------------- */
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o)
  const mats: Record<MatKey, THREE.Material> = {
    wall: std({ map: T.wall.map, normalMap: T.wall.normalMap, roughnessMap: T.wall.roughnessMap, vertexColors: true, normalScale: new THREE.Vector2(1.1, 1.1) }),
    floor: std({ map: T.floor.map, normalMap: T.floor.normalMap, roughnessMap: T.floor.roughnessMap, vertexColors: true }),
    ceil: std({ map: T.ceil.map, normalMap: T.ceil.normalMap, roughness: 0.95, vertexColors: true }),
    metal: std({ map: T.metal.map, normalMap: T.metal.normalMap, roughnessMap: T.metal.roughnessMap, metalness: 0.55, vertexColors: true }),
    paint: std({ map: T.grime, roughness: 0.78, vertexColors: true }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true }),
    glass: std({ color: '#ffffff', vertexColors: true, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.32, depthWrite: false }),
    decal: std({ map: T.decals, transparent: true, depthWrite: false, roughness: 0.35, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    sign: std({ map: T.signs, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
  }

  let seed = L.seed ^ 0x2545f491; const R = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
  const { W, H } = L, nCx = Math.ceil(W / CH), nCz = Math.ceil(H / CH)
  const bags = new Map<string, Bag>(), geos: THREE.BufferGeometry[] = []
  const bag = (x: number, z: number, m: MatKey) => {
    const k = `${Math.min(nCx - 1, Math.max(0, Math.floor(x / (CELL * CH))))},${Math.min(nCz - 1, Math.max(0, Math.floor(z / (CELL * CH))))},${m}`
    let b = bags.get(k); if (!b) bags.set(k, b = new Bag(...UVS[m])); return b
  }
  const box = (m: MatKey, x: number, y: number, z: number, sx: number, sy: number, sz: number, col: THREE.Color, yaw = 0) => bag(x, z, m).box(x, y, z, sx, sy, sz, col, yaw)
  const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S1 = new THREE.Vector3(1, 1, 1), YA = new THREE.Vector3(0, 1, 0), XA = new THREE.Vector3(1, 0, 0), ZA = new THREE.Vector3(0, 0, 1)
  const cyl = new THREE.CylinderGeometry(1, 1, 1, 10, 1), cylLo = new THREE.CylinderGeometry(1, 1, 1, 6, 1), sph = new THREE.SphereGeometry(1, 8, 6)
  /** a cylinder of radius r and length l, centred at (x,y,z), along an axis ('y' upright, 'x' or 'z' lying) */
  const tube = (m: MatKey, x: number, y: number, z: number, r: number, l: number, axis: 'x' | 'y' | 'z', col: THREE.Color, lo = false) => {
    Q.setFromAxisAngle(axis === 'x' ? ZA : axis === 'z' ? XA : YA, axis === 'y' ? 0 : Math.PI / 2)
    M4.compose(V.set(x, y, z), Q, S1.set(r, l, r)); bag(x, z, m).geo(lo ? cylLo : cyl, M4, col); S1.set(1, 1, 1)
  }
  const solid = (c: number, x: number, z: number, hx: number, hz: number, yaw = 0) => {
    const cs = Math.abs(Math.cos(yaw)), sn = Math.abs(Math.sin(yaw)), ex = cs * hx + sn * hz, ez = sn * hx + cs * hz
    const b: Box = { x0: x - ex, x1: x + ex, z0: z - ez, z1: z + ez }; map.boxes[c].push(b)
  }
  /** local (along the wall a, out from the wall b) to world, for a prop against side d of cell c */
  const wallFrame = (c: number, d: number, inset: number) => {
    const ox = cx(L, c) + DX[d] * (CELL / 2 - WALL_T / 2 - inset), oz = cz(L, c) + DZ[d] * (CELL / 2 - WALL_T / 2 - inset), yaw = Math.atan2(-DX[d], -DZ[d])
    // along the wall: the direction (cos yaw, -sin yaw) is local +x after turning by yaw
    return { x: ox, z: oz, yaw, at: (a: number, b: number) => ({ x: ox + a * Math.cos(yaw) + b * Math.sin(yaw), z: oz - a * Math.sin(yaw) + b * Math.cos(yaw) }) }
  }

  /* ---------------- walls, floor, ceiling ---------------- */
  const roomTint = (c: number) => { const r = L.room[c]; if (r < 0) return COL.white; const k = L.rooms[r].kind; return k === 'cells' ? COL.wallCell : k === 'lab' || k === 'medbay' || k === 'ward' ? COL.wallRoom : COL.white }
  const wallSeg = (e: number) => {
    const k = L.edge[e]; if (k === OPEN) return
    const m = edgeMid(W, e), [a, b] = cellsOf(W, H, e), half = CELL / 2 + WALL_T / 2, tint = b >= 0 ? roomTint(L.room[a] >= 0 ? a : b) : roomTint(a)
    const seg = (s0: number, s1: number, y0: number, y1: number) => {
      const len = s1 - s0, mid = (s0 + s1) / 2
      if (m.alongZ) box('wall', m.x, (y0 + y1) / 2, m.z + mid, WALL_T, y1 - y0, len, tint); else box('wall', m.x + mid, (y0 + y1) / 2, m.z, len, y1 - y0, WALL_T, tint)
    }
    if (k === WALL) { seg(-half, half, 0, CEIL); return }
    const gw = k === VENT ? VENT_W : k === EXIT ? EXIT_W : DOOR_W, gh = k === VENT ? VENT_H : k === EXIT ? 2.8 : DOOR_H
    seg(-half, -gw / 2, 0, CEIL); seg(gw / 2, half, 0, CEIL); seg(-gw / 2, gw / 2, gh, CEIL)
    // a steel frame round the opening
    const fr = k === VENT ? COL.steel : k === LOCK || k === EXIT ? COL.yellow : FRAME, t = WALL_T + 0.06
    for (const s of [-1, 1]) { if (m.alongZ) box('metal', m.x, gh / 2, m.z + s * (gw / 2 + 0.05), t, gh, 0.1, fr); else box('metal', m.x + s * (gw / 2 + 0.05), gh / 2, m.z, 0.1, gh, t, fr) }
    if (m.alongZ) box('metal', m.x, gh + 0.05, m.z, t, 0.1, gw + 0.2, fr); else box('metal', m.x, gh + 0.05, m.z, gw + 0.2, 0.1, t, fr)
    if (k === VENT) { // the duct: a steel box through the wall, its grate torn off and dropped beside it
      const d = 0.55
      if (m.alongZ) { box('metal', m.x, VENT_H + 0.03, m.z, d * 2, 0.06, VENT_W + 0.12, COL.steel); for (const s of [-1, 1]) box('metal', m.x, VENT_H / 2, m.z + s * (VENT_W / 2 + 0.04), d * 2, VENT_H, 0.05, COL.steel) }
      else { box('metal', m.x, VENT_H + 0.03, m.z, VENT_W + 0.12, 0.06, d * 2, COL.steel); for (const s of [-1, 1]) box('metal', m.x + s * (VENT_W / 2 + 0.04), VENT_H / 2, m.z, 0.05, VENT_H, d * 2, COL.steel) }
      const side = R() < 0.5 ? -1 : 1, gx = m.alongZ ? m.x + side * 0.9 : m.x + 0.8, gz = m.alongZ ? m.z + 0.8 : m.z + side * 0.9
      for (let s = -3; s <= 3; s++) box('metal', gx + (m.alongZ ? 0 : s * 0.12), 0.02 + (s + 3) * 0.004, gz + (m.alongZ ? s * 0.12 : 0), m.alongZ ? 0.7 : 0.03, 0.03, m.alongZ ? 0.03 : 0.7, COL.dark, 0.2)
    }
  }
  for (let c = 0; c < W * H; c++) { wallSeg(c * 2); wallSeg(c * 2 + 1) }
  for (let j = 0; j < H; j++) box('wall', -0.0, CEIL / 2, (j + 0.5) * CELL, WALL_T, CEIL, CELL + WALL_T, COL.white) // west border
  for (let i = 0; i < W; i++) box('wall', (i + 0.5) * CELL, CEIL / 2, 0, CELL + WALL_T, CEIL, WALL_T, COL.white) // north border
  for (let cz0 = 0; cz0 < nCz; cz0++) for (let cx0 = 0; cx0 < nCx; cx0++) { // one floor and one ceiling quad per chunk
    const x0 = cx0 * CH * CELL, z0 = cz0 * CH * CELL, x1 = Math.min(W, (cx0 + 1) * CH) * CELL, z1 = Math.min(H, (cz0 + 1) * CH) * CELL, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2
    bag(mx, mz, 'floor').box(mx, -0.05, mz, x1 - x0, 0.1, z1 - z0, COL.white)
    bag(mx, mz, 'ceil').box(mx, CEIL + 0.05, mz, x1 - x0, 0.1, z1 - z0, COL.white)
  }

  /* ---------------- what is where already (so furniture keeps clear) ---------------- */
  const taken = new Set<number>() // cell*4+side
  const sideOf = (c: number, x: number, z: number) => { const dx = x - cx(L, c), dz = z - cz(L, c); return Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 0 : 2) : dz > 0 ? 1 : 3 }
  for (const it of L.items) taken.add(it.cell * 4 + sideOf(it.cell, it.x, it.z))
  taken.add(L.exit.cell * 4 + L.exit.dir)
  const isWall = (c: number, d: number) => { const e = edgeOf(W, H, c, d); return e < 0 || nbOf(W, H, c, d) < 0 ? L.edge[e] !== EXIT : L.edge[e] === WALL }
  const freeSides = (c: number) => [0, 1, 2, 3].filter((d) => isWall(c, d) && !taken.has(c * 4 + d))

  /* ---------------- furniture ---------------- */
  const P = {
    desk(c: number, d: number) {
      const f = wallFrame(c, d, 0.4), y = f.yaw, at = f.at
      box('paint', f.x, 0.74, f.z, 1.4, 0.04, 0.7, COL.desk, y)
      for (const [a, b] of [[-0.65, -0.3], [0.65, -0.3], [-0.65, 0.3], [0.65, 0.3]]) { const p = at(a, b); box('metal', p.x, 0.36, p.z, 0.04, 0.72, 0.04, COL.dark, y) }
      const m = at(-0.25, -0.15); box('paint', m.x, 0.96, m.z, 0.5, 0.36, 0.05, COL.black, y); const s = at(-0.25, -0.12); box('glow', s.x, 0.97, s.z, 0.44, 0.3, 0.01, R() < 0.3 ? COL.screen.clone().multiplyScalar(2.5) : COL.screen, y)
      for (let i = 0; i < 3; i++) { const p = at(0.2 + R() * 0.35, (R() - 0.5) * 0.4); box('paint', p.x, 0.765 + i * 0.004, p.z, 0.21, 0.004, 0.297, COL.paper, y + R()) }
      if (R() < 0.7) { const ch = at((R() - 0.5) * 0.6, 0.7), tip = R() < 0.4; box('paint', ch.x, tip ? 0.25 : 0.45, ch.z, 0.45, 0.05, 0.45, COL.dark, y + R()); if (!tip) box('paint', ch.x, 0.75, ch.z, 0.45, 0.55, 0.05, COL.dark, y + R() * 0.3) }
      solid(c, f.x, f.z, 0.72, 0.38, y)
    },
    bench(c: number, d: number) { // a lab counter with equipment and a broken specimen jar
      const f = wallFrame(c, d, 0.45), y = f.yaw, at = f.at
      box('paint', f.x, 0.45, f.z, 2.4, 0.9, 0.75, C('#c9c6bd'), y); box('paint', f.x, 0.92, f.z, 2.5, 0.05, 0.8, COL.dark, y)
      for (let i = 0; i < 4; i++) { const p = at(-0.9 + i * 0.6, 0.38); box('paint', p.x, 0.45, p.z, 0.02, 0.75, 0.01, COL.dark, y) }
      const mc = at(-0.6, -0.1); tube('metal', mc.x, 1.05, mc.z, 0.05, 0.22, 'y', COL.dark); box('metal', mc.x, 0.97, mc.z, 0.2, 0.05, 0.25, COL.dark, y)
      for (let i = 0; i < 4; i++) { const p = at(0.2 + i * 0.18, (R() - 0.5) * 0.3); tube('glass', p.x, 1.0, p.z, 0.04, 0.14, 'y', COL.glass, true) }
      if (R() < 0.6) { const p = at(0.85, 0); tube('glass', p.x, 1.25, p.z, 0.22, 0.6, 'y', COL.glass); tube('glass', p.x, 1.12, p.z, 0.2, 0.32, 'y', COL.liquid); tube('metal', p.x, 1.57, p.z, 0.23, 0.04, 'y', COL.steel) }
      solid(c, f.x, f.z, 1.25, 0.42, y)
    },
    shelf(c: number, d: number) {
      const f = wallFrame(c, d, 0.28), y = f.yaw, at = f.at
      for (const a of [-0.85, 0.85]) for (const b of [-0.22, 0.22]) { const p = at(a, b); box('metal', p.x, 1.05, p.z, 0.04, 2.1, 0.04, COL.steel, y) }
      for (let s = 0; s < 4; s++) {
        box('metal', f.x, 0.15 + s * 0.6, f.z, 1.75, 0.03, 0.5, COL.steel, y)
        for (let k = 0; k < 3; k++) if (R() < 0.7) { const p = at(-0.6 + k * 0.6 + (R() - 0.5) * 0.15, 0), w = 0.3 + R() * 0.25, h = 0.2 + R() * 0.25; box('paint', p.x, 0.17 + s * 0.6 + h / 2, p.z, w, h, 0.38, R() < 0.5 ? COL.crate : C('#a39a84'), y + (R() - 0.5) * 0.2) }
      }
      solid(c, f.x, f.z, 0.9, 0.28, y)
    },
    crates(c: number, d: number) {
      const f = wallFrame(c, d, 0.45), at = f.at
      for (let k = 0; k < 2 + Math.floor(R() * 2); k++) { const p = at(-0.5 + k * 0.62, (R() - 0.5) * 0.1), s = 0.55 + R() * 0.12, st = R() < 0.35; box('paint', p.x, s / 2, p.z, s, s, s, COL.crate, f.yaw + (R() - 0.5) * 0.3); if (st) box('paint', p.x, s + 0.22, p.z, 0.45, 0.44, 0.45, COL.crate, f.yaw + R()) }
      solid(c, f.x, f.z, 0.95, 0.4, f.yaw)
    },
    barrels(c: number, d: number) {
      const f = wallFrame(c, d, 0.35), at = f.at
      for (let k = 0; k < 2; k++) { const p = at(-0.35 + k * 0.7, 0); if (R() < 0.15) tube('metal', p.x, 0.3, p.z + 0.2, 0.3, 0.88, 'x', R() < 0.5 ? COL.red : COL.olive); else tube('metal', p.x, 0.44, p.z, 0.3, 0.88, 'y', R() < 0.5 ? COL.red : COL.olive) }
      solid(c, f.x, f.z, 0.7, 0.35, f.yaw)
    },
    bed(c: number, d: number) { // a gurney or a bunk, sheets stained
      const f = wallFrame(c, d, 0.5), y = f.yaw + Math.PI / 2, at = f.at
      box('metal', f.x, 0.55, f.z, 0.85, 0.06, 1.95, COL.steel, y); box('paint', f.x, 0.65, f.z, 0.8, 0.14, 1.9, COL.mattress, y)
      for (const [a, b] of [[-0.38, -0.9], [0.38, -0.9], [-0.38, 0.9], [0.38, 0.9]]) { const p = at(b * 0.45, a); box('metal', p.x, 0.28, p.z, 0.04, 0.55, 0.04, COL.steel, y) }
      if (R() < 0.5) { const p = at(0.4, 0); box('paint', p.x, 0.74, p.z, 0.6, 0.04, 0.5, C('#7a2a22'), y) }
      solid(c, f.x, f.z, 0.98, 0.45, f.yaw)
    },
    rack(c: number, d: number) { // server racks with blinking lights (the only cheerful thing down here)
      const f = wallFrame(c, d, 0.5), at = f.at
      for (const a of [-0.38, 0.38]) {
        const p = at(a, 0); box('paint', p.x, 1.05, p.z, 0.72, 2.1, 0.95, COL.rack, f.yaw)
        for (let r = 0; r < 14; r++) { const q = at(a - 0.25 + R() * 0.5, 0.48); box('glow', q.x, 0.3 + r * 0.12, q.z, 0.02, 0.015, 0.01, R() < 0.8 ? COL.led : COL.ledR, f.yaw) }
      }
      solid(c, f.x, f.z, 0.78, 0.5, f.yaw)
    },
    cabinet(c: number, d: number) {
      const f = wallFrame(c, d, 0.3), at = f.at
      for (const a of [-0.25, 0.25]) { const p = at(a, 0); box('metal', p.x, 0.7, p.z, 0.48, 1.4, 0.6, C('#7c8277'), f.yaw); for (let k = 0; k < 4; k++) { const q = at(a, 0.31); box('metal', q.x, 0.2 + k * 0.34, q.z, 0.18, 0.03, 0.02, COL.dark, f.yaw) } }
      solid(c, f.x, f.z, 0.5, 0.32, f.yaw)
    },
    rocks(c: number, d: number) { // fallen masonry and boulders against the wall
      const f = wallFrame(c, d, 0.45), at = f.at
      for (let k = 0; k < 3 + Math.floor(R() * 3); k++) { const p = at((R() - 0.5) * 1.6, (R() - 0.5) * 0.4), s = 0.25 + R() * 0.45; box('paint', p.x, s * 0.4, p.z, s, s * 0.8, s * (0.7 + R() * 0.5), C('#6a6458', 0.7 + R() * 0.4), R() * 3) }
      solid(c, f.x, f.z, 0.95, 0.42, f.yaw)
    },
    bones(c: number, d: number) { // what is left of someone: a ribcage, a skull, scattered long bones
      const f = wallFrame(c, d, 0.4), at = f.at, bone = C('#c9bfa6', 0.8)
      const rc = at(-0.2, 0); for (let k = 0; k < 6; k++) box('paint', rc.x, 0.08 + Math.sin(k) * 0.02, rc.z, 0.04, 0.03, 0.5 - Math.abs(k - 2.5) * 0.06, bone, f.yaw + 0.2 + k * 0.02)
      box('paint', rc.x, 0.05, rc.z, 0.5, 0.05, 0.05, bone, f.yaw + 0.2)
      const sk = at(0.45, 0.1); bag(sk.x, sk.z, 'paint').geo(sph, M4.compose(V.set(sk.x, 0.1, sk.z), Q.identity(), S1.set(0.11, 0.094, 0.127)), bone); S1.set(1, 1, 1)
      for (let k = 0; k < 3; k++) { const p = at(-0.7 + R() * 1.4, (R() - 0.5) * 0.5); box('paint', p.x, 0.03, p.z, 0.45, 0.04, 0.05, bone, R() * 6) }
      if (R() < 0.6) { const p = at(0, 0.3); bag(p.x, p.z, 'decal').quad([new THREE.Vector3(p.x - 0.7, 0.007, p.z - 0.7), new THREE.Vector3(p.x - 0.7, 0.007, p.z + 0.7), new THREE.Vector3(p.x + 0.7, 0.007, p.z + 0.7), new THREE.Vector3(p.x + 0.7, 0.007, p.z - 0.7)], new THREE.Vector3(0, 1, 0), [0, 0.75, 0.25, 1], COL.white) }
    },
    cage(c: number, d: number) { // bars across a wall niche: a holding cell's door
      const f = wallFrame(c, d, 0.45), at = f.at
      for (let k = 0; k < 13; k++) { const p = at(-1.5 + k * 0.25, 0.45); tube('metal', p.x, CEIL / 2 - 0.2, p.z, 0.02, CEIL - 0.4, 'y', COL.dark, true) }
      box('metal', at(0, 0.45).x, CEIL - 0.42, at(0, 0.45).z, 3.1, 0.06, 0.06, COL.dark, f.yaw); box('metal', at(0, 0.45).x, 0.06, at(0, 0.45).z, 3.1, 0.06, 0.06, COL.dark, f.yaw)
      const bk = at(-0.4, -0.05); box('paint', bk.x, 0.4, bk.z, 1.8, 0.1, 0.7, COL.mattress, f.yaw)
      solid(c, f.x, f.z, 1.6, 0.5, f.yaw)
    },
  }
  const startProps: Record<string, PropKind[]> = { scp: ['cage', 'bed'], prison: ['cage', 'bed'], hospital: ['bed', 'cabinet'], lab: ['bench', 'cabinet'], industrial: ['shelf', 'barrels'], dino: ['rocks', 'crates'], backrooms: [] }
  const ROOM_PROPS: Record<RoomKind, PropKind[]> = {
    start: startProps[th.id] ?? ['cabinet'], cells: ['cage', 'cage', 'bed'], lab: ['bench', 'bench', 'shelf', 'cabinet'], office: th.id === 'backrooms' ? [] : ['desk', 'desk', 'cabinet', 'shelf'], storage: th.id === 'dino' ? ['crates', 'rocks', 'shelf'] : ['shelf', 'crates', 'barrels', 'shelf'],
    server: ['rack', 'rack', 'desk'], medbay: ['bed', 'bed', 'cabinet'], ward: ['bed', 'bed', 'bed', 'cabinet'], hall: [], cave: ['rocks', 'bones', 'rocks'],
  }
  for (const r of L.rooms) for (const c of r.cells) for (const d of freeSides(c)) {
    const opts = ROOM_PROPS[r.kind]; if (!opts.length || R() > 0.72) continue
    P[opts[Math.floor(R() * opts.length)]](c, d); taken.add(c * 4 + d)
  }
  if (th.props.length) for (let c = 0; c < W * H; c++) { // corridors: something against a wall now and then, never blocking the middle
    if (L.room[c] >= 0 || c === L.start) continue
    const fs = freeSides(c); if (!fs.length || R() > 0.2) continue
    const d = fs[Math.floor(R() * fs.length)]; P[th.props[Math.floor(R() * th.props.length)]](c, d); taken.add(c * 4 + d)
  }
  for (const r of L.rooms) if (r.kind === 'hall') { // the Backrooms' empty rooms: square pillars at the inner corners
    for (let j = r.y + 1; j < r.y + r.h; j++) for (let i = r.x + 1; i < r.x + r.w; i++) {
      const x = i * CELL, z = j * CELL; box('wall', x, CEIL / 2, z, 0.6, CEIL, 0.6, COL.white)
      for (const c of [(j - 1) * W + i - 1, (j - 1) * W + i, j * W + i - 1, j * W + i]) map.boxes[c].push({ x0: x - 0.3, x1: x + 0.3, z0: z - 0.3, z1: z + 0.3 })
    }
  }

  /* ---------------- pipes along the corridors, conduits, ceiling grates ---------------- */
  if (th.pipes) for (let c = 0; c < W * H; c++) {
    const ew = !isWall(c, 0) && !isWall(c, 2) && isWall(c, 1) && isWall(c, 3), ns = !isWall(c, 1) && !isWall(c, 3) && isWall(c, 0) && isWall(c, 2)
    const x = cx(L, c), z = cz(L, c)
    if (ew || ns) for (const [o, r, col] of [[1.25, 0.09, COL.pipe], [1.45, 0.06, COL.pipe2], [1.02, 0.035, COL.dark]] as [number, number, THREE.Color][]) {
      if (ew) tube('metal', x, CEIL - 0.28 - r, z - o, r, CELL, 'x', col); else tube('metal', x - o, CEIL - 0.28 - r, z, r, CELL, 'z', col)
    }
    if ((ew || ns) && R() < 0.5) { if (ew) box('metal', x, CEIL - 0.14, z - 1.25, 0.06, 0.28, 0.5, COL.dark); else box('metal', x - 1.25, CEIL - 0.14, z, 0.5, 0.28, 0.06, COL.dark) }
    if (R() < 0.12) box('metal', x + (R() - 0.5), CEIL - 0.01, z + (R() - 0.5), 0.6, 0.02, 0.6, COL.dark) // a ceiling vent grille
  }
  if (th.vines) for (let c = 0; c < W * H; c++) { // the ruins: roots and vines hanging from the ceiling, some nearly to the floor
    if (R() > 0.45) continue
    const x = cx(L, c), z = cz(L, c)
    for (let k = 0; k < 2 + Math.floor(R() * 5); k++) {
      const ox = x + (R() - 0.5) * (CELL - 0.6), oz = z + (R() - 0.5) * (CELL - 0.6), l = 0.4 + R() * R() * 2.2, g = C('#2f3a1c', 0.6 + R() * 0.6)
      box('paint', ox, CEIL - l / 2, oz, 0.03 + R() * 0.03, l, 0.03 + R() * 0.03, g, R() * 3)
      if (R() < 0.5) box('paint', ox + 0.04, CEIL - l * 0.5, oz, 0.12, 0.05, 0.02, C('#3f5a22'), R() * 3)
    }
  }

  /* ---------------- decals: blood, puddles, scrawled warnings ---------------- */
  const tile = (k: number, cols = 4, rows = 4): [number, number, number, number] => { const u = (k % cols) / cols, v = 1 - (Math.floor(k / cols) + 1) / rows; return [u, v, u + 1 / cols, v + 1 / rows] }
  const N = new THREE.Vector3()
  const floorDecal = (x: number, z: number, s: number, k: number, yaw: number) => {
    const cs = Math.cos(yaw) * s / 2, sn = Math.sin(yaw) * s / 2, y = 0.006 + R() * 0.003
    // wound counter-clockwise seen from above (front face up)
    bag(x, z, 'decal').quad([new THREE.Vector3(x - cs - sn, y, z + sn - cs), new THREE.Vector3(x - cs + sn, y, z + sn + cs), new THREE.Vector3(x + cs + sn, y, z - sn + cs), new THREE.Vector3(x + cs - sn, y, z - sn - cs)], N.set(0, 1, 0), tile(k), COL.white)
  }
  const wallQuad = (m: MatKey, c: number, d: number, along: number, y: number, w: number, h: number, r: [number, number, number, number], col = COL.white) => {
    const off = CELL / 2 - WALL_T / 2 - 0.012, x = cx(L, c) + DX[d] * off, z = cz(L, c) + DZ[d] * off, tx = -DZ[d], tz = DX[d] // the viewer's right, facing the wall from inside the cell
    const a = new THREE.Vector3(x + tx * (along - w / 2), y - h / 2, z + tz * (along - w / 2)), b = new THREE.Vector3(x + tx * (along + w / 2), y - h / 2, z + tz * (along + w / 2))
    bag(x, z, m).quad([a, b, b.clone().setY(y + h / 2), a.clone().setY(y + h / 2)], N.set(-DX[d], 0, -DZ[d]), r, col)
  }
  for (let c = 0; c < W * H; c++) {
    const x = cx(L, c), z = cz(L, c), k = R() / Math.max(0.15, th.blood)
    if (th.blood < 0.5 && R() < 0.12) floorDecal(x + (R() - 0.5) * 2, z + (R() - 0.5) * 2, 1.4 + R() * 1.6, DECAL.puddle, R() * 6.3) // damp, not blood
    if (k < 0.1) floorDecal(x + (R() - 0.5) * 2, z + (R() - 0.5) * 2, 1.2 + R() * 1.2, R() < 0.5 ? DECAL.splat : DECAL.splat2, R() * 6.3)
    else if (k < 0.15) floorDecal(x, z, 2.2, DECAL.smear, Math.floor(R() * 4) * Math.PI / 2 + (R() - 0.5) * 0.4)
    else if (k < 0.3) floorDecal(x + (R() - 0.5) * 2, z + (R() - 0.5) * 2, 1.4 + R() * 1.6, DECAL.puddle, R() * 6.3)
    else if (k < 0.34) floorDecal(x, z, 1.6, DECAL.steps, Math.floor(R() * 4) * Math.PI / 2)
    const ws = [0, 1, 2, 3].filter((d) => isWall(c, d))
    if (ws.length && R() < 0.12 * th.blood) { const d = ws[Math.floor(R() * ws.length)]; wallQuad('decal', c, d, (R() - 0.5) * 1.6, 1.1 + R() * 0.6, 0.9, 0.9, tile(R() < 0.5 ? DECAL.hands : DECAL.drips)) }
    if (ws.length && R() < 0.05) { const d = ws[Math.floor(R() * ws.length)]; wallQuad('decal', c, d, (R() - 0.5) * 1.2, 0.6, 1.4, 1.2, tile(DECAL.scorch)) }
  }
  { // the warnings: written where they will be read (the way out of the holding cells, then deeper)
    const spots = [...Array(W * H).keys()].filter((c) => L.room[c] < 0 && [0, 1, 2, 3].some((d) => isWall(c, d))).sort((a, b) => L.dist[a] - L.dist[b])
    WRITING.forEach((_, i) => {
      const c = spots[Math.min(spots.length - 1, Math.floor(spots.length * [0.03, 0.2, 0.45, 0.8][i]))]; if (c === undefined) return
      const d = [0, 1, 2, 3].find((q) => isWall(c, q))!; wallQuad('decal', c, d, 0, 1.6, 1.9, 1.9, tile(DECAL.write + i))
    })
  }

  /* ---------------- signs ---------------- */
  const sign = (c: number, d: number, name: string, along = 0, y = 2.05, w = 1.0) => { const k = SIGNS.indexOf(name); if (k >= 0) wallQuad('sign', c, d, along, y, w, w / 2, tile(k, 4, 8)) }
  const SECTOR = ['ZONE A', 'ZONE B', 'ZONE C', 'ZONE D']
  if (th.signs) for (let c = 0; c < W * H; c++) {
    let open = 0; for (let d = 0; d < 4; d++) if (!isWall(c, d)) open++
    if (L.room[c] < 0 && open >= 3 && R() < 0.5) { const ws = [0, 1, 2, 3].filter((d) => isWall(c, d)); if (ws.length) sign(c, ws[0], SECTOR[L.need[c]] , 0, 2.1, 1.1) }
    else if (L.room[c] < 0 && R() < 0.04) { const ws = [0, 1, 2, 3].filter((d) => isWall(c, d)); if (ws.length) sign(c, ws[0], ['CAUTION', 'BIOHAZARD', 'AUTHORISED\nPERSONNEL ONLY', 'DANGER\nHIGH VOLTAGE', 'CONTAINMENT'][Math.floor(R() * 5)], (R() - 0.5) * 1.2, 1.7, 0.9) }
  }
  for (let e = 0; e < W * H * 2; e++) { // over each doorway: what lies behind it
    const k = L.edge[e]; if (k !== LOCK && k !== DOOR && k !== VENT && k !== EXIT) continue
    if (!th.signs && (k === DOOR || k === VENT)) continue
    const [a, b] = cellsOf(W, H, e)
    for (const [c, o] of [[a, b], [b, a]]) {
      if (c < 0) continue
      const d = [0, 1, 2, 3].find((q) => nbOf(W, H, c, q) === o || (o < 0 && edgeOf(W, H, c, q) === e))!
      const ro = o >= 0 && L.room[o] >= 0 ? L.rooms[L.room[o]].kind : null
      const name = k === LOCK ? `LEVEL ${L.lock[e]}\nACCESS` : k === EXIT ? 'EMERGENCY\nEXIT' : k === VENT ? 'MAINTENANCE\nDUCT' : ro && L.room[c] !== L.room[o] ? SIGN_OF[ro] : null
      if (name) sign(c, d, name, k === VENT ? 0 : -1.35, k === VENT ? 1.25 : 2.0, k === VENT ? 0.7 : 0.75)
    }
  }

  const glowMats: THREE.MeshBasicMaterial[] = []

  /* ---------------- assemble the chunks ---------------- */
  const group = new THREE.Group(), chunkMap = new Map<string, THREE.Group>()
  for (const [k, b] of bags) {
    const g = b.build(); if (!g) continue
    const [ix, iz, m] = k.split(','), key = `${ix},${iz}`
    let ch = chunkMap.get(key); if (!ch) { ch = new THREE.Group(); ch.position.set(0, 0, 0); chunkMap.set(key, ch); group.add(ch) }
    const mesh = new THREE.Mesh(g, mats[m as MatKey]); geos.push(g)
    mesh.receiveShadow = m !== 'glow' && m !== 'glass'; mesh.castShadow = m === 'metal' || m === 'paint'
    if (m === 'decal') mesh.renderOrder = 1; if (m === 'glass') mesh.renderOrder = 2
    ch.add(mesh)
  }
  const chunks = [...chunkMap.entries()].map(([k, obj]) => { const [ix, iz] = k.split(',').map(Number); return { obj: obj as THREE.Object3D, x: (ix + 0.5) * CH * CELL, z: (iz + 0.5) * CH * CELL } })

  /* ---------------- doors ---------------- */
  const doorGeo = (() => { // a hinged steel door with a small wired window and a push bar, hinge at local x = 0, width along +x
    const b = new Bag(1.2, 1.2), w = DOOR_W - 0.04
    b.box(w / 2, DOOR_H / 2 - 0.01, 0, w, DOOR_H - 0.03, 0.06, DOORC)
    b.box(w / 2 + 0.25, 1.65, 0, 0.36, 0.42, 0.07, COL.black)
    for (const s of [-1, 1]) { b.box(w - 0.15, 1.02, s * 0.06, 0.04, 0.16, 0.05, COL.dark); b.box(w / 2, 0.12, s * 0.035, w, 0.2, 0.01, COL.dark) }
    return b.build()!
  })()
  const slideGeo = (() => { // a heavy security door: ribbed, hazard band at the foot
    const b = new Bag(1.2, 1.2), w = DOOR_W + 0.15
    b.box(0, DOOR_H / 2, 0, w, DOOR_H, 0.12, C('#59605e'))
    for (let k = 0; k < 5; k++) b.box(-w / 2 + 0.2 + k * (w - 0.4) / 4, DOOR_H / 2, 0, 0.06, DOOR_H - 0.2, 0.16, COL.dark)
    for (let k = 0; k < 8; k++) b.box(-w / 2 + (k + 0.5) * w / 8, 0.18, 0, w / 8, 0.3, 0.14, k % 2 ? COL.black : COL.yellow)
    return b.build()!
  })()
  const exitGeo = (() => { const b = new Bag(1.2, 1.2), w = EXIT_W / 2 + 0.1; b.box(0, 1.4, 0, w, 2.8, 0.2, C('#4d5452')); for (let k = 0; k < 6; k++) b.box(-w / 2 + (k + 0.5) * w / 6, 0.3, 0, w / 6, 0.5, 0.22, k % 2 ? COL.black : COL.yellow); b.box(0, 2.2, 0, w - 0.2, 0.08, 0.24, COL.dark); return b.build()! })()
  geos.push(doorGeo, slideGeo, exitGeo)
  const doors: DoorView[] = [], doorAt = new Map<number, DoorView>()
  for (let e = 0; e < W * H * 2; e++) {
    const k = L.edge[e]; if (k !== DOOR && k !== LOCK && k !== EXIT) continue
    const m = edgeMid(W, e), yaw = m.alongZ ? Math.PI / 2 : 0, reader: THREE.MeshBasicMaterial[] = []
    const root = new THREE.Group(); root.position.set(m.x, 0, m.z); root.rotation.y = yaw; group.add(root)
    let leaf: THREE.Object3D, leaf2: THREE.Object3D | undefined
    if (k === DOOR) { leaf = new THREE.Group(); const me = new THREE.Mesh(doorGeo, mats.metal); me.castShadow = me.receiveShadow = true; leaf.add(me); leaf.position.x = -(DOOR_W - 0.04) / 2; root.add(leaf) }
    else if (k === EXIT) { leaf = new THREE.Mesh(exitGeo, mats.metal); leaf2 = new THREE.Mesh(exitGeo, mats.metal); leaf.position.x = -EXIT_W / 4 - 0.05; leaf2.position.x = EXIT_W / 4 + 0.05; root.add(leaf, leaf2) }
    else { leaf = new THREE.Mesh(slideGeo, mats.metal); (leaf as THREE.Mesh).castShadow = true; root.add(leaf) }
    if (k !== DOOR) for (const s of [-1, 1]) { // a reader or button panel beside it on both sides, its lamp red until it opens
      const pn = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.26, 0.05), mats.metal); pn.position.set(-(k === EXIT ? EXIT_W : DOOR_W) / 2 - 0.28, 1.25, s * (WALL_T / 2 + 0.03)); root.add(pn); geos.push(pn.geometry)
      const lm = new THREE.MeshBasicMaterial({ color: '#ff2b1c' }); reader.push(lm); glowMats.push(lm)
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.03, 0.02), lm); l.position.set(pn.position.x, 1.33, s * (WALL_T / 2 + 0.06)); root.add(l); geos.push(l.geometry)
    }
    const dv: DoorView = { e, kind: k, x: m.x, z: m.z, alongZ: m.alongZ, leaf, leaf2, reader, open: 0 }
    doors.push(dv); doorAt.set(e, dv)
  }
  let exitLight: THREE.PointLight
  { // the lift beyond the blast door: a lit steel box, seen only when it opens
    const e = L.exit.edge, m = edgeMid(W, e), d = L.exit.dir, x = m.x + DX[d] * 1.4, z = m.z + DZ[d] * 1.4, b = new Bag(1.2, 1.2)
    const wx = d === 0 ? 2.6 : EXIT_W + 0.6, wz = d === 0 ? EXIT_W + 0.6 : 2.6
    b.box(x, -0.05, z, wx, 0.1, wz, COL.steel); b.box(x, 2.9, z, wx, 0.1, wz, COL.steel)
    for (const s of [-1, 1]) { if (d === 0) b.box(x, 1.45, z + s * (wz / 2), wx, 2.9, 0.1, COL.steel); else b.box(x + s * (wx / 2), 1.45, z, 0.1, 2.9, wz, COL.steel) }
    if (d === 0) b.box(x + wx / 2, 1.45, z, 0.1, 2.9, wz, COL.steel); else b.box(x, 1.45, z + wz / 2, wx, 2.9, 0.1, COL.steel)
    const g = b.build()!; geos.push(g); group.add(new THREE.Mesh(g, mats.metal))
    const pg = new THREE.PlaneGeometry(1.4, 0.3); pg.rotateX(Math.PI / 2); geos.push(pg)
    const panel = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ color: '#fff7e0' })); panel.position.set(x, 2.84, z); group.add(panel); glowMats.push(panel.material as THREE.MeshBasicMaterial)
    exitLight = new THREE.PointLight('#fff3dc', 0, 9, 2); exitLight.position.set(x, 2.4, z); group.add(exitLight)
    const c = L.exit.cell; map.boxes[c].push(d === 0 ? { x0: m.x, x1: m.x + 3, z0: z - wz / 2 - 0.1, z1: z - wz / 2 + 0.05 } : { x0: x - wx / 2 - 0.1, x1: x - wx / 2 + 0.05, z0: m.z, z1: m.z + 3 })
    map.boxes[c].push(d === 0 ? { x0: m.x, x1: m.x + 3, z0: z + wz / 2 - 0.05, z1: z + wz / 2 + 0.1 } : { x0: x + wx / 2 - 0.05, x1: x + wx / 2 + 0.1, z0: m.z, z1: m.z + 3 })
    map.boxes[c].push(d === 0 ? { x0: m.x + 2.65, x1: m.x + 2.9, z0: z - wz / 2, z1: z + wz / 2 } : { x0: x - wx / 2, x1: x + wx / 2, z0: m.z + 2.65, z1: m.z + 2.9 })
  }

  /* ---------------- items ---------------- */
  const glowSprites: THREE.SpriteMaterial[] = []
  const spark = (() => { const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d')!, gr = g.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, 'rgba(255,250,220,1)'); gr.addColorStop(0.25, 'rgba(255,240,200,.45)'); gr.addColorStop(1, 'rgba(255,240,200,0)'); g.fillStyle = gr; g.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c) })()
  const itemMat = std({ map: T.grime, vertexColors: true, roughness: 0.5, metalness: 0.2, emissive: '#ffffff', emissiveIntensity: 0.06 })
  const itemGeo: Record<string, THREE.BufferGeometry> = {}
  const mk = (f: (b: Bag) => void) => { const b = new Bag(0.3, 0.3); f(b); const g = b.build()!; geos.push(g); return g }
  itemGeo.card1 = mk((b) => { b.box(0, 0.004, 0, 0.086, 0.006, 0.054, C('#3fbf6a')); b.box(0.02, 0.0075, 0, 0.03, 0.002, 0.054, COL.black) })
  itemGeo.card2 = mk((b) => { b.box(0, 0.004, 0, 0.086, 0.006, 0.054, C('#e0a92a')); b.box(0.02, 0.0075, 0, 0.03, 0.002, 0.054, COL.black) })
  itemGeo.card3 = mk((b) => { b.box(0, 0.004, 0, 0.086, 0.006, 0.054, C('#d8352a')); b.box(0.02, 0.0075, 0, 0.03, 0.002, 0.054, COL.black) })
  itemGeo.battery = mk((b) => { M4.compose(V.set(0, 0.028, 0), Q.setFromAxisAngle(ZA, Math.PI / 2), S1.set(0.028, 0.1, 0.028)); b.geo(cyl, M4, C('#2c2c2c')); M4.compose(V.set(0.055, 0.028, 0), Q, S1.set(0.02, 0.012, 0.02)); b.geo(cyl, M4, C('#c8a040')); b.box(-0.02, 0.028, 0, 0.04, 0.058, 0.058, C('#c8a040')); S1.set(1, 1, 1) })
  itemGeo.medkit = mk((b) => { b.box(0, 0.07, 0, 0.34, 0.14, 0.24, C('#e8e4da')); b.box(0, 0.142, 0, 0.16, 0.004, 0.05, COL.cross); b.box(0, 0.142, 0, 0.05, 0.004, 0.16, COL.cross); b.box(0, 0.15, 0, 0.12, 0.02, 0.03, COL.dark) })
  itemGeo.cell = mk((b) => { M4.compose(V.set(0, 0.08, 0), Q.identity(), S1.set(0.045, 0.16, 0.045)); b.geo(cyl, M4, C('#3a4248')); M4.compose(V.set(0, 0.08, 0), Q, S1.set(0.047, 0.08, 0.047)); b.geo(cyl, M4, COL.blue.clone().multiplyScalar(2)); S1.set(1, 1, 1) })
  itemGeo.boost = mk((b) => { // an adrenaline shot: a green-glowing barrel, plunger, needle cap
    Q.setFromAxisAngle(ZA, Math.PI / 2)
    M4.compose(V.set(0, 0.025, 0), Q, S1.set(0.022, 0.12, 0.022)); b.geo(cyl, M4, C('#5dff7a', 2.2))
    M4.compose(V.set(0.075, 0.025, 0), Q, S1.set(0.008, 0.04, 0.008)); b.geo(cyl, M4, COL.dark)
    M4.compose(V.set(-0.08, 0.025, 0), Q, S1.set(0.026, 0.02, 0.026)); b.geo(cyl, M4, COL.dark)
    b.box(-0.1, 0.025, 0, 0.012, 0.06, 0.06, COL.dark); S1.set(1, 1, 1)
  })
  const cardCol = ['', '#3fbf6a', '#e0a92a', '#d8352a']
  const items: ItemView[] = L.items.map((it) => {
    const mesh = new THREE.Mesh(itemGeo[it.kind === 'card' ? `card${it.level}` : it.kind], itemMat); mesh.position.set(it.x, 0, it.z); mesh.rotation.y = it.yaw; mesh.castShadow = it.kind === 'medkit'
    group.add(mesh)
    let glow: THREE.Sprite | undefined
    if (it.kind === 'card' || it.kind === 'boost') { // a coloured haze over the things that matter most, so a sweep of the light (or the dark) shows them
      const sm = new THREE.SpriteMaterial({ map: spark, color: it.kind === 'card' ? cardCol[it.level] : '#5dff7a', transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending, fog: true })
      glow = new THREE.Sprite(sm); glow.position.set(it.x, 0.32, it.z); glow.scale.setScalar(it.kind === 'card' ? 0.9 : 0.5); group.add(glow); glowSprites.push(sm)
    }
    return { it, mesh, taken: false, glow }
  })
  // a soft glint over each item, so a sweep of the light catches it
  const gp = new Float32Array(items.length * 3); items.forEach((v, i) => gp.set([v.it.x, 0.12, v.it.z], i * 3))
  const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.BufferAttribute(gp, 3)); geos.push(gg)
  const glints = new THREE.Points(gg, new THREE.PointsMaterial({ map: spark, size: 0.22, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, color: '#fff4d0' }))
  glints.frustumCulled = false; group.add(glints)

  /* ---------------- lamp fixtures ---------------- */
  const nT = L.lamps.filter((l) => l.kind === 'tube').length, nW = L.lamps.length - nT
  const tubeG = new THREE.BoxGeometry(1.25, 0.05, 0.12), wallG = new THREE.BoxGeometry(0.2, 0.12, 0.1); geos.push(tubeG, wallG)
  const tubes = new THREE.InstancedMesh(tubeG, new THREE.MeshBasicMaterial({ color: '#ffffff' }), Math.max(1, nT)), wallLamps = new THREE.InstancedMesh(wallG, new THREE.MeshBasicMaterial({ color: '#ffffff' }), Math.max(1, nW))
  const lampSlot: number[] = []; let it = 0, iw = 0; const O = new THREE.Object3D(), off = new THREE.Color('#151515')
  for (const l of L.lamps) {
    O.position.set(l.x, l.y, l.z); O.rotation.set(0, l.yaw, 0); O.updateMatrix()
    if (l.kind === 'tube') { tubes.setMatrixAt(it, O.matrix); tubes.setColorAt(it, off); lampSlot.push(it++) }
    else { wallLamps.setMatrixAt(iw, O.matrix); wallLamps.setColorAt(iw, off); lampSlot.push(iw++) }
  }
  // the fixture housings were added after the chunks were assembled: give them their own small mesh
  { const b = new Bag(1, 1); for (const l of L.lamps) if (l.kind === 'tube') b.box(l.x, l.y + 0.035, l.z, 1.4, 0.04, 0.26, COL.dark); const g = b.build(); if (g) { geos.push(g); group.add(new THREE.Mesh(g, mats.metal)) } }
  tubes.frustumCulled = wallLamps.frustumCulled = false
  group.add(tubes, wallLamps)

  return {
    group, chunks, doors, doorAt, items, tubes, wallLamps, lampSlot, glints, exitLight,
    dispose() {
      for (const g of geos) g.dispose()
      cyl.dispose(); cylLo.dispose(); sph.dispose(); spark.dispose()
      for (const m of Object.values(mats)) m.dispose()
      for (const m of glowMats) m.dispose()
      itemMat.dispose(); for (const m of glowSprites) m.dispose(); (tubes.material as THREE.Material).dispose(); (wallLamps.material as THREE.Material).dispose(); tubes.dispose(); wallLamps.dispose(); (glints.material as THREE.Material).dispose()
      group.traverse((o) => { if (o instanceof THREE.Mesh && !geos.includes(o.geometry)) o.geometry.dispose() })
    },
  }
}
