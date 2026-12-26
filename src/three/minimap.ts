import * as THREE from 'three'
import { VILLAGE } from './village'
import { BOUTIQUE } from './boutique'
import { DAIRY } from './farm/site'
import { ISLANDS, RAIL, STATIONS } from './terrain'
import { OBSERVATORY, REGIONS } from './outer'
import { BENCHES, COTTAGE, COTTAGE_K, DOCK, GARDEN, PASTURE, SCENIC, SWING, gardenKind, gardenLocal } from './landmarks'
import { BRIDGES, ROADS, ROAD_W, WALKS, WORLD, gridIndex, landHeight, waterLevel } from './terrain'
import { PLACES as ATLAS, passes, placeAt } from './atlas'

const GARDEN_TINT: Record<number, string> = { 1: '#e6d8b4', 2: '#e889a8', 3: '#d8344c', 4: '#3b6f36' }

/** world metres covered by the map image, centred on 0,0; +x is right, +z is down (north is -z) */
export const MAP_SPAN = 800 // the whole walkable rounded square (±372) and a little rim

/**
 * Paints the world once into a canvas, straight from the baked terrain mesh: its vertex colours (grass, paths,
 * rock, sand) with hill shading, open water in blue and every tree as a dark dot. No extra terrain sampling.
 */
