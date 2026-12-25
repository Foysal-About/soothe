import * as THREE from 'three'
import { rng } from '../proc/shapes'

// Canvas textures for Red: drawn once per key and shared by every rig (never disposed with one). No image files.

const cache = new Map<string, THREE.CanvasTexture>()
function tex(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, srgb = true): THREE.CanvasTexture {
  let t = cache.get(key)
  if (!t) {
    const c = document.createElement('canvas'); c.width = w; c.height = h
    draw(c.getContext('2d')!, w, h)
    t = new THREE.CanvasTexture(c); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter
    cache.set(key, t)
  }
  return t
}
const hex = (c: THREE.Color) => '#' + c.getHexString()

/** a small all-over floral print (tileable): five-petal blossoms with centres, buds and leaf sprigs on a ground colour */
export const floral = (ground: string, petal: string, petal2: string, leaf: string) => tex(`floral:${ground}${petal}${petal2}${leaf}`, 512, 512, (g, s) => {
  g.fillStyle = ground; g.fillRect(0, 0, s, s)
  const r = rng(7), G = new THREE.Color(ground)
  // faint woven texture in the ground
  for (let i = 0; i < 2200; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '90,40,50'},${0.03 + r() * 0.03})`; g.fillRect(r() * s, r() * s, 1 + r() * 3, 1) }
  const wrap = (fn: (x: number, y: number) => void, x: number, y: number) => { for (const dx of [-s, 0, s]) for (const dy of [-s, 0, s]) fn(x + dx, y + dy) }
  const leafAt = (x: number, y: number, a: number, L: number) => {
    g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = leaf
    g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(L * 0.5, -L * 0.32, L, 0); g.quadraticCurveTo(L * 0.5, L * 0.32, 0, 0); g.fill()
    g.strokeStyle = hex(new THREE.Color(leaf).multiplyScalar(0.7)); g.lineWidth = 0.8; g.beginPath(); g.moveTo(0, 0); g.lineTo(L * 0.85, 0); g.stroke(); g.restore()
  }
  const flower = (x: number, y: number, R: number, a0: number, col: string) => {
    const c = new THREE.Color(col)
    for (let k = 0; k < 5; k++) {
      const a = a0 + (k / 5) * Math.PI * 2, px = x + Math.cos(a) * R * 0.55, py = y + Math.sin(a) * R * 0.55
      const gr = g.createRadialGradient(px, py, 0, px, py, R * 0.62)
      gr.addColorStop(0, hex(c.clone().lerp(new THREE.Color('#ffffff'), 0.35))); gr.addColorStop(0.8, col); gr.addColorStop(1, hex(c.clone().multiplyScalar(0.82)))
      g.fillStyle = gr; g.beginPath(); g.ellipse(px, py, R * 0.6, R * 0.44, a, 0, Math.PI * 2); g.fill()
    }
    g.fillStyle = '#e8b64c'; g.beginPath(); g.arc(x, y, R * 0.2, 0, 7); g.fill()
    g.fillStyle = 'rgba(150,90,30,0.7)'; for (let k = 0; k < 6; k++) { const a = r() * 7; g.fillRect(x + Math.cos(a) * R * 0.12, y + Math.sin(a) * R * 0.12, 1.2, 1.2) }
  }
  // blossoms on a jittered grid so the print reads as even but hand-drawn
  const N = 6, cell = s / N
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const x = (i + 0.5 + (r() - 0.5) * 0.55) * cell + (j % 2) * cell * 0.5, y = (j + 0.5 + (r() - 0.5) * 0.55) * cell
    const R = cell * (0.2 + r() * 0.1), a = r() * 7, col = r() < 0.62 ? petal : petal2
    wrap((xx, yy) => { leafAt(xx, yy, a + 2.2, R * 1.5); leafAt(xx, yy, a + 3.6, R * 1.2) }, x, y)
    wrap((xx, yy) => flower(xx, yy, R, a, col), x, y)
    // a little bud between
    const bx = x + cell * 0.45, by = y + cell * 0.3
    wrap((xx, yy) => { leafAt(xx, yy, a, R * 0.8); g.fillStyle = col; g.beginPath(); g.arc(xx, yy, R * 0.22, 0, 7); g.fill() }, bx, by)
  }
  void G
})

/** a tileable check (flannel, tartan): broad bands of the line colour both ways, crossing darker, with a fine overcheck */
export const check = (ground: string, line: string) => tex(`check:${ground}${line}`, 256, 256, (g, s) => {
  g.fillStyle = ground; g.fillRect(0, 0, s, s)
  const band = (a: number, w: number, col: string, alpha: number) => { g.globalAlpha = alpha; g.fillStyle = col; g.fillRect(a, 0, w, s); g.fillRect(0, a, s, w) }
  band(0, s * 0.34, line, 0.55); band(s * 0.5, s * 0.12, line, 0.45); band(s * 0.78, s * 0.04, '#f4efe4', 0.35); band(s * 0.2, s * 0.02, '#f4efe4', 0.25)
  g.globalAlpha = 1
  const r = rng(11); for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},0.05)`; g.fillRect(r() * s, r() * s, 1 + r() * 2, 1) } // brushed flannel
})

