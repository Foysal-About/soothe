import * as THREE from 'three'
import type { CharacterConfig } from './config'

// Materials, built per character (the partner's ghost fade edits them, so rigs never share one) and small canvas
// textures built once and shared (never disposed with a rig). No image files: nothing to download.

const tex = new Map<string, THREE.CanvasTexture>()
function canvasTex(key: string, size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, repeat?: [number, number], srgb = true): THREE.CanvasTexture {
  let t = tex.get(key)
  if (!t) {
    const c = document.createElement('canvas'); c.width = c.height = size
    draw(c.getContext('2d')!, size)
    t = new THREE.CanvasTexture(c); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4
    if (repeat) t.repeat.set(...repeat)
    tex.set(key, t)
  }
  return t
}

/** soft knit: vertical ribs with a faint cable braid, as a bump map (grey = height) */
export const knitBump = () => canvasTex('knit', 128, (g, s) => {
  g.fillStyle = '#808080'; g.fillRect(0, 0, s, s)
  for (let x = 0; x < s; x += 8) { const gr = g.createLinearGradient(x, 0, x + 8, 0); gr.addColorStop(0, '#5a5a5a'); gr.addColorStop(0.5, '#c8c8c8'); gr.addColorStop(1, '#5a5a5a'); g.fillStyle = gr; g.fillRect(x, 0, 8, s) }
  g.globalAlpha = 0.35; g.fillStyle = '#404040'
  for (let y = 0; y < s; y += 6) for (let x = 0; x < s; x += 8) g.fillRect(x + 3, y + ((x / 8) % 2) * 3, 2, 3)
}, [3, 3], false)

/** denim: a diagonal twill, as a bump map */
export const twillBump = () => canvasTex('twill', 64, (g, s) => {
  g.fillStyle = '#909090'; g.fillRect(0, 0, s, s)
  g.strokeStyle = '#c0c0c0'; g.lineWidth = 2
  for (let i = -s; i < s * 2; i += 5) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + s, s); g.stroke() }
}, [5, 5], false)

/** the eye: iris with a darker rim and a lighter ring, a pupil, and two soft catchlights; drawn facing +Z on a sphere's front */
export const irisTex = (iris: string) => canvasTex('iris:' + iris, 256, (g, s) => {
  g.fillStyle = '#fbfaf7'; g.fillRect(0, 0, s, s)
  // the texture wraps a whole sphere (360 x 180 degrees), so a round iris of angular radius 0.5 rad is an ellipse 2:1 in pixels
  const cx = s / 2, cy = s / 2, R = 0.52 / (2 * Math.PI) * s
  g.translate(cx, cy); g.scale(1, 2); g.translate(-cx, -cy)
  const rad = g.createRadialGradient(cx, cy, R * 0.15, cx, cy, R)
  const c = new THREE.Color(iris)
  rad.addColorStop(0, '#' + c.clone().multiplyScalar(0.55).getHexString()); rad.addColorStop(0.55, '#' + c.getHexString()); rad.addColorStop(0.9, '#' + c.clone().lerp(new THREE.Color('#fff2d8'), 0.35).getHexString()); rad.addColorStop(1, '#' + c.clone().multiplyScalar(0.45).getHexString())
  g.fillStyle = rad; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill()
  g.fillStyle = '#1c1210'; g.beginPath(); g.arc(cx, cy, R * 0.42, 0, 7); g.fill()
  g.fillStyle = 'rgba(255,255,255,0.95)'; g.beginPath(); g.arc(cx - R * 0.34, cy - R * 0.38, R * 0.24, 0, 7); g.fill()
  g.fillStyle = 'rgba(255,255,255,0.6)'; g.beginPath(); g.arc(cx + R * 0.38, cy + R * 0.34, R * 0.11, 0, 7); g.fill()
})

