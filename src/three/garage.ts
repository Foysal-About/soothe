// The Enfield garage: a small motorcycle workshop and showroom set back from the spur road near the start, where the
// Classic 350 waits, is bought and painted (ui/Garage.tsx), and has its tank filled at the old pump on the forecourt.
// The site is found by a search over the spur and the loop's first stretches (flat, dry, clear of paths, landmarks and
// the car), levelled with a pad, kept clear of trees and grass, and joined to the road by a short gravel drive. The
// building is one vertex-coloured mesh plus a few textured planes (sign, floor tiles, a poster) and glass: a handful of
// draw calls. The signage is a drawn stand-in, not the maker's artwork.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { POND, ROADS, ROAD_W, addFlat, addWalk, anyPathDist, jungleK, roadDist, slope, waterDepth, waterLevel } from './terrain'
import { CAR_SPOT, KEEP_CLEAR, NO_GRASS, inKeepClearAll } from './landmarks'
import { VILLAGE, ZONES } from './village'
import type { Solid } from './vegetation'

const W = 9, D = 7, H = 4.2, T = 0.22

/** the site: a quiet, level spot 12 to 16 m off the road near the start, its open front facing the road; never on the pond's
 *  plateau (its shore smoothing is applied after pads, so it would tilt the floor) */
export const GARAGE = (() => {
  let best = { x: 40, z: 20, yaw: 0, rx: 30, rz: 20, sc: 1e9 }
  for (const road of ROADS.slice(0, 2)) for (let i = 1; i < road.length - 1; i++) {
    const [ax, az] = road[i], [bx, bz] = road[i + 1]; if (Math.hypot(ax, az) > 170) continue
    const tl = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / tl, nz = (bx - ax) / tl
    for (const side of [1, -1]) for (const off of [12, 14, 16]) {
      const x = ax + nx * side * off, z = az + nz * side * off, yaw = Math.atan2(ax - x, az - z), s = Math.sin(yaw), c = Math.cos(yaw)
      if (Math.hypot(x - VILLAGE.x, z - VILLAGE.z) < 45 || Math.hypot(x - CAR_SPOT.x, z - CAR_SPOT.z) < 14) continue
      let sc = 0, bad = false
      for (let k = 0; k < 15 && !bad; k++) { // the building, then the forecourt toward the road
        const lx = k < 9 ? Math.cos(k * 0.7) * (k ? 5.5 : 0) : (k - 12) * 1.6, lz = k < 9 ? Math.sin(k * 0.7) * (k ? 5 : 0) : D / 2 + 2.5
        const px = x + lx * c + lz * s, pz = z - lx * s + lz * c
        if (waterDepth(px, pz) > 0 || waterLevel(px, pz) > -1e5 || Math.hypot(px - POND.x, pz - POND.z) < POND.r * 4.2 + 1 || inKeepClearAll(px, pz) || anyPathDist(px, pz) < 2.5 || jungleK(px, pz) > 0.05 || roadDist(px, pz) < ROAD_W + (k < 9 ? 3 : 0.8)) bad = true
        sc += slope(px, pz)
      }
      if (bad) continue
      sc += Math.hypot(x, z) * 0.01 + (off - 12) * 0.02
      if (sc < best.sc) best = { x, z, yaw, rx: ax, rz: az, sc }
    }
  }
  const y = addFlat(best.x, best.z, 8.6, 5)
  return { x: best.x, z: best.z, y, yaw: best.yaw, road: { x: best.rx, z: best.rz } }
})()
export const gWorld = (lx: number, lz: number) => { const s = Math.sin(GARAGE.yaw), c = Math.cos(GARAGE.yaw); return { x: GARAGE.x + lx * c + lz * s, z: GARAGE.z - lx * s + lz * c } }
export const gLocal = (x: number, z: number) => { const dx = x - GARAGE.x, dz = z - GARAGE.z, s = Math.sin(GARAGE.yaw), c = Math.cos(GARAGE.yaw); return { lx: dx * c - dz * s, lz: dx * s + dz * c } }
/** where the motorcycle waits: just inside, facing out */
export const GARAGE_BIKE = { ...gWorld(-0.8, 0.9), yaw: GARAGE.yaw }
/** the old pump on the forecourt */
export const GARAGE_PUMP = gWorld(-W / 2 + 0.9, D / 2 + 1.6)
/** inside, or on the forecourt in front of it */
export const atGarage = (x: number, z: number) => { const l = gLocal(x, z); return Math.abs(l.lx) < W / 2 + 0.6 && l.lz > -D / 2 && l.lz < D / 2 + 3.6 }
KEEP_CLEAR.push({ x: GARAGE.x, z: GARAGE.z, r: 11 })
NO_GRASS.push((x, z) => { const l = gLocal(x, z); return Math.abs(l.lx) < W / 2 + 0.8 && l.lz > -D / 2 - 0.8 && l.lz < D / 2 + 3.6 })
{ const f = gWorld(0, D / 2 + 3.2); addWalk([[GARAGE.road.x, GARAGE.road.z], [(GARAGE.road.x + f.x) / 2, (GARAGE.road.z + f.z) / 2], [f.x, f.z]]) } // a gravel drive from the road
ZONES.push({ name: 'Enfield Garage', note: 'The Enfield garage. Oil, old tools and a Classic 350 waiting by the door.', x: GARAGE.x, z: GARAGE.z, r: 7 })