/** woven fabric height (grey = flat): plain weave for cotton/linen, twill for wool and denim */
export const weave = (kind: 'plain' | 'twill' | 'knit') => tex('weave:' + kind, 256, 256, (g, s) => {
  g.fillStyle = '#808080'; g.fillRect(0, 0, s, s)
  const r = rng(kind.length * 31)
  if (kind === 'plain') {
    const n = 64, c = s / n
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const over = (i + j) % 2 === 0, v = 110 + Math.floor(r() * 40) + (over ? 60 : 0)
      const gr = over ? g.createLinearGradient(i * c, 0, i * c + c, 0) : g.createLinearGradient(0, j * c, 0, j * c + c)
      gr.addColorStop(0, `rgb(${v - 50},${v - 50},${v - 50})`); gr.addColorStop(0.5, `rgb(${v},${v},${v})`); gr.addColorStop(1, `rgb(${v - 50},${v - 50},${v - 50})`)
      g.fillStyle = gr; g.fillRect(i * c, j * c, c, c)
    }
    // slubs: thicker threads here and there, as in linen
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(255,255,255,${0.15 + r() * 0.2})`; g.fillRect(0, r() * s, s, 1.5) }
  } else if (kind === 'twill') {
    g.lineWidth = 2.2
    for (let i = -s; i < s * 2; i += 4) { g.strokeStyle = `rgb(${150 + r() * 50},${150 + r() * 50},${150 + r() * 50})`; g.beginPath(); g.moveTo(i, 0); g.lineTo(i + s, s); g.stroke() }
    for (let i = 0; i < 3000; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.12})`; g.fillRect(r() * s, r() * s, 1, 1) }
  } else {
    for (let x = 0; x < s; x += 8) for (let y = 0; y < s; y += 8) {
      const gr = g.createRadialGradient(x + 4, y + 4, 0, x + 4, y + 4, 5); gr.addColorStop(0, '#d0d0d0'); gr.addColorStop(1, '#505050')
      g.fillStyle = gr; g.beginPath(); g.ellipse(x + 2.5, y + 4, 2.4, 4, 0.5, 0, 7); g.ellipse(x + 5.5, y + 4, 2.4, 4, -0.5, 0, 7); g.fill()
    }
  }
}, false)

/** leather: soft grain with a few creases (height) */
export const leather = () => tex('leather', 256, 256, (g, s) => {
  g.fillStyle = '#808080'; g.fillRect(0, 0, s, s)
  const r = rng(3)
  for (let i = 0; i < 9000; i++) { const v = 90 + r() * 90; g.fillStyle = `rgba(${v},${v},${v},0.5)`; g.beginPath(); g.arc(r() * s, r() * s, 0.6 + r() * 1.6, 0, 7); g.fill() }
  g.strokeStyle = 'rgba(40,40,40,0.35)'; g.lineWidth = 1
  for (let i = 0; i < 30; i++) { g.beginPath(); let x = r() * s, y = r() * s; g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (r() - 0.5) * 30; y += (r() - 0.5) * 10; g.lineTo(x, y) } g.stroke() }
}, false)

