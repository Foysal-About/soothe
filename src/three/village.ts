// Lindenbrook, a small village near the road loop, and the decorations on the lake islands.
// The site is found by a search at load (flat, dry, near the road), so it is the same on every device.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { ISLANDS, LAKES, POND, ROADS, addWalk, height, roadDist, slope, waterLevel } from './terrain'
import { BENCHES, COTTAGE, GARDEN, KEEP_CLEAR, NO_GRASS, PASTURE } from './landmarks'
import { BASE_CAMP, inRidge } from './ridge'
import type { Solid } from './vegetation'

const HOLLOW_C = { x: 190, z: 10, r: 82 }
export const VILLAGE = (() => {
  let best = { x: 150, z: 120, score: 1e9 }
  for (let r = 105; r <= 205; r += 5)
    for (let a = 0; a < Math.PI * 2; a += 0.07) {
      const x = Math.cos(a) * r, z = Math.sin(a) * r, rd = roadDist(x, z)
      if (rd < 16 || rd > 45 || inRidge(x, z) || Math.hypot(x - HOLLOW_C.x, z - HOLLOW_C.z) < HOLLOW_C.r) continue
      if (Math.hypot(x - COTTAGE.x, z - COTTAGE.z) < 40 || Math.hypot(x - GARDEN.x, z - GARDEN.z) < 35 || Math.hypot(x - PASTURE.x, z - PASTURE.z) < PASTURE.r + 30 || Math.hypot(x - POND.x, z - POND.z) < POND.r + 35 || Math.hypot(x - BASE_CAMP.x, z - BASE_CAMP.z) < 60) continue
      let sc = 0, bad = false
      for (let k = 0; k < 25 && !bad; k++) {
        const rr = k ? (k > 8 ? 22 : 11) : 0, aa = k * 0.78, px = x + Math.cos(aa) * rr, pz = z + Math.sin(aa) * rr
        if (waterLevel(px, pz) > -1e5 || (rr < 20 && roadDist(px, pz) < 6) || inRidge(px, pz) || LAKES.some((L) => Math.hypot(px - L.x, pz - L.z) < L.r * 1.8)) bad = true
        sc += slope(px, pz)
      }
      if (!bad && sc < best.score) best = { x, z, score: sc }
    }
  let yaw = 0, near = 1e9, tx = best.x, tz = best.z // the entrance (+Z) faces the closest bit of road
  for (const p of ROADS[1]) { const d = Math.hypot(p[0] - best.x, p[1] - best.z); if (d < near) { near = d; yaw = Math.atan2(p[0] - best.x, p[1] - best.z); tx = p[0]; tz = p[1] } }
  const y = height(best.x, best.z)
  addWalk([[tx, tz], [(tx + best.x) / 2 + (best.z - tz) * 0.05, (tz + best.z) / 2], [best.x + Math.sin(yaw) * 6, best.z + Math.cos(yaw) * 6]]) // a path from the road to the green
  return { x: best.x, z: best.z, y, yaw, r: 24 }
})()
KEEP_CLEAR.push({ x: VILLAGE.x, z: VILLAGE.z, r: VILLAGE.r + 4 }, ...ISLANDS.map((i) => ({ x: i.x, z: i.z, r: i.r * 0.9 })))
NO_GRASS.push((x, z) => (x - VILLAGE.x) ** 2 + (z - VILLAGE.z) ** 2 < 8.2 ** 2)

export const vWorld = (lx: number, lz: number) => { const s = Math.sin(VILLAGE.yaw), c = Math.cos(VILLAGE.yaw); return { x: VILLAGE.x + lx * c + lz * s, z: VILLAGE.z - lx * s + lz * c } }
/** two café tables on the green, each with two stools facing across it (the villagers sit there: npc/places.ts) */
export const VILLAGE_CAFE = [[3.5, 2.3], [4.5, -1.5]].map(([lx, lz]) => ({ ...vWorld(lx, lz), yaw: VILLAGE.yaw + Math.atan2(lx, lz) + Math.PI / 2 }))
// two benches on the green, facing the well: anyone can sit on them, players and villagers alike (game.ts has their hello lines)
for (const [lx, lz] of [[-5.7, 0.8], [0.4, -6.2]]) { const p = vWorld(lx, lz); BENCHES.push({ x: p.x, z: p.z, y: height(p.x, p.z), yaw: Math.atan2(VILLAGE.x - p.x, VILLAGE.z - p.z) }) }

