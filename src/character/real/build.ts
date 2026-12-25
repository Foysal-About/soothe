import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { HER as HER_B, HIM as HIM_B, anatomy, bindPose, buildSkeleton, neckSeam, seamTilt, type Build, type RealSkeleton } from './anatomy'
import { MORPHS, RealFace, morphAt } from './face'
import { Fitted, Frames, band, cyl, skirt, type Ctx, type Piece } from './garments'
import { accessories, dress, onSurface } from './dress'
import { resolveWear, wearFromLook, type Wear } from './catalog'
import { buildHair, inBeard, underScalp, type Beard, type HairBuild, type HairStyle } from './hair'
import { CATALOG, HAIR_COLORS, type RedId, type RedLook } from './looks'
import { plain, skinMat, type SkinMat } from './materials'
import { Clipped, extract, cull, type Extracted, type Field } from './sdf'
import { joints, skinned } from './skinning'

const sstep = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
const gauss = (d2: number, s: number) => Math.exp(-d2 / (2 * s * s))

/**
 * The meshed surfaces are the slow part of a build (about a second on the main thread), and the same look is built again and
 * again: the picker's portrait and stage, equipping it, the partner rebuilding after a reconnect. Keep the last few looks'
 * surfaces (typed arrays only; every rig still gets its own geometry objects, skeleton and materials).
 */
const surfaces = new Map<string, Extracted>()
function memo(k: string, make: () => Extracted): Extracted {
  const hit = surfaces.get(k)
  if (hit) { surfaces.delete(k); surfaces.set(k, hit); return hit } // most recent last
  const v = make(); surfaces.set(k, v)
  while (surfaces.size > 64) surfaces.delete(surfaces.keys().next().value!) // shortcut: about 5 looks' worth (a few MB), raise if looks are swapped often
  return v
}

/** mesh resolution in metres per grid cell (smaller = finer) and the hair density, scaled down on phones */
export interface Res { body: number; head: number; hand: number; cloth: number; hair: number }
export const resFor = (q: number): Res => ({ body: 0.011 / q, head: 0.0042 / Math.sqrt(q), hand: 0.0042 / Math.sqrt(q), cloth: 0.0115 / q, hair: q })

export interface RedBody {
  sk: RealSkeleton; b: Build; face: RealFace; hair: HairBuild; own: THREE.Material[]; skin: SkinMat
  /** the skirt's material (its hem sways), if this outfit has one */
  sway: THREE.MeshPhysicalMaterial[]
  build: { ms: number; tris: number; parts: string }
}

const SKIN = { rg: '#e9bfa2', rb: '#d9a684' }
const EYES = { rg: '#5b6e4a', rb: '#4c5f74' }

