import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { COTTAGE, COTTAGE_K, COTTAGE_KV, COTTAGE_LIFT, cottageLocal, cottageWorld, inCottage } from './landmarks'
import { rng } from './noise'
import { buildAnnex, buildWing } from './annex'
import { buildGameRoom } from './gameroom'
import { Coffee } from './coffee'
import { Cooking } from './cooking'
import { height, pathDist } from './terrain'
import type { Quality, Solid } from './vegetation'

const lam = (o: THREE.MeshLambertMaterialParameters) => new THREE.MeshLambertMaterial(o)
const at = <T extends THREE.Object3D>(m: T, x: number, y: number, z: number) => { m.position.set(x, y, z); return m }
function paint(g: THREE.BufferGeometry, hex: string) {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g
}
/** merge parts, each [geometry, colour]; the result is vertex-coloured, so one material draws them all */
const merged = (parts: [THREE.BufferGeometry, string][]) => mergeGeometries(parts.map(([g, c]) => paint(g.index ? g.toNonIndexed() : g, c)))!
/** a box centred at x,y,z */
const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)

// seat geometry shared with garden.ts's Bench: seat top 0.45, the two seats at x = -0.42 and 0.42, half width 0.93
const TOP = 0.45

/* ------------------------------------------------------------------ furniture (bench-local frames: seat at the origin, +Z is where the sitter looks) ------------------------------------------------------------------ */

function furniture(parts: [THREE.BufferGeometry, string][]) {
  const m = new THREE.Mesh(merged(parts), lam({ vertexColors: true })); m.castShadow = true; m.receiveShadow = true
  const g = new THREE.Group(); g.add(m); return g
}

/** a porch bench: pale painted slats, a high back and chunky arms */
export function porchBenchMesh() {
  const wood = '#d9c3a0', paintW = '#f4ece0'
  const p: [THREE.BufferGeometry, string][] = [[box(1.9, 0.05, 0.62, 0, TOP - 0.025, 0.02), wood], [box(1.9, 0.45, 0.05, 0, 0.78, -0.3).rotateX(-0.12), wood]]
  for (const x of [-0.9, 0.9]) { p.push([box(0.07, TOP - 0.05, 0.6, x, (TOP - 0.05) / 2, 0.02), paintW], [box(0.09, 0.05, 0.62, x, 0.64, 0.0), paintW], [box(0.06, 0.62, 0.06, x, 0.74, -0.28), paintW]) }
  p.push([box(0.5, 0.1, 0.36, -0.5, TOP + 0.05, 0.02), '#e6a9a9'], [box(0.5, 0.1, 0.36, 0.5, TOP + 0.05, 0.02), '#b9cfa8']) // two cushions
  return furniture(p)
}

/** a deep two-seat sofa in old rose velvet on dark oak feet */
export function sofaMesh() {
  const fabric = '#9a5a4e', dark = '#7d4438', wood = '#4f3220'
  const p: [THREE.BufferGeometry, string][] = [
    [box(2.0, 0.22, 0.78, 0, TOP - 0.26, -0.04), dark], [box(0.86, 0.14, 0.66, -0.45, TOP - 0.07, 0.0), fabric], [box(0.86, 0.14, 0.66, 0.45, TOP - 0.07, 0.0), fabric],
    [box(2.0, 0.5, 0.2, 0, 0.62, -0.36), fabric], [box(0.2, 0.34, 0.78, -1.0, 0.5, -0.04), dark], [box(0.2, 0.34, 0.78, 1.0, 0.5, -0.04), dark],
    [box(0.4, 0.34, 0.12, -0.45, 0.6, -0.24).rotateX(-0.2), '#e4a9a0'], [box(0.4, 0.34, 0.12, 0.5, 0.6, -0.24).rotateX(-0.2), '#a9c3b0'],
  ]
  for (const x of [-0.9, 0.9]) for (const z of [-0.3, 0.26]) p.push([box(0.07, 0.1, 0.07, x, 0.05, z), wood])
  const g = furniture(p)
  const throwB = new THREE.Mesh(merged([[box(1.0, 0.04, 0.5, 0, 0, 0), '#c9824f'], [box(1.0, 0.045, 0.1, 0, 0.002, 0.12), '#f2d7a8']]), lam({ vertexColors: true })) // a folded blanket
  throwB.position.set(0.4, TOP + 0.02, 0.05); throwB.rotation.y = 0.15; throwB.castShadow = true; g.add(throwB)
  return g
}

/** a double bed seen from its edge: the mattress runs away from the sitter (-Z) to the wall, the head at the +x end */
export function bedMesh() {
  const wood = '#8a6544', linen = '#f1e8d8', quilt = '#c58f8a', band = '#e7c6a1'
  const p: [THREE.BufferGeometry, string][] = [
    [box(2.0, 0.2, 1.5, 0, 0.2, -0.75), wood], [box(1.94, 0.2, 1.44, 0, 0.35, -0.75), linen],
    [box(0.1, 1.0, 1.5, 1.0, 0.55, -0.75), wood], [box(0.08, 0.5, 1.5, -1.0, 0.35, -0.75), wood],
    [box(1.2, 0.07, 1.46, -0.38, 0.48, -0.75), quilt], [box(1.2, 0.075, 0.18, -0.38, 0.485, -0.4), band], [box(1.2, 0.075, 0.18, -0.38, 0.485, -1.05), band],
    [box(0.42, 0.12, 0.62, 0.72, 0.52, -0.38).rotateZ(0.05), '#fbf6ee'], [box(0.42, 0.12, 0.62, 0.72, 0.52, -1.12).rotateZ(0.05), '#fbf6ee'],
  ]
  return furniture(p)
}

/* ------------------------------------------------------------------ textures ------------------------------------------------------------------ */

function canvasTex(w: number, h: number, draw: (x: CanvasRenderingContext2D) => void, rep: [number, number] = [1, 1]) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...rep); t.anisotropy = 4; return t
}
/** horizontal boards: a warm wood tone with fine grooves */
const boards = (base: string, groove: string, n = 8) => canvasTex(64, 128, (x) => {
  x.fillStyle = base; x.fillRect(0, 0, 64, 128)
  for (let i = 0; i < n; i++) { const y = (i * 128) / n; x.fillStyle = groove; x.fillRect(0, y, 64, 2); x.fillStyle = `rgba(255,240,210,${0.05 + (i % 3) * 0.03})`; x.fillRect(0, y + 3, 64, 128 / n - 5) }
})
const shingles = () => canvasTex(128, 128, (x) => {
  x.fillStyle = '#7d4b3d'; x.fillRect(0, 0, 128, 128)
  for (let r = 0; r < 8; r++) for (let c = -1; c < 5; c++) {
    const ox = (r % 2) * 16, tone = 0.88 + ((r * 7 + c * 13) % 5) * 0.045
    x.fillStyle = `rgb(${125 * tone | 0},${72 * tone | 0},${60 * tone | 0})`; x.fillRect(c * 32 + ox + 1, r * 16 + 1, 30, 14)
  }
})
/** old timber framing: limewashed plaster panels between dark oak beams, with a brace in each panel */
const timber = () => canvasTex(128, 128, (x) => {
  x.fillStyle = '#efe3c6'; x.fillRect(0, 0, 128, 128)
  for (let i = 0; i < 260; i++) { x.fillStyle = `rgba(${150 + (i % 5) * 12},${130 + (i % 7) * 8},100,.08)`; x.fillRect((i * 37) % 128, (i * 61) % 128, 3 + (i % 4), 2 + (i % 3)) }
  x.fillStyle = '#5a3b26'; x.fillRect(0, 0, 9, 128); x.fillRect(119, 0, 9, 128); x.fillRect(0, 0, 128, 7); x.fillRect(0, 121, 128, 7); x.fillRect(0, 60, 128, 8)
  x.strokeStyle = '#5a3b26'; x.lineWidth = 8; x.beginPath(); x.moveTo(6, 122); x.lineTo(122, 66); x.stroke()
  x.fillStyle = 'rgba(0,0,0,.18)'; for (const y of [7, 68]) x.fillRect(9, y, 110, 2)
})
/** inside: sage striped wallpaper with tiny cream flowers over an oak wainscot and chair rail */
const wallpaper = () => canvasTex(128, 256, (x) => {
  x.fillStyle = '#dfe2c9'; x.fillRect(0, 0, 128, 256)
  for (let i = 0; i < 4; i++) { x.fillStyle = 'rgba(160,175,135,.45)'; x.fillRect(i * 32 + 4, 0, 10, 256) }
  for (let r = 0; r < 9; r++) for (let c = 0; c < 4; c++) { x.fillStyle = r % 2 ? '#f6efdc' : '#e8b7a5'; x.beginPath(); x.arc(c * 32 + 23 + (r % 2) * 4, r * 18 + 10, 2.6, 0, 7); x.fill() }
  x.fillStyle = '#7a5032'; x.fillRect(0, 168, 128, 88); x.fillStyle = '#5a3b26'; x.fillRect(0, 164, 128, 8)
  for (let c = 0; c < 4; c++) { x.strokeStyle = 'rgba(40,22,10,.55)'; x.lineWidth = 3; x.strokeRect(c * 32 + 5, 182, 22, 62) }
}, [5, 1])
function uv(g: THREE.BufferGeometry, u: number, v: number) { const a = g.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, a.getX(i) * u, a.getY(i) * v); return g }

