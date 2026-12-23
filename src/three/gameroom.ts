import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { COTTAGE_K, COTTAGE_KV, COTTAGE_LIFT } from './landmarks'
import { WING } from './annex'

/**
 * The gaming bedroom: the middle room of the back wing (house-local x -4.6..-0.9, z -3.7..-11.5). Built in metres in a group that
 * undoes the cottage scale, so a desk is a desk. Room axes (R): x east, z toward the back wall (negative), origin at the middle of
 * the doorway wall. King bed (a ride) on the west wall, curved ultra-wide monitor + PS5 on the desk against the east wall, two
 * gaming chairs (a ride) between them. RGB strips drift through purple, blue and pink; the monitor plays a looping drive.
 */
export const ROOM = { lx: -2.75, lz: -3.85 }
const K = COTTAGE_K
const lam = (o: THREE.MeshLambertMaterialParameters) => new THREE.MeshLambertMaterial(o)
const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)
const paint = (g: THREE.BufferGeometry, hex: string) => { const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g }
const merge = (p: [THREE.BufferGeometry, string][]) => mergeGeometries(p.map(([g, c]) => paint(g.index ? g.toNonIndexed() : g, c)))!
const solid = (p: [THREE.BufferGeometry, string][]) => { const m = new THREE.Mesh(merge(p), lam({ vertexColors: true })); m.castShadow = true; m.receiveShadow = true; return m }
function tex(w: number, h: number, draw: (x: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!)
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t
}

/** every glowing strip, so one tick can drift them through purple, blue and pink */
const RGB: THREE.MeshBasicMaterial[] = []
const rgb = () => { const m = new THREE.MeshBasicMaterial({ color: '#9b5bff' }); RGB.push(m); return m }
const strip = (w: number, h: number, d: number, x: number, y: number, z: number) => { const m = new THREE.Mesh(box(w, h, d), rgb()); m.position.set(x, y, z); return m }

/** a low king bed, bench frame: the sitter's seat is the foot edge, the bed runs back to -z, headboard at -2.15 */
export function kingBedMesh() {
  const frame = '#2a2233', matt = '#efe7f4', duvet = '#6e55c9', fold = '#b9a2ff', cream = '#fbf3ea', lav = '#cdbdf3', blush = '#f1c4d4'
  const p: [THREE.BufferGeometry, string][] = [
    [box(2.1, 0.22, 2.2, 0, 0.11, -1.1), frame], [box(1.98, 0.24, 2.08, 0, 0.34, -1.08), matt],
    [box(2.1, 1.05, 0.12, 0, 0.74, -2.2), '#3b2f4d'], [box(1.9, 0.9, 0.05, 0, 0.78, -2.12), '#4a3d60'],
    [box(1.98, 0.09, 1.34, 0, 0.5, -0.78), duvet], [box(1.98, 0.1, 0.26, 0, 0.51, -0.18), fold], [box(0.55, 0.1, 1.0, 0.7, 0.53, -0.7).rotateY(0.1), '#5a43b3'],
    [box(0.62, 0.15, 0.4, -0.5, 0.57, -1.9), cream], [box(0.62, 0.15, 0.4, 0.5, 0.57, -1.9), lav], [box(0.5, 0.14, 0.36, -0.25, 0.65, -1.78).rotateX(-0.4), blush], [box(0.5, 0.14, 0.36, 0.3, 0.65, -1.78).rotateX(-0.4), cream],
    [box(0.34, 0.34, 0.1, 0.05, 0.62, -1.45).rotateX(-0.5), '#e7a8c4'],
  ]
  for (let i = 0; i < 6; i++) p.push([box(0.04, 0.8, 0.02, -0.85 + i * 0.34, 0.78, -2.09), '#2f2540'])
  const g = new THREE.Group(); const m = solid(p); g.add(m)
  // under-bed glow, and a soft strip behind the headboard
  for (const [w, d, x, z] of [[2.0, 0.03, 0, 0.02], [0.03, 2.1, -1.04, -1.1], [0.03, 2.1, 1.04, -1.1]] as const) g.add(strip(w, 0.03, d, x, 0.025, z))
  g.add(strip(2.0, 0.03, 0.03, 0, 1.3, -2.27))
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.018, 6, 5), new THREE.MeshBasicMaterial({ color: '#ffe0a8' }), 18) // fairy lights over the headboard
  const mt = new THREE.Matrix4(); for (let i = 0; i < 18; i++) { mt.setPosition(-0.95 + i * 0.112, 1.34 - Math.sin(i / 17 * Math.PI) * -0.0 - 0.07 * Math.sin(i * 1.7), -2.24); bulbs.setMatrixAt(i, mt) } g.add(bulbs)
  return g
}

