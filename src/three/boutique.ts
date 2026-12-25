// Linden Atelier: a clothes shop on the edge of Lindenbrook's green. A level pad under it, glass display windows with
// dressed mannequins, rails and shelves inside, a glass accessory case, changing rooms with mirrors, a counter with the
// shopkeeper behind it, warm pendant lights. Standing at a rail or shelf offers that part of the collection (App opens
// the shop panel); the building itself is one vertex-coloured mesh plus glass, so it costs a handful of draw calls.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { addFlat, roadDist, slope, waterLevel } from './terrain'
import { KEEP_CLEAR, NO_GRASS } from './landmarks'
import { VILLAGE, vWorld } from './village'
import type { Solid } from './vegetation'
import type { Slot } from '../character/real/catalog'
import { bodyFrom, type Body } from './npc/body'
import { PRESETS, variant } from '../character/proc/config'
import { idleFrame } from './charPreview'

const W = 10, D = 8, H = 3.6, DOOR = 1.0
/** the site: the quietest gap between two of the village's houses, on the ring just outside them, entrance to the green */
export const BOUTIQUE = (() => {
  let best = { th: Math.PI, score: 1e9 }
  for (const deg of [190, 242, 138, 294, 86]) {
    const th = (deg * Math.PI) / 180, c = vWorld(Math.sin(th) * 20.5, Math.cos(th) * 20.5)
    let sc = 0, bad = false
    for (let k = 0; k < 9; k++) { const a = k * 0.7, r = k ? 5.5 : 0, x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r; if (waterLevel(x, z) > -1e5 || roadDist(x, z) < 7) bad = true; sc += slope(x, z) }
    if (!bad && sc < best.score) best = { th, score: sc }
  }
  const c = vWorld(Math.sin(best.th) * 20.5, Math.cos(best.th) * 20.5), yaw = VILLAGE.yaw + best.th + Math.PI // +Z (the door) faces the well
  const y = addFlat(c.x, c.z, 6.6, 6)
  return { x: c.x, z: c.z, y, yaw }
})()
KEEP_CLEAR.push({ x: BOUTIQUE.x, z: BOUTIQUE.z, r: 8.5 })
export const bWorld = (lx: number, lz: number) => { const s = Math.sin(BOUTIQUE.yaw), c = Math.cos(BOUTIQUE.yaw); return { x: BOUTIQUE.x + lx * c + lz * s, z: BOUTIQUE.z - lx * s + lz * c } }
export const bLocal = (x: number, z: number) => { const dx = x - BOUTIQUE.x, dz = z - BOUTIQUE.z, s = Math.sin(BOUTIQUE.yaw), c = Math.cos(BOUTIQUE.yaw); return { lx: dx * c - dz * s, lz: dx * s + dz * c } }
export const inBoutique = (x: number, z: number) => { const l = bLocal(x, z); return Math.abs(l.lx) < W / 2 - 0.1 && Math.abs(l.lz) < D / 2 - 0.05 }
NO_GRASS.push((x, z) => { const l = bLocal(x, z); return Math.abs(l.lx) < W / 2 + 1.4 && Math.abs(l.lz) < D / 2 + 1.6 })

/** where the collection is browsed: a rail, a table, a shelf, the case, the changing rooms, the counter */
export interface ShopPoint { label: string; slot: Slot | 'all' | 'outfits'; lx: number; lz: number }
export const POINTS: ShopPoint[] = [
  { label: 'Browse tops', slot: 'top', lx: -3.7, lz: 2.4 },
  { label: 'Browse outerwear', slot: 'outer', lx: -3.7, lz: -0.4 },
  { label: 'Browse bottoms', slot: 'bottom', lx: -1.5, lz: 1.0 },
  { label: 'Browse shoes', slot: 'shoes', lx: 3.6, lz: 1.1 },
  { label: 'Browse accessories', slot: 'head', lx: 1.4, lz: -0.5 },
  { label: 'Changing room · your outfits', slot: 'outfits', lx: -3.2, lz: -2.1 },
  { label: 'Talk to Juniper · the whole shop', slot: 'all', lx: 3.0, lz: -2.3 },
]

