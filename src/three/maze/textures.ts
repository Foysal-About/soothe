// Silent Maze's surfaces, painted at start-up on canvases (no files), in each map's style: concrete, wallpaper, tile,
// brick, cinderblock or stone walls; slab, carpet, lino, tread-plate or earth floors; panel, drop or rock ceilings; rusted
// metal, grime, a decal atlas (blood, puddles, scrawled warnings) and a sign atlas. Every surface gets a normal map from its own height field, so the flashlight's raking light shows the relief.
import * as THREE from 'three'
import type { Theme } from './config'

type Img = { w: number; h: number; c: HTMLCanvasElement; g: CanvasRenderingContext2D }
const canvas = (w: number, h = w): Img => { const c = document.createElement('canvas'); c.width = w; c.height = h; return { w, h, c, g: c.getContext('2d', { willReadFrequently: true })! } }

/** tileable value noise: one random lattice per octave, period p cells across the texture */
function lattice(p: number, R: () => number) { const a = new Float32Array(p * p); for (let i = 0; i < a.length; i++) a[i] = R(); return a }
function makeFbm(w: number, h: number, base: number, oct: number, seed: number): Float32Array {
  let s = seed >>> 0 || 1; const R = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 }
  const out = new Float32Array(w * h); let amp = 1, tot = 0
  for (let o = 0; o < oct; o++) {
    const p = base << o, L = lattice(p, R), sx = p / w, sy = p / h
    for (let y = 0; y < h; y++) {
      const fy = y * sy, y0 = Math.floor(fy), ty = fy - y0, vy = ty * ty * (3 - 2 * ty), r0 = (y0 % p) * p, r1 = ((y0 + 1) % p) * p
      for (let x = 0; x < w; x++) {
        const fx = x * sx, x0 = Math.floor(fx), tx = fx - x0, vx = tx * tx * (3 - 2 * tx), c0 = x0 % p, c1 = (x0 + 1) % p
        const a = L[r0 + c0] + (L[r0 + c1] - L[r0 + c0]) * vx, b = L[r1 + c0] + (L[r1 + c1] - L[r1 + c0]) * vx
        out[y * w + x] += (a + (b - a) * vy) * amp
      }
    }
    tot += amp; amp *= 0.5
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot
  return out
}
const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v)
const sstep = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t) }

/** a normal map from a height field (tileable: it wraps at the edges) */
function normals(hf: Float32Array, w: number, h: number, k: number): Img {
  const im = canvas(w, h), d = im.g.createImageData(w, h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const l = hf[y * w + ((x - 1 + w) % w)], r = hf[y * w + ((x + 1) % w)], u = hf[((y - 1 + h) % h) * w + x], b = hf[((y + 1) % h) * w + x]
    const nx = (l - r) * k, ny = (b - u) * k, l2 = Math.hypot(nx, ny, 1), i = (y * w + x) * 4
    d.data[i] = (nx / l2 * 0.5 + 0.5) * 255; d.data[i + 1] = (ny / l2 * 0.5 + 0.5) * 255; d.data[i + 2] = (1 / l2 * 0.5 + 0.5) * 255; d.data[i + 3] = 255
  }
  im.g.putImageData(d, 0, 0); return im
}
function fill(w: number, h: number, f: (x: number, y: number, i: number) => [number, number, number, number?]): Img {
  const im = canvas(w, h), d = im.g.createImageData(w, h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, [r, g, b, a = 1] = f(x, y, i), j = i * 4; d.data[j] = clamp(r) * 255; d.data[j + 1] = clamp(g) * 255; d.data[j + 2] = clamp(b) * 255; d.data[j + 3] = clamp(a) * 255 }
  im.g.putImageData(d, 0, 0); return im
}
function tex(im: Img, color: boolean, aniso: number, repeat = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(im.c)
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = aniso; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter
  return t
}

export interface Surf { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture }
export interface Textures { theme: string; wall: Surf; floor: Surf; ceil: Surf; metal: Surf; grime: THREE.Texture; decals: THREE.Texture; signs: THREE.Texture }