/** named places: entering one says its name once and writes it in the journal */
export const ZONES = [
  { name: 'Lindenbrook', note: 'Lindenbrook. A quiet village, chimneys and all.', x: VILLAGE.x, z: VILLAGE.z, r: 24 },
  ...ISLANDS.map((i) => ({ name: i.name, note: `${i.name}. You swam out to a little island of your own.`, x: i.x, z: i.z, r: i.r * 1.4 })),
  ...LAKES.map((L) => ({ name: L.name, note: `${L.name}. Still water, wide sky.`, x: L.x, z: L.z, r: L.r * 0.9 })),
]
export const zoneAt = (x: number, z: number) => ZONES.find((a) => (x - a.x) ** 2 + (z - a.z) ** 2 < a.r * a.r)?.name ?? null

// ---- meshes
function box(w: number, h: number, d: number, x: number, y: number, z: number, col: string, ry = 0) {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed(); if (ry) g.rotateY(ry); g.translate(x, y, z); return paint(g, col)
}
function paint(g: THREE.BufferGeometry, col: string) {
  const c = new THREE.Color(col), n = g.attributes.position.count, a = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g
}
const cyl = (r0: number, r1: number, h: number, x: number, y: number, z: number, col: string, seg = 8) => paint(new THREE.CylinderGeometry(r0, r1, h, seg).toNonIndexed().translate(x, y, z), col)
const ball = (r: number, x: number, y: number, z: number, col: string, sy = 1) => paint(new THREE.SphereGeometry(r, 8, 6).toNonIndexed().scale(1, sy, 1).translate(x, y, z), col)
/** a gable roof: ridge along X, w wide, d deep, h tall, with an overhang */
function gable(w: number, d: number, h: number, y: number, col: string) {
  const s = new THREE.Shape(); s.moveTo(-d / 2 - 0.25, 0); s.lineTo(d / 2 + 0.25, 0); s.lineTo(0, h); s.closePath()
  const g = new THREE.ExtrudeGeometry(s, { depth: w + 0.5, bevelEnabled: false }).toNonIndexed()
  g.rotateY(Math.PI / 2); g.translate(-(w / 2 + 0.25), y, 0); return paint(g, col) // rotateY maps the extrusion onto +x, so centre it by shifting back
}

const WALLS = ['#f2e6cf', '#e9d2b4', '#dfe8d8', '#f0d8d0', '#e6dcc0', '#d9e2ea'], ROOFS = ['#b5573a', '#8f4a36', '#6f7f5a', '#a8603f', '#5d6e86', '#9a4f43'], DOORS = ['#3f6a8a', '#8a3f4a', '#3f7a58', '#c28a3a', '#6a4a8a', '#3f6a8a']