/** two racing-style gaming chairs side by side (seats at x -0.42 and 0.42, seat top 0.45, the sitter looks +z) */
export function gamingChairsMesh() {
  const p: [THREE.BufferGeometry, string][] = []
  for (const cx of [-0.42, 0.42]) {
    p.push([new THREE.CylinderGeometry(0.03, 0.03, 0.3, 8).translate(cx, 0.22, 0), '#9aa0a8'])
    for (let k = 0; k < 5; k++) { const a = k * 1.2566; p.push([box(0.045, 0.035, 0.3, 0, 0, 0.15).rotateY(a).translate(cx, 0.075, 0), '#17171d']); p.push([new THREE.SphereGeometry(0.035, 6, 5).translate(Math.sin(a) * 0.3 + cx, 0.035, Math.cos(a) * 0.3), '#25252d']) }
    p.push([box(0.52, 0.1, 0.5, cx, 0.4, 0.0), '#1b1b22'], [box(0.07, 0.1, 0.46, cx - 0.22, 0.46, 0), '#2c2c3a'], [box(0.07, 0.1, 0.46, cx + 0.22, 0.46, 0), '#2c2c3a'], [box(0.2, 0.012, 0.46, cx, 0.455, 0), '#8a4bff'])
    p.push([box(0.5, 0.78, 0.11, cx, 0.86, -0.27).rotateX(-0.12), '#1b1b22'], [box(0.07, 0.62, 0.15, cx - 0.255, 0.78, -0.22).rotateX(-0.12), '#2c2c3a'], [box(0.07, 0.62, 0.15, cx + 0.255, 0.78, -0.22).rotateX(-0.12), '#2c2c3a'])
    p.push([box(0.12, 0.74, 0.012, cx, 0.88, -0.2).rotateX(-0.12), '#8a4bff'], [box(0.02, 0.74, 0.012, cx - 0.09, 0.88, -0.2).rotateX(-0.12), '#ff5fa8'], [box(0.02, 0.74, 0.012, cx + 0.09, 0.88, -0.2).rotateX(-0.12), '#ff5fa8'])
    p.push([box(0.3, 0.17, 0.08, cx, 1.36, -0.31).rotateX(-0.12), '#6a3fd0'], [box(0.3, 0.15, 0.07, cx, 0.78, -0.18), '#2c2c3a'])
    for (const s of [-1, 1]) p.push([box(0.05, 0.035, 0.28, cx + s * 0.31, 0.62, 0.0), '#17171d'], [box(0.03, 0.2, 0.03, cx + s * 0.31, 0.52, 0.06), '#17171d'])
  }
  const g = new THREE.Group(); g.add(solid(p)); return g
}

