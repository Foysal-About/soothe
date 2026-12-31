// The facility at run time: which doors are open, unlocked or sealed, sight lines through the grid, path fields for the
// creatures and the player's collision. Pure (no three.js): the AI tests drive it headless.
import { CELL, DOOR, DOOR_W, EXIT, EXIT_W, LOCK, OPEN, SAFE, VENT, VENT_W, WALL_T, cellsOf, cx, cz, edgeMid, edgeOf, nbOf, type Layout } from './gen'

export type Who = 'player' | 'stalker' | 'watcher' | 'crawler' | 'sound'
const WHO: Who[] = ['player', 'stalker', 'watcher', 'crawler', 'sound']
export interface Box { x0: number; z0: number; x1: number; z1: number }
type P = { x: number; z: number }

export class MazeMap {
  readonly L: Layout; readonly W: number; readonly H: number; readonly N: number
  /** 0 shut .. 1 open, per edge with a door (doors, security doors, the safe room's door, the exit) */
  readonly open: Float32Array
  readonly unlocked: Uint8Array
  /** a safe room's door is sealed (creatures cannot pass it) */
  readonly sealed: Uint8Array
  /** solid furniture per cell: lockers, generators, benches */
  readonly boxes: Box[][]
  private ver = 0
  private cache = new Map<number, { v: number; f: Int16Array }>()

  constructor(L: Layout) {
    this.L = L; this.W = L.W; this.H = L.H; this.N = L.W * L.H
    this.open = new Float32Array(this.N * 2); this.unlocked = new Uint8Array(this.N * 2); this.sealed = new Uint8Array(this.N * 2)
    this.boxes = Array.from({ length: this.N }, () => [])
  }

  cellAt(x: number, z: number) {
    const i = Math.floor(x / CELL), j = Math.floor(z / CELL)
    return i < 0 || j < 0 || i >= this.W || j >= this.H ? -1 : j * this.W + i
  }
  center(c: number): P { return { x: cx(this.L, c), z: cz(this.L, c) } }
  edgeBetween(a: number, b: number) { for (let d = 0; d < 4; d++) if (nbOf(this.W, this.H, a, d) === b) return edgeOf(this.W, this.H, a, d); return -1 }
  kind(e: number) { return this.L.edge[e] }
  /** a door's state changed: path fields that depend on it are stale */
  setOpen(e: number, v: number) { const was = this.open[e] > 0.5; this.open[e] = v; if (was !== v > 0.5) this.ver++ }
  setUnlocked(e: number) { if (!this.unlocked[e]) { this.unlocked[e] = 1; this.ver++ } }
  setSealed(e: number, on: boolean) { if (!!this.sealed[e] !== on) { this.sealed[e] = on ? 1 : 0; this.ver++ } }

  /** can `who` move across edge e (doors: creatures that open doors count a shut one as passable) */
  passable(e: number, who: Who, crouch = false): boolean {
    switch (this.L.edge[e]) {
      case OPEN: return true
      case DOOR: return who === 'crawler' || who === 'player' ? this.open[e] > 0.5 : true
      case LOCK: return who === 'sound' || (this.unlocked[e] === 1 && this.open[e] > 0.5)
      case SAFE: return who === 'sound' || (!this.sealed[e] && (who === 'stalker' || who === 'watcher' || this.open[e] > 0.5))
      case VENT: return who === 'crawler' || who === 'sound' || (who === 'player' && crouch)
      default: return false
    }
  }
  /** light and sight pass this edge (a door only while open) */
  transparent(e: number) {
    const k = this.L.edge[e]
    return k === OPEN || ((k === DOOR || k === LOCK || k === SAFE || k === EXIT) && this.open[e] > 0.5)
  }
  /** the clear half-width of an edge that sight can pass (a doorway is narrower than an open wall) */
  private gap(e: number) { const k = this.L.edge[e]; return k === OPEN ? CELL / 2 : k === EXIT ? EXIT_W / 2 : DOOR_W / 2 }

  /** a straight sight line from a to b stays inside the facility and through open edges (and through a doorway, not its frame) */
  los(ax: number, az: number, bx: number, bz: number): boolean {
    const W = this.W, H = this.H
    let i = Math.floor(ax / CELL), j = Math.floor(az / CELL)
    const ti = Math.floor(bx / CELL), tj = Math.floor(bz / CELL), dx = bx - ax, dz = bz - az
    if (i < 0 || j < 0 || i >= W || j >= H) return false
    const sx = Math.sign(dx), sz = Math.sign(dz)
    let tx = dx ? ((sx > 0 ? (i + 1) * CELL : i * CELL) - ax) / dx : Infinity, tz = dz ? ((sz > 0 ? (j + 1) * CELL : j * CELL) - az) / dz : Infinity
    const ddx = dx ? CELL / Math.abs(dx) : Infinity, ddz = dz ? CELL / Math.abs(dz) : Infinity
    for (let n = 0; n < 256; n++) {
      if (i === ti && j === tj) return true
      if (tx < tz) {
        if (tx > 1) return true
        const ni = i + sx; if (ni < 0 || ni >= W) return false
        const e = sx > 0 ? (j * W + i) * 2 : (j * W + ni) * 2
        if (!this.transparent(e)) return false
        const zc = az + dz * tx, m = (j + 0.5) * CELL; if (Math.abs(zc - m) > this.gap(e)) return false
        i = ni; tx += ddx
      } else {
        if (tz > 1) return true
        const nj = j + sz; if (nj < 0 || nj >= H) return false
        const e = sz > 0 ? (j * W + i) * 2 + 1 : (nj * W + i) * 2 + 1
        if (!this.transparent(e)) return false
        const xc = ax + dx * tz, m = (i + 0.5) * CELL; if (Math.abs(xc - m) > this.gap(e)) return false
        j = nj; tz += ddz
      }
    }
    return false
  }
  /** a body of half-width r fits along the line (its centre line and both sides see through) */
  clear(ax: number, az: number, bx: number, bz: number, r: number) {
    const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1, nx = (-dz / l) * r, nz = (dx / l) * r
    return this.los(ax, az, bx, bz) && this.los(ax + nx, az + nz, bx + nx, bz + nz) && this.los(ax - nx, az - nz, bx - nx, bz - nz)
  }

