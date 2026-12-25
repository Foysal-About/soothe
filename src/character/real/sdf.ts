// Signed distance modelling for the Red characters: anatomy is described as soft primitives (ellipsoids, round cones,
// rounded boxes) blended into each other, then turned into a mesh by surface nets. Pure maths, no three.js scene objects,
// so it is unit-tested and runs once per body build.

export type V3 = [number, number, number]

export interface Prim {
  /** 0 ellipsoid, 1 round cone, 2 rounded box */
  t: 0 | 1 | 2
  /** smooth subtraction instead of union (eye sockets, the mouth line, nostrils) */
  sub: boolean
  /** blend radius with what came before it in its node */
  k: number
  /** the bone this flesh belongs to (skin weights start here) */
  bone: string
  // ellipsoid and box: centre, inverse rotation (row-major 3x3), radii or half extents, box rounding
  cx: number; cy: number; cz: number; m: number[]; rx: number; ry: number; rz: number; rr: number
  // round cone: a to b, radius ra at a and rb at b
  ax: number; ay: number; az: number; bx: number; by: number; bz: number; ra: number; rb: number
  // bounding sphere
  sx: number; sy: number; sz: number; sr: number
}

const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1]
const base = (): Prim => ({ t: 0, sub: false, k: 0, bone: '', cx: 0, cy: 0, cz: 0, m: I3, rx: 1, ry: 1, rz: 1, rr: 0, ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0, ra: 0, rb: 0, sx: 0, sy: 0, sz: 0, sr: 0 })

/** rotation matrix (row-major, world from local) as the transpose we store: local = M * (p - c) */
export function rotT(rx: number, ry: number, rz: number): number[] {
  // R = Ry * Rx * Rz (yaw outermost), stored transposed
  const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz)
  const R = [
    cy * cz + sy * sx * sz, -cy * sz + sy * sx * cz, sy * cx,
    cx * sz, cx * cz, -sx,
    -sy * cz + cy * sx * sz, sy * sz + cy * sx * cz, cy * cx,
  ]
  return [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]]
}

export function ellipsoid(bone: string, c: V3, r: V3, k = 0.02, rot: number[] = I3, sub = false): Prim {
  const p = base(); p.t = 0; p.bone = bone; p.k = k; p.sub = sub
  p.cx = c[0]; p.cy = c[1]; p.cz = c[2]; p.rx = r[0]; p.ry = r[1]; p.rz = r[2]; p.m = rot
  p.sx = c[0]; p.sy = c[1]; p.sz = c[2]; p.sr = Math.max(r[0], r[1], r[2])
  return p
}
export function cone(bone: string, a: V3, b: V3, ra: number, rb: number, k = 0.02, sub = false): Prim {
  const p = base(); p.t = 1; p.bone = bone; p.k = k; p.sub = sub
  p.ax = a[0]; p.ay = a[1]; p.az = a[2]; p.bx = b[0]; p.by = b[1]; p.bz = b[2]
  const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
  // the exact round-cone distance needs |ra - rb| < length
  const dr = Math.min(Math.abs(ra - rb), L * 0.98); if (ra > rb) rb = ra - dr; else ra = rb - dr
  p.ra = ra; p.rb = rb
  p.sx = (a[0] + b[0]) / 2; p.sy = (a[1] + b[1]) / 2; p.sz = (a[2] + b[2]) / 2; p.sr = L / 2 + Math.max(ra, rb)
  return p
}
export function box(bone: string, c: V3, half: V3, round: number, k = 0.02, rot: number[] = I3, sub = false): Prim {
  const p = base(); p.t = 2; p.bone = bone; p.k = k; p.sub = sub
  p.cx = c[0]; p.cy = c[1]; p.cz = c[2]; p.rx = half[0]; p.ry = half[1]; p.rz = half[2]; p.rr = round; p.m = rot
  p.sx = c[0]; p.sy = c[1]; p.sz = c[2]; p.sr = Math.hypot(half[0], half[1], half[2])
  return p
}

