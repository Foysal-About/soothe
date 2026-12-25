// An NPC's body: a ProceduralHuman (the same rig, gait and expressions as Pip and Prom) dressed from the person's look,
// built at a lower tessellation, then baked so the whole person draws in three calls: every rigid part becomes a "bone"
// of one skinned mesh (its own transform drives its vertices), and the many per-part materials collapse into one shared
// vertex-coloured material for the body, one per eye colour and one for the blush. Materials are shared by everyone.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { ProceduralHuman } from '../../character/proc/ProceduralHuman'
import { PUPPY, Puppy } from '../../character/proc/Puppy'
import { PRESETS, variant, type CharacterConfig } from '../../character/proc/config'
import { setDetail } from '../../character/proc/shapes'
import { blushTex, irisTex } from '../../character/proc/materials'
import { TRAIT, type Person } from './people'

const hex = (c: THREE.Color) => '#' + c.getHexString()
/** a person's look as a character config, on the couple's presets (so proportions and faces stay in the same style) */
export function configFor(p: Person): CharacterConfig {
  const L = p.look, base = PRESETS[L.sex === 'f' ? 'cg' : 'cb'], k = L.height / base.body.height, e = TRAIT[p.trait].energy
  const hairC = new THREE.Color(L.hairColor), skin = new THREE.Color(L.skin)
  const blush = skin.clone().lerp(new THREE.Color('#f08c8c'), 0.55 - 0.25 * (1 - skin.getHSL({ h: 0, s: 0, l: 0 }).l))
  const rnd = (n: number) => { const v = Math.sin(p.id * 91.7 + n * 13.1) * 43758.5453; return v - Math.floor(v) }
  return variant(base, {
    id: `npc${p.id}`,
    body: { height: L.height, legLen: base.body.legLen * k, torsoLen: base.body.torsoLen * k, shoulder: base.body.shoulder * L.build ** 0.5, hip: base.body.hip * (L.sex === 'f' ? L.build ** 0.6 : L.build ** 0.3), limb: base.body.limb * (0.94 + 0.12 * L.build), build: base.body.build * L.build },
    head: { size: L.head, width: 0.95 + rnd(1) * 0.1, chin: base.head.chin + (rnd(2) - 0.5) * 0.06 },
    eyes: { size: base.eyes.size * (0.92 + rnd(3) * 0.14), gap: base.eyes.gap, y: base.eyes.y, iris: L.iris, lashes: L.sex === 'f' },
    brows: { color: hex(hairC.clone().multiplyScalar(L.age === 2 ? 0.85 : 0.7)), thick: L.sex === 'f' ? 0.75 + rnd(4) * 0.2 : 0.9 + rnd(4) * 0.3, y: base.brows.y },
    mouth: { color: hex(skin.clone().lerp(new THREE.Color('#c9606c'), 0.6)), width: base.mouth.width, y: base.mouth.y },
    skin: { tone: L.skin, blush: hex(blush) },
    hair: { style: L.hair, color: L.hairColor, tip: L.hairTip, length: 0.85 + rnd(5) * 0.3, fringe: L.fringe },
    top: { style: L.top, color: L.topColor, trim: L.trim, oversize: 1.06 + rnd(6) * 0.1, pocket: L.top === 'hoodie' },
    bottom: { style: L.bottom, color: L.bottomColor, length: L.bottomLen },
    shoes: { style: L.shoe, color: L.shoeColor, sole: L.shoe === 'boot' ? '#3a2a22' : '#efe6d3', accent: L.trim },
    accessories: L.acc,
    // how they move: lively people swing their arms and bounce, older people take it gently, shy ones keep their arms in
    motion: {
      arm: (L.age === 2 ? 0.75 : 0.85 + e * 0.35) * (p.trait === 'shy' ? 0.8 : 1), elbow: -3 - rnd(7) * 7, twist: L.sex === 'f' ? 1.1 + rnd(8) * 0.15 : 0.85 + rnd(8) * 0.15,
      list: L.sex === 'f' ? 1.05 + rnd(9) * 0.12 : 0.8 + rnd(9) * 0.12, step: L.sex === 'f' ? 0.062 + rnd(10) * 0.008 : 0.076 + rnd(10) * 0.01,
      lean: (L.age === 2 ? 3 : 0) + (p.trait === 'shy' ? 2 : 0) + (rnd(11) - 0.5) * 2, asym: (rnd(12) - 0.5) * 0.12, bounce: 0.85 + e * 0.35,
    },
  })
}

