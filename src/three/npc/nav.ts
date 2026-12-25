// Walking routes inside a place: a grid over the place marks what a person can cross (dry, gentle ground, clear of
// buildings, trunks, rocks and flower beds), A* finds the way, and the corners that are not needed are pulled straight.
// Paths and roads are cheaper to walk, so people keep to them like real walkers do. Routes are cached.
type P2 = [number, number]
export interface Circle { x: number; z: number; r: number }

const SQ2 = Math.SQRT2

export class NavGrid {
  readonly x0: number; readonly z0: number; readonly n: number; readonly cell: number
  /** 0 = blocked, else the cost of crossing the cell */
  private cost: Float32Array
  private cache = new Map<string, P2[]>()

  /**
   * `walk(x, z)`: can a person stand here; `bias(x, z)`: cost multiplier (paths below 1); `solids`: circles to keep out of
   * (inflated by `pad`, the body's radius).
   */
  private walk: (x: number, z: number) => boolean; private bias: (x: number, z: number) => number; private solids: Circle[]; private pad: number; private row = 0
  /** the grid fills in a few rows at a time (step), so a place's first visit never stalls a frame; routes wait for `done` */
  done = false

  constructor(cx: number, cz: number, r: number, cell: number, walk: (x: number, z: number) => boolean, bias: (x: number, z: number) => number, solids: Circle[], pad = 0.4, lazy = false) {
    this.cell = cell; this.n = Math.max(4, Math.ceil((2 * r) / cell)); this.x0 = cx - (this.n * cell) / 2; this.z0 = cz - (this.n * cell) / 2
    this.cost = new Float32Array(this.n * this.n); this.walk = walk; this.bias = bias; this.solids = solids; this.pad = pad
    if (!lazy) this.step(Infinity)
  }
  /** fill rows for up to `ms` milliseconds; true once the whole grid is ready */
  step(ms: number): boolean {
    if (this.done) return true
    const n = this.n, c = this.cost, cell = this.cell, t0 = performance.now()
    while (this.row < n) {
      const j = this.row++
      for (let i = 0; i < n; i++) { const x = this.x0 + (i + 0.5) * cell, z = this.z0 + (j + 0.5) * cell; c[j * n + i] = this.walk(x, z) ? this.bias(x, z) : 0 }
      if (performance.now() - t0 > ms) return false
    }
    for (const s of this.solids) { // stamp each circle
      const R = s.r + this.pad, i0 = Math.max(0, Math.floor((s.x - R - this.x0) / cell)), i1 = Math.min(n - 1, Math.floor((s.x + R - this.x0) / cell))
      const j0 = Math.max(0, Math.floor((s.z - R - this.z0) / cell)), j1 = Math.min(n - 1, Math.floor((s.z + R - this.z0) / cell))
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = this.x0 + (i + 0.5) * cell, z = this.z0 + (j + 0.5) * cell; if ((x - s.x) ** 2 + (z - s.z) ** 2 < R * R) c[j * n + i] = 0 }
    }
    this.solids = []; this.done = true; return true
  }

  private idx(x: number, z: number) { const i = Math.floor((x - this.x0) / this.cell), j = Math.floor((z - this.z0) / this.cell); return i < 0 || j < 0 || i >= this.n || j >= this.n ? -1 : j * this.n + i }
  private cx(k: number) { return this.x0 + ((k % this.n) + 0.5) * this.cell }
  private cz(k: number) { return this.z0 + (Math.floor(k / this.n) + 0.5) * this.cell }
  free(x: number, z: number) { const k = this.idx(x, z); return k >= 0 && this.cost[k] > 0 }
  /** the nearest open cell to a point (a seat or a counter often sits inside a blocked cell) */
  private nearestFree(x: number, z: number): number {
    const k0 = this.idx(Math.min(Math.max(x, this.x0 + 0.01), this.x0 + this.n * this.cell - 0.01), Math.min(Math.max(z, this.z0 + 0.01), this.z0 + this.n * this.cell - 0.01))
    if (this.cost[k0] > 0) return k0
    const n = this.n, i0 = k0 % n, j0 = Math.floor(k0 / n)
    for (let r = 1; r < 12; r++) { let best = -1, bd = 1e9
      for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue
        const i = i0 + di, j = j0 + dj; if (i < 0 || j < 0 || i >= n || j >= n) continue
        const k = j * n + i; if (this.cost[k] <= 0) continue
        const d = (this.cx(k) - x) ** 2 + (this.cz(k) - z) ** 2; if (d < bd) { bd = d; best = k }
      }
      if (best >= 0) return best }
    return -1
  }
  /** straight walk possible between two points (samples every third of a cell) */
  clear(ax: number, az: number, bx: number, bz: number) {
    const d = Math.hypot(bx - ax, bz - az), steps = Math.ceil(d / (this.cell / 3))
    for (let s = 1; s < steps; s++) { const t = s / steps; if (!this.free(ax + (bx - ax) * t, az + (bz - az) * t)) return false }
    return true
  }

  /** a walking route from a to b: starts at a, ends at b exactly (the last step may leave the grid's open cells, e.g. onto a seat) */
  route(ax: number, az: number, bx: number, bz: number): P2[] {
    if (!this.done) return [[ax, az], [bx, bz]]
    const key = `${ax.toFixed(1)},${az.toFixed(1)}>${bx.toFixed(1)},${bz.toFixed(1)}`
    const hit = this.cache.get(key); if (hit) return hit
    const out = this.solve(ax, az, bx, bz)
    if (this.cache.size > 400) this.cache.clear()
    this.cache.set(key, out); return out
  }

  private solve(ax: number, az: number, bx: number, bz: number): P2[] {
    const s = this.nearestFree(ax, az), g = this.nearestFree(bx, bz)
    if (s < 0 || g < 0 || this.clear(ax, az, bx, bz)) return [[ax, az], [bx, bz]]
    const n = this.n, N = n * n, gs = new Float32Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), closed = new Uint8Array(N)
    const gx = g % n, gj = Math.floor(g / n), h = (k: number) => { const dx = Math.abs((k % n) - gx), dz = Math.abs(Math.floor(k / n) - gj); return (Math.max(dx, dz) + (SQ2 - 1) * Math.min(dx, dz)) * 0.7 }
    const heap = new MinHeap(); gs[s] = 0; heap.push(s, h(s))
    let found = false
    while (heap.size) {
      const k = heap.pop(); if (closed[k]) continue; closed[k] = 1
      if (k === g) { found = true; break }
      const i = k % n, j = Math.floor(k / n)
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue
        const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue
        const q = jj * n + ii, c = this.cost[q]; if (c <= 0 || closed[q]) continue
        if (di && dj && (this.cost[j * n + ii] <= 0 || this.cost[jj * n + i] <= 0)) continue // no cutting corners past a blocked cell
        const ng = gs[k] + c * (di && dj ? SQ2 : 1)
        if (ng < gs[q]) { gs[q] = ng; from[q] = k; heap.push(q, ng + h(q)) }
      }
    }
    if (!found) return [[ax, az], [bx, bz]]
    const cells: P2[] = []; for (let k = g; k >= 0; k = from[k]) cells.push([this.cx(k), this.cz(k)])
    cells.reverse()
    // string pulling: keep only the corners a straight walk cannot skip
    const pts: P2[] = [[ax, az]]
    let anchor: P2 = [ax, az]
    for (let i = 1; i < cells.length; i++) {
      if (!this.clear(anchor[0], anchor[1], cells[i][0], cells[i][1])) { pts.push(cells[i - 1]); anchor = cells[i - 1] }
    }
    if (!this.clear(anchor[0], anchor[1], bx, bz) && cells.length) { const last = cells[cells.length - 1]; if (last[0] !== anchor[0] || last[1] !== anchor[1]) pts.push(last) }
    pts.push([bx, bz])
    return pts
  }
}