function house(i: number, win: THREE.BufferGeometry[]) {
  const w = 4.2 + (i % 3) * 0.5, d = 3.4, h = 2.5, wall = WALLS[i % 6], parts: THREE.BufferGeometry[] = []
  parts.push(box(w + 0.2, 2.4, d + 0.5, 0, -0.8, 0, '#8d8678'), box(w, h, d, 0, h / 2 + 0.4, 0, wall), gable(w, d, 1.7 + (i % 2) * 0.3, h + 0.4, ROOFS[i % 6]))
  parts.push(box(0.55, 1.7, 0.55, w * 0.28, h + 1.7, -0.4, '#a79684'), box(0.7, 0.12, 0.7, w * 0.28, h + 2.6, -0.4, '#6f6458')) // chimney (tall enough to clear the steeper roofs)
  const dx = (i % 2 ? -0.7 : 0.7)
  parts.push(box(0.95, 1.75, 0.1, dx, 1.28, d / 2 + 0.03, DOORS[i % 6]), box(1.15, 0.12, 0.14, dx, 2.22, d / 2 + 0.06, '#f3ecdc'), box(1.2, 0.1, 0.5, dx, 0.42, d / 2 + 0.3, '#9a9488')) // door, lintel, step
  parts.push(ball(0.06, dx + 0.3, 1.25, d / 2 + 0.1, '#d6b25a'))
  { // a window with shutters and a flower box, beside the door
    const x = (i % 2 ? 1 : -1) * 1.15
    win.push(box(0.8, 0.8, 0.06, x, 1.7, d / 2 + 0.03, '#ffd8a0'))
    parts.push(box(0.22, 0.9, 0.08, x - 0.55, 1.7, d / 2 + 0.05, DOORS[(i + 2) % 6]), box(0.22, 0.9, 0.08, x + 0.55, 1.7, d / 2 + 0.05, DOORS[(i + 2) % 6]), box(0.95, 0.18, 0.22, x, 1.15, d / 2 + 0.14, '#7a5a3a'), ball(0.14, x - 0.25, 1.3, d / 2 + 0.14, '#e86a8a', 0.8), ball(0.14, x + 0.1, 1.3, d / 2 + 0.14, '#f7d65a', 0.8), ball(0.14, x + 0.35, 1.3, d / 2 + 0.14, '#fff4f0', 0.8))
  }
  win.push(box(0.06, 0.8, 0.8, w / 2 + 0.03, 1.7, 0, '#ffd8a0'), box(0.06, 0.8, 0.8, -w / 2 - 0.03, 1.7, 0, '#ffd8a0'))
  return { geo: mergeGeometries(parts)!, w, d }
}

function well() {
  const p: THREE.BufferGeometry[] = []
  p.push(cyl(0.95, 1.0, 0.9, 0, 0.45, 0, '#9d9a92', 14), cyl(0.7, 0.7, 0.04, 0, 0.88, 0, '#2c4a5a', 12), box(0.12, 2.0, 0.12, 0.95, 1.5, 0, '#6a4a2e'), box(0.12, 2.0, 0.12, -0.95, 1.5, 0, '#6a4a2e'), gable(2.4, 1.6, 0.8, 2.4, '#a8603f'), box(1.9, 0.09, 0.09, 0, 2.25, 0, '#6a4a2e'), cyl(0.012, 0.012, 0.7, 0, 1.9, 0, '#6a4a2e', 6), cyl(0.15, 0.13, 0.22, 0, 1.45, 0, '#7a5a3a', 8))
  const g = mergeGeometries(p)!; return g
}
function stall() {
  const p: THREE.BufferGeometry[] = []
  for (const [x, z] of [[-1.3, -0.8], [1.3, -0.8], [-1.3, 0.8], [1.3, 0.8]]) p.push(box(0.1, 2.3, 0.1, x, 1.15, z, '#6a4a2e'))
  for (let k = 0; k < 8; k++) p.push(box(0.35, 0.06, 2.1, -1.4 + k * 0.4, 2.4 - 0.02 * (k % 2), 0, k % 2 ? '#f4ecdc' : '#c9564a'))
  p.push(box(2.8, 0.9, 0.7, 0, 0.45, 0.65, '#8b6a45'), box(2.9, 0.08, 0.8, 0, 0.92, 0.65, '#b08a5c'))
  for (let k = 0; k < 6; k++) p.push(ball(0.13, -1.0 + k * 0.4, 1.06, 0.6, ['#d8473a', '#e8a83a', '#8ab64a', '#d8473a', '#e8a83a', '#b6d05a'][k]))
  p.push(box(0.6, 0.45, 0.6, 1.7, 0.22, 0.0, '#a37c4e'), ball(0.2, 1.7, 0.55, 0, '#e8a83a', 0.8))
  return mergeGeometries(p)!
}
function lamp() { return mergeGeometries([cyl(0.05, 0.07, 2.6, 0, 1.3, 0, '#2d2d33', 6), cyl(0.16, 0.1, 0.3, 0, 2.7, 0, '#2d2d33', 6)])! }

function signTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 96; const x = c.getContext('2d')!
  x.fillStyle = '#7a5a3a'; x.fillRect(0, 0, 256, 96); x.fillStyle = '#f3e7c8'; x.fillRect(6, 6, 244, 84)
  x.fillStyle = '#4a3b28'; x.font = 'bold 40px Georgia, serif'; x.textAlign = 'center'; x.fillText('Lindenbrook', 128, 52); x.font = 'italic 17px Georgia, serif'; x.fillText('please stay a while', 128, 76)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t
}

export class Village {
  readonly group = new THREE.Group()
  readonly solids: Solid[] = []
  private glow = new THREE.MeshBasicMaterial({ color: '#8a8f99' })
  private lampLights: THREE.PointLight[] = []

  constructor() {
    const lit = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })
    // a building sits at the lowest ground under its footprint (its stone footing reaches down), so no corner floats on a slope
    const footY = (x: number, z: number, r: number) => Math.min(height(x, z), height(x + r, z + r), height(x - r, z + r), height(x + r, z - r), height(x - r, z - r))
    const at = (g: THREE.BufferGeometry, lx: number, lz: number, ry: number, m: THREE.Material, cast = true, r = 0) => { const o = new THREE.Mesh(g, m); const p = vWorld(lx, lz); o.position.set(p.x, r ? footY(p.x, p.z, r) : height(p.x, p.z), p.z); o.rotation.y = VILLAGE.yaw + ry; o.castShadow = cast; o.receiveShadow = true; this.group.add(o); return o }
    // the green: a pale cobbled disc that follows the ground
    { const g = new THREE.CircleGeometry(7.6, 40, 0, Math.PI * 2).rotateX(-Math.PI / 2), p = g.attributes.position as THREE.BufferAttribute
      const col = new Float32Array(p.count * 3), c = new THREE.Color()
      for (let i = 0; i < p.count; i++) { const wp = vWorld(p.getX(i), p.getZ(i)); p.setY(i, height(wp.x, wp.z) + 0.06); p.setX(i, wp.x); p.setZ(i, wp.z); c.set(Math.hypot(wp.x - VILLAGE.x, wp.z - VILLAGE.z) < 3.4 ? '#d3c5a4' : '#bfb08e'); col.set([c.r, c.g, c.b], i * 3) }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals(); const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); m.receiveShadow = true; this.group.add(m) }
    const winGeos: THREE.BufferGeometry[] = []
    for (let k = 0; k < 6; k++) {
      const th = ((60 + k * 52) * Math.PI) / 180, lx = Math.sin(th) * 13.5, lz = Math.cos(th) * 13.5, { geo, w } = house(k, winGeos)
      const wg = winGeos.splice(0); at(geo, lx, lz, th + Math.PI, lit, true, 2.4); const wm = mergeGeometries(wg)!; at(wm, lx, lz, th + Math.PI, this.glow, false, 2.4)
      const p = vWorld(lx, lz), s = Math.sin(VILLAGE.yaw + th + Math.PI), c = Math.cos(VILLAGE.yaw + th + Math.PI) // two circles along the house's long side
      for (const o of [-w * 0.28, w * 0.28]) this.solids.push({ x: p.x + c * o, z: p.z - s * o, r: 1.9 })
    }
    const w = vWorld(0, 0); at(well(), 0, 0, 0, lit); this.solids.push({ x: w.x, z: w.z, r: 1.15 })
    { const p = vWorld(-3.6, 4.6); at(stall(), -3.6, 4.6, 0.3, lit); this.solids.push({ x: p.x, z: p.z, r: 1.7 }) }
    for (const [lx, lz] of [[5.2, 5.2], [-5.2, 5.2], [5.5, -4.4], [-5.5, -4.6]]) {
      at(lamp(), lx, lz, 0, lit); const g = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 6), this.glow), p = vWorld(lx, lz); g.position.set(p.x, height(p.x, p.z) + 2.72, p.z); this.group.add(g)
      const l = new THREE.PointLight('#ffc27a', 0, 9, 1.8); l.position.copy(g.position); this.group.add(l); this.lampLights.push(l)
    }
    for (const t of VILLAGE_CAFE) { // a round table, a cup left on it, and two stools facing across it
      const p = [cyl(0.44, 0.44, 0.05, 0, 0.74, 0, '#b08a5c', 16), cyl(0.045, 0.06, 0.72, 0, 0.36, 0, '#3a3530', 8), cyl(0.22, 0.25, 0.04, 0, 0.02, 0, '#3a3530', 10), cyl(0.035, 0.03, 0.08, 0.14, 0.8, 0.08, '#f1e6d6', 8)]
      for (const k of [1, -1]) p.push(cyl(0.19, 0.19, 0.05, 0, 0.44, -0.62 * k, '#8b6a45', 12), cyl(0.025, 0.03, 0.44, 0, 0.22, -0.62 * k, '#3a3530', 6))
      const m = new THREE.Mesh(mergeGeometries(p)!, lit); m.position.set(t.x, height(t.x, t.z), t.z); m.rotation.y = t.yaw; m.castShadow = true; m.receiveShadow = true; this.group.add(m)
      this.solids.push({ x: t.x, z: t.z, r: 0.5 })
    }
    { const s = vWorld(6.2, 10.5), post = box(0.14, 1.8, 0.14, 0, 0.9, 0, '#6a4a2e')
      const sign = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.8, 0.08), new THREE.MeshLambertMaterial({ map: signTexture() })); sign.position.set(s.x, height(s.x, s.z) + 1.5, s.z); sign.rotation.y = VILLAGE.yaw + 0.25; sign.castShadow = true
      const pm = new THREE.Mesh(post, lit); pm.position.set(s.x, height(s.x, s.z), s.z); this.group.add(pm, sign); this.solids.push({ x: s.x, z: s.z, r: 0.35 }) }
    this.group.traverse((o) => { o.matrixAutoUpdate = true })
    this.addIslands(lit)
  }

  private addIslands(lit: THREE.Material) {
    ISLANDS.forEach((I, i) => {
      const p: THREE.BufferGeometry[] = []
      if (i !== 1) { // one lone tree on the bigger islands
        p.push(cyl(0.22, 0.34, 3.4, 0, 1.7, 0, '#6b4a30', 7), ball(1.9, 0, 4.2, 0, '#4f8a45', 0.85), ball(1.4, 1.1, 3.6, 0.5, '#5b9a4d'), ball(1.3, -1.0, 3.8, -0.5, '#437a3d'))
        const g = new THREE.Mesh(mergeGeometries(p)!, lit); const tx = I.x - I.r * 0.15, tz = I.z + I.r * 0.1; g.position.set(tx, height(tx, tz), tz); g.castShadow = true; this.group.add(g); this.solids.push({ x: tx, z: tz, r: 0.5 })
      }
      // a little cairn of stones and a flower patch on every island
      const q: THREE.BufferGeometry[] = [ball(0.34, 0, 0.2, 0, '#9d9a92', 0.7), ball(0.24, 0.05, 0.5, 0, '#aaa79e', 0.7), ball(0.14, 0.05, 0.72, 0, '#b6b3aa', 0.8)]
      for (let k = 0; k < 9; k++) { const a = k * 2.4, r = 0.8 + (k % 3) * 0.35; q.push(ball(0.1, Math.cos(a) * r + 1.5, 0.12, Math.sin(a) * r, ['#f2a0b8', '#f7d65a', '#fff4f0'][k % 3], 0.7), cyl(0.012, 0.012, 0.1, Math.cos(a) * r + 1.5, 0.05, Math.sin(a) * r, '#5f9a4a', 4)) }
      const c = new THREE.Mesh(mergeGeometries(q)!, lit); const cx = I.x + I.r * 0.2, cz = I.z - I.r * 0.15; c.position.set(cx, height(cx, cz), cz); c.castShadow = true; this.group.add(c)
    })
  }

  setNight(n: number) {
    this.glow.color.set('#8a8f99').lerp(new THREE.Color('#ffd27a'), Math.min(1, n * 1.3))
    this.lampLights.forEach((l) => { l.intensity = n * 1.6 })
  }
}
