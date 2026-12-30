import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { BRIDGES, ROADS, ROAD_W, WALKS, height, landHeight, waterDepth, type Bridge } from './terrain'
import { SCENIC, type Scenic } from './landmarks'
import { rng } from './noise'
import { weather } from './pbr'

/** everything the countryside adds that is not a plant: the road, its bridges, lookout decks, picnic blankets, road posts */
export interface WorldProps { group: THREE.Group }

const lam = (o: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial(o)

/**
 * A tileable road (8 m x 7.6 m per repeat): warm asphalt with grain, two worn tyre tracks per lane (darker and smoother),
 * hairline cracks and a patched repair or two, cream edge lines, a dashed centre line, gravel shoulders. Painted once on a
 * canvas; the roughness and normal maps come from the same strokes, so the paint is slicker than the asphalt, the tracks are
 * polished, the gravel is matt and the cracks are real grooves.
 */
function roadTextures(aniso: number) {
  const W = 256, H = 512, R = rng(5)
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const rc = document.createElement('canvas'); rc.width = W; rc.height = H // roughness (in green)
  const hc = document.createElement('canvas'); hc.width = W; hc.height = H // height, for the normal map
  const x = c.getContext('2d')!, r = rc.getContext('2d')!, h = hc.getContext('2d', { willReadFrequently: true })!
  const both = (fn: (g: CanvasRenderingContext2D, k: number) => void) => { fn(x, 0); fn(r, 1); fn(h, 2) }
  both((g, k) => { g.fillStyle = ['#5d5b59', '#d6d6d6', '#808080'][k]; g.fillRect(0, 0, W, H) })
  for (let i = 0; i < 2600; i++) { // grain: lighter and darker aggregate, little bumps
    const v = 70 + R() * 50, px = R() * W, py = R() * H, s = 1 + R() * 2, a = 0.25 + R() * 0.3
    x.fillStyle = `rgba(${v + 12},${v + 8},${v},${a})`; x.fillRect(px, py, s, s)
    h.fillStyle = `rgba(${150 + R() * 80},${150},${150},${a})`; h.fillRect(px, py, s, s)
  }
  for (const lane of [[35, 125], [131, 221]]) for (const f of [0.27, 0.73]) { // tyre tracks: worn darker and polished smooth
    const cx = lane[0] + (lane[1] - lane[0]) * f, wd = 16
    const gx = x.createLinearGradient(cx - wd, 0, cx + wd, 0); gx.addColorStop(0, 'rgba(30,30,32,0)'); gx.addColorStop(0.5, 'rgba(30,30,32,0.16)'); gx.addColorStop(1, 'rgba(30,30,32,0)')
    x.fillStyle = gx; x.fillRect(cx - wd, 0, wd * 2, H)
    const gr = r.createLinearGradient(cx - wd, 0, cx + wd, 0); gr.addColorStop(0, 'rgba(120,120,120,0)'); gr.addColorStop(0.5, 'rgba(120,120,120,0.5)'); gr.addColorStop(1, 'rgba(120,120,120,0)')
    r.fillStyle = gr; r.fillRect(cx - wd, 0, wd * 2, H)
  }
  { // a patched repair: a darker, smoother rectangle of newer tarmac
    const px = 60 + R() * 120, py = R() * (H - 90), pw = 30 + R() * 40, ph = 40 + R() * 50
    x.fillStyle = 'rgba(38,38,40,0.45)'; x.fillRect(px, py, pw, ph); r.fillStyle = 'rgba(150,150,150,0.6)'; r.fillRect(px, py, pw, ph)
    h.strokeStyle = 'rgba(90,90,90,0.8)'; h.lineWidth = 1.5; h.strokeRect(px, py, pw, ph)
  }
  for (let i = 0; i < 7; i++) { // hairline cracks: dark, wandering, grooved
    let cx = 40 + R() * 176, cy = R() * H
    x.strokeStyle = 'rgba(28,26,24,0.55)'; h.strokeStyle = 'rgba(40,40,40,0.9)'; x.lineWidth = h.lineWidth = 1
    x.beginPath(); h.beginPath(); x.moveTo(cx, cy); h.moveTo(cx, cy)
    for (let k = 0; k < 10; k++) { cx += (R() - 0.5) * 18; cy += (R() - 0.2) * 14; x.lineTo(cx, cy); h.lineTo(cx, cy) }
    x.stroke(); h.stroke()
  }
  both((g, k) => { g.fillStyle = ['#b9a784', '#f5f5f5', '#9a9a9a'][k]; g.fillRect(0, 0, 20, H); g.fillRect(236, 0, 20, H) }) // gravel shoulders
  for (let i = 0; i < 500; i++) {
    const px = R() * 20, py = R() * H, v = R()
    x.fillStyle = `rgba(${150 + v * 60},${130 + v * 50},${90 + v * 40},.55)`; x.fillRect(px, py, 2, 2); x.fillRect(236 + px, py, 2, 2)
    h.fillStyle = `rgba(${170 + v * 85},0,0,.8)`; h.fillRect(px, py, 2, 2); h.fillRect(236 + px, py, 2, 2)
  }
  const lines = (g: CanvasRenderingContext2D, edge: string, mid: string) => { g.fillStyle = edge; g.fillRect(30, 0, 5, H); g.fillRect(221, 0, 5, H); g.fillStyle = mid; g.fillRect(125, 0, 6, 200); g.fillRect(125, 256, 6, 200) }
  lines(x, 'rgba(244,236,214,.92)', 'rgba(246,220,140,.95)'); lines(r, '#8c8c8c', '#8c8c8c'); lines(h, 'rgba(170,170,170,.9)', 'rgba(170,170,170,.9)') // paint: smoother, a hair proud of the asphalt
  // normal map from the height canvas (wrapping, so it tiles)
  const hd = h.getImageData(0, 0, W, H).data, nd = new Uint8Array(W * H * 4), at = (i: number, j: number) => hd[(((j + H) % H) * W + ((i + W) % W)) * 4] / 255
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const dx = (at(i + 1, j) - at(i - 1, j)) * 3, dy = (at(i, j + 1) - at(i, j - 1)) * 3, l = Math.hypot(dx, dy, 1), o = (j * W + i) * 4
    nd[o] = (-dx / l * 0.5 + 0.5) * 255; nd[o + 1] = (dy / l * 0.5 + 0.5) * 255; nd[o + 2] = (1 / l * 0.5 + 0.5) * 255; nd[o + 3] = 255 // canvas rows run down, texture v up: flip y
  }
  const wrap = <T extends THREE.Texture>(t: T) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; t.needsUpdate = true; return t }
  const map = wrap(new THREE.CanvasTexture(c)); map.colorSpace = THREE.SRGBColorSpace
  const normal = wrap(new THREE.DataTexture(nd, W, H, THREE.RGBAFormat)); normal.flipY = true; normal.generateMipmaps = true; normal.minFilter = THREE.LinearMipmapLinearFilter; normal.magFilter = THREE.LinearFilter
  return { map, rough: wrap(new THREE.CanvasTexture(rc)), normal }
}

