// Organic bodies for Silent Maze's creatures, from the same signed-distance toolkit as the Red characters
// (character/real/sdf.ts): each rigid body part is a few soft primitives blended together (bones under thin skin, ribs,
// knuckles, eye sockets carved out), meshed by surface nets, and shaded with occlusion baked from the field itself, so
// creases, sockets and the gaps between ribs fall dark without any texture. The material adds wrinkled, mottled skin in the
// shader from object-space noise (no UVs needed) and a wet or glazed coat.
import * as THREE from 'three'
import { SdfNode, cone, ellipsoid, extract, rotT, type Prim, type V3 } from '../../character/real/sdf'

export type { V3 }
export const E = (c: V3, r: V3, k = 0.02, rot?: number[]) => ellipsoid('', c, r, k, rot)
/** carved out of what was there (sockets, hollows, the mouth) */
export const S = (c: V3, r: V3, k = 0.012, rot?: number[]) => ellipsoid('', c, r, k, rot, true)
export const C = (a: V3, b: V3, ra: number, rb: number, k = 0.02) => cone('', a, b, ra, rb, k)
export const R = rotT

export type Tint = (x: number, y: number, z: number) => [number, number, number] | null

/** mesh one part: its primitives blended (and `kids`, each blended on whole, untouched by the part's carving), occlusion from the field, colour times tint */
export function part(prims: Prim[], h: number, color: string, tint?: Tint, kids: Prim[][] = []): THREE.BufferGeometry {
  const node = new SdfNode(prims), lo: V3 = [1e3, 1e3, 1e3], hi: V3 = [-1e3, -1e3, -1e3]
  for (const k of kids) node.add(new SdfNode(k), 0.004) // blended on after the parent's carving (eyeballs in their sockets)
  for (const p of [...prims, ...kids.flat()]) { if (p.sub) continue; for (let a = 0; a < 3; a++) { const c = [p.sx, p.sy, p.sz][a]; lo[a] = Math.min(lo[a], c - p.sr - p.k); hi[a] = Math.max(hi[a], c + p.sr + p.k) } }
  for (let a = 0; a < 3; a++) { lo[a] -= 2 * h; hi[a] += 2 * h }
  const m = extract(node, lo, hi, h, true)
  node.prepareAll()
  const n = m.pos.length / 3, col = new Float32Array(n * 3), base = new THREE.Color(color)
  for (let i = 0; i < n; i++) {
    const x = m.pos[i * 3], y = m.pos[i * 3 + 1], z = m.pos[i * 3 + 2], nx = m.nrm[i * 3], ny = m.nrm[i * 3 + 1], nz = m.nrm[i * 3 + 2]
    // ambient occlusion from the distance field: how much room there is a little way out along the normal
    let ao = 0
    for (const d of [0.012, 0.035, 0.08]) ao += Math.max(0, Math.min(1, node.eval(x + nx * d, y + ny * d, z + nz * d) / d))
    ao = Math.pow(ao / 3, 1.4) * 0.85 + 0.15
    const t = tint?.(x, y, z) ?? [1, 1, 1]
    col[i * 3] = base.r * ao * t[0]; col[i * 3 + 1] = base.g * ao * t[1]; col[i * 3 + 2] = base.b * ao * t[2]
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(m.nrm, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.setIndex(new THREE.BufferAttribute(n > 65535 ? m.idx : new Uint16Array(m.idx), 1))
  g.computeBoundingSphere()
  return g
}

/**
 * Skin with life in it: object-space value noise mottles the colour, draws faint veins, varies the shine and bumps the
 * surface into fine wrinkles and pores (a bump map without a texture). `glaze` is for the porcelain one: crazing instead
 * of veins, a hard clear coat.
 */
export function fleshMat(o: { lite: boolean; key: string; rough: number; coat: number; bump: number; freq: number; mott: number; glaze?: boolean; color?: string }): THREE.Material {
  const P = { vertexColors: true, color: o.color ?? '#ffffff', roughness: o.rough, metalness: 0 }
  const m = o.lite ? new THREE.MeshStandardMaterial(P) : new THREE.MeshPhysicalMaterial({ ...P, clearcoat: o.coat, clearcoatRoughness: o.glaze ? 0.08 : 0.45, sheen: o.glaze ? 0 : 0.25, sheenRoughness: 0.6, sheenColor: new THREE.Color('#d8b8a8') })
  const U = { uBump: { value: o.bump }, uFreq: { value: o.freq }, uMott: { value: o.mott } }
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U)
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObjP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjP = position;')
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vObjP; uniform float uBump; uniform float uFreq; uniform float uMott;
float fhash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float fnoise(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(fhash(i), fhash(i + vec3(1, 0, 0)), f.x), mix(fhash(i + vec3(0, 1, 0)), fhash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(fhash(i + vec3(0, 0, 1)), fhash(i + vec3(1, 0, 1)), f.x), mix(fhash(i + vec3(0, 1, 1)), fhash(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
float ffbm(vec3 p) { return fnoise(p) * 0.5 + fnoise(p * 2.07) * 0.25 + fnoise(p * 4.31) * 0.125 + fnoise(p * 8.9) * 0.0625; }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float mott = ffbm(vObjP * uFreq * 0.18);
diffuseColor.rgb *= mix(1.0 - uMott, 1.0 + uMott * 0.4, mott);
float vein = abs(fnoise(vObjP * uFreq * ${o.glaze ? '0.9' : '0.45'}) - 0.5);
diffuseColor.rgb *= mix(${o.glaze ? '0.35' : '0.78'}, 1.0, smoothstep(0.0, ${o.glaze ? '0.012' : '0.035'}, vein));`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= mix(0.75, 1.2, mott);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{ float hh = ffbm(vObjP * uFreq); vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
  vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx); float det = dot(dpx, r1);
  vec3 grad = sign(det) * (dFdx(hh) * r1 + dFdy(hh) * r2) * uBump; normal = normalize(abs(det) * normal - grad); }`)
  }
  m.customProgramCacheKey = () => `flesh-${o.key}-${o.lite ? 1 : 0}`
  return m
}

/** eyes that throw the flashlight back (a retroreflection): dim embers in the dark, bright when the beam finds them */
export function eyeMat(color: string) { return new THREE.MeshBasicMaterial({ color, toneMapped: false }) }