// ---- geometry helpers (local frame, vertex colours)
const C = new THREE.Color()
function paint(g: THREE.BufferGeometry, col: string) {
  const n = g.attributes.position.count, a = new Float32Array(n * 3); C.set(col)
  for (let i = 0; i < n; i++) { a[i * 3] = C.r; a[i * 3 + 1] = C.g; a[i * 3 + 2] = C.b }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); if (g.attributes.uv) g.deleteAttribute('uv'); return g
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, col: string, ry = 0) => { const g = new THREE.BoxGeometry(w, h, d).toNonIndexed(); if (ry) g.rotateY(ry); return paint(g.translate(x, y, z), col) }
const cyl = (r0: number, r1: number, h: number, x: number, y: number, z: number, col: string, seg = 12) => paint(new THREE.CylinderGeometry(r0, r1, h, seg).toNonIndexed().translate(x, y, z), col)
const ball = (r: number, x: number, y: number, z: number, col: string, sx = 1, sy = 1, sz = 1) => paint(new THREE.SphereGeometry(r, 12, 8).toNonIndexed().scale(sx, sy, sz).translate(x, y, z), col)
const lathe = (pts: [number, number][], x: number, y: number, z: number, col: string, seg = 16) => paint(new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), seg).toNonIndexed().translate(x, y, z), col)

const GARMENTS = ['#b0573c', '#28344f', '#e8e1d2', '#5e6342', '#24221f', '#e3a1ad', '#a98356', '#7c8a6a', '#8ea6c2', '#5a1e2c', '#f1dd9a', '#9a9a98', '#1d5a45', '#c06a4c']
/** a mannequin on a stand, dressed in a long dress (her) or a coat over trousers (him) */
function mannequin(x: number, z: number, ry: number, her: boolean, c1: string, c2: string, out: THREE.BufferGeometry[]) {
  const g: THREE.BufferGeometry[] = [cyl(0.2, 0.22, 0.04, 0, 0.02, 0, '#2d2a28', 16), cyl(0.015, 0.015, 0.9, 0, 0.47, 0, '#b99556', 6)]
  const skin = '#ece4d8'
  g.push(lathe([[0, 1.75], [0.055, 1.72], [0.05, 1.6], [0.07, 1.55]], 0, 0, 0, skin), ball(0.1, 0, 1.78, 0.005, skin, 0.82, 1.05, 0.95))
  if (her) {
    g.push(lathe([[0.07, 1.54], [0.17, 1.47], [0.15, 1.35], [0.12, 1.2], [0.15, 1.1], [0.2, 0.95], [0.27, 0.6], [0.3, 0.42], [0.001, 0.42]], 0, 0, 0, c1, 22))
    g.push(cyl(0.122, 0.122, 0.035, 0, 1.2, 0, c2, 20))
  } else {
    g.push(lathe([[0.07, 1.55], [0.2, 1.47], [0.19, 1.3], [0.17, 1.1], [0.18, 0.92], [0.2, 0.84], [0.001, 0.84]], 0, 0, 0, c1, 22))
    for (const s of [-1, 1]) g.push(cyl(0.065, 0.055, 0.82, s * 0.085, 0.42, 0, c2, 10))
    g.push(box(0.02, 0.5, 0.012, 0, 1.25, 0.19, '#e8e1d2'))
  }
  for (const s of [-1, 1]) g.push(cyl(0.04, 0.032, 0.5, s * (her ? 0.19 : 0.23), 1.22, 0, her ? skin : c1, 8))
  const m = mergeGeometries(g)!; m.rotateY(ry); m.translate(x, 0, z); out.push(m)
}
/** a rail of hanging clothes along z at wall x */
function rail(x: number, z0: number, z1: number, seed: number, out: THREE.BufferGeometry[]) {
  out.push(cyl(0.018, 0.018, z1 - z0, 0, 0, 0, '#b99556', 8).rotateX(Math.PI / 2).translate(x, 1.72, (z0 + z1) / 2))
  for (const z of [z0, z1]) out.push(cyl(0.02, 0.02, 1.72, x, 0.86, z, '#3a3530', 8))
  const n = Math.floor((z1 - z0) / 0.13)
  for (let i = 0; i < n; i++) {
    const z = z0 + 0.1 + i * ((z1 - z0 - 0.2) / Math.max(1, n - 1)), col = GARMENTS[(i * 5 + seed) % GARMENTS.length], len = 0.62 + ((i * 7 + seed) % 4) * 0.12
    out.push(box(0.46, len, 0.035, x, 1.66 - len / 2, z, col, Math.PI / 2), box(0.36, 0.02, 0.01, x, 1.67, z, '#c8a86a', Math.PI / 2)) // the garment and its hanger
  }
}
function signTex() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const x = c.getContext('2d')!
  x.fillStyle = '#3f5b46'; x.fillRect(0, 0, 512, 128); x.strokeStyle = '#d9c08a'; x.lineWidth = 4; x.strokeRect(8, 8, 496, 112)
  x.fillStyle = '#f3e7c8'; x.font = 'italic 600 56px Lora, Georgia, serif'; x.textAlign = 'center'; x.fillText('Linden Atelier', 256, 70)
  x.font = '600 19px Gabarito, sans-serif'; x.fillStyle = '#d9c08a'; x.fillText('C L O T H E S   F O R   T W O', 256, 102)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t
}