/** the road ribbon: follows the ground across and along, so it hugs hills and verges */
function roadMesh(poly: [number, number][], mat: THREE.Material, skip: (x: number, z: number) => boolean) {
  const half = ROAD_W + 0.6, cols = 9, pos: number[] = [], uv: number[] = [], idx: number[] = []
  // resample to about 2 m
  const pts: [number, number][] = []
  for (let i = 0; i < poly.length - 1; i++) {
    const [ax, az] = poly[i], [bx, bz] = poly[i + 1], n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 2))
    for (let k = 0; k < n; k++) pts.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n])
  }
  pts.push(poly[poly.length - 1])
  let run = 0, rows = 0
  const keep: boolean[] = pts.map(([x, z]) => !skip(x, z))
  for (let i = 0; i < pts.length; i++) {
    const [x, z] = pts[i], [px, pz] = pts[Math.max(0, i - 1)], [qx, qz] = pts[Math.min(pts.length - 1, i + 1)]
    const l = Math.hypot(qx - px, qz - pz) || 1, nx = -(qz - pz) / l, nz = (qx - px) / l
    if (i) run += Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1])
    for (let k = 0; k < cols; k++) {
      const u = (k / (cols - 1)) * 2 - 1, wx = x + nx * u * half, wz = z + nz * u * half
      pos.push(wx, landHeight(wx, wz) + 0.07, wz); uv.push(k / (cols - 1), run / 8)
    }
    rows++
  }
  for (let j = 0; j < rows - 1; j++) {
    if (!keep[j] || !keep[j + 1]) continue
    for (let k = 0; k < cols - 1; k++) { const a = j * cols + k, b = a + cols; idx.push(a, a + 1, b, a + 1, b + 1, b) }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals()
  const m = new THREE.Mesh(g, mat)
  m.receiveShadow = true; return m
}