/** a stable hash of a few integers, 0..1 (per brick, per tile) */
const h2 = (a: number, b: number, s = 0) => { let h = (a * 374761393 + b * 668265263 + s * 1442695041) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296 }
function surf(n: number, aniso: number, k: number, paint: (x: number, y: number, i: number, out: { h: number; r: number }) => [number, number, number]): Surf {
  const hf = new Float32Array(n * n), rough = new Float32Array(n * n), o = { h: 0.5, r: 0.9 }
  const col = fill(n, n, (x, y, i) => { o.h = 0.5; o.r = 0.9; const c = paint(x, y, i, o); hf[i] = o.h; rough[i] = clamp(o.r, 0.08, 1); return c })
  const R = fill(n, n, (_x, _y, i) => [rough[i], rough[i], rough[i]])
  return { map: tex(col, true, aniso), normalMap: tex(normals(hf, n, n, k), false, aniso), roughnessMap: tex(R, false, aniso) }
}

/** walls, one cell wide and floor to ceiling: concrete with a painted band, yellow wallpaper, glazed tile, brick, painted cinderblock or mossy stone */
function wall(n: number, aniso: number, th: Theme): Surf {
  const N1 = makeFbm(n, n, 4, 6, 11), N2 = makeFbm(n, n, 16, 3, 12), CH = makeFbm(n, n, 24, 3, 13), ST = makeFbm(n, 1, 32, 3, 14)
  const [wr, wg, wb] = th.wallC, band = 0.33, stripe = 0.335, B = th.band, S = th.stripe
  return surf(n, aniso, th.wall === 'tile' ? 2.2 : 3.2, (x, y, i, o) => {
    const v = 1 - y / n, nz = N1[i], fine = N2[i]
    // water streaks run down from the ceiling and fade toward the floor
    const streak = sstep(0.55, 0.85, ST[x] + (fine - 0.5) * 0.2) * sstep(0.2, 1, v) * 0.35
    const m = 1 + (nz - 0.5) * 0.5 + (fine - 0.5) * 0.16 - streak * 0.6
    let r = wr * m, g = wg * m, b = wb * m
    o.h = nz * 0.6 + fine * 0.4; o.r = 0.9 - streak * 0.35
    switch (th.wall) {
      case 'concrete': {
        const seam = Math.min(Math.abs(v - 0.62), Math.abs(v - 0.92)) < 0.004 || x < 2 || x > n - 3
        if (seam) { r *= 0.6; g *= 0.6; b *= 0.6; o.h -= 0.5 }
        if (B && v < band) { // the painted band, chipped back to the concrete in places
          if (!(CH[i] > 0.66 + v * 0.3)) { const f = (fine - 0.5) * 0.25; r = B[0] * (1 + f); g = B[1] * (1 + f); b = B[2] * (1 + f); o.h = 0.75 + fine * 0.1; o.r = 0.55 + nz * 0.2 } else o.h -= 0.25
          const scuff = sstep(0.62, 0.8, fine) * sstep(0.18, 0, v) * 0.5; r -= scuff * 0.08; g -= scuff * 0.08; b -= scuff * 0.08
        } else if (S && v < stripe + 0.012) { r = S[0]; g = S[1]; b = S[2]; o.r = 0.6; o.h = 0.8 }
        break
      }
      case 'wallpaper': { // mono-yellow paper with a faint chevron, damp creeping up from the carpet, a dark skirting board
        const u = x / n, ch = Math.abs(((u * 16 + Math.abs(((v * 18) % 1) - 0.5)) % 1) - 0.5)
        const pat = 1 + (ch < 0.08 ? 0.07 : 0) - (Math.abs(((u * 8) % 1) - 0.5) < 0.02 ? 0.06 : 0)
        r *= pat; g *= pat; b *= pat; o.r = 0.85; o.h = 0.55 + (ch < 0.08 ? 0.08 : 0) + fine * 0.2
        const damp = sstep(0.12 + nz * 0.32, 0.02, v) * 0.55 + sstep(0.7, 0.85, CH[i]) * 0.25
        r -= damp * 0.32; g -= damp * 0.34; b -= damp * 0.22
        const seam = ((u * 4) % 1) < 0.004; if (seam) { r *= 0.8; g *= 0.8; b *= 0.8; o.h -= 0.2 }
        if (v < 0.045) { r = 0.24 + fine * 0.04; g = 0.17 + fine * 0.03; b = 0.09; o.r = 0.5; o.h = 0.9 } // skirting
        break
      }
      case 'tile': { // glazed tiles, a coloured band below, grout that has gone dark, a few tiles missing
        const tw = n / 6, thh = n / 5.33, jx = x % tw, jy = y % thh, grout = Math.min(jx, tw - jx, jy, thh - jy) < 1.6
        const tx = Math.floor(x / tw), ty = Math.floor(y / thh), tv = h2(tx, ty, 3), missing = CH[i] > 0.79 && tv > 0.4
        if (B && v < band) { r = B[0]; g = B[1]; b = B[2] } else { r = wr; g = wg; b = wb }
        if (S && Math.abs(v - band - 0.02) < 0.018) { r = S[0]; g = S[1]; b = S[2] }
        const k = 0.9 + tv * 0.16 - streak * 0.5 - sstep(0.15, 0, v) * 0.15 * nz; r *= k; g *= k; b *= k
        o.r = 0.18 + nz * 0.15 + streak * 0.3; o.h = Math.min(jx, tw - jx, jy, thh - jy) < 4 ? 0.7 : 0.82
        if (grout) { r = 0.32 * m; g = 0.31 * m; b = 0.28 * m; o.r = 0.95; o.h = 0.35 }
        if (missing) { r = 0.36 * (0.7 + nz * 0.5); g = 0.35 * (0.7 + nz * 0.5); b = 0.33 * (0.7 + nz * 0.5); o.r = 1; o.h = 0.15 }
        break
      }
      case 'brick': { // running bond, each brick its own shade, soot climbing the upper wall
        const rows = 40, bh = n / rows, row = Math.floor(y / bh), bw = n / 14, off = row % 2 ? bw / 2 : 0
        const col = Math.floor((x + off) / bw), jx = (x + off) % bw, jy = y % bh, mortar = jx < 2 || jy < 1.6
        const t = h2(col % 14, row, 7), k = 0.72 + t * 0.5 + (nz - 0.5) * 0.3
        r = wr * k * (1 + (t - 0.5) * 0.2); g = wg * k; b = wb * k * (1 - (t - 0.5) * 0.2)
        o.h = 0.7 + fine * 0.2; o.r = 0.92
        if (mortar) { r = 0.3 * m; g = 0.28 * m; b = 0.25 * m; o.h = 0.2 }
        const soot = sstep(0.45, 1, v) * (0.4 + nz * 0.6); r *= 1 - soot * 0.7; g *= 1 - soot * 0.7; b *= 1 - soot * 0.7
        break
      }
      case 'block': { // painted cinderblock: big blocks, a darker band below, a thin stripe
        const rows = 16, bh = n / rows, row = Math.floor(y / bh), bw = n / 8, off = row % 2 ? bw / 2 : 0
        const jx = (x + off) % bw, jy = y % bh, mortar = jx < 2.2 || jy < 2.2, pit = sstep(0.62, 0.7, fine) * 0.12
        if (B && v < band + 0.05) { r = B[0]; g = B[1]; b = B[2] } else { r = wr; g = wg; b = wb }
        if (S && Math.abs(v - band - 0.06) < 0.01) { r = S[0]; g = S[1]; b = S[2] }
        const k = (1 + (nz - 0.5) * 0.3 - pit - streak * 0.5) * (1 - sstep(0.12, 0, v) * 0.3 * nz); r *= k; g *= k; b *= k
        o.h = 0.7 - pit * 2 + fine * 0.1; o.r = 0.7 + pit
        if (mortar) { r *= 0.62; g *= 0.62; b *= 0.62; o.h = 0.3 }
        break
      }
      case 'stone': { // rough stone courses, moss in the joints and up from the floor, cracks
        const rows = 7, bh = n / rows, row = Math.floor(y / bh), cols = 3 + (row % 3), bw = n / cols, off = h2(row, 1, 9) * bw
        const col = Math.floor(((x + off) % n) / bw), jx = (x + off) % bw, jy = y % bh, e = Math.min(jx, bw - jx, jy, bh - jy), t = h2(col, row, 11)
        const k = 0.7 + t * 0.45 + (nz - 0.5) * 0.45 + (fine - 0.5) * 0.2
        r = wr * k; g = wg * k; b = wb * k * (0.95 + t * 0.1)
        o.h = sstep(0, 7, e) * 0.6 + nz * 0.3 + fine * 0.1; o.r = 0.95
        if (e < 2.5) { r *= 0.35; g *= 0.35; b *= 0.35 }
        const moss = clamp(sstep(0.55, 0.78, CH[i] + sstep(0.35, 0, v) * 0.35 + (e < 5 ? 0.15 : 0)) * 0.9)
        r = r * (1 - moss) + 0.16 * moss * (0.7 + fine * 0.6); g = g * (1 - moss) + 0.25 * moss * (0.7 + fine * 0.6); b = b * (1 - moss) + 0.08 * moss; o.h += moss * 0.1
        break
      }
    }
    if (v < 0.04 && th.wall !== 'wallpaper') { r *= 0.55; g *= 0.55; b *= 0.55 } // dirt along the foot of the wall
    return [r, g, b]
  })
}