const BODY = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 })
const EYES = new Map<string, THREE.MeshStandardMaterial>(), BLUSH = new Map<string, THREE.MeshBasicMaterial>()
const eyeMat = (iris: string) => { let m = EYES.get(iris); if (!m) { const t = irisTex(iris); m = new THREE.MeshStandardMaterial({ map: t, emissive: '#ffffff', emissiveIntensity: 0.28, emissiveMap: t, roughness: 0.18 }); EYES.set(iris, m) } return m }
const blushMat = (c: string) => { let m = BLUSH.get(c); if (!m) { m = new THREE.MeshBasicMaterial({ color: c, map: blushTex(), transparent: true, opacity: 0.42, depthWrite: false }); BLUSH.set(c, m) } return m }
const EMPTY = new THREE.BufferGeometry()
/** a baked body: its skinned meshes, the per-frame bone copy, shadow switch and disposal */
export interface Baked { meshes: THREE.SkinnedMesh[]; sync(): void; shadows(on: boolean): void; dispose(): void }
export interface Body extends Baked { rig: ProceduralHuman }

/** build and bake a person (about 3 ms) */
export function buildBody(p: Person): Body { return bodyFrom(configFor(p)) }
/** build and bake a body from a character config (the shopkeeper uses it too) */
export function bodyFrom(cfg: CharacterConfig): Body {
  setDetail(0.5)
  let rig: ProceduralHuman
  try { rig = new ProceduralHuman(cfg) } finally { setDetail(1) }
  return { rig, ...bake(rig.root, cfg.eyes.iris, cfg.skin.blush, () => rig.dispose(), new THREE.Sphere(new THREE.Vector3(0, 0.85, 0), 1.35)) }
}

/** a dog for a dog walker: the puppy body (as Paapie's) in its own coat, a little bigger, baked the same way */
const COATS = [['#3a2a22', '#2a1d16', '#f1e6d6', '#2a1d16'], ['#f2e8d8', '#e0d2bc', '#ffffff', '#d8c4a8'], ['#a8743c', '#8a5a2e', '#f4e4c8', '#6e4a2e'], ['#6f6a66', '#4f4a46', '#e8e2da', '#3a3530']]
export function buildDog(seed: number): Baked & { pup: Puppy; group: THREE.Group } {
  const c = COATS[seed % COATS.length], pup = new Puppy({ ...PUPPY, coat: c[0], coatDeep: c[1], cream: c[2], ear: c[3], size: 0.82 + (seed % 3) * 0.08, fluff: 0.7 + (seed % 2) * 0.5 })
  const group = new THREE.Group(); group.add(pup.root)
  return { pup, group, ...bake(group, PUPPY.iris, PUPPY.blush, () => pup.dispose(), new THREE.Sphere(new THREE.Vector3(0, 0.25, 0), 0.6)) }
}

/** every rigid part of `root` becomes a bone of one skinned mesh per (shared) material; the parts stay as invisible transforms */
function bake(root: THREE.Object3D, iris: string, blushC: string, disposeRig: () => void, bounds: THREE.Sphere): Baked {
  root.updateMatrixWorld(true)
  const parts: THREE.Mesh[] = []
  root.traverse((o) => { if ((o as THREE.Mesh).isMesh) parts.push(o as THREE.Mesh) })
  const bones = parts.map(() => new THREE.Bone())
  const buckets = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; uv: boolean; color: boolean }>()
  const col = new THREE.Color(), emi = new THREE.Color()
  parts.forEach((m, i) => {
    const src = m.material as THREE.MeshStandardMaterial | THREE.MeshBasicMaterial
    let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()
    const isEye = !!(src as THREE.MeshStandardMaterial).map && !!(src as THREE.MeshStandardMaterial).emissiveMap, isBlush = (src as THREE.MeshBasicMaterial).transparent && !(src as THREE.MeshStandardMaterial).isMeshStandardMaterial
    const target = isEye ? eyeMat(iris) : isBlush ? blushMat(blushC) : BODY
    const n = g.attributes.position.count
    if (target === BODY) { // the material's colour (and a little of its glow) painted on the vertices
      col.copy(src.color); const e = (src as THREE.MeshStandardMaterial).emissive; if (e) col.add(emi.copy(e).multiplyScalar(0.8))
      const vc = src.vertexColors && g.attributes.color ? g.attributes.color : null, a = new Float32Array(n * 3)
      for (let v = 0; v < n; v++) { a[v * 3] = col.r * (vc ? vc.getX(v) : 1); a[v * 3 + 1] = col.g * (vc ? vc.getY(v) : 1); a[v * 3 + 2] = col.b * (vc ? vc.getZ(v) : 1) }
      g.setAttribute('color', new THREE.BufferAttribute(a, 3))
    }
    if (!g.attributes.normal) g.computeVertexNormals()
    const keep = target === BODY ? ['position', 'normal', 'color'] : ['position', 'normal', 'uv']
    for (const k of Object.keys(g.attributes)) if (!keep.includes(k)) g.deleteAttribute(k)
    if (target !== BODY && !g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2))
    g.morphAttributes = {}
    const si = new Uint8Array(n * 4), sw = new Uint8Array(n * 4) // bytes: a body has under 256 parts, and every weight is 1
    for (let v = 0; v < n; v++) { si[v * 4] = i; sw[v * 4] = 255 }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4, true))
    let b = buckets.get(target); if (!b) buckets.set(target, (b = { geos: [], uv: target !== BODY, color: target === BODY }))
    b.geos.push(g)
    // the original part stays as the bone (its transform is animated) but is never drawn, and lets go of its geometry
    m.layers.set(31); m.geometry = EMPTY; m.castShadow = false
  })
  disposeRig() // the rig's own materials were never drawn; its geometries were copied (the shared textures stay)
  const skel = new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4()))
  const meshes: THREE.SkinnedMesh[] = []
  for (const [mat, b] of buckets) {
    const geo = mergeGeometries(b.geos, false)!; b.geos.forEach((q) => q.dispose())
    const sm = new THREE.SkinnedMesh(geo, mat)
    sm.bind(skel, new THREE.Matrix4()) // parts are in their own local space: bone matrix = the part's world matrix
    sm.boundingSphere = bounds.clone()
    sm.castShadow = mat === BODY; sm.receiveShadow = mat === BODY
    root.add(sm); meshes.push(sm)
  }
  const zero = new THREE.Matrix4().makeScale(0, 0, 0)
  return {
    meshes,
    /** copy each part's world transform onto its bone (a hidden part, like the closed mouth while talking, collapses) */
    sync() { for (let i = 0; i < parts.length; i++) bones[i].matrixWorld.copy(parts[i].visible ? parts[i].matrixWorld : zero) },
    shadows(on: boolean) { meshes[0].castShadow = on && meshes[0].material === BODY },
    dispose() { meshes.forEach((m) => m.geometry.dispose()); skel.dispose() },
  }
}