/** hair strands across the card's width; alpha thins toward the tip (v = 1) and between strands */
export const strands = () => tex('strands', 256, 512, (g, w, h) => {
  g.clearRect(0, 0, w, h)
  const r = rng(11)
  for (let i = 0; i < 260; i++) {
    const x = r() * w, len = h * (0.45 + r() * 0.55), lw = 0.9 + r() * 1.5, v = 165 + Math.floor(r() * 90)
    const gr = g.createLinearGradient(0, 0, 0, len)
    gr.addColorStop(0, `rgba(${v},${v},${v},1)`); gr.addColorStop(0.75, `rgba(${v},${v},${v},0.95)`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`)
    g.strokeStyle = gr; g.lineWidth = lw
    g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + (r() - 0.5) * 10, len * 0.3, x + (r() - 0.5) * 14, len * 0.7, x + (r() - 0.5) * 12, len); g.stroke()
  }
  // card edges fade so cards do not show their outline
  const img = g.getImageData(0, 0, w, h), d = img.data
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const e = Math.min(x, w - 1 - x) / (w * 0.14); if (e < 1) d[(y * w + x) * 4 + 3] *= Math.max(0, e) }
  g.putImageData(img, 0, 0)
})

/** the hair shell's texture: close strands on a dark ground, no holes, tiling both ways (strands run along v) */
export const strandsSolid = () => tex('strandsSolid', 256, 256, (g, w, h) => {
  g.fillStyle = '#5a5a5a'; g.fillRect(0, 0, w, h)
  const r = rng(13)
  for (let i = 0; i < 520; i++) {
    const x = r() * w, v = 110 + Math.floor(r() * 145), lw = 0.7 + r() * 1.6, dx = (r() - 0.5) * 6
    g.strokeStyle = `rgba(${v},${v},${v},${0.5 + r() * 0.5})`; g.lineWidth = lw
    for (const ox of [-w, 0, w]) { g.beginPath(); g.moveTo(x + ox, -2); g.bezierCurveTo(x + ox + dx, h * 0.33, x + ox - dx, h * 0.66, x + ox, h + 2); g.stroke() }
  }
})

/** a realistic iris on its sclera, planar-mapped onto the eye's front (u,v = 0.5 is the pupil) */
export const iris = (col: string) => tex('riris:' + col, 512, 512, (g, s) => {
  const c = new THREE.Color(col), cx = s / 2, cy = s / 2, R = s * 0.275, r = rng(5)
  // sclera: warm white, pinker and veined toward the corners
  const sg = g.createRadialGradient(cx, cy, R, cx, cy, s * 0.55); sg.addColorStop(0, '#f4efe8'); sg.addColorStop(0.7, '#ece0d6'); sg.addColorStop(1, '#e2c2b8')
  g.fillStyle = sg; g.fillRect(0, 0, s, s)
  g.strokeStyle = 'rgba(190,70,70,0.22)'; g.lineWidth = 0.8
  for (let i = 0; i < 26; i++) { const a = r() * 7; let x = cx + Math.cos(a) * s * 0.5, y = cy + Math.sin(a) * s * 0.5; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 5; k++) { x += (cx - x) * 0.12 + (r() - 0.5) * 12; y += (cy - y) * 0.12 + (r() - 0.5) * 12; g.lineTo(x, y) } g.stroke() }
  // iris body
  const ig = g.createRadialGradient(cx, cy, R * 0.2, cx, cy, R)
  ig.addColorStop(0, hex(c.clone().lerp(new THREE.Color('#d9a64a'), 0.45))); ig.addColorStop(0.35, hex(c.clone().multiplyScalar(1.1))); ig.addColorStop(0.85, hex(c)); ig.addColorStop(1, hex(c.clone().multiplyScalar(0.45)))
  g.fillStyle = ig; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill()
  // radial fibres and crypts
  for (let i = 0; i < 420; i++) {
    const a = r() * Math.PI * 2, r0 = R * (0.28 + r() * 0.1), r1 = R * (0.7 + r() * 0.3), l = r() < 0.5
    g.strokeStyle = l ? `rgba(255,236,200,${0.08 + r() * 0.14})` : `rgba(20,10,5,${0.1 + r() * 0.16})`; g.lineWidth = 0.6 + r() * 1.2
    g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a + (r() - 0.5) * 0.08) * r1, cy + Math.sin(a + (r() - 0.5) * 0.08) * r1); g.stroke()
  }
  for (let i = 0; i < 40; i++) { const a = r() * 7, d = R * (0.45 + r() * 0.4); g.fillStyle = `rgba(15,8,4,${0.15 + r() * 0.2})`; g.beginPath(); g.ellipse(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 2 + r() * 4, 1 + r() * 2, a, 0, 7); g.fill() }
  // collarette ring and the dark limbal ring
  g.strokeStyle = `rgba(255,220,160,0.22)`; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, R * 0.42, 0, 7); g.stroke()
  const lg = g.createRadialGradient(cx, cy, R * 0.86, cx, cy, R * 1.04); lg.addColorStop(0, 'rgba(0,0,0,0)'); lg.addColorStop(0.7, 'rgba(10,6,4,0.65)'); lg.addColorStop(1, 'rgba(10,6,4,0)')
  g.fillStyle = lg; g.beginPath(); g.arc(cx, cy, R * 1.05, 0, 7); g.fill()
  // pupil
  const pg = g.createRadialGradient(cx, cy, 0, cx, cy, R * 0.36); pg.addColorStop(0, '#050404'); pg.addColorStop(0.85, '#0b0807'); pg.addColorStop(1, 'rgba(11,8,7,0)')
  g.fillStyle = pg; g.beginPath(); g.arc(cx, cy, R * 0.36, 0, 7); g.fill()
})