/** the floor, one cell square: concrete slabs, damp carpet, checkered lino, steel tread plate or packed earth */
function floor(n: number, aniso: number, th: Theme): Surf {
  const N1 = makeFbm(n, n, 4, 6, 21), N2 = makeFbm(n, n, 32, 2, 22), S = makeFbm(n, n, 3, 4, 23), F = makeFbm(n, n, 64, 2, 24)
  const crack = new Uint8Array(n * n); let s = 77 // a few cracks (or roots): random walks drawn into a mask
  const R = () => { s = (s * 1103515245 + 12345) >>> 0; return s / 4294967296 }
  for (let k = 0; k < 7; k++) { let x = R() * n, y = R() * n, a = R() * 6.28; for (let j = 0; j < n * 0.6; j++) { a += (R() - 0.5) * 0.6; x = (x + Math.cos(a) + n) % n; y = (y + Math.sin(a) + n) % n; crack[(y | 0) * n + (x | 0)] = 1 } }
  const [fr, fg, fb] = th.floorC, [f2r, f2g, f2b] = th.floorC2
  return surf(n, aniso, th.floor === 'carpet' ? 1.6 : 2.6, (x, y, i, o) => {
    const nz = N1[i], fine = N2[i], st = S[i], stain = sstep(0.55, 0.75, st), oil = sstep(0.72, 0.8, nz) * 0.6
    let r = fr, g = fg, b = fb
    switch (th.floor) {
      case 'slab': {
        const tile = n / 3, jx = x % tile, jy = y % tile, joint = Math.min(jx, jy, tile - jx, tile - jy) < 1.5
        const k = 1 + (nz - 0.5) * 0.45 + (fine - 0.5) * 0.24; r *= k; g *= k; b *= k
        o.h = 0.6 + fine * 0.3 + nz * 0.1; o.r = 0.85 - stain * 0.35 - oil * 0.4
        r -= stain * 0.12 + oil * 0.15; g -= stain * 0.11 + oil * 0.15; b -= stain * 0.09 + oil * 0.13
        if (joint) { r *= 0.45; g *= 0.45; b *= 0.45; o.h = 0.1; o.r = 0.95 }
        if (crack[i]) { r *= 0.35; g *= 0.35; b *= 0.35; o.h = 0.05 }
        break
      }
      case 'carpet': { // low-pile carpet: fibre noise, tracked-in paths, dark damp blooms
        const fib = F[i], k = 0.85 + fib * 0.3 + (nz - 0.5) * 0.25, damp = sstep(0.5, 0.75, st) * 0.6
        r = (fr * (1 - damp) + f2r * damp) * k; g = (fg * (1 - damp) + f2g * damp) * k; b = (fb * (1 - damp) + f2b * damp) * k
        o.h = 0.4 + fib * 0.5; o.r = 0.98 - damp * 0.3
        break
      }
      case 'lino': { // checkered sheet vinyl, scuffed, some tiles lifted
        const tl = n / 6, tx = Math.floor(x / tl), ty = Math.floor(y / tl), alt = (tx + ty) % 2, jx = x % tl, jy = y % tl, seam = Math.min(jx, jy, tl - jx, tl - jy) < 1
        const lift = h2(tx, ty, 5) > 0.93, k = 1 + (nz - 0.5) * 0.25 - sstep(0.6, 0.8, fine) * 0.08
        r = (alt ? f2r : fr) * k; g = (alt ? f2g : fg) * k; b = (alt ? f2b : fb) * k
        o.r = 0.32 + stain * 0.4; o.h = 0.7
        r -= stain * 0.1; g -= stain * 0.1; b -= stain * 0.08
        if (seam) { r *= 0.6; g *= 0.6; b *= 0.6; o.h = 0.5 }
        if (lift) { r = 0.22 * (0.8 + nz * 0.4); g = 0.2 * (0.8 + nz * 0.4); b = 0.18; o.r = 0.95; o.h = 0.3 }
        break
      }
      case 'grate': { // steel tread plate in 1.2 m sheets: raised diamonds, rust blooms, oil
        const sh = n / 3, jx = x % sh, jy = y % sh, seam = Math.min(jx, jy, sh - jx, sh - jy) < 1.5
        const p = n / 24, u = (x % p) / p - 0.5, w = (y % p) / p - 0.5, row = Math.floor(y / p) % 2
        const dia = Math.abs((row ? u : -u) * 1.4 + w * 0.5) + Math.abs(w * 1.6) < 0.32
        const rust = sstep(0.58, 0.74, nz * 0.7 + fine * 0.3)
        const k = 0.85 + fine * 0.2 + (dia ? 0.15 : 0); r = fr * k * (1 - rust) + 0.38 * rust; g = fg * k * (1 - rust) + 0.2 * rust; b = fb * k * (1 - rust) + 0.1 * rust
        o.h = dia ? 0.85 : 0.45; o.r = 0.42 + rust * 0.5 - oil * 0.2
        r -= oil * 0.15; g -= oil * 0.15; b -= oil * 0.13
        if (seam) { r = f2r; g = f2g; b = f2b; o.h = 0.1; o.r = 0.9 }
        break
      }
      case 'dirt': { // packed earth, pebbles, roots, bone-dry patches
        const mix = sstep(0.35, 0.7, nz), k = 0.85 + fine * 0.3
        r = (fr * (1 - mix) + f2r * mix) * k; g = (fg * (1 - mix) + f2g * mix) * k; b = (fb * (1 - mix) + f2b * mix) * k
        o.h = nz * 0.5 + fine * 0.3; o.r = 1
        const peb = F[i] > 0.82 && fine > 0.5; if (peb) { r = 0.42 + F[i] * 0.2; g = 0.4 + F[i] * 0.18; b = 0.35 + F[i] * 0.15; o.h = 0.95 }
        if (crack[i]) { r = 0.16; g = 0.11; b = 0.06; o.h = 0.9 }
        break
      }
    }
    return [r, g, b]
  })
}