/** everything about one Red body: skeleton, sculpted skin, face, hair, clothes and accessories, in the bind pose */
export function buildRed(id: RedId, look: RedLook, q: number, wear?: Wear): RedBody {
  const t0 = performance.now(), parts: string[] = []
  let tm = t0; const mark = (n: string, tr: number) => { const now = performance.now(); parts.push(`${n} ${Math.round(now - tm)}ms ${Math.round(tr / 1000)}k`); tm = now }
  const b = id === 'rb' ? HIM_B : HER_B, C = CATALOG(id), res = resFor(q)
  const sk = buildSkeleton(b); bindPose(sk)
  const an = anatomy(sk, b), F = new Frames(sk), ctx: Ctx = { sk, b, F, body: an.root }
  const skel = new THREE.Skeleton(sk.bones as unknown as THREE.Bone[])
  const js = joints(sk)
  const own: THREE.Material[] = [], sway: THREE.MeshPhysicalMaterial[] = []
  const hd0 = sk.byName.get('Head')!.getWorldPosition(new THREE.Vector3()), fh = b.sex === 'f' ? 1 : 1.055
  const skin = skinMat(hd0, fh, b.sex === 'f' ? '#c25f6c' : '#a06c62'); own.push(skin)
  const f = b.sex === 'f' ? 1 : 1.055

  // ---------------- clothes (decided first: skin they hide is not built)
  const T = b.torsoLen, D = dress(ctx, resolveWear(id, wear ?? wearFromLook(id, look))), pieces = D.pieces, mats = D.mats
  for (const m of mats.values()) own.push(m)
  const M = (k: string, m: THREE.Material) => { mats.set(k, m); own.push(m); return m }
  const lofts = D.lofts.map((l) => ({ l, sk: skirt(ctx, l) }))
  const key = `${id}:${q}:`, shapes = pieces.map((p) => p.key).join(',') + '|' + D.lofts.map((l) => `${l.key}`).join(',')
  mark('setup+skirt', 0)

  // ---------------- skin: body (coarse), head (fine), hands (fine), with what clothes hide cut away
  const seam = neckSeam(b), hd = sk.byName.get('Head')!.getWorldPosition(new THREE.Vector3())
  const handZone = [-1, 1].map((s) => { const sd = s < 0 ? 'l' : 'r'; return cyl(F.p(`lowerarm_${sd}`, 0, -b.FA + 0.004, 0), F.p(`hand_${sd}`, 0, -0.26, 0), 0.085) })
  const handZoneX = [-1, 1].map((s) => { const sd = s < 0 ? 'l' : 'r'; return cyl(F.p(`lowerarm_${sd}`, 0, -b.FA + 0.024, 0), F.p(`hand_${sd}`, 0, -0.26, 0), 0.085) })
  const underLoft = (x: number, y: number, z: number) => lofts.some((o) => o.sk.covers(x, y, z))
  const hides = (x: number, y: number, z: number) => pieces.some((p) => p.field.covers(x, y, z)) || underLoft(x, y, z)
  const tilt = (z: number) => seamTilt * Math.max(0, z - hd.z)
  const bodyF = new Clipped(an.root, [(_x, y, z) => y - (seam + 0.012 - tilt(z)), (x, y, z) => -handZone[0](x, y, z), (x, y, z) => -handZone[1](x, y, z)])
  const top = b.legLen + 0.02 + T + b.neckLen + 0.2
  const patches: { ex: Extracted; kind: 'body' | 'head' | 'hand' }[] = []
  patches.push({ kind: 'body', ex: memo(key + 'body:' + shapes, () => cull(extract(bodyF, [-0.75, 0.0, -0.3], [0.75, seam + 0.03, 0.3], res.body), hides)) })
  const style = C.hair[look.hair].id as HairStyle, cran = { c: new THREE.Vector3(0, 0.058 * f, -0.006 * f), r: new THREE.Vector3(0.074 * f, 0.088 * f, 0.097 * f) }
  const underHair = (x: number, y: number, z: number) => style !== 'buzz' && underScalp(x - hd.x, y - hd.y, z - hd.z, cran, b.sex === 'm')
  patches.push({ kind: 'head', ex: memo(key + 'head:' + look.hair, () => cull(extract(new Clipped(an.root, [(_x, y, z) => (seam - 0.012 - tilt(z)) - y]), [hd.x - 0.13, seam - 0.08, hd.z - 0.15], [hd.x + 0.13, top, hd.z + 0.17], res.head), underHair)) })
  for (const s of [0, 1]) {
    const hz = handZoneX[s], lo = F.p(`lowerarm_${s ? 'r' : 'l'}`, 0, -b.FA + 0.03, 0), tip = F.p(`hand_${s ? 'r' : 'l'}`, 0, -0.22, 0)
    const mn: [number, number, number] = [Math.min(lo[0], tip[0]) - 0.09, Math.min(lo[1], tip[1]) - 0.09, Math.min(lo[2], tip[2]) - 0.09], mx: [number, number, number] = [Math.max(lo[0], tip[0]) + 0.09, Math.max(lo[1], tip[1]) + 0.09, Math.max(lo[2], tip[2]) + 0.09]
    patches.push({ kind: 'hand', ex: memo(key + 'hand' + s, () => extract(new Clipped(an.root, [hz]), mn, mx, res.hand)) })
  }
  const skinC = new THREE.Color(SKIN[id]), meshes: THREE.Object3D[] = []
  let tris = 0
  for (const p of patches) {
    const m = skinned(p.ex, sk, skel, js, skin, (g) => { paintSkin(g, p.kind, hd, an.nails, skinC, b.sex === 'm' ? (C.extra[look.extra].id as Beard) : 'clean', f); if (p.kind === 'head') addMorphs(g, hd, f) })
    m.name = 'skin-' + p.kind; meshes.push(m); tris += p.ex.idx.length / 3; mark('skin-' + p.kind, p.ex.idx.length / 3)
    if (p.kind === 'head') m.userData.head = true
  }
  // ---------------- clothes meshes
  pieces.forEach((p, pi) => {
    const outer = pieces.filter((o) => (o.layer ?? 0) > (p.layer ?? 0) && o.field instanceof Fitted) as (Piece & { field: Fitted })[]
    const inner = (p.layer ?? 0) <= 1 && lofts.length > 0
    const ck = `${key}cloth:${p.key ?? pi}|${outer.map((o) => o.key).join(',')}|${inner ? D.lofts.map((l) => l.key).join(',') : ''}`
    const ex = memo(ck, () => { let ex = extract(p.field as Field, p.lo ?? [-0.8, 0, -0.34], p.hi ?? [0.8, b.legLen + T + 0.12, 0.34], p.h ?? res.cloth, false)
    if (outer.length || inner) ex = cull(ex, (x, y, z) => outer.some((o) => o.field.covers(x, y, z, 0.012)) || (inner && underLoft(x, y, z)))
    return ex })
    if (ex.idx.length === 0) return
    const g = skinned(ex, sk, skel, js, mats.get(p.mat)!, (g) => {
      if (!p.shade) return
      const P = g.attributes.position, c = new Float32Array(P.count * 3)
      for (let i = 0; i < P.count; i++) { const k = p.shade(P.getX(i), P.getY(i), P.getZ(i)) ?? D.shoe.col; c[i * 3] = k.r; c[i * 3 + 1] = k.g; c[i * 3 + 2] = k.b }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3))
    })
    meshes.push(g); tris += ex.idx.length / 3; mark('cloth-' + p.mat, ex.idx.length / 3)
  })
  for (const { l, sk: sk2 } of lofts) {
    const sm = mats.get(l.mat) as THREE.MeshPhysicalMaterial; if (!sway.includes(sm)) { swayable(sm); sway.push(sm) }
    const m = new THREE.SkinnedMesh(sk2.geo, sm); m.bind(skel, new THREE.Matrix4()); m.castShadow = true; m.receiveShadow = true; meshes.push(m); tris += sk2.geo.index!.count / 3
  }
  for (const bd of D.bands) {
    const { parts } = band(ctx, bd.y, bd.h, bd.out, bd.bone, bd.bow)
    const g = mergeGeometries(parts.map((p) => { const q = p.index ? p.toNonIndexed() : p; q.deleteAttribute('uv'); return q }))!
    rigidWeights(g, sk, bd.bone === 'mix' ? [['pelvis', 0.5], ['spine_03', 0.5]] : [[bd.bone, 1]])
    const m = new THREE.SkinnedMesh(g, mats.get(bd.mat)!); m.bind(skel, new THREE.Matrix4()); m.castShadow = true; m.receiveShadow = true; meshes.push(m); tris += g.attributes.position.count / 3
    if (bd.buckle) { const buckle = new THREE.Mesh(bd.big ? new THREE.CylinderGeometry(0.034, 0.034, 0.007, 20).rotateX(Math.PI / 2).scale(1, 0.72, 1) : new THREE.BoxGeometry(0.05, bd.h + 0.008, 0.006), M('brass', plain(bd.buckle, 0.3, { metalness: 0.9 }))); onSurface(buckle, an.root, sk, bd.bone === 'mix' ? 'pelvis' : bd.bone, 0, bd.y, bd.out + 0.004); meshes.push(buckle) }
  }

  // ---------------- face, hair, accessories
  an.root.prepare(hd.x, hd.y, hd.z, 0.55)
  const field = (x: number, y: number, z: number) => an.root.eval(x + hd.x, y + hd.y, z + hd.z)
  const hc = HAIR_COLORS[look.color]
  const face = new RealFace({ eyes: an.eyes, iris: EYES[id], brow: new THREE.Color(hc.root).lerp(new THREE.Color(hc.tip), 0.25).getStyle(), skin: skinC, lashLen: b.sex === 'f' ? 0.0092 : 0.0075, field, sex: b.sex, f }, skin)
  own.push(...face.materials())
  sk.head.add(face.head); sk.face = face
  const headMesh = meshes.find((m) => m.userData.head) as THREE.Mesh; face.attach(headMesh)
  const hair = buildHair({ style, color: hc.root, tip: hc.tip, beard: b.sex === 'm' ? (C.extra[look.extra].id as Beard) : 'clean', f, quality: res.hair, field, cran })
  own.push(...hair.own); sk.head.add(hair.mesh)
  let ht = 0; hair.mesh.traverse((o) => { const g = (o as THREE.Mesh).geometry; if (g?.index) ht += g.index.count / 3 }); tris += ht; mark('face+hair', ht)
  accessories(D, sk, an.root, b, f, own)
  for (const m of meshes) sk.body.add(m)
  return { sk, b, face, hair, own, skin, sway, build: { ms: performance.now() - t0, tris: Math.round(tris), parts: parts.join(', ') } }
}