/* ------------------------------------------------------------------ props in a hand ------------------------------------------------------------------ */

export type PropKind = 'phone' | 'book' | 'cup' | 'camera' | 'rod'
const PM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })
function painted(g: THREE.BufferGeometry, c: string) { const n = g.attributes.position.count, a = new Float32Array(n * 3), cc = new THREE.Color(c); for (let i = 0; i < n; i++) { a[i * 3] = cc.r; a[i * 3 + 1] = cc.g; a[i * 3 + 2] = cc.b } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g }
const PROP_GEO: Record<PropKind, () => THREE.BufferGeometry> = {
  phone: () => painted(new THREE.BoxGeometry(0.07, 0.14, 0.012).toNonIndexed(), '#2a2d33'),
  book: () => mergeGeometries([painted(new THREE.BoxGeometry(0.16, 0.22, 0.035).toNonIndexed(), '#8a4a3a'), painted(new THREE.BoxGeometry(0.15, 0.21, 0.037).translate(0.006, 0, 0).toNonIndexed(), '#f4ecdc')])!,
  cup: () => painted(new THREE.CylinderGeometry(0.035, 0.03, 0.09, 10).toNonIndexed(), '#f1e6d6'),
  camera: () => mergeGeometries([painted(new THREE.BoxGeometry(0.13, 0.08, 0.05).toNonIndexed(), '#2a2d33'), painted(new THREE.CylinderGeometry(0.028, 0.03, 0.05, 10).rotateX(Math.PI / 2).translate(0, 0, 0.045).toNonIndexed(), '#5a5d63')])!,
  rod: () => mergeGeometries([painted(new THREE.CylinderGeometry(0.006, 0.012, 2.3, 5).translate(0, 1.15, 0).toNonIndexed(), '#6a4a2e'), painted(new THREE.CylinderGeometry(0.02, 0.02, 0.05, 8).rotateZ(Math.PI / 2).translate(0, 0.25, 0).toNonIndexed(), '#9a9a9a')])!,
}
const geoCache = new Map<PropKind, THREE.BufferGeometry>()
/** a prop mesh in a hand's frame (the hand hangs down its -Y, the palm faces in) */
export function propMesh(kind: PropKind): THREE.Mesh {
  let g = geoCache.get(kind); if (!g) geoCache.set(kind, (g = PROP_GEO[kind]()))
  const m = new THREE.Mesh(g, PM); m.castShadow = kind === 'rod' || kind === 'book'
  if (kind === 'rod') { m.position.set(0, -0.06, 0.02); m.rotation.set(1.25, 0, 0) } // out of the fist, forward and up
  else if (kind === 'phone') { m.position.set(0, -0.09, 0.03); m.rotation.set(-0.6, 0, 0) }
  else if (kind === 'book') { m.position.set(-0.05, -0.1, 0.06); m.rotation.set(-1.0, 0.3, 0) }
  else if (kind === 'cup') { m.position.set(0, -0.08, 0.04) }
  else { m.position.set(-0.04, -0.09, 0.05); m.rotation.set(-0.3, 0, 0) }
  return m
}