/** the ceiling, half a cell square: concrete panels, a stained drop ceiling with T-bars, or bare rock */
function ceil(n: number, aniso: number, th: Theme): Surf {
  const N1 = makeFbm(n, n, 4, 5, 31), Wt = makeFbm(n, n, 3, 3, 32), F = makeFbm(n, n, 32, 2, 33)
  const [cr, cg, cb] = th.ceilC
  return surf(n, aniso, 2, (x, y, i, o) => {
    const wet = sstep(0.6, 0.75, Wt[i]), k = 1 + (N1[i] - 0.5) * 0.5 - wet * 0.3
    let r = cr * k + wet * 0.02, g = cg * k, b = cb * k - wet * 0.02
    o.h = N1[i]; o.r = 0.92
    if (th.ceil === 'panel') { const p = n / 2, jx = x % p, jy = y % p; if (Math.min(jx, jy, p - jx, p - jy) < 2) { r *= 0.5; g *= 0.5; b *= 0.5; o.h = 0 } }
    else if (th.ceil === 'drop') { // 0.6 m acoustic tiles, speckled, water-stained brown, one missing now and then
      const p = n / 3, jx = x % p, jy = y % p, bar = Math.min(jx, jy, p - jx, p - jy) < 2.2, tx = Math.floor(x / p), ty = Math.floor(y / p)
      const speck = F[i] > 0.7 ? 0.9 : 1; r *= speck; g *= speck; b *= speck
      r -= wet * 0.12; g -= wet * 0.16; b -= wet * 0.22; o.h = 0.6 + F[i] * 0.2
      if (h2(tx, ty, 13) > 0.9) { r = 0.04; g = 0.04; b = 0.04; o.h = 0 }
      if (bar) { r = 0.55; g = 0.55; b = 0.53; o.h = 0.8; o.r = 0.5 }
    } else { o.h = N1[i] * 0.7 + F[i] * 0.3; const kk = 0.7 + F[i] * 0.5; r *= kk; g *= kk; b *= kk; o.r = 1 }
    return [r, g, b]
  })
}