export function primDist(p: Prim, x: number, y: number, z: number): number {
  if (p.t === 1) {
    const bax = p.bx - p.ax, bay = p.by - p.ay, baz = p.bz - p.az
    const l2 = bax * bax + bay * bay + baz * baz, rr = p.ra - p.rb, a2 = l2 - rr * rr, il2 = 1 / l2
    const pax = x - p.ax, pay = y - p.ay, paz = z - p.az
    const yy = pax * bax + pay * bay + paz * baz, zz = yy - l2
    const xvx = pax * l2 - bax * yy, xvy = pay * l2 - bay * yy, xvz = paz * l2 - baz * yy
    const x2 = xvx * xvx + xvy * xvy + xvz * xvz, y2 = yy * yy * l2, z2 = zz * zz * l2
    const k = Math.sign(rr) * rr * rr * x2
    if (Math.sign(zz) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - p.rb
    if (Math.sign(yy) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - p.ra
    return (Math.sqrt(x2 * a2 * il2) + yy * rr) * il2 - p.ra
  }
  const dx = x - p.cx, dy = y - p.cy, dz = z - p.cz, m = p.m
  const lx = m[0] * dx + m[1] * dy + m[2] * dz, ly = m[3] * dx + m[4] * dy + m[5] * dz, lz = m[6] * dx + m[7] * dy + m[8] * dz
  if (p.t === 0) {
    const ax = lx / p.rx, ay = ly / p.ry, az = lz / p.rz
    const k0 = Math.sqrt(ax * ax + ay * ay + az * az)
    const bx = ax / p.rx, by = ay / p.ry, bz = az / p.rz
    const k1 = Math.sqrt(bx * bx + by * by + bz * bz)
    return k1 < 1e-9 ? -Math.min(p.rx, p.ry, p.rz) : (k0 * (k0 - 1)) / k1
  }
  const qx = Math.abs(lx) - p.rx + p.rr, qy = Math.abs(ly) - p.ry + p.rr, qz = Math.abs(lz) - p.rz + p.rr
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0)
  return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, qy, qz), 0) - p.rr
}

export const smin = (a: number, b: number, k: number) => {
  if (k <= 0) return Math.min(a, b)
  const h = Math.max(k - Math.abs(a - b), 0) / k
  return Math.min(a, b) - h * h * k * 0.25
}
export const smax = (a: number, b: number, k: number) => -smin(-a, -b, k)

const BIG = 1e3

/**
 * A node blends its own primitives smoothly; each child is blended onto the node on its own (min of the pairwise blends),
 * so two fingers join the palm softly but never web into each other, and the legs join the hips but not one another.
 */
export class SdfNode {
  prims: Prim[] = []
  kids: { node: SdfNode; k: number }[] = []
  /** optional displacement added to this node's own surface (fabric folds), in metres, positive pushes out */
  disp: ((x: number, y: number, z: number) => number) | null = null
  private act: Prim[] = []; private on = true
  constructor(prims: Prim[] = []) { this.prims = prims }
  add(n: SdfNode, k: number) { this.kids.push({ node: n, k }); return n }

  /** keep only primitives that can reach a ball (cx,cy,cz,R): everything else cannot change the surface inside it */
  prepare(cx: number, cy: number, cz: number, R: number): boolean {
    this.act.length = 0
    // a primitive still bends the blend up to its own k away: pruning nearer than that leaves steps between cells
    for (const p of this.prims) if (Math.hypot(cx - p.sx, cy - p.sy, cz - p.sz) - p.sr < R + Math.max(0.05, p.k + 0.005)) this.act.push(p)
    let any = this.act.some((p) => !p.sub)
    for (const c of this.kids) any = c.node.prepare(cx, cy, cz, R) || any
    this.on = any
    return any
  }
  prepareAll() { this.act = this.prims.slice(); this.on = true; for (const c of this.kids) c.node.prepareAll() }

  eval(x: number, y: number, z: number): number {
    if (!this.on) return BIG
    let own = BIG
    const a = this.act
    for (let i = 0; i < a.length; i++) { const p = a[i]; if (!p.sub) { const d = primDist(p, x, y, z); own = own >= BIG ? d : smin(own, d, p.k) } }
    if (own < BIG) {
      for (let i = 0; i < a.length; i++) { const p = a[i]; if (p.sub) own = smax(own, -primDist(p, x, y, z), p.k) }
      if (this.disp) own -= this.disp(x, y, z)
    }
    if (!this.kids.length) return own
    let v = BIG
    for (const c of this.kids) { const kv = c.node.eval(x, y, z); if (kv < BIG) v = Math.min(v, smin(own, kv, c.k)); }
    return v >= BIG ? own : Math.min(v, own)
  }