/** a skirt or other loft whose lower part sways with the body's motion (same uniforms as hair) */
function swayable(m: THREE.MeshPhysicalMaterial) {
  const u = { uSway: { value: new THREE.Vector3() }, uTime: { value: 0 } }
  m.userData.sway = u.uSway; m.userData.time = u.uTime
  const prev = m.onBeforeCompile
  m.onBeforeCompile = (s, r) => {
    prev.call(m, s, r); Object.assign(s.uniforms, u)
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aTip; uniform vec3 uSway; uniform float uTime;')
      .replace('#include <skinning_vertex>', `{ float tw = aTip.x * aTip.x; float a = aTip.y * 6.2832;
          transformed += (uSway + vec3(sin(a * 3.0 + uTime * 1.7), 0.0, cos(a * 2.0 + uTime * 1.3)) * 0.002 * length(uSway) * 30.0) * tw; }
        #include <skinning_vertex>`)
  }
  m.customProgramCacheKey = () => 'red-cloth-sway'
}

function rigidWeights(g: THREE.BufferGeometry, sk: RealSkeleton, ws: [string, number][]) {
  const n = g.attributes.position.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4)
  for (let i = 0; i < n; i++) ws.forEach(([b, w], k) => { si[i * 4 + k] = sk.bones.findIndex((x) => x.name === b); sw[i * 4 + k] = w })
  g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4))
}

