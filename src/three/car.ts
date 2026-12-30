import * as THREE from 'three'
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Ride } from './boat'
import { BRIDGES, ROAD_W, WORLD, edgeR, deckAt, height, landHeight, roadDist, slope, waterDepth } from './terrain'
import type { Solid } from './vegetation'

/**
 * A procedural Mercedes-Maybach GLS 600: glossy black body with the tall pillar grille, slim LED lights, 22-inch wheels,
 * and a leather interior you can see through the glass. About 5.2 m long, 2.0 m wide, 1.84 m tall. Forward is +Z, the
 * driver sits on the left (+X). Everything in one file: the model, the driving model, the suspension and the dust.
 */

// ---- dimensions (metres) ----
const WB = 3.14, FRONT_Z = 1.62, REAR_Z = FRONT_Z - WB, TRACK = 0.82, WR = 0.43
const SEAT_X = [0.42, -0.42], SEAT_Z = -0.2, SEAT_TOP = 0.76, FLOOR = 0.34
const MAX_F = 27, MAX_R = 6.5, ENGINE = 7.2, BRAKE = 13, GRAV = 9.8

export interface DriveInput { throttle: number; steer: number; handbrake: boolean }
export interface CarNet { x: number; z: number; yaw: number; v: number; steer: number; brake: number }

const sm = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
const C = (h: string) => new THREE.Color(h)

/** merges parts by material: each part carries its own vertex colour, so one draw call per material */
class Parts {
  private groups = new Map<string, THREE.BufferGeometry[]>()
  add(key: string, g: THREE.BufferGeometry, color: THREE.ColorRepresentation = '#ffffff', m?: THREE.Matrix4) {
    let geo = g.index ? g.toNonIndexed() : g
    if (m) geo.applyMatrix4(m)
    geo.deleteAttribute('uv'); if (!geo.attributes.normal) geo.computeVertexNormals()
    if (!geo.attributes.color) { const c = new THREE.Color(color), a = new Float32Array(geo.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b } geo.setAttribute('color', new THREE.BufferAttribute(a, 3)) }
    let l = this.groups.get(key); if (!l) this.groups.set(key, (l = [])); l.push(geo); return geo
  }
  box(key: string, w: number, h: number, d: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, rx = 0, ry = 0, rz = 0) {
    const g = new THREE.BoxGeometry(w, h, d); if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)))
    g.translate(x, y, z); return this.add(key, g, color)
  }
  build(mats: Record<string, THREE.Material>, out: THREE.Object3D) {
    for (const [k, l] of this.groups) { const m = new THREE.Mesh(mergeGeometries(l)!, mats[k]); m.castShadow = k !== 'glass'; m.receiveShadow = true; m.name = k; out.add(m) }
  }
}

/** an extruded side profile (z along the car, y up) across the car's width, with rounded edges and a gentle squeeze toward the nose, tail and roof */
function body(profile: [number, number][], width: number, bevel: number, taper: { front: number; rear: number; tumble: number }, paint: (y: number) => THREE.Color) {
  const shape = new THREE.Shape(); profile.forEach(([z, y], i) => (i ? shape.lineTo(z, y) : shape.moveTo(z, y))); shape.closePath()
  let g: THREE.BufferGeometry = new THREE.ExtrudeGeometry(shape, { depth: width - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.9, bevelOffset: -bevel * 0.9, bevelSegments: 3, curveSegments: 1 })
  g.translate(0, 0, -(width - bevel * 2) / 2)
  g.rotateY(-Math.PI / 2) // shape x (length) becomes +Z, depth becomes X
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i), y = p.getY(i)
    const k = (1 - taper.front * sm(0.4, 2.7, z)) * (1 - taper.rear * sm(-1.4, -2.75, z)) * (1 - taper.tumble * sm(0.95, 1.9, y))
    p.setX(i, p.getX(i) * k)
  }
  g = toCreasedNormals(g, 0.5)
  const a = new Float32Array(p.count * 3), pos = g.attributes.position
  for (let i = 0; i < pos.count; i++) { const c = paint(pos.getY(i)); a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv')
  return g
}

/** a small sky for the paint to reflect: blue overhead, warm at the horizon, green below, one bright sun */
export function carEnvironment(renderer: THREE.WebGLRenderer, sun: THREE.Vector3) {
  const s = new THREE.Scene(), g = new THREE.SphereGeometry(50, 24, 16), pos = g.attributes.position, col = new Float32Array(pos.count * 3)
  const top = C('#4a82c4'), hor = C('#d9ceb4'), bot = C('#4c6538'), t = new THREE.Color()
  for (let i = 0; i < pos.count; i++) { const y = pos.getY(i) / 50; t.copy(y > 0 ? hor.clone().lerp(top, Math.pow(y, 0.55)) : hor.clone().lerp(bot, Math.pow(-y, 0.5))); col[i * 3] = t.r; col[i * 3 + 1] = t.g; col[i * 3 + 2] = t.b }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  s.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })))
  const sunM = new THREE.Mesh(new THREE.SphereGeometry(4, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.93, 0.8).multiplyScalar(25) })); sunM.position.copy(sun).normalize().multiplyScalar(44); s.add(sunM)
  const cloud = new THREE.Mesh(new THREE.PlaneGeometry(40, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1).multiplyScalar(1.6), side: THREE.DoubleSide })); cloud.position.set(-12, 32, -10); cloud.lookAt(0, 0, 0); s.add(cloud)
  const pm = new THREE.PMREMGenerator(renderer), rt = pm.fromScene(s, 0.03); pm.dispose(); g.dispose()
  return rt.texture
}