  /** the bone of the nearest flesh primitive (skinning starts from it) */
  owner(x: number, y: number, z: number, best = { d: BIG, bone: '' }): { d: number; bone: string } {
    if (!this.on) return best
    for (const p of this.act) if (!p.sub) {
      if (Math.hypot(x - p.sx, y - p.sy, z - p.sz) - p.sr > best.d) continue // its bounding sphere is already further than the best
      const d = primDist(p, x, y, z); if (d < best.d) { best.d = d; best.bone = p.bone }
    }
    for (const c of this.kids) c.node.owner(x, y, z, best)
    return best
  }
}

/** a field to mesh: any distance function with a prepare step (an SdfNode, or a garment built on one) */
export interface Field {
  prepare(cx: number, cy: number, cz: number, R: number): boolean
  eval(x: number, y: number, z: number): number
  owner(x: number, y: number, z: number): { d: number; bone: string }
}

/** a field kept only where every `keep` function is negative (cuts at the neck seam, round the hands) */
export class Clipped implements Field {
  f: Field; keep: ((x: number, y: number, z: number) => number)[]
  constructor(f: Field, keep: ((x: number, y: number, z: number) => number)[]) { this.f = f; this.keep = keep }
  prepare(cx: number, cy: number, cz: number, R: number) { return this.f.prepare(cx, cy, cz, R) }
  eval(x: number, y: number, z: number) {
    let v = this.f.eval(x, y, z)
    for (const k of this.keep) v = Math.max(v, k(x, y, z))
    return v
  }
  owner(x: number, y: number, z: number) { return this.f.owner(x, y, z) }
}

export interface Extracted { pos: Float32Array; nrm: Float32Array; idx: Uint32Array; bone: string[] }

/**
 * Surface nets: one vertex per grid cell the surface crosses (at the mean of its edge crossings, then pulled onto the
 * surface along the gradient), one quad per crossed grid edge. Empty space is skipped in 8-cell bricks using the distance
 * bound, so only a thin shell around the skin is sampled. Normals come from the field's gradient, so fine shape that the
 * grid cannot hold (fabric folds, the lip line) still shows in the shading.
 */