/** a bridge: deck, parapets or rails, piers where the ground is dry */
function bridgeMesh(b: Bridge) {
  const g = new THREE.Group(), N = Math.ceil(b.len / 1.0)
  const ux = (b.bx - b.ax) / b.len, uz = (b.bz - b.az) / b.len, nx = -uz, nz = ux
  const deckY = (t: number) => b.ya + (b.yb - b.ya) * t + b.rise * Math.pow(Math.sin(Math.PI * t), 0.8)
  const road = b.kind === 'road', hw = b.w / 2
  const stone = new THREE.Color('#bfb6a3'), cap = new THREE.Color('#d9d2c0'), wood = new THREE.Color('#a9825a'), woodD = new THREE.Color('#7e5c3c'), dark = new THREE.Color('#5a4a3a')
  const pos: number[] = [], col: number[] = [], idx: number[] = []
  const v = (x: number, y: number, z: number, c: THREE.Color) => { pos.push(x, y, z); col.push(c.r, c.g, c.b); return pos.length / 3 - 1 }
  const P = (t: number, lat: number, dy = 0): [number, number, number] => [b.ax + ux * b.len * t + nx * lat, deckY(t) + dy, b.az + uz * b.len * t + nz * lat]
  const quad = (a: number, bb: number, c: number, d: number) => idx.push(a, bb, c, bb, d, c)
  const tint = new THREE.Color()
  const strip = (lat0: number, dy0: number, lat1: number, dy1: number, c0: THREE.Color, c1: THREE.Color, flip: boolean, plank = false) => {
    let prev: [number, number] | null = null
    for (let i = 0; i <= N; i++) {
      const t = i / N, cc = plank ? tint.copy(i % 2 ? c0 : woodD).clone() : c0
      const a = v(...P(t, lat0, dy0), cc), bb = v(...P(t, lat1, dy1), plank ? cc : c1)
      if (prev) flip ? quad(prev[0], prev[1], a, bb) : quad(prev[1], prev[0], bb, a)
      prev = [a, bb]
    }
  }
  if (road) {
    // roadway is drawn by the road ribbon's texture on top; this is the structure under and beside it
    strip(-hw, 0, hw, 0, new THREE.Color('#5d5b59'), new THREE.Color('#5d5b59'), true) // asphalt
    strip(-hw - 0.5, 0, -hw - 0.5, -0.8, stone, stone, false) // outer fascia
    strip(hw + 0.5, 0, hw + 0.5, -0.8, stone, stone, true)
    strip(-hw - 0.5, -0.8, hw + 0.5, -0.8, new THREE.Color('#8f8878'), new THREE.Color('#8f8878'), false) // underside
    strip(-hw - 0.5, 0, -hw, 0, cap, cap, true); strip(hw, 0, hw + 0.5, 0, cap, cap, true)
    for (const s of [-1, 1]) { // parapet walls
      const o = s * (hw + 0.25)
      strip(o - 0.25, 0, o - 0.25, 0.95, stone, stone, s > 0); strip(o + 0.25, 0, o + 0.25, 0.95, stone, stone, s < 0)
      strip(o - 0.3, 0.95, o + 0.3, 0.95, cap, cap, true)
    }
  } else {
    strip(-hw, 0, hw, 0, wood, wood, true, true) // planks
    strip(-hw, 0, -hw, -0.35, woodD, woodD, false); strip(hw, 0, hw, -0.35, woodD, woodD, true); strip(-hw, -0.35, hw, -0.35, dark, dark, false)
    for (const s of [-1, 1]) { // rope-and-post rails
      strip(s * hw, 0.95, s * hw, 1.0, wood, wood, s > 0)
      strip(s * hw, 0.5, s * hw, 0.54, wood, wood, s > 0)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.setIndex(idx); geo.computeVertexNormals()
  const deck = new THREE.Mesh(geo, lam({ vertexColors: true, side: THREE.DoubleSide })); deck.castShadow = deck.receiveShadow = true; g.add(deck)
  // posts and piers, merged
  const parts: THREE.BufferGeometry[] = [], mat4 = new THREE.Matrix4()
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, ry: number, hex: string) => {
    const bg = new THREE.BoxGeometry(w, h, d); bg.applyMatrix4(mat4.makeRotationY(ry)); bg.translate(x, y, z)
    const c = new THREE.Color(hex), arr = new Float32Array(bg.attributes.position.count * 3); for (let i = 0; i < arr.length; i += 3) { arr[i] = c.r; arr[i + 1] = c.g; arr[i + 2] = c.b }
    bg.setAttribute('color', new THREE.BufferAttribute(arr, 3)); parts.push(bg)
  }
  const ry = Math.atan2(ux, uz)
  if (!road) for (let i = 0; i <= Math.round(b.len / 3); i++) { const t = i / Math.round(b.len / 3); for (const s of [-1, 1]) { const p = P(t, s * hw); box(0.12, 1.05, 0.12, p[0], p[1] + 0.5, p[2], ry, '#7e5c3c') } }
  const piers = road ? [0.2, 0.35, 0.65, 0.8] : [0.14, 0.26, 0.74, 0.86]
  for (const t of piers) {
    const p = P(t, 0); if (waterDepth(p[0], p[2]) > 0.15) continue
    const gy = landHeight(p[0], p[2]) - 0.4, top = p[1] - (road ? 0.7 : 0.35)
    if (top - gy < 0.4) continue
    if (road) box(b.w + 0.7, top - gy, 1.5, p[0], (top + gy) / 2, p[2], ry, '#a8a08e')
    else for (const s of [-1, 1]) { const q = P(t, s * (hw - 0.15)); box(0.22, top - gy, 0.22, q[0], (top + gy) / 2, q[2], ry, '#6e5236') }
  }
  if (parts.length) { const m = new THREE.Mesh(mergeGeometries(parts)!, lam({ vertexColors: true })); m.castShadow = m.receiveShadow = true; g.add(m) }
  return g
}

const signTexture = (text: string) => {
  const c = document.createElement('canvas'); c.width = 384; c.height = 96
  const x = c.getContext('2d')!
  x.fillStyle = '#8a6a48'; x.beginPath(); x.roundRect(0, 0, 384, 96, 14); x.fill()
  x.fillStyle = '#f4e8cf'; x.beginPath(); x.roundRect(8, 8, 368, 80, 10); x.fill()
  x.font = '600 38px Gabarito, system-ui, sans-serif'; x.fillStyle = '#35503b'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 192, 50)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t
}