type Half = [number, number][]
const clamp01 = (x: number) => Math.max(0, Math.min(1, x))
/** body side x at height y: a tucked sill, a soft bulge and a faint shoulder line */
const sideX = (w: number, y: number) => w - 0.035 * (1 - sm(0.35, 0.8, y)) + 0.012 * Math.exp(-(((y - 1.0) / 0.08) ** 2))
/** right half of one cross-section of the body, from the underside centre up the flank to the top centre. e rounds the nose or tail */
function halfRing(o: { yb: number; w: number; ysh: number; yt?: number; e: number; tub?: boolean }): Half {
  const e = o.e, w = o.w - 0.2 * e, yb = o.yb + 0.05 * e, ysh = o.ysh - 0.05 * e
  const h: Half = [[0, yb], [w - 0.22, yb], [w - 0.1, yb + 0.012], [w - 0.04, yb + 0.05]]
  const y0 = yb + 0.1, y1 = ysh - 0.05
  for (let k = 0; k <= 14; k++) { const y = y0 + (y1 - y0) * k / 14; h.push([sideX(w, y), y]) }
  if (o.tub) h.push([w - 0.03, ysh], [w - 0.06, ysh + 0.012], [w - 0.11, ysh + 0.012], [w - 0.125, ysh - 0.02], [w - 0.125, 0.6], [0.4, 0.58], [0, 0.58])
  else { const yt = o.yt! - 0.06 * e; h.push([w - 0.03, ysh + 0.012], [w - 0.09, ysh + 0.04], [w - 0.24, yt - 0.012], [0.42, yt + 0.008], [0.2, yt + 0.018], [0, yt + 0.022]) }
  return h
}
/** lofts a closed skin through the cross-sections (mirrored for the left side); returns the skin and its two end caps */
function loft(zs: number[], half: (z: number) => Half): THREE.BufferGeometry[] {
  const rings = zs.map((z) => { const h = half(z), M = h.length, r: Half = h.slice(); for (let j = M - 2; j >= 1; j--) r.push([-h[j][0], h[j][1]]); return r })
  const R = rings[0].length, pos: number[] = [], idx: number[] = []
  rings.forEach((r, i) => r.forEach(([x, y]) => pos.push(x, y, zs[i])))
  for (let i = 0; i < zs.length - 1; i++) for (let j = 0; j < R; j++) { const a = i * R + j, b = i * R + (j + 1) % R, c = (i + 1) * R + j, d = (i + 1) * R + (j + 1) % R; idx.push(a, b, c, b, d, c) }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx)
  const caps = [0, rings.length - 1].map((k) => { const c = new THREE.ShapeGeometry(new THREE.Shape(rings[k].map(([x, y]) => new THREE.Vector2(x, y)))); const q = c.attributes.position; for (let i = 0; i < q.count; i++) q.setZ(i, zs[k]); return c })
  return [g, ...caps]
}
/** presses the skin inward around each wheel so the tyres sit inside proper wheel arches */
function arches(g: THREE.BufferGeometry) {
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), ax = Math.abs(x); if (ax <= 0.6) continue
    const y = p.getY(i), z = p.getZ(i); let f = 0
    for (const wz of [FRONT_Z, REAR_Z]) f = Math.max(f, 1 - sm(0.5, 0.62, Math.hypot(z - wz, (y - WR) * 0.92)))
    if (f > 0) p.setX(i, Math.sign(x) * (ax + (0.6 - ax) * f))
  }
}

