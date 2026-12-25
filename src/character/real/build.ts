import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { HER as HER_B, HIM as HIM_B, anatomy, bindPose, buildSkeleton, neckSeam, seamTilt, type Build, type RealSkeleton } from './anatomy'
import { MORPHS, RealFace, morphAt } from './face'
import { Fitted, Frames, band, bodice, cyl, outer, shirt, shoe, skirt, strap, tee, trousers, waistcoat, type Ctx, type Piece } from './garments'
import { buildHair, inBeard, underScalp, type Beard, type HairBuild, type HairStyle } from './hair'
import { CATALOG, HAIR_COLORS, encodeLook, type RedId, type RedLook } from './looks'
import { clothMat, plain, skinMat, type SkinMat } from './materials'
import { Clipped, extract, cull, type Extracted, type Field } from './sdf'
import { joints, skinned } from './skinning'
import { floral } from './textures'
import { roundBox } from '../proc/shapes'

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
export function buildRed(id: RedId, look: RedLook, q: number): RedBody {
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
  const outfit = C.outfit[look.outfit].id, shoes = C.shoes[look.shoes].id, acc = (k: string) => C.acc.some((a, i) => a.id === k && (look.acc >> i) & 1)
  const f = b.sex === 'f' ? 1 : 1.055

  // ---------------- clothes (decided first: skin they hide is not built)
  const T = b.torsoLen, pieces: Piece[] = [], mats = new Map<string, THREE.Material>()
  const M = (k: string, m: THREE.Material) => { mats.set(k, m); own.push(m); return m }
  let skirtSpec: { top: number; hem: number; flare: number; folds: number; depth: number; mat: string } | null = null
  const bands: { y: number; h: number; out: number; bone: string; bow: boolean; mat: string }[] = []
  if (b.sex === 'f') {
    const prints: Record<string, [string, string, string, string, string]> = {
      rose: ['#eeb2c0', '#fff4ef', '#d65478', '#7d9a68', '#b9466c'], cardigan: ['#eeb2c0', '#fff4ef', '#d65478', '#7d9a68', '#b9466c'], meadow: ['#f1d98c', '#fffaf0', '#e5865c', '#7c9a5c', '#c79232'],
    }
    if (outfit === 'blouse') {
      M('linen', clothMat('#f2ece0', 'plain', { rough: 0.9, sheen: 0.5 })); M('skirt', clothMat('#8d9c7c', 'plain', { side: THREE.DoubleSide, rough: 0.92 }))
      pieces.push(bodice(ctx, { neck: 'round', sleeve: 'puff', bottom: 0.06, ease: 0.0055, mat: 'linen' }))
      skirtSpec = { top: 0.1, hem: 0.13, flare: 0.17, folds: 15, depth: 0.009, mat: 'skirt' }
      M('belt', clothMat('#6a4128', 'leather')); bands.push({ y: b.legLen + 0.1, h: 0.022, out: 0.014, bone: 'mix', bow: false, mat: 'belt' })
    } else {
      const p = prints[outfit] ?? prints.rose, map = floral(p[0], p[1], p[2], p[3])
      M('print', clothMat('#ffffff', 'plain', { map, tile: 0.16, rough: 0.82, sheen: 0.55 })); M('printSkirt', clothMat('#ffffff', 'plain', { map, tile: 0.16, rough: 0.82, sheen: 0.55, side: THREE.DoubleSide }))
      pieces.push(bodice(ctx, { neck: 'square', sleeve: outfit === 'cardigan' ? 'short' : 'puff', bottom: 0.08, ease: 0.0048, mat: 'print' }))
      skirtSpec = { top: 0.12, hem: b.legLen - b.L1 - 0.13, flare: 0.3, folds: 13, depth: 0.011, mat: 'printSkirt' }
      M('ribbon', clothMat(p[4], 'plain', { rough: 0.38, sheen: 0.9 })); bands.push({ y: b.legLen + 0.126, h: 0.028, out: 0.008, bone: 'mix', bow: true, mat: 'ribbon' })
      if (outfit === 'cardigan') { M('knit', clothMat('#efe5d3', 'knit', { rough: 0.96, sheen: 0.7, bump: 0.0016 })); pieces.push(outer(ctx, 'knit', { hem: 0.105, ease: 0.013, gap: 0.04, neck: 'vee', arm: 0.003 })) }
    }
  } else {
    const rolled = outfit === 'frontier' || outfit === 'braces', tees = outfit === 'tee'
    if (tees) { M('shirt', clothMat('#ece9e3', 'plain', { rough: 0.93, sheen: 0.3, bump: 0 })); pieces.push(tee(ctx, 'shirt')) } else {
    M('shirt', clothMat(outfit === 'jacket' ? '#dcd6c8' : '#e8e1d2', 'plain', { rough: 0.9, sheen: 0.45 })); pieces.push(shirt(ctx, 'shirt', rolled)) }
    const toAnkle = b.legLen - b.L1 - 0.075 - (shoes === 'tall' ? 0.2 : 0.012)
    M('trousers', clothMat(tees ? '#4f6a8f' : outfit === 'braces' ? '#4b4339' : '#3a3936', 'twill', { rough: tees ? 0.86 : 0.9, sheen: 0.4, weaveTile: tees ? 0.008 : 0.012 })); pieces.push(trousers(ctx, 'trousers', toAnkle, tees))
    if (outfit === 'frontier') { M('vest', clothMat('#5b4130', 'twill', { rough: 0.85, sheen: 0.5, weaveTile: 0.01 })); pieces.push(waistcoat(ctx, 'vest')) }
    if (outfit === 'jacket') { M('jacket', clothMat('#86704f', 'plain', { rough: 0.95, sheen: 0.35, weaveTile: 0.008, bump: 0.0006 })); pieces.push(outer(ctx, 'jacket', { hem: -0.13, ease: 0.021, gap: 0.05, neck: 'open' })) }
    if (outfit !== 'braces') { M('belt', clothMat(tees ? '#6b4428' : '#3e2618', 'leather')); bands.push({ y: b.legLen + 0.085, h: 0.036, out: 0.016, bone: 'pelvis', bow: false, mat: 'belt' }) }
    else { // braces: an X at the back, straight down the front, over a plain waistband
      M('band', clothMat('#4b4339', 'twill', { rough: 0.9, weaveTile: 0.012 })); bands.push({ y: b.legLen + 0.09, h: 0.042, out: 0.012, bone: 'pelvis', bow: false, mat: 'band' })
      M('braces', clothMat('#2e2520', 'leather', { rough: 0.6 }))
      for (const s of [-1, 1]) pieces.push(strap(ctx, 'braces', { front: [s * -0.06, s * 0.075], back: [s * 0.42, s * 0.012], w: 0.026, ease: 0.0095, y0: 0.06, y1: T + 0.06 }))
    }
    if (acc('satchel')) { M('strap', clothMat('#6b4528', 'leather')); pieces.push(strap(ctx, 'strap', { front: [0.5, -0.0065], back: [0.5, -0.0065], w: 0.032, ease: 0.016, y0: -0.12, y1: T + 0.08 })) }
  }
  const soleCol = new THREE.Color(shoes === 'sneakers' ? '#dedad2' : shoes === 'flats' ? '#3a2a22' : '#2a1d15')
  const shoeCol = new THREE.Color(b.sex === 'f' ? (shoes === 'flats' ? '#7a2f3c' : '#6b4a33') : shoes === 'sneakers' ? '#f1efea' : shoes === 'brogues' ? '#5a3320' : '#4a2e1c')
  M('shoe', clothMat('#ffffff', 'leather', { rough: 0.45 })); (mats.get('shoe') as THREE.MeshPhysicalMaterial).vertexColors = true
  for (const s of [-1, 1]) pieces.push(shoe(ctx, s, shoes as 'flats', soleCol))
  const sk2 = skirtSpec ? skirt(ctx, skirtSpec) : null
  const key = `${id}:${encodeLook(look)}:${q}:`
  mark('setup+skirt', 0)

  // ---------------- skin: body (coarse), head (fine), hands (fine), with what clothes hide cut away
  const seam = neckSeam(b), hd = sk.byName.get('Head')!.getWorldPosition(new THREE.Vector3())
  const handZone = [-1, 1].map((s) => { const sd = s < 0 ? 'l' : 'r'; return cyl(F.p(`lowerarm_${sd}`, 0, -b.FA + 0.004, 0), F.p(`hand_${sd}`, 0, -0.26, 0), 0.085) })
  const handZoneX = [-1, 1].map((s) => { const sd = s < 0 ? 'l' : 'r'; return cyl(F.p(`lowerarm_${sd}`, 0, -b.FA + 0.024, 0), F.p(`hand_${sd}`, 0, -0.26, 0), 0.085) })
  const hides = (x: number, y: number, z: number) => pieces.some((p) => p.field.covers(x, y, z)) || (sk2?.covers(x, y, z) ?? false)
  const tilt = (z: number) => seamTilt * Math.max(0, z - hd.z)
  const bodyF = new Clipped(an.root, [(_x, y, z) => y - (seam + 0.012 - tilt(z)), (x, y, z) => -handZone[0](x, y, z), (x, y, z) => -handZone[1](x, y, z)])
  const top = b.legLen + 0.02 + T + b.neckLen + 0.2
  const patches: { ex: Extracted; kind: 'body' | 'head' | 'hand' }[] = []
  patches.push({ kind: 'body', ex: memo(key + 'body', () => cull(extract(bodyF, [-0.75, 0.0, -0.3], [0.75, seam + 0.03, 0.3], res.body), hides)) })
  const style = C.hair[look.hair].id as HairStyle, cran = { c: new THREE.Vector3(0, 0.058 * f, -0.006 * f), r: new THREE.Vector3(0.074 * f, 0.088 * f, 0.097 * f) }
  const underHair = (x: number, y: number, z: number) => style !== 'buzz' && underScalp(x - hd.x, y - hd.y, z - hd.z, cran, b.sex === 'm')
  patches.push({ kind: 'head', ex: memo(key + 'head', () => cull(extract(new Clipped(an.root, [(_x, y, z) => (seam - 0.012 - tilt(z)) - y]), [hd.x - 0.13, seam - 0.08, hd.z - 0.15], [hd.x + 0.13, top, hd.z + 0.17], res.head), underHair)) })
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
    const ex = memo(key + 'cloth' + pi, () => { let ex = extract(p.field as Field, p.lo ?? [-0.8, 0, -0.34], p.hi ?? [0.8, b.legLen + T + 0.12, 0.34], p.h ?? res.cloth, false)
    if (outer.length || (sk2 && (p.layer ?? 0) <= 1)) ex = cull(ex, (x, y, z) => outer.some((o) => o.field.covers(x, y, z, 0.012)) || ((p.layer ?? 0) <= 1 && !!sk2?.covers(x, y, z)))
    return ex })
    if (ex.idx.length === 0) return
    const g = skinned(ex, sk, skel, js, mats.get(p.mat)!, (g) => {
      if (!p.shade) return
      const P = g.attributes.position, c = new Float32Array(P.count * 3)
      for (let i = 0; i < P.count; i++) { const k = p.shade(P.getX(i), P.getY(i), P.getZ(i)) ?? shoeCol; c[i * 3] = k.r; c[i * 3 + 1] = k.g; c[i * 3 + 2] = k.b }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3))
    })
    meshes.push(g); tris += ex.idx.length / 3; mark('cloth-' + p.mat, ex.idx.length / 3)
  })
  if (sk2 && skirtSpec) {
    const sm = mats.get(skirtSpec.mat) as THREE.MeshPhysicalMaterial; swayable(sm); sway.push(sm)
    const m = new THREE.SkinnedMesh(sk2.geo, sm); m.bind(skel, new THREE.Matrix4()); m.castShadow = true; m.receiveShadow = true; meshes.push(m); tris += sk2.geo.index!.count / 3
  }
  for (const bd of bands) {
    const { parts } = band(ctx, bd.y, bd.h, bd.out, bd.bone, bd.bow)
    const g = mergeGeometries(parts.map((p) => { const q = p.index ? p.toNonIndexed() : p; q.deleteAttribute('uv'); return q }))!
    rigidWeights(g, sk, bd.bone === 'mix' ? [['pelvis', 0.5], ['spine_03', 0.5]] : [[bd.bone, 1]])
    const m = new THREE.SkinnedMesh(g, mats.get(bd.mat)!); m.bind(skel, new THREE.Matrix4()); m.castShadow = true; m.receiveShadow = true; meshes.push(m); tris += g.attributes.position.count / 3
    if (bd.mat === 'belt') { const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.05, bd.h + 0.008, 0.006), M('brass', plain('#b99556', 0.3, { metalness: 0.9 }))); onSurface(buckle, an.root, sk, 'pelvis', 0, bd.y, bd.out + 0.004); meshes.push(buckle) }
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
  accessories(id, look, acc, sk, an.root, b, f, own)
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

