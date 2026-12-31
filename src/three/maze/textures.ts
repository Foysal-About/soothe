// Site Umbra's surfaces, painted at start-up on canvases (no files): stained concrete walls with a chipped painted band,
// a tiled concrete floor, ceiling panels, rusted metal, grime, a decal atlas (blood, puddles, scrawled warnings) and a sign
// atlas. Every surface gets a normal map from its own height field, so the flashlight's raking light shows the relief.
import * as THREE from 'three'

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
export interface Textures { wall: Surf; floor: Surf; ceil: Surf; metal: Surf; grime: THREE.Texture; decals: THREE.Texture; signs: THREE.Texture; porcelain: THREE.Texture; skin: THREE.Texture }

/** walls: stained concrete above, a chipped slate-green painted band below with an ochre stripe, formwork seams, water streaks */
function wall(n: number, aniso: number): Surf {
  const N1 = makeFbm(n, n, 4, 6, 11), N2 = makeFbm(n, n, 16, 3, 12), CH = makeFbm(n, n, 24, 3, 13), ST = makeFbm(n, 1, 32, 3, 14)
  const hf = new Float32Array(n * n), rough = new Float32Array(n * n)
  const band = 0.33, stripe = 0.335
  const col = fill(n, n, (x, y, i) => {
    const v = 1 - y / n, nz = N1[i], fine = N2[i]
    // streaks run down from the ceiling and fade toward the floor
    const streak = sstep(0.55, 0.85, ST[x] + (fine - 0.5) * 0.2) * sstep(0.2, 1, v) * 0.35
    let r = 0.47 + (nz - 0.5) * 0.25 + (fine - 0.5) * 0.08 - streak * 0.3, g = r - 0.01, b = r - 0.025, h = nz * 0.6 + fine * 0.4, ro = 0.9 - streak * 0.35
    const seam = Math.min(Math.abs(v - 0.62), Math.abs(v - 0.92)) < 0.004 || x < 2 || x > n - 3
    if (seam) { r *= 0.6; g *= 0.6; b *= 0.6; h -= 0.5 }
    if (v < band) { // the painted band, chipped back to the concrete in places
      const chip = CH[i] > 0.66 + v * 0.3
      if (!chip) { r = 0.2 + (fine - 0.5) * 0.06; g = 0.26 + (fine - 0.5) * 0.06; b = 0.245 + (fine - 0.5) * 0.05; h = 0.75 + fine * 0.1; ro = 0.55 + nz * 0.2 } else h -= 0.25
      const scuff = sstep(0.62, 0.8, N2[i]) * sstep(0.18, 0, v) * 0.5; r -= scuff * 0.08; g -= scuff * 0.08; b -= scuff * 0.08
    } else if (v < stripe + 0.012) { r = 0.55; g = 0.43; b = 0.16; ro = 0.6; h = 0.8 } // the ochre line between paint and concrete
    if (v < 0.04) { r *= 0.5; g *= 0.5; b *= 0.5 } // dirt along the skirting
    hf[i] = h; rough[i] = ro
    return [r, g, b]
  })
  const R = fill(n, n, (_x, _y, i) => [rough[i], rough[i], rough[i]])
  return { map: tex(col, true, aniso), normalMap: tex(normals(hf, n, n, 3.2), false, aniso), roughnessMap: tex(R, false, aniso) }
}