function lookout(s: Scenic) {
  const g = new THREE.Group(); g.position.set(s.x, s.y, s.z)
  const wood = lam({ color: '#b58a5e' }), side = lam({ color: '#8d6742' }), rail = lam({ color: '#caa57a' }), brass = lam({ color: '#c9a24a' })
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 3.9, 3.2, 20), side); deck.position.y = -1.55; g.add(deck) // reaches well into the hill, so no gap shows on the downhill side
  const top = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 3.5, 0.06, 20), wood); top.position.y = 0.06; top.receiveShadow = true; g.add(top)
  // the gap in the rail faces the road, behind the bench
  const gap = s.yaw + Math.PI
  const posts: THREE.BufferGeometry[] = []
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2; if (Math.abs(Math.atan2(Math.sin(a - gap), Math.cos(a - gap))) < 0.5) continue
    const p = new THREE.CylinderGeometry(0.06, 0.07, 1.05, 6); p.translate(Math.sin(a) * 3.35, 0.55, Math.cos(a) * 3.35); posts.push(p)
  }
  const pm = new THREE.Mesh(mergeGeometries(posts)!, rail); pm.castShadow = true; g.add(pm)
  const arc = new THREE.Mesh(new THREE.TorusGeometry(3.35, 0.045, 5, 40, Math.PI * 2 - 1.0), rail); arc.rotation.x = Math.PI / 2; arc.rotation.z = gap + Math.PI / 2 + 0.5 - Math.PI; arc.position.y = 1.08; g.add(arc)
  // a telescope on a tripod, out toward the view
  const sc = new THREE.Group(); sc.position.set(Math.sin(s.yaw) * 2.35 + Math.cos(s.yaw) * 1.4, 0.06, Math.cos(s.yaw) * 2.35 - Math.sin(s.yaw) * 1.4)
  for (let k = 0; k < 3; k++) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 1.25, 4), rail); const a = (k / 3) * 6.283; l.position.set(Math.sin(a) * 0.17, 0.6, Math.cos(a) * 0.17); l.rotation.set(Math.cos(a) * 0.15, 0, -Math.sin(a) * 0.15); sc.add(l) }
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, 0.75, 10), brass); tube.rotation.x = Math.PI / 2 - 0.25; tube.rotation.z = 0; tube.position.set(0, 1.28, 0.1); const tg = new THREE.Group(); tg.rotation.y = s.yaw; tg.add(tube); sc.add(tg)
  g.add(sc)
  // a flag behind, a sign by the gap
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 4.2, 6), rail); pole.position.set(Math.sin(gap) * 2.9 + Math.cos(gap) * 1.1, 2.1, Math.cos(gap) * 2.9 - Math.sin(gap) * 1.1); g.add(pole)
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.65), lam({ color: '#e87a6a', side: THREE.DoubleSide })); flag.position.set(pole.position.x + Math.cos(gap) * 0.55, 3.8, pole.position.z - Math.sin(gap) * 0.55); flag.rotation.y = gap + Math.PI / 2; g.add(flag)
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.375), new THREE.MeshBasicMaterial({ map: signTexture(s.name) })); sign.position.set(Math.sin(gap) * 3.75 - Math.cos(gap) * 0.9, 1.25, Math.cos(gap) * 3.75 + Math.sin(gap) * 0.9); sign.rotation.y = gap
  const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.3, 6), rail); sp.position.copy(sign.position).setY(0.65); g.add(sign, sp)
  return g
}

