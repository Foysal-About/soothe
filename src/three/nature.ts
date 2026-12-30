import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { rng, fbm } from './noise'
import { CORE, deckAt, height, pathDist, roadDist, slope, waterLevel } from './terrain'
import { inKeepClear } from './landmarks'
import { weather } from './pbr'
import { NEAR_RING, lodBand, lodSwap, windify, type Quality, type Solid, type Spot, type Vegetation } from './vegetation'

// Real 3D plant models (Quaternius Stylized Nature MegaKit, CC0) placed at the same spots as the low-poly stand-ins.
// Near the player the models are drawn (instanced, wind in the vertex shader); far away the cheap stand-ins remain.

const DIR = `${import.meta.env.BASE_URL}models/nature/`
interface Part { geometry: THREE.BufferGeometry; material: THREE.Material; leaf: boolean }
export interface Variant { parts: Part[]; norm: number }
export type NatureAssets = Record<string, Variant>

const TARGET: Record<string, number> = { CommonTree: 8.2, Pine: 9.5, TwistedTree: 6.5, DeadTree: 6, Bush_Common: 1.1, Bush_Common_Flowers: 1.1, Rock_Medium: 1.1, Flower_3_Group: 0.55, Flower_4_Group: 0.6, Fern_1: 0.7, Mushroom_Common: 0.22 }
const FILES = ['CommonTree_1', 'CommonTree_2', 'CommonTree_3', 'CommonTree_4', 'Pine_1', 'Pine_2', 'Pine_3', 'TwistedTree_1', 'TwistedTree_2', 'DeadTree_1', 'Bush_Common', 'Bush_Common_Flowers', 'Rock_Medium_1', 'Rock_Medium_2', 'Rock_Medium_3', 'Flower_3_Group', 'Flower_4_Group', 'Fern_1', 'Mushroom_Common']

let cache: Promise<NatureAssets> | null = null
export function loadNature(): Promise<NatureAssets> {
  cache ??= (async () => {
    const loader = new GLTFLoader().setPath(DIR), out: NatureAssets = {}
    await Promise.all(FILES.map(async (f) => {
      const g = await loader.loadAsync(`${f}.gltf`); g.scene.updateMatrixWorld(true)
      const parts: Part[] = [], box = new THREE.Box3()
      g.scene.traverse((o) => {
        const m = o as THREE.Mesh; if (!m.isMesh) return
        const geo = m.geometry.clone().applyMatrix4(m.matrixWorld); geo.computeBoundingBox(); box.union(geo.boundingBox!)
        const src = m.material as THREE.MeshStandardMaterial, mat = src.clone(), leaf = /leaf|leaves|grass|flower/i.test(src.name)
        mat.metalness = 0; mat.roughness = 0.9
        if (/leaf|leaves/i.test(src.name)) mat.color.multiplyScalar(1.3) // the leaf sheets are dark; lift them to meadow brightness
        if (leaf) { mat.side = THREE.DoubleSide; mat.alphaTest = 0.45; mat.transparent = false; mat.depthWrite = true }
        parts.push({ geometry: geo, material: mat, leaf })
      })
      const h = Math.max(0.05, box.max.y - box.min.y), base = f.replace(/_\d+$/, '')
      out[f] = { parts, norm: (TARGET[base] ?? 1) / h }
      for (const p of parts) p.geometry.translate(0, -box.min.y, 0)
    }))
    // the bush shares the autumn-red twisted-tree leaf sheet; give it the green one the oaks use
    const green = out.CommonTree_1?.parts.find((p) => p.leaf)?.material as THREE.MeshStandardMaterial | undefined
    if (green?.map) for (const p of out.Bush_Common?.parts ?? []) if (p.leaf) (p.material as THREE.MeshStandardMaterial).map = green.map
    return out
  })()
  return cache
}

interface Layer { spots: Spot[]; variant: number[]; meshes: THREE.InstancedMesh[][]; leaf: boolean[][]; tint: THREE.Color[]; near: number; hideR: number; groups: Variant[]; scale: number; hide: boolean }