/* ------------------------------------------------------------------ the cottage ------------------------------------------------------------------ */

const WX = 2.8, WZ = 2.3, WH = 2.5, TH = 0.3, FRONT_H = 3.29, RIDGE_Z = 0.75, RIDGE_Y = 4.1, EAVE_Y = 2.35
const DOOR = { x: 1.0, w: 1.2, h: 2.2 }
const glowTex = (() => { let t: THREE.Texture | null = null; return () => t ??= canvasTex(64, 64, (x) => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,214,140,1)'); g.addColorStop(0.35, 'rgba(255,176,90,.45)'); g.addColorStop(1, 'rgba(255,150,60,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64) }) })()

const puffTex = (() => { let t: THREE.Texture | null = null; return () => t ??= canvasTex(64, 64, (x) => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,.9)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64) }) })()

export class Cottage {
  readonly group = new THREE.Group()     // positioned and turned at the cottage; everything inside is in its local frame
  readonly solids: Solid[] = []
  inside = false
  private walls: THREE.Mesh[] = []; private wallMat: THREE.MeshLambertMaterial
  private roof = new THREE.Group()
  private door: THREE.Object3D
  /** for the sounds: how far the door stands open (0..1), where it is, where the hearth is and whether it burns */
  doorOpen = 0; readonly doorPos = new THREE.Vector3(); readonly fireAt = new THREE.Vector3(); fireLit = false
  private fire: THREE.PointLight; private flames: THREE.Sprite[] = []; private smoke: THREE.Sprite[] = []
  private glows: { s: THREE.Sprite; base: number }[] = []; private lit: THREE.MeshBasicMaterial[] = []
  private night = 0; private t = 0
  private fade = 0
  private lamp!: THREE.PointLight
  private annex!: { tick(t: number): void }
  private room!: { tick(t: number, inRoom: boolean, near: boolean): void }