/** the looping drive on the monitor: sunset, palms, a road and a red sports car, with a game HUD. Time-based, so both screens agree. */
function drawDrive(x: CanvasRenderingContext2D, W: number, H: number, t: number) {
  const hz = H * 0.46, cx = W / 2
  let g = x.createLinearGradient(0, 0, 0, hz); g.addColorStop(0, '#2a1a63'); g.addColorStop(0.55, '#c8407f'); g.addColorStop(1, '#ffb45c'); x.fillStyle = g; x.fillRect(0, 0, W, hz + 1)
  g = x.createRadialGradient(W * 0.64, hz - 14, 2, W * 0.64, hz - 14, 60); g.addColorStop(0, '#fff3c2'); g.addColorStop(0.35, 'rgba(255,170,90,.8)'); g.addColorStop(1, 'rgba(255,120,80,0)'); x.fillStyle = g; x.fillRect(0, 0, W, hz + 1)
  x.fillStyle = 'rgba(255,200,220,.35)'; for (let i = 0; i < 4; i++) { const px = ((i * 0.31 + t * 0.006) % 1.2 - 0.1) * W; x.beginPath(); x.ellipse(px, 28 + i * 14, 70, 7, 0, 0, 7); x.fill() }
  x.fillStyle = '#5a2f78'; x.beginPath(); x.moveTo(0, hz); for (let i = 0; i <= 12; i++) x.lineTo(i * W / 12, hz - 16 - 18 * Math.abs(Math.sin(i * 1.7))); x.lineTo(W, hz); x.fill()
  x.fillStyle = '#34204f'; for (let i = 0; i < 26; i++) { const bx = i * W / 26, bh = 10 + ((i * 37) % 28); x.fillRect(bx, hz - bh, W / 26 - 2, bh) }
  x.fillStyle = 'rgba(255,220,150,.8)'; for (let i = 0; i < 40; i++) x.fillRect((i * 47) % W, hz - 4 - ((i * 13) % 22), 1.5, 1.5)
  g = x.createLinearGradient(0, hz, 0, H); g.addColorStop(0, '#3a2350'); g.addColorStop(1, '#1b1226'); x.fillStyle = g; x.fillRect(0, hz, W, H - hz)
  const sway = Math.sin(t * 0.7) * 18, rw = (z: number) => 18 + 330 * z * z // road half width at depth z (0 horizon .. 1 near)
  const ry = (z: number) => hz + (H - hz) * z * z * 0.98
  x.fillStyle = '#3a3a4a'; x.beginPath(); x.moveTo(cx + sway * 0.2 - 18, hz); x.lineTo(cx + sway * 0.2 + 18, hz); x.lineTo(cx + sway * 0.2 + 360, H); x.lineTo(cx + sway * 0.2 - 360, H); x.fill()
  x.strokeStyle = '#f4f0e8'; x.lineWidth = 2; for (const s of [-1, 1]) { x.beginPath(); x.moveTo(cx + sway * 0.2 + s * 18, hz); x.lineTo(cx + sway * 0.2 + s * 360, H); x.stroke() }
  for (let i = 0; i < 9; i++) {
    const z = (i / 9 + t * 0.45) % 1, y0 = ry(z), y1 = ry(Math.min(1, z + 0.05)), w0 = 0.5 + 5 * z * z, off = sway * 0.2 * (1 - z * 0.2)
    x.fillStyle = '#f2c94c'; x.beginPath(); x.moveTo(cx + off - w0, y0); x.lineTo(cx + off + w0, y0); x.lineTo(cx + off + w0 * 1.4, y1); x.lineTo(cx + off - w0 * 1.4, y1); x.fill()
  }
  for (let i = 0; i < 6; i++) { // palms and lamps along both sides
    const z = (i / 6 + t * 0.45) % 1, y = ry(z), s = z * z
    for (const side of [-1, 1]) {
      const px = cx + sway * 0.2 + side * (rw(z) + 24 + 90 * s), th = 10 + 150 * s
      if ((i + (side > 0 ? 1 : 0)) % 2) { x.strokeStyle = '#1d122b'; x.lineWidth = 1 + 5 * s; x.beginPath(); x.moveTo(px, y); x.lineTo(px + side * 4 * s, y - th); x.stroke(); x.fillStyle = '#1d122b'; for (let f = 0; f < 6; f++) { const a = f * 1.05 - 0.4; x.beginPath(); x.ellipse(px + side * 4 * s + Math.cos(a) * 18 * s, y - th + Math.sin(a) * 6 * s, 18 * s + 2, 3 * s + 1, a, 0, 7); x.fill() } }
      else { x.strokeStyle = '#2a2038'; x.lineWidth = 1 + 2 * s; x.beginPath(); x.moveTo(px, y); x.lineTo(px, y - th * 0.8); x.stroke(); g = x.createRadialGradient(px, y - th * 0.8, 0, px, y - th * 0.8, 14 * s + 3); g.addColorStop(0, 'rgba(255,230,160,1)'); g.addColorStop(1, 'rgba(255,200,120,0)'); x.fillStyle = g; x.fillRect(px - 20, y - th * 0.8 - 20, 40, 40) }
    }
  }
  for (const [lane, sp, col] of [[-0.35, 0.18, '#d8d8e8'], [0.4, 0.32, '#4f7bd6']] as const) { // traffic ahead
    const z = 0.3 + ((t * sp * 0.2 + lane) % 0.25), y = ry(z), s = z * z * 3.2 + 0.2, px = cx + sway * 0.2 + lane * rw(z) * 1.4
    x.fillStyle = 'rgba(0,0,0,.35)'; x.beginPath(); x.ellipse(px, y + 2, 20 * s, 3 * s, 0, 0, 7); x.fill(); x.fillStyle = col; x.fillRect(px - 16 * s, y - 12 * s, 32 * s, 11 * s); x.fillStyle = '#20202a'; x.fillRect(px - 11 * s, y - 20 * s, 22 * s, 9 * s); x.fillStyle = '#ff3b3b'; x.fillRect(px - 15 * s, y - 9 * s, 6 * s, 3 * s); x.fillRect(px + 9 * s, y - 9 * s, 6 * s, 3 * s)
  }
  const carX = cx + sway * 0.9, carY = H * 0.8, tilt = Math.cos(t * 0.7) * 0.03 // the player's car, seen from behind
  x.save(); x.translate(carX, carY); x.rotate(tilt)
  x.fillStyle = 'rgba(0,0,0,.45)'; x.beginPath(); x.ellipse(0, 36, 92, 12, 0, 0, 7); x.fill()
  x.fillStyle = '#101018'; x.fillRect(-84, 14, 22, 26); x.fillRect(62, 14, 22, 26)
  g = x.createLinearGradient(0, -20, 0, 36); g.addColorStop(0, '#ff4d6a'); g.addColorStop(1, '#a0142f'); x.fillStyle = g; x.beginPath(); x.moveTo(-88, 30); x.lineTo(-86, -2); x.lineTo(-52, -16); x.lineTo(52, -16); x.lineTo(86, -2); x.lineTo(88, 30); x.closePath(); x.fill()
  x.fillStyle = '#7d0f26'; x.beginPath(); x.moveTo(-54, -16); x.lineTo(-40, -40); x.lineTo(40, -40); x.lineTo(54, -16); x.closePath(); x.fill(); x.fillStyle = '#1a1a26'; x.beginPath(); x.moveTo(-46, -18); x.lineTo(-35, -36); x.lineTo(35, -36); x.lineTo(46, -18); x.closePath(); x.fill()
  x.fillStyle = '#0d0d14'; x.fillRect(-94, -26, 188, 7); x.fillRect(-60, -26, 6, 14); x.fillRect(54, -26, 6, 14)
  const pulse = 0.75 + 0.25 * Math.sin(t * 5); x.fillStyle = `rgba(255,40,60,${pulse})`; x.fillRect(-84, 0, 56, 9); x.fillRect(28, 0, 56, 9); x.shadowColor = '#ff2a44'; x.shadowBlur = 18; x.fillRect(-84, 0, 56, 9); x.fillRect(28, 0, 56, 9); x.shadowBlur = 0
  x.fillStyle = '#f2f2f2'; x.fillRect(-20, 14, 40, 13); x.fillStyle = '#1c1c28'; x.font = '700 9px Arial'; x.textAlign = 'center'; x.fillText('LS 5V', 0, 24)
  x.fillStyle = '#2b2b36'; x.fillRect(-60, 32, 14, 6); x.fillRect(46, 32, 14, 6)
  x.restore()
  x.strokeStyle = 'rgba(255,255,255,.28)'; x.lineWidth = 1; for (let i = 0; i < 10; i++) { const a = (i / 10 + t * 0.9) % 1, sx = (i % 2 ? 1 : -1) * (cx * (0.5 + a * 0.5)); x.beginPath(); x.moveTo(cx + sx, hz + (H - hz) * a * a); x.lineTo(cx + sx * 1.12, hz + (H - hz) * (a * a + 0.05)); x.stroke() }
  // HUD
  x.shadowColor = 'rgba(0,0,0,.8)'; x.shadowBlur = 4; x.textAlign = 'right'; x.fillStyle = '#7fd36a'; x.font = '700 24px "Gabarito", Arial Black, sans-serif'; x.fillText('$ 1,250,000', W - 20, 34)
  x.fillStyle = '#ffd24a'; x.font = '20px Arial'; x.fillText('★ ★ ★ ☆ ☆', W - 20, 58)
  x.textAlign = 'left'; x.fillStyle = '#fff'; x.font = '600 12px Arial'; x.fillText('GTA VI · Vice City Radio', 18, 22); x.fillStyle = 'rgba(255,255,255,.7)'; x.fillText('Now playing: Neon Coast', 18, 38)
  x.textAlign = 'center'; x.fillStyle = '#fff'; x.font = '600 14px Arial'; x.fillText('Follow the red line to the garage', cx, H - 16)
  x.textAlign = 'right'; x.font = '700 22px Arial'; x.fillText(`${118 + Math.round(Math.sin(t * 0.8) * 14)}`, W - 56, H - 38); x.font = '11px Arial'; x.fillText('KM/H', W - 18, H - 38)
  x.shadowBlur = 0
  const mx = 66, my = H - 70; x.fillStyle = 'rgba(20,28,36,.85)'; x.beginPath(); x.arc(mx, my, 46, 0, 7); x.fill(); x.save(); x.beginPath(); x.arc(mx, my, 44, 0, 7); x.clip()
  x.strokeStyle = '#d8c46a'; x.lineWidth = 3; x.beginPath(); x.moveTo(mx - 40, my + 26); x.lineTo(mx - 6, my + 4); x.lineTo(mx + 8, my - 44); x.stroke(); x.strokeStyle = '#8fa2b3'; x.lineWidth = 2; x.beginPath(); x.moveTo(mx - 44, my - 10); x.lineTo(mx + 44, my + 14); x.stroke()
  x.fillStyle = '#ff4466'; x.beginPath(); x.arc(mx + 8 + Math.sin(t) * 4, my - 22, 3, 0, 7); x.fill(); x.fillStyle = '#fff'; x.beginPath(); x.moveTo(mx, my - 9); x.lineTo(mx + 6, my + 7); x.lineTo(mx - 6, my + 7); x.fill(); x.restore()
  x.fillStyle = '#3a9a4a'; x.fillRect(mx - 44, my + 52, 80, 5); x.fillStyle = '#3f6fd0'; x.fillRect(mx - 44, my + 60, 56, 4)
}