/** put a rigid part on a bone, at the body surface in front of a point (marching in from the front), pushed out by `out` */
function onSurface(o: THREE.Object3D, body: Field, sk: RealSkeleton, bone: string, x: number, y: number, out: number, dir: 'front' | 'side' = 'front') {
  body.prepare(x, y, 0, 0.3)
  let z = 0.3; while (z > -0.2 && body.eval(dir === 'front' ? x : z, y, dir === 'front' ? z : 0) > 0) z -= 0.002
  const w = dir === 'front' ? new THREE.Vector3(x, y, z + out) : new THREE.Vector3(z + out, y, 0)
  const B = sk.byName.get(bone)!; B.updateMatrixWorld(true); o.position.copy(B.worldToLocal(w)); B.add(o)
  o.castShadow = true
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

function accessories(id: RedId, look: RedLook, has: (k: string) => boolean, sk: RealSkeleton, body: Field, b: Build, f: number, own: THREE.Material[]) {
  const T = b.torsoLen, M = <T2 extends THREE.Material>(m: T2) => (own.push(m), m)
  const gold = M(plain('#d4b06a', 0.25, { metalness: 1 })), add = (bone: string, o: THREE.Object3D) => { sk.byName.get(bone)!.add(o); o.castShadow = true; return o }
  if (has('earrings')) { const pearl = M(plain('#f6efe6', 0.15, { clearcoat: 1, sheen: 1, sheenColor: new THREE.Color('#ffd8e8') })); for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.0038, 14, 10), pearl); e.position.set(s * 0.0738 * f, -0.0175 * f, -0.0065 * f); add('Head', e) } }
  if (has('necklace')) {
    const chain = new THREE.Mesh(new THREE.TorusGeometry(0.056, 0.0008, 5, 48), gold); chain.rotation.x = Math.PI / 2 + 0.6
    chain.position.set(0, T - 0.004, 0.012); add('spine_03', chain)
    const locket = new THREE.Mesh(new THREE.SphereGeometry(0.009, 16, 12), gold); locket.scale.set(1, 1.2, 0.45); onSurface(locket, body, sk, 'spine_03', 0, b.legLen + 0.02 + T - 0.1, 0.007)
  }
  if (has('bracelet')) { const br = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.0022, 6, 28), gold); br.rotation.x = Math.PI / 2; br.position.set(0, -b.FA + 0.025, 0); br.scale.set(0.72, 1, 1); add('lowerarm_l', br) }
  if (has('watch')) {
    const strap = M(plain('#3a2416', 0.6)), w = new THREE.Group()
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.029, 0.0042, 6, 28), strap); band.rotation.x = Math.PI / 2; band.scale.set(0.74, 1, 1.6); w.add(band)
    const face = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.006, 24), gold); face.rotation.z = Math.PI / 2; face.position.x = -0.022; w.add(face)
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.0062, 24), M(plain('#f2ead8', 0.3))); glass.rotation.z = Math.PI / 2; glass.position.x = -0.0222; w.add(glass)
    w.position.set(0, -b.FA + 0.03, 0); add('lowerarm_l', w)
  }
  if (has('hat')) { // a soft felt hat: pinched oval crown, a brim that turns up at the sides, a ribbon band
    const felt = M(clothMat('#4b3b2d', 'plain', { rough: 0.95, sheen: 0.7, weaveTile: 0.006, bump: 0.0005, side: THREE.DoubleSide })), ribbon = M(plain('#211a15', 0.5))
    const hat = new THREE.Group()
    const crown = new THREE.LatheGeometry([[0.094, -0.004], [0.095, 0.03], [0.09, 0.07], [0.078, 0.098], [0.045, 0.106], [0.012, 0.094], [0, 0.092]].map(([x, y]) => new THREE.Vector2(x, y)), 40)
    const cp = crown.attributes.position
    for (let i = 0; i < cp.count; i++) { const x = cp.getX(i), y = cp.getY(i), z = cp.getZ(i), a = Math.atan2(x, z); cp.setZ(i, z * 1.17); cp.setY(i, y - Math.max(0, y - 0.07) * 0.5 * Math.exp(-((Math.abs(a) - 0.5) ** 2) / 0.05) * (z > 0 ? 1 : 0)) } // front pinch
    crown.computeVertexNormals(); hat.add(new THREE.Mesh(crown, felt))
    const N = 48, R0 = 0.092, R1 = 0.165, P: number[] = [], I: number[] = []
    for (let i = 0; i <= N; i++) for (let j = 0; j <= 4; j++) { const a = (i / N) * Math.PI * 2, r = R0 + (R1 - R0) * j / 4, k = j / 4; P.push(Math.sin(a) * r, 0.004 + k * k * (0.004 + 0.028 * Math.abs(Math.sin(a)) ** 3) - k * 0.006 * Math.max(0, Math.cos(a)), Math.cos(a) * r * 1.12); if (i < N && j < 4) { const A = i * 5 + j, B = A + 5; I.push(A, B, A + 1, B, B + 1, A + 1) } }
    const brim = new THREE.BufferGeometry(); brim.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); brim.setIndex(I); brim.computeVertexNormals(); hat.add(new THREE.Mesh(brim, felt))
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.0955, 0.0962, 0.02, 40, 1, true), ribbon); band.scale.z = 1.17; band.position.y = 0.012; hat.add(band)
    hat.position.set(0, 0.112 * f, -0.008 * f); hat.rotation.x = -0.1; hat.scale.setScalar(f)
    hat.traverse((o) => { o.castShadow = true }); add('Head', hat)
  }
  if (has('satchel')) {
    const lea = M(clothMat('#6b4528', 'leather'))
    const bag = new THREE.Mesh(roundBox(0.055, 0.18, 0.22, 0.02, 4), lea); bag.position.set(-0.185, -0.06, 0.01); bag.rotation.z = 0.08; add('pelvis', bag)
    const flap = new THREE.Mesh(roundBox(0.062, 0.07, 0.226, 0.012, 3), lea); flap.position.set(-0.188, 0.005, 0.01); flap.rotation.z = 0.08; add('pelvis', flap)
  }
  void id; void look
}