function picnicSpot(s: Scenic) {
  const g = new THREE.Group(), fx = Math.sin(s.yaw), fz = Math.cos(s.yaw)
  const cx = s.x + fx * 2.7, cz = s.z + fz * 2.7
  // a checkered blanket that follows the ground
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d')!
  const pal = [['#e86a6a', '#fff3e2'], ['#5f8fd0', '#fff3e2'], ['#e8a24a', '#fff3e2'], ['#7fae6a', '#fff3e2']][Math.abs(Math.round(s.x + s.z)) % 4]
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { x.fillStyle = (i + j) % 2 ? pal[1] : pal[0]; x.fillRect(i * 16, j * 16, 16, 16) }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace
  const W = 2.5, D = 1.9, geo = new THREE.PlaneGeometry(W, D, 8, 6); geo.rotateX(-Math.PI / 2); geo.rotateY(s.yaw)
  const p = geo.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < p.count; i++) p.setY(i, height(cx + p.getX(i), cz + p.getZ(i)) + 0.04)
  p.needsUpdate = true; geo.translate(cx, 0, cz); geo.computeVertexNormals()
  const blanket = new THREE.Mesh(geo, lam({ map: t, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })); blanket.receiveShadow = true; g.add(blanket)
  const gy = height(cx, cz)
  // a basket, two cushions, a parasol
  const basket = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.26, 0.34), lam({ color: '#b98a54' })); basket.position.set(cx + fz * 0.5, gy + 0.18, cz - fx * 0.5); basket.rotation.y = s.yaw + 0.3; g.add(basket)
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.018, 5, 12, Math.PI), lam({ color: '#8d6742' })); handle.position.copy(basket.position).setY(gy + 0.31); handle.rotation.y = basket.rotation.y; g.add(handle)
  for (const k of [-1, 1]) { const cu = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.12, 0.46), lam({ color: k > 0 ? '#f2a9b8' : '#a9c8f2' })); cu.position.set(cx - fz * 0.5 * k - fx * 0.2, gy + 0.1, cz + fx * 0.5 * k - fz * 0.2); cu.rotation.y = s.yaw + k * 0.25; g.add(cu) }
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 2.3, 6), lam({ color: '#caa57a' })); pole.position.set(cx - fx * 0.6, gy + 1.15, cz - fz * 0.6); g.add(pole)
  const cone = new THREE.Mesh(new THREE.ConeGeometry(1.35, 0.5, 12, 1, true), lam({ color: '#f6d9a6', side: THREE.DoubleSide })); cone.position.set(pole.position.x, gy + 2.4, pole.position.z); cone.castShadow = true; g.add(cone)
  const stripes = new THREE.Mesh(new THREE.ConeGeometry(1.36, 0.5, 12, 1, true, 0, Math.PI / 6), lam({ color: '#e87a6a', side: THREE.DoubleSide })); stripes.position.copy(cone.position); g.add(stripes)
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.375), new THREE.MeshBasicMaterial({ map: signTexture(s.name) })); sign.position.set(s.x - fx * 1.4 + fz * 1.4, gy + 1.2, s.z - fz * 1.4 - fx * 1.4); sign.rotation.y = s.yaw + Math.PI
  const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 1.3, 6), lam({ color: '#caa57a' })); sp.position.copy(sign.position).setY(gy + 0.6); g.add(sign, sp)
  return g
}

