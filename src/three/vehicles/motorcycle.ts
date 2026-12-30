// A Royal Enfield Classic 350 (the J-series), built in code: no model file. Proportions follow the published figures
// (wheelbase 1390 mm, seat 805 mm, length 2145 mm, bars 785 mm wide, 19"/18" spoked wheels, 26° rake, 195 kg). The tank
// badge and side-panel script are drawn stand-ins, not the maker's artwork. Forward is +Z, +X is the bike's left (the
// chain, the gear lever and the side stand), -X its right (the exhaust and the brake pedal).
//
// Physics run on the owner's screen (the Fleet rule: whoever rides in front); the other screen follows the pose.
//   - Engine and box: the 349 cc single's torque curve through five gears (km/h per 1000 rpm), shifting itself by load, a
//     clutch that slips pulling away in first, engine braking, a limiter. Neutral when parked with the throttle shut.
//   - Grip per surface (audio/surface.ts): asphalt, gravel, grass, mud, sand, snow, boards. It limits braking, drive (the
//     rear wheel spins) and lean, and sets rolling resistance and how bumpy the ride is. Drag and slope act as well.
//   - Steering: below a jog the bars turn it (bicycle kinematics); with speed the stick sets a lean and the lean sets the
//     turn rate (g·tanφ/v), so it carves. Stopped, a foot goes down; parked, it rests on its side stand. Held S at a stop
//     walks it backwards (no reverse gear on a Bullet).
//   - Suspension (both screens, visual): fork and twin shocks as two spring-dampers on a frame that heaves and pitches,
//     fed by the ground under each wheel plus the surface's roughness, with dive under braking and squat under power.
// Wire: the pose rides in the vehicle fields (`r` the lean, `a` the bars, `p` the throttle); paint, finish, lights,
// indicators, engine and brake light ride in NetState.vm (see extra()).
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { Vehicle, VK, type DriveIn, type RiderPose, type VehPose } from './vehicle'
import { height, slope, waterDepth } from '../terrain'
import { EDGE, edgeR } from '../outer'
import { inRidge } from '../ridge'
import { inCottage } from '../landmarks'
import { surfaceAt } from '../../audio/surface'
import type { Surface } from '../../audio/synth'

type V3 = THREE.Vector3
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)
const clamp = THREE.MathUtils.clamp
const sm = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))

/* ------------------------------------------------------------------ the machine's numbers ------------------------------------------------------------------ */

const WB = 1.39, ZF = WB / 2, ZR = -WB / 2, RF = 0.331, RR = 0.325
const RAKE = 0.4538 // 26°
/** the steering head: the steering axis passes through it; the steering frame's +y runs up that axis, +z ahead of it */
const HEAD = V(0, 0.98, 0.345)
const MS = new THREE.Matrix4().makeRotationX(-RAKE).setPosition(HEAD), MSI = MS.clone().invert()
/** a point given in the steering frame, in the bike's frame (wheels straight, fork at its static sag) */
const S = (x: number, y: number, z: number) => V(x, y, z).applyMatrix4(MS)
const AXLE_F = V(0, RF, ZF).applyMatrix4(MSI) // ≈ (0, -0.737, 0.030): the fork's 30 mm offset
const PIVOT = V(0, 0.4, -0.14), ARM = V(0, RR - 0.4, ZR + 0.14), ARM_L = Math.hypot(ARM.y, ARM.z), ARM_PSI = Math.asin(ARM.y / ARM_L)
const SHOCK_UP = [V(0.135, 0.79, -0.535), V(-0.135, 0.79, -0.535)], SHOCK_LO = [V(0.135, 0.36, -0.615), V(-0.135, 0.36, -0.615)]
const SHOCK_L = SHOCK_UP[0].distanceTo(SHOCK_LO[0])
const STAND_P = V(0.12, 0.24, -0.08)
/** parked on the side stand it leans onto its left (+x) side; stopped with a rider, a foot down, a touch */
export const STAND_LEAN = -0.2
const FOOT_LEAN = -0.05

export const IDLE = 900, REDLINE = 6100, LIMIT = 6500
/** km/h per 1000 rpm in each gear (0 is neutral) */
const KPH = [0, 7.4, 10.8, 14.2, 16.9, 19.6]
const TQ: [number, number][] = [[0, 10], [900, 18], [2000, 23], [3000, 25.5], [4000, 27], [5000, 26.3], [6100, 23.6], [6600, 20]]
function torque(rpm: number) { for (let i = 1; i < TQ.length; i++) if (rpm <= TQ[i][0]) { const [r0, t0] = TQ[i - 1], [r1, t1] = TQ[i]; return t0 + (t1 - t0) * (rpm - r0) / (r1 - r0) } return TQ[TQ.length - 1][1] }
const M_BIKE = 195, M_RIDER = 72, GRAV = 9.8
/** per surface: grip (μ), rolling resistance, bump height (m) */
const GRIP: Record<Surface, [number, number, number]> = {
  stone: [0.95, 0.015, 0.002], wood: [0.7, 0.022, 0.005], gravel: [0.62, 0.03, 0.012], grass: [0.55, 0.045, 0.016], leaf: [0.5, 0.05, 0.014],
  mud: [0.4, 0.075, 0.018], sand: [0.42, 0.1, 0.01], snow: [0.3, 0.06, 0.008], water: [0.45, 0.12, 0.006],
}
const SUS = { kF: 22000, kR: 30000, cF: 1500, cR: 1900, sagF: 0.035, sagR: 0.025, travF: 0.13, travR: 0.08, I: 60 }

/* ------------------------------------------------------------------ paint ------------------------------------------------------------------ */

export interface Paint { name: string; c: string; seat: string; matte?: boolean; chrome?: boolean }
/** the colourways (wire values: the index, append only) */
export const PAINTS: Paint[] = [
  { name: 'Redditch Red', c: '#8e1b1e', seat: '#221e1b' },
  { name: 'Halcyon Green', c: '#1d4a3a', seat: '#5a3b26' },
  { name: 'Halcyon Blue', c: '#1f3656', seat: '#5a3b26' },
  { name: 'Halcyon Black', c: '#0f1012', seat: '#5a3b26' },
  { name: 'Desert Sand', c: '#a38f6a', seat: '#2a2622', matte: true },
  { name: 'Marsh Grey', c: '#5a5d55', seat: '#2a2622', matte: true },
  { name: 'Chrome Red', c: '#7c0e16', seat: '#221e1b', chrome: true },
  { name: 'Chrome Bronze', c: '#5c3a22', seat: '#3a2a20', chrome: true },
]
export const FINISHES = ['Chrome', 'Stealth black'] as const
/** a look as one small number: paint index (3 bits) and the finish (bit 3: blacked-out exhaust, rims and engine) */
export const lookCode = (paint: number, dark: boolean) => (paint & 7) | (dark ? 8 : 0)

/* ------------------------------------------------------------------ textures (drawn once, only where there is a document) ------------------------------------------------------------------ */

function canvasTex(w: number, h: number, draw: (x: CanvasRenderingContext2D) => void, srgb = true): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); if (!x) return null
  draw(x); const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t
}
/** tyre tread, as a bump map: one block of the pattern (u around the tyre, v across it); grooves are dark */
const treadTex = () => canvasTex(64, 128, (x) => {
  x.fillStyle = '#fff'; x.fillRect(0, 0, 64, 128); x.strokeStyle = '#000'; x.lineCap = 'round'
  x.lineWidth = 5; x.beginPath(); x.moveTo(8, 40); x.lineTo(32, 56); x.lineTo(56, 40); x.stroke() // a chevron across the crown
  x.beginPath(); x.moveTo(8, 88); x.lineTo(32, 72); x.lineTo(56, 88); x.stroke()
  x.lineWidth = 4; x.beginPath(); x.moveTo(20, 26); x.lineTo(44, 20); x.moveTo(20, 102); x.lineTo(44, 108); x.stroke() // shoulder slashes
  x.fillStyle = '#000'; x.fillRect(0, 62, 64, 4) // the centre groove
}, false)
const badgeTex = () => canvasTex(512, 160, (x) => {
  x.clearRect(0, 0, 512, 160)
  const g = x.createLinearGradient(0, 20, 0, 140); g.addColorStop(0, '#f6e3a6'); g.addColorStop(0.5, '#c99a3c'); g.addColorStop(1, '#8a6420')
  x.strokeStyle = g; x.lineWidth = 7; x.beginPath(); x.roundRect(14, 22, 484, 116, 58); x.stroke()
  x.lineWidth = 2.5; x.beginPath(); x.roundRect(28, 34, 456, 92, 46); x.stroke()
  x.fillStyle = g; x.font = 'bold 64px Georgia, "Times New Roman", serif'; x.textAlign = 'center'; x.textBaseline = 'middle'
  x.fillText('ROYAL ENFIELD', 256, 84)
})
const scriptTex = () => canvasTex(512, 128, (x) => {
  x.clearRect(0, 0, 512, 128); x.fillStyle = '#d8b25a'; x.textAlign = 'center'; x.textBaseline = 'middle'
  x.font = 'italic bold 66px Georgia, "Times New Roman", serif'; x.fillText('Classic 350', 256, 66)
})
const dialTex = () => canvasTex(256, 256, (x) => {
  const c = 128; x.fillStyle = '#f2e9d4'; x.beginPath(); x.arc(c, c, 128, 0, 7); x.fill()
  x.strokeStyle = '#1d1d1d'; x.fillStyle = '#1d1d1d'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = 'bold 20px Georgia, serif'
  for (let k = 0; k <= 28; k++) { // 0 to 140 km/h over 240°, a number every 20
    const a = (-210 + (k / 28) * 240) * Math.PI / 180, big = k % 4 === 0, r0 = big ? 96 : 104
    x.lineWidth = big ? 4 : 2; x.beginPath(); x.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0); x.lineTo(c + Math.cos(a) * 116, c + Math.sin(a) * 116); x.stroke()
    if (big) x.fillText(String(k * 5), c + Math.cos(a) * 76, c + Math.sin(a) * 76)
  }
  x.fillStyle = '#3a4a3e'; x.fillRect(c - 30, c + 34, 60, 22) // the little LCD
  x.fillStyle = '#9a1a1a'; x.font = 'bold 13px Georgia, serif'; x.fillText('km/h', c, c - 30)
})
const plateTex = () => canvasTex(256, 128, (x) => {
  x.fillStyle = '#f4f1e8'; x.fillRect(0, 0, 256, 128); x.strokeStyle = '#1a1a1a'; x.lineWidth = 6; x.strokeRect(6, 6, 244, 116)
  x.fillStyle = '#1a1a1a'; x.font = 'bold 46px "Arial Narrow", Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('SOOTHE', 128, 64)
})