export class Car implements Ride {
  readonly group = new THREE.Group()
  private chassis = new THREE.Group()
  readonly hello = 'Seat belts optional. Take the road slowly, or not.'
  // ---- state (the whole car is these few numbers) ----
  x = 0; z = 0; yaw = 0; v = 0; steer = 0; brake = 0
  /** pitch of the body, handed to riders as tilt */
  angle = 0
  private vx = 0; private vz = 0
  private y = 0
  private pitchS = 0; private pitchV = 0; private rollS = 0; private rollV = 0; private heave = 0; private heaveV = 0; private gyPrev = 0; private vyPrev = 0
  private wheelSpin = 0; private steerVis = 0
  private wheels: THREE.Group[] = []; private wheelPos = [[TRACK, FRONT_Z], [-TRACK, FRONT_Z], [TRACK, REAR_Z], [-TRACK, REAR_Z]]
  private wheel!: THREE.Group
  private mats!: Record<string, THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial>
  private lamp = new THREE.SpotLight('#fff1d6', 0, 46, 0.55, 0.6, 1.3)
  private dust!: THREE.Points; private dustA!: Float32Array; private dustS!: Float32Array; private dustP!: THREE.BufferAttribute; private dustAl!: THREE.BufferAttribute; private dustSz!: THREE.BufferAttribute
  private dustV: THREE.Vector3[] = []; private dustN = 0; private dustT = 0
  private marks!: THREE.InstancedMesh; private markN = 0; private markAt = [new THREE.Vector2(1e5, 0), new THREE.Vector2(1e5, 0)]; private m4 = new THREE.Matrix4(); private mq = new THREE.Quaternion(); private mv = new THREE.Vector3(); private ms = new THREE.Vector3(1, 1, 1)
  readonly grips: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()]
  private gripObj: THREE.Object3D[] = []
  /** events for the game: a thump (strength 0..1), a splash at a spot */
  onBump?: (s: number) => void; onSplash?: (x: number, z: number, s: number) => void
  lights = false; night = 0
  solids: Solid[] = []
  /** engine speed 0..1 and throttle, for the sound */
  rpm = 0; load = 0
  /** 0..1 how hard the tyres are sliding or scrubbing (the squeal) */
  skid = 0
  private tgt: CarNet | null = null; private tgtAge = 0
  private ax = 0; private latA = 0; private lastV = 0

  constructor() {
    this.build()
    this.group.add(this.chassis); this.group.add(this.lamp, this.lamp.target)
    this.lamp.position.set(0, 0.95, 2.4); this.lamp.target.position.set(0, 0.2, 14)
  }

  /* ------------------------------------------------------------------ model ------------------------------------------------------------------ */
  private build() {
    const P = new Parts()
    const mats = this.mats = {
      paint: new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 0.35, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 0.45, side: THREE.DoubleSide }),
      chrome: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 1, roughness: 0.1, envMapIntensity: 1.1 }),
      glass: new THREE.MeshPhysicalMaterial({ color: '#111c28', metalness: 0.1, roughness: 0.04, transparent: true, opacity: 0.46, envMapIntensity: 1.5, depthWrite: false, side: THREE.DoubleSide }),
      trim: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.2, roughness: 0.55 }),
      head: new THREE.MeshStandardMaterial({ vertexColors: true, emissive: '#dfeaff', emissiveIntensity: 0.55, roughness: 0.2, metalness: 0.3 }),
      tail: new THREE.MeshStandardMaterial({ vertexColors: true, emissive: '#ff1d1d', emissiveIntensity: 0.5, roughness: 0.3 }),
      rev: new THREE.MeshStandardMaterial({ vertexColors: true, emissive: '#ffffff', emissiveIntensity: 0, roughness: 0.3 }),
      leather: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.0 }),
      screen: new THREE.MeshStandardMaterial({ color: '#0a1018', emissive: '#4a7bd0', emissiveIntensity: 0.35, roughness: 0.2 }),
    }
    const BLACK = C('#08090b') // glossy obsidian black all over

    // body: smooth lofted skin (front clip, cabin tub, tail) with wheel arches pressed in, then caps and normals
    { const steps = (a: number, b: number, hi: number, lo: number) => { const l: number[] = []; let z = a; const dir = Math.sign(b - a); while ((b - z) * dir > 0.001) { l.push(z); z += dir * (Math.abs(z) > 2.4 ? hi : lo) } l.push(b); return l }
      const skin = (parts: THREE.BufferGeometry[]) => { for (const g of parts) { arches(g); g.computeVertexNormals(); P.add('paint', g, BLACK) } }
      const eF = (z: number) => Math.pow(clamp01((z - 2.42) / 0.22), 2.2), eR = (z: number) => Math.pow(clamp01((-z - 2.42) / 0.22), 2.2)
      const hoodY = (z: number) => 1.1 + 0.15 * sm(2.6, 0.95, z) // bonnet rises gently from the nose to the cowl
      skin(loft(steps(2.64, 0.95, 0.045, 0.06), (z) => halfRing({ yb: 0.3, w: 0.99, yt: hoodY(z), ysh: hoodY(z) - 0.02, e: eF(z) })))
      skin(loft(steps(0.95, -1.95, 0.06, 0.06), (z) => halfRing({ yb: 0.3, w: 0.99, ysh: 1.27 + 0.03 * sm(0.5, -1.9, z), e: 0, tub: true })))
      skin(loft(steps(-1.95, -2.64, 0.06, 0.045), (z) => halfRing({ yb: 0.33, w: 0.99 - 0.035 * sm(-2.0, -2.6, z), yt: 1.34 + 0.05 * sm(-1.95, -2.5, z), ysh: 1.3 + 0.05 * sm(-1.95, -2.5, z), e: eR(z) })))
    }
    // door shut lines and fender cut, thin and dark
    for (const s of [-1, 1]) for (const z of [0.93, 0.42, -0.4, -1.3]) P.box('trim', 0.008, 0.9, 0.008, s * 1.0, 0.8, z, '#020203')
    // floor, tunnel, carpet
    P.box('leather', 1.2, 0.06, 2.9, 0, FLOOR - 0.03, -0.5, '#2c2723'); P.box('leather', 0.26, 0.12, 2.0, 0, FLOOR + 0.05, -0.3, '#37302a')
    P.box('trim', 1.2, 0.1, 2.95, 0, 0.3, -0.5, '#0d0e10') // underbody

    // greenhouse: side glass, windshield, rear glass, roof, pillars
    const roofY = 1.84, beltY = 1.27
    const sideGlass = (s: number) => {
      const sh = new THREE.Shape(); [[0.93, beltY], [0.34, 1.78], [-2.0, roofY - 0.03], [-2.5, 1.38], [-2.52, beltY]].forEach(([z, y], i) => (i ? sh.lineTo(z, y) : sh.moveTo(z, y)))
      const g = new THREE.ShapeGeometry(sh), p = g.attributes.position
      for (let i = 0; i < p.count; i++) { const z = p.getX(i), y = p.getY(i); p.setXYZ(i, s * (0.9 - 0.12 * (y - beltY) / 0.57), y, z) }
      g.computeVertexNormals(); return s < 0 ? g : g.index ? g : g
    }
    for (const s of [-1, 1]) { const g = sideGlass(s); P.add('glass', g.toNonIndexed(), '#ffffff') }
    const pane = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => { const g = new THREE.BufferGeometry(); g.setFromPoints([a, b, c, a, c, d]); g.computeVertexNormals(); return g }
    P.add('glass', pane(new THREE.Vector3(-0.84, beltY, 0.95), new THREE.Vector3(0.84, beltY, 0.95), new THREE.Vector3(0.76, 1.79, 0.33), new THREE.Vector3(-0.76, 1.79, 0.33)))
    P.add('glass', pane(new THREE.Vector3(0.82, 1.4, -2.5), new THREE.Vector3(-0.82, 1.4, -2.5), new THREE.Vector3(-0.74, roofY - 0.03, -2.0), new THREE.Vector3(0.74, roofY - 0.03, -2.0)))
    P.add('paint', body([[0.34, 1.76], [0.26, 1.83], [0.0, 1.87], [-1.9, 1.87], [-2.15, 1.84], [-2.32, 1.78], [-2.2, 1.75]], 1.5, 0.06, { front: 0, rear: 0.1, tumble: 0.06 }, () => BLACK))
    P.box('leather', 1.5, 0.03, 2.3, 0, roofY - 0.06, -0.85, '#d8cdb8') // headliner
    P.box('trim', 0.92, 0.008, 1.1, 0, roofY + 0.04, -0.85, '#0b1119') // panoramic roof
    for (const s of [-1, 1]) {
      // pillars lean in with the glass; the box is laid along the (z,y) line, so the rotation is about X
      const lean = (y: number) => s * (0.9 - 0.12 * (y - beltY) / 0.57)
      P.box('paint', 0.08, 0.6, 0.09, lean(1.55), 1.55, -0.38, '#16171a', 0, 0, s * 0.1) // B
      P.box('paint', 0.08, 0.58, 0.09, lean(1.55), 1.56, -1.58, '#16171a', 0, 0, s * 0.1) // C
      P.box('paint', 0.07, 0.82, 0.07, s * 0.82, 1.53, 0.64, '#16171a', -0.87, 0, 0) // A (raked with the windshield)
      P.box('chrome', 0.014, 0.014, 3.5, lean(1.28) + s * 0.012, 1.292, -0.78, '#e6e8ec') // window line
      P.box('chrome', 0.03, 0.03, 2.35, s * 0.83, roofY + 0.07, -0.85, '#d9dce0') // roof rail
    }
    // Maybach details: shoulder chrome line, running boards, door handles
    for (const s of [-1, 1]) {
      P.box('chrome', 0.012, 0.016, 2.9, s * 1.002, 0.62, -0.5, '#f0f2f5')
      P.box('trim', 0.13, 0.05, 1.7, s * 1.03, 0.4, 0, '#0b0c0e'); P.box('chrome', 0.12, 0.012, 1.7, s * 1.03, 0.43, 0, '#eef0f3')
      for (const z of [0.35, -0.95]) P.box('chrome', 0.03, 0.04, 0.24, s * 0.995, 1.1, z, '#e8eaee')
      // mirror: a rounded housing on a short stalk, with the glass facing back
      { const mg = new THREE.SphereGeometry(1, 12, 8); mg.scale(0.085, 0.075, 0.13); mg.translate(s * 1.1, 1.26, 0.6); P.add('paint', mg, BLACK) }
      P.box('paint', 0.16, 0.05, 0.07, s * 1.0, 1.2, 0.66, BLACK); P.box('trim', 0.14, 0.09, 0.008, s * 1.1, 1.265, 0.47, '#0b1119'); P.box('chrome', 0.15, 0.006, 0.01, s * 1.1, 1.32, 0.6, '#e8eaee')
    }
    // the Maybach pillar grille: a tall rounded oval of vertical chrome slats in a polished chrome surround
    { const GW = 1.1, GH = 0.46, GY = 0.86, GZ = 2.662, n = 3.2
      const edge = (u: number) => { const a = Math.sign(u) * Math.pow(Math.abs(u), 2 / n); return a }
      const pts: THREE.Vector3[] = []
      for (let i = 0; i < 48; i++) { const t = (i / 48) * Math.PI * 2, cx = Math.cos(t), cy = Math.sin(t); pts.push(new THREE.Vector3(edge(cx) * GW / 2, GY + edge(cy) * GH / 2 * (cy < 0 ? 0.92 : 1), GZ)) }
      const sh = new THREE.Shape(pts.map((v) => new THREE.Vector2(v.x, v.y))); const panel = new THREE.ShapeGeometry(sh); panel.translate(0, 0, GZ - 0.012); P.add('trim', panel, '#050607')
      P.add('chrome', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 96, 0.017, 6, true), '#e9ecf0')
      const hh = (x: number) => (GH / 2) * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(x) / (GW / 2), n)), 1 / n) - 0.012
      for (let i = -13; i <= 13; i++) { const x = i * 0.04, h = hh(x); if (h > 0.04) P.box('chrome', i === 0 ? 0.028 : 0.011, h * 2, 0.026, x, GY - (GH / 2) * 0.04 * (1 - 0) + 0.0, GZ - 0.002, '#dde0e5') }
      P.box('chrome', 0.34, 0.03, 0.03, 0, GY + GH / 2 + 0.035, GZ + 0.004, '#f2f4f7') // the nameplate on the top rail
    }
    // a round three-pointed star on the hood tip
    { const star = new THREE.Shape(); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + Math.PI / 2, r = i % 2 ? 0.014 : 0.06; i ? star.lineTo(Math.cos(a) * r, Math.sin(a) * r) : star.moveTo(Math.cos(a) * r, Math.sin(a) * r) }
      const sg = new THREE.ExtrudeGeometry(star, { depth: 0.012, bevelEnabled: false }); sg.rotateX(-0.2); sg.translate(0, 1.16, 2.5); P.add('chrome', sg, '#f4f6f8')
      P.add('chrome', new THREE.TorusGeometry(0.068, 0.006, 4, 16).translate(0, 1.16, 2.502), '#f4f6f8'); P.box('chrome', 0.02, 0.08, 0.03, 0, 1.1, 2.495, '#e6e8ec') }
    // lights: slim LED headlights with a day-running line, lower intakes, fog lamps
    for (const s of [-1, 1]) {
      P.box('trim', 0.56, 0.15, 0.05, s * 0.76, 1.0, 2.57, '#0b0c0e', 0, s * -0.3, s * 0.08); P.box('head', 0.5, 0.025, 0.04, s * 0.76, 1.062, 2.6, '#f4f8ff', 0, s * -0.3, s * 0.08); P.box('head', 0.2, 0.06, 0.04, s * 0.6, 0.985, 2.63, '#ffffff', 0, s * -0.3, s * 0.08)
      P.box('chrome', 0.5, 0.012, 0.04, s * 0.76, 0.92, 2.6, '#e8eaee', 0, s * -0.3, s * 0.08)
      P.box('trim', 0.34, 0.1, 0.04, s * 0.74, 0.5, 2.62, '#0a0b0d'); P.box('head', 0.08, 0.045, 0.03, s * 0.74, 0.5, 2.646, '#fff4d0')
      // rear: vertical cluster + a bar across the tailgate
      P.box('tail', 0.14, 0.46, 0.05, s * 0.83, 1.0, -2.68, '#ff2a2a', 0, 0, 0); P.box('trim', 0.2, 0.52, 0.04, s * 0.83, 1.0, -2.665, '#0b0c0e')
      P.box('rev', 0.1, 0.06, 0.03, s * 0.74, 0.62, -2.7, '#ffffff'); P.box('chrome', 0.07, 0.07, 0.3, s * 0.55, 0.42, -2.55, '#dfe2e6') // exhaust
    }
    P.box('tail', 1.2, 0.045, 0.04, 0, 1.12, -2.692, '#ff2a2a'); P.box('chrome', 1.3, 0.02, 0.04, 0, 1.2, -2.685, '#f0f2f5')
    // lower bumper: wide diamond-mesh intake in a chrome frame, with a chrome skid bar below
    P.box('trim', 1.5, 0.17, 0.05, 0, 0.45, 2.635, '#08090b')
    for (let i = -18; i <= 18; i++) { P.box('chrome', 0.008, 0.16, 0.02, i * 0.04, 0.45, 2.662, '#aeb3ba', 0, 0, 0.55); P.box('chrome', 0.008, 0.16, 0.02, i * 0.04, 0.45, 2.665, '#aeb3ba', 0, 0, -0.55) }
    P.box('chrome', 1.56, 0.02, 0.05, 0, 0.545, 2.668, '#eef0f3'); P.box('chrome', 1.56, 0.02, 0.05, 0, 0.355, 2.668, '#eef0f3')
    for (const s of [-1, 1]) P.box('chrome', 0.02, 0.2, 0.05, s * 0.78, 0.45, 2.668, '#eef0f3')
    P.box('chrome', 1.0, 0.04, 0.08, 0, 0.32, 2.65, '#e3e6ea')
    P.box('chrome', 0.9, 0.04, 0.06, 0, 0.37, -2.65, '#e3e6ea') // rear skid plate
    // number plates
    const plate = (z: number, ry: number) => { const t = this.plateTexture(), m = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.11), new THREE.MeshBasicMaterial({ map: t })); m.position.set(0, ry ? 0.78 : 0.4, z); m.rotation.y = ry; this.chassis.add(m) }
    plate(2.705, 0); plate(-2.71, Math.PI)
    // rear badging: Mercedes star centred on the tailgate, MAYBACH on the left and GLS 600 on the right, below the lamp bar
    { const star = new THREE.Shape(); for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + Math.PI / 2, r = i % 2 ? 0.014 : 0.06; i ? star.lineTo(Math.cos(a) * r, Math.sin(a) * r) : star.moveTo(Math.cos(a) * r, Math.sin(a) * r) }
      const sg = new THREE.ExtrudeGeometry(star, { depth: 0.012, bevelEnabled: false }); sg.rotateY(Math.PI); sg.translate(0, 1.0, -2.69); P.add('chrome', sg, '#f4f6f8')
      P.add('chrome', new THREE.TorusGeometry(0.068, 0.006, 4, 16).rotateY(Math.PI).translate(0, 1.0, -2.69), '#f4f6f8')
      const lab = (txt: string, x: number, w: number, font: string) => { const c = document.createElement('canvas'); c.width = 512; c.height = 64; const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, 256, 34); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 8), new THREE.MeshBasicMaterial({ map: t, color: '#c4c8ce', transparent: true, alphaTest: 0.4, depthWrite: false })); m.position.set(x, 0.93, -2.716); m.rotation.y = Math.PI; this.chassis.add(m) }
      lab('MAYBACH', -0.46, 0.44, '600 70px Georgia, "Times New Roman", serif'); lab('GLS 600', 0.46, 0.34, '600 66px "Helvetica Neue", Arial, sans-serif') }
    // interior: four captain seats, dashboard, screen, steering column, centre console
    const seat = (x: number, z: number) => {
      P.box('leather', 0.52, 0.14, 0.52, x, SEAT_TOP - 0.07, z, '#cdb89b'); P.box('leather', 0.5, 0.72, 0.13, x, SEAT_TOP + 0.4, z - 0.27, '#cdb89b', -0.2); P.box('leather', 0.26, 0.2, 0.1, x, SEAT_TOP + 0.82, z - 0.32, '#c1ab8d', -0.2)
      P.box('trim', 0.05, 0.02, 0.4, x, SEAT_TOP - 0.15, z, '#2a2420'); P.box('leather', 0.5, 0.09, 0.4, x, SEAT_TOP - 0.2, z, '#4a3c30')
    }
    seat(SEAT_X[0], SEAT_Z); seat(SEAT_X[1], SEAT_Z); seat(0.42, -1.1); seat(-0.42, -1.1)
    P.box('leather', 1.6, 0.26, 0.42, 0, 1.09, 0.68, '#2b2622', 0.12); P.box('leather', 1.55, 0.05, 0.4, 0, 1.23, 0.7, '#cdb89b', 0.12) // dashboard
    P.box('trim', 0.55, 0.2, 0.03, 0.0, 1.27, 0.5, '#0b1119', 0.0); P.box('trim', 0.62, 0.05, 0.1, 0, 1.38, 0.46, '#101113')
    P.box('leather', 0.2, 0.3, 1.2, 0, 0.62, -0.25, '#b9a285', 0, 0, 0); P.box('chrome', 0.1, 0.012, 0.3, 0, 0.78, -0.2, '#d8dce0') // console
    // rear window shelf and cargo floor so the back is not a void
    P.box('leather', 1.6, 0.05, 0.55, 0, 0.95, -2.2, '#2c2723')

    // dashboard screen (a separate material so it can glow)
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.17), this.mats.screen); scr.position.set(0, 1.31, 0.4905); scr.rotation.x = -0.05; scr.rotation.y = Math.PI; this.chassis.add(scr)
    const clus = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.1), this.mats.screen); clus.position.set(SEAT_X[0], 1.27, 0.505); clus.rotation.y = Math.PI; clus.rotation.x = -0.35; this.chassis.add(clus)

    P.build(mats, this.chassis)
    // paint-coloured parts and glass are separate meshes already; nothing in the body is a single mesh the lights need to find
    // steering wheel (turns with the steering): rim, spokes, hub
    const sw = new THREE.Group(), rim = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.017, 6, 24), new THREE.MeshStandardMaterial({ color: '#1b1714', roughness: 0.5 }))
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.025, 0.02), new THREE.MeshStandardMaterial({ color: '#2a2a2e', metalness: 0.6, roughness: 0.4 }))
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.03, 12), new THREE.MeshStandardMaterial({ color: '#d6d9de', metalness: 1, roughness: 0.15 })); hub.rotation.x = Math.PI / 2
    sw.add(rim, spoke, hub); sw.position.set(SEAT_X[0], 1.06, 0.4); sw.rotation.x = -1.05 // raked toward the driver
    const col = new THREE.Group(); col.add(sw); col.position.set(0, 0, 0); this.chassis.add(col); this.wheel = sw
    for (const s of [-1, 1]) { const o = new THREE.Object3D(); o.position.set(s * 0.17, 0, 0); sw.add(o); this.gripObj.push(o) }

    // the four wheels: tyre, a chrome multi-spoke rim, a dark brake disc
    const tyre = new THREE.LatheGeometry([[0.3, -0.12], [0.38, -0.148], [0.418, -0.125], [0.43, -0.06], [0.43, 0.06], [0.418, 0.125], [0.38, 0.148], [0.3, 0.12]].map(([r, a]) => new THREE.Vector2(r, a)), 30); tyre.rotateZ(Math.PI / 2)
    const rimG = new THREE.CylinderGeometry(WR - 0.1, WR - 0.1, 0.06, 28); rimG.rotateZ(Math.PI / 2); rimG.translate(0.1, 0, 0)
    // twenty slim spokes in ten twisted pairs, from the hub to the rim
    const spokes = mergeGeometries(Array.from({ length: 20 }, (_, i) => { const pair = i >> 1, side = i & 1 ? 1 : -1; const b = new THREE.BoxGeometry(0.014, WR - 0.1, 0.026); b.translate(0, (WR - 0.1) / 2 + 0.03, 0); b.rotateX(side * 0.2); b.translate(0.13, 0, 0); b.rotateX((pair / 10) * Math.PI * 2); return b }))!
    const disc = new THREE.CylinderGeometry(0.22, 0.22, 0.03, 18); disc.rotateZ(Math.PI / 2); disc.translate(0.06, 0, 0)
    const hubcap = new THREE.CylinderGeometry(0.06, 0.06, 0.02, 16); hubcap.rotateZ(Math.PI / 2); hubcap.translate(0.145, 0, 0)
    const lipG = new THREE.TorusGeometry(WR - 0.095, 0.012, 5, 32); lipG.rotateY(Math.PI / 2); lipG.translate(0.128, 0, 0)
    const chromeP = new THREE.MeshStandardMaterial({ color: '#d5d8de', metalness: 1, roughness: 0.18, envMapIntensity: 1.2 }); const rubber = new THREE.MeshStandardMaterial({ color: '#141416', roughness: 0.9 }), chromeM = new THREE.MeshStandardMaterial({ color: '#b9bdc4', metalness: 1, roughness: 0.22, envMapIntensity: 1.2 }), darkM = new THREE.MeshStandardMaterial({ color: '#2a2b2f', metalness: 0.7, roughness: 0.5 })
    this.chromeW = chromeM
    this.wheelPos.forEach(([wx, wz]) => {
      const g = new THREE.Group(), spin = new THREE.Group(), s = Math.sign(wx)
      const t = new THREE.Mesh(tyre, rubber); t.castShadow = true
      const rm = new THREE.Mesh(rimG, darkM), sp = new THREE.Mesh(spokes, chromeM), ds = new THREE.Mesh(disc, darkM), hc = new THREE.Mesh(hubcap, chromeM)
      spin.add(t, rm, sp, ds, hc, new THREE.Mesh(lipG, chromeP))
      if (s < 0) spin.rotation.y = Math.PI // mirror so the rim faces outward on the right side
      g.add(spin); g.position.set(wx, WR, wz); g.userData = { spin, front: wz > 0, s }; this.chassis.add(g); this.wheels.push(g)
    })

    // dust and spray: one draw call of soft round points
    const N = 44; this.dustA = new Float32Array(N * 3); this.dustS = new Float32Array(N); const al = new Float32Array(N)
    const g = new THREE.BufferGeometry()
    this.dustP = new THREE.BufferAttribute(this.dustA, 3); this.dustSz = new THREE.BufferAttribute(this.dustS, 1); this.dustAl = new THREE.BufferAttribute(al, 1)
    g.setAttribute('position', this.dustP); g.setAttribute('aSize', this.dustSz); g.setAttribute('aAlpha', this.dustAl)
    this.dust = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uCol: { value: new THREE.Color('#d8c9a2') } },
      vertexShader: 'attribute float aSize; attribute float aAlpha; varying float vA; void main(){ vA=aAlpha; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=aSize*220.0/-mv.z; gl_Position=projectionMatrix*mv; }',
      fragmentShader: 'uniform vec3 uCol; varying float vA; void main(){ float d=length(gl_PointCoord-0.5); if(d>0.5) discard; gl_FragColor=vec4(uCol, vA*smoothstep(0.5,0.0,d)); }',
    }))
    this.dust.frustumCulled = false; for (let i = 0; i < N; i++) { this.dustV.push(new THREE.Vector3()); this.dustA[i * 3 + 1] = -999 }
    this.dust.renderOrder = 3
    // skid marks: a ring of dark strips laid behind the rear wheels when the tyres slide (oldest overwritten first)
    this.marks = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.24, 0.55).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#1b1a18', transparent: true, opacity: 0.38, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), 180)
    this.marks.count = 0; this.marks.frustumCulled = false; this.marks.renderOrder = 1; this.dust.add(this.marks)
  }
  private chromeW!: THREE.Material
  private plateTexture() {
    const c = document.createElement('canvas'); c.width = 256; c.height = 56; const x = c.getContext('2d')!
    x.fillStyle = '#f4f1e8'; x.beginPath(); x.roundRect(0, 0, 256, 56, 8); x.fill(); x.strokeStyle = '#2b2b2b'; x.lineWidth = 3; x.stroke()
    x.fillStyle = '#233a6b'; x.fillRect(4, 4, 22, 48)
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t
  }
  /** reflections: call once with the renderer; the paint, chrome and glass pick it up */
  /** the reflection map (the motorcycle borrows it) */
  env: THREE.Texture | null = null
  setEnvironment(tex: THREE.Texture) { this.env = tex; for (const m of Object.values(this.mats)) (m as THREE.MeshStandardMaterial).envMap = tex; (this.chromeW as THREE.MeshStandardMaterial).envMap = tex }
  /** the dust sprites live in the scene, not on the car, so they stay where they were dropped */
  get effects() { return this.dust }

  /* ------------------------------------------------------------------ ride interface (seats) ------------------------------------------------------------------ */
  rootPos(slot: number, hipDrop: number, out: THREE.Vector3) { return this.chassis.localToWorld(out.set(SEAT_X[slot] ?? 0, SEAT_TOP + 0.085 - hipDrop, SEAT_Z)) }
  /** beside the door: the driver's side is the left (+X) */
  standPoint(slot: number, out: THREE.Vector3) {
    const side = slot === 0 ? 1 : -1
    for (const s of [side, -side]) { this.group.localToWorld(out.set(s * 2.1, 0, slot === 0 ? 0.1 : -0.1)); out.y = height(out.x, out.z); if (waterDepth(out.x, out.z) < 0.4) break }
    return out
  }
  /** metres from a spot to the nearest point of the car's length */
  distTo(x: number, z: number) {
    const dx = x - this.x, dz = z - this.z, fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), a = Math.max(-1.9, Math.min(1.9, dx * fx + dz * fz))
    return Math.hypot(dx - fx * a, dz - fz * a)
  }
  get speed() { return Math.abs(this.v) }
  /** a rough ground speed in km/h for the dashboard feel */
  get kmh() { return Math.round(Math.abs(this.v) * 3.6) }

  /* ------------------------------------------------------------------ placement ------------------------------------------------------------------ */
  place(x: number, z: number, yaw: number) {
    this.x = x; this.z = z; this.yaw = yaw; this.v = 0; this.vx = this.vz = 0; this.steer = 0; this.tgt = null
    this.y = height(x, z); this.pitchS = this.rollS = this.heave = 0; this.pose(0.016, true)
  }
  /** remote driver: take the state they sent; the car glides to it (and ahead of it by the message's age) */
  receive(s: CarNet) { this.tgt = s; this.tgtAge = 0 }
  private follow(dt: number) {
    const s = this.tgt; if (!s) return
    this.tgtAge += dt
    const age = Math.min(0.25, this.tgtAge + 0.07), k = 1 - Math.exp(-dt * 9)
    const px = s.x + Math.sin(s.yaw) * s.v * age, pz = s.z + Math.cos(s.yaw) * s.v * age
    this.x += (px - this.x) * k; this.z += (pz - this.z) * k; this.yaw += angDiff(this.yaw, s.yaw) * k
    this.v += (s.v - this.v) * k; this.steer += (s.steer - this.steer) * k; this.brake += (s.brake - this.brake) * k
    this.vx = Math.sin(this.yaw) * this.v; this.vz = Math.cos(this.yaw) * this.v
    this.rpm = Math.min(1, Math.abs(this.v) / MAX_F + 0.1); this.load = this.v > 0.5 && this.brake < 0.1 ? 0.5 : 0
  }

  /* ------------------------------------------------------------------ driving ------------------------------------------------------------------ */
  private onRoad(x: number, z: number) { return roadDist(x, z) < ROAD_W + 0.8 || deckAt(x, z) > landHeight(x, z) + 0.3 }
  private blocked(x: number, z: number) {
    if (edgeR(x, z) > WORLD.edge + 14 || waterDepth(x, z) > 0.8) return true
    for (const b of BRIDGES) if (b.kind === 'foot') { const dx = x - b.ax, dz = z - b.az, t = (dx * (b.bx - b.ax) + dz * (b.bz - b.az)) / (b.len * b.len); if (t > -0.03 && t < 1.03 && Math.abs(-dx * (b.bz - b.az) / b.len + dz * (b.bx - b.ax) / b.len) < b.w / 2 + 1.7) return true }
    return false
  }
  /** keep the car between the parapets of a road bridge */
  private rails() {
    for (const b of BRIDGES) {
      if (b.kind !== 'road') continue
      const dx = this.x - b.ax, dz = this.z - b.az, ux = (b.bx - b.ax) / b.len, uz = (b.bz - b.az) / b.len, t = (dx * ux + dz * uz) / b.len, lat = -dx * uz + dz * ux, lim = b.w / 2 - 1.2
      if (t > 0 && t < 1 && Math.abs(lat) > lim) {
        const over = lat - Math.sign(lat) * lim; this.x += uz * over; this.z -= ux * over
        const lv = -this.vx * uz + this.vz * ux; if (lv * Math.sign(lat) > 0) { this.vx += uz * lv; this.vz -= ux * lv; if (Math.abs(lv) > 1.5) this.onBump?.(Math.min(1, Math.abs(lv) / 8)) }
      }
    }
  }

  /** advance the driving model. `input` is the driver's keys/stick, or null when nobody drives (the car rolls to a stop) */
  update(dt: number, input: DriveInput | null, driving: boolean) {
    if (!driving) this.follow(dt)
    else this.drive(dt, input)
    this.pose(dt, false)
    this.effectsStep(dt)
  }

  private drive(dt0: number, input: DriveInput | null) {
    const steps = Math.ceil(dt0 / (1 / 90)), dt = dt0 / steps
    const th = input?.throttle ?? 0, st = input?.steer ?? 0, hb = !!input?.handbrake
    for (let s = 0; s < steps; s++) {
      const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw)
      let fwd = this.vx * fx + this.vz * fz
      const road = this.onRoad(this.x, this.z)
      // engine, brakes, reverse
      let a = 0
      if (th > 0.02) a = fwd > -0.4 ? ENGINE * th * (1 - Math.pow(Math.max(0, fwd) / (road ? MAX_F : MAX_F * 0.72), 1.5)) : BRAKE * th
      else if (th < -0.02) a = fwd > 0.5 ? -BRAKE * -th : -2.8 * -th * (1 - Math.pow(Math.max(0, -fwd) / MAX_R, 1.5))
      this.brake = (th < -0.02 && fwd > 0.5) || hb ? 1 : 0
      const sgn = Math.sign(fwd)
      a -= sgn * (0.3 + 0.0009 * fwd * fwd + (road ? 0 : 1.1 + 0.05 * Math.abs(fwd))) // rolling and air drag; grass drags more
      const ahead = height(this.x + fx * 1.5, this.z + fz * 1.5), behind = height(this.x - fx * 1.5, this.z - fz * 1.5)
      a -= GRAV * Math.max(-0.5, Math.min(0.5, (ahead - behind) / 3)) * 0.8 // hills slow you uphill and help you down
      if (hb) a -= sgn * Math.min(Math.abs(fwd) / dt, 5)
      const prev = fwd; fwd += a * dt
      if (Math.abs(th) < 0.02 && !hb && Math.sign(prev) !== Math.sign(fwd)) fwd = 0 // friction stops you, it does not push you back
      if (Math.abs(th) < 0.02 && Math.abs(fwd) < 0.12) fwd = 0
      // steering: fine at low speed, calmer when fast
      const maxSt = 0.56 / (1 + Math.pow(Math.abs(fwd) / 8, 2)), want = -st * maxSt
      this.steer += (want / 0.56 - this.steer) * (1 - Math.exp(-dt * (Math.abs(want) > Math.abs(this.steer * 0.56) ? 5 : 8)))
      const ang = this.steer * 0.56, yawRate = (fwd / WB) * Math.tan(ang) * (Math.abs(fwd) < 0.2 ? 0 : 1)
      this.yaw += yawRate * dt
      // the velocity keeps its direction a little longer than the nose does: that is the slip, and grip pulls it back
      const nfx = Math.sin(this.yaw), nfz = Math.cos(this.yaw)
      let va = this.vx * nfx + this.vz * nfz
      let lx = this.vx - nfx * va, lz = this.vz - nfz * va
      const grip = hb ? 1.4 : road ? 9 : 5.5, k = Math.exp(-dt * grip)
      lx *= k; lz *= k
      va += fwd - (this.vx * fx + this.vz * fz) // the change this step, in the new heading
      this.vx = nfx * va + lx; this.vz = nfz * va + lz
      this.v = this.vx * nfx + this.vz * nfz
      // move, with walls: water, mountains, the world's edge, the footbridge
      const nx = this.x + this.vx * dt, nz = this.z + this.vz * dt
      const fr = [nx + nfx * 2.1, nz + nfz * 2.1], rr = [nx - nfx * 2.0, nz - nfz * 2.0]
      if (this.blocked(fr[0], fr[1]) || this.blocked(rr[0], rr[1]) || slope(fr[0], fr[1]) > 0.75) {
        if (Math.abs(this.v) > 1.5) this.onBump?.(Math.min(1, Math.abs(this.v) / 14))
        this.vx *= -0.2; this.vz *= -0.2; this.v *= -0.2
      } else { this.x = nx; this.z = nz }
      // trees, boulders, hedges, the house: three circles along the car
      for (const off of [-1.7, 0, 1.7]) {
        const cx = this.x + nfx * off, cz = this.z + nfz * off
        for (const so of this.solids) {
          const dx = cx - so.x, dz = cz - so.z, m = so.r + 1.0; if (dx > m || dx < -m || dz > m || dz < -m) continue
          const d = Math.hypot(dx, dz); if (d >= m) continue
          const px = dx / (d || 1), pz = dz / (d || 1)
          this.x += px * (m - d); this.z += pz * (m - d)
          const into = -(this.vx * px + this.vz * pz)
          if (into > 0) { this.vx += px * into * 1.35; this.vz += pz * into * 1.35; if (into > 1.2) this.onBump?.(Math.min(1, into / 10)) }
        }
      }
      this.rails()
    }
    // sensations for the body
    this.ax = (this.v - this.lastV) / dt0; this.lastV = this.v
    this.latA = this.v * (this.v / WB) * Math.tan(this.steer * 0.56) * 0.9
    const speed = Math.abs(this.v); this.rpm = Math.min(1, 0.12 + speed / MAX_F * 0.95 + Math.abs(th) * 0.12); this.load = th > 0 ? th : 0
  }

  /* ------------------------------------------------------------------ body, suspension, wheels ------------------------------------------------------------------ */
  private corner(lx: number, lz: number) { return height(this.x + lx * Math.cos(this.yaw) + lz * Math.sin(this.yaw), this.z - lx * Math.sin(this.yaw) + lz * Math.cos(this.yaw)) }
  private pose(dt: number, snap: boolean) {
    const hFL = this.corner(TRACK, FRONT_Z), hFR = this.corner(-TRACK, FRONT_Z), hRL = this.corner(TRACK, REAR_Z), hRR = this.corner(-TRACK, REAR_Z)
    const front = (hFL + hFR) / 2, rear = (hRL + hRR) / 2, avg = (front + rear) / 2
    const pitchT = Math.atan2(front - rear, WB), rollT = Math.atan2((hFL + hRL) / 2 - (hFR + hRR) / 2, TRACK * 2)
    // weight transfer: braking dips the nose, cornering leans the body out
    const dynPitch = THREE.MathUtils.clamp(-this.ax * 0.0042, -0.05, 0.05), dynRoll = THREE.MathUtils.clamp(this.latA * 0.0048, -0.06, 0.06)
    const d = Math.min(dt, 0.05), K = 70, Cd = 10
    const spring = (s: number, v: number, t: number) => { const a = K * (t - s) - Cd * v; v += a * d; return [s + v * d, v] as const }
    ;[this.pitchS, this.pitchV] = spring(this.pitchS, this.pitchV, -pitchT + dynPitch)
    ;[this.rollS, this.rollV] = spring(this.rollS, this.rollV, rollT + dynRoll)
    // bumps: a sprung body reacts to how fast the ground height changes
    const vy = d > 0 ? (avg - this.gyPrev) / d : 0, ay = d > 0 ? (vy - this.vyPrev) / d : 0; this.gyPrev = avg; this.vyPrev = vy
    this.heaveV += (-ay * 0.012 - 90 * this.heave - 12 * this.heaveV) * d; this.heave = THREE.MathUtils.clamp(this.heave + this.heaveV * d, -0.12, 0.12)
    this.y = snap ? avg : avg
    if (snap) { this.pitchS = -pitchT; this.rollS = rollT; this.gyPrev = avg }
    this.angle = this.pitchS
    this.group.position.set(this.x, this.y + this.heave, this.z); this.group.rotation.y = this.yaw
    this.chassis.rotation.set(this.pitchS, 0, this.rollS)
    // wheels follow the real ground (suspension travel), spin with the road, the front pair steer
    const dist = this.v * d; this.wheelSpin += dist / WR
    this.steerVis += (this.steer - this.steerVis) * (1 - Math.exp(-d * 14))
    const ground = [hFL, hFR, hRL, hRR]
    this.wheels.forEach((w, i) => {
      const [wx, wz] = this.wheelPos[i], planeY = this.group.position.y + (-wz * this.chassis.rotation.x + wx * this.chassis.rotation.z)
      w.position.y = WR + THREE.MathUtils.clamp(ground[i] - planeY, -0.2, 0.2)
      w.rotation.y = w.userData.front ? this.steerVis * 0.5 : 0
      w.userData.spin.rotation.x = this.wheelSpin
    })
    this.wheel.rotation.z = -this.steerVis * 2.6
    const lit = this.lights || this.night > 0.35
    this.mats.head.emissiveIntensity = lit ? 3.2 : 0.55; this.mats.tail.emissiveIntensity = this.brake > 0.5 ? 3.4 : lit ? 1.4 : 0.5
    this.mats.rev.emissiveIntensity = this.v < -0.3 ? 2.5 : 0; this.mats.screen.emissiveIntensity = 0.35 + 0.5 * this.night
    this.lamp.intensity += ((lit ? 140 : 0) - this.lamp.intensity) * (1 - Math.exp(-d * 8))
    for (const m of [this.mats.paint, this.mats.chrome, this.mats.glass]) (m as THREE.MeshStandardMaterial).envMapIntensity = (m === this.mats.chrome ? 1.1 : m === this.mats.paint ? 0.5 : 0.8) * (1 - 0.8 * this.night)
    this.group.updateMatrixWorld(true)
    this.gripObj.forEach((o, i) => o.getWorldPosition(this.grips[i]))
  }

  /* ------------------------------------------------------------------ dust and spray ------------------------------------------------------------------ */
  private effectsStep(dt: number) {
    const speed = Math.abs(this.v), fx = Math.sin(this.yaw), fz = Math.cos(this.yaw)
    this.dustT -= dt
    const slide = Math.hypot(this.vx - fx * this.v, this.vz - fz * this.v)
    this.skid = speed > 3 && waterDepth(this.x, this.z) < 0.05 ? Math.min(1, Math.max(0, (slide - 1.2) / 2.5) + (this.brake > 0.5 && speed > 6 ? 0.35 : 0)) : 0
    if (speed > 2.5 && this.dustT <= 0) {
      this.dustT = 0.05 + 0.12 / Math.max(1, speed / 5)
      for (const wx of [TRACK, -TRACK]) {
        const px = this.x + Math.cos(this.yaw) * wx + fx * REAR_Z, pz = this.z - Math.sin(this.yaw) * wx + fz * REAR_Z
        const wet = waterDepth(px, pz) > 0.04, road = this.onRoad(px, pz)
        if (wet) { if (Math.random() < 0.5) this.onSplash?.(px, pz, 0.8); this.puff(px, pz, true, 0.9) }
        else if (!road || slide > 1.6) this.puff(px, pz, false, road ? 0.6 : 1)
      }
    }
    // the tyres scrub: handbrake turns, slides, hard braking on the road leave dark strips (a new strip every half metre per wheel)
    if (speed > 3 && (slide > 1.7 || (this.brake > 0.5 && speed > 6))) [TRACK, -TRACK].forEach((wx, j) => {
      const px = this.x + Math.cos(this.yaw) * wx + fx * REAR_Z, pz = this.z - Math.sin(this.yaw) * wx + fz * REAR_Z, last = this.markAt[j]
      if (waterDepth(px, pz) > 0.02 || Math.hypot(px - last.x, pz - last.y) < 0.5) return
      last.set(px, pz)
      const dir = Math.atan2(this.vx, this.vz) // along the way the car is really travelling
      this.m4.compose(this.mv.set(px, height(px, pz) + 0.025, pz), this.mq.setFromAxisAngle(new THREE.Vector3(0, 1, 0), dir), this.ms)
      this.marks.setMatrixAt(this.markN % 180, this.m4); this.markN++; this.marks.count = Math.min(180, this.markN); this.marks.instanceMatrix.needsUpdate = true
    })
    const p = this.dustA, al = this.dustAl.array as Float32Array, sz = this.dustS
    for (let i = 0; i < this.dustV.length; i++) {
      if (al[i] <= 0) continue
      const v = this.dustV[i]; p[i * 3] += v.x * dt; p[i * 3 + 1] += v.y * dt; p[i * 3 + 2] += v.z * dt; v.multiplyScalar(Math.exp(-dt * 1.8)); v.y += dt * 0.25
      al[i] -= dt * 0.55; sz[i] += dt * 0.9; if (al[i] <= 0) { al[i] = 0; p[i * 3 + 1] = -999 }
    }
    this.dustP.needsUpdate = this.dustAl.needsUpdate = this.dustSz.needsUpdate = true
  }
  private puff(x: number, z: number, water: boolean, amt: number) {
    const i = this.dustN++ % this.dustV.length, al = this.dustAl.array as Float32Array
    this.dustA[i * 3] = x; this.dustA[i * 3 + 1] = height(x, z) + 0.2; this.dustA[i * 3 + 2] = z
    this.dustV[i].set((Math.random() - 0.5) * 1.2 - Math.sin(this.yaw) * this.v * 0.05, 0.7 + Math.random() * 0.8, (Math.random() - 0.5) * 1.2 - Math.cos(this.yaw) * this.v * 0.05)
    al[i] = (water ? 0.5 : 0.32) * amt; this.dustS[i] = water ? 0.5 : 0.7
    const c = (this.dust.material as THREE.ShaderMaterial).uniforms.uCol.value as THREE.Color; if (water) c.set('#e6f4ff'); else c.set('#cdbd94')
  }
}