// ---- geometry (local frame, vertex colours)
const C = new THREE.Color()
function paint(g: THREE.BufferGeometry, col: string) {
  const n = g.attributes.position.count, a = new Float32Array(n * 3); C.set(col)
  for (let i = 0; i < n; i++) { a[i * 3] = C.r; a[i * 3 + 1] = C.g; a[i * 3 + 2] = C.b }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); if (g.attributes.uv) g.deleteAttribute('uv'); return g
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, col: string) => paint(new THREE.BoxGeometry(w, h, d).toNonIndexed().translate(x, y, z), col)
const cyl = (r0: number, r1: number, h: number, x: number, y: number, z: number, col: string, seg = 14) => paint(new THREE.CylinderGeometry(r0, r1, h, seg).toNonIndexed().translate(x, y, z), col)
const flat = (g: THREE.BufferGeometry, col: string) => paint(g.index ? g.toNonIndexed() : g, col)

function canvasTex(w: number, h: number, draw: (x: CanvasRenderingContext2D) => void) {
  if (typeof document === 'undefined') return null
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); if (!x) return null
  draw(x); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t
}

export class Garage {
  readonly group = new THREE.Group()
  readonly solids: Solid[] = []
  private bulbs: THREE.MeshStandardMaterial

  constructor() {
    const g = this.group; g.position.set(GARAGE.x, GARAGE.y, GARAGE.z); g.rotation.y = GARAGE.yaw
    const geo: THREE.BufferGeometry[] = [], brick = '#8a4a3a', plaster = '#ece3d0', trim = '#22382c', steel = '#6b6e70'
    // plinth, forecourt, walls (brick below, plaster above), corner piers, the fascia over the open front, the roof
    geo.push(box(W + 0.6, 1.0, D + 0.6, 0, -0.485, 0, '#8f8b84'), box(W - 1, 0.04, 3.4, 0, -0.005, D / 2 + 1.7, '#a19d95'))
    geo.push(box(W, 1.1, T, 0, 0.55, -D / 2, brick), box(W, H - 1.1, T, 0, 1.1 + (H - 1.1) / 2, -D / 2, plaster))
    for (const s of [-1, 1]) {
      geo.push(box(T, 1.1, D, s * W / 2, 0.55, 0, brick), box(T, H - 1.1, D, s * W / 2, 1.1 + (H - 1.1) / 2, 0, plaster))
      geo.push(box(0.55, H, T + 0.12, s * (W / 2 - 0.2), H / 2, D / 2, brick))
      for (const o of [1, -1]) geo.push(box(0.05, 1.3, 2.6, s * (W / 2 + o * (T / 2 + 0.02)), 1.95, 0, trim)) // window frames, inside and out
    }
    geo.push(box(W, H - 3.1, T, 0, 3.1 + (H - 3.1) / 2, D / 2, plaster), box(W + 0.1, 0.12, T + 0.1, 0, 3.1, D / 2, trim))
    geo.push(box(W + 0.7, 0.22, D + 0.7, 0, H + 0.11, 0, '#3d3f3e'), box(W + 0.8, 0.1, D + 0.8, 0, H + 0.26, 0, '#2a2c2b'))
    geo.push(flat(new THREE.CylinderGeometry(0.18, 0.18, W - 1, 16).rotateZ(Math.PI / 2).translate(0, 2.92, D / 2 - 0.28), steel), box(W - 1.1, 0.22, 0.04, 0, 2.86, D / 2 - 0.1, '#7b7e80')) // the rolled-up shutter
    // workshop: a bench with a pegboard of tools and a vice, tyres stacked, oil drums, a counter with a till, helmets on a shelf
    geo.push(box(2.8, 0.06, 0.7, -2.6, 0.92, -D / 2 + 0.5, '#8b6a45'), box(2.7, 0.04, 0.6, -2.6, 0.3, -D / 2 + 0.5, '#6e5234'))
    for (const x of [-3.9, -1.3]) for (const z of [-D / 2 + 0.22, -D / 2 + 0.78]) geo.push(box(0.06, 0.9, 0.06, x, 0.45, z, '#3a3530'))
    geo.push(box(2.8, 1.2, 0.03, -2.6, 1.75, -D / 2 + 0.13, '#2f4a3a'))
    for (let i = 0; i < 9; i++) geo.push(box(0.04, 0.22 + (i % 3) * 0.06, 0.02, -3.8 + i * 0.3, 1.8 + (i % 2) * 0.1, -D / 2 + 0.16, i % 4 ? '#b9bbbd' : '#a8322a'))
    geo.push(box(0.16, 0.12, 0.2, -1.6, 1.01, -D / 2 + 0.45, '#3f5a72'), box(0.04, 0.04, 0.3, -1.6, 1.08, -D / 2 + 0.6, '#b9bbbd'))
    for (let i = 0; i < 4; i++) geo.push(flat(new THREE.TorusGeometry(0.29, 0.1, 8, 20).rotateX(Math.PI / 2).translate(3.5, 0.1 + i * 0.2, -D / 2 + 0.75), '#1c1c1c'))
    geo.push(cyl(0.29, 0.29, 0.88, 3.65, 0.44, -0.6, '#a8322a', 18), cyl(0.29, 0.29, 0.88, 3.65, 0.44, 0.1, '#2d5a8a', 18))
    geo.push(box(1.8, 1.0, 0.6, 3.0, 0.5, 1.9, '#5b3a28'), box(1.9, 0.05, 0.7, 3.0, 1.02, 1.9, '#c9a36a'), box(0.35, 0.22, 0.3, 3.4, 1.15, 1.9, '#2a2b2e'))
    geo.push(box(0.3, 0.03, 2.4, -W / 2 + 0.3, 1.6, 0.5, '#8b6a45'))
    for (const [i, col] of ['#1d3a5c', '#e8e1d2', '#8e1b1e'].entries()) geo.push(flat(new THREE.SphereGeometry(0.15, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2).translate(-W / 2 + 0.3, 1.62, -0.3 + i * 0.75), col))
    // pendant lamps: cord, shade (the bulbs glow on their own material)
    for (const x of [-2.6, 0, 2.6]) geo.push(cyl(0.006, 0.006, 0.5, x, H - 0.25, 0, '#222'), flat(new THREE.ConeGeometry(0.24, 0.2, 18, 1, true).translate(x, H - 0.58, 0), trim))
    // the pump: a red body, a dial, a hose and its nozzle hanging on the side
    { const p = { x: -W / 2 + 0.9, z: D / 2 + 1.6 }
      geo.push(box(0.52, 1.45, 0.4, p.x, 0.73, p.z, '#b3261e'), box(0.6, 0.08, 0.48, p.x, 1.48, p.z, '#e8e1d2'), box(0.6, 0.1, 0.48, p.x, 0.05, p.z, '#2a2b2e'))
      geo.push(flat(new THREE.CircleGeometry(0.13, 20).translate(p.x, 1.1, p.z + 0.205), '#f2e9d4'))
      geo.push(flat(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(p.x + 0.27, 1.1, p.z), new THREE.Vector3(p.x + 0.42, 0.7, p.z + 0.05), new THREE.Vector3(p.x + 0.36, 0.35, p.z + 0.08), new THREE.Vector3(p.x + 0.29, 0.75, p.z + 0.12)]), 16, 0.018, 6), '#141414'))
      geo.push(box(0.05, 0.16, 0.07, p.x + 0.29, 0.82, p.z + 0.12, '#b9bbbd')) }
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 })
    const shell = new THREE.Mesh(mergeGeometries(geo)!, mat); shell.castShadow = shell.receiveShadow = true; g.add(shell); geo.forEach((x) => x.dispose())
    // bulbs and the pump's globe
    this.bulbs = new THREE.MeshStandardMaterial({ color: '#fff4dc', emissive: '#ffd99a', emissiveIntensity: 0.6 })
    const bl = mergeGeometries([-2.6, 0, 2.6].map((x) => new THREE.SphereGeometry(0.07, 10, 8).translate(x, H - 0.66, 0)).concat(new THREE.SphereGeometry(0.17, 16, 12).translate(-W / 2 + 0.9, 1.68, D / 2 + 1.6)))!
    g.add(new THREE.Mesh(bl, this.bulbs))
    // glass in the side windows
    const glass = new THREE.MeshStandardMaterial({ color: '#2a3a40', roughness: 0.05, metalness: 0.4, transparent: true, opacity: 0.55 })
    for (const s of [-1, 1]) for (const o of [1, -1]) g.add(new THREE.Mesh(new THREE.PlaneGeometry(2.5, 1.2).rotateY(s * o * Math.PI / 2).translate(s * (W / 2 + o * (T / 2 + 0.005)), 1.95, 0), glass))
    // the floor: black and white tiles
    const tiles = canvasTex(256, 256, (x) => { for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { x.fillStyle = (i + j) % 2 ? '#e9e5dc' : '#1e1f21'; x.fillRect(i * 32, j * 32, 32, 32) } })
    if (tiles) { tiles.wrapS = tiles.wrapT = THREE.RepeatWrapping; tiles.repeat.set(W / 2.4, D / 2.4) }
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W - T, D - T).rotateX(-Math.PI / 2).translate(0, 0.016, 0), new THREE.MeshStandardMaterial({ color: tiles ? '#ffffff' : '#7b7a76', map: tiles, roughness: 0.32 }))
    floor.receiveShadow = true; g.add(floor)
    // the sign over the door and a poster on the back wall
    const sign = canvasTex(1024, 128, (x) => {
      x.fillStyle = '#16251c'; x.fillRect(0, 0, 1024, 128); x.strokeStyle = '#c99a3c'; x.lineWidth = 5; x.strokeRect(10, 10, 1004, 108)
      x.fillStyle = '#e2c27a'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = 'bold 64px Georgia, "Times New Roman", serif'; x.fillText('ROYAL ENFIELD', 512, 56)
      x.font = 'italic 24px Georgia, serif'; x.fillText('Garage  ·  Since 1901', 512, 101)
    })
    g.add(new THREE.Mesh(new THREE.PlaneGeometry(W - 1.4, 0.8).translate(0, 3.65, D / 2 + T / 2 + 0.012), new THREE.MeshStandardMaterial({ color: sign ? '#ffffff' : '#16251c', map: sign, roughness: 0.5, emissive: '#ffffff', emissiveMap: sign, emissiveIntensity: 0.15 })))
    const poster = canvasTex(256, 192, (x) => {
      x.fillStyle = '#e9dcc0'; x.fillRect(0, 0, 256, 192); x.strokeStyle = '#2a2b2e'; x.lineWidth = 7
      for (const cx of [70, 186]) { x.beginPath(); x.arc(cx, 112, 30, 0, 7); x.stroke() }
      x.beginPath(); x.moveTo(70, 112); x.lineTo(112, 82); x.lineTo(160, 82); x.lineTo(186, 112); x.moveTo(112, 82); x.lineTo(124, 112); x.lineTo(160, 82); x.stroke()
      x.fillStyle = '#8e1b1e'; x.beginPath(); x.ellipse(136, 72, 26, 12, 0, 0, 7); x.fill()
      x.fillStyle = '#2a2b2e'; x.font = 'italic bold 22px Georgia, serif'; x.textAlign = 'center'; x.fillText('Ride slow. Ride far.', 128, 170)
    })
    g.add(new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.98).translate(1.0, 1.95, -D / 2 + T / 2 + 0.012), new THREE.MeshStandardMaterial({ color: poster ? '#ffffff' : '#e9dcc0', map: poster, roughness: 0.8 })))
    // colliders: the walls (open at the front), the bench, tyres, drums, counter, shelf and pump
    const S = (lx: number, lz: number, r: number) => { const p = gWorld(lx, lz); this.solids.push({ x: p.x, z: p.z, r }) }
    for (let x = -W / 2 + 0.3; x <= W / 2 - 0.3; x += 0.8) S(x, -D / 2, 0.42)
    for (const s of [-1, 1]) { for (let z = -D / 2 + 0.4; z <= D / 2; z += 0.8) S(s * W / 2, z, 0.42); S(s * (W / 2 - 0.2), D / 2, 0.45) }
    for (const x of [-3.7, -2.6, -1.5]) S(x, -D / 2 + 0.5, 0.42)
    S(3.5, -D / 2 + 0.75, 0.42); S(3.65, -0.6, 0.33); S(3.65, 0.1, 0.33); S(2.5, 1.9, 0.45); S(3.4, 1.9, 0.45); S(-W / 2 + 0.9, D / 2 + 1.6, 0.42)
  }

  update(night: number) { this.bulbs.emissiveIntensity = 0.6 + 1.8 * night }
}
