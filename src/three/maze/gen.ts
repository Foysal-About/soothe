// Silent Maze: the labyrinth, generated from a seed. Pure (no three.js), so it is unit-tested (gen.test.ts).
//
// A W×H grid of square cells with thin walls on their edges. A few small rooms are merged cells; everything else is
// corridor, carved by a recursive backtracker that prefers to keep going straight (long corridors, sharp turns, real dead
// ends), then braided: some dead ends are opened and a few walls knocked through, so there are loops and more than one
// way round. Security doors split the maze into four zones by distance from the start: every edge between two zones is a
// locked door, so access item 1 opens zone 1 and so on, and the exit is in the last zone. `need` (the item level a cell
// needs) is computed from the final graph, never assumed, and every item is placed by it, so a maze is always solvable.

export const CELL = 3.6, WALL_T = 0.24, CEIL = 3.2
/** clear widths: a doorway, a vent duct, the exit's blast door */
export const DOOR_W = 1.6, VENT_W = 0.95, EXIT_W = 2.6, DOOR_H = 2.3, VENT_H = 0.9

/** edge kinds. Edge ids: cell*2 is the cell's east edge (+x), cell*2+1 its south edge (+z). (5 was the old safe-room door) */
export const WALL = 0, OPEN = 1, DOOR = 2, LOCK = 3, VENT = 4, EXIT = 6
/** directions: 0 east +x, 1 south +z, 2 west -x, 3 north -z */
export const DX = [1, 0, -1, 0], DZ = [0, 1, 0, -1]

export type RoomKind = 'start' | 'lab' | 'office' | 'storage' | 'cells' | 'server' | 'medbay' | 'ward' | 'hall' | 'cave'
export interface Room { id: number; x: number; y: number; w: number; h: number; kind: RoomKind; need: number; cells: number[] }
export type ItemKind = 'card' | 'battery' | 'medkit' | 'cell' | 'boost'
export interface Item { id: number; kind: ItemKind; level: number; cell: number; x: number; z: number; yaw: number }
export type LampKind = 'tube' | 'red' | 'amber' | 'green'
export interface Lamp { cell: number; x: number; y: number; z: number; yaw: number; kind: LampKind; sector: number }

export interface Layout {
  W: number; H: number; seed: number
  edge: Uint8Array; lock: Uint8Array
  room: Int16Array; rooms: Room[]
  /** the access level a cell needs (0..3): its zone */
  need: Uint8Array
  /** steps from the start with every door open (rooms count as one step) */
  dist: Int16Array
  start: number; startYaw: number
  exit: { cell: number; dir: number; edge: number }
  items: Item[]
  lamps: Lamp[]
  vents: number[]
}

export interface GenOpts {
  W: number; H: number; seed: number
  /** 0..1: how many dead ends are opened into loops */
  braid: number
  /** rooms per cell (about 1/30) */
  roomK?: number
  /** vents per cell (0 = none) */
  ventK?: number
  /** pickups for a 17×15 maze (scaled by size) */
  items?: { battery: number; medkit: number; cell: number; boost: number }
  /** security doors kept per zone boundary (extras are walled up when that keeps everything reachable) */
  maxLocks?: number
  kinds?: RoomKind[]
  /** ceiling tube density (1 = a tube in about half the corridor cells) */
  lampK?: number
}