export class Boutique {
  readonly group = new THREE.Group()
  readonly solids: Solid[] = []
  /** the player is inside (camera pulls in, walls fade, the roof lifts) */
  inside = false
  /** the browsing point the player stands at, if any */
  near: ShopPoint | null = null
  private walls: THREE.MeshLambertMaterial
  private roof: THREE.Mesh
  private glow: THREE.MeshBasicMaterial
  private lights: THREE.PointLight[] = []
  private keeper: Body | null = null
  private t = 0; private wave = 0; private greetT = -1e9; private wasIn = false
  /** a line to show (App shows it as a gentle message) */
  onSay?: (t: string) => void

  constructor() {
    const g = this.group, lit = new THREE.MeshLambertMaterial({ vertexColors: true }), y0 = BOUTIQUE.y
    g.position.set(BOUTIQUE.x, y0, BOUTIQUE.z); g.rotation.y = BOUTIQUE.yaw
    const shell: THREE.BufferGeometry[] = [], inner: THREE.BufferGeometry[] = []
    // floor: oak boards, a stone plinth reaching into the ground so no edge floats on the blended slope
    shell.push(box(W + 0.6, 1.2, D + 0.6, 0, -0.6, 0, '#a8a090'))
    for (let i = 0; i < 25; i++) inner.push(box(W - 0.2, 0.03, 0.31, 0, -0.004, -D / 2 + 0.25 + i * 0.315, ['#b98a5a', '#a87a4c', '#c4966a'][i % 3]))
    inner.push(box(3.2, 0.012, 2.2, 0.2, 0.014, 0.9, '#c9a9a0'), box(3.0, 0.014, 2.0, 0.2, 0.016, 0.9, '#e6d6c4')) // a rug
    // walls (their own material: they fade while you are inside); the front is glass either side of the doorway
    const wallCol = '#efe4d0', trim = '#3f5b46', wl: THREE.BufferGeometry[] = []
    wl.push(box(W, H, 0.2, 0, H / 2, -D / 2, wallCol), box(0.2, H, D, -W / 2, H / 2, 0, wallCol), box(0.2, H, D, W / 2, H / 2, 0, wallCol))
    wl.push(box(0.4, H, 0.2, -W / 2 + 0.2, H / 2, D / 2, wallCol), box(0.4, H, 0.2, W / 2 - 0.2, H / 2, D / 2, wallCol)) // front corners
    wl.push(box(W, H - 2.95, 0.22, 0, 2.95 + (H - 2.95) / 2, D / 2, wallCol), box(2 * DOOR + 0.04, 0.37, 0.22, 0, 2.765, D / 2, wallCol)) // over the windows and the door
    for (const s of [-1, 1]) wl.push(box(3.4, 0.45, 0.22, s * 2.9, 0.225, D / 2, wallCol), box(0.32, 2.5, 0.22, s * (DOOR + 0.16), 1.7, D / 2, wallCol))
    wl.push(box(W - 0.2, 0.06, 0.01, 0, 1.0, -D / 2 + 0.11, '#d9c9ae'), box(0.01, 0.06, D - 0.2, -W / 2 + 0.11, 1.0, 0, '#d9c9ae'), box(0.01, 0.06, D - 0.2, W / 2 - 0.11, 1.0, 0, '#d9c9ae')) // a picture rail inside
    wl.push(box(W - 0.2, 0.01, 0.02, 0, 0.12, -D / 2 + 0.11, '#7a6a52'))
    // exterior trim: plinth band, cornice, window frames, door frame, an awning in sage and cream stripes, potted bays
    shell.push(box(W + 0.3, 0.18, D + 0.3, 0, H + 0.02, 0, trim), box(W + 0.5, 0.08, D + 0.5, 0, H + 0.14, 0, '#d9c08a'))
    for (const s of [-1, 1]) {
      shell.push(box(3.5, 0.08, 0.14, s * 2.9, 0.47, D / 2 + 0.06, trim), box(3.5, 0.08, 0.14, s * 2.9, 2.93, D / 2 + 0.06, trim), box(0.08, 2.5, 0.14, s * 1.17, 1.7, D / 2 + 0.06, trim), box(0.08, 2.5, 0.14, s * 4.63, 1.7, D / 2 + 0.06, trim), box(0.05, 2.4, 0.1, s * 2.9, 1.7, D / 2 + 0.06, trim))
      shell.push(box(0.5, 0.5, 0.5, s * (DOOR + 0.85), 0.25, D / 2 + 0.7, '#5a4a3c'), ball(0.38, s * (DOOR + 0.85), 0.92, D / 2 + 0.7, '#4f7a45', 1, 1.15, 1), ball(0.25, s * (DOOR + 0.85), 1.35, D / 2 + 0.7, '#5b8a4d'))
      for (let k = 0; k < 9; k++) shell.push(box(0.4, 0.05, 1.1, s * (1.35 + k * 0.4), 3.05 - 0.02 * (k % 2), D / 2 + 0.6, k % 2 ? '#f4ecdc' : '#7c9a72'))
    }
    shell.push(box(0.12, 2.55, 0.16, -DOOR - 0.02, 1.27, D / 2 + 0.05, trim), box(0.12, 2.55, 0.16, DOOR + 0.02, 1.27, D / 2 + 0.05, trim), box(2 * DOOR + 0.3, 0.14, 0.16, 0, 2.58, D / 2 + 0.05, trim))
    shell.push(box(2 * DOOR + 0.4, 0.06, 0.6, 0, 0.03, D / 2 + 0.35, '#9a9488')) // the step at the door (flush with the pad)
    // inside: rails along the left wall, shoe shelves on the right, a round table, the glass case, changing rooms, the counter
    rail(-4.55, 1.4, 3.5, 1, inner); rail(-4.55, -1.6, 0.7, 6, inner)
    inner.push(cyl(0.72, 0.72, 0.05, -1.5, 0.8, 1.0, '#e8dcc4', 24), cyl(0.06, 0.18, 0.78, -1.5, 0.39, 1.0, '#3a3530', 10))
    for (let k = 0; k < 6; k++) { const a = k * 1.05, x = -1.5 + Math.cos(a) * 0.42, z = 1.0 + Math.sin(a) * 0.42; for (let j = 0; j < 3; j++) inner.push(box(0.3, 0.05, 0.24, x, 0.85 + j * 0.05, z, GARMENTS[(k * 3 + j) % GARMENTS.length], a)) } // folded jeans, knits and tees
    for (let k = 0; k < 4; k++) { // shoe shelves
      inner.push(box(0.36, 0.03, 2.8, 4.7, 0.35 + k * 0.42, 1.1, '#c4966a'))
      for (let i = 0; i < 6; i++) { const z = -0.1 + i * 0.47, col = ['#f1efea', '#4a2e1c', '#1d1c1b', '#7a2f3c', '#a8774a', '#d9b8a0'][(i + k * 2) % 6]; for (const dz of [-0.06, 0.06]) inner.push(box(0.24, 0.08, 0.09, 4.66, 0.41 + k * 0.42, z + dz, col), box(0.08, 0.06, 0.09, 4.74, 0.47 + k * 0.42, z + dz, col)) }
    }
    inner.push(box(0.04, 1.8, 2.9, 4.88, 0.95, 1.1, '#e8dcc4'))
    inner.push(box(1.6, 0.85, 0.7, 1.4, 0.425, -0.5, '#3f5b46'), box(1.66, 0.05, 0.76, 1.4, 0.875, -0.5, '#d9c08a')) // the case's cabinet
    for (let i = 0; i < 5; i++) inner.push(box(0.16, 0.025, 0.06, 0.9 + i * 0.25, 0.92, -0.62, '#141414'), cyl(0.03, 0.03, 0.01, 0.9 + i * 0.25, 0.915, -0.36, i % 2 ? '#c9ccd1' : '#d4b06a', 14))
    for (const x of [-4.9, -3.25, -1.6]) inner.push(box(0.08, 2.3, 1.4, x, 1.15, -3.25, '#e8dcc4')) // changing-room partitions
    for (const x of [-4.05, -2.4]) inner.push(box(0.8, 1.9, 0.02, x, 1.1, -3.88, '#cfd9df'), box(0.86, 1.96, 0.03, x, 1.1, -3.89, '#b99556'), cyl(0.012, 0.012, 1.65, 0, 0, 0, '#b99556', 6).rotateZ(Math.PI / 2).translate(x, 2.28, -2.6)) // mirrors and curtain rods
    for (const x of [-4.05, -2.4]) for (let k = 0; k < 7; k++) inner.push(box(0.12, 2.0, 0.05, x - 0.62 + k * 0.12 + (k > 2 ? 0.6 : 0), 1.2, -2.58 + (k % 2) * 0.03, '#6f3a44')) // curtains, drawn back
    inner.push(box(2.6, 1.0, 0.6, 3.0, 0.5, -3.1, '#3f5b46'), box(2.7, 0.05, 0.7, 3.0, 1.02, -3.1, '#d9c08a'), box(0.3, 0.2, 0.25, 2.3, 1.15, -3.15, '#2a2826'), cyl(0.06, 0.05, 0.22, 3.8, 1.15, -3.1, '#e8e4dc', 10), ball(0.12, 3.8, 1.36, -3.1, '#e86a8a', 1, 0.8, 1)) // counter, register, a vase of flowers
    inner.push(box(0.9, 2.0, 0.03, 0.5, 1.15, -3.88, '#cfd9df'), box(0.98, 2.08, 0.04, 0.5, 1.15, -3.9, '#b99556')) // the tall mirror
    // mannequins: two in the windows, a pair by the table
    mannequin(-2.9, 3.35, 0, true, '#a3202c', '#d9c08a', inner); mannequin(2.9, 3.35, 0, false, '#a98356', '#28344f', inner)
    mannequin(0.9, 1.7, 0.4, true, '#1d5a45', '#e3cfae', inner); mannequin(1.7, 1.9, -0.3, false, '#1c1a19', '#4f6a8f', inner)
    // pendant lamps
    const lamps: [number, number][] = [[-2.2, 1.2], [1.2, 0.4], [2.6, -2.6], [-3.2, -2.0]]
    for (const [x, z] of lamps) inner.push(cyl(0.006, 0.006, 0.8, x, H - 0.4, z, '#2a2826', 4), lathe([[0.02, 0.24], [0.18, 0.02], [0.17, 0.0]], x, H - 1.05, z, '#b99556', 16))
    const mesh = new THREE.Mesh(mergeGeometries([...shell, ...inner])!, lit); mesh.castShadow = true; mesh.receiveShadow = true; g.add(mesh)
    this.walls = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: false })
    const wm = new THREE.Mesh(mergeGeometries(wl)!, this.walls); wm.castShadow = true; wm.receiveShadow = true; g.add(wm)
    this.glow = new THREE.MeshBasicMaterial({ color: '#fff1d0' })
    const globes = mergeGeometries(lamps.map(([x, z]) => new THREE.SphereGeometry(0.07, 10, 8).translate(x, H - 1.06, z)))!
    g.add(new THREE.Mesh(globes, this.glow))
    // the roof (lifted away while you are inside) and the sign
    this.roof = new THREE.Mesh(box(W + 0.3, 0.2, D + 0.3, 0, H + 0.12, 0, '#8a8478'), lit); this.roof.castShadow = true; g.add(this.roof)
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 0.62), new THREE.MeshLambertMaterial({ map: signTex() })); sign.position.set(0, 3.32, D / 2 + 0.13); g.add(sign)
    // glass: the display windows and the case lid
    const glass = new THREE.MeshPhysicalMaterial({ color: '#dfeeee', transparent: true, opacity: 0.18, roughness: 0.05, metalness: 0, depthWrite: false, side: THREE.DoubleSide })
    const panes = mergeGeometries([new THREE.PlaneGeometry(3.42, 2.42).translate(-2.9, 1.7, D / 2 + 0.02), new THREE.PlaneGeometry(3.42, 2.42).translate(2.9, 1.7, D / 2 + 0.02), new THREE.BoxGeometry(1.56, 0.3, 0.66).translate(1.4, 1.05, -0.5)].map((x) => x.toNonIndexed()))!
    const pm = new THREE.Mesh(panes, glass); pm.renderOrder = 3; g.add(pm)
    { const l = new THREE.PointLight('#ffd9a0', 0, 11, 1.4); l.position.set(0, H - 1.0, -0.6); g.add(l); this.lights.push(l) } // one light: every point light in the scene costs every lit material
    g.traverse((o) => { o.matrixAutoUpdate = true })

    // colliders: walls (the doorway open), rails, the table, case, mannequins, partitions, the counter
    const S = (lx: number, lz: number, r: number) => { const p = bWorld(lx, lz); this.solids.push({ x: p.x, z: p.z, r }) }
    for (let x = -W / 2; x <= W / 2 + 0.01; x += 0.45) { S(x, -D / 2, 0.28); if (Math.abs(x) > DOOR + 0.25) S(x, D / 2, 0.28) }
    for (let z = -D / 2; z <= D / 2 + 0.01; z += 0.45) { S(-W / 2, z, 0.28); S(W / 2, z, 0.28) }
    for (let z = 1.4; z <= 3.5; z += 0.5) S(-4.5, z, 0.32)
    for (let z = -1.6; z <= 0.7; z += 0.5) S(-4.5, z, 0.32)
    S(-1.5, 1.0, 0.78); S(1.0, -0.5, 0.42); S(1.8, -0.5, 0.42); S(0.9, 1.7, 0.3); S(1.7, 1.9, 0.3); S(-2.9, 3.35, 0.3); S(2.9, 3.35, 0.3)
    for (let z = -0.2; z <= 2.5; z += 0.45) S(4.65, z, 0.25)
    for (const x of [-4.9, -3.25, -1.6]) for (const z of [-3.8, -3.3, -2.75]) S(x, z, 0.12)
    for (const x of [2.0, 3.0, 4.0]) S(x, -3.1, 0.42)
  }

  /** build the shopkeeper the first time someone comes near (a procedural body: no files, a few milliseconds) */
  private ensureKeeper() {
    if (this.keeper) return
    const k = bodyFrom(variant(PRESETS.cg, { id: 'keeper', hair: { style: 'bun', color: '#3a2a22', tip: '#5a4232', length: 1, fringe: false }, top: { style: 'sweater', color: '#7c9a72', trim: '#efe4d0', oversize: 0.2, pocket: false }, bottom: { style: 'skirt', color: '#3a3836', length: 0.9 }, shoes: { style: 'flat', color: '#4a2e1c', sole: '#2a1d15', accent: '#d9c08a' }, accessories: ['glasses', 'earrings'], eyes: { ...PRESETS.cg.eyes, iris: '#5a4a32' } }))
    const p = bWorld(3.0, -3.6); k.rig.root.position.set(p.x, BOUTIQUE.y, p.z); k.rig.root.rotation.y = BOUTIQUE.yaw
    k.shadows(true); this.group.parent?.add(k.rig.root); this.keeper = k
  }

  update(dt: number, px: number, pz: number, active: boolean, night: number) {
    this.t += dt
    const d = Math.hypot(px - BOUTIQUE.x, pz - BOUTIQUE.z)
    this.inside = active && inBoutique(px, pz)
    // walls fade and the roof lifts while you are inside, so the close camera sees the room
    const want = this.inside ? 0.22 : 1
    if (want < 1 !== this.walls.transparent) { this.walls.transparent = want < 1; this.walls.depthWrite = want >= 1; this.walls.needsUpdate = true }
    this.walls.opacity += (want - this.walls.opacity) * Math.min(1, dt * 6)
    this.roof.visible = !this.inside
    const warm = Math.max(this.inside ? 0.85 : 0, night) * (d < 40 ? 1 : 0)
    for (const l of this.lights) l.intensity = warm * 3
    this.glow.color.set('#cfc6b4').lerp(new THREE.Color('#ffe7b8'), Math.max(warm, 0.35))
    // the browsing point you stand at
    this.near = null
    if (this.inside) { const l = bLocal(px, pz); let best = 1.7; for (const p of POINTS) { const dd = Math.hypot(l.lx - p.lx, l.lz - p.lz); if (dd < best) { best = dd; this.near = p } } }
    // the shopkeeper: built when someone is near, faces you while you are in, waves when you come through the door
    if (d < 70 && active) this.ensureKeeper()
    const k = this.keeper?.rig
    if (k) {
      k.root.visible = d < 90
      if (this.inside && !this.wasIn) {
        if (this.t - this.greetT > 120) { this.greetT = this.t; this.wave = 0.01; this.onSay?.('Juniper looks up from the counter: "Welcome to Linden Atelier. Take your time, try anything on."') }
      }
      this.wasIn = this.inside
      if (k.root.visible) {
        const target = this.inside ? Math.atan2(px - k.root.position.x, pz - k.root.position.z) : BOUTIQUE.yaw
        let dy = target - k.root.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); k.root.rotation.y += dy * Math.min(1, dt * 3)
        if (this.wave > 0) { this.wave += dt; if (this.wave > 2.6) this.wave = 0 }
        k.apply(idleFrame(this.t, dt, this.wave > 0 ? { n: 'wave', t: this.wave, d: 2.6 } : null)); this.keeper!.sync()
      }
    }
  }
}