/** draws the monitor at its logical 640x274 size onto the real canvas; every few seconds the game's title card fades in */
function frameAt(x: CanvasRenderingContext2D, W: number, H: number, t: number) { x.save(); x.scale(W / 640, H / 274); drawDrive(x, 640, 274, t); title(x, 640, 274, t); x.restore() }

/** the GTA VI title card: hot pink and orange sunset, a big gradient VI, fades in for 5 s out of every 22 */
function title(x: CanvasRenderingContext2D, W: number, H: number, t: number) {
  const p = (t % 22) / 22, k = Math.max(0, Math.min(1, Math.min((0.25 - p) * 8, p * 8 + 0.0, 1))) * (p < 0.25 ? 1 : 0); if (k <= 0.01) return
  x.save(); x.globalAlpha = k
  let g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#2b0f5e'); g.addColorStop(0.5, '#ff4f9a'); g.addColorStop(1, '#ffb347'); x.fillStyle = g; x.fillRect(0, 0, W, H)
  x.fillStyle = '#ffd7a0'; x.beginPath(); x.arc(W / 2, H * 0.78, 70, Math.PI, 0); x.fill(); x.fillStyle = '#3a1050'; x.fillRect(0, H * 0.78, W, H)
  x.fillStyle = '#1b0830'; for (const px of [70, 150, W - 150, W - 70]) { x.fillRect(px - 2, H * 0.4, 4, H * 0.4); for (let f = 0; f < 6; f++) { const a = f * 1.05 - 0.4; x.beginPath(); x.ellipse(px + Math.cos(a) * 26, H * 0.4 + Math.sin(a) * 9, 28, 5, a, 0, 7); x.fill() } }
  x.textAlign = 'center'; x.fillStyle = '#fff'; x.font = '700 22px Arial'; x.fillText('GRAND THEFT AUTO', W / 2, H * 0.3)
  g = x.createLinearGradient(W / 2 - 60, H * 0.35, W / 2 + 60, H * 0.7); g.addColorStop(0, '#ffdd55'); g.addColorStop(0.5, '#ff5fa8'); g.addColorStop(1, '#a85cff'); x.fillStyle = g; x.font = '900 120px "Gabarito", Arial Black, sans-serif'; x.fillText('VI', W / 2, H * 0.65)
  x.fillStyle = 'rgba(255,255,255,.85)'; x.font = '600 13px Arial'; x.fillText('V I C E   C I T Y   ·   L E O N I D A', W / 2, H * 0.9)
  x.restore()
}