export function buildWorldProps(mobile: boolean, aniso = 4): WorldProps {
  const group = new THREE.Group(), tex = roadTextures(aniso)
  const road = new THREE.MeshStandardMaterial({ map: tex.map, roughnessMap: tex.rough, normalMap: tex.normal, normalScale: new THREE.Vector2(0.7, 0.7), roughness: 1, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  weather(road, 0.25, mobile) // a little mottling, and dark and glossy in the rain
  const onBridge = (x: number, z: number) => BRIDGES.some((b) => { const dx = x - b.ax, dz = z - b.az, t = (dx * (b.bx - b.ax) + dz * (b.bz - b.az)) / (b.len * b.len); return t > -0.001 && t < 1.001 && Math.abs(-dx * (b.bz - b.az) / b.len + dz * (b.bx - b.ax) / b.len) < b.w })
  for (const r of ROADS) group.add(roadMesh(r, road, (x, z) => onBridge(x, z)))
  void WALKS
  for (const b of BRIDGES) { const m = bridgeMesh(b); m.userData.bridge = b; group.add(m) } // Nightfall hides the pool's bridge while it is broken
  for (const s of SCENIC) group.add(s.kind === 'lookout' ? lookout(s) : picnicSpot(s))
  // white road posts with a red reflector, every 45 m along both edges of the loop
  const post = mergeGeometries([new THREE.CylinderGeometry(0.06, 0.07, 0.9, 6).translate(0, 0.45, 0), new THREE.BoxGeometry(0.1, 0.1, 0.02).translate(0, 0.72, 0.07)].map((gg, i) => { const gc = gg.toNonIndexed(); const col = new Float32Array(gc.attributes.position.count * 3); const c = new THREE.Color(i ? '#d4483a' : '#f2efe6'); for (let k = 0; k < col.length; k += 3) { col[k] = c.r; col[k + 1] = c.g; col[k + 2] = c.b } gc.setAttribute('color', new THREE.BufferAttribute(col, 3)); gc.deleteAttribute('uv'); return gc }))!
  const spots: [number, number][] = []
  const loop = ROADS[1]; let acc = 0
  for (let i = 1; i < loop.length; i++) {
    const [ax, az] = loop[i - 1], [bx, bz] = loop[i], l = Math.hypot(bx - ax, bz - az); acc += l
    if (acc < (mobile ? 70 : 45)) continue
    acc = 0; const nx = -(bz - az) / l, nz = (bx - ax) / l
    for (const s of [-1, 1]) { const x = bx + nx * s * (ROAD_W + 1.1), z = bz + nz * s * (ROAD_W + 1.1); if (!onBridge(x, z) && !onBridge(bx, bz)) spots.push([x, z]) }
  }
  const pm = new THREE.InstancedMesh(post, lam({ vertexColors: true }), spots.length), m4 = new THREE.Matrix4()
  spots.forEach(([x, z], i) => { m4.makeTranslation(x, landHeight(x, z), z); pm.setMatrixAt(i, m4) })
  pm.castShadow = true; group.add(pm)
  return { group }
}