/** length of a polyline */
export const polyLen = (p: P2[]) => { let L = 0; for (let i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return L }
/** the point s metres along a polyline, and the heading there */
export function onPoly(p: P2[], s: number, out = { x: 0, z: 0, yaw: 0 }) {
  for (let i = 1; i < p.length; i++) {
    const [x0, z0] = p[i - 1], [x1, z1] = p[i], l = Math.hypot(x1 - x0, z1 - z0)
    if (s <= l || i === p.length - 1) { const t = l > 1e-6 ? Math.min(1, Math.max(0, s / l)) : 1; out.x = x0 + (x1 - x0) * t; out.z = z0 + (z1 - z0) * t; out.yaw = l > 1e-6 ? Math.atan2(x1 - x0, z1 - z0) : out.yaw; return out }
    s -= l
  }
  out.x = p[0][0]; out.z = p[0][1]; return out
}

class MinHeap {
  private k: number[] = []; private v: number[] = []
  get size() { return this.k.length }
  push(key: number, val: number) {
    const K = this.k, V = this.v; let i = K.length; K.push(key); V.push(val)
    while (i > 0) { const p = (i - 1) >> 1; if (V[p] <= val) break; K[i] = K[p]; V[i] = V[p]; i = p }
    K[i] = key; V[i] = val
  }
  pop() {
    const K = this.k, V = this.v, top = K[0], lk = K.pop()!, lv = V.pop()!, n = K.length
    if (n) { let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i, mv = lv; if (l < n && V[l] < mv) { m = l; mv = V[l] } if (r < n && V[r] < mv) { m = r; mv = V[r] } if (m === i) break; K[i] = K[m]; V[i] = V[m]; i = m } K[i] = lk; V[i] = lv }
    return top
  }
}