function materials() {
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o)
  const coat = () => new THREE.MeshPhysicalMaterial({ color: '#8e1b1e', metalness: 0.35, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 0.9, side: THREE.DoubleSide })
  const tread = treadTex(); if (tread) { tread.wrapS = tread.wrapT = THREE.RepeatWrapping; tread.repeat.set(44, 1) }
  const badge = badgeTex(), script = scriptTex(), dial = dialTex(), plate = plateTex()
  return {
    paint: coat(), tank: coat(),
    /** exhaust, rims, headlight shell: chrome, or black with the Stealth finish */
    trim: std({ color: '#e9eaee', metalness: 1, roughness: 0.07, envMapIntensity: 1.3 }),
    chrome: std({ color: '#e2e4e8', metalness: 1, roughness: 0.09, envMapIntensity: 1.3 }),
    frame: std({ color: '#121314', metalness: 0.45, roughness: 0.32 }),
    /** cases, fins and fork legs: polished alloy, or black with the Stealth finish */
    engine: std({ color: '#b9bbbe', metalness: 0.7, roughness: 0.34 }),
    dark: std({ color: '#2a2b2e', metalness: 0.5, roughness: 0.5 }),
    rubber: std({ color: '#19191a', roughness: 0.92 }),
    tyre: std({ color: '#1f1f21', roughness: 0.86, ...(tread ? { bumpMap: tread, bumpScale: 1.6 } : {}) }),
    seat: std({ color: '#221e1b', roughness: 0.58 }),
    steel: std({ color: '#a9abae', metalness: 0.85, roughness: 0.26 }),
    gold: std({ color: '#cda24c', metalness: 0.9, roughness: 0.28 }),
    lens: std({ color: '#f5f1e6', roughness: 0.06, metalness: 0.1, emissive: '#fff1c9', emissiveIntensity: 0 }),
    pilot: std({ color: '#f1ecdf', roughness: 0.1, emissive: '#ffe2a8', emissiveIntensity: 0 }),
    tail: std({ color: '#6e0f0f', roughness: 0.2, emissive: '#ff2a1a', emissiveIntensity: 0 }),
    indL: std({ color: '#b8701c', roughness: 0.2, emissive: '#ff9a1a', emissiveIntensity: 0 }),
    indR: std({ color: '#b8701c', roughness: 0.2, emissive: '#ff9a1a', emissiveIntensity: 0 }),
    mirror: std({ color: '#dfe6ec', metalness: 1, roughness: 0.02, envMapIntensity: 1.6 }),
    dial: new THREE.MeshBasicMaterial({ color: '#f2e9d4', ...(dial ? { map: dial, color: '#ffffff' } : {}) }),
    needle: new THREE.MeshBasicMaterial({ color: '#c0281c' }),
    badge: std({ color: '#ffffff', metalness: 0.6, roughness: 0.3, transparent: true, alphaTest: 0.05, ...(badge ? { map: badge } : { opacity: 0 }) }),
    script: std({ color: '#ffffff', metalness: 0.6, roughness: 0.3, transparent: true, alphaTest: 0.05, ...(script ? { map: script } : { opacity: 0 }) }),
    plate: std({ color: '#f2efe6', roughness: 0.5, ...(plate ? { map: plate, color: '#ffffff' } : {}) }),
  }
}
type Mats = ReturnType<typeof materials>

/* ------------------------------------------------------------------ geometry helpers ------------------------------------------------------------------ */

/** collects pieces per material, then merges them into one mesh per material (a draw call each) under a part */
class Kit {
  private m = new Map<THREE.Material, THREE.BufferGeometry[]>()
  add(mat: THREE.Material, g: THREE.BufferGeometry) { const l = this.m.get(mat); if (l) l.push(g); else this.m.set(mat, [g]); return g }
  build(parent: THREE.Object3D, to: THREE.Matrix4 | null, shadow: Set<THREE.Material>) {
    for (const [mat, list] of this.m) {
      const gs = list.map((g) => {
        const n = g.index ? g.toNonIndexed() : g; if (n !== g) g.dispose()
        for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') n.deleteAttribute(k)
        if (!n.attributes.normal) n.computeVertexNormals()
        if (!n.attributes.uv) n.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n.attributes.position.count * 2), 2))
        if (to) n.applyMatrix4(to)
        return n
      })
      const g = mergeGeometries(gs, false); gs.forEach((x) => x.dispose()); if (!g) continue
      g.computeBoundingSphere()
      const mesh = new THREE.Mesh(g, mat); mesh.castShadow = shadow.has(mat); mesh.receiveShadow = true; parent.add(mesh)
    }
    this.m.clear()
  }
}
const UP = V(0, 1, 0)
/** a cylinder from a to b */
function rod(a: V3, b: V3, r: number, seg = 8, r2 = r) {
  const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r2, r, d.length(), seg)
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize())); return g.translate(a.x + d.x / 2, a.y + d.y / 2, a.z + d.z / 2)
}
/** a tube through points */
const tube = (pts: V3[], r: number, seg = 0, rs = 8, closed = false) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, closed, 'catmullrom', 0.5), seg || pts.length * 8, r, rs, closed)
/** a profile (radius, height) turned about an axis: 'y' up, 'x'/'-x' to the left/right, 'z'/'-z' ahead/behind (height runs that way) */
function lathe(prof: [number, number][], axis: 'x' | '-x' | 'y' | 'z' | '-z', seg = 24) {
  const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), seg)
  if (axis === 'x') g.rotateZ(-Math.PI / 2); else if (axis === '-x') g.rotateZ(Math.PI / 2); else if (axis === 'z') g.rotateX(Math.PI / 2); else if (axis === '-z') g.rotateX(-Math.PI / 2)
  return g
}
const rbox = (w: number, h: number, d: number, r: number, x: number, y: number, z: number) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3)).translate(x, y, z)
/** a box whose long side (z) runs from a to b */
function slab(a: V3, b: V3, w: number, h: number, r: number) {
  const d = b.clone().sub(a), g = new RoundedBoxGeometry(w, h, d.length(), 2, Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3))
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), d.clone().normalize())); return g.translate(a.x + d.x / 2, a.y + d.y / 2, a.z + d.z / 2)
}
/** reverse every triangle (after a mirroring transform) */
function flip(g: THREE.BufferGeometry) {
  const n = g.index ? g.toNonIndexed() : g
  for (const k of Object.keys(n.attributes)) { const a = n.attributes[k] as THREE.BufferAttribute, s = a.itemSize, arr = a.array as Float32Array; for (let i = 0; i < a.count; i += 3) for (let c = 0; c < s; c++) { const t = arr[(i + 1) * s + c]; arr[(i + 1) * s + c] = arr[(i + 2) * s + c]; arr[(i + 2) * s + c] = t } }
  n.computeVertexNormals(); return n
}
/** a closed skin through superellipse sections, s 0 (rear) .. 1 (front); the seam runs underneath */
interface Sec { z: number; w: number; yc: number; ht: number; hb: number; n: number }
function skin(f: (s: number) => Sec, rings = 28, segs = 36) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = []
  for (let i = 0; i <= rings; i++) {
    const s = i / rings, q = f(s), e = 2 / q.n
    for (let j = 0; j <= segs; j++) {
      const a = -Math.PI / 2 + (j / segs) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a)
      pos.push(q.w * Math.sign(c) * Math.abs(c) ** e, q.yc + (sn >= 0 ? q.ht : q.hb) * Math.sign(sn) * Math.abs(sn) ** e, q.z); uv.push(j / segs, s)
    }
  }
  for (let i = 0; i < rings; i++) for (let j = 0; j < segs; j++) { const a = i * (segs + 1) + j, b = a + 1, c = a + segs + 1, d = c + 1; idx.push(a, b, c, b, d, c) }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals()
  return g
}
/** a valanced mudguard: a U section swept round an axle at c (in the y-z plane) from angle a0 to a1 (0 ahead, π/2 up) */
function guard(c: V3, R: number, half: number, drop: number, a0: number, a1: number, n = 28) {
  const P = 8, pos: number[] = [], idx: number[] = []
  for (let i = 0; i <= n; i++) {
    const t = a0 + (a1 - a0) * i / n, sy = Math.sin(t), cz = Math.cos(t)
    for (let k = 0; k <= P; k++) { const x = half * (-1 + 2 * k / P), r = R - drop * Math.abs(x / half) ** 2.2; pos.push(x, c.y + r * sy, c.z + r * cz) }
  }
  for (let i = 0; i < n; i++) for (let k = 0; k < P; k++) { const a = i * (P + 1) + k, b = a + 1, cc = a + P + 1, d = cc + 1; idx.push(a, cc, b, b, cc, d) }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g
}