export function extract(f: Field, lo: V3, hi: V3, h: number, fine = true): Extracted {
  const nx = Math.ceil((hi[0] - lo[0]) / h) + 1, ny = Math.ceil((hi[1] - lo[1]) / h) + 1, nz = Math.ceil((hi[2] - lo[2]) / h) + 1
  const N = nx * ny * nz, val = new Float32Array(N), exact = new Uint8Array(N)
  const id = (i: number, j: number, k: number) => i + nx * (j + ny * k)
  const B = 8, R = (B * h * Math.sqrt(3)) / 2
  for (let bk = 0; bk < nz - 1; bk += B) for (let bj = 0; bj < ny - 1; bj += B) for (let bi = 0; bi < nx - 1; bi += B) {
    const i1 = Math.min(bi + B, nx - 1), j1 = Math.min(bj + B, ny - 1), k1 = Math.min(bk + B, nz - 1)
    const cx = lo[0] + ((bi + i1) / 2) * h, cy = lo[1] + ((bj + j1) / 2) * h, cz = lo[2] + ((bk + k1) / 2) * h
    const any = f.prepare(cx, cy, cz, R)
    const v = any ? f.eval(cx, cy, cz) : BIG
    if (Math.abs(v) > R * 1.15 + h) {
      for (let k = bk; k <= k1; k++) for (let j = bj; j <= j1; j++) for (let i = bi; i <= i1; i++) { const n = id(i, j, k); if (!exact[n]) val[n] = v }
      continue
    }
    // the surface crosses this brick: look again in 4-cell sub-bricks, most of which are still clear of it
    const r2 = (4 * h * Math.sqrt(3)) / 2
    for (let sk = bk; sk < k1; sk += 4) for (let sj = bj; sj < j1; sj += 4) for (let si = bi; si < i1; si += 4) {
      const i2 = Math.min(si + 4, i1), j2 = Math.min(sj + 4, j1), k2 = Math.min(sk + 4, k1)
      const sv = f.eval(lo[0] + ((si + i2) / 2) * h, lo[1] + ((sj + j2) / 2) * h, lo[2] + ((sk + k2) / 2) * h)
      const skip = Math.abs(sv) > r2 * 1.15 + h
      for (let k = sk; k <= k2; k++) for (let j = sj; j <= j2; j++) for (let i = si; i <= i2; i++) {
        const n = id(i, j, k); if (exact[n]) continue
        if (skip) val[n] = sv; else { val[n] = f.eval(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h); exact[n] = 1 }
      }
    }
  }
  // vertices
  const cid = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1)
  const cellId = (i: number, j: number, k: number) => i + (nx - 1) * (j + (ny - 1) * k)
  const P: number[] = [], NR: number[] = [], BONE: string[] = []
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]
  const cv = new Float64Array(8), e = 0.25 * h
  for (let bk = 0; bk < nz - 1; bk += B) for (let bj = 0; bj < ny - 1; bj += B) for (let bi = 0; bi < nx - 1; bi += B) {
    let prepared = false
    const i1 = Math.min(bi + B, nx - 1), j1 = Math.min(bj + B, ny - 1), k1 = Math.min(bk + B, nz - 1)
    for (let k = bk; k < k1; k++) for (let j = bj; j < j1; j++) for (let i = bi; i < i1; i++) {
      let mask = 0
      for (let c = 0; c < 8; c++) { const v = val[id(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1))]; cv[c] = v; if (v < 0) mask |= 1 << c }
      if (mask === 0 || mask === 255) continue
      if (!prepared) { f.prepare(lo[0] + ((bi + i1) / 2) * h, lo[1] + ((bj + j1) / 2) * h, lo[2] + ((bk + k1) / 2) * h, R + h); prepared = true }
      let sx = 0, sy = 0, sz = 0, n = 0
      for (const [a, b] of EDGES) {
        if ((cv[a] < 0) === (cv[b] < 0)) continue
        const t = cv[a] / (cv[a] - cv[b])
        sx += (a & 1) + (((b & 1) - (a & 1)) * t); sy += ((a >> 1) & 1) + ((((b >> 1) & 1) - ((a >> 1) & 1)) * t); sz += ((a >> 2) & 1) + ((((b >> 2) & 1) - ((a >> 2) & 1)) * t); n++
      }
      let x = lo[0] + (i + sx / n) * h, y = lo[1] + (j + sy / n) * h, z = lo[2] + (k + sz / n) * h
      const x0 = x, y0 = y, z0 = z
      let gx = 0, gy = 0, gz = 0
      for (let it = 0; it < (fine ? 2 : 1); it++) { // pull onto the surface (tetrahedral gradient: four samples), never further than a cell
        const a = f.eval(x + e, y - e, z - e), b2 = f.eval(x - e, y - e, z + e), c2 = f.eval(x - e, y + e, z - e), d2 = f.eval(x + e, y + e, z + e)
        const d = (a + b2 + c2 + d2) / 4; gx = (a - b2 - c2 + d2) / (4 * e); gy = (-a - b2 + c2 + d2) / (4 * e); gz = (-a + b2 - c2 + d2) / (4 * e)
        const g2 = gx * gx + gy * gy + gz * gz; if (g2 < 1e-8) break
        x -= (d * gx) / g2; y -= (d * gy) / g2; z -= (d * gz) / g2
        if (Math.abs(d) < h * 0.02) break
      }
      if (Math.hypot(x - x0, y - y0, z - z0) > h) { x = x0; y = y0; z = z0 }
      if (fine) { // the normal from a tight gradient, so small shapes (lips, knuckles) shade sharply
        const ne = 0.0006, a = f.eval(x + ne, y - ne, z - ne), b2 = f.eval(x - ne, y - ne, z + ne), c2 = f.eval(x - ne, y + ne, z - ne), d2 = f.eval(x + ne, y + ne, z + ne)
        gx = a - b2 - c2 + d2; gy = -a - b2 + c2 + d2; gz = -a + b2 - c2 + d2
      }
      const gl = Math.hypot(gx, gy, gz) || 1; gx /= gl; gy /= gl; gz /= gl
      cid[cellId(i, j, k)] = P.length / 3
      P.push(x, y, z); NR.push(gx, gy, gz); BONE.push(f.owner(x, y, z).bone)
    }
  }
  // quads across every crossed grid edge
  const IDX: number[] = []
  // each triangle is wound to face along the field gradient (outward), whatever order the grid gave its corners
  const tri = (a: number, b: number, c: number) => {
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2]
    const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2]
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx
    const nx2 = NR[a * 3] + NR[b * 3] + NR[c * 3], ny2 = NR[a * 3 + 1] + NR[b * 3 + 1] + NR[c * 3 + 1], nz2 = NR[a * 3 + 2] + NR[b * 3 + 2] + NR[c * 3 + 2]
    if (fx * nx2 + fy * ny2 + fz * nz2 < 0) IDX.push(a, c, b); else IDX.push(a, b, c)
  }
  const quad = (a: number, b: number, c: number, d: number, _flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return
    // split along the shorter diagonal
    const dac = (P[a * 3] - P[c * 3]) ** 2 + (P[a * 3 + 1] - P[c * 3 + 1]) ** 2 + (P[a * 3 + 2] - P[c * 3 + 2]) ** 2
    const dbd = (P[b * 3] - P[d * 3]) ** 2 + (P[b * 3 + 1] - P[d * 3 + 1]) ** 2 + (P[b * 3 + 2] - P[d * 3 + 2]) ** 2
    if (dac <= dbd) { tri(a, b, c); tri(a, c, d) } else { tri(a, b, d); tri(b, c, d) }
  }
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const v0 = val[id(i, j, k)] < 0
    if (i < nx - 1 && v0 !== (val[id(i + 1, j, k)] < 0)) quad(cid[cellId(i, j - 1, k - 1)], cid[cellId(i, j, k - 1)], cid[cellId(i, j, k)], cid[cellId(i, j - 1, k)], !v0)
    if (j < ny - 1 && v0 !== (val[id(i, j + 1, k)] < 0)) quad(cid[cellId(i - 1, j, k - 1)], cid[cellId(i - 1, j, k)], cid[cellId(i, j, k)], cid[cellId(i, j, k - 1)], !v0)
    if (k < nz - 1 && v0 !== (val[id(i, j, k + 1)] < 0)) quad(cid[cellId(i - 1, j - 1, k)], cid[cellId(i, j - 1, k)], cid[cellId(i, j, k)], cid[cellId(i - 1, j, k)], !v0)
  }
  return { pos: new Float32Array(P), nrm: new Float32Array(NR), idx: new Uint32Array(IDX), bone: BONE }
}

/** drop triangles whose three corners all satisfy `hide` (skin under clothes), then compact the vertices */
export function cull(m: Extracted, hide: (x: number, y: number, z: number) => boolean): Extracted {
  const n = m.pos.length / 3, h = new Uint8Array(n)
  for (let i = 0; i < n; i++) h[i] = hide(m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]) ? 1 : 0
  const keep: number[] = []
  for (let t = 0; t < m.idx.length; t += 3) { const a = m.idx[t], b = m.idx[t + 1], c = m.idx[t + 2]; if (!(h[a] && h[b] && h[c])) keep.push(a, b, c) }
  const map = new Int32Array(n).fill(-1), P: number[] = [], NR: number[] = [], BONE: string[] = [], IDX: number[] = []
  for (const v of keep) {
    if (map[v] < 0) { map[v] = P.length / 3; P.push(m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]); NR.push(m.nrm[v * 3], m.nrm[v * 3 + 1], m.nrm[v * 3 + 2]); BONE.push(m.bone[v]) }
    IDX.push(map[v])
  }
  return { pos: new Float32Array(P), nrm: new Float32Array(NR), idx: new Uint32Array(IDX), bone: BONE }
}