/** the floor: three by three poured concrete slabs a cell, dark joints, stains, oil and cracks */
function floor(n: number, aniso: number): Surf {
  const N1 = makeFbm(n, n, 4, 6, 21), N2 = makeFbm(n, n, 32, 2, 22), S = makeFbm(n, n, 3, 4, 23)
  const hf = new Float32Array(n * n), rough = new Float32Array(n * n)
  // a few cracks: random walks drawn into a mask
  const crack = new Uint8Array(n * n); let s = 77
  const R = () => { s = (s * 1103515245 + 12345) >>> 0; return s / 4294967296 }
  for (let k = 0; k < 7; k++) { let x = R() * n, y = R() * n, a = R() * 6.28; for (let j = 0; j < n * 0.6; j++) { a += (R() - 0.5) * 0.6; x = (x + Math.cos(a) + n) % n; y = (y + Math.sin(a) + n) % n; crack[(y | 0) * n + (x | 0)] = 1 } }
  const col = fill(n, n, (x, y, i) => {
    const nz = N1[i], fine = N2[i], st = S[i], tile = n / 3, jx = x % tile, jy = y % tile
    const joint = Math.min(jx, jy, tile - jx, tile - jy) < 1.5
    const stain = sstep(0.55, 0.75, st), oil = sstep(0.72, 0.8, nz) * 0.6
    let r = 0.42 + (nz - 0.5) * 0.2 + (fine - 0.5) * 0.1, g = r - 0.015, b = r - 0.03, h = 0.6 + fine * 0.3 + nz * 0.1, ro = 0.85 - stain * 0.35 - oil * 0.4
    r -= stain * 0.12 + oil * 0.15; g -= stain * 0.11 + oil * 0.15; b -= stain * 0.09 + oil * 0.13
    if (joint) { r *= 0.45; g *= 0.45; b *= 0.45; h = 0.1; ro = 0.95 }
    if (crack[i]) { r *= 0.35; g *= 0.35; b *= 0.35; h = 0.05 }
    hf[i] = h; rough[i] = clamp(ro, 0.25, 1)
    return [r, g, b]
  })
  const Rg = fill(n, n, (_x, _y, i) => [rough[i], rough[i], rough[i]])
  return { map: tex(col, true, aniso), normalMap: tex(normals(hf, n, n, 2.6), false, aniso), roughnessMap: tex(Rg, false, aniso) }
}

/** the ceiling: dark concrete in two by two panels, water marks */
function ceil(n: number, aniso: number): Surf {
  const N1 = makeFbm(n, n, 4, 5, 31), W = makeFbm(n, n, 3, 3, 32)
  const hf = new Float32Array(n * n)
  const col = fill(n, n, (x, y, i) => {
    const p = n / 2, jx = x % p, jy = y % p, seam = Math.min(jx, jy, p - jx, p - jy) < 2, wet = sstep(0.6, 0.75, W[i])
    let v = 0.28 + (N1[i] - 0.5) * 0.15 - wet * 0.08; hf[i] = N1[i]
    if (seam) { v *= 0.5; hf[i] = 0 }
    return [v + wet * 0.03, v, v - 0.02]
  })
  const Rg = fill(n, n, () => [0.92, 0.92, 0.92])
  return { map: tex(col, true, aniso), normalMap: tex(normals(hf, n, n, 2), false, aniso), roughnessMap: tex(Rg, false, aniso) }
}

/** painted steel gone to rust at the edges and in blooms; its colour is multiplied by each prop's vertex colour */
function metal(n: number, aniso: number): Surf {
  const N1 = makeFbm(n, n, 4, 5, 41), N2 = makeFbm(n, n, 16, 3, 42)
  const hf = new Float32Array(n * n), rough = new Float32Array(n * n)
  const col = fill(n, n, (_x, _y, i) => {
    const rust = sstep(0.58, 0.72, N1[i] * 0.7 + N2[i] * 0.3)
    hf[i] = 0.6 - rust * 0.3 + N2[i] * 0.1; rough[i] = 0.45 + rust * 0.5
    const p = 0.82 + (N2[i] - 0.5) * 0.12
    return [p * (1 - rust) + 0.42 * rust, p * (1 - rust) + 0.22 * rust, p * (1 - rust) + 0.12 * rust]
  })
  const Rg = fill(n, n, (_x, _y, i) => [rough[i], rough[i], rough[i]])
  return { map: tex(col, true, aniso), normalMap: tex(normals(hf, n, n, 2.2), false, aniso), roughnessMap: tex(Rg, false, aniso) }
}

/** soft dirt (grey, multiplied by vertex colours) */
function grime(n: number, aniso: number) {
  const N1 = makeFbm(n, n, 4, 5, 51)
  return tex(fill(n, n, (_x, _y, i) => { const v = 0.72 + N1[i] * 0.35; return [v, v, v] }), true, aniso)
}

/* ---------------------------------------------------------------- the atlases ---------------------------------------------------------------- */

