// Palm Cove meshes (a lazy chunk, streamed in near the north-west corner): palms that sway, a tiki bar, huts on stilts, hammocks,
// loungers and umbrellas, a pier, tropical bushes, the island's palms and chest, and a coral reef with fish on the lagoon floor.
// Everything is seeded, so both partners see the same cove. Static parts are merged; plants, rocks and coral are instanced.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { windU, type Solid } from '../vegetation'
import type { RealmQuality, RealmScene } from '../realms/types'
import { height, landHeight, slope } from '../terrain'
import { COVE, COVE_ISLE, edgeR } from '../outer'
import { box, cyl, cone, paint, merged, instanced, place, glow, rng, vnoise } from '../realms/kit'
import { COVE_AT, COVE_HELIPAD, COVE_SPOTS } from './cove'

type G = THREE.BufferGeometry
const TAU = Math.PI * 2
const CELL = 64, FAR = 130
const L = COVE.level
const spot = (key: string) => COVE_SPOTS.find((s) => s.key === key)!
const geo = (parts: G[]) => { const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)), false)!; g.computeBoundingSphere(); return g }
const blob = (r: number, sx: number, sy: number, sz: number, hex: string, x: number, y: number, z: number, detail = 1) => paint(new THREE.IcosahedronGeometry(r, detail).scale(sx, sy, sz), hex, x, y, z)
const at = (parts: G[], x: number, y: number, z: number, yaw = 0) => { for (const g of parts) { g.rotateY(yaw); g.translate(x, y, z) } return parts }
/** a round rod from A to B */
function rod(ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number, hex: string, seg = 6): G {
  const A = new THREE.Vector3(ax, ay, az), B = new THREE.Vector3(bx, by, bz), d = B.clone().sub(A), len = d.length()
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1, true)
  g.applyMatrix4(new THREE.Matrix4().compose(A.add(B).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), new THREE.Vector3(1, 1, 1)))
  return paint(g, hex)
}
function rockGeo(seed: number): G {
  const g = new THREE.IcosahedronGeometry(1, 0), p = g.attributes.position
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 0.75 + 0.5 * vnoise(x * 3.1 + seed, z * 3.1 + y * 2.3); p.setXYZ(i, x * k, y * k * 0.7, z * k) }
  return paint(g, '#9a9088')
}
/** a palm: a curved, ringed trunk and drooping fronds */
function palmGeo(bend: number, tall: number): G {
  const parts: G[] = [], n = 8
  for (let i = 0; i < n; i++) { const t0 = i / n, t1 = (i + 1) / n; parts.push(rod(bend * t0 * t0, tall * t0, 0, bend * t1 * t1, tall * t1 + 0.05, 0, 0.19 - 0.07 * t0, i % 2 ? '#8a6c4a' : '#73573a', 6)) }
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * TAU + (k % 2) * 0.25, hue = k % 3 === 0 ? '#5aa640' : k % 3 === 1 ? '#4c9638' : '#62ad48'
    const g1 = new THREE.PlaneGeometry(0.5, 1.6).rotateX(-Math.PI / 2); g1.translate(0, 0, 0.8); g1.rotateX(-0.35)
    const g2 = new THREE.PlaneGeometry(0.38, 1.9).rotateX(-Math.PI / 2); g2.translate(0, 0, 0.95); g2.rotateX(0.8); g2.translate(0, 0.55, 1.5)
    parts.push(paint(g1, hue, bend, tall, 0, a), paint(g2, hue, bend, tall, 0, a))
  }
  for (let k = 0; k < 3; k++) parts.push(blob(0.15, 1, 1.1, 1, '#6b4f2a', bend + Math.cos(k * 2.1) * 0.22, tall - 0.25, Math.sin(k * 2.1) * 0.22, 0))
  return geo(parts)
}
/** palms sway with the shared wind (not seasonal: no autumn gold or winter snow on a tropical beach) */
function sway<T extends THREE.Material>(m: T, amp: number, top: number): T {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTime: windU.uTime, uWind: windU.uWind })
    s.vertexShader = 'uniform float uTime;\nuniform float uWind;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec2 ip = vec2(instanceMatrix[3].x, instanceMatrix[3].z);
      float hgt = clamp(position.y / ${top.toFixed(2)}, 0.0, 1.0), ph = ip.x * 0.37 + ip.y * 0.23;
      float sw = sin(uTime * 0.9 + ph) * ${amp.toFixed(3)} * hgt * hgt * (0.45 + uWind);
      transformed.x += sw; transformed.z += sw * 0.5 * cos(ph);`)
  }
  m.customProgramCacheKey = () => `cove-sway:${amp}:${top}`
  return m
}
function bushGeo(flower: string): G {
  const P = [blob(0.8, 1.1, 0.75, 1, '#3f8a3a', 0, 0.45, 0), blob(0.6, 1, 0.9, 1, '#4b9a42', 0.6, 0.4, 0.3), blob(0.55, 1, 0.8, 1, '#367a33', -0.5, 0.35, -0.2)]
  for (let i = 0; i < 7; i++) { const a = i * 2.3; P.push(blob(0.13, 1, 0.7, 1, flower, Math.cos(a) * 0.7, 0.7 + (i % 3) * 0.15, Math.sin(a) * 0.6, 0)) }
  return geo(P)
}

export function build(q: RealmQuality): RealmScene {
  const group = new THREE.Group(), solids: Solid[] = [], S: G[] = [], torches: THREE.Sprite[] = []
  const r = rng(7070), k = Math.max(0.3, Math.min(1, q.trees)) * (q.mobile ? 0.7 : 1)
  /** where the sand meets the water, at angle a round the lagoon */
  const shore = (a: number) => { let rr = 38; while (rr < 140 && landHeight(COVE.x + Math.cos(a) * rr, COVE.z + Math.sin(a) * rr) < L) rr += 0.5; return rr }
  const pt = (a: number, rr: number) => ({ x: COVE.x + Math.cos(a) * rr, z: COVE.z + Math.sin(a) * rr })
  const busy: { x: number; z: number; r: number }[] = [{ ...COVE_HELIPAD, r: 9 }]

  // ---------------- the tiki bar: a thatched roof on posts, a counter facing the water, stools, torches ----------------
  {
    const s = spot('tiki'), a = COVE_AT.tiki, out = { x: Math.cos(a), z: Math.sin(a) }, x = s.x + out.x * 2.6, z = s.z + out.z * 2.6, y = height(x, z) - 0.1, yaw = Math.atan2(-out.x, -out.z)
    const P: G[] = [box(4.6, 0.25, 4.0, '#b08a5c', 0, -0.1, 0)]
    for (const [px, pz] of [[-2, -1.7], [2, -1.7], [-2, 1.7], [2, 1.7]]) P.push(cyl(0.1, 0.12, 2.8, '#7a5a3a', px, 0.1, pz, 6))
    P.push(cone(3.6, 1.8, '#d8b86a', 0, 2.8, 0, 9), cone(3.7, 0.25, '#c4a256', 0, 2.75, 0, 9))
    P.push(box(3.6, 1.05, 0.6, '#8a5f38', 0, 0.15, 1.3), box(3.9, 0.08, 0.8, '#c9a46a', 0, 1.2, 1.3), box(3.0, 0.9, 0.4, '#7a5a3a', 0, 0.15, -1.4))
    for (let i = 0; i < 6; i++) P.push(cyl(0.07, 0.07, 0.24, ['#f2c14e', '#e8505b', '#5aa640', '#ffffff', '#8a5fd0', '#f28a3a'][i], -1.25 + i * 0.5, 1.28, 1.3, 8))
    for (let i = 0; i < 3; i++) P.push(cyl(0.22, 0.22, 0.06, '#7a5a3a', -1.2 + i * 1.2, 0.72, 2.2, 10), cyl(0.04, 0.04, 0.7, '#5a4030', -1.2 + i * 1.2, 0.05, 2.2, 5))
    S.push(...at(P, x, y, z, yaw)); solids.push({ x, z, r: 2.4 }); busy.push({ x, z, r: 7 })
    for (const [lx, lz] of [[-2.6, 2.4], [2.6, 2.4]]) {
      const c = Math.cos(yaw), sn = Math.sin(yaw), wx = x + lx * c + lz * sn, wz = z - lx * sn + lz * c, wy = height(wx, wz)
      S.push(cyl(0.05, 0.06, 1.8, '#6b4a30', wx, wy, wz, 5), cyl(0.12, 0.08, 0.25, '#3a2a1c', wx, wy + 1.8, wz, 6))
      const t = glow('#ffb35a', 1.4, 0); t.position.set(wx, wy + 2.15, wz); group.add(t); torches.push(t); solids.push({ x: wx, z: wz, r: 0.15 })
    }
  }

  // ---------------- the pier: from the sand out over the lagoon ----------------
  {
    const a = COVE_AT.pier, r0 = shore(a) + 2.5, r1 = r0 - 24, p0 = pt(a, r0), deckY = Math.max(L + 0.65, landHeight(p0.x, p0.z) + 0.12), yaw = Math.atan2(-Math.cos(a), -Math.sin(a))
    const P: G[] = [], len = r0 - r1
    for (let i = 0; i < Math.round(len / 0.32); i++) P.push(box(2.2, 0.08, 0.26, i % 3 ? '#a37c52' : '#8e6a44', 0, 0, i * 0.32))
    for (let i = 0; i <= len; i += 2.4) for (const sx of [-1, 1]) { const w = pt(a, r0 - i), fy = landHeight(w.x + Math.cos(a + Math.PI / 2) * sx, w.z + Math.sin(a + Math.PI / 2) * sx); P.push(cyl(0.1, 0.1, deckY - fy + 0.9, '#6b4f33', sx * 1.0, fy - deckY, i, 6)) }
    for (const sx of [-1, 1]) P.push(box(0.08, 0.08, len, '#8e6a44', sx * 1.05, 0.85, len / 2))
    S.push(...at(P, p0.x, deckY - 0.08, p0.z, yaw))
    busy.push({ ...pt(a, r0 + 1), r: 4 })
  }

  // ---------------- huts on stilts in the shallows, each with a plank walk to the sand ----------------
  for (let i = 0; i < 3; i++) {
    const a = COVE_AT.huts[0] + (i / 2) * (COVE_AT.huts[1] - COVE_AT.huts[0]), sr = shore(a), c = pt(a, sr - 4.5), fy = height(c.x, c.z), floor = L + 1.5, yaw = Math.atan2(Math.cos(a), Math.sin(a))
    const P: G[] = [box(3.6, 0.2, 3.6, '#a37c52', 0, 0, 0), box(3.0, 2.3, 3.0, '#d9c49a', 0, 0.2, 0), cone(2.9, 1.7, '#cfae62', 0, 2.5, 0, 4, Math.PI / 4)]
    for (const [px, pz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) P.push(cyl(0.11, 0.11, floor - fy + 0.1, '#6b4f33', px, fy - floor - 0.1, pz, 6))
    P.push(box(0.9, 1.8, 0.08, '#6b4a30', 0, 0.2, 1.52), box(0.8, 0.7, 0.08, '#2c4a5a', 1.0, 1.0, 1.52), box(0.8, 0.7, 0.08, '#2c4a5a', -1.0, 1.0, 1.52))
    for (let j = 0; j < 14; j++) P.push(box(0.9, 0.07, 0.3, '#a37c52', 0, 0, 1.9 + j * 0.34)) // the plank walk ashore
    S.push(...at(P, c.x, floor, c.z, yaw)); solids.push({ x: c.x, z: c.z, r: 2.3 }); busy.push({ x: c.x, z: c.z, r: 5 })
  }

  // ---------------- loungers and striped umbrellas along the sand ----------------
  const STRIPES = ['#e8505b', '#2f9fc4', '#f2c14e', '#ffffff']
  for (let i = 0; i < 6; i++) {
    const a = COVE_AT.loungers[0] + (i / 5) * (COVE_AT.loungers[1] - COVE_AT.loungers[0]), c = pt(a, shore(a) + 8 + (i % 2) * 2.5), y = height(c.x, c.z), yaw = Math.atan2(-Math.cos(a), -Math.sin(a))
    const P: G[] = [box(0.7, 0.12, 1.4, '#f4f1ea', 0, 0.3, 0), paint(new THREE.BoxGeometry(0.7, 0.1, 0.7).rotateX(-0.9), '#f4f1ea', 0, 0.62, -0.85), box(0.06, 0.3, 0.06, '#c9ccd2', 0.3, 0, 0.6), box(0.06, 0.3, 0.06, '#c9ccd2', -0.3, 0, 0.6), box(0.06, 0.3, 0.06, '#c9ccd2', 0.3, 0, -0.5), box(0.06, 0.3, 0.06, '#c9ccd2', -0.3, 0, -0.5)]
    P.push(cyl(0.04, 0.04, 2.3, '#e9e4d8', 0.9, 0, 0, 5))
    for (let s = 0; s < 8; s++) P.push(paint(new THREE.ConeGeometry(1.3, 0.5, 8, 1, true, (s / 8) * TAU, TAU / 8), STRIPES[(s + i) % 4], 0.9, 2.3 + 0.25, 0))
    S.push(...at(P, c.x, y, c.z, yaw)); solids.push({ x: c.x, z: c.z, r: 0.6 })
  }

  // ---------------- the hammock between two palms, and the bottle on the sand ----------------
  const palmCells = new Map<string, { a: THREE.Matrix4[]; b: THREE.Matrix4[]; bush: THREE.Matrix4[][]; rock: THREE.Matrix4[]; x: number; z: number }>()
  const cellOf = (x: number, z: number) => {
    const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`; let c = palmCells.get(key)
    if (!c) palmCells.set(key, (c = { a: [], b: [], bush: [[], [], []], rock: [], x: (Math.floor(x / CELL) + 0.5) * CELL, z: (Math.floor(z / CELL) + 0.5) * CELL }))
    return c
  }
  const addPalm = (x: number, z: number, s: number, yaw = r() * TAU) => { const c = cellOf(x, z); (r() < 0.5 ? c.a : c.b).push(place(x, height(x, z) - 0.1, z, yaw, s)); solids.push({ x, z, r: 0.3 }) }
  {
    const s = spot('hammock'), a = COVE_AT.hammock, tx = -Math.sin(a), tz = Math.cos(a), y = height(s.x, s.z)
    const ends = [-1, 1].map((d) => ({ x: s.x + tx * 2.3 * d, z: s.z + tz * 2.3 * d }))
    for (const e of ends) addPalm(e.x, e.z, 1, Math.atan2(Math.cos(a), Math.sin(a)) + Math.PI / 2) // bend away from each other a little
    const seg = 10
    for (let i = 0; i < seg; i++) {
      const t0 = i / seg, t1 = (i + 1) / seg, sag = (t: number) => y + 1.35 - Math.sin(Math.PI * t) * 0.75
      const x0 = ends[0].x + (ends[1].x - ends[0].x) * t0, z0 = ends[0].z + (ends[1].z - ends[0].z) * t0, x1 = ends[0].x + (ends[1].x - ends[0].x) * t1, z1 = ends[0].z + (ends[1].z - ends[0].z) * t1
      S.push(rod(x0, sag(t0), z0, x1, sag(t1), z1, 0.32 * Math.sin(Math.PI * (t0 + t1) / 2) + 0.03, i % 2 ? '#e86a5a' : '#f2c14e', 8))
    }
    busy.push({ x: s.x, z: s.z, r: 4 })
    const b = spot('message-bottle'), by = height(b.x, b.z)
    S.push(paint(new THREE.CylinderGeometry(0.07, 0.07, 0.32, 8).rotateZ(Math.PI / 2 - 0.1), '#4f8f6a', b.x, by + 0.07, b.z), paint(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 6).rotateZ(Math.PI / 2 - 0.1), '#c4a26a', b.x + 0.21, by + 0.09, b.z))
  }

  // ---------------- palms, flowering bushes and rocks over the landward sand ----------------
  const free = (x: number, z: number, pad: number) => !busy.some((b) => Math.hypot(x - b.x, z - b.z) < b.r + pad)
  for (let i = 0; i < 110 * k; i++) {
    const a = -0.75 + r() * 3.1, rr = shore(a) + 4 + Math.pow(r(), 1.6) * 42, { x, z } = pt(a, rr), y = height(x, z)
    if (y < L + 0.3 || edgeR(x, z) > 385 || slope(x, z) > 0.5 || !free(x, z, 1.5)) continue
    addPalm(x, z, 0.8 + r() * 0.55)
  }
  for (let i = 0; i < 140 * k; i++) {
    const a = -0.75 + r() * 3.1, rr = shore(a) + 22 + r() * 40, { x, z } = pt(a, rr), y = height(x, z)
    if (y < L + 1 || edgeR(x, z) > 385 || slope(x, z) > 0.6 || !free(x, z, 1)) continue
    cellOf(x, z).bush[i % 3].push(place(x, y - 0.1, z, r() * TAU, 0.6 + r() * 0.6))
  }
  for (let i = 0; i < 40 * k; i++) {
    const a = -0.75 + r() * 3.1, { x, z } = pt(a, shore(a) - 2 + r() * 6), y = height(x, z), s = 0.4 + r() * 1.1
    if (!free(x, z, 1)) continue
    cellOf(x, z).rock.push(place(x, y - 0.2, z, r() * TAU, s)); if (y > L - 0.6) solids.push({ x, z, r: 0.7 * s })
  }
  { // the island: three palms and a half-buried chest
    for (let i = 0; i < 3; i++) { const a = i * 2.1 + 0.4, x = COVE_ISLE.x + Math.cos(a) * 2.6, z = COVE_ISLE.z + Math.sin(a) * 2.6; addPalm(x, z, 0.85 + i * 0.12) }
    const c = spot('isle-chest'), y = height(c.x, c.z) - 0.22, P: G[] = [box(0.9, 0.55, 0.6, '#7a4f2e', 0, 0, 0), paint(new THREE.CylinderGeometry(0.3, 0.3, 0.9, 10, 1, false, 0, Math.PI).rotateZ(Math.PI / 2), '#8a5a34', 0, 0.55, 0)]
    P.push(box(0.94, 0.06, 0.64, '#d8b24a', 0, 0.3, 0), box(0.12, 0.16, 0.05, '#d8b24a', 0, 0.48, 0.31))
    S.push(...at(P, c.x, y, c.z, 0.5)); solids.push({ x: c.x, z: c.z, r: 0.6 })
  }
  { // the landing pad, painted on the sand
    const { x, z, yaw } = COVE_HELIPAD, y = height(x, z) + 0.06
    S.push(paint(new THREE.RingGeometry(4.4, 5, 40).rotateX(-Math.PI / 2), '#f6f1e2', x, y, z), paint(new THREE.CircleGeometry(4.4, 40).rotateX(-Math.PI / 2), '#c9b48a', x, y - 0.01, z))
    for (const g of [new THREE.PlaneGeometry(0.5, 3).rotateX(-Math.PI / 2).translate(-0.9, 0, 0), new THREE.PlaneGeometry(0.5, 3).rotateX(-Math.PI / 2).translate(0.9, 0, 0), new THREE.PlaneGeometry(1.4, 0.5).rotateX(-Math.PI / 2)]) S.push(paint(g.rotateY(yaw), '#f6f1e2', x, y + 0.01, z))
  }

  const plantMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })
  const palmMat = sway(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), 0.35, 7)
  const palmA = palmGeo(1.2, 6.5), palmB = palmGeo(2.0, 5.6), bushes = ['#e8505b', '#f4a3d0', '#f2c14e'].map(bushGeo), rGeo = rockGeo(5)
  const chunks: THREE.Object3D[] = []
  for (const c of palmCells.values()) {
    const g = new THREE.Group(); g.userData.c = c
    if (c.a.length) g.add(instanced(palmA, palmMat, c.a))
    if (c.b.length) g.add(instanced(palmB, palmMat, c.b))
    c.bush.forEach((m, i) => { if (m.length) g.add(instanced(bushes[i], plantMat, m)) })
    if (c.rock.length) g.add(instanced(rGeo, plantMat, c.rock))
    group.add(g); chunks.push(g)
  }

  // ---------------- the reef: coral, sea fans and starfish on the lagoon floor, and little schools of fish ----------------
  const reef = new THREE.Group(); group.add(reef)
  const coralMat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide })
  const branch = (() => { const P: G[] = []; for (let i = 0; i < 6; i++) { const a = i * 1.1, l = 0.5 + (i % 3) * 0.2; P.push(new THREE.CylinderGeometry(0.03, 0.05, l, 5).translate(0, l / 2, 0).rotateZ(0.5 * Math.cos(a)).rotateX(0.5 * Math.sin(a))) } return mergeGeometries(P.map((p) => p.toNonIndexed()))! })()
  const brain = new THREE.IcosahedronGeometry(0.45, 1).scale(1, 0.6, 1)
  const fan = new THREE.CircleGeometry(0.55, 10, 0, Math.PI).translate(0, 0.05, 0)
  const star = (() => { const P: G[] = []; for (let i = 0; i < 5; i++) P.push(new THREE.ConeGeometry(0.06, 0.28, 4).rotateZ(-Math.PI / 2).translate(0.14, 0, 0).rotateY((i / 5) * TAU).toNonIndexed()); return mergeGeometries(P)!.scale(1, 0.4, 1) })()
  const PAL = ['#ff7a8a', '#ffb35a', '#c86ad8', '#5fd0c0', '#f2e06a', '#ff5a5a', '#8ab6ff'].map((h) => new THREE.Color(h))
  const kinds = [branch, brain, fan, star].map((g) => ({ g, m: [] as THREE.Matrix4[], c: [] as THREE.Color[] }))
  for (let i = 0; i < 380 * k; i++) {
    const a = r() * TAU, rr = 8 + r() * 62, x = COVE.x + Math.cos(a) * rr, z = COVE.z + Math.sin(a) * rr, y = height(x, z), d = L - y
    if (d < 1.0 || d > 5.4 || Math.hypot(x - COVE_ISLE.x, z - COVE_ISLE.z) < COVE_ISLE.r * 1.4) continue
    const kd = r() < 0.38 ? 0 : r() < 0.5 ? 1 : r() < 0.6 ? 2 : 3, s = kd === 3 ? 0.8 + r() * 0.6 : 0.6 + r() * 1.1
    kinds[kd].m.push(place(x, y - (kd === 1 ? 0.12 : 0.02), z, r() * TAU, s)); kinds[kd].c.push(PAL[Math.floor(r() * PAL.length)])
  }
  for (const kd of kinds) { if (!kd.m.length) continue; const m = instanced(kd.g, coralMat, kd.m, false); kd.c.forEach((c, i) => m.setColorAt(i, c)); if (m.instanceColor) m.instanceColor.needsUpdate = true; reef.add(m) }
  { // the giant clam, slightly open
    const c = spot('giant-clam'), y = height(c.x, c.z), P: G[] = []
    P.push(paint(new THREE.SphereGeometry(0.9, 14, 6, 0, TAU, 0, Math.PI / 2).scale(1, 0.45, 0.8).rotateZ(Math.PI), '#8fa6b8', 0, 0.35, 0))
    P.push(paint(new THREE.SphereGeometry(0.9, 14, 6, 0, TAU, 0, Math.PI / 2).scale(1, 0.45, 0.8).rotateX(-0.35), '#9db4c4', 0, 0.38, -0.08))
    P.push(blob(0.6, 1.2, 0.25, 0.9, '#5fd0c0', 0, 0.38, 0), blob(0.12, 1, 1, 1, '#f6f1e2', 0, 0.48, 0.1, 1))
    S.push(...at(P, c.x, y, c.z, 0.7))
  }
  // fish: four schools circling over the reef
  const schools = [0, 1, 2, 3].map((i) => { const a = 0.5 + i * 1.6, rr = 22 + i * 7, x = COVE.x + Math.cos(a) * rr, z = COVE.z + Math.sin(a) * rr; return { x, z, y: Math.min(L - 0.6, height(x, z) + 1.2), r: 3 + i, w: 0.35 + i * 0.07, c: PAL[(i * 2 + 1) % PAL.length] } })
  const PER = 14, fishGeo = new THREE.ConeGeometry(0.07, 0.28, 5).rotateX(Math.PI / 2)
  const fish = new THREE.InstancedMesh(fishGeo, new THREE.MeshLambertMaterial(), schools.length * PER); fish.frustumCulled = false
  schools.forEach((s, i) => { for (let j = 0; j < PER; j++) fish.setColorAt(i * PER + j, s.c) }); if (fish.instanceColor) fish.instanceColor.needsUpdate = true
  reef.add(fish)
  const fm = new THREE.Matrix4(), fq = new THREE.Quaternion(), fe = new THREE.Euler(), fp = new THREE.Vector3(), fs = new THREE.Vector3(1, 1, 1)

  group.add(merged(S))

  const update = (_dt: number, t: number, me: THREE.Vector3, night: number) => {
    for (const g of chunks) { const c = g.userData.c as { x: number; z: number }; g.visible = Math.hypot(c.x - me.x, c.z - me.z) < FAR + CELL * 0.71 }
    reef.visible = Math.hypot(COVE.x - me.x, COVE.z - me.z) < 170
    if (reef.visible) schools.forEach((s, i) => {
      for (let j = 0; j < PER; j++) {
        const ph = t * s.w + (j / PER) * 0.9, rr = s.r + Math.sin(j * 1.7) * 0.9
        fp.set(s.x + Math.cos(ph) * rr, s.y + Math.sin(j * 2.3 + t * 1.3) * 0.25, s.z + Math.sin(ph) * rr)
        fq.setFromEuler(fe.set(0, Math.atan2(-Math.sin(ph), Math.cos(ph)), 0)); fish.setMatrixAt(i * PER + j, fm.compose(fp, fq, fs))
      }
    })
    if (reef.visible) fish.instanceMatrix.needsUpdate = true
    for (const tch of torches) tch.material.opacity = night * (0.8 + 0.15 * Math.sin(t * 9 + tch.position.x))
  }

  return {
    group, solids,
    actions: {
      tiki: (who) => (who === 'me' ? 'A warm cocoa in a coconut cup. The sea breeze does the rest.' : 'Your person ordered something warm at the tiki bar.'),
    },
    update,
  }
}