/** mulberry32: small, fast, good enough for layouts */
export function rng(seed: number) {
  let a = seed >>> 0 || 1
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

export const cx = (L: { W: number }, c: number) => ((c % L.W) + 0.5) * CELL
export const cz = (L: { W: number }, c: number) => (Math.floor(c / L.W) + 0.5) * CELL
/** the edge id on side d of cell c, or -1 off the west/north border (the east/south border edges exist and stay walls, except the exit) */
export function edgeOf(W: number, _H: number, c: number, d: number): number {
  if (d === 0) return c * 2
  if (d === 1) return c * 2 + 1
  if (d === 2) return c % W > 0 ? (c - 1) * 2 : -1
  return c >= W ? (c - W) * 2 + 1 : -1
}
/** the cell across side d of c, or -1 outside */
export function nbOf(W: number, H: number, c: number, d: number): number {
  const x = c % W, y = (c / W) | 0
  if (d === 0) return x < W - 1 ? c + 1 : -1
  if (d === 1) return y < H - 1 ? c + W : -1
  if (d === 2) return x > 0 ? c - 1 : -1
  return y > 0 ? c - W : -1
}
/** the two cells of an edge (the second is -1 for a border edge) */
export function cellsOf(W: number, H: number, e: number): [number, number] {
  const c = e >> 1, x = c % W, y = (c / W) | 0
  return e & 1 ? [c, y < H - 1 ? c + W : -1] : [c, x < W - 1 ? c + 1 : -1]
}
/** world centre of an edge and whether it runs along z (an east edge) */
export function edgeMid(W: number, e: number): { x: number; z: number; alongZ: boolean } {
  const c = e >> 1, x = c % W, y = (c / W) | 0
  return e & 1 ? { x: (x + 0.5) * CELL, z: (y + 1) * CELL, alongZ: false } : { x: (x + 1) * CELL, z: (y + 0.5) * CELL, alongZ: true }
}

/** cells reachable from the start holding access level `card` (doors of a higher level stay shut; vents count, the player can crawl) */
export function reach(L: Pick<Layout, 'W' | 'H' | 'edge' | 'lock' | 'start'>, card: number): Uint8Array {
  const { W, H } = L, seen = new Uint8Array(W * H), q = [L.start]; seen[L.start] = 1
  while (q.length) {
    const c = q.pop()!
    for (let d = 0; d < 4; d++) {
      const n = nbOf(W, H, c, d); if (n < 0 || seen[n]) continue
      const e = edgeOf(W, H, c, d), k = L.edge[e]
      if (k === WALL || k === EXIT || (k === LOCK && L.lock[e] > card)) continue
      seen[n] = 1; q.push(n)
    }
  }
  return seen
}
/** the access level each cell needs (4 = unreachable even with every item) */
export function needOf(L: Pick<Layout, 'W' | 'H' | 'edge' | 'lock' | 'start'>): Uint8Array {
  const need = new Uint8Array(L.W * L.H).fill(4)
  for (let k = 3; k >= 0; k--) { const r = reach(L, k); for (let c = 0; c < need.length; c++) if (r[c]) need[c] = k }
  return need
}

const ROOM_KINDS: RoomKind[] = ['lab', 'office', 'storage', 'cells', 'server', 'medbay']

export function generate(o: GenOpts): Layout {
  const { W, H } = o, N = W * H, R = rng(o.seed), ri = (n: number) => Math.floor(R() * n)
  const shuffle = <T>(a: T[]) => { for (let i = a.length - 1; i > 0; i--) { const j = ri(i + 1); [a[i], a[j]] = [a[j], a[i]] } return a }
  const edge = new Uint8Array(N * 2), lock = new Uint8Array(N * 2), room = new Int16Array(N).fill(-1)
  const rooms: Room[] = []
  const nb = (c: number, d: number) => nbOf(W, H, c, d), eo = (c: number, d: number) => edgeOf(W, H, c, d)

  // 1. rooms: 2..3 by 2 cells, a cell of corridor kept round each, never on the outer ring
  const want = Math.max(1, Math.round(N * (o.roomK ?? 1 / 30)))
  for (let tries = 0; tries < 600 && rooms.length < want; tries++) {
    let w = 2 + ri(2), h = 2; if (R() < 0.5) [w, h] = [h, w]
    if (w > W - 4 || h > H - 4) continue
    const x = 1 + ri(W - w - 1), y = 1 + ri(H - h - 1)
    let ok = true
    for (let j = y - 1; ok && j <= y + h; j++) for (let i = x - 1; i <= x + w; i++) if (i >= 0 && j >= 0 && i < W && j < H && room[j * W + i] >= 0) { ok = false; break }
    if (!ok) continue
    const id = rooms.length, cells: number[] = []
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) { const c = j * W + i; room[c] = id; cells.push(c) }
    for (const c of cells) for (const d of [0, 1]) { const n = nb(c, d); if (n >= 0 && room[n] === id) edge[eo(c, d)] = OPEN }
    rooms.push({ id, x, y, w, h, kind: 'lab', need: 0, cells })
  }
  if (!rooms.length) { // a cramped grid: at least the start room
    const cells = [W + 1, W + 2, 2 * W + 1, 2 * W + 2]; for (const c of cells) room[c] = 0
    edge[eo(W + 1, 0)] = edge[eo(W + 1, 1)] = edge[eo(W + 2, 1)] = edge[eo(2 * W + 1, 0)] = OPEN
    rooms.push({ id: 0, x: 1, y: 1, w: 2, h: 2, kind: 'lab', need: 0, cells })
  }

  // 2. corridors: a recursive backtracker over the corridor cells that keeps its heading more often than not, so the
  //    maze is long winding halls with side branches and dead ends rather than a thicket of short stubs
  const par = new Int32Array(N); for (let i = 0; i < N; i++) par[i] = i
  const find = (a: number): number => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a] } return a }
  const join = (a: number, b: number) => { par[find(a)] = find(b) }
  for (const r of rooms) for (const c of r.cells) join(c, r.cells[0])
  {
    const seen = new Uint8Array(N), heading = new Int8Array(N).fill(-1)
    for (const s of shuffle([...Array(N).keys()])) {
      if (room[s] >= 0 || seen[s]) continue
      const stack = [s]; seen[s] = 1
      while (stack.length) {
        const c = stack[stack.length - 1]
        const opts = [0, 1, 2, 3].filter((d) => { const n = nb(c, d); return n >= 0 && room[n] < 0 && !seen[n] })
        if (!opts.length) { stack.pop(); continue }
        const d = heading[c] >= 0 && opts.includes(heading[c]) && R() < 0.62 ? heading[c] : opts[ri(opts.length)], n = nb(c, d)
        edge[eo(c, d)] = OPEN; join(c, n); seen[n] = 1; heading[n] = d; stack.push(n)
      }
    }
  }
  // join what the backtracker left apart (rooms split the grid), rooms last: a room gets one door, a few get a second
  const all: number[] = []
  for (let c = 0; c < N; c++) for (const d of [0, 1]) { const n = nb(c, d); if (n >= 0 && edge[eo(c, d)] === WALL) all.push(eo(c, d)) }
  const isRoomEdge = (e: number) => { const [a, b] = cellsOf(W, H, e); return room[a] !== room[b] && (room[a] >= 0 || room[b] >= 0) }
  const order = shuffle(all.slice()), rd = new Uint8Array(rooms.length)
  for (const e of [...order.filter((q) => !isRoomEdge(q)), ...order.filter(isRoomEdge)]) {
    const [a, b] = cellsOf(W, H, e), fa = find(a), fb = find(b)
    if (fa === fb) continue
    par[fa] = fb; edge[e] = isRoomEdge(e) ? DOOR : OPEN
    for (const c of [a, b]) if (room[c] >= 0) rd[room[c]]++
  }
  for (const e of order) { // a second door into some rooms, so not every room is a trap
    const [a, b] = cellsOf(W, H, e), r = room[a] >= 0 ? room[a] : room[b]
    if (edge[e] === WALL && isRoomEdge(e) && room[a] * room[b] <= 0 && rd[r] === 1 && R() < 0.4) { edge[e] = R() < 0.5 ? DOOR : OPEN; rd[r]++ }
  }
  const deg = (c: number) => { let n = 0; for (let d = 0; d < 4; d++) { const e = eo(c, d); if (e >= 0 && nb(c, d) >= 0 && edge[e] !== WALL) n++ } return n }

  // 3. braid: open some dead ends into a neighbouring corridor and knock a few walls through, so routes loop
  for (const c of shuffle([...Array(N).keys()])) {
    if (room[c] >= 0 || deg(c) !== 1 || R() > o.braid) continue
    const opts = [0, 1, 2, 3].filter((d) => { const n = nb(c, d), e = eo(c, d); return n >= 0 && e >= 0 && edge[e] === WALL && room[n] < 0 })
    if (!opts.length) continue
    opts.sort((p, q) => deg(nb(c, p)) - deg(nb(c, q))) // prefer joining another dead end
    edge[eo(c, opts[0])] = OPEN
  }
  for (let k = Math.round(N * 0.025 * (0.5 + o.braid)); k > 0; k--) {
    const e = all[ri(all.length)], [a, b] = cellsOf(W, H, e)
    if (edge[e] === WALL && room[a] < 0 && room[b] < 0) edge[e] = OPEN
  }

  // 4. the start: the room nearest the top-left corner
  const startRoom = rooms.reduce((m, r) => (r.x + r.y < m.x + m.y ? r : m), rooms[0])
  startRoom.kind = 'start'
  const start = startRoom.cells[0]
  const L = { W, H, edge, lock, start }

  // 5. zones: breadth-first distance with every room one step, then three thresholds at cell-count quantiles
  const dist = new Int16Array(N).fill(-1)
  {
    const q: number[] = []
    const visit = (c: number, d: number) => { if (dist[c] >= 0) return; if (room[c] >= 0) for (const rc of rooms[room[c]].cells) { dist[rc] = d; q.push(rc) } else { dist[c] = d; q.push(c) } }
    visit(start, 0)
    for (let i = 0; i < q.length; i++) { const c = q[i]; for (let d = 0; d < 4; d++) { const n = nb(c, d), e = eo(c, d); if (n >= 0 && e >= 0 && edge[e] !== WALL) visit(n, dist[c] + 1) } }
  }
  const sorted = [...dist].sort((a, b) => a - b), th: number[] = []
  for (const qk of [0.24, 0.5, 0.75]) th.push(Math.max(sorted[Math.floor(qk * N)], (th[th.length - 1] ?? 0) + 1))
  const zone = (c: number) => (dist[c] >= th[0] ? 1 : 0) + (dist[c] >= th[1] ? 1 : 0) + (dist[c] >= th[2] ? 1 : 0)
  const crossing: number[][] = [[], [], [], []]
  for (let e = 0; e < N * 2; e++) {
    if (edge[e] === WALL) continue
    const [a, b] = cellsOf(W, H, e); if (b < 0) continue
    const za = zone(a), zb = zone(b); if (za === zb) continue
    edge[e] = LOCK; lock[e] = Math.max(za, zb); crossing[lock[e]].push(e)
  }
  // fewer, better-placed checkpoints: wall up extra security doors while everything stays reachable and every zone keeps its level
  const connected = () => reach(L, 3).every((v) => v === 1)
  let need = needOf(L)
  for (let lv = 1; lv <= 3; lv++) {
    for (const e of shuffle(crossing[lv].slice()).slice(o.maxLocks ?? 2)) {
      edge[e] = WALL
      const n2 = needOf(L)
      if (!connected() || n2.some((v, i) => v !== need[i])) edge[e] = LOCK; else need = n2
    }
  }
  for (const r of rooms) r.need = need[r.cells[0]]
  const pool = o.kinds ?? ROOM_KINDS
  for (const r of rooms) if (r !== startRoom) r.kind = pool[ri(pool.length)]

  // 6. vents: crawl-through ducts between cells of one zone that are far apart by the corridors (a shortcut, and the crawler's way in)
  const vents: number[] = []
  if ((o.ventK ?? 0) > 0) {
    const stepsBetween = (a: number, b: number) => {
      const dd = new Int16Array(N).fill(-1), q = [a]; dd[a] = 0
      for (let i = 0; i < q.length; i++) { const c = q[i]; if (c === b) return dd[c]; for (let d = 0; d < 4; d++) { const n = nb(c, d), e = eo(c, d); if (n >= 0 && e >= 0 && dd[n] < 0 && edge[e] !== WALL) { dd[n] = dd[c] + 1; q.push(n) } } }
      return 999
    }
    const wantV = Math.round(N * (o.ventK ?? 0))
    for (const e of shuffle(all.slice())) {
      if (vents.length >= wantV) break
      if (edge[e] !== WALL) continue
      const [a, b] = cellsOf(W, H, e)
      if (need[a] !== need[b] || room[a] === startRoom.id || room[b] === startRoom.id) continue
      if (stepsBetween(a, b) < 7) continue
      edge[e] = VENT; vents.push(e)
    }
  }

  // 7. the exit: a blast door in the east or south outer wall of the last zone, as far from the start as it can be
  const busy = new Set<number>([start]), usedSide = new Set<number>()
  let exitCell = -1, exitDir = 0
  for (let c = 0; c < N; c++) {
    const x = c % W, y = (c / W) | 0
    const sides = [x === W - 1 ? 0 : -1, y === H - 1 ? 1 : -1].filter((d) => d >= 0)
    if (!sides.length) continue
    const better = exitCell < 0 || need[c] > need[exitCell] || (need[c] === need[exitCell] && dist[c] > dist[exitCell])
    if (better) { exitCell = c; exitDir = sides[0] }
  }
  const exitEdge = eo(exitCell, exitDir); edge[exitEdge] = EXIT; busy.add(exitCell); usedSide.add(exitCell * 4 + exitDir)

  // 8. pickups: access items deep in the zone before the one they open, supplies spread over the zones, favouring dead ends (exploring pays)
  const wallSides = (c: number) => [0, 1, 2, 3].filter((d) => { const e = eo(c, d); return (e < 0 || edge[e] === WALL || nb(c, d) < 0) && !usedSide.has(c * 4 + d) })
  const I = rng(o.seed ^ 0x5bd1e995), ii = (n: number) => Math.floor(I() * n)
  const items: Item[] = [], scale = N / 255
  const place = (kind: ItemKind, c: number, level = 0) => {
    const ds = wallSides(c), d = ds.length ? ds[ii(ds.length)] : ii(4), side = (I() - 0.5) * 1.6
    const sx = DX[d] * (CELL / 2 - 0.5) + DZ[d] * side, sz = DZ[d] * (CELL / 2 - 0.5) - DX[d] * side
    usedSide.add(c * 4 + d); busy.add(c)
    items.push({ id: items.length, kind, level, cell: c, x: cx(L, c) + sx, z: cz(L, c) + sz, yaw: I() * Math.PI * 2 })
  }
  const weight = (c: number) => (deg(c) === 1 ? 4 : room[c] >= 0 ? 2.2 : 1) * (busy.has(c) ? 0 : 1)
  const pickCell = (ok: (c: number) => boolean) => {
    let tot = 0; const cand: number[] = []
    for (let c = 0; c < N; c++) if (ok(c) && weight(c) > 0 && room[c] !== startRoom.id) { cand.push(c); tot += weight(c) }
    let x = I() * tot
    for (const c of cand) { x -= weight(c); if (x <= 0) return c }
    return cand[cand.length - 1] ?? -1
  }
  for (let lv = 1; lv <= 3; lv++) { // item lv lies in zone lv-1, among its deepest cells (dead ends first)
    const cand = [...Array(N).keys()].filter((c) => need[c] === lv - 1 && !busy.has(c) && room[c] !== startRoom.id).sort((a, b) => dist[b] + (deg(b) === 1 ? 3 : 0) - dist[a] - (deg(a) === 1 ? 3 : 0))
    const c = cand[ii(Math.min(4, cand.length))] ?? [...Array(N).keys()].find((q) => need[q] < lv && !busy.has(q))!
    place('card', c, lv)
  }
  const cnt = o.items ?? { battery: 5, medkit: 3, cell: 4, boost: 3 }
  for (const [kind, n] of [['battery', cnt.battery], ['medkit', cnt.medkit], ['cell', cnt.cell], ['boost', cnt.boost]] as [ItemKind, number][]) {
    const k = Math.max(1, Math.round(n * scale))
    for (let i = 0; i < k; i++) { const s = i % 4, c = pickCell((q) => need[q] === s), c2 = c >= 0 ? c : pickCell(() => true); if (c2 >= 0) place(kind, c2) }
  }

  // 9. lamps: ceiling tubes (which work is up to the map), sparse red emergency lamps, amber over the security doors and the exit
  const lamps: Lamp[] = []
  for (let c = 0; c < N; c++) {
    const inRoom = room[c] >= 0
    if (R() < (inRoom ? 0.7 : deg(c) >= 3 ? 0.6 : 0.38) * (o.lampK ?? 1)) lamps.push({ cell: c, x: cx(L, c), y: CEIL - 0.06, z: cz(L, c), yaw: 0, kind: 'tube', sector: need[c] })
    if (R() < 0.2) { const ds = wallSides(c); if (ds.length) { const d = ds[ri(ds.length)]; lamps.push({ cell: c, x: cx(L, c) + DX[d] * (CELL / 2 - 0.06), y: 2.55, z: cz(L, c) + DZ[d] * (CELL / 2 - 0.06), yaw: Math.atan2(-DX[d], -DZ[d]), kind: 'red', sector: need[c] }) } }
  }
  for (let e = 0; e < N * 2; e++) {
    const k = edge[e]; if (k !== LOCK && k !== EXIT) continue
    const [a, b] = cellsOf(W, H, e), m = edgeMid(W, e)
    for (const c of [a, b]) {
      if (c < 0) continue
      const ox = m.alongZ ? (cx(L, c) < m.x ? -0.16 : 0.16) : 0, oz = m.alongZ ? 0 : (cz(L, c) < m.z ? -0.16 : 0.16)
      lamps.push({ cell: c, x: m.x + ox, y: DOOR_H + 0.42, z: m.z + oz, yaw: Math.atan2(ox, oz), kind: k === EXIT ? 'green' : 'amber', sector: need[c] })
    }
  }

  // the start: face the way out of the room
  let startYaw = 0
  for (const c of startRoom.cells) for (let d = 0; d < 4; d++) { const n = nb(c, d), e = eo(c, d); if (n >= 0 && e >= 0 && room[n] !== startRoom.id && edge[e] !== WALL) startYaw = Math.atan2(DX[d], DZ[d]) }
  return { W, H, seed: o.seed, edge, lock, room, rooms, need: needOf(L), dist, start, startYaw, exit: { cell: exitCell, dir: exitDir, edge: exitEdge }, items, lamps, vents }
}