/** skin tone with its natural variation, per-vertex roughness, the blush area and the beard area */
function paintSkin(g: THREE.BufferGeometry, kind: string, hd: THREE.Vector3, nails: { at: [number, number, number]; r: number }[], tone: THREE.Color, beard: Beard, f: number) {
  const P = g.attributes.position, n = P.count, col = new Float32Array(n * 3), aux = new Float32Array(n * 3)
  const c = new THREE.Color(), red = new THREE.Color('#d4776d'), dark = new THREE.Color('#7a4c44'), nail = new THREE.Color('#f0c6be')
  for (let i = 0; i < n; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i)
    c.copy(tone); let rough = 0.55, blush = 0, bd = 0
    if (kind === 'head') {
      const X = (x - hd.x) / f, Y = (y - hd.y) / f, Z = (z - hd.z) / f, ax = Math.abs(X)
      c.lerp(red, 0.18 * gauss(X * X + (Y + 0.004) ** 2 + (Z - 0.113) ** 2, 0.008))                            // nose tip
      c.lerp(red, 0.22 * sstep(0.065, 0.075, ax) * sstep(-0.01, 0.01, -Z + 0.0))                                  // ears
      c.lerp(dark, 0.22 * gauss((ax - 0.032) ** 2 + (Y - 0.049) ** 2 * 6 + (Z - 0.09) ** 2, 0.008))              // under the brows
      c.lerp(dark, 0.14 * gauss((ax - 0.031) ** 2 + (Y - 0.017) ** 2 + (Z - 0.088) ** 2, 0.006))                 // under the eyes
      rough = THREE.MathUtils.lerp(rough, 0.42, gauss(X * X + (Z - 0.1) ** 2, 0.02) * sstep(-0.01, 0.0, Y))       // the T-zone
      if (beard !== 'clean') bd = inBeard(X, Y) * (beard === 'beard' ? 0.85 : 0.5)
    }
    if (kind === 'hand') {
      for (const nl of nails) { const d = Math.hypot(x - nl.at[0], y - nl.at[1], z - nl.at[2]); if (d < nl.r) { c.lerp(nail, 0.7); rough = 0.22 } }
    }
    // the warmth of joints and extremities
    if (kind !== 'head') { const kx = kind === 'hand' ? 0.1 : 0; c.lerp(red, kx) }
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b
    aux[i * 3] = rough; aux[i * 3 + 1] = blush; aux[i * 3 + 2] = bd
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aSkin', new THREE.BufferAttribute(aux, 3))
}

function addMorphs(g: THREE.BufferGeometry, hd: THREE.Vector3, f: number) {
  const P = g.attributes.position, v = new THREE.Vector3()
  g.morphAttributes.position = MORPHS.map((name) => {
    const d = new Float32Array(P.count * 3)
    for (let i = 0; i < P.count; i++) { morphAt(name, P.getX(i) - hd.x, P.getY(i) - hd.y, P.getZ(i) - hd.z, f, v); d[i * 3] = v.x; d[i * 3 + 1] = v.y; d[i * 3 + 2] = v.z }
    return new THREE.BufferAttribute(d, 3)
  })
  g.morphTargetsRelative = true
}