  /** steps from every cell to `target` for `who` (-1: no way). Cached until a door changes */
  flow(target: number, who: Who): Int16Array {
    const key = target * 8 + WHO.indexOf(who), hit = this.cache.get(key)
    if (hit && hit.v === this.ver) return hit.f
    if (this.cache.size > 64) this.cache.clear()
    const f = new Int16Array(this.N).fill(-1), q = new Int32Array(this.N); let qh = 0, qt = 0
    if (target >= 0) { f[target] = 0; q[qt++] = target }
    while (qh < qt) {
      const c = q[qh++]
      for (let d = 0; d < 4; d++) {
        const n = nbOf(this.W, this.H, c, d); if (n < 0 || f[n] >= 0) continue
        if (!this.passable(edgeOf(this.W, this.H, c, d), who, true)) continue
        f[n] = f[c] + 1; q[qt++] = n
      }
    }
    this.cache.set(key, { v: this.ver, f })
    return f
  }
  /** the neighbour one step closer along a field, or -1 */
  next(c: number, f: Int16Array, who: Who): number {
    let best = -1, bv = f[c]
    for (let d = 0; d < 4; d++) {
      const n = nbOf(this.W, this.H, c, d); if (n < 0 || f[n] < 0 || f[n] >= bv) continue
      if (!this.passable(edgeOf(this.W, this.H, c, d), who, true)) continue
      best = n; bv = f[n]
    }
    return best
  }

  /** the walls (and doors, by their state) round edge e as boxes */
  private edgeBoxes(e: number, crouch: boolean, out: Box[]) {
    const k = this.L.edge[e]; if (k === OPEN) return
    const m = edgeMid(this.W, e), h = WALL_T / 2, half = CELL / 2 + h
    const gap = k === DOOR || k === LOCK || k === SAFE ? (this.open[e] > 0.85 ? DOOR_W : 0) : k === VENT ? (crouch ? VENT_W : 0) : k === EXIT ? (this.open[e] > 0.85 ? EXIT_W : 0) : 0
    const seg = (a: number, b: number) => out.push(m.alongZ ? { x0: m.x - h, x1: m.x + h, z0: m.z + a, z1: m.z + b } : { x0: m.x + a, x1: m.x + b, z0: m.z - h, z1: m.z + h })
    if (!gap) seg(-half, half); else { seg(-half, -gap / 2); seg(gap / 2, half) }
    if (k === VENT) { // the duct's sides reach a little into each cell, so the crawl is a short tunnel
      const d = 0.55, w = VENT_W / 2 + 0.06
      for (const s of [-1, 1]) out.push(m.alongZ ? { x0: m.x - d, x1: m.x + d, z0: m.z + s * w - 0.04, z1: m.z + s * w + 0.04 } : { x0: m.x + s * w - 0.04, x1: m.x + s * w + 0.04, z0: m.z - d, z1: m.z + d })
    }
  }
  private tmp: Box[] = []
  /** the boxes near a point (walls by door state, the outer border, furniture) */
  near(x: number, z: number, crouch: boolean): Box[] {
    const out = this.tmp; out.length = 0
    const i0 = Math.floor(x / CELL), j0 = Math.floor(z / CELL), W = this.W, H = this.H, h = WALL_T / 2
    for (let j = j0 - 1; j <= j0 + 1; j++) for (let i = i0 - 1; i <= i0 + 1; i++) {
      if (i < 0 || j < 0 || i >= W || j >= H) continue
      const c = j * W + i
      this.edgeBoxes(c * 2, crouch, out); this.edgeBoxes(c * 2 + 1, crouch, out)
      if (i === 0) out.push({ x0: -h, x1: h, z0: j * CELL - h, z1: (j + 1) * CELL + h })
      if (j === 0) out.push({ x0: i * CELL - h, x1: (i + 1) * CELL + h, z0: -h, z1: h })
      for (const b of this.boxes[c]) out.push(b)
    }
    return out
  }
  /** push a circle of radius r out of every wall, door and piece of furniture near it */
  collide(p: P, r: number, crouch: boolean) {
    for (let pass = 0; pass < 2; pass++) {
      for (const b of this.near(p.x, p.z, crouch)) {
        const qx = Math.max(b.x0, Math.min(b.x1, p.x)), qz = Math.max(b.z0, Math.min(b.z1, p.z)), dx = p.x - qx, dz = p.z - qz, d2 = dx * dx + dz * dz
        if (d2 >= r * r) continue
        if (d2 > 1e-10) { const d = Math.sqrt(d2), k = (r - d) / d; p.x += dx * k; p.z += dz * k; continue }
        // the centre is inside the box: out along the shallowest side
        const l = p.x - b.x0, rr = b.x1 - p.x, t = p.z - b.z0, bo = b.z1 - p.z, m = Math.min(l, rr, t, bo)
        if (m === l) p.x = b.x0 - r; else if (m === rr) p.x = b.x1 + r; else if (m === t) p.z = b.z0 - r; else p.z = b.z1 + r
      }
    }
  }
  /** the two cells either side of an edge */
  cells(e: number) { return cellsOf(this.W, this.H, e) }
}