/** poster art: a synthwave sun over a grid, or a skyline */
function poster(kind: number) {
  return tex(256, 340, (x) => {
    const g = x.createLinearGradient(0, 0, 0, 340); if (kind === 0) { g.addColorStop(0, '#1b0f4a'); g.addColorStop(0.6, '#d03f8f'); g.addColorStop(1, '#ffb15a') } else if (kind === 1) { g.addColorStop(0, '#0e2a4f'); g.addColorStop(1, '#5fa8d9') } else { g.addColorStop(0, '#2d1b4e'); g.addColorStop(1, '#f28b82') }
    x.fillStyle = g; x.fillRect(0, 0, 256, 340)
    if (kind === 0) { x.fillStyle = '#ffe28a'; x.beginPath(); x.arc(128, 190, 70, Math.PI, 0); x.fill(); x.fillStyle = '#2a1650'; x.fillRect(0, 190, 256, 150); x.strokeStyle = '#ff7ad9'; x.lineWidth = 2; for (let i = 0; i < 9; i++) { x.beginPath(); x.moveTo(0, 195 + i * i * 2.2); x.lineTo(256, 195 + i * i * 2.2); x.stroke() } for (let i = -6; i <= 6; i++) { x.beginPath(); x.moveTo(128 + i * 8, 190); x.lineTo(128 + i * 60, 340); x.stroke() } }
    else if (kind === 1) { x.fillStyle = '#0a1a33'; for (let i = 0; i < 9; i++) { const h = 80 + ((i * 53) % 110); x.fillRect(i * 29, 340 - h, 26, h) } x.fillStyle = '#ffe9a8'; for (let i = 0; i < 70; i++) x.fillRect((i * 37) % 250, 340 - ((i * 29) % 170), 3, 3) }
    else { x.fillStyle = '#1c1030'; x.beginPath(); x.moveTo(0, 340); for (let i = 0; i <= 8; i++) x.lineTo(i * 32, 230 - 50 * Math.abs(Math.sin(i * 1.3))); x.lineTo(256, 340); x.fill(); x.fillStyle = '#ffd3a0'; x.beginPath(); x.arc(190, 90, 34, 0, 7); x.fill() }
    x.strokeStyle = 'rgba(255,255,255,.85)'; x.lineWidth = 6; x.strokeRect(10, 10, 236, 320)
  })
}
const neonTex = (text: string, col: string) => tex(512, 160, (x) => { x.font = '700 92px "Gabarito", Arial Black, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.shadowColor = col; x.shadowBlur = 36; x.fillStyle = col; for (let i = 0; i < 3; i++) x.fillText(text, 256, 84); x.shadowBlur = 0; x.fillStyle = '#fff'; x.fillText(text, 256, 84) })

export interface GameRoomCtx { G: THREE.Group; W: (lx: number, lz: number, r: number) => void }
export function buildGameRoom(c: GameRoomCtx) {
  const R = new THREE.Group(); R.position.set(ROOM.lx, 0, ROOM.lz); R.scale.set(1 / K, 1 / COTTAGE_KV, 1 / K); c.G.add(R)
  const put = <T extends THREE.Object3D>(o: T, x: number, y: number, z: number, ry = 0) => { o.position.set(x, y, z); o.rotation.y = ry; R.add(o); return o }
  const col = (x: number, z: number, r: number) => c.W(ROOM.lx + x / K, ROOM.lz + z / K, r / K)
  const P: [THREE.BufferGeometry, string][] = []
  const add = (w: number, h: number, d: number, x: number, y: number, z: number, color: string) => P.push([box(w, h, d, x, y, z), color])
  // The layout was drawn when the house was 1.5x wide; the walls now sit further out. Wall-mounted pieces add these offsets so they
  // stay on the walls (side walls at x = ±1.79 K, back wall at z = -7.5 K from the room origin). The desk and the gaming chairs move
  // east by dX; the bed and chair rides are placed to match in landmarks.ts (BENCHES).
  const dX = 1.79 * K - 2.685, dZ = 11.25 - 7.5 * K

  // floor: a round rug under the chairs, a long dark mat under the bed's glow
  const rug = new THREE.Mesh(new THREE.CircleGeometry(1.7, 40).rotateX(-Math.PI / 2), lam({ map: tex(128, 128, (x) => { const g = x.createRadialGradient(64, 64, 4, 64, 64, 64); g.addColorStop(0, '#6c4fc2'); g.addColorStop(0.7, '#4a3592'); g.addColorStop(1, '#2d2160'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); x.strokeStyle = '#ff7ad9'; x.lineWidth = 3; x.beginPath(); x.arc(64, 64, 52, 0, 7); x.stroke() }) })); rug.receiveShadow = true; put(rug, 1.0 + dX, 0.03, -7.5)
  const rug2 = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 3.2).rotateX(-Math.PI / 2), lam({ color: '#cdbfe6' })); rug2.receiveShadow = true; put(rug2, -1.0, 0.03, -3.5)

  // desk against the east wall, a desk mat, keyboard, mouse, headset, speakers, controllers, a small plant
  const d0 = P.length
  add(0.8, 0.05, 4.2, 2.3, 0.74, -7.5, '#2a2430'); add(0.78, 0.015, 4.18, 2.3, 0.77, -7.5, '#35303f')
  for (const z of [-5.7, -9.3]) { add(0.05, 0.72, 0.7, 2.62, 0.37, z, '#17171d'); add(0.72, 0.04, 0.05, 2.3, 0.04, z, '#17171d') }
  add(0.4, 0.006, 1.6, 1.95, 0.782, -7.5, '#15141b')
  add(0.14, 0.022, 0.44, 1.9, 0.795, -7.55, '#1a1a22'); add(0.045, 0.026, 0.065, 1.9, 0.8, -7.0, '#1a1a22')
  for (const z of [-5.55, -9.45]) { add(0.14, 0.26, 0.12, 2.4, 0.9, z, '#1b1b24'); add(0.1, 0.1, 0.012, 2.33, 0.9, z, '#2a2a36') }
  add(0.12, 0.012, 0.12, 2.0, 0.79, -8.7, '#17171d'); add(0.02, 0.2, 0.02, 2.0, 0.88, -8.7, '#17171d'); add(0.14, 0.05, 0.1, 2.0, 0.99, -8.7, '#17171d') // headset stand
  // PS5, standing beside the monitor: a black core between two white shells, with a blue edge glow
  add(0.26, 0.39, 0.045, 2.35, 0.97, -9.4, '#f4f6fa'); add(0.26, 0.39, 0.045, 2.35, 0.97, -9.25, '#f4f6fa'); add(0.25, 0.37, 0.055, 2.35, 0.97, -9.325, '#101018'); add(0.09, 0.11, 0.15, 2.35, 0.77, -9.325, '#e9edf3')
  // controllers: a white shell, black grips and light bar
  for (const [x, z, r] of [[1.84, -6.7, 0.5], [1.95, -6.45, -0.3]] as const) { P.push([box(0.15, 0.035, 0.1).rotateY(r).translate(x, 0.8, z), '#f4f6fa']); P.push([box(0.03, 0.036, 0.04).rotateY(r).translate(x, 0.8, z), '#15151d']); P.push([box(0.035, 0.04, 0.07).rotateY(r).translate(x + Math.cos(r) * 0.075, 0.797, z - Math.sin(r) * 0.075), '#1b1b24']); P.push([box(0.035, 0.04, 0.07).rotateY(r).translate(x - Math.cos(r) * 0.075, 0.797, z + Math.sin(r) * 0.075), '#1b1b24']) }
  for (let i = d0; i < P.length; i++) P[i][0].translate(dX, 0, 0) // the desk and all on it, back against the east wall
  // wall panelling behind the bed, shelving on the back wall, a wardrobe by the door
  for (let i = 0; i < 12; i++) add(0.06, 2.2, 0.16, -2.68 - dX, 1.2, -1.6 - i * 0.2, i % 2 ? '#5a4673' : '#4a3a63')
  add(0.5, 0.5, 0.42, -2.45 - dX, 0.25, -2.05, '#2a2233'); add(0.5, 0.5, 0.42, -2.45 - dX, 0.25, -4.95, '#2a2233'); add(0.46, 0.02, 0.38, -2.45 - dX, 0.51, -2.05, '#3a3047'); add(0.46, 0.02, 0.38, -2.45 - dX, 0.51, -4.95, '#3a3047')
  for (const [y, w] of [[1.5, 2.0], [2.0, 1.6], [2.5, 1.2]] as const) add(w, 0.04, 0.26, -1.6, y, -11.12 + dZ, '#d9c6a0')
  const bookCols = ['#c85c78', '#6a8fd8', '#e8c35a', '#7ab890', '#9b7ad8', '#e8855a']
  for (let i = 0; i < 9; i++) add(0.05, 0.22 + (i % 3) * 0.04, 0.18, -2.5 + i * 0.07, 1.62 + (i % 3) * 0.02, -11.1 + dZ, bookCols[i % 6])
  add(0.26, 0.2, 0.2, -1.4, 2.12, -11.1 + dZ, '#f1ece0'); add(0.16, 0.16, 0.16, -0.9, 2.1, -11.1 + dZ, '#e69a9a'); add(0.12, 0.28, 0.12, -1.0, 2.64, -11.1 + dZ, '#7ab8d8'); add(0.2, 0.14, 0.2, -1.6, 2.57, -11.1 + dZ, '#c8a6e8')
  add(1.4, 2.5, 0.55, -1.9, 1.25, -0.4, '#d9ccb6'); add(0.02, 2.3, 0.01, -1.9, 1.25, -0.12, '#a99c86'); add(0.05, 0.2, 0.03, -2.0, 1.2, -0.11, '#8a7d68'); add(0.05, 0.2, 0.03, -1.8, 1.2, -0.11, '#8a7d68')
  // a beanbag, a low side table with a lamp
  P.push([new THREE.SphereGeometry(0.5, 14, 10).scale(1, 0.62, 1).translate(0.4, 0.3, -9.9), '#8a6ad8']); P.push([new THREE.SphereGeometry(0.28, 10, 8).scale(1, 0.7, 1).translate(0.55, 0.62, -10.05), '#a28ae6'])
  // plants: pots with a spray of leaves
  const plant = (x: number, z: number, s: number) => { add(0.3 * s, 0.34 * s, 0.3 * s, x, 0.17 * s, z, '#e8e0d4'); add(0.26 * s, 0.03, 0.26 * s, x, 0.35 * s, z, '#4a3a2a'); for (let i = 0; i < 9; i++) { const a = i * 0.7; P.push([new THREE.SphereGeometry(0.2 * s, 7, 5).scale(0.45, 1.5, 0.28).rotateZ(Math.cos(a) * 0.5).rotateY(a).translate(x + Math.cos(a) * 0.11 * s, 0.7 * s + (i % 3) * 0.12 * s, z + Math.sin(a) * 0.11 * s), i % 2 ? '#4f9a58' : '#3e8a4c']) } }
  plant(2.3 + dX, -10.7 + dZ, 1.9); plant(-2.4 - dX, -10.7 + dZ, 1.5); plant(1.3, -0.5, 1.2); plant(2.5 + dX, -0.6, 1.0); plant(2.3 + dX, -5.4, 0.5)
  const body = solid(P); R.add(body)
  // curved ultra-wide monitor: screen (canvas), dark bezel, neck, base, LG label
  const SW = 960, SH = 411, scr = tex(SW, SH, (x) => frameAt(x, SW, SH, 0)); scr.wrapS = THREE.RepeatWrapping; scr.repeat.x = -1; scr.offset.x = 1
  const MR = 4, mw = 3.36, mh = 1.44, th = mw / MR, MY = 1.72
  const mon = new THREE.Group(); put(mon, 2.5 + dX, MY, -7.5)
  const screen = new THREE.Mesh(new THREE.CylinderGeometry(MR, MR, mh, 28, 1, true, Math.PI / 2 - th / 2, th), new THREE.MeshBasicMaterial({ map: scr, side: THREE.BackSide, toneMapped: false })); screen.position.x = -MR; mon.add(screen)
  const bezel = new THREE.Mesh(new THREE.CylinderGeometry(MR + 0.012, MR + 0.012, mh + 0.02, 28, 1, true, Math.PI / 2 - th / 2 - 0.004, th + 0.008), lam({ color: '#0e0e14', side: THREE.DoubleSide })); bezel.position.set(-MR, 0, 0); mon.add(bezel)
  const neck = solid([[box(0.1, MY - mh / 2 - 0.77, 0.08, 0.08, -(mh / 2 + (MY - mh / 2 - 0.77) / 2), 0), '#1b1b24'], [box(0.4, 0.014, 0.8, 0.0, -(MY - 0.775), 0), '#1b1b24']]); mon.add(neck)
  const lg = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.078), new THREE.MeshBasicMaterial({ map: tex(256, 40, (x) => { x.fillStyle = '#0e0e14'; x.fillRect(0, 0, 256, 40); x.fillStyle = '#c9ccd4'; x.font = '700 24px Arial'; x.textBaseline = 'middle'; x.fillText('LG', 14, 22); x.fillStyle = '#9aa0ac'; x.font = '600 18px Arial'; x.fillText('UltraGear', 52, 22); x.fillStyle = '#ff3d6b'; x.fillRect(206, 17, 8, 8) }) })); lg.rotation.y = -Math.PI / 2; lg.position.set(0.002, -mh / 2 + 0.05, 0.0); lg.scale.setScalar(0.5); mon.add(lg)
  const ps = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.03), new THREE.MeshBasicMaterial({ map: tex(128, 40, (x) => { x.fillStyle = '#101018'; x.fillRect(0, 0, 128, 40); x.fillStyle = '#e9edf3'; x.font = '700 28px Arial'; x.textBaseline = 'middle'; x.fillText('PS5', 12, 22) }) })); ps.rotation.y = -Math.PI / 2; put(ps, 2.2 + dX, 1.12, -9.325)
  const psGlow = strip(0.004, 0.36, 0.004, 2.22 + dX, 0.97, -9.35); psGlow.material = new THREE.MeshBasicMaterial({ color: '#4fa3ff' }); R.add(psGlow)
  // LED strips: desk edge, under shelves, along the ceiling line, skirting behind the bed
  R.add(strip(0.03, 0.025, 4.2, 1.9 + dX, 0.72, -7.5)); R.add(strip(0.03, 0.025, 4.2, 2.67 + dX, 0.72, -7.5))
  for (const [w, y] of [[2.0, 1.48], [1.6, 1.98], [1.2, 2.48]] as const) R.add(strip(w, 0.025, 0.03, -1.6, y, -11.0 + dZ))
  const top = WING.h * COTTAGE_LIFT * COTTAGE_KV - 0.08 // just under the ceiling line
  for (const [w, d, x, z] of [[5.3 + 2 * dX, 0.04, 0, -0.1], [5.3 + 2 * dX, 0.04, 0, -11.3 + dZ], [0.04, 11.2 - dZ, -2.68 - dX, -5.7 + dZ / 2], [0.04, 11.2 - dZ, 2.68 + dX, -5.7 + dZ / 2]] as const) R.add(strip(w, 0.04, d, x, top, z))
  R.add(strip(0.04, 0.05, 2.9, -2.66 - dX, 0.1, -3.5)); R.add(strip(0.04, 1.3, 0.04, -2.64 - dX, 1.3, -1.3)); R.add(strip(0.04, 1.3, 0.04, -2.64 - dX, 1.3, -5.7))
  // framed posters, a neon sign
  for (const [k, x, y, z, ry, w, h] of [[0, 0.95, 2.2, -11.2 + dZ, 0, 0.7, 0.93], [2, 1.8, 2.2, -11.2 + dZ, 0, 0.7, 0.93], [0, 2.69 + dX, 2.25, -4.6, -Math.PI / 2, 0.7, 0.93], [1, 2.69 + dX, 2.25, -10.4, -Math.PI / 2, 0.7, 0.93]] as const) {
    const f = new THREE.Mesh(box(w + 0.06, h + 0.06, 0.03), lam({ color: '#17171d' })); const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: poster(k) })); p.position.z = 0.017; f.add(p); put(f, x, y, z, ry)
  }
  const neon = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.47), new THREE.MeshBasicMaterial({ map: neonTex('good vibes', '#ff6fd0'), transparent: true, depthWrite: false })); put(neon, -2.66 - dX, 2.6, -3.5, Math.PI / 2)
  const neon2 = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.4), new THREE.MeshBasicMaterial({ map: neonTex('GAME ON', '#59c8ff'), transparent: true, depthWrite: false })); put(neon2, 2.66 + dX, 3.3, -7.5, -Math.PI / 2)
  // soft coloured glows (additive sprites) and one cycling light
  const glowT = tex(64, 64, (x) => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64) })
  const glows: THREE.Sprite[] = []; const glow = (x: number, y: number, z: number, s: number, h: number) => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowT, color: new THREE.Color().setHSL(h, 0.9, 0.55), transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending })); sp.scale.setScalar(s); put(sp, x, y, z); glows.push(sp) }
  glow(-2.3 - dX, 1.2, -3.5, 3.2, 0.78); glow(2.0 + dX, 1.2, -7.5, 2.8, 0.58); glow(-1.2, 1.9, -10.8 + dZ, 2.4, 0.9); glow(0, 3.9, -6, 4.2, 0.74)
  const light = new THREE.PointLight('#a066ff', 0, 9, 1.5); put(light, 0.2, 3.2, -6.5)
  // ride-side colliders: the desk, the plants, the nightstands, the wardrobe, the beanbag
  for (let z = -5.4; z >= -9.6; z -= 0.5) col(2.3 + dX, z, 0.45)
  col(0.4, -9.9, 0.55); col(-1.9, -0.4, 0.5); col(-1.4, -0.4, 0.4); col(-2.4, -0.4, 0.4); col(2.3 + dX, -10.7 + dZ, 0.4); col(-2.4 - dX, -10.7 + dZ, 0.35)
  for (let x = -2.5; x <= -0.4; x += 0.6) col(x, -11.1 + dZ, 0.25)

  let last = -1
  return {
    /** drift the colours; redraw the monitor (about 15 fps) only while someone is in the room */
    tick(t: number, inRoom: boolean, near: boolean) {
      if (near) {
        RGB.forEach((m, i) => m.color.setHSL(0.74 + 0.16 * Math.sin(t * 0.55 + i * 0.5), 0.9, 0.58))
        glows.forEach((s, i) => { const m = s.material as THREE.SpriteMaterial; m.color.setHSL(0.74 + 0.15 * Math.sin(t * 0.45 + i * 1.3), 0.9, 0.55) })
        light.color.setHSL(0.74 + 0.15 * Math.sin(t * 0.45), 0.85, 0.6)
      }
      light.intensity = inRoom ? 2.2 : 0
      if (inRoom && t - last > 0.066) { last = t; const x = (scr.image as HTMLCanvasElement).getContext('2d')!; frameAt(x, SW, SH, Date.now() / 1000); scr.needsUpdate = true }
    },
  }
}