/** the fuel tank: a teardrop, tallest and widest ahead, s 0 (rear, at the seat) .. 1 (front, at the head) */
const tankSec = (s: number): Sec => {
  const r = (1 - Math.abs(2 * s - 1) ** 3) ** (1 / 3), yt = 0.955 + 0.075 * s, yb = 0.8 + 0.06 * s, h = r * (yt - yb) / 2
  return { z: -0.2 + 0.53 * s, w: r * (0.1 + 0.06 * s), yc: (yt + yb) / 2, ht: h, hb: h, n: 2.5 }
}
/** a point on the tank at s, at angle a above the side's middle (sx +1 left, -1 right), pushed out by `out` */
function tankPt(s: number, a: number, sx: number, out = 0.002) {
  const q = tankSec(s), e = 2 / q.n, c = Math.cos(a), sn = Math.sin(a)
  const x = q.w * Math.abs(c) ** e, y = (sn >= 0 ? q.ht : q.hb) * Math.sign(sn) * Math.abs(sn) ** e, l = Math.hypot(x, y) || 1
  return V(sx * (x + out * x / l), q.yc + y + out * y / l, q.z)
}
/** the rider's saddle (dips in the middle, rises to meet the tank) and the pillion pad */
const seatSec = (s: number): Sec => {
  const r = (1 - Math.abs(2 * s - 1) ** 4) ** 0.25, top = 0.81 + 0.14 * (s - 0.5) ** 2 + 0.02 * (s - 0.5), yb = 0.755, h = r * (top - yb) / 2
  return { z: -0.53 + 0.36 * s, w: r * (0.165 - 0.1 * s), yc: (top + yb) / 2, ht: h, hb: h, n: 3.2 }
}
const pillionSec = (s: number): Sec => { const r = (1 - Math.abs(2 * s - 1) ** 4) ** 0.25, h = r * 0.032; return { z: -0.82 + 0.265 * s, w: r * 0.125, yc: 0.833, ht: h, hb: h, n: 3 } }

/** one spoked wheel about the y axis (the caller turns it onto x): tyre, rim, hub, spokes, disc and sprocket */
function wheel(k: Kit, M: Mats, R: number, rim: number, w: number, hubR: number, spokes: number, disc: number, sprocket: boolean) {
  const h = R - rim, tw = w / 2
  k.add(M.tyre, new THREE.LatheGeometry(([[rim + 0.004, -tw * 0.78], [rim + h * 0.35, -tw], [rim + h * 0.7, -tw * 0.98], [R - h * 0.12, -tw * 0.8], [R - 0.004, -tw * 0.4], [R, 0], [R - 0.004, tw * 0.4], [R - h * 0.12, tw * 0.8], [rim + h * 0.7, tw * 0.98], [rim + h * 0.35, tw], [rim + 0.004, tw * 0.78]] as [number, number][]).map(([r, y]) => new THREE.Vector2(r, y)), 44))
  k.add(M.trim, lathe([[rim - 0.022, -0.028], [rim - 0.004, -0.034], [rim + 0.008, -0.04], [rim + 0.01, -0.03], [rim + 0.002, -0.022], [rim + 0.002, 0.022], [rim + 0.01, 0.03], [rim + 0.008, 0.04], [rim - 0.004, 0.034], [rim - 0.022, 0.028], [rim - 0.022, -0.028]], 'y', 44))
  const hw = 0.055
  k.add(M.engine, lathe([[0.016, -hw - 0.02], [hubR * 0.55, -hw], [hubR * 0.8, -hw * 0.85], [hubR, -hw * 0.6], [hubR, -hw * 0.4], [hubR * 0.78, -hw * 0.3], [hubR * 0.78, hw * 0.3], [hubR, hw * 0.4], [hubR, hw * 0.6], [hubR * 0.8, hw * 0.85], [hubR * 0.55, hw], [0.016, hw + 0.02]], 'y', 20))
  for (let i = 0; i < spokes; i++) { // tangential lacing: each spoke leaves its flange along the hub's edge and crosses its neighbours
    const a = (i / spokes) * Math.PI * 2, side = i % 2 ? 1 : -1, cross = ((i >> 1) % 2 ? 1 : -1) * 0.34, rr = rim - 0.022
    k.add(M.chrome, rod(V(Math.cos(a) * hubR * 0.92, side * hw * 0.5, Math.sin(a) * hubR * 0.92), V(Math.cos(a + cross) * rr, side * 0.01, Math.sin(a + cross) * rr), 0.0022, 4))
  }
  if (disc) { k.add(M.steel, new THREE.CylinderGeometry(R > 0.33 ? 0.15 : 0.135, R > 0.33 ? 0.15 : 0.135, 0.005, 40).translate(0, disc, 0)); k.add(M.dark, new THREE.CylinderGeometry(0.07, 0.07, 0.01, 20).translate(0, disc, 0)) }
  if (sprocket) k.add(M.dark, new THREE.CylinderGeometry(0.1, 0.1, 0.008, 36).translate(0, 0.075, 0))
}

/* ------------------------------------------------------------------ the motorcycle ------------------------------------------------------------------ */

export class Motorcycle extends Vehicle {
  readonly kind = VK.moto
  readonly name = 'Classic 350'
  hello = 'Thumb on the starter… W opens the throttle, S brakes, A and D lean you into the turn.'
  busyLine = 'Roll to a stop first.'
  protected seatPos = [V(0, 0.875, -0.35), V(0, 0.93, -0.68)]
  protected halfWidth = 0.42
  protected halfLength = 1.05

  // ---- the rider's controls and the engine (read by the HUD and the sound) ----
  thr = 0; brk = 0; rear = 0
  rpm = 0; gear = 0; running = false; starting = 0; fuel = 1
  /** headlight on; indicators as bits (1 left, 2 right, 3 hazards) */
  head = true; ind = 0
  look = 0
  /** counters the sound watches: engine starts, gear changes */
  starts = 0; shifts = 0
  /** 0..1 the rear tyre is spinning or sliding */
  skid = 0
  surf: Surface = 'stone'
  /** people on it or climbing on (the game sets it each frame): with nobody it rests on its side stand */
  riders = 0
  /** 0 day .. 1 night (the lamps glow brighter) */
  night = 0
  standK = 1
  onSay?: (s: string) => void
  onSplash?: (x: number, z: number, s: number) => void

  private M: Mats
  private simNow = false; private sh = 0; private nT = 0; private backT = 0; private killed = false; private lowSaid = false; private indYaw = 0; private splashT = 0; private surfT = 0
  private brakeLit = false
  // suspension and parts (both screens)
  private sY = 0; private sVY = 0; private sTh = 0; private sVTh = 0; private cF = SUS.sagF; private cR = SUS.sagR; private lastV = 0; private accS = 0; private fp = 0; private footK = 0
  private spinF = 0; private spinR = 0
  private steerPivot = new THREE.Group(); private steer = new THREE.Group(); private slider = new THREE.Group(); private wheelF = new THREE.Group()
  private arm = new THREE.Group(); private wheelR = new THREE.Group(); private stand = new THREE.Group(); private shocks: THREE.Group[] = []; private needle = new THREE.Group()
  private lamp: THREE.SpotLight | null = null
  private standUp = new THREE.Quaternion(); private standDown = new THREE.Quaternion()
  private pegObj: THREE.Object3D[] = []; private railObj: THREE.Object3D[] = []
  private poses: RiderPose[] = [0, 1].map(() => ({ grips: [V(0, 0, 0), V(0, 0, 0)] as [V3, V3], pegs: [V(0, 0, 0), V(0, 0, 0)] as [V3, V3], roll: 0 }))
  private tmp = V(0, 0, 0); private tmp2 = V(0, 0, 0)

  /** `lamp`: a real headlight beam (a spot light; desktop only, since every light costs every lit pixel) */
  constructor(o: { lamp?: boolean } = {}) {
    super()
    this.M = materials()
    this.build()
    if (o.lamp) {
      const l = this.lamp = new THREE.SpotLight('#fff3dc', 0, 42, 0.42, 0.6, 1.4); l.castShadow = false
      l.position.copy(V(0, 0.975, 0.53).applyMatrix4(MSI)); l.target.position.copy(V(0, 0.2, 9).applyMatrix4(MSI)); this.steer.add(l, l.target)
    }
    this.setLook(0, true)
  }