/** Build the near-ring model layers and hand back an update() the vegetation calls every frame. */
export function buildNature(veg: Vegetation, A: NatureAssets, q: Quality, mobile: boolean): { update(p: THREE.Vector3): void } {
  const R = rng(777), group = new THREE.Group(); veg.group.add(group)
  const NEAR = mobile ? 30 : NEAR_RING, fade = !!q.lodFade
  const white = new THREE.Color(1, 1, 1)
  const pick = (names: string[]) => names.map((n) => A[n]).filter(Boolean)
  const layers: Layer[] = []
  const mk = (spots: Spot[], variants: Variant[], near: number, windAmp: [number, number], topH: number, shadow: boolean, hide: boolean, scale = 1, vsel?: (s: Spot, i: number) => number, rock = false) => {
    if (!spots.length || !variants.length) return
    const variant = spots.map((s, i) => (vsel ? vsel(s, i) : Math.floor(R() * variants.length)) % variants.length)
    // desktop: the models dissolve out across a band and their stand-ins dissolve in (the CPU swap stays outside it: lodSwap)
    const band = fade ? lodBand(-1, near, hide) : undefined
    const meshes = variants.map((v, vi) => {
      const cap = variant.filter((x) => x === vi).length
      return v.parts.map((p) => {
        const mat = p.material.clone(); windify(mat, p.leaf ? windAmp[0] : windAmp[1], topH, band); if (band) mat.userData.lodOn.value = 1; if (rock) weather(mat, 1, mobile, true)
        const m = new THREE.InstancedMesh(p.geometry, mat, Math.max(1, cap)); m.count = 0; m.frustumCulled = false; m.castShadow = shadow; m.receiveShadow = true
        if (p.leaf) m.setColorAt(0, white) // per-plant leaf tints, filled in as plants enter the ring
        group.add(m); return m
      })
    })
    if (band && hide) for (const pr of spots[0].proxies) { const u = (pr.mesh.material as THREE.Material).userData.lodOn as THREE.IUniform<number> | undefined; if (u) u.value = 1 } // the stand-ins may start fading now
    // no two plants quite the same green: a little lighter or darker, warmer or cooler
    const tint = spots.map(() => { const v = 0.86 + R() * 0.24, h = (R() - 0.5) * 0.12; return new THREE.Color(v * (1 + h), v, v * (1 - h * 1.4)) })
    layers.push({ spots, variant, meshes, leaf: variants.map((v) => v.parts.map((p) => p.leaf)), tint, near: band ? lodSwap(near, hide).modelR : near, hideR: band && hide ? lodSwap(near, hide).hideR : near, groups: variants, scale, hide })
  }
  const kindSpots = (k: number) => veg.treeSpots.filter((s) => s.kind === k)
  mk(kindSpots(0), pick(['CommonTree_1', 'CommonTree_2', 'CommonTree_3', 'CommonTree_4']), NEAR, [0.35, 0.05], 7, true, true)
  mk(kindSpots(1), pick(['Pine_1', 'Pine_2', 'Pine_3']), NEAR, [0.18, 0.03], 8, true, true)
  mk(kindSpots(2), pick(['TwistedTree_1', 'TwistedTree_2']), NEAR, [0.3, 0.05], 6, true, true, 0.9)
  mk(veg.bushSpots, pick(['Bush_Common', 'Bush_Common_Flowers']), NEAR * 0.75, [0.12, 0.02], 1.1, false, true)
  mk(veg.rockSpots, pick(['Rock_Medium_1', 'Rock_Medium_2', 'Rock_Medium_3']), NEAR * 0.8, [0, 0], 1, true, true, 1, undefined, true)

  // ground cover that has no stand-in: ferns, mushrooms and flower tufts, scattered where trees and meadow meet
  const solids: Solid[] = veg.solids
  const scatter = (n: number, test: (x: number, z: number) => boolean): Spot[] => {
    const out: Spot[] = []
    for (let i = 0; i < n * 14 && out.length < n; i++) {
      const a = R() * Math.PI * 2, d = Math.sqrt(R()) * CORE, x = Math.cos(a) * d, z = Math.sin(a) * d
      if (inKeepClear(x, z) || pathDist(x, z) < 1.6 || roadDist(x, z) < 4 || deckAt(x, z) !== -Infinity || slope(x, z) > 0.5 || waterLevel(x, z) > height(x, z) - 0.2 && waterLevel(x, z) > -1e5) continue
      if (!test(x, z) || solids.some((s) => (s.x - x) ** 2 + (s.z - z) ** 2 < (s.r + 0.3) ** 2)) continue
      out.push({ x, y: height(x, z), z, sc: 0.7 + R() * 0.8, rot: R() * 6.28, kind: 0, proxies: [] })
    }
    return out
  }
  const forest = (x: number, z: number) => fbm(x * 0.012 + 5, z * 0.012 + 9, 3) > 0.42
  mk(scatter(Math.round(420 * q.trees), forest), pick(['Fern_1']), mobile ? 14 : 22, [0.1, 0.05], 0.7, false, false)
  mk(scatter(Math.round(110 * q.trees), forest), pick(['Mushroom_Common']), mobile ? 10 : 16, [0, 0], 1, false, false)
  mk(scatter(Math.round(380 * q.flowers), (x, z) => !forest(x, z) && fbm(x * 0.05 + 31, z * 0.05, 2) > 0.5), pick(['Flower_3_Group', 'Flower_4_Group']), mobile ? 16 : 26, [0.12, 0.05], 0.6, false, false)

  const m = new THREE.Matrix4(), q4 = new THREE.Quaternion(), p3 = new THREE.Vector3(), s3 = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), zero = new THREE.Matrix4().makeScale(0, 0, 0)
  const last = new THREE.Vector3(1e9, 0, 1e9)
  return {
    update(p) {
      if (p.distanceToSquared(last) < 4) return
      last.copy(p)
      for (const L of layers) {
        const counts = L.meshes.map(() => 0), n2 = L.near * L.near, h2 = L.hideR * L.hideR
        L.spots.forEach((s, i) => {
          const d2 = (s.x - p.x) ** 2 + (s.z - p.z) ** 2, near = d2 < n2, hidden = d2 < h2
          if (L.hide) for (const pr of s.proxies) {
            if (hidden && !pr.hidden) { pr.mesh.setMatrixAt(pr.i, zero); pr.mesh.instanceMatrix.needsUpdate = true; pr.hidden = true }
            else if (!hidden && pr.hidden) { pr.mesh.setMatrixAt(pr.i, pr.m); pr.mesh.instanceMatrix.needsUpdate = true; pr.hidden = false }
          }
          if (!near) return
          const vi = L.variant[i], v = L.groups[vi], k = v.norm * s.sc * L.scale
          q4.setFromAxisAngle(up, s.rot); p3.set(s.x, s.y - 0.05, s.z); s3.set(k, k, k)
          m.compose(p3, q4, s3)
          const c = counts[vi]++
          L.meshes[vi].forEach((mesh, pi) => { mesh.setMatrixAt(c, m); if (L.leaf[vi][pi]) mesh.setColorAt(c, L.tint[i]) })
        })
        L.meshes.forEach((ms, vi) => ms.forEach((mesh) => { mesh.count = counts[vi]; mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true }))
      }
    },
  }
}