/** a goat's eye: a big golden iris almost filling the eye, and the horizontal bar of a pupil (the giveaway of a goat face) */
export const goatIrisTex = (iris: string) => canvasTex('goat:' + iris, 256, (g, s) => {
  g.fillStyle = '#fbfaf7'; g.fillRect(0, 0, s, s)
  const cx = s / 2, cy = s / 2, R = 0.62 / (2 * Math.PI) * s
  g.translate(cx, cy); g.scale(1, 2); g.translate(-cx, -cy) // the sphere wrap: see irisTex
  const c = new THREE.Color(iris), rad = g.createRadialGradient(cx, cy, R * 0.1, cx, cy, R)
  rad.addColorStop(0, '#' + c.clone().lerp(new THREE.Color('#fff2c8'), 0.3).getHexString()); rad.addColorStop(0.7, '#' + c.getHexString()); rad.addColorStop(1, '#' + c.clone().multiplyScalar(0.5).getHexString())
  g.fillStyle = rad; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill()
  const w = R * 1.3, h = R * 0.34
  g.fillStyle = '#1c1210'; g.beginPath(); g.ellipse(cx, cy, w / 2, h / 2, 0, 0, 7); g.fill()
  g.fillStyle = 'rgba(255,255,255,0.95)'; g.beginPath(); g.arc(cx - R * 0.36, cy - R * 0.42, R * 0.2, 0, 7); g.fill()
  g.fillStyle = 'rgba(255,255,255,0.6)'; g.beginPath(); g.arc(cx + R * 0.4, cy + R * 0.36, R * 0.1, 0, 7); g.fill()
})

export const blushTex = () => canvasTex('blush', 64, (g, s) => {
  const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = r; g.fillRect(0, 0, s, s)
})

export interface Mats {
  skin: THREE.MeshStandardMaterial; lid: THREE.MeshStandardMaterial; eye: THREE.MeshStandardMaterial; brow: THREE.MeshStandardMaterial; lip: THREE.MeshStandardMaterial; mouthIn: THREE.MeshStandardMaterial
  blush: THREE.MeshBasicMaterial; hair: THREE.MeshStandardMaterial; top: THREE.MeshStandardMaterial; trim: THREE.MeshStandardMaterial
  bottom: THREE.MeshStandardMaterial; shoe: THREE.MeshStandardMaterial; sole: THREE.MeshStandardMaterial; accent: THREE.MeshStandardMaterial; metal: THREE.MeshStandardMaterial
}
const std = (color: string, rough: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, ...extra })

export function makeMaterials(c: CharacterConfig): Mats {
  const skin = std(c.skin.tone, 0.62), skinC = new THREE.Color(c.skin.tone)
  skin.emissive = skinC.clone().multiplyScalar(0.07)            // a little warmth from within, so shadows do not go grey
  const lid = std(c.skin.tone, 0.6); lid.emissive = skin.emissive.clone()
  const knit = c.top.style === 'tee' ? undefined : knitBump()
  return {
    skin, lid,
    eye: std('#ffffff', 0.18, { map: irisTex(c.eyes.iris), emissive: '#ffffff', emissiveIntensity: 0.28, emissiveMap: irisTex(c.eyes.iris) }),
    brow: std(c.brows.color, 0.7), lip: std(c.mouth.color, 0.45), mouthIn: std('#7a3340', 0.6),
    blush: new THREE.MeshBasicMaterial({ color: c.skin.blush, map: blushTex(), transparent: true, opacity: 0.5, depthWrite: false }),
    hair: std('#ffffff', 0.5, { vertexColors: true }),
    top: std(c.top.color, 0.95, { bumpMap: knit, bumpScale: 1.1 }),
    trim: std(c.top.trim, 0.9, { bumpMap: knit, bumpScale: 1.4 }),
    bottom: std(c.bottom.color, 0.88, { bumpMap: c.bottom.color && c.bottom.style !== 'skirt' ? twillBump() : undefined, bumpScale: 0.6 }),
    shoe: std(c.shoes.color, 0.5), sole: std(c.shoes.sole, 0.6), accent: std(c.shoes.accent, 0.55), metal: std('#d8c9a8', 0.3, { metalness: 0.7 }),
  }
}