  /* ---- the build ---- */
  private build() {
    const M = this.M, b = this.body, shadow = new Set<THREE.Material>([M.paint, M.tank, M.frame, M.engine, M.dark, M.tyre, M.seat, M.trim, M.rubber])
    // moving parts: steering (bars, lamp, fork tops), the fork's sliding legs, the wheels, the swingarm, the shocks, the stand
    this.steerPivot.position.copy(HEAD); this.steerPivot.rotation.x = -RAKE; b.add(this.steerPivot)
    this.steerPivot.add(this.steer); this.steer.add(this.slider)
    this.wheelF.position.copy(AXLE_F); this.slider.add(this.wheelF)
    this.arm.position.copy(PIVOT); b.add(this.arm)
    this.wheelR.position.copy(ARM); this.arm.add(this.wheelR)
    this.stand.position.copy(STAND_P); b.add(this.stand)
    const toX = new THREE.Matrix4().makeRotationZ(-Math.PI / 2) // a wheel is built about y, turned onto x

    // ---------- wheels: 19" front (100/90), 18" rear (120/80); front disc on the left, rear disc on the right, sprocket left
    let k = new Kit(); wheel(k, M, RF, 0.2413, 0.1, 0.06, 36, 0.068, false); k.build(this.wheelF, toX, shadow)
    k = new Kit(); wheel(k, M, RR, 0.2286, 0.12, 0.072, 36, -0.075, true); k.build(this.wheelR, toX, shadow)

    // ---------- steering: built in the bike's frame (wheels straight), then carried into the steering frame
    k = new Kit()
    for (const sx of [1, -1]) {
      k.add(M.frame, rod(S(sx * 0.095, 0.1, 0.03), S(sx * 0.095, -0.16, 0.03), 0.027, 14)) // fork covers
      k.add(M.chrome, rod(S(sx * 0.095, 0.1, 0.03), S(sx * 0.095, 0.125, 0.03), 0.018, 10)) // fork caps
      k.add(M.chrome, rod(S(sx * 0.095, -0.15, 0.03), S(sx * 0.095, -0.36, 0.03), 0.0205, 12)) // stanchions
      k.add(M.frame, rod(S(sx * 0.095, -0.05, 0.05), V(sx * 0.125, 0.985, 0.41), 0.008)) // pilot-lamp ears
      k.add(M.frame, rod(S(sx * 0.095, -0.08, 0.05), V(sx * 0.088, 0.975, 0.45), 0.009)) // headlamp brackets
      // tiger-eye pilot lamps either side of the headlight
      k.add(M.chrome, lathe([[0.001, 0], [0.018, 0.004], [0.026, 0.02], [0.027, 0.05]], 'z', 16).translate(sx * 0.135, 0.985, 0.4))
      k.add(M.pilot, lathe([[0.025, 0], [0.015, 0.004], [0.001, 0.006]], 'z', 16).translate(sx * 0.135, 0.985, 0.45))
      // front indicators on short stalks
      k.add(M.rubber, rod(V(sx * 0.12, 0.93, 0.4), V(sx * 0.2, 0.925, 0.41), 0.006))
      k.add(M.chrome, lathe([[0.001, 0], [0.016, 0.005], [0.02, 0.03], [0.02, 0.045]], 'z', 14).translate(sx * 0.2, 0.925, 0.395))
      k.add(sx > 0 ? M.indL : M.indR, lathe([[0.02, 0], [0.012, 0.008], [0.001, 0.011]], 'z', 14).translate(sx * 0.2, 0.925, 0.44))
      // risers, grips, bar-end weights, levers, switch pods, mirrors
      k.add(M.chrome, rod(V(sx * 0.05, 1.075, 0.315), V(sx * 0.05, 1.122, 0.288), 0.012))
      k.add(M.rubber, rod(V(sx * 0.285, 1.087, 0.193), V(sx * 0.392, 1.06, 0.144), 0.017, 12))
      k.add(M.chrome, rod(V(sx * 0.392, 1.06, 0.144), V(sx * 0.405, 1.057, 0.139), 0.014, 12))
      k.add(M.dark, rbox(0.036, 0.03, 0.04, 0.008, sx * 0.25, 1.1, 0.205))
      k.add(M.chrome, tube([V(sx * 0.255, 1.088, 0.21), V(sx * 0.3, 1.086, 0.238), V(sx * 0.37, 1.072, 0.22)], 0.006, 12, 6))
      k.add(M.chrome, tube([V(sx * 0.235, 1.1, 0.215), V(sx * 0.25, 1.18, 0.21), V(sx * 0.29, 1.29, 0.2)], 0.006, 14, 6))
      k.add(M.chrome, lathe([[0.001, 0], [0.04, 0.006], [0.054, 0.016], [0.056, 0.026]], '-z', 20).translate(sx * 0.3, 1.32, 0.215))
      k.add(M.mirror, new THREE.CircleGeometry(0.052, 20).rotateY(Math.PI).translate(sx * 0.3, 1.32, 0.19))
      // cables from the levers down into the headlamp
      k.add(M.rubber, tube([V(sx * 0.24, 1.09, 0.22), V(sx * 0.16, 1.06, 0.33), V(sx * 0.05, 0.99, 0.37), V(sx * 0.03, 0.93, 0.36)], 0.004, 16, 5))
    }
    // the bar: a gentle sweep back to the grips
    const half = [V(0, 1.125, 0.285), V(0.1, 1.13, 0.283), V(0.21, 1.115, 0.245), V(0.29, 1.085, 0.19), V(0.36, 1.065, 0.155), V(0.395, 1.06, 0.143)]
    k.add(M.chrome, tube([...half.slice(1).reverse().map((p) => V(-p.x, p.y, p.z)), ...half], 0.011, 70, 8))
    k.add(M.chrome, rbox(0.06, 0.03, 0.035, 0.01, 0.05, 1.12, 0.287)); k.add(M.chrome, rbox(0.06, 0.03, 0.035, 0.01, -0.05, 1.12, 0.287))
    // yokes
    k.add(M.frame, rbox(0.26, 0.025, 0.075, 0.012, 0, 0.1, 0.018).applyMatrix4(MS)); k.add(M.frame, rbox(0.25, 0.03, 0.07, 0.012, 0, -0.06, 0.018).applyMatrix4(MS))
    // the headlamp: a deep chrome bowl, a bezel and a domed lens
    k.add(M.trim, lathe([[0.001, 0], [0.04, 0.005], [0.07, 0.025], [0.088, 0.06], [0.095, 0.095], [0.097, 0.105]], 'z', 32).translate(0, 0.975, 0.41))
    k.add(M.chrome, new THREE.TorusGeometry(0.096, 0.008, 8, 36).translate(0, 0.975, 0.516))
    k.add(M.lens, lathe([[0.092, 0], [0.07, 0.008], [0.04, 0.013], [0.001, 0.015]], 'z', 32).translate(0, 0.975, 0.511))
    // the speedometer pod, its face toward the rider
    const dialAt = V(0, 1.125, 0.33), dialN = V(0, Math.SQRT1_2, -Math.SQRT1_2)
    k.add(M.chrome, new THREE.CylinderGeometry(0.058, 0.05, 0.045, 28).rotateX(-Math.PI / 4).translate(dialAt.x, dialAt.y, dialAt.z))
    k.add(M.dial, new THREE.CircleGeometry(0.051, 32).rotateZ(Math.PI).rotateX(-3 * Math.PI / 4).translate(dialAt.x + dialN.x * 0.0235, dialAt.y + dialN.y * 0.0235, dialAt.z + dialN.z * 0.0235))
    k.build(this.steer, MSI, shadow)
    { // the needle turns on the dial's face: a holder lying in the dial's plane, the needle spinning about its z
      const base = new THREE.Group(); base.position.copy(dialAt.clone().addScaledVector(dialN, 0.026).applyMatrix4(MSI))
      base.quaternion.setFromRotationMatrix(MSI).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-3 * Math.PI / 4, 0, 0))).multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), Math.PI))
      this.needle.add(new THREE.Mesh(new THREE.BoxGeometry(0.0035, 0.042, 0.002).translate(0, 0.017, 0), M.needle)); base.add(this.needle); this.steer.add(base)
    }
    // the rider's hands go to the grips (they turn with the bars)
    for (const sx of [1, -1]) { const o = new THREE.Object3D(); o.position.copy(V(sx * 0.34, 1.072, 0.166).applyMatrix4(MSI)); this.steer.add(o); this.gripObj.push(o) }

    // ---------- the fork's sliding legs, the axle, the caliper and the front mudguard (they rise and fall with the wheel)
    k = new Kit()
    for (const sx of [1, -1]) {
      k.add(M.engine, rod(S(sx * 0.095, -0.33, 0.03), S(sx * 0.095, -0.765, 0.03), 0.031, 14))
      k.add(M.engine, rbox(0.05, 0.05, 0.05, 0.015, sx * 0.095, 0, 0).applyMatrix4(new THREE.Matrix4().makeTranslation(0, AXLE_F.y, AXLE_F.z)).applyMatrix4(MS))
      k.add(M.chrome, rod(S(sx * 0.095, -0.5, 0.06), V(sx * 0.07, RF + 0.37 * Math.sin(1.6), ZF + 0.37 * Math.cos(1.6)), 0.0055)) // mudguard stays
    }
    k.add(M.steel, rod(V(-0.11, RF, ZF), V(0.11, RF, ZF), 0.009))
    { const c = V(0.075, RF + 0.13 * Math.sin(2.6), ZF + 0.13 * Math.cos(2.6)); k.add(M.dark, rbox(0.03, 0.08, 0.05, 0.01, c.x, c.y, c.z)) }
    k.add(M.paint, guard(V(0, RF, ZF), 0.37, 0.07, 0.05, 0.35, 2.6))
    k.build(this.slider, MSI, shadow)

    // ---------- the swingarm, chain and rear caliper (they pivot with the rear wheel)
    k = new Kit()
    for (const sx of [1, -1]) k.add(M.frame, rod(V(sx * 0.11, 0.4, -0.15), V(sx * 0.128, RR, ZR - 0.01), 0.02, 10))
    k.add(M.frame, rod(V(-0.11, 0.395, -0.22), V(0.11, 0.395, -0.22), 0.016)); k.add(M.steel, rod(V(-0.14, 0.4, -0.14), V(0.14, 0.4, -0.14), 0.018))
    k.add(M.steel, rod(V(-0.15, RR, ZR), V(0.15, RR, ZR), 0.01))
    for (const sx of [1, -1]) k.add(M.frame, rbox(0.012, 0.05, 0.04, 0.005, sx * 0.135, 0.36, -0.615))
    k.add(M.dark, rod(V(0.085, 0.355, -0.02), V(0.085, RR + 0.1, ZR), 0.006)); k.add(M.dark, rod(V(0.085, 0.265, -0.02), V(0.085, RR - 0.1, ZR), 0.006))
    k.add(M.frame, slab(V(0.088, 0.385, -0.08), V(0.088, 0.445, -0.56), 0.012, 0.04, 0.005)) // chain guard
    k.add(M.dark, rbox(0.03, 0.06, 0.07, 0.01, -0.082, RR + 0.11, ZR - 0.02))
    k.build(this.arm, new THREE.Matrix4().makeTranslation(-PIVOT.x, -PIVOT.y, -PIVOT.z), shadow)

    // ---------- the shocks: built standing on their lower eye, stretched between their mounts each frame
    for (let i = 0; i < 2; i++) {
      const g = new THREE.Group(), L = SHOCK_L; k = new Kit()
      k.add(M.chrome, new THREE.CylinderGeometry(0.014, 0.014, 0.03, 10).rotateZ(Math.PI / 2))
      k.add(M.chrome, new THREE.CylinderGeometry(0.018, 0.018, L * 0.55, 12).translate(0, L * 0.275, 0))
      const pts: V3[] = []; for (let t = 0; t <= 1; t += 1 / 96) { const a = t * Math.PI * 2 * 8; pts.push(V(Math.cos(a) * 0.029, L * (0.1 + 0.68 * t), Math.sin(a) * 0.029)) }
      k.add(M.frame, tube(pts, 0.0048, 200, 5))
      k.add(M.chrome, new THREE.CylinderGeometry(0.025, 0.025, L * 0.22, 14).translate(0, L * 0.86, 0))
      k.add(M.rubber, new THREE.CylinderGeometry(0.014, 0.014, 0.03, 10).rotateZ(Math.PI / 2).translate(0, L, 0))
      k.build(g, null, shadow); b.add(g); this.shocks.push(g)
    }

    // ---------- the side stand (rotates down to the ground when parked)
    k = new Kit(); k.add(M.frame, rod(V(0, 0, 0), V(0, -0.2, 0), 0.011)); k.add(M.frame, rbox(0.04, 0.012, 0.05, 0.004, 0, -0.208, 0.01)); k.build(this.stand, null, shadow)
    this.standDown.setFromUnitVectors(V(0, -1, 0), V(0.3, -0.949, 0.1).normalize()); this.standUp.setFromUnitVectors(V(0, -1, 0), V(0.05, 0.2, -0.98).normalize())

    // ---------- the frame, engine, tank, seats and everything else fixed to it
    k = new Kit()
    k.add(M.frame, rod(S(0, -0.08, 0), S(0, 0.11, 0), 0.032, 14)) // head tube
    k.add(M.frame, tube([V(0, 1.03, 0.31), V(0, 0.95, 0.15), V(0, 0.88, -0.05), V(0, 0.85, -0.22)], 0.022)) // backbone under the tank
    for (const sx of [1, -1]) {
      k.add(M.frame, tube([V(sx * 0.025, 0.91, 0.37), V(sx * 0.06, 0.72, 0.4), V(sx * 0.085, 0.42, 0.39), V(sx * 0.09, 0.21, 0.3), V(sx * 0.09, 0.17, 0.12), V(sx * 0.09, 0.18, -0.06), V(sx * 0.095, 0.3, -0.15), V(sx * 0.095, 0.55, -0.17), V(sx * 0.09, 0.8, -0.22)], 0.017, 72)) // twin downtubes and cradle
      k.add(M.frame, tube([V(sx * 0.09, 0.82, -0.2), V(sx * 0.11, 0.805, -0.5), V(sx * 0.1, 0.83, -0.82)], 0.015)) // seat rails
      k.add(M.frame, rod(V(sx * 0.1, 0.5, -0.16), SHOCK_UP[sx > 0 ? 0 : 1], 0.013)) // stays to the shock tops
      k.add(M.frame, rbox(0.012, 0.05, 0.05, 0.005, sx * 0.13, 0.79, -0.535))
      // footpegs (rider and pillion) on their hangers
      k.add(M.frame, rod(V(sx * 0.09, 0.25, -0.06), V(sx * 0.15, 0.33, -0.03), 0.01))
      k.add(M.rubber, rod(V(sx * 0.15, 0.33, -0.03), V(sx * 0.235, 0.33, -0.03), 0.017, 10))
      k.add(M.frame, rod(V(sx * 0.11, 0.6, -0.42), V(sx * 0.17, 0.44, -0.5), 0.009))
      k.add(M.rubber, rod(V(sx * 0.17, 0.44, -0.5), V(sx * 0.245, 0.44, -0.5), 0.015, 10))
      // knee pads, the tank's pinstripe and its badge
      k.add(M.rubber, rbox(0.014, 0.065, 0.11, 0.006, sx * (tankSec(0.3).w + 0.004), tankSec(0.3).yc - 0.005, tankSec(0.3).z))
      const loop: V3[] = []
      for (let i = 0; i <= 6; i++) loop.push(tankPt(0.22 + 0.62 * i / 6, 0.6, sx))
      loop.push(tankPt(0.9, 0.05, sx))
      for (let i = 6; i >= 0; i--) loop.push(tankPt(0.22 + 0.62 * i / 6, -0.48, sx))
      loop.push(tankPt(0.17, 0.05, sx))
      k.add(M.gold, tube(loop, 0.0017, 160, 4, true))
      const bd = new THREE.PlaneGeometry(0.15, 0.047, 14, 4), bp = bd.attributes.position
      for (let i = 0; i < bp.count; i++) { // bend the badge onto the tank's curve
        const z = tankSec(0.6).z - sx * bp.getX(i), y = tankSec(0.6).yc + bp.getY(i), s = (z + 0.2) / 0.53, q = tankSec(s), u = clamp((y - q.yc) / q.ht, -0.99, 0.99)
        const sn = Math.sign(u) * Math.abs(u) ** (q.n / 2), c = Math.sqrt(1 - sn * sn)
        bp.setXYZ(i, sx * (q.w * c ** (2 / q.n) + 0.0035), y, z)
      }
      bd.computeVertexNormals() // the plane's x runs back along the left side and forward along the right: it faces out on both
      k.add(M.badge, bd)
      // side panels (the battery and the tool box) with their script
      const sh = new THREE.Shape(); sh.moveTo(-0.17, 0.745); sh.lineTo(-0.43, 0.75); sh.quadraticCurveTo(-0.47, 0.75, -0.455, 0.71); sh.lineTo(-0.39, 0.53); sh.quadraticCurveTo(-0.38, 0.51, -0.35, 0.51)
      sh.lineTo(-0.2, 0.505); sh.quadraticCurveTo(-0.16, 0.505, -0.16, 0.54); sh.lineTo(-0.155, 0.72); sh.quadraticCurveTo(-0.155, 0.745, -0.17, 0.745)
      let pg: THREE.BufferGeometry = new THREE.ExtrudeGeometry(sh, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2, curveSegments: 8 })
      pg.applyMatrix4(new THREE.Matrix4().set(0, 0, sx, sx * 0.115, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1)); if (sx > 0) pg = flip(pg)
      k.add(M.paint, pg)
      k.add(M.script, new THREE.PlaneGeometry(0.16, 0.04).rotateY(sx * Math.PI / 2).translate(sx * 0.1545, 0.645, -0.3))
      // rear indicators
      k.add(M.rubber, rod(V(sx * 0.05, 0.5, -0.98), V(sx * 0.14, 0.5, -0.99), 0.006))
      k.add(M.chrome, lathe([[0.001, 0], [0.016, 0.005], [0.02, 0.03], [0.02, 0.04]], '-z', 14).translate(sx * 0.14, 0.5, -0.985))
      k.add(sx > 0 ? M.indL : M.indR, lathe([[0.02, 0], [0.012, 0.008], [0.001, 0.011]], '-z', 14).translate(sx * 0.14, 0.5, -1.025))
    }
    k.add(M.tank, skin(tankSec, 30, 40))
    k.add(M.chrome, new THREE.CylinderGeometry(0.034, 0.036, 0.014, 24).translate(0, tankSec(0.66).yc + tankSec(0.66).ht - 0.002, tankSec(0.66).z)) // filler cap
    k.add(M.seat, skin(seatSec, 20, 32)); k.add(M.seat, skin(pillionSec, 14, 28))
    k.add(M.dark, rbox(0.2, 0.2, 0.25, 0.03, 0, 0.63, -0.31)) // air box and battery between the panels
    k.add(M.chrome, tube([V(0.165, 0.8, -0.57), V(0.175, 0.83, -0.7), V(0.15, 0.845, -0.86), V(0.07, 0.85, -0.92), V(0, 0.852, -0.93), V(-0.07, 0.85, -0.92), V(-0.15, 0.845, -0.86), V(-0.175, 0.83, -0.7), V(-0.165, 0.8, -0.57)], 0.011, 60)) // grab rail
    // the rear mudguard, tail lamp and number plate
    k.add(M.paint, guard(V(0, RR, ZR), 0.385, 0.085, 0.06, 1.15, 3.55))
    k.add(M.chrome, lathe([[0.001, 0], [0.045, 0.01], [0.05, 0.04]], '-z', 24).translate(0, 0.56, -1.0))
    k.add(M.tail, lathe([[0.048, 0], [0.03, 0.012], [0.001, 0.016]], '-z', 24).translate(0, 0.56, -1.04))
    k.add(M.dark, rod(V(0, 0.5, -1.0), V(0, 0.45, -1.04), 0.008))
    k.add(M.plate, new THREE.PlaneGeometry(0.17, 0.1).rotateY(Math.PI).rotateX(0.22).translate(0, 0.42, -1.05))
    // engine: crankcase, the two side covers, gearbox, sump, then the finned barrel and head tilted forward 10°
    k.add(M.dark, rbox(0.19, 0.24, 0.38, 0.07, 0, 0.33, 0.09))
    k.add(M.engine, lathe([[0.11, 0], [0.108, 0.012], [0.098, 0.028], [0.075, 0.04], [0.04, 0.046], [0.001, 0.048]], '-x', 32).scale(1, 1, 1.25).translate(-0.09, 0.33, 0.12)) // clutch cover
    k.add(M.engine, lathe([[0.034, 0], [0.033, 0.012], [0.02, 0.02], [0.001, 0.022]], '-x', 16).translate(-0.12, 0.25, 0.23)) // oil filter cap
    k.add(M.engine, lathe([[0.095, 0], [0.093, 0.012], [0.08, 0.03], [0.05, 0.04], [0.001, 0.043]], 'x', 32).translate(0.09, 0.335, 0.14)) // alternator cover
    k.add(M.engine, lathe([[0.055, 0], [0.052, 0.012], [0.03, 0.02], [0.001, 0.022]], 'x', 16).translate(0.09, 0.31, -0.03)) // sprocket cover
    k.add(M.dark, rbox(0.17, 0.15, 0.14, 0.05, 0, 0.27, -0.08)); k.add(M.dark, rbox(0.15, 0.05, 0.25, 0.02, 0, 0.2, 0.1))
    const tilt = 0.17, B = V(0, 0.44, 0.17), A = V(0, Math.cos(tilt), Math.sin(tilt)), at = (s: number) => B.clone().addScaledVector(A, s)
    const fin = (w: number, d: number, r: number, s: number) => { const sh = new THREE.Shape(); sh.moveTo(-w / 2 + r, -d / 2); sh.lineTo(w / 2 - r, -d / 2); sh.quadraticCurveTo(w / 2, -d / 2, w / 2, -d / 2 + r); sh.lineTo(w / 2, d / 2 - r); sh.quadraticCurveTo(w / 2, d / 2, w / 2 - r, d / 2); sh.lineTo(-w / 2 + r, d / 2); sh.quadraticCurveTo(-w / 2, d / 2, -w / 2, d / 2 - r); sh.lineTo(-w / 2, -d / 2 + r); sh.quadraticCurveTo(-w / 2, -d / 2, -w / 2 + r, -d / 2); const p = at(s); return new THREE.ExtrudeGeometry(sh, { depth: 0.006, bevelEnabled: false, curveSegments: 4 }).rotateX(Math.PI / 2).rotateX(tilt).translate(p.x, p.y, p.z) }
    k.add(M.dark, rod(at(0), at(0.3), 0.06, 16))
    for (let i = 0; i < 11; i++) k.add(M.engine, fin(0.19 - (i === 0 ? 0.02 : 0), 0.2 - (i === 0 ? 0.02 : 0), 0.06, 0.03 + i * 0.019))
    for (let i = 0; i < 4; i++) k.add(M.engine, fin(0.21, 0.23, 0.05, 0.245 + i * 0.018))
    { const p = at(0.33); k.add(M.engine, rbox(0.15, 0.05, 0.17, 0.02, p.x, p.y, p.z)) }
    k.add(M.dark, rod(V(0.06, 0.73, 0.22), V(0.1, 0.76, 0.2), 0.012)) // plug cap
    k.add(M.dark, tube([V(-0.02, 0.72, 0.14), V(-0.06, 0.71, 0.04), V(-0.09, 0.68, -0.08), V(-0.08, 0.66, -0.17)], 0.024)) // intake to the air box
    k.add(M.engine, rod(V(-0.05, 0.715, 0.09), V(-0.07, 0.705, 0.03), 0.03, 14)) // throttle body
    // controls at the feet: gear lever (left), brake pedal (right)
    k.add(M.frame, rod(V(0.13, 0.27, 0.02), V(0.165, 0.3, 0.13), 0.007)); k.add(M.rubber, rod(V(0.155, 0.3, 0.13), V(0.2, 0.3, 0.13), 0.012))
    k.add(M.frame, rod(V(-0.13, 0.27, -0.03), V(-0.17, 0.29, 0.1), 0.008)); k.add(M.rubber, rbox(0.05, 0.012, 0.045, 0.004, -0.18, 0.295, 0.11))
    k.add(M.dark, new THREE.CylinderGeometry(0.04, 0.04, 0.02, 20).rotateX(Math.PI / 2).translate(0.07, 0.7, 0.4)) // horn
    // exhaust: the header sweeps down in front of the engine and along the right; then the long peashooter silencer
    k.add(M.trim, tube([V(-0.03, 0.695, 0.29), V(-0.06, 0.64, 0.375), V(-0.115, 0.5, 0.425), V(-0.15, 0.33, 0.4), V(-0.17, 0.235, 0.26), V(-0.185, 0.235, 0.05), V(-0.19, 0.27, -0.14), V(-0.19, 0.295, -0.22)], 0.021, 90, 10))
    { const a0 = V(-0.19, 0.295, -0.22), b0 = V(-0.19, 0.405, -0.98), d = b0.clone().sub(a0), L = d.length()
      const g = lathe([[0.024, 0], [0.03, 0.04], [0.04, 0.12], [0.046, 0.3], [0.049, L - 0.12], [0.05, L - 0.06], [0.046, L - 0.02], [0.03, L - 0.005], [0.012, L], [0.001, L]], 'y', 28)
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize())).translate(a0.x, a0.y, a0.z); k.add(M.trim, g)
      k.add(M.frame, rod(V(-0.19, 0.37, -0.62), V(-0.13, 0.55, -0.6), 0.009)) }
    k.build(b, null, shadow)

    // where the rider's feet and the pillion's hands go
    for (const p of [V(0.19, 0.385, -0.075), V(-0.19, 0.385, -0.075), V(0.205, 0.49, -0.545), V(-0.205, 0.49, -0.545)]) { const o = new THREE.Object3D(); o.position.copy(p); b.add(o); this.pegObj.push(o) }
    for (const p of [V(0.172, 0.83, -0.66), V(-0.172, 0.83, -0.66)]) { const o = new THREE.Object3D(); o.position.copy(p); b.add(o); this.railObj.push(o) }
  }

  /** paint and finish (a look code); `force` applies even when unchanged */
  setLook(code: number, force = false) {
    code &= 15; if (code === this.look && !force) return
    this.look = code
    const p = PAINTS[code & 7], dark = !!(code & 8), M = this.M
    for (const m of [M.paint, M.tank]) { m.color.set(p.c); m.metalness = p.matte ? 0.1 : 0.35; m.roughness = p.matte ? 0.6 : 0.3; m.clearcoat = p.matte ? 0.15 : 1; m.clearcoatRoughness = p.matte ? 0.5 : 0.05 }
    if (p.chrome) { M.tank.color.set('#dcdee2'); M.tank.metalness = 1; M.tank.roughness = 0.08; M.tank.clearcoat = 0.6 }
    M.seat.color.set(p.seat)
    M.trim.color.set(dark ? '#1c1c1e' : '#e9eaee'); M.trim.metalness = dark ? 0.6 : 1; M.trim.roughness = dark ? 0.36 : 0.07
    M.engine.color.set(dark ? '#2c2d30' : '#b9bbbe'); M.engine.metalness = dark ? 0.5 : 0.7; M.engine.roughness = dark ? 0.45 : 0.34
  }
  /** the sky for the paint and chrome to reflect (the car's) */
  setEnvironment(tex: THREE.Texture | null) {
    for (const m of Object.values(this.M)) if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) { (m as THREE.MeshStandardMaterial).envMap = tex; m.needsUpdate = true }
  }

  /* ---- controls the rider reaches for ---- */
  toggleHead() { this.head = !this.head }
  /** 1 left, 2 right, 3 hazards: the same again turns it off */
  toggleInd(side: 1 | 2 | 3) { this.ind = this.ind === side ? 0 : side; this.indYaw = this.yaw }
  /** the kill switch / starter button */
  toggleEngine() { if (this.running || this.starting > 0) { this.running = false; this.starting = 0; this.killed = true } else this.killed = false }
  refuel() { this.fuel = 1; this.lowSaid = false }
  get kmh() { return Math.round(Math.abs(this.v) * 3.6) }
  get blinkOn() { return (this.ind !== 0) && Date.now() % 700 < 350 }
  get status(): 'off' | 'starting' | 'running' | 'empty' { return this.fuel <= 0 ? 'empty' : this.starting > 0 ? 'starting' : this.running ? 'running' : 'off' }
  get angle() { return this.fp }
  canLeave() { return Math.abs(this.v) < 1.2 }
  rider(slot: number): RiderPose { return this.poses[slot] ?? this.poses[0] }

  /* ---- the wire ---- */
  pose(): VehPose { const p = super.pose(); p.p = this.thr; return p }
  extra() { return (this.look & 15) | (this.head ? 16 : 0) | (this.ind & 1 ? 32 : 0) | (this.ind & 2 ? 64 : 0) | (this.running || this.starting > 0 ? 128 : 0) | (this.brk > 0.1 || this.rear ? 256 : 0) }
  takeExtra(n: number) {
    this.setLook(n & 15); this.head = !!(n & 16); this.ind = (n & 32 ? 1 : 0) | (n & 64 ? 2 : 0); this.brakeLit = !!(n & 256)
    const run = !!(n & 128); if (run && !this.running) this.starts++
    this.running = run
  }

  protected reset() {
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw)
    this.sY = (height(this.x + fx * ZF, this.z + fz * ZF) + height(this.x + fx * ZR, this.z + fz * ZR)) / 2; this.sTh = 0; this.sVY = this.sVTh = 0
    this.standK = this.riders ? 0 : 1; this.roll = this.standK * STAND_LEAN; this.thr = this.brk = 0; this.lastV = 0; this.accS = 0
  }

  update(dt: number, input: DriveIn | null, simulate: boolean) {
    this.simNow = simulate
    super.update(dt, input, simulate)
    this.anchors()
  }

  private blocked(x: number, z: number) { return edgeR(x, z) > EDGE + 14 || waterDepth(x, z) > 0.38 || inRidge(x, z) || inCottage(x, z) || slope(x, z) > 0.72 }

  /** the owner's screen: engine, box, forces, lean and turn */
  protected sim(dt: number, input: DriveIn | null) {
    const [mu, crr] = GRIP[this.surf]
    // the key: on when someone sits at the bars (a press of the starter), off when they get off
    if (input) { if (!this.running && this.starting <= 0 && !this.killed && this.fuel > 0) { this.starting = 1.15; this.starts++ } }
    else { this.running = false; this.starting = 0; this.killed = false; this.ind = 0 }
    if (this.starting > 0 && (this.starting -= dt) <= 0) { this.starting = 0; this.running = this.fuel > 0; this.gear = 0 }
    // twist grip and levers: W is three quarters open (Shift opens it fully), the stick is analogue, pedals add to both
    const y = input?.y ?? 0, thrT = this.running ? Math.max(Math.max(0, y) * (input?.boost ? 1 : 0.72), input?.gas ?? 0) : 0
    const brkT = Math.max(Math.max(0, -y), input?.brk ?? 0)
    this.thr += (thrT - this.thr) * (1 - Math.exp(-dt * (thrT > this.thr ? 5 : 10)))
    this.brk += (brkT - this.brk) * (1 - Math.exp(-dt * 12))
    this.rear = input && input.lift > 0.5 ? 1 : 0
    const m = M_BIKE + M_RIDER * Math.max(1, this.riders)
    this.gearbox(dt, this.brk > 0.2)
    // along the way it faces
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw)
    const grade = (height(this.x + fx * ZF, this.z + fz * ZF) - height(this.x + fx * ZR, this.z + fz * ZR)) / WB
    const paddle = !!input && brkT > 0.5 && thrT < 0.03 && this.v < 0.4 // feet down, walking it backwards
    this.backT = paddle ? this.backT + dt : 0
    this.skid = 0
    if (paddle && this.backT > 0.35) this.v += (-0.7 * brkT - this.v) * (1 - Math.exp(-dt * 3))
    else {
      let F = 0
      if (this.running && this.gear > 0 && this.sh <= 0 && this.v > -0.2) {
        const k = (377 * 0.9) / KPH[this.gear] // wheel force per N·m at the crank
        F = this.thr > 0.02 ? torque(this.rpm) * this.thr * k * (this.rpm >= LIMIT - 50 ? 0.25 : 1) : this.v > 1 ? -(2.5 + (this.rpm / 1000) * 1.2) * k : 0
      }
      const Fmax = mu * GRAV * m * 0.62 // what the rear tyre takes before it spins
      if (F > Fmax) { this.skid = Math.min(1, (F - Fmax) / Fmax + 0.3); F = Fmax }
      const v = this.v
      let a = F / m - GRAV * Math.sin(Math.atan(grade)) - Math.sign(v) * (crr * GRAV + (0.5 * 1.2 * 0.62 * v * v) / m)
      // both brakes never past the grip (ABS); the rear alone (Space) locks and slides on a loose surface
      const bA = this.brk * Math.min(7.6, mu * GRAV * 0.95) + this.rear * Math.min(3.4, mu * GRAV * 0.55)
      if (this.rear && Math.abs(v) > 3 && mu < 0.8) this.skid = Math.max(this.skid, 0.5)
      if (Math.abs(v) > 0.02) a -= Math.sign(v) * bA
      this.v += a * dt
      if (v !== 0 && Math.sign(v) !== Math.sign(this.v) && (bA > 0 || F <= 0)) this.v = 0 // brakes stop it, never push it back
      if (thrT < 0.03 && Math.abs(this.v) < 0.3) { this.v *= Math.exp(-dt * 8); if (Math.abs(this.v) < 0.05) this.v = 0 } // a foot down holds it
    }
    // lean and turn
    const st = input?.x ?? 0, vf = Math.max(0, this.v), stopped = Math.abs(this.v) < 0.6
    const leanMax = Math.min(0.72, Math.atan(mu * 0.9)), carve = sm(2.5, 6.5, vf)
    const leanT = this.riders === 0 ? this.standK * STAND_LEAN : stopped ? FOOT_LEAN : st * leanMax * sm(1.5, 6, vf)
    this.roll += (leanT - this.roll) * (1 - Math.exp(-dt * (2 + Math.min(4, vf * 0.35))))
    const delta = -st * 0.62 * (1 - sm(1, 5, vf)) // the bars at walking pace (+ turns left)
    const yawRate = (1 - carve) * (this.v * Math.tan(delta)) / WB + carve * (-GRAV * Math.tan(this.roll)) / Math.max(vf, 2.5)
    this.yaw += yawRate * dt
    this.aux += ((1 - carve) * delta + carve * clamp(Math.atan((WB * yawRate) / Math.max(vf, 1)), -0.6, 0.6) - this.aux) * (1 - Math.exp(-dt * 10))
    if (this.ind & 3 && this.ind !== 3 && Math.abs(angDiff(this.indYaw, this.yaw)) > 1.1 && Math.abs(st) < 0.15) this.ind = 0 // the indicator cancels itself after the turn
    // move, unless the way ahead is closed
    const nfx = Math.sin(this.yaw), nfz = Math.cos(this.yaw), nx = this.x + nfx * this.v * dt, nz = this.z + nfz * this.v * dt, ah = this.v >= 0 ? 1.02 : -1.02
    if (this.blocked(nx + nfx * ah, nz + nfz * ah)) { if (Math.abs(this.v) > 2) this.onBump?.(Math.min(1, Math.abs(this.v) / 14)); this.v *= -0.15 }
    else { this.x = nx; this.z = nz }
    if (this.collide([-0.6, 0, 0.6], 0.3)) { if (Math.abs(this.v) > 2) this.onBump?.(Math.min(1, Math.abs(this.v) / 14)); this.v *= 0.55 }
    // fuel: a full tank is a long afternoon's riding
    if (this.running) {
      this.fuel = Math.max(0, this.fuel - dt * (0.00008 + 0.00011 * (this.rpm / 1000) * (0.25 + this.thr)))
      if (this.fuel < 0.12 && !this.lowSaid) { this.lowSaid = true; this.onSay?.('The fuel light is on. The pump at the garage will fill her up.') }
      if (this.fuel <= 0) { this.running = false; this.onSay?.('A cough, and the engine goes quiet: the tank is dry. "Call my bike" brings it back with a full tank.') }
    }
  }

  /** engine speed and the gear it is in (also on the screen that only follows, for the sound and the instruments) */
  private gearbox(dt: number, braking: boolean) {
    const v = Math.max(0, this.v)
    this.sh = Math.max(0, this.sh - dt)
    if (!this.running) { this.rpm = this.starting > 0 ? 260 + 60 * Math.sin(performance.now() / 40) : this.rpm * Math.exp(-dt * 3); return }
    if (this.gear === 0) { if (this.thr > 0.06 || v > 1.5) { this.gear = 1; this.shifts++ } }
    else if (v < 0.3 && this.thr < 0.02 && this.gear === 1) { if ((this.nT += dt) > 1.5) { this.gear = 0; this.nT = 0 } }
    else this.nT = 0
    if (this.gear > 0 && this.sh <= 0) {
      const rw = (v * 3.6 / KPH[this.gear]) * 1000
      if (this.gear < 5 && rw > 3300 + 2600 * this.thr) { this.gear++; this.sh = 0.3; this.shifts++ }
      else if (this.gear > 1 && rw < (braking ? 2500 : 1650)) { this.gear--; this.sh = 0.18; this.shifts++ }
    }
    let target: number
    if (this.gear === 0) target = IDLE + this.thr * 4600
    else {
      const rw = (v * 3.6 / KPH[this.gear]) * 1000
      target = this.gear === 1 ? Math.max(rw, IDLE + this.thr * 2200 * (1 - sm(2, 5, v))) : Math.max(rw, IDLE) // first gear: the clutch slips pulling away
      if (this.sh > 0) target = Math.max(IDLE, rw * 0.92) // clutch in: the revs fall to meet the next gear
    }
    if (this.rpm >= LIMIT) target = LIMIT - 320 // the limiter cuts the spark
    this.rpm += (Math.min(LIMIT + 20, target) - this.rpm) * (1 - Math.exp(-dt * (this.sh > 0 ? 14 : 9)))
  }

  /** both screens: suspension, wheels, bars, stand, lamps */
  protected draw(dt: number) {
    const d = Math.min(dt, 0.05), fx = Math.sin(this.yaw), fz = Math.cos(this.yaw)
    if ((this.surfT -= d) <= 0) { this.surfT = 0.25; this.surf = surfaceAt(this.x, this.z, this.sY) }
    if (!this.simNow) { this.thr = clamp(this.pitch, 0, 1); this.gearbox(d, false) } // following: the throttle rides in the pitch channel
    const rough = GRIP[this.surf][2]
    const ground = (x: number, z: number) => height(x, z) + rough * (Math.sin(x * 7.3 + z * 2.9) * Math.sin(z * 6.1 - x * 3.7) + 0.5 * Math.sin(x * 17.1 + z * 13.3))
    const hf = ground(this.x + fx * ZF, this.z + fz * ZF), hr = ground(this.x + fx * ZR, this.z + fz * ZR)
    if (Math.abs(this.sY - (hf + hr) / 2) > 0.8) { this.sY = (hf + hr) / 2; this.sTh = Math.atan2(hf - hr, WB); this.sVY = this.sVTh = 0 } // placed somewhere new
    // dive under braking, squat under power
    const acc = d > 0 ? (this.v - this.lastV) / d : 0; this.lastV = this.v
    this.accS += (clamp(acc, -9, 6) - this.accS) * (1 - Math.exp(-d * 8))
    // the frame on its fork and shocks: forces relative to the static load, small steps
    const m = M_BIKE + M_RIDER * this.riders, n = Math.max(1, Math.ceil(d / 0.004)), h = d / n
    for (let i = 0; i < n; i++) {
      const sT = Math.sin(this.sTh), cT = Math.cos(this.sTh)
      const eF = hf - (this.sY + ZF * sT), eR = hr - (this.sY + ZR * sT), vF = -(this.sVY + ZF * cT * this.sVTh), vR = -(this.sVY + ZR * cT * this.sVTh)
      const cF = SUS.sagF + eF, cR = SUS.sagR + eR
      const fF = cF <= 0 ? -SUS.kF * SUS.sagF : SUS.kF * eF + SUS.cF * vF + (cF > SUS.travF ? 20 * SUS.kF * (cF - SUS.travF) : 0)
      const fR = cR <= 0 ? -SUS.kR * SUS.sagR : SUS.kR * eR + SUS.cR * vR + (cR > SUS.travR ? 20 * SUS.kR * (cR - SUS.travR) : 0)
      this.sVY += ((fF + fR) / m) * h; this.sVTh += ((ZF * fF + ZR * fR + m * this.accS * 0.55) / SUS.I) * h
      this.sY += this.sVY * h; this.sTh += this.sVTh * h
    }
    { const sT = Math.sin(this.sTh); this.cF = clamp(SUS.sagF + hf - (this.sY + ZF * sT), 0, SUS.travF); this.cR = clamp(SUS.sagR + hr - (this.sY + ZR * sT), 0, SUS.travR) }
    this.fp = -this.sTh; this.y = this.sY
    this.group.position.set(this.x, this.sY, this.z); this.group.rotation.set(0, this.yaw, 0)
    this.body.rotation.set(this.fp, 0, this.roll, 'YXZ')
    // the fork slides, the swingarm swings, the shocks stretch between their mounts
    this.slider.position.y = (this.cF - SUS.sagF) / Math.cos(RAKE)
    const al = Math.asin(clamp((ARM.y + this.cR - SUS.sagR) / ARM_L, -1, 1)) - ARM_PSI
    this.arm.rotation.x = al
    for (let i = 0; i < 2; i++) {
      const lo = this.tmp.copy(SHOCK_LO[i]).sub(PIVOT).applyAxisAngle(V(1, 0, 0), al).add(PIVOT), dir = this.tmp2.copy(SHOCK_UP[i]).sub(lo), L = dir.length()
      const s = this.shocks[i]; s.position.copy(lo); s.quaternion.setFromUnitVectors(UP, dir.normalize()); s.scale.set(1, L / SHOCK_L, 1)
    }
    this.spinF += (this.v * d) / RF; this.spinR += (this.v * d) / RR * (1 + this.skid * 0.6)
    this.wheelF.rotation.x = this.spinF; this.wheelR.rotation.x = this.spinR
    this.steer.rotation.y = this.aux
    // the side stand: down when nobody is on it and it is still
    this.standK += ((this.riders === 0 && Math.abs(this.v) < 0.3 ? 1 : 0) - this.standK) * (1 - Math.exp(-d * 4))
    this.stand.quaternion.slerpQuaternions(this.standUp, this.standDown, sm(0, 1, this.standK))
    this.footK += ((this.riders > 0 && Math.abs(this.v) < 0.6 ? 1 : 0) - this.footK) * (1 - Math.exp(-d * 6))
    // water underneath: spray
    if (Math.abs(this.v) > 1.5 && waterDepth(this.x, this.z) > 0.03 && (this.splashT -= d) <= 0) { this.splashT = 0.12; this.onSplash?.(this.x, this.z, Math.min(1, Math.abs(this.v) / 10)) }
    // lamps: the headlight is on whenever the engine runs (switchable), the pilot lamps glow, the tail brightens under braking
    const M = this.M, on = this.running || this.starting > 0, lit = on && this.head, braking = this.simNow ? this.brk > 0.1 || this.rear > 0 : this.brakeLit
    M.lens.emissiveIntensity = lit ? 0.7 + 2.4 * this.night : 0
    M.pilot.emissiveIntensity = on ? 0.4 + 1.4 * this.night : 0
    M.tail.emissiveIntensity = on ? (braking ? 3 : 0.5 + 0.8 * this.night) : 0
    const bl = this.blinkOn; M.indL.emissiveIntensity = bl && this.ind & 1 ? 3.2 : 0; M.indR.emissiveIntensity = bl && this.ind & 2 ? 3.2 : 0
    if (this.lamp) this.lamp.intensity += ((lit ? 18 + 70 * this.night : 0) - this.lamp.intensity) * (1 - Math.exp(-d * 8))
    this.needle.rotation.z = -(-120 + 240 * clamp(Math.abs(this.v) * 3.6 / 140, 0, 1)) * Math.PI / 180
  }

  /** after the matrices: where the riders' hands and feet go */
  private anchors() {
    const [P0, P1] = this.poses
    this.gripObj[0].getWorldPosition(P0.grips![0]); this.gripObj[1].getWorldPosition(P0.grips![1])
    this.railObj[0].getWorldPosition(P1.grips![0]); this.railObj[1].getWorldPosition(P1.grips![1])
    for (let i = 0; i < 2; i++) { this.pegObj[i].getWorldPosition(P0.pegs![i]); this.pegObj[2 + i].getWorldPosition(P1.pegs![i]) }
    // stopped: the left foot comes down beside the bike (both, walking it backwards)
    if (this.footK > 0.01) {
      const back = this.v < -0.1, t = performance.now() / 1000
      for (let i = 0; i < (back ? 2 : 1); i++) {
        const sx = i ? -1 : 1, f = this.group.localToWorld(this.tmp.set(sx * 0.33, 0, -0.1 + (back ? Math.sin(t * 5 + i * Math.PI) * 0.12 : 0)))
        f.y = height(f.x, f.z) + 0.085; P0.pegs![i].lerp(f, this.footK)
      }
    }
    P0.roll = P1.roll = this.roll
  }

  dispose() {
    super.dispose()
    for (const m of Object.values(this.M)) { const mm = m as THREE.MeshStandardMaterial; mm.map?.dispose(); mm.bumpMap?.dispose(); m.dispose() }
  }
}