/** decal tiles (4×4 of the atlas): 0 splat, 1 splat, 2 drag smear, 3 puddle, 4 handprints, 5 drips, 6 scorch, 7 footprints, 8..11 scrawled warnings */
export const DECAL = { splat: 0, splat2: 1, smear: 2, puddle: 3, hands: 4, drips: 5, scorch: 6, steps: 7, write: 8 }
export const WRITING = ['DON\'T RUN', 'KEEP YOUR\nLIGHT ON IT', 'IT HEARS\nYOU', 'GO UP']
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
export const SIGNS = ['SECTOR A', 'SECTOR B', 'SECTOR C', 'SECTOR D', 'LEVEL 1\nCLEARANCE', 'LEVEL 2\nCLEARANCE', 'LEVEL 3\nCLEARANCE', 'SAFE ROOM', 'CAUTION', 'BIOHAZARD', 'AUTHORISED\nPERSONNEL ONLY', 'DANGER\nHIGH VOLTAGE', 'GENERATOR', 'EVACUATION\nLIFT', 'CONTAINMENT', 'DO NOT\nENTER', 'MEDICAL', 'LABORATORY', 'RECORDS', 'STORAGE', 'SERVERS', 'HOLDING', 'MAINTENANCE\nDUCT']
const SIGN_STYLE: Record<string, [string, string]> = { // background, ink
  'SAFE ROOM': ['#2e7d4a', '#eaf6ec'], CAUTION: ['#d9a521', '#1a1408'], BIOHAZARD: ['#d9a521', '#1a1408'], 'DANGER\nHIGH VOLTAGE': ['#b22a1e', '#f4ece0'],
  'DO NOT\nENTER': ['#b22a1e', '#f4ece0'], 'EVACUATION\nLIFT': ['#2e7d4a', '#eaf6ec'], CONTAINMENT: ['#b22a1e', '#f4ece0'],
}
function signs(n: number): THREE.CanvasTexture {
  const im = canvas(n), g = im.g, w = n / 4, h = w / 2, N1 = makeFbm(64, 64, 4, 3, 61)
  SIGNS.forEach((s, k) => {
    const x = (k % 4) * w, y = Math.floor(k / 4) * h, [bg, ink] = SIGN_STYLE[s] ?? (s.startsWith('LEVEL') ? ['#d9a521', '#1a1408'] : s.startsWith('SECTOR') ? ['#e8e4da', '#1d2420'] : ['#dcd8cc', '#22201c'])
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

/** E-09's glaze: off-white with fine dark crazing and grey grime in the creases */
function porcelain(n: number, aniso: number) {
  const N1 = makeFbm(n, n, 8, 3, 71), C = makeFbm(n, n, 6, 4, 72)
  return tex(fill(n, n, (_x, _y, i) => { const crack = Math.abs(C[i] - 0.5) < 0.012 ? 0.35 : 1, v = (0.86 + (N1[i] - 0.5) * 0.12) * crack; return [v, v * 0.98, v * 0.94] }), true, aniso)
}
/** waxy, mottled skin for the tall one and the crawler (tinted by their materials) */
function skin(n: number, aniso: number) {
  const N1 = makeFbm(n, n, 6, 5, 81), V = makeFbm(n, n, 10, 2, 82)
  return tex(fill(n, n, (_x, _y, i) => { const vein = Math.abs(V[i] - 0.5) < 0.02 ? 0.75 : 1, v = (0.75 + (N1[i] - 0.5) * 0.4) * vein; return [v, v * 0.95, v * 0.92] }), true, aniso)
}

let cached: Textures | null = null
/** build (or reuse) every texture; `n` is the main resolution (512 desktop, 256 phones) */
export function textures(n: number, aniso: number): Textures {
  if (cached) return cached
  return (cached = { wall: wall(n, aniso), floor: floor(n, aniso), ceil: ceil(n >> 1, aniso), metal: metal(n >> 1, aniso), grime: grime(n >> 1, aniso), decals: decals(n * 2), signs: signs(n * 2), porcelain: porcelain(n >> 1, aniso), skin: skin(n >> 1, aniso) })
}
/** let the GPU copies go (leaving the mode); the canvases are rebuilt next time */
export function releaseTextures() {
  if (!cached) return
  const c = cached; cached = null
  for (const s of [c.wall, c.floor, c.ceil, c.metal]) { s.map.dispose(); s.normalMap.dispose(); s.roughnessMap.dispose() }
  for (const t of [c.grime, c.decals, c.signs, c.porcelain, c.skin]) t.dispose()
}