export function bakeMap(geo: THREE.BufferGeometry, trees: { x: number; z: number; r: number }[], size = 512) {
  const pos = geo.attributes.position as THREE.BufferAttribute, col = geo.attributes.color as THREE.BufferAttribute
  const n = Math.round(Math.sqrt(pos.count)), seg = n - 1
  const gidx = new Int32Array(size); for (let i = 0; i < size; i++) gidx[i] = Math.min(n - 2, Math.max(1, Math.round(gridIndex((i / size - 0.5) * MAP_SPAN, seg)))) // the terrain grid is finer near the middle
  const c = document.createElement('canvas'); c.width = c.height = size
  const x = c.getContext('2d')!, img = x.createImageData(size, size), d = img.data
  const deep = new THREE.Color('#3f8fb8'), shallow = new THREE.Color('#8fd0d8'), tmp = new THREE.Color(), rgb = { r: 0, g: 0, b: 0 }
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    const wx = (px / size - 0.5) * MAP_SPAN, wz = (py / size - 0.5) * MAP_SPAN
    const gi = gidx[px], gj = gidx[py]
    const k = gj * n + gi, h = pos.getY(k)
    tmp.setRGB(col.getX(k), col.getY(k), col.getZ(k), THREE.LinearSRGBColorSpace)
    const wl = waterLevel(wx, wz)
    if (wl > -1e5 && wl > h) tmp.copy(shallow).lerp(deep, Math.min(1, (wl - h) / 1.4))
    else if ((wx - GARDEN.x) ** 2 + (wz - GARDEN.z) ** 2 < 13 * 13 && gardenKind(gardenLocal(wx, wz).lx, gardenLocal(wx, wz).lz)) {
      const { lx, lz } = gardenLocal(wx, wz); tmp.set(GARDEN_TINT[gardenKind(lx, lz)]) // gravel, flowers, the heart, hedge
    }
    else { // light from the north-west
      const sx = pos.getY(k + 1) - pos.getY(k - 1), sz = pos.getY(k + n) - pos.getY(k - n)
      tmp.multiplyScalar(Math.max(0.55, Math.min(1.3, 1 + (-sx - sz) * 0.35)))
    }
    const o = (py * size + px) * 4; tmp.getRGB(rgb, THREE.SRGBColorSpace)
    d[o] = Math.min(255, rgb.r * 255); d[o + 1] = Math.min(255, rgb.g * 255); d[o + 2] = Math.min(255, rgb.b * 255); d[o + 3] = 255
  }
  x.putImageData(img, 0, 0)
  const pxm = (v: number) => (v / MAP_SPAN + 0.5) * size, sc = size / MAP_SPAN
  const px = pxm, scale = sc
  x.lineCap = 'round'; x.lineJoin = 'round'
  x.strokeStyle = 'rgba(205,184,138,.9)'; x.lineWidth = Math.max(1.2, 1.6 * sc); x.setLineDash([4 * sc, 3 * sc]) // footpaths
  for (const w of WALKS) { x.beginPath(); w.forEach(([a, b], i) => (i ? x.lineTo(pxm(a), pxm(b)) : x.moveTo(pxm(a), pxm(b)))); x.stroke() }
  x.setLineDash([])
  for (const [col, wd] of [['#5e584c', 2 * ROAD_W + 1.6], ['#efe6cf', 2 * ROAD_W - 0.8]] as const) { // the roads, with a darker edge
    x.strokeStyle = col; x.lineWidth = Math.max(2, wd * sc)
    for (const r of ROADS) { x.beginPath(); r.forEach(([a, b], i) => (i ? x.lineTo(pxm(a), pxm(b)) : x.moveTo(pxm(a), pxm(b)))); x.stroke() }
  }
  x.strokeStyle = '#6d5a4a'; x.lineWidth = Math.max(1.5, 1.8 * sc); x.setLineDash([4, 3]) // the railway
  x.beginPath(); RAIL.forEach(([rx, rz], i) => (i ? x.lineTo(pxm(rx), pxm(rz)) : x.moveTo(pxm(rx), pxm(rz)))); x.stroke(); x.setLineDash([])
  x.strokeStyle = '#b98757'; x.lineWidth = Math.max(2, 2.6 * sc) // bridges
  for (const b of BRIDGES) { x.beginPath(); x.moveTo(pxm(b.ax), pxm(b.az)); x.lineTo(pxm(b.bx), pxm(b.bz)); x.stroke() }
  x.fillStyle = 'rgba(38,84,48,.55)'
  for (const t of trees) { x.beginPath(); x.arc(px(t.x), px(t.z), Math.max(1.1, (t.r + 1.2) * scale), 0, 6.283); x.fill() }
  x.fillStyle = '#3f6e4b' // benches
  for (const b of BENCHES) { x.save(); x.translate(px(b.x), px(b.z)); x.rotate(-b.yaw); x.fillRect(-0.95 * scale, -0.3 * scale, 1.9 * scale, 0.6 * scale); x.restore() }
  x.save(); x.translate(px(COTTAGE.x), px(COTTAGE.z)); x.rotate(-COTTAGE.yaw); x.scale(COTTAGE_K, COTTAGE_K); x.fillStyle = '#8a5a3c'; x.fillRect(-8.3 * scale, -11.5 * scale, 11.1 * scale, 13.8 * scale); x.fillStyle = '#7d4b3d'; x.fillRect(-8.3 * scale, -0.2 * scale, 11.1 * scale, 0.4 * scale); x.restore() // the cottage
  // the edge of the walkable meadow
  x.strokeStyle = 'rgba(251,244,228,.35)'; x.lineWidth = 1.5; x.setLineDash([5, 5])
  x.beginPath(); for (let i = 0; i <= 160; i++) { const a = (i / 160) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), k = WORLD.edge / Math.pow(Math.abs(c) ** 8 + Math.abs(s) ** 8, 1 / 8); if (i) x.lineTo(px(c * k), px(s * k)); else x.moveTo(px(c * k), px(s * k)) } x.stroke(); x.setLineDash([]) // the rounded-square edge
  return c
}

/** world metres covered by the big map image (every place round the meadow), centred on 0,0 */
export const ATLAS_SPAN = 2400

/**
 * Paints the big map: the places round the meadow, the passes and the mountains between, from the land functions (the
 * meadow's own image goes on top). Far more ground than the meadow's image, so it is painted a few rows per frame in the
 * background (about 5 ms each) and simply fills in; `onDone` runs once the passes are drawn over it.
 */