/** painted steel gone to rust at the edges and in blooms; its colour is multiplied by each prop's vertex colour */
function metal(n: number, aniso: number): Surf {
  const N1 = makeFbm(n, n, 4, 5, 41), N2 = makeFbm(n, n, 16, 3, 42)
  return surf(n, aniso, 2.2, (_x, _y, i, o) => {
    const rust = sstep(0.58, 0.72, N1[i] * 0.7 + N2[i] * 0.3)
    o.h = 0.6 - rust * 0.3 + N2[i] * 0.1; o.r = 0.45 + rust * 0.5
    const p = 0.82 + (N2[i] - 0.5) * 0.12
    return [p * (1 - rust) + 0.42 * rust, p * (1 - rust) + 0.22 * rust, p * (1 - rust) + 0.12 * rust]
  })
}

/** soft dirt (grey, multiplied by vertex colours) */
function grime(n: number, aniso: number) {
  const N1 = makeFbm(n, n, 4, 5, 51)
  return tex(fill(n, n, (_x, _y, i) => { const v = 0.72 + N1[i] * 0.35; return [v, v, v] }), true, aniso)
}

/* ---------------------------------------------------------------- the atlases ---------------------------------------------------------------- */

/** decal tiles (4×4 of the atlas): 0 splat, 1 splat, 2 drag smear, 3 puddle, 4 handprints, 5 drips, 6 scorch, 7 footprints, 8..11 scrawled warnings */
export const DECAL = { splat: 0, splat2: 1, smear: 2, puddle: 3, hands: 4, drips: 5, scorch: 6, steps: 7, write: 8 }
export const WRITING = ['IT HEARS\nYOU', 'DON\'T LOOK\nBACK', 'RUN', 'NO WAY\nOUT']
function decals(n: number): THREE.CanvasTexture {
  const T = n / 4, im = canvas(n), g = im.g; let s = 9
  const R = () => { s = (s * 1103515245 + 12345) >>> 0; return s / 4294967296 }
  const blood = (a: number) => `rgba(${70 + R() * 30 | 0},${4 + R() * 8 | 0},${6 + R() * 6 | 0},${a})`
  const at = (k: number) => [(k % 4) * T, Math.floor(k / 4) * T] as const
  const blob = (x: number, y: number, r: number, a: number) => { g.fillStyle = blood(a); g.beginPath(); g.ellipse(x, y, r * (0.7 + R() * 0.6), r * (0.7 + R() * 0.6), R() * 3, 0, 6.29); g.fill() }
  for (const k of [0, 1]) { // splats: a pool and flung droplets
    const [ox, oy] = at(k), cxp = ox + T / 2, cyp = oy + T / 2
    for (let i = 0; i < 14; i++) blob(cxp + (R() - 0.5) * T * 0.25, cyp + (R() - 0.5) * T * 0.25, T * (0.06 + R() * 0.12), 0.85)
    for (let i = 0; i < 40; i++) { const a = R() * 6.28, d = T * (0.18 + R() * 0.3); blob(cxp + Math.cos(a) * d, cyp + Math.sin(a) * d, T * (0.008 + R() * 0.025), 0.9) }
  }
  { const [ox, oy] = at(2); g.save(); g.beginPath(); g.rect(ox, oy, T, T); g.clip() // a body dragged: streaks along the tile
    for (let i = 0; i < 9; i++) { g.strokeStyle = blood(0.35 + R() * 0.4); g.lineWidth = T * (0.02 + R() * 0.05); g.beginPath(); const y = oy + T * (0.3 + R() * 0.4); g.moveTo(ox + T * 0.05, y); g.bezierCurveTo(ox + T * 0.4, y + (R() - 0.5) * T * 0.2, ox + T * 0.6, y + (R() - 0.5) * T * 0.2, ox + T * 0.95, y + (R() - 0.5) * T * 0.1); g.stroke() }
    g.restore() }
  { const [ox, oy] = at(3), gr = g.createRadialGradient(ox + T / 2, oy + T / 2, 0, ox + T / 2, oy + T / 2, T * 0.45); gr.addColorStop(0, 'rgba(10,12,14,0.75)'); gr.addColorStop(0.75, 'rgba(10,12,14,0.6)'); gr.addColorStop(1, 'rgba(10,12,14,0)'); g.fillStyle = gr; g.beginPath(); g.ellipse(ox + T / 2, oy + T / 2, T * 0.45, T * 0.32, 0.3, 0, 6.29); g.fill() }
  { const [ox, oy] = at(4); for (let i = 0; i < 4; i++) { const x = ox + T * (0.2 + R() * 0.6), y = oy + T * (0.2 + R() * 0.6); blob(x, y, T * 0.07, 0.75); for (let f = 0; f < 4; f++) { g.fillStyle = blood(0.7); g.fillRect(x - T * 0.06 + f * T * 0.035, y - T * 0.17, T * 0.022, T * 0.09) } } }
  { const [ox, oy] = at(5); for (let i = 0; i < 12; i++) { const x = ox + T * (0.1 + R() * 0.8), l = T * (0.2 + R() * 0.7); g.fillStyle = blood(0.7); g.fillRect(x, oy, T * 0.018, l); blob(x + T * 0.009, oy + l, T * 0.018, 0.8) } }
  { const [ox, oy] = at(6), gr = g.createRadialGradient(ox + T / 2, oy + T / 2, 0, ox + T / 2, oy + T / 2, T * 0.5); gr.addColorStop(0, 'rgba(5,4,3,0.85)'); gr.addColorStop(1, 'rgba(5,4,3,0)'); g.fillStyle = gr; g.fillRect(ox, oy, T, T) }
  { const [ox, oy] = at(7); for (let i = 0; i < 6; i++) { const x = ox + T * (0.3 + (i % 2) * 0.25), y = oy + T * (0.9 - i * 0.15); g.fillStyle = blood(0.55); g.beginPath(); g.ellipse(x, y, T * 0.04, T * 0.07, 0, 0, 6.29); g.fill() } }
  WRITING.forEach((w, k) => { // smeared by a finger: uneven, dripping
    const [ox, oy] = at(8 + k), lines = w.split('\n'), fs = T * (lines.length > 1 ? 0.2 : 0.24)
    g.save(); g.translate(ox + T / 2, oy + T / 2); g.rotate((R() - 0.5) * 0.12)
    g.font = `900 ${fs}px Impact, 'Arial Black', sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'
    lines.forEach((l, j) => { const y = (j - (lines.length - 1) / 2) * fs * 1.15; for (let p = 0; p < 3; p++) { g.fillStyle = blood(0.5); g.fillText(l, (R() - 0.5) * 3, y + (R() - 0.5) * 3) } for (let d = 0; d < 5; d++) { g.fillStyle = blood(0.6); g.fillRect((R() - 0.5) * T * 0.7, y + fs * 0.35, 2, fs * (0.3 + R() * 0.8)) } })
    g.restore()
  })
  const t = tex(im, true, 4, false); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t
}

/** sign tiles (4 across, 8 down, each 2:1) */
export const SIGNS = ['ZONE A', 'ZONE B', 'ZONE C', 'ZONE D', 'LEVEL 1\nACCESS', 'LEVEL 2\nACCESS', 'LEVEL 3\nACCESS', 'EXIT', 'CAUTION', 'BIOHAZARD', 'AUTHORISED\nPERSONNEL ONLY', 'DANGER\nHIGH VOLTAGE', 'KEEP OUT', 'EMERGENCY\nEXIT', 'CONTAINMENT', 'DO NOT\nENTER', 'MEDICAL', 'LABORATORY', 'RECORDS', 'STORAGE', 'SERVERS', 'HOLDING', 'MAINTENANCE\nDUCT']
const SIGN_STYLE: Record<string, [string, string]> = { // background, ink
  EXIT: ['#2e7d4a', '#eaf6ec'], CAUTION: ['#d9a521', '#1a1408'], BIOHAZARD: ['#d9a521', '#1a1408'], 'DANGER\nHIGH VOLTAGE': ['#b22a1e', '#f4ece0'],
  'DO NOT\nENTER': ['#b22a1e', '#f4ece0'], 'EMERGENCY\nEXIT': ['#2e7d4a', '#eaf6ec'], CONTAINMENT: ['#b22a1e', '#f4ece0'],
}
function signs(n: number): THREE.CanvasTexture {
  const im = canvas(n), g = im.g, w = n / 4, h = w / 2, N1 = makeFbm(64, 64, 4, 3, 61)
  SIGNS.forEach((s, k) => {
    const x = (k % 4) * w, y = Math.floor(k / 4) * h, [bg, ink] = SIGN_STYLE[s] ?? (s.startsWith('LEVEL') ? ['#d9a521', '#1a1408'] : s.startsWith('ZONE') ? ['#e8e4da', '#1d2420'] : ['#dcd8cc', '#22201c'])
    g.fillStyle = bg; g.fillRect(x + 2, y + 2, w - 4, h - 4)
    g.strokeStyle = ink; g.lineWidth = h * 0.05; g.strokeRect(x + h * 0.08, y + h * 0.08, w - h * 0.16, h - h * 0.16)
    if (bg === '#d9a521') { g.save(); g.beginPath(); g.rect(x + 2, y + 2, w - 4, h * 0.14); g.clip(); for (let i = -2; i < 14; i++) { g.fillStyle = '#1a1408'; g.beginPath(); g.moveTo(x + i * h * 0.3, y); g.lineTo(x + i * h * 0.3 + h * 0.15, y); g.lineTo(x + i * h * 0.3, y + h * 0.3); g.lineTo(x + i * h * 0.3 - h * 0.15, y + h * 0.3); g.fill() } g.restore() }
    const lines = s.split('\n'), fs = h * (lines.length > 1 ? 0.24 : 0.36)
    g.fillStyle = ink; g.font = `800 ${fs}px Gabarito, 'Arial Narrow', Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'
    lines.forEach((l, j) => g.fillText(l, x + w / 2, y + h / 2 + (j - (lines.length - 1) / 2) * fs * 1.1 + (bg === '#d9a521' ? h * 0.05 : 0), w * 0.86))
  })
  // age it all: grime and scratches over every sign
  const d = g.getImageData(0, 0, n, n)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = (y * n + x) * 4, k = 0.72 + N1[(y & 63) * 64 + (x & 63)] * 0.35; d.data[i] *= k; d.data[i + 1] *= k * 0.97; d.data[i + 2] *= k * 0.9 }
  g.putImageData(d, 0, 0)
  const t = tex(im, true, 4, false); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t
}

let cached: Textures | null = null
/** build (or reuse) every texture for a map's theme; `n` is the main resolution (512 desktop, 256 phones) */
export function textures(n: number, aniso: number, th: Theme): Textures {
  if (cached && cached.theme === th.id) return cached
  releaseTextures()
  return (cached = { theme: th.id, wall: wall(n, aniso, th), floor: floor(n, aniso, th), ceil: ceil(n >> 1, aniso, th), metal: metal(n >> 1, aniso), grime: grime(n >> 1, aniso), decals: decals(n * 2), signs: signs(n * 2) })
}
/** let the GPU copies go (leaving the mode); the canvases are rebuilt next time */
export function releaseTextures() {
  if (!cached) return
  const c = cached; cached = null
  for (const s of [c.wall, c.floor, c.ceil, c.metal]) { s.map.dispose(); s.normalMap.dispose(); s.roughnessMap.dispose() }
  for (const t of [c.grime, c.decals, c.signs]) t.dispose()
}