  constructor(q: Quality) {
    const G = this.group; G.position.set(COTTAGE.x, COTTAGE.y, COTTAGE.z); G.rotation.y = COTTAGE.yaw; G.scale.set(COTTAGE_K, COTTAGE_KV, COTTAGE_K)
    const tall: THREE.Object3D[] = [], S = COTTAGE_LIFT // structure that rises for the high ceilings (see the end)
    const R = rng(77)
    const wood = timber(), woodIn = wallpaper(), floorT = boards('#94613b', 'rgba(40,20,8,.7)', 6)
    this.wallMat = lam({ map: wood })
    const inner = lam({ map: woodIn }), white = lam({ color: '#f6efe3' }), trim = lam({ color: '#f3ead9' })
    const part = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, shadow = true) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = shadow; m.receiveShadow = true; G.add(m); return m
    }

    // --- floor, porch deck, stone footing
    part(uv(box(WX * 2, 0.1, WZ * 2, 0, -0.04, 0), 3, 3), lam({ map: floorT }), 0, 0, 0, false)
    part(uv(box(WX * 2 + 0.2, 0.1, 1.7, 0, -0.04, WZ + 0.75), 3, 1), lam({ map: floorT }), 0, 0, 0, false)
    const stone = lam({ color: '#a9a49a' })
    part(box(WX * 2 + 0.4, 0.22, 0.36, 0, 0.03, 0), stone, 0, 0, -WZ, false)
    for (const sx of [-1, 1]) part(box(0.36, 0.22, WZ * 2 + 0.2, 0, 0.03, 0), stone, sx * WX, 0, 0, false)
    for (const x of [-1, 1]) part(box(0.34, 0.2, 0.34), stone, x * (WX - 0.1), 0.02, WZ + 1.55, false)

    // --- walls (exterior boards, a cream lining on the inside). The front has a doorway at DOOR.x.
    const wall = (x0: number, x1: number, y0: number, y1: number, z: number, side: 'x' | 'z', inSign = -Math.sign(z)) => { // inSign: which side the room (and the lining) is on
      const w = x1 - x0, h = y1 - y0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
      const g = side === 'z' ? uv(box(w, h, TH), w / 1.6, h / 1.6) : uv(box(TH, h, w), w / 1.6, h / 1.6)
      const m = side === 'z' ? part(g, this.wallMat, cx, cy, z) : part(g, this.wallMat, z, cy, cx)
      this.walls.push(m)
      const lin = side === 'z' ? part(box(w, h, 0.03), inner, cx, cy, z + inSign * (TH / 2 + 0.015), false) : part(box(0.03, h, w), inner, z + inSign * (TH / 2 + 0.015), cy, cx, false)
      lin.receiveShadow = true; tall.push(lin)
    }
    const dl = DOOR.x - DOOR.w / 2, dr = DOOR.x + DOOR.w / 2
    wall(-WX, -0.3, 0, WH, -WZ, 'z'); wall(0.7, WX, 0, WH, -WZ, 'z'); wall(-0.3, 0.7, 2.2 / S, WH, -WZ, 'z') // back, with a doorway into the wing
    wall(-WZ, WZ, 0, WH, WX, 'x')
    wall(-WZ, -1.7, 0, WH, -WX, 'x'); wall(-0.7, WZ, 0, WH, -WX, 'x'); wall(-1.7, -0.7, 2.2 / S, WH, -WX, 'x') // left wall opens into the annex
    wall(-WX, dl, 0, FRONT_H, WZ, 'z'); wall(dr, WX, 0, FRONT_H, WZ, 'z'); wall(dl, dr, DOOR.h / S, FRONT_H, WZ, 'z') // front around the doorway
    // gables: the part of each end wall between the eaves line and the roof
    for (const sx of [-1, 1]) {
      const sh = new THREE.Shape(); const sl = (EAVE_Y + 0.157)
      sh.moveTo(-WZ, WH); sh.lineTo(WZ, WH); sh.lineTo(WZ, RIDGE_Y - (WZ - RIDGE_Z) * 0.522); sh.lineTo(RIDGE_Z, RIDGE_Y); sh.lineTo(-WZ, sl)
      const g = new THREE.ExtrudeGeometry(sh, { depth: TH, bevelEnabled: false }); g.rotateY(-Math.PI / 2); g.translate(sx > 0 ? WX + TH / 2 : -WX + TH / 2, 0, 0)
      const m = part(uv(g, 0.6, 0.6), this.wallMat, 0, 0, 0); this.walls.push(m)
    }

    // --- the door: a plank door on a hinge, with a brass knob; it swings open as someone nears
    const doorG = new THREE.Group(); doorG.position.set(dl + 0.02, 0, WZ); G.add(doorG); this.door = doorG
    const leaf = new THREE.Mesh(uv(box(DOOR.w - 0.04, DOOR.h - 0.02, 0.06, (DOOR.w - 0.04) / 2, DOOR.h / 2, 0), 1, 2), lam({ map: boards('#7e5a3c', 'rgba(30,15,5,.6)', 7) })); leaf.castShadow = true; doorG.add(leaf)
    doorG.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), lam({ color: '#d8b04a' })), DOOR.w - 0.18, 1.05, 0.06))
    part(box(DOOR.w + 0.14, 0.08, 0.4), trim, DOOR.x, DOOR.h + 0.05, WZ, false)
    for (const sx of [-1, 1]) part(box(0.08, DOOR.h, 0.38), trim, DOOR.x + sx * (DOOR.w / 2 + 0.03), DOOR.h / 2, WZ, false)
    part(box(DOOR.w + 0.5, 0.04, 0.5), stone, DOOR.x, 0.02, WZ + 0.3, false) // threshold stone

    // --- windows: white frames, warm glowing panes (they brighten at dusk), flower boxes, shutters
    const paneMat = new THREE.MeshBasicMaterial({ color: '#f6d9a0' }); this.lit.push(paneMat)
    const win = (side: 'z+' | 'z-' | 'x+' | 'x-', c: number, w: number, h: number, y: number) => {
      const wg = new THREE.Group()
      const t = 0.07
      wg.add(new THREE.Mesh(box(w, h, 0.02), paneMat))
      for (const [bw, bh, bx, by] of [[w + 0.14, t, 0, h / 2 + t / 2], [w + 0.14, t, 0, -h / 2 - t / 2], [t, h, -w / 2 - t / 2, 0], [t, h, w / 2 + t / 2, 0], [t * 0.6, h, 0, 0], [w, t * 0.6, 0, 0]] as const) {
        const f = new THREE.Mesh(box(bw, bh, 0.06, bx, by, 0.02), white); f.castShadow = false; wg.add(f)
      }
      // shutters, and a window box with flowers on the outside
      for (const sx of [-1, 1]) wg.add(at(new THREE.Mesh(uv(box(w / 2 - 0.02, h + 0.08, 0.04), 1, 2), lam({ color: '#6f9a86' })), sx * (w / 2 + w / 4 + 0.12), 0, 0.03))
      wg.add(at(new THREE.Mesh(box(w + 0.1, 0.13, 0.2), lam({ color: '#8a6544' })), 0, -h / 2 - 0.17, 0.12))
      for (let i = 0; i < 7; i++) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.06 + R() * 0.03, 6, 5), lam({ color: ['#f06d8a', '#ffd166', '#fff3e6', '#b58cf0', '#ff9a6b'][i % 5] })); wg.add(at(b, -w / 2 + 0.08 + i * ((w - 0.16) / 6), -h / 2 - 0.06, 0.15)) }
      // curtains on the inside: a rod, a valance and two gathered panels, tied back
      const cur = lam({ color: '#e7b3ac' }), tie = lam({ color: '#c98b78' })
      for (const sx of [-1, 1]) {
        wg.add(at(new THREE.Mesh(box(0.34, h + 0.5, 0.05), cur), sx * (w / 2 + 0.02), -0.05, -0.36))
        wg.add(at(new THREE.Mesh(box(0.4, 0.06, 0.07), tie), sx * (w / 2 + 0.02), -0.12, -0.36))
        wg.add(at(new THREE.Mesh(box(0.26, h + 0.5, 0.04), lam({ color: '#f4e4d0' })), sx * (w / 2 - 0.2), -0.05, -0.34)) // a lighter inner fold
      }
      wg.add(at(new THREE.Mesh(box(w + 0.6, 0.15, 0.07), cur), 0, h / 2 + 0.22, -0.37))
      wg.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, w + 0.7, 6).rotateZ(Math.PI / 2), lam({ color: '#6b4a30' })), 0, h / 2 + 0.31, -0.37))
      if (side === 'z+') { wg.position.set(c, y, WZ + TH / 2 + 0.01) }
      else if (side === 'z-') { wg.position.set(c, y, -WZ - TH / 2 - 0.01); wg.rotation.y = Math.PI }
      else if (side === 'x+') { wg.position.set(WX + TH / 2 + 0.01, y, c); wg.rotation.y = Math.PI / 2 }
      else { wg.position.set(-WX - TH / 2 - 0.01, y, c); wg.rotation.y = -Math.PI / 2 }
      G.add(wg)
    }
    win('z+', -1.5, 0.9, 1.0, 1.45); win('x+', 1.3, 0.8, 0.9, 1.5)
    for (let i = 0; i < 14; i++) R() // the left and back windows (now inside the annex and the wing hall) are gone; burn their flower draws so the seeded garden stays the same

    // --- roof: two shingled slopes with a ridge cap, the front one reaching out over the porch
    const roofMat = lam({ map: shingles(), side: THREE.DoubleSide })
    const slope = Math.atan(1.75 / 3.35)
    for (const front of [false, true]) {
      // the back slope stops over the back wall: the wing covers that side, and an overhang poked out through the wing's side walls
      const run = front ? 3.35 : RIDGE_Z + WZ, len = Math.hypot(run, run * 1.75 / 3.35) + 0.12, d = len / 2 - 0.06
      const g = uv(box(WX * 2 + 0.7, 0.14, len), 6, 2.4)
      const m = new THREE.Mesh(g, roofMat); m.castShadow = true; m.receiveShadow = true
      m.position.set(0, RIDGE_Y + 0.04 - d * Math.sin(slope), RIDGE_Z + (front ? d : -d) * Math.cos(slope)); m.rotation.x = front ? slope : -slope
      this.roof.add(m)
    }
    this.roof.add(at(new THREE.Mesh(box(WX * 2 + 0.8, 0.14, 0.34), lam({ color: '#5e3a30' })), 0, RIDGE_Y + 0.08, RIDGE_Z))
    // fascia board along the porch eave
    this.roof.add(at(new THREE.Mesh(box(WX * 2 + 0.7, 0.16, 0.06), white), 0, EAVE_Y - 0.1 + 0.04, RIDGE_Z + 3.35 + 0.02))
    G.add(this.roof)

    // --- chimney: stone, through the roof above the fireplace, with a trickle of smoke
    const stoneT = canvasTex(64, 64, (x) => { x.fillStyle = '#9b948a'; x.fillRect(0, 0, 64, 64); for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) { x.fillStyle = `hsl(30,6%,${50 + ((r * 5 + c * 11) % 5) * 4}%)`; x.fillRect(c * 21 + (r % 2) * 10 - 10, r * 16 + 1, 19, 14) } }, [1, 2.5])
    const FP = { x: -1.2, z: -WZ + 0.55 }
    tall.push(part(box(0.9, 3.2, 0.9), lam({ map: stoneT }), FP.x, 3.3, FP.z - 0.1), part(box(1.05, 0.14, 1.05), lam({ color: '#6f6a62' }), FP.x, 4.95, FP.z - 0.1))

    // --- the fireplace inside (stone surround, mantel, logs, flames) and a rug in front of it
    part(box(1.5, 1.35, 0.55), lam({ map: stoneT }), FP.x, 0.68, -WZ + 0.45)
    part(box(0.82, 0.7, 0.06), new THREE.MeshBasicMaterial({ color: '#1b100b' }), FP.x, 0.55, -WZ + 0.74, false)
    part(box(1.7, 0.1, 0.65), lam({ color: '#7a5436' }), FP.x, 1.4, -WZ + 0.5)
    for (const [dx, dz, ry] of [[-0.18, 0, 0.1], [0.18, 0, -0.15], [0, 0.04, Math.PI / 2 + 0.2]]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.6, 7), lam({ color: '#4a2f1d' })); l.rotation.z = Math.PI / 2; l.rotation.y = ry; G.add(at(l, FP.x + dx, 0.2, -WZ + 0.82 + dz)) }
    const flameMat = (c: string) => new THREE.SpriteMaterial({ map: glowTex(), color: c, blending: THREE.AdditiveBlending, depthWrite: false })
    for (let i = 0; i < 4; i++) { const s = new THREE.Sprite(flameMat(['#ff8a2a', '#ffb347', '#ff6a1a', '#ffd27a'][i])); s.scale.set(0.5, 0.6, 1); G.add(at(s, FP.x + (i - 1.5) * 0.14, 0.4, -WZ + 0.84)); this.flames.push(s) }
    this.fire = new THREE.PointLight('#ff9a4a', 0, 7 * COTTAGE_K, 1.6); G.add(at(this.fire, FP.x, 0.9, -WZ + 1.2))
    const rug = new THREE.Mesh(new THREE.CircleGeometry(1.15, 28).rotateX(-Math.PI / 2), lam({ map: canvasTex(128, 128, (x) => { x.fillStyle = '#c98b78'; x.fillRect(0, 0, 128, 128); x.fillStyle = '#f0dcc3'; x.beginPath(); x.arc(64, 64, 46, 0, 7); x.fill(); x.fillStyle = '#c98b78'; x.beginPath(); x.arc(64, 64, 30, 0, 7); x.fill(); x.fillStyle = '#e6b9a8'; x.beginPath(); x.arc(64, 64, 14, 0, 7); x.fill() }) }))
    rug.receiveShadow = true; G.add(at(rug, FP.x, 0.025, -0.95))

    // --- small things that make it a home: a side table with a lamp, a plant, a picture, a string of warm lights
    part(box(0.5, 0.5, 0.5), lam({ color: '#8a6544' }), -2.25, 0.25, 0.45)
    part(box(0.07, 0.3, 0.07), lam({ color: '#c9a45c' }), -2.25, 0.65, 0.45, false)
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 0.24, 10, 1, true), new THREE.MeshBasicMaterial({ color: '#ffd9a0', side: THREE.DoubleSide })); this.lit.push(shade.material as THREE.MeshBasicMaterial); G.add(at(shade, -2.25, 0.92, 0.45))
    const pot = (x: number, z: number, y = 0) => { part(new THREE.CylinderGeometry(0.17, 0.12, 0.28, 8), lam({ color: '#b66a4c' }), x, y + 0.14, z); for (let i = 0; i < 7; i++) { const l = new THREE.Mesh(new THREE.SphereGeometry(0.2, 5, 4).scale(0.35, 1.5, 0.15), lam({ color: '#4f9a45' })); l.rotation.z = (i - 3) * 0.3; l.rotation.y = i; G.add(at(l, x, y + 0.5, z)) } }
    pot(-2.3, -1.85); pot(2.3, 1.85)
    for (const [x, c] of [[0.2, '#a7c4b5'], [0.85, '#e3b7a0']] as const) part(box(0.5, 0.62, 0.04), lam({ color: c }), x - 0.0, 1.65, -WZ + 0.18, false)
    const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.045, 6, 5), new THREE.MeshBasicMaterial({ color: '#ffe1a6' }), 24); this.lit.push(bulbs.material as THREE.MeshBasicMaterial)
    const mm = new THREE.Matrix4(); for (let i = 0; i < 24; i++) { const u = i / 23; mm.makeTranslation(-2.5 + u * 5, 2.45 - Math.sin(u * Math.PI) * 0.16 - (i % 2) * 0.05, 0.9 + Math.sin(u * 9) * 0.1); bulbs.setMatrixAt(i, mm) } G.add(bulbs)
    const glow = (x: number, y: number, z: number, size: number, base: number) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), blending: THREE.AdditiveBlending, depthWrite: false, opacity: base })); s.scale.set(size, size, 1); G.add(at(s, x, y, z)); this.glows.push({ s, base }) }
    glow(-2.25, 0.95, 0.45, 1.3, 0.55); glow(0, 2.3, 0.9, 3.6, 0.2)

    // --- more of a home: a bookshelf, a mantel dressed with candles and flowers, a bedside lamp, a tea table, a coat rack, small rugs
    {
      const books: [THREE.BufferGeometry, string][] = [[box(0.34, 1.95, 0.05, 0, 0.98, -0.5), '#7a5436'], [box(0.34, 1.95, 0.05, 0, 0.98, 0.5), '#7a5436'], [box(0.04, 1.95, 1.05, -0.15, 0.98, 0), '#6b4a30']]
      for (let i = 0; i < 5; i++) books.push([box(0.32, 0.04, 1.05, 0, 0.04 + i * 0.47, 0), '#7a5436'])
      const bc = ['#b5524a', '#d9a441', '#4f7f6a', '#3f5f8a', '#c98b78', '#8d6aa8', '#e8dcc3']
      for (let r = 0; r < 4; r++) { let z = -0.46; while (z < 0.4) { const w = 0.05 + R() * 0.05, h = 0.26 + R() * 0.14; books.push([box(0.22, h, w, 0.0, 0.06 + r * 0.47 + h / 2, z + w / 2), bc[Math.floor(R() * bc.length)]]); z += w + 0.004; if (R() < 0.12) z += 0.14 } }
      const shelf = new THREE.Mesh(merged(books), lam({ vertexColors: true })); shelf.castShadow = true; shelf.receiveShadow = true
      G.add(at(shelf, -WX + TH / 2 + 0.17, 0, 1.55)); shelf.rotation.y = 0
      pot(-2.45, 1.55, 1.97)
    }
    { // mantel: two candles, a vase of flowers, a small frame
      const mantelY = 1.45, mz = -WZ + 0.5
      for (const dx of [-0.6, 0.3]) { part(new THREE.CylinderGeometry(0.03, 0.03, 0.2, 8), lam({ color: '#f6ecd6' }), FP.x + dx, mantelY + 0.1, mz, false); glow(FP.x + dx, mantelY + 0.26, mz, 0.5, 0.5) }
      part(new THREE.CylinderGeometry(0.07, 0.05, 0.18, 8), lam({ color: '#9db8c9' }), FP.x - 0.18, mantelY + 0.09, mz, false)
      for (let i = 0; i < 6; i++) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 5), lam({ color: ['#f06d8a', '#ffd166', '#fff3e6', '#b58cf0'][i % 4] })); G.add(at(b, FP.x - 0.18 + (i - 2.5) * 0.04, mantelY + 0.24 + (i % 3) * 0.04, mz)) }
      part(box(0.22, 0.28, 0.03), lam({ color: '#c9a45c' }), FP.x + 0.58, mantelY + 0.16, mz - 0.05, false)
    }
    { // bedside table with a lamp that gives the bed a warm light
      part(box(0.42, 0.5, 0.42), lam({ color: '#8a6544' }), WX - 0.5, 0.25, 0.4)
      const sh = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.15, 0.2, 10, 1, true), new THREE.MeshBasicMaterial({ color: '#ffd9a0', side: THREE.DoubleSide })); this.lit.push(sh.material as THREE.MeshBasicMaterial); G.add(at(sh, WX - 0.5, 0.72, 0.4))
      glow(WX - 0.5, 0.75, 0.4, 1.0, 0.5)
      this.lamp = new THREE.PointLight('#ffb870', 0, 5.5 * COTTAGE_K, 1.6); G.add(at(this.lamp, -2.15, 1.15, 0.5))
    }
    { // a round tea table with a pot, two cups and a candle, and two stools
      part(new THREE.CylinderGeometry(0.4, 0.4, 0.04, 14), lam({ color: '#b88a5c' }), 2.05, 0.62, 1.3); part(new THREE.CylinderGeometry(0.05, 0.08, 0.6, 8), lam({ color: '#7a5436' }), 2.05, 0.3, 1.3)
      part(new THREE.SphereGeometry(0.09, 8, 6), lam({ color: '#e9dfcf' }), 2.0, 0.73, 1.25, false); part(new THREE.CylinderGeometry(0.035, 0.035, 0.08, 7), lam({ color: '#e9dfcf' }), 2.2, 0.68, 1.4, false); part(new THREE.CylinderGeometry(0.035, 0.035, 0.08, 7), lam({ color: '#e9dfcf' }), 1.9, 0.68, 1.45, false)
      part(new THREE.CylinderGeometry(0.02, 0.02, 0.09, 6), lam({ color: '#f6ecd6' }), 2.12, 0.69, 1.2, false); glow(2.12, 0.8, 1.2, 0.4, 0.45)
      for (const [x, z] of [[2.05, 0.85], [1.45, 1.3]]) { part(new THREE.CylinderGeometry(0.17, 0.15, 0.04, 10), lam({ color: '#c58f8a' }), x, 0.4, z); part(new THREE.CylinderGeometry(0.03, 0.04, 0.4, 6), lam({ color: '#7a5436' }), x, 0.2, z) }
    }
    { // coat rack by the door: a board with pegs, a hat and a scarf
      part(box(0.9, 0.12, 0.04), lam({ color: '#7a5436' }), 2.2, 1.75, WZ - 0.2, false)
      for (const x of [1.95, 2.2, 2.45]) part(new THREE.SphereGeometry(0.035, 6, 5), lam({ color: '#d8b04a' }), x, 1.75, WZ - 0.24, false)
      part(new THREE.CylinderGeometry(0.16, 0.2, 0.1, 10), lam({ color: '#c4a46a' }), 2.2, 1.62, WZ - 0.3, false); part(box(0.12, 0.55, 0.05), lam({ color: '#b5524a' }), 2.45, 1.44, WZ - 0.26, false)
    }
    for (const [x, z, r, c] of [[0.55, -1.1, 0.62, '#a9c3a6'], [-0.2, 1.7, 0.5, '#e6c28a']] as const) { const m = new THREE.Mesh(new THREE.CircleGeometry(r, 20).rotateX(-Math.PI / 2), lam({ color: c })); m.receiveShadow = true; G.add(at(m, x, 0.022, z)); m.scale.z = 1.4 }

    // --- porch: two posts, a rail, lanterns hanging from the eave, and a welcome mat
    for (const sx of [-1, 1]) tall.push(part(box(0.14, 2.5, 0.14), white, sx * 2.65, 1.25, WZ + 1.55))
    // an oak post on the open front corner (the two walls' boxes left a notch there); annex.ts adds the others
    const oak = lam({ color: '#5a3b26' }); tall.push(part(box(TH + 0.06, FRONT_H, TH + 0.06, 0, FRONT_H / 2, 0), oak, WX, 0, WZ))
    for (const [x0, x1] of [[-2.62, 0.2], [1.8, 2.62]]) part(box(x1 - x0, 0.06, 0.06), white, (x0 + x1) / 2, 0.95, WZ + 1.55, false)
    for (const x of [-2.2, -1.6, -1.0, -0.4, 0.2]) part(box(0.04, 0.85, 0.04), white, x, 0.5, WZ + 1.55, false)
    for (const x of [1.9, 2.25]) part(box(0.04, 0.85, 0.04), white, x, 0.5, WZ + 1.55, false)
    part(box(0.9, 0.02, 0.55), lam({ color: '#c8a070' }), DOOR.x, 0.025, WZ + 0.55, false)
    const lantern = (x: number, y: number, z: number, hang: number) => {
      const lg = new THREE.Group()
      if (hang) lg.add(at(new THREE.Mesh(box(0.012, hang, 0.012), lam({ color: '#2a2a2a' })), 0, hang / 2, 0))
      lg.add(at(new THREE.Mesh(box(0.17, 0.03, 0.17), lam({ color: '#2b2b2b' })), 0, 0.15, 0)); lg.add(at(new THREE.Mesh(box(0.17, 0.03, 0.17), lam({ color: '#2b2b2b' })), 0, -0.12, 0))
      const gl = new THREE.MeshBasicMaterial({ color: '#ffd58a' }); this.lit.push(gl); lg.add(at(new THREE.Mesh(box(0.12, 0.24, 0.12), gl), 0, 0.015, 0))
      G.add(at(lg, x, y, z)); glow(x, y, z, 1.1, 0.35)
    }
    const LZ = RIDGE_Z + 3.35 - 0.12 // just inside the porch eave (the fascia is at RIDGE_Z + 3.35)
    lantern(-2.2, EAVE_Y * S + 0.05 - 0.5, LZ, 0.5); lantern(0.4, EAVE_Y * S + 0.05 - 0.4, LZ, 0.4); lantern(2.2, EAVE_Y * S + 0.05 - 0.5, LZ, 0.5)
    // posts with lanterns along the path to the road
    const plen = COTTAGE.pathLen
    for (const [lx, lz] of [[-0.1, 6.6], [2.1, 6.6], [-0.1, 6.6 + (plen - 6.6) * 0.55], [2.1, 6.6 + (plen - 6.6) * 0.55]]) {
      const gy = height(cottageWorld(lx, lz).x, cottageWorld(lx, lz).z) - COTTAGE.y
      part(box(0.09, 1.1, 0.09), lam({ color: '#5b4330' }), lx, gy + 0.55, lz); lantern(lx, gy + 1.22, lz, 0)
      this.solids.push({ ...cottageWorld(lx, lz), r: 0.12 })
    }

    // --- the stepping-stone path to the road, and the front flower garden (fixed seed: both partners see the same one)
    const stones: THREE.BufferGeometry[] = []
    for (let lz = 4.5, i = 0; lz < plen; lz += 0.78, i++) {
      const lx = DOOR.x + Math.sin(i * 0.8) * 0.28 + (R() - 0.5) * 0.18, p = cottageWorld(lx, lz), gy = height(p.x, p.z) - COTTAGE.y
      if (pathDist(p.x, p.z) < 0.8) break
      const g = new THREE.CylinderGeometry(0.34 + R() * 0.08, 0.38 + R() * 0.06, 0.07, 8).scale(1, 1, 0.85 + R() * 0.2); g.rotateY(R() * 3); g.translate(lx, gy + 0.025, lz); stones.push(g)
    }
    if (stones.length) { const m = new THREE.Mesh(mergeGeometries(stones)!, lam({ color: '#b9b2a4' })); m.receiveShadow = true; G.add(m) }
    this.flowerGarden(q, R)
    this.yard(plen, R, part, lantern, glow)

    // --- collision: wall circles all round the house (a gap at the door), the posts, the fireplace, the bed
    const W = (lx: number, lz: number, r: number) => this.solids.push({ ...cottageWorld(lx, lz), r: r * COTTAGE_K })
    for (let x = -WX; x <= WX + 0.01; x += 0.45) { if (x < -0.5 || x > 0.8) W(x, -WZ, 0.3); if (x < DOOR.x - DOOR.w / 2 - 0.15 || x > DOOR.x + DOOR.w / 2 + 0.15) W(x, WZ, 0.3) }
    for (let z = -WZ + 0.45; z < WZ - 0.1; z += 0.45) { if (z < -2 || z > -0.4) W(-WX, z, 0.3); W(WX, z, 0.3) }
    const cx = { G, roof: this.roof, walls: this.walls, lit: this.lit, part, wall, W, box, merged, tex: (w: number, h: number, d: (x: CanvasRenderingContext2D) => void) => canvasTex(w, h, d), lam, floorMat: lam({ map: floorT }), wallMat: this.wallMat, stone, white, roofMat, paneMat, WZ, WH, TH, RIDGE_Z, RIDGE_Y, EAVE_Y, S }
    buildWing(cx)
    this.room = buildGameRoom({ G, W })
    this.annex = buildAnnex(cx)
    W(-2.65, WZ + 1.55, 0.14); W(2.65, WZ + 1.55, 0.14)
    for (const dx of [-0.45, 0, 0.45]) W(-1.2 + dx, -WZ + 0.55, 0.3)
    W(2.05, 1.3, 0.4); W(-2.48, 1.55, 0.3); W(-2.48, 1.05, 0.3); W(-2.48, 2.0, 0.2); W(2.1, -1.05, 0.5); W(2.1, -1.55, 0.5); W(2.1, -0.55, 0.5); W(-2.25, 0.45, 0.28)
    this.oldWood(G, W, part, glow)
    // the high ceilings: walls, linings, gables, partitions, the roof, chimney and porch posts all rise by S from the floor
    for (const m of [...this.walls, ...tall]) { m.position.y *= S; m.scale.y *= S }
    this.roof.scale.y = S
    G.updateMatrixWorld(true)
  }

  /** the coffee corner on the kitchen island (see coffee.ts) */
  readonly coffee = new Coffee()
  /** pancakes or soup on the hob, served at the dining table (see cooking.ts) */
  readonly cooking = new Cooking()
  private pendulum!: THREE.Object3D

  /** old-fashioned wooden pieces: a rocking chair by the fire, a grandfather clock in the hall, and the kitchen island's coffee corner.
   *  Built in metres inside a group that cancels the house's stretch. */
  private oldWood(G: THREE.Group, W: (lx: number, lz: number, r: number) => void, part: (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, sh?: boolean) => THREE.Mesh, glow: (x: number, y: number, z: number, size: number, base: number) => void) {
    const metric = (lx: number, ly: number, lz: number, ry = 0) => { const g = new THREE.Group(); g.position.set(lx, ly, lz); g.rotation.y = ry; g.scale.set(1 / COTTAGE_K, 1 / COTTAGE_KV, 1 / COTTAGE_K); G.add(g); return g }
    const piece = (g: THREE.Group, parts: [THREE.BufferGeometry, string][]) => { const m = new THREE.Mesh(merged(parts), lam({ vertexColors: true })); m.castShadow = m.receiveShadow = true; g.add(m); return m }
    const oak = '#7a4e2e', dark = '#4f3220', brass = '#c9a04a'
    { // rocking chair, turned toward the hearth
      const g = metric(0.3, 0, -0.55, Math.atan2(-1.5, -1.05)), p: [THREE.BufferGeometry, string][] = []
      for (const sx of [-0.24, 0.24]) {
        const r = new THREE.TorusGeometry(0.9, 0.025, 5, 18, 0.9).rotateZ(-Math.PI / 2 - 0.45).rotateY(Math.PI / 2).translate(sx, 0.92, 0); p.push([r, dark])
        for (const z of [-0.2, 0.2]) p.push([box(0.04, 0.4, 0.04, sx, 0.24, z), oak])
        p.push([box(0.05, 0.04, 0.5, sx, 0.66, 0.02), oak], [box(0.035, 0.22, 0.035, sx, 0.55, 0.22), oak], [box(0.045, 0.95, 0.045, sx, 0.9, -0.24).rotateX(0), oak])
      }
      p.push([box(0.52, 0.05, 0.48, 0, 0.44, 0), oak], [box(0.46, 0.06, 0.42, 0, 0.49, 0.01), '#8c4f43'])
      for (let i = 0; i < 5; i++) p.push([box(0.025, 0.7, 0.025, -0.16 + i * 0.08, 0.86, -0.24), oak])
      p.push([box(0.56, 0.08, 0.05, 0, 1.36, -0.24), oak], [box(0.5, 0.05, 0.04, 0, 0.62, -0.24), oak])
      p.push([box(0.4, 0.02, 0.5, 0.05, 0.53, 0.0).rotateZ(0.08), '#d9c08a']) // a knitted throw
      piece(g, p); W(0.3, -0.55, 0.3)
    }
    { // grandfather clock in the hall, with a swinging brass pendulum
      const g = metric(-4.3, 0, -3.55), p: [THREE.BufferGeometry, string][] = [
        [box(0.5, 0.35, 0.3, 0, 0.175, 0), dark], [box(0.4, 1.2, 0.26, 0, 0.95, 0), oak], [box(0.5, 0.55, 0.32, 0, 1.82, 0), dark], [box(0.56, 0.08, 0.36, 0, 2.13, 0), dark],
        [new THREE.CylinderGeometry(0.17, 0.17, 0.02, 20).rotateX(Math.PI / 2).translate(0, 1.84, 0.165), '#f3ead9'], [box(0.02, 0.12, 0.01, 0, 1.88, 0.178), '#222'], [box(0.08, 0.015, 0.01, 0.03, 1.84, 0.178), '#222'],
        [box(0.26, 0.9, 0.01, 0, 0.98, 0.131), '#2a1a10'], [new THREE.CylinderGeometry(0.03, 0.03, 0.05, 8).translate(0.13, 2.22, 0), brass], [new THREE.CylinderGeometry(0.03, 0.03, 0.05, 8).translate(-0.13, 2.22, 0), brass],
      ]
      piece(g, p)
      const pen = new THREE.Group(); pen.position.set(0, 1.4, 0.15); g.add(pen); this.pendulum = pen
      pen.add(at(new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.6, 0.01), lam({ color: brass })), 0, -0.3, 0), at(new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.015, 16).rotateX(Math.PI / 2), lam({ color: '#e0b955' })), 0, -0.62, 0))
      W(-4.3, -3.5, 0.2)
    }
    { // the island's coffee corner, and two pendant lamps over the island
      const isl = { x: -6.6, z: 0.55 }
      const g = metric(isl.x, 0.93, isl.z, -Math.PI / 2); g.add(this.coffee.group); this.coffee.group.position.set(0, 0, 0.05)
      for (const dz of [-0.4, 0.45]) {
        const l = metric(isl.x, 0, isl.z + dz)
        l.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1.2, 4), lam({ color: '#2b2b2b' })), 0, 3.0, 0))
        const sh = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.2, 0.18, 14, 1, true), new THREE.MeshLambertMaterial({ color: '#2f4a36', side: THREE.DoubleSide })); l.add(at(sh, 0, 2.35, 0))
        const b = new THREE.MeshBasicMaterial({ color: '#ffe1a6' }); this.lit.push(b); l.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), b), 0, 2.3, 0))
        glow(isl.x, 2.3 / COTTAGE_KV, isl.z + dz, 1.4, 0.35)
      }
      const kl = new THREE.PointLight('#ffc98a', 1.4, 7, 1.8); G.add(at(kl, isl.x, 2.1 / COTTAGE_KV, isl.z)); this.kitchenLight = kl
    }
    metric(Cottage.HOB.x, 0.925, Cottage.HOB.z).add(this.cooking.hob) // on the induction hob in the kitchen run (annex.ts)
    metric(Cottage.TABLE.x, 0.8, Cottage.TABLE.z).add(this.cooking.table) // on the dining table
    void part
  }
  private kitchenLight!: THREE.PointLight
  /** where you stand to brew (east side of the island), and the point you face */
  static readonly COFFEE_AT = { x: -5.95, z: 0.7 }
  static readonly COFFEE_FACE = { x: -6.6, z: 0.62 }
  /** the hob's middle, where you stand to cook, and the dining table's middle (house units, like everything here) */
  static readonly HOB = { x: -5.9, z: -1.85 }
  static readonly COOK_AT = { x: -5.9, z: -1.22 }
  static readonly TABLE = { x: -5.0, z: 0.1 }

  private flowerGarden(q: Quality, R: () => number) {
    const stems: THREE.Matrix4[] = [], blooms: { m: THREE.Matrix4; c: THREE.Color }[] = []
    const cols = ['#f2688a', '#ffd166', '#fff3e6', '#b58cf0', '#ff9a6b', '#8ec5ff', '#f7a8c4'].map((c) => new THREE.Color(c))
    const zF = Math.max(5, Math.min(COTTAGE.pathLen - 1.2, 11)), mid = (3.8 + zF) / 2, half = (zF - 3.8) / 2 - 0.3
    const beds: { lx: number; lz: number; rx: number; rz: number; n: number; tall?: number }[] = [
      { lx: -4.75, lz: mid, rx: 0.5, rz: half, n: 70, tall: 1.5 }, { lx: 5.55, lz: mid, rx: 0.5, rz: half, n: 70, tall: 1.5 },
      { lx: -2.9, lz: zF - 0.8, rx: 1.9, rz: 0.4, n: 40, tall: 1.2 }, { lx: 4.5, lz: zF - 0.8, rx: 1.6, rz: 0.4, n: 36, tall: 1.2 },
      { lx: -2.6, lz: 5.5, rx: 1.7, rz: 1.1, n: 70 }, { lx: 3.8, lz: 5.4, rx: 1.4, rz: 1.1, n: 55 }, { lx: -3.4, lz: 9.2, rx: 1.3, rz: 1.0, n: 40 },
      { lx: 3.4, lz: 9.4, rx: 1.2, rz: 0.9, n: 36 }, { lx: -3.55, lz: 1.8, rx: 0.6, rz: 1.7, n: 36 }, { lx: 3.55, lz: 0.2, rx: 0.6, rz: 1.8, n: 36 },
    ]
    const soil: THREE.BufferGeometry[] = []
    const m = new THREE.Matrix4(), s = new THREE.Vector3(), qn = new THREE.Quaternion()
    for (const b of beds) {
      const n = Math.round(b.n * Math.max(0.5, q.flowers)), main = cols[Math.floor(R() * cols.length)], alt = cols[Math.floor(R() * cols.length)]
      const c0 = cottageWorld(b.lx, b.lz)
      if (pathDist(c0.x, c0.z) < Math.min(b.rz, 1.2) + 0.6) continue
      const sg = new THREE.CylinderGeometry(b.rx, b.rx * 1.04, 0.1, 18).scale(1, 1, b.rz / b.rx); sg.translate(b.lx, height(c0.x, c0.z) - COTTAGE.y + 0.02, b.lz); soil.push(sg)
      for (let i = 0; i < n; i++) {
        const a = R() * 6.283, r = Math.sqrt(R()), lx = b.lx + Math.cos(a) * r * b.rx * 0.92, lz = b.lz + Math.sin(a) * r * b.rz * 0.92
        const w = cottageWorld(lx, lz), gy = height(w.x, w.z) - COTTAGE.y, hgt = (0.28 + R() * 0.3) * (b.tall ?? 1)
        s.set(1, hgt / 0.4, 1); m.compose(new THREE.Vector3(lx, gy + 0.04, lz), qn.identity(), s); stems.push(m.clone())
        s.set(1, 1, 1); m.compose(new THREE.Vector3(lx, gy + 0.04 + hgt, lz), qn.identity(), s)
        blooms.push({ m: m.clone(), c: (R() < 0.6 ? main : alt).clone().offsetHSL(0, 0, (R() - 0.5) * 0.12) })
      }
    }
    if (soil.length) { const sm = new THREE.Mesh(mergeGeometries(soil)!, lam({ color: '#5b4330' })); sm.receiveShadow = true; this.group.add(sm) }
    const stemI = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.008, 0.012, 0.4, 3).translate(0, 0.2, 0), lam({ color: '#4f9a45' }), Math.max(1, stems.length))
    stems.forEach((mm, i) => stemI.setMatrixAt(i, mm)); stemI.count = stems.length
    const bl = new THREE.InstancedMesh(new THREE.SphereGeometry(0.06, 6, 5).scale(1, 0.85, 1), lam({ color: '#ffffff' }), Math.max(1, blooms.length)); bl.count = blooms.length
    blooms.forEach((b, i) => { bl.setMatrixAt(i, b.m); bl.setColorAt(i, b.c) })
    this.group.add(stemI, bl)
    for (const bed of beds) { const w = cottageWorld(bed.lx, bed.lz); this.spots.push(new THREE.Vector3(w.x, height(w.x, w.z) + 0.4, w.z)) }
  }
  /** the front yard: a picket fence with a rose arch at the gate, a mailbox, a bird bath, hanging baskets and pots on the porch */
  private yard(plen: number, R: () => number, part: (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, sh?: boolean) => THREE.Mesh, lantern: (x: number, y: number, z: number, hang: number) => void, glow: (x: number, y: number, z: number, size: number, base: number) => void) {
    const G = this.group, zF = Math.max(5, Math.min(plen - 1.2, 11)), X0 = -5.45, X1 = 6.25
    const gate = { a: 0.15, b: 1.85 }
    const gy = (lx: number, lz: number) => { const w = cottageWorld(lx, lz); return height(w.x, w.z) - COTTAGE.y }
    const pk: THREE.Matrix4[] = [], rails: THREE.BufferGeometry[] = []
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1)
    const line = (x0: number, z0: number, x1: number, z1: number) => {
      const L = Math.hypot(x1 - x0, z1 - z0), n = Math.floor(L / 0.2), yaw = Math.atan2(x1 - x0, z1 - z0)
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw + Math.PI / 2)
      for (let i = 0; i <= n; i++) { const u = i / n, x = x0 + (x1 - x0) * u, z = z0 + (z1 - z0) * u; sc.set(1, 0.9 + R() * 0.2, 1); m4.compose(new THREE.Vector3(x, gy(x, z), z), q, sc); pk.push(m4.clone()) }
      for (let k = 0; k * 1.2 < L; k++) { const l = Math.min(1.2, L - k * 1.2), u = (k * 1.2 + l / 2) / L, x = x0 + (x1 - x0) * u, z = z0 + (z1 - z0) * u
        for (const hy of [0.22, 0.5]) { const r = new THREE.BoxGeometry(0.03, 0.04, l + 0.02); r.rotateY(yaw); r.translate(x, gy(x, z) + hy, z); rails.push(r) } }
    }
    line(X0, 3.4, X0, zF); line(X1, 3.4, X1, zF); line(X0, zF, gate.a - 0.1, zF); line(gate.b + 0.1, zF, X1, zF)
    const pickets = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 0.72, 0.022).translate(0, 0.36, 0), lam({ color: '#f6efe3' }), pk.length)
    pk.forEach((m, i) => pickets.setMatrixAt(i, m)); pickets.castShadow = true; G.add(pickets)
    const rm = new THREE.Mesh(mergeGeometries(rails)!, lam({ color: '#ece3d2' })); rm.castShadow = true; G.add(rm)
    // the gate arch: two posts and a bar, with roses climbing over it
    for (const x of [gate.a - 0.1, gate.b + 0.1]) part(new THREE.BoxGeometry(0.12, 2.3, 0.12), lam({ color: '#7a5436' }), x, gy(x, zF) + 1.15, zF)
    part(new THREE.BoxGeometry(gate.b - gate.a + 0.5, 0.1, 0.14), lam({ color: '#7a5436' }), (gate.a + gate.b) / 2, gy(1, zF) + 2.3, zF)
    for (let i = 0; i < 46; i++) {
      const t = R(), onPost = i % 3 !== 0, x = onPost ? (R() < 0.5 ? gate.a - 0.1 : gate.b + 0.1) + (R() - 0.5) * 0.14 : gate.a + t * (gate.b - gate.a), y = onPost ? 0.5 + R() * 1.8 : 2.28 + (R() - 0.5) * 0.12
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.05 + R() * 0.045, 6, 5), lam({ color: i % 4 ? ['#d94a6a', '#f08aa5', '#fff1dc', '#e8576a'][i % 4] : '#4f8a45' })); G.add(at(b, x, gy(1, zF) + y, zF + (R() - 0.5) * 0.18))
    }
    lantern(gate.a - 0.1, gy(1, zF) + 2.0, zF + 0.12, 0); lantern(gate.b + 0.1, gy(1, zF) + 2.0, zF + 0.12, 0)
    // a mailbox outside the gate
    part(new THREE.BoxGeometry(0.07, 1.0, 0.07), lam({ color: '#6b4a30' }), 2.6, gy(2.6, zF + 0.5) + 0.5, zF + 0.5)
    part(new THREE.BoxGeometry(0.3, 0.2, 0.4), lam({ color: '#6f9a86' }), 2.6, gy(2.6, zF + 0.5) + 1.08, zF + 0.5); part(new THREE.BoxGeometry(0.03, 0.14, 0.05), lam({ color: '#d94a4a' }), 2.77, gy(2.6, zF + 0.5) + 1.2, zF + 0.55, false)
    // a bird bath on the lawn
    const bx = -1.4, bz = 7.4, by = gy(bx, bz)
    part(new THREE.CylinderGeometry(0.1, 0.16, 0.7, 8), lam({ color: '#b9b2a4' }), bx, by + 0.35, bz); part(new THREE.CylinderGeometry(0.32, 0.1, 0.14, 12), lam({ color: '#b9b2a4' }), bx, by + 0.76, bz)
    part(new THREE.CircleGeometry(0.27, 12).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#9ec9e0' }), bx, by + 0.835, bz, false)
    // hanging baskets on the porch posts, pots along the porch edge
    for (const sx of [-1, 1]) {
      part(new THREE.SphereGeometry(0.17, 8, 6, 0, 6.283, Math.PI / 2, Math.PI / 2), lam({ color: '#8a6544' }), sx * 2.65, 1.75, WZ + 1.55 + 0.2, false)
      for (let i = 0; i < 6; i++) { const f = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 5), lam({ color: ['#f06d8a', '#ffd166', '#b58cf0'][i % 3] })); G.add(at(f, sx * 2.65 + Math.cos(i * 1.05) * 0.14, 1.78 + (i % 2) * 0.04, WZ + 1.75 + Math.sin(i * 1.05) * 0.14)) }
    }
    for (const [x, z] of [[2.35, WZ + 1.4], [-2.45, WZ + 0.55], [0.4, WZ + 1.45]] as const) {
      part(new THREE.CylinderGeometry(0.17, 0.12, 0.28, 8), lam({ color: '#b66a4c' }), x, 0.14, z)
      for (let i = 0; i < 7; i++) { const f = new THREE.Mesh(new THREE.SphereGeometry(0.075, 6, 5), lam({ color: ['#ff9a6b', '#f06d8a', '#fff3e6', '#ffd166'][i % 4] })); G.add(at(f, x + Math.cos(i * 0.9) * 0.1, 0.36 + (i % 3) * 0.05, z + Math.sin(i * 0.9) * 0.1)) }
    }
    glow(DOOR.x, 2.2, WZ + 0.5, 1.6, 0.18) // a warm spill of light on the porch at dusk
  }

  /** where butterflies drop in */
  readonly spots: THREE.Vector3[] = []

  /** world position of a point in the house's frame */
  world(lx: number, lz: number) { return cottageWorld(lx, lz) }
  /** warm up toward dusk: the windows and lanterns glow, the fire casts more light */
  private tone = 0
  /** home light tone: 0 warm, 1 rose, 2 cool, 3 off (the lamp and the fireplace glow stay, the lamp changes) */
  setTone(i: number) { this.tone = i; this.lamp.color.set(['#ffb870', '#ff9bb8', '#9cc8ff', '#000000'][i] ?? '#ffb870') }
  setNight(n: number) { this.night = n }

  update(dt: number, px: number, pz: number, camPos: THREE.Vector3) {
    this.t += dt; this.annex.tick(this.t); this.pendulum.rotation.z = Math.sin(this.t * Math.PI) * 0.16
    this.kitchenLight.intensity = this.inside ? 1.2 + this.night * 1.4 : 0
    const was = this.inside; this.inside = inCottage(px, pz)
    { const l = cottageLocal(px, pz); this.room.tick(this.t, this.inside && l.lz < -3.6 && l.lx > -4.7 && l.lx < -0.8, this.inside) }
    // the door swings open when someone is close to it (local only; it is a picture, not a state)
    const dw = cottageWorld(DOOR.x, 2.3), dd = Math.hypot(px - dw.x, pz - dw.z)
    if (this.doorPos.lengthSq() === 0) { this.doorPos.set(dw.x, height(dw.x, dw.z), dw.z); this.fire.getWorldPosition(this.fireAt) }
    this.doorOpen += ((dd < 2.4 * COTTAGE_K ? 1 : 0) - this.doorOpen) * (1 - Math.exp(-dt * 5))
    this.door.rotation.y = -this.doorOpen * 1.7
    // from inside, the roof lifts away and the walls turn to glass, so the camera can see you
    this.fade += ((this.inside ? 1 : 0) - this.fade) * (1 - Math.exp(-dt * 6))
    this.roof.visible = this.fade < 0.6
    const op = 1 - 0.82 * this.fade; this.wallMat.opacity = op; this.wallMat.transparent = op < 0.99; this.wallMat.depthWrite = op > 0.9
    // the hearth
    const near = Math.max(0, 1 - Math.hypot(camPos.x - COTTAGE.x, camPos.z - COTTAGE.z) / 40)
    const flick = 0.82 + 0.18 * Math.sin(this.t * 11) * Math.sin(this.t * 7.3 + 1)
    this.lamp.intensity = this.tone === 3 ? 0 : near > 0 ? (1.1 + this.night * 1.6) * (this.inside ? 1 : 0.3) : 0
    this.fire.intensity = near > 0 ? (3.2 + this.night * 2.2) * flick * (this.inside ? 1 : 0.5) : 0
    this.fireLit = near > 0
    this.flames.forEach((f, i) => { const k = 0.85 + 0.3 * Math.sin(this.t * (9 + i * 2.3) + i); f.scale.set(0.42 * k, 0.55 * (0.8 + 0.4 * Math.sin(this.t * (7 + i) + i * 2)), 1) })
    for (let i = 0; i < this.glows.length; i++) { const g = this.glows[i]; g.s.material.opacity = g.base * (0.55 + this.night * 0.9) * (0.94 + 0.06 * Math.sin(this.t * 3 + i)) }
    for (const m of this.lit) m.color.setHSL(0.11, 0.85, 0.7 + this.night * 0.1 - 0.1 * (1 - this.night))
    // smoke from the chimney: a few soft puffs rising and thinning
    if (this.smoke.length < 6) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex(), color: '#d8d4cc', transparent: true, depthWrite: false, opacity: 0 })); this.group.add(s); this.smoke.push(s) }
    this.smoke.forEach((s, i) => {
      const k = ((this.t * 0.12 + i / 6) % 1)
      s.position.set(-1.2 + k * 0.9 + Math.sin(this.t + i) * 0.1, 5.1 * COTTAGE_LIFT + k * 2.6, -WZ + 0.45); const sc = 0.5 + k * 1.4; s.scale.set(sc, sc, 1)
      s.material.opacity = Math.sin(k * Math.PI) * 0.22 * (this.inside ? 0.4 : 1)
    })
    return this.inside !== was ? (this.inside ? 'in' : 'out') : null
  }
}