export function bakeAtlas(size: number, onDone?: () => void) {
  const c = document.createElement('canvas'); c.width = c.height = size
  const x = c.getContext('2d')!; x.fillStyle = '#8a8172'; x.fillRect(0, 0, size, size)
  const m = ATLAS_SPAN / size, row = x.createImageData(size, 1), d = row.data, prev = new Float32Array(size)
  const deep = new THREE.Color('#3f8fb8'), shallow = new THREE.Color('#8fd0d8'), grass = new THREE.Color('#6ea85a'), rock = new THREE.Color('#8a8172'),
    snow = new THREE.Color('#eef1f4'), sand = new THREE.Color('#e6d6a8'), tmp = new THREE.Color(), rgb = { r: 0, g: 0, b: 0 }
  const home = MAP_SPAN / 2
  let py = 0
  const step = () => {
    const t0 = performance.now()
    for (; py < size && performance.now() - t0 < 5; py++) {
      const wz = (py / size - 0.5) * ATLAS_SPAN
      let left = 0
      for (let px = 0; px < size; px++) {
        const wx = (px / size - 0.5) * ATLAS_SPAN, o = px * 4
        if (Math.abs(wx) < home && Math.abs(wz) < home) { d[o + 3] = 0; prev[px] = 0; left = 0; continue } // the meadow's own image goes here
        const h = landHeight(wx, wz), wl = waterLevel(wx, wz), p = placeAt(wx, wz), up = py ? prev[px] : h, lf = px ? left : h
        const sl = Math.hypot(h - lf, h - up) / m
        if (wl > h) tmp.copy(shallow).lerp(deep, Math.min(1, (wl - h) / 2))
        else {
          if (p?.id === 2 || h > 100) tmp.copy(snow) // Frostfall Peaks, and the high tops
          else if (p?.id === 3 && h < 2.2) tmp.copy(sand)
          else tmp.copy(grass).lerp(rock, Math.min(1, Math.max(0, (sl - 0.5) * 1.2, (h - 40) / 50)))
          tmp.multiplyScalar(Math.max(0.6, Math.min(1.3, 1 + (lf - h + up - h) * 0.12))) // light from the north-west
        }
        tmp.getRGB(rgb, THREE.SRGBColorSpace)
        d[o] = Math.min(255, rgb.r * 255); d[o + 1] = Math.min(255, rgb.g * 255); d[o + 2] = Math.min(255, rgb.b * 255); d[o + 3] = 255
        prev[px] = h; left = h
      }
      x.putImageData(row, 0, py)
    }
    if (py < size) { setTimeout(step, 16); return }
    const pxm = (v: number) => (v / ATLAS_SPAN + 0.5) * size
    x.strokeStyle = 'rgba(205,184,138,.95)'; x.lineWidth = Math.max(2, 7 / m); x.lineCap = 'round' // the pass trails
    for (const p of passes()) { x.beginPath(); x.moveTo(pxm(p.ax), pxm(p.az)); x.lineTo(pxm(p.bx), pxm(p.bz)); x.stroke() }
    onDone?.()
  }
  setTimeout(step, 400) // after the first frames are on screen
  return c
}

/** fixed places worth a pin on the map (`big` ones are named on the whole map too) */
export const PLACES: { x: number; z: number; label: string; icon: string; big?: boolean }[] = [
  ...ATLAS.map((p) => ({ x: p.x + p.info.spawn.x, z: p.z + p.info.spawn.z, label: p.info.name, icon: '✦', big: true })),
  { x: 0, z: 0, label: 'Home meadow', icon: '❀', big: true },
  { x: SWING.x, z: SWING.z, label: 'Swing', icon: '❦' },
  { x: DOCK.x, z: DOCK.z, label: 'Jetty', icon: '⚓' },
  { x: PASTURE.x, z: PASTURE.z, label: 'Sheep', icon: '☁' },
  { x: GARDEN.x, z: GARDEN.z, label: 'Garden', icon: '✿' },
  { x: VILLAGE.x, z: VILLAGE.z, label: 'Lindenbrook', icon: '⌂' },
  { x: BOUTIQUE.x, z: BOUTIQUE.z, label: 'Linden Atelier', icon: '✂' },
  ...ISLANDS.map((i) => ({ x: i.x, z: i.z, label: i.name, icon: '◒' })),
  ...SCENIC.map((s) => ({ x: s.x, z: s.z, label: s.name.replace(' picnic', ''), icon: s.icon })),
  ...REGIONS.map((r) => ({ x: r.x, z: r.z, label: r.name, icon: r.key === 'frost' ? '❄' : r.key === 'farm' ? '✾' : r.key === 'mere' ? '≈' : '☀' })),
  ...STATIONS.map((s) => ({ x: s.x, z: s.z, label: `${s.name} station`, icon: '▤' })),
  { x: OBSERVATORY.x, z: OBSERVATORY.z, label: 'Observatory', icon: '✧' },
  { x: DAIRY.x - 30, z: DAIRY.z - 25, label: DAIRY.name, icon: '♞', big: true },
]
