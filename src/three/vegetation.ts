import { inKeepClear, inKeepClearAll, noGrass } from './landmarks'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { fbm, mix, rng, smoothstep } from './noise'
import { SUN_DIR } from './sky'
import { HILLS, CORE, WORLD, edgeR, anyPathDist, deckAt, fieldK, forestK, height, pathDist, roadDist, slope, waterDepth, waterLevel, LAKES } from './terrain'
import { POND, FIELDS, ROADS } from './terrain'
import { GROUND_GLSL, PBR } from './pbr'

export interface Solid { x: number; z: number; r: number }
/** a camera layer for fine detail (grass) the main view draws and the water's reflection pass skips */
export const LAYER_DETAIL = 1
/** plant density for this device; `lodFade` (desktop): near models and far stand-ins cross-fade instead of popping */
export interface Quality { grass: number; trees: number; flowers: number; grassFar: number; lodFade?: boolean }
/** radius (m) of the ring where the real plant models replace the low-poly stand-ins on desktop (phones: 30, no fade) */
export const NEAR_RING = 46
/** a dithered cross-fade band: `dir` 1 for a far stand-in (shown beyond the band), -1 for a near model (shown inside it) */
export interface LodBand { dir: 1 | -1; f0: number; f1: number }
/** the band a layer with swap radius `near` uses; stand-ins with a near model swap earlier so the CPU swap stays outside it */
export const lodBand = (dir: 1 | -1, near: number, swap = true): LodBand => (swap ? { dir, f0: near - 8, f1: near - 4 } : { dir, f0: near - 5, f1: near - 1 }) // narrow: without temporal AA a dissolving plant reads as stipple
/** the CPU side of a fading layer: models are placed within `modelR` and stand-ins hidden within `hideR`, both 2.5 m outside the
 *  band, because the shader measures from the player now and the ring was rebuilt from where the player was up to 2 m ago */
export const lodSwap = (near: number, swap = true) => { const b = lodBand(-1, near, swap); return { modelR: b.f1 + 2.5, hideR: b.f0 - 2.5 } }

/** shared wind state: every plant reads the same clock and gust, but phases by its own position */
export const windU = {
  uTime: { value: 0 },
  uWind: { value: 0.6 },
  uPlayer: { value: new THREE.Vector3(1e5, 0, 1e5) },
  uCam: { value: new THREE.Vector3() },
  uFar: { value: 70 },
  uPicnic: { value: new THREE.Vector3(1e5, 1e5, 0) }, // x, z of the picnic blanket and 1 while it is laid: grass lies flat under it
  uSeason: { value: new THREE.Vector4(0, 0, 0, 0) }, // eased weights: x autumn, y winter (snow), z spring; all 0 is summer (Seasons in game.ts)
}

/** give a destination's own material the season (ground: the floor's gentler gold and fuller snow) */
export function seasonal<T extends THREE.Material>(m: T, ground = false): T {
  m.onBeforeCompile = ground ? (s) => seasonize(s, true) : (s) => seasonize(s)
  m.customProgramCacheKey = () => (ground ? 'season-ground' : 'season-plant')
  return m
}

/** Season tint for lit materials: greens turn gold, orange and red in autumn, pale in winter with snow on every upward face,
 *  fresher in spring. Browns, flowers and stone are left alone (only green-dominant colours change). `vSeasonH` varies the autumn hue per plant. */
export function seasonize(s: { vertexShader: string; fragmentShader: string; uniforms: Record<string, THREE.IUniform> }, ground = false) {
  s.uniforms.uSeason = windU.uSeason
  if (!s.vertexShader.includes('varying float vSeasonH')) {
    s.vertexShader = 'varying float vSeasonH;\n' + s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      { vec4 sw = modelMatrix * vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        sw = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      #endif
        vSeasonH = fract(sin(dot(floor(sw.xz * ${ground ? '0.08' : '1.0'}), vec2(12.9898, 78.233))) * 43758.5453); }`)
  }
  s.fragmentShader = 'uniform vec4 uSeason;\nvarying float vSeasonH;\n' + s.fragmentShader
    .replace('#include <color_fragment>', `#include <color_fragment>
      if (uSeason.x + uSeason.y + uSeason.z > 0.001) {
        float gk = clamp((diffuseColor.g - max(diffuseColor.r, diffuseColor.b)) * 7.0, 0.0, 1.0);
        float lum = dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15));
        vec3 fall = ${ground ? 'mix(vec3(1.15, 0.92, 0.42), vec3(1.05, 0.72, 0.32), vSeasonH)' : 'vSeasonH < 0.42 ? vec3(1.4, 1.0, 0.24) : vSeasonH < 0.8 ? vec3(1.5, 0.62, 0.16) : vec3(1.3, 0.3, 0.15)'};
        diffuseColor.rgb = mix(diffuseColor.rgb, fall * lum * 1.45, gk * uSeason.x);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum) * vec3(0.86, 0.95, 0.92), gk * uSeason.y * 0.55);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.04, 1.14, 0.82), gk * uSeason.z);
      }`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      if (uSeason.y > 0.001) {
        float up = dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.95, 1.0), smoothstep(${ground ? '0.55, 0.9' : '0.15, 0.7'}, up) * uSeason.y * ${ground ? '0.9' : '0.8'});
      }`)
}

/** the prevailing wind (x, z): gusts roll across the land along it, trees lean and grass bows with it */
export const WIND_DIR = new THREE.Vector2(0.894, 0.447)

/**
 * Wind in the vertex shader: each plant leans downwind as gusts roll across the land (the same travelling waves as the grass),
 * sways about that lean on its own phase, and its leaves shiver. With `lod`, the instance also dissolves in or out across a
 * distance band from the player (screen-door dither), so the near models and the far stand-ins cross-fade instead of popping.
 */
export function windify<T extends THREE.Material>(m: T, amp: number, top: number, lod?: LodBand): T {
  const on = lod ? (m.userData.lodOn ??= { value: 0 }) as THREE.IUniform<number> : null // 1 once the near models exist for this stand-in
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTime: windU.uTime, uWind: windU.uWind })
    if (lod) Object.assign(s.uniforms, { uPlayer: windU.uPlayer, uLodOn: on })
    s.vertexShader = 'uniform float uTime;\nuniform float uWind;\n' + (lod ? 'uniform vec3 uPlayer;\nuniform float uLodOn;\nvarying float vLod;\n' : '') + s.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      mat3 wm = mat3( modelMatrix );
      #ifdef USE_INSTANCING
        vec2 ip = vec2(instanceMatrix[3].x, instanceMatrix[3].z);
        wm = wm * mat3( instanceMatrix );
      #else
        vec2 ip = vec2(0.0);
      #endif
      vec2 wd = vec2(${WIND_DIR.x.toFixed(3)}, ${WIND_DIR.y.toFixed(3)});
      vec3 wo = transpose( wm ) * vec3( wd.x, 0.0, wd.y ); wo.y = 0.0; wo /= max( length( wo ), 1e-4 ); // downwind in the plant's own frame
      float hgt = clamp(position.y / ${top.toFixed(2)}, 0.0, 1.0);
      float ph = ip.x * 0.37 + ip.y * 0.23;
      float gust = 0.55 + 0.45 * sin(uTime * 0.35 + ip.x * 0.02 + ip.y * 0.015);
      float wave = 0.5 + 0.5 * sin(dot(ip, wd) * 0.045 - uTime * 1.25);
      float gk = uWind * gust * (0.6 + 0.8 * wave * wave);
      float sw = sin(uTime * (1.0 + 0.5 * sin(ip.x * 0.05 + 1.0)) + ph);
      float h2 = ${amp.toFixed(3)} * hgt * hgt;
      float lean = 0.45 * gk * h2, sway = sw * h2 * (0.35 + gk);
      transformed += wo * (lean + sway) + vec3(-wo.z, 0.0, wo.x) * sway * 0.35 * cos(ph);
      transformed += normal * sin(uTime * 7.3 + dot(position, vec3(5.1, 3.7, 4.3)) + ph * 3.0) * h2 * 0.05 * (0.3 + gk); // leaf shiver
      ${lod ? `#ifdef USE_INSTANCING
        vLod = mix(1.0, smoothstep(${lod.f0.toFixed(1)}, ${lod.f1.toFixed(1)}, distance(ip, uPlayer.xz)), uLodOn);
      #else
        vLod = 1.0;
      #endif` : ''}
    `)
    if (lod) s.fragmentShader = 'varying float vLod;\n' + s.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      { float lodN = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); if (${lod.dir > 0 ? 'lodN >= vLod' : 'lodN < vLod'}) discard; }`)
    seasonize(s)
  }
  m.customProgramCacheKey = () => `wind:${amp.toFixed(3)}:${top.toFixed(2)}${lod ? `:${lod.dir}:${lod.f0}:${lod.f1}` : ''}` // the default key is the callback's source, the same for every amp and top
  return m
}

const col = (h: string) => new THREE.Color(h)
function paint(g: THREE.BufferGeometry, fn: (y: number, x: number, z: number) => THREE.Color) {
  const p = g.attributes.position, c = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) { const k = fn(p.getY(i), p.getX(i), p.getZ(i)); c[i * 3] = k.r; c[i * 3 + 1] = k.g; c[i * 3 + 2] = k.b }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3))
  return g
}
/** knock sphere vertices around so canopies look like foliage, not geometry */
function jitter(g: THREE.BufferGeometry, amt: number, seed: number) {
  const r = rng(seed), p = g.attributes.position, seen = new Map<string, THREE.Vector3>()
  for (let i = 0; i < p.count; i++) {
    const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`
    let d = seen.get(k)
    if (!d) { d = new THREE.Vector3((r() - 0.5) * amt, (r() - 0.5) * amt, (r() - 0.5) * amt); seen.set(k, d) }
    p.setXYZ(i, p.getX(i) + d.x, p.getY(i) + d.y, p.getZ(i) + d.z)
  }
  g.computeVertexNormals()
  return g
}
const blob = (r: number, x: number, y: number, z: number, sy = 0.85, seed = 1) => {
  const g = jitter(new THREE.IcosahedronGeometry(r, 1), r * 0.28, seed)
  g.scale(1, sy, 1); g.translate(x, y, z)
  return g
}

/** a plant the near-ring model layer can replace; `proxies` are the cheap low-poly instances standing in for it far away */
export interface Spot { x: number; y: number; z: number; sc: number; rot: number; kind: number; proxies: { mesh: THREE.InstancedMesh; i: number; m: THREE.Matrix4; hidden: boolean }[] }

/**
 * Split a world-wide InstancedMesh into one mesh per grid cell, so cells off screen (or outside the shadow camera) are
 * culled. Returns where each original instance went, for the near-ring proxies that hide them.
 */
const CELL = 64
export function chunk(src: THREE.InstancedMesh, group: THREE.Group) {
  const cells = new Map<string, number[]>(), m = new THREE.Matrix4(), c = new THREE.Color()
  for (let i = 0; i < src.count; i++) {
    src.getMatrixAt(i, m)
    const k = `${Math.floor(m.elements[12] / CELL)},${Math.floor(m.elements[14] / CELL)}`
    let l = cells.get(k); if (!l) cells.set(k, l = []); l.push(i)
  }
  const at: { mesh: THREE.InstancedMesh; i: number }[] = []
  for (const ids of cells.values()) {
    const o = new THREE.InstancedMesh(src.geometry, src.material, ids.length)
    ids.forEach((id, j) => {
      src.getMatrixAt(id, m); o.setMatrixAt(j, m)
      if (src.instanceColor) { src.getColorAt(id, c); o.setColorAt(j, c) }
      at[id] = { mesh: o, i: j }
    })
    o.castShadow = src.castShadow; o.receiveShadow = src.receiveShadow
    o.computeBoundingSphere(); group.add(o)
  }
  src.dispose()
  return at
}
/** chunk `src` and point the spots' proxies at the instance's new home */
export function chunkSpots(src: THREE.InstancedMesh, group: THREE.Group, spots: Spot[]) {
  const at = chunk(src, group)
  for (const s of spots) for (const p of s.proxies) if (p.mesh === src) { const a = at[p.i]; p.mesh = a.mesh; p.i = a.i }
}

export interface Vegetation {
  treeSpots: Spot[]; bushSpots: Spot[]; rockSpots: Spot[]
  /** the stand-in rocks' materials (the game weathers them) */
  rockMats: THREE.Material[]
  nature: { update(p: THREE.Vector3): void } | null
  group: THREE.Group
  solids: Solid[]
  bigTrees: Solid[]
  canopies: { x: number; y: number; z: number; r: number }[] // rough foliage spheres, for the camera to stay out of
  flowerSpots: THREE.Vector3[]
  grassTint: THREE.Vector3 // multiplies the (unlit) grass colour; the atmosphere dims it at night
  update(player: THREE.Vector3, cam: THREE.Vector3): void
}

export function buildVegetation(q: Quality): Vegetation {
  const group = new THREE.Group()
  const treeSpots: Spot[] = [], bushSpots: Spot[] = [], rockSpots: Spot[] = []
  const solids: Solid[] = [], bigTrees: Solid[] = [], canopies: { x: number; y: number; z: number; r: number }[] = [], rockMats: THREE.Material[] = []
  const R = rng(1234)
  const lambert = (o: THREE.MeshLambertMaterialParameters = {}) => new THREE.MeshLambertMaterial(o)
  const place = (n: number, test: (x: number, z: number) => boolean, tries = 12) => {
    const out: { x: number; z: number; y: number }[] = []
    for (let i = 0; i < n * tries && out.length < n; i++) {
      const a = R() * Math.PI * 2, d = Math.sqrt(R()) * CORE * 1.02, x = Math.cos(a) * d, z = Math.sin(a) * d
      if (!inKeepClear(x, z) && test(x, z)) out.push({ x, z, y: height(x, z) })
    }
    return out
  }
  const nearWater = (x: number, z: number, m: number) => waterLevel(x, z) > -1e5 && waterDepth(x, z) + 1 > 0 && height(x, z) < waterLevel(x, z) + m
  const free = (x: number, z: number) => pathDist(x, z) > 2.4 && !nearWater(x, z, 0.7) && slope(x, z) < 0.5 && Math.hypot(x, z) > 5

  /* ------------ trees: three silhouettes, instanced ------------ */
  const oakCanopy = mergeGeometries([blob(1.5, 0, 3.7, 0, 0.8, 1), blob(1.15, 1.2, 3.2, 0.3, 0.85, 2), blob(1.2, -1.1, 3.1, -0.4, 0.85, 3), blob(1.0, 0.2, 4.5, 0.6, 0.85, 4), blob(0.9, -0.3, 3.4, 1.3, 0.85, 5)])!
  paint(oakCanopy, (y) => col('#3f8a3c').lerp(col('#a6cf4e'), smoothstep(2.4, 5.3, y)))
  const pineCanopy = mergeGeometries([0, 1, 2, 3].map((i) => { const g = new THREE.ConeGeometry(1.5 - i * 0.28, 1.9, 7, 1); g.translate(0, 2.2 + i * 1.05, 0); return jitter(g, 0.18, 9 + i) }))!
  paint(pineCanopy, (y) => col('#2d6a45').lerp(col('#5da35a'), smoothstep(2, 6, y)))
  const birchCanopy = mergeGeometries([blob(0.9, 0, 3.8, 0, 1.1, 6), blob(0.7, 0.6, 3.1, 0.3, 1, 7), blob(0.7, -0.5, 4.5, -0.2, 1, 8)])!
  paint(birchCanopy, (y) => col('#7fb544').lerp(col('#d3e56b'), smoothstep(2.4, 5.2, y)))
  const trunk = (rb: number, rt: number, h: number) => { const g = new THREE.CylinderGeometry(rt, rb, h, 7, 3); g.translate(0, h / 2, 0); return g }

  const kinds = [
    { canopy: oakCanopy, trunk: trunk(0.32, 0.18, 3.6), tc: '#7d5a45', share: 0.5, r: 0.45, top: 6, amp: 0.2 },
    { canopy: pineCanopy, trunk: trunk(0.26, 0.12, 3.0), tc: '#6a4b3a', share: 0.3, r: 0.38, top: 6, amp: 0.12 },
    { canopy: birchCanopy, trunk: trunk(0.18, 0.1, 4.4), tc: '#e6e0d2', share: 0.2, r: 0.28, top: 6, amp: 0.26 },
  ]
  const total = Math.round(520 * q.trees)
  const spots = place(total, (x, z) => free(x, z) && fbm(x * 0.012 + 5, z * 0.012 + 9, 3) > 0.46 - 0.12 * smoothstep(60, 130, Math.hypot(x, z)) && Math.hypot(x - 0, z - 0) > 12)
  let idx = 0
  const kindMats: { cm: THREE.Material; tm: THREE.Material }[] = []
  const fade = (near: number) => (q.lodFade ? lodBand(1, near) : undefined)
  for (const k of kinds) {
    const n = Math.round(spots.length * k.share), list = spots.slice(idx, idx + n); idx += n
    const cm = lambert({ vertexColors: true, flatShading: true }), tm = lambert({ color: k.tc })
    windify(cm, k.amp, k.top, fade(NEAR_RING)); windify(tm, k.amp * 0.15, 4, fade(NEAR_RING))
    kindMats.push({ cm: windify(lambert({ vertexColors: true, flatShading: true }), k.amp, k.top), tm: windify(lambert({ color: k.tc }), k.amp * 0.15, 4) })
    const canopy = new THREE.InstancedMesh(k.canopy, cm, list.length), tr = new THREE.InstancedMesh(k.trunk, tm, list.length)
    const m = new THREE.Matrix4(), c = new THREE.Color()
    list.forEach((s, i) => {
      const sc = 0.75 + R() * 0.9 + (R() > 0.93 ? 0.7 : 0), rot = R() * 6.28
      m.compose(new THREE.Vector3(s.x, s.y - 0.1, s.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rot, 0)), new THREE.Vector3(sc, sc * (0.9 + R() * 0.3), sc))
      canopy.setMatrixAt(i, m); tr.setMatrixAt(i, m)
      treeSpots.push({ x: s.x, y: s.y, z: s.z, sc, rot, kind: kinds.indexOf(k), proxies: [{ mesh: canopy, i, m: m.clone(), hidden: false }, { mesh: tr, i, m: m.clone(), hidden: false }] })
      c.setHSL(0.27 + (R() - 0.5) * 0.06, 0.5 + R() * 0.2, 0.5 + (R() - 0.5) * 0.14); canopy.setColorAt(i, c.set('#ffffff').lerp(c.setHSL(0.26 + R() * 0.06, 0.6, 0.62), 0.35))
      const sol = { x: s.x, z: s.z, r: k.r * sc }
      solids.push(sol); if (sc > 1.2) bigTrees.push(sol)
      canopies.push({ x: s.x, y: s.y + (k.canopy === pineCanopy ? 3.5 : 3.8) * sc, z: s.z, r: (k.canopy === pineCanopy ? 1.5 : k.canopy === birchCanopy ? 1.3 : 2.0) * sc })
    })
    for (const o of [canopy, tr]) { o.castShadow = true; o.receiveShadow = true; chunkSpots(o, group, treeSpots) }
  }

  /* ------------ rocks + bushes ------------ */
  const rockG = jitter(new THREE.DodecahedronGeometry(1, 1), 0.35, 77); rockG.scale(1, 0.7, 1); rockG.translate(0, 0.25, 0)
  paint(rockG, (y) => col('#7e7b88').lerp(col('#b3b0bd'), smoothstep(-0.2, 1, y)))
  const rocks = place(Math.round(170 * q.trees), (x, z) => pathDist(x, z) > 1.8 && !nearWater(x, z, 0.1) || (Math.hypot(x - POND.x, z - POND.z) < POND.r + 3 && !nearWater(x, z, 0.1)))
  const rockM = new THREE.InstancedMesh(rockG, q.lodFade ? windify(lambert({ vertexColors: true, flatShading: true }), 0, 1, fade(NEAR_RING * 0.8)) : lambert({ vertexColors: true, flatShading: true }), rocks.length), mm = new THREE.Matrix4()
  rocks.forEach((s, i) => {
    const sc = 0.35 + Math.pow(R(), 2.2) * 2.2, rot = R() * 6.28
    mm.compose(new THREE.Vector3(s.x, s.y - sc * 0.15, s.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(R() * 0.3, rot, R() * 0.3)), new THREE.Vector3(sc * (0.9 + R() * 0.5), sc * (0.7 + R() * 0.6), sc))
    rockM.setMatrixAt(i, mm)
    rockSpots.push({ x: s.x, y: s.y, z: s.z, sc, rot, kind: 0, proxies: [{ mesh: rockM, i, m: mm.clone(), hidden: false }] })
    if (sc > 0.6) solids.push({ x: s.x, z: s.z, r: sc * 0.85 })
  })
  rockM.castShadow = rockM.receiveShadow = true; chunkSpots(rockM, group, rockSpots)

  const bushG = mergeGeometries([blob(0.55, 0, 0.45, 0, 0.8, 21), blob(0.45, 0.4, 0.35, 0.2, 0.8, 22), blob(0.42, -0.35, 0.33, -0.2, 0.8, 23)])!
  paint(bushG, (y) => col('#3c8a3e').lerp(col('#9fcd4f'), smoothstep(0.1, 0.95, y)))
  const bushes = place(Math.round(260 * q.trees), (x, z) => free(x, z))
  const bushM = new THREE.InstancedMesh(bushG, lambert({ vertexColors: true, flatShading: true }), bushes.length)
  windify(bushM.material as THREE.Material, 0.08, 1, fade(NEAR_RING * 0.75))
  bushes.forEach((s, i) => { const sc = 0.8 + R() * 1.3, rot = R() * 6.28; mm.compose(new THREE.Vector3(s.x, s.y - 0.05, s.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rot, 0)), new THREE.Vector3(sc, sc, sc)); bushM.setMatrixAt(i, mm); bushSpots.push({ x: s.x, y: s.y, z: s.z, sc, rot, kind: 0, proxies: [{ mesh: bushM, i, m: mm.clone(), hidden: false }] }) })
  bushM.castShadow = bushM.receiveShadow = true; chunkSpots(bushM, group, bushSpots)

  /* ------------ reeds around the water ------------ */
  const reedG = mergeGeometries([0, 1, 2].map((i) => { const g = new THREE.CylinderGeometry(0.012, 0.02, 1.3 + i * 0.25, 4); g.translate((i - 1) * 0.07, (1.3 + i * 0.25) / 2, (i % 2) * 0.05); return g }).concat((() => { const g = new THREE.CylinderGeometry(0.035, 0.035, 0.22, 6); g.translate(0.07, 1.65, 0.05); return g })()))!
  paint(reedG, (y) => (y > 1.5 ? col('#7a5238') : col('#5f9a47').lerp(col('#a9cf6a'), y / 1.6)))
  const reeds = place(Math.round(150 * q.flowers), (x, z) => { const w = waterLevel(x, z); return w > -1e5 && height(x, z) > w - 0.35 && height(x, z) < w + 0.55 }, 40)
  const reedM = new THREE.InstancedMesh(reedG, windify(lambert({ vertexColors: true }), 0.18, 1.6), reeds.length)
  reeds.forEach((s, i) => { const sc = 0.55 + R() * 0.55; mm.compose(new THREE.Vector3(s.x, s.y, s.z), new THREE.Quaternion().setFromEuler(new THREE.Euler((R() - 0.5) * 0.2, R() * 6.28, (R() - 0.5) * 0.2)), new THREE.Vector3(sc, sc, sc)); reedM.setMatrixAt(i, mm) })
  chunk(reedM, group)

  /* ------------ flowers, one mesh per colour ------------ */
  const flowerSpots: THREE.Vector3[] = []
  const flowerCols = ['#fff6e6', '#ff8fb8', '#8fd3ff', '#ffd84a', '#c9a6ff']
  const fl = place(Math.round(3600 * q.flowers), (x, z) => free(x, z) && fbm(x * 0.05 + 99, z * 0.05, 2) > 0.5 && Math.hypot(x, z) < CORE - 8, 6).filter((s) => roadDist(s.x, s.z) > 4.2)
  flowerCols.forEach((hex, ci) => {
    const stem = new THREE.CylinderGeometry(0.008, 0.012, 0.36, 4); stem.translate(0, 0.18, 0); paint(stem, () => col('#4f9a45'))
    const petals = [0, 1, 2, 3, 4].map((k) => { const g = new THREE.SphereGeometry(0.045, 5, 4); g.scale(1, 0.45, 1); g.translate(Math.cos((k / 5) * 6.283) * 0.05, 0.37, Math.sin((k / 5) * 6.283) * 0.05); return g })
    const head = mergeGeometries(petals)!; paint(head, () => col(hex))
    const eye = new THREE.SphereGeometry(0.03, 5, 4); eye.translate(0, 0.38, 0); paint(eye, () => col('#ffcf3a'))
    const geo = mergeGeometries([stem, head, eye])!
    const mine = fl.filter((_, i) => i % flowerCols.length === ci)
    const mesh = new THREE.InstancedMesh(geo, windify(lambert({ vertexColors: true }), 0.22, 0.4), mine.length)
    mine.forEach((s, i) => { const sc = 0.8 + R() * 0.9; mm.compose(new THREE.Vector3(s.x, s.y, s.z), new THREE.Quaternion().setFromEuler(new THREE.Euler((R() - 0.5) * 0.3, R() * 6.28, (R() - 0.5) * 0.3)), new THREE.Vector3(sc, sc, sc)); mesh.setMatrixAt(i, mm); if (R() < 0.12) flowerSpots.push(new THREE.Vector3(s.x, s.y + 0.4, s.z)) })
    chunk(mesh, group)
  })

  { // the spur road crosses the old meadow: whatever grew on it is taken away (positions of everything else stay as they were)
    const ZERO = new THREE.Matrix4().makeScale(0, 0, 0), onRoad = (o: { x: number; z: number }) => roadDist(o.x, o.z) < 5.2
    for (const list of [treeSpots, bushSpots, rockSpots]) for (let i = list.length - 1; i >= 0; i--) {
      if (!onRoad(list[i])) continue
      for (const p of list[i].proxies) { p.mesh.setMatrixAt(p.i, ZERO); p.mesh.instanceMatrix.needsUpdate = true }
      list.splice(i, 1)
    }
    for (const arr of [solids, bigTrees, canopies]) for (let i = arr.length - 1; i >= 0; i--) if (onRoad(arr[i])) arr.splice(i, 1)
  }
  /* ------------ the countryside beyond the old meadow: woods, lone trees, rocks, bushes, lake reeds, flower fields, roadside flowers ------------ */
  const R2 = rng(4321), W = WORLD.walk
  const placeOut = (n: number, test: (x: number, z: number) => boolean, tries = 30) => {
    const out: { x: number; z: number; y: number }[] = []
    for (let i = 0; i < n * tries && out.length < n; i++) {
      const a = R2() * Math.PI * 2, d = Math.sqrt(CORE * CORE * 0.92 + R2() * (W * W - CORE * CORE * 0.92)), x = Math.cos(a) * d, z = Math.sin(a) * d
      if (Math.hypot(x, z) > CORE * 0.97 && !inKeepClearAll(x, z) && test(x, z)) out.push({ x, z, y: height(x, z) })
    }
    return out
  }
  const outerFree = (x: number, z: number) => anyPathDist(x, z) > 2.6 && roadDist(x, z) > 6.5 && !nearWater(x, z, 0.9) && slope(x, z) < 0.55 && deckAt(x, z) === -Infinity
  {
    const outTrees = placeOut(Math.round(1500 * q.trees), (x, z) => outerFree(x, z) && R2() < (0.04 + 0.96 * Math.pow(forestK(x, z), 0.7)) * (1 - 0.9 * fieldK(x, z)))
    let at = 0
    kinds.forEach((k, ki) => {
      const n = ki === kinds.length - 1 ? outTrees.length - at : Math.round(outTrees.length * k.share), list = outTrees.slice(at, at + n); at += n
      if (!list.length) return
      const canopy = new THREE.InstancedMesh(k.canopy, kindMats[ki].cm, list.length), tr = new THREE.InstancedMesh(k.trunk, kindMats[ki].tm, list.length)
      const m = new THREE.Matrix4(), c = new THREE.Color()
      list.forEach((s, i) => {
        const sc = 0.8 + R2() * 1.0 + (R2() > 0.9 ? 0.8 : 0), rot = R2() * 6.28
        m.compose(new THREE.Vector3(s.x, s.y - 0.1, s.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rot, 0)), new THREE.Vector3(sc, sc * (0.9 + R2() * 0.35), sc))
        canopy.setMatrixAt(i, m); tr.setMatrixAt(i, m)
        canopy.setColorAt(i, c.set('#ffffff').lerp(c.setHSL(0.24 + R2() * 0.09, 0.6, 0.6), 0.38))
        solids.push({ x: s.x, z: s.z, r: k.r * sc }); canopies.push({ x: s.x, y: s.y + (k.canopy === pineCanopy ? 3.5 : 3.8) * sc, z: s.z, r: (k.canopy === pineCanopy ? 1.5 : k.canopy === birchCanopy ? 1.3 : 2.0) * sc })
      })
      for (const o of [canopy, tr]) { o.castShadow = true; o.receiveShadow = true; chunk(o, group) }
    })
    const rocksOut = placeOut(Math.round(320 * q.trees), (x, z) => roadDist(x, z) > 6 && anyPathDist(x, z) > 1.8 && !nearWater(x, z, 0.1) && (slope(x, z) > 0.22 || R2() < 0.25) && deckAt(x, z) === -Infinity)
    const rm = new THREE.InstancedMesh(rockG, lambert({ vertexColors: true, flatShading: true }), rocksOut.length), m4 = new THREE.Matrix4()
    rockMats.push(rockM.material as THREE.Material, rm.material as THREE.Material)
    rocksOut.forEach((s, i) => {
      const sc = 0.4 + Math.pow(R2(), 2.2) * 2.4
      m4.compose(new THREE.Vector3(s.x, s.y - sc * 0.15, s.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(R2() * 0.3, R2() * 6.28, R2() * 0.3)), new THREE.Vector3(sc * (0.9 + R2() * 0.5), sc * (0.7 + R2() * 0.6), sc))
      rm.setMatrixAt(i, m4); if (sc > 0.7) solids.push({ x: s.x, z: s.z, r: sc * 0.85 })
    })
    rm.castShadow = rm.receiveShadow = true; chunk(rm, group)
    const bushesOut = placeOut(Math.round(650 * q.trees), (x, z) => outerFree(x, z) && R2() < 0.12 + 0.75 * forestK(x, z))
    const bm = new THREE.InstancedMesh(bushG, windify(lambert({ vertexColors: true, flatShading: true }), 0.08, 1), bushesOut.length)
    bushesOut.forEach((s, i) => { const sc = 0.8 + R2() * 1.3; m4.compose(new THREE.Vector3(s.x, s.y - 0.05, s.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, R2() * 6.28, 0)), new THREE.Vector3(sc, sc, sc)); bm.setMatrixAt(i, m4) })
    bm.castShadow = bm.receiveShadow = true; chunk(bm, group)
    // reeds along the lake shores
    const reedsOut: { x: number; z: number; y: number }[] = []
    for (const L of LAKES) for (let i = 0; i < 900 && reedsOut.length < (LAKES.indexOf(L) + 1) * 110 * q.flowers; i++) {
      const a = R2() * 6.283, d = L.r * (0.9 + R2() * 0.9), x = L.x + Math.cos(a) * d, z = L.z + Math.sin(a) * d, w = waterLevel(x, z)
      if (w > -1e5 && height(x, z) > w - 0.35 && height(x, z) < w + 0.55 && roadDist(x, z) > 5) reedsOut.push({ x, z, y: height(x, z) })
    }
    const rdm = new THREE.InstancedMesh(reedG, windify(lambert({ vertexColors: true }), 0.18, 1.6), reedsOut.length)
    reedsOut.forEach((s, i) => { const sc = 0.55 + R2() * 0.6; m4.compose(new THREE.Vector3(s.x, s.y, s.z), new THREE.Quaternion().setFromEuler(new THREE.Euler((R2() - 0.5) * 0.2, R2() * 6.28, (R2() - 0.5) * 0.2)), new THREE.Vector3(sc, sc, sc)); rdm.setMatrixAt(i, m4) })
    chunk(rdm, group)

    // flower fields and the verges of the road: a light flower (stem + flat head) so thousands cost little
    const stem = new THREE.CylinderGeometry(0.007, 0.01, 0.3, 3); stem.translate(0, 0.15, 0); paint(stem, () => col('#8fb07f'))
    const head = new THREE.CircleGeometry(0.1, 6); head.rotateX(-Math.PI / 2 + 0.28); head.translate(0, 0.31, 0); paint(head, (_y, x, z) => (Math.hypot(x, z - 0.31) < 0.001 ? col('#f2c744') : col('#ffffff')))
    const flowerG = mergeGeometries([stem, head])!
    const palette = ['#fff6e6', '#ff8fb8', '#8fd3ff', '#ffd84a', '#c9a6ff', '#ff9a5c', '#f06a8a']
    const pts: { x: number; z: number }[] = []
    for (const f of FIELDS) for (let i = 0, n = Math.round(2600 * q.flowers); i < n * 3 && pts.length < (FIELDS.indexOf(f) + 1) * n; i++) {
      const a = R2() * 6.283, d = Math.sqrt(R2()) * f.r * 1.15, x = f.x + Math.cos(a) * d, z = f.z + Math.sin(a) * d
      if (fieldK(x, z) > R2() * 1.1 && roadDist(x, z) > 4.2 && waterLevel(x, z) < -1e5 && slope(x, z) < 0.5 && !inKeepClearAll(x, z)) pts.push({ x, z })
    }
    const road = ROADS[1]
    for (let i = 0; i < road.length - 1; i++) { // a few wildflowers along both edges of the loop
      const [ax, az] = road[i], [bx, bz] = road[i + 1], l = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / l, nz = (bx - ax) / l
      for (let k = 0, n = Math.round(5 * q.flowers); k < n; k++) {
        const side = R2() < 0.5 ? -1 : 1, off = 4 + R2() * 6, t = R2(), x = ax + (bx - ax) * t + nx * off * side, z = az + (bz - az) * t + nz * off * side
        if (R2() < 0.55 && waterLevel(x, z) < -1e5 && slope(x, z) < 0.45 && deckAt(x, z) === -Infinity) pts.push({ x, z })
      }
    }
    const fm = new THREE.InstancedMesh(flowerG, windify(lambert({ vertexColors: true, side: THREE.DoubleSide }), 0.22, 0.4), pts.length)
    const cc = new THREE.Color()
    pts.forEach((s, i) => {
      const sc = 0.85 + R2() * 0.9, y = height(s.x, s.z)
      m4.compose(new THREE.Vector3(s.x, y, s.z), new THREE.Quaternion().setFromEuler(new THREE.Euler((R2() - 0.5) * 0.3, R2() * 6.28, (R2() - 0.5) * 0.3)), new THREE.Vector3(sc, sc, sc))
      fm.setMatrixAt(i, m4); fm.setColorAt(i, cc.set(palette[Math.floor(R2() * palette.length)]))
      if (i % 40 === 0) flowerSpots.push(new THREE.Vector3(s.x, y + 0.4, s.z))
    })
    chunk(fm, group)
  }

  /* ------------ grass: GPU-animated blades in 36 m cells ------------ */
  const blade = new THREE.BufferGeometry()
  blade.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, -0.34, 0.5, 0, 0.34, 0.5, 0, 0, 1, 0], 3))
  blade.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4])
  const gm = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, fog: true, lights: true, // lights: only for the sun's shadow map (the blades are shaded by hand)
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.lights, THREE.UniformsLib.fog, windU, {
      uB1: { value: col('#3a7d36') }, uB2: { value: col('#4a9640') }, uT1: { value: col('#9bd651') }, uT2: { value: col('#cfe86a') }, uTint: { value: new THREE.Vector3(1.04, 1.0, 0.9) }, uSun: { value: SUN_DIR },
    }]),
    vertexShader: /* glsl */ `
      uniform float uTime, uWind, uFar; uniform vec3 uPlayer, uCam, uB1, uB2, uT1, uT2, uPicnic, uSun;
      uniform sampler2D uDetail;
      attribute vec3 aPos; attribute vec4 aRand;
      varying vec3 vColor; varying float vSunVis;
      #include <common>
      #include <fog_pars_vertex>
      #include <shadowmap_pars_vertex>
      ${GROUND_GLSL}
      void main() {
        float h = aRand.y, w = aRand.z;
        float dist = distance(aPos.xz, uCam.xz);
        float fade = 1.0 - smoothstep(uFar * 0.72, uFar, dist);
        vec3 p = position;
        float t = p.y;
        p.x *= w * 1.6 * (1.0 + (1.0 - fade) * 2.0); p.y *= h * fade;
        float c = cos(aRand.x), s = sin(aRand.x);
        p.xz = vec2(c * p.x, s * p.x);
        vec2 face = vec2(-s, c); float curl = (aRand.w - 0.5) * 2.0;
        p.xz += face * t * t * 0.2 * h * curl; // blades arc over in all directions, not straight spikes
        vec2 wp = aPos.xz;
        vec2 wd = vec2(${WIND_DIR.x.toFixed(3)}, ${WIND_DIR.y.toFixed(3)});
        float region = 0.75 + 0.45 * sin(wp.x * 0.021 + 1.3) * sin(wp.y * 0.017 + 0.4);
        float gust = 0.5 + 0.5 * sin(uTime * 0.4 + wp.x * 0.03 + wp.y * 0.02);
        float wave = 0.5 + 0.5 * sin(dot(wp, wd) * 0.045 - uTime * 1.25); // the gusts the trees feel, rolling across the meadow
        float sway = sin(uTime * 1.7 * region + wp.x * 0.45 + wp.y * 0.3 + aRand.w * 6.283) * 0.5 + sin(uTime * 3.1 + wp.x * 1.3 + aRand.x * 3.0) * 0.12;
        float amt = (0.09 + uWind * 0.28 * gust * (0.55 + 0.9 * wave * wave)) * t * t * h;
        p.x += sway * amt; p.z += sway * amt * 0.45;
        p.xz += wd * uWind * wave * wave * 0.14 * t * t * h; // the blades bow downwind as a gust passes
        vec2 d = wp - uPlayer.xz; float dl = length(d);
        float push = 1.0 - smoothstep(0.0, 1.4, dl);
        p.xz += d / max(dl, 0.001) * push * t * t * 0.55 * h;
        p.y *= 1.0 - push * 0.35 * t;
        vec2 bd = abs(wp - uPicnic.xy); float lay = (1.0 - smoothstep(1.2, 1.7, bd.x)) * (1.0 - smoothstep(0.85, 1.3, bd.y)) * uPicnic.z;
        p.y *= 1.0 - lay * 0.95;
        vec3 world = vec3(wp.x, aPos.y, wp.y) + p;
        // the ground under the blade: canopy occlusion and baked canopy shadow, and the same broad dry patches as the soil
        vec2 guv = groundUV(wp);
        vec2 gm = mix(vec2(1.0), textureLod(uGroundAO, guv, 0.0).rg, groundIn(guv));
        float mac = textureLod(uDetail, wp * 0.0117 + vec2(0.13, 0.57), 0.0).a;
        vec3 base = mix(uB1, uB2, aRand.w), tip = mix(uT1, uT2, fract(aRand.w * 7.3));
        tip = mix(tip, tip * vec3(1.12, 1.0, 0.7), smoothstep(0.55, 0.85, mac) * 0.55);
        vec3 sd = normalize(uSun);
        float lit = 0.72 + 0.28 * abs(dot(vec3(face.x, 0.0, face.y), sd)) + 0.12 * (sd.y - 0.4);
        float back = pow(max(dot(normalize(world - uCam), sd), 0.0), 3.0) * t * t; // sun shining through the blade tips
        vColor = mix(base, tip, t * t * 0.9 + 0.1 * t) * (0.62 + 0.38 * t) * lit + tip * back * 0.55;
        vColor *= mix(0.5, 1.0, gm.r) * mix(1.0, 0.85 + 0.15 * t, 1.0 - gm.r); // darker at the root under trees and walls
        vSunVis = groundSun(wp, gm.g);
        vec4 worldPosition = vec4(world, 1.0);
        vec4 mvPosition = viewMatrix * worldPosition;
        gl_Position = projectionMatrix * mvPosition;
        #include <shadowmap_vertex>
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uTint; uniform vec4 uSeason; uniform float uSunK; varying vec3 vColor; varying float vSunVis;
      #include <common>
      #include <packing>
      #include <fog_pars_fragment>
      #include <bsdfs>
      #include <lights_pars_begin>
      #include <shadowmap_pars_fragment>
      #include <shadowmask_pars_fragment>
      void main() {
        vec3 c = vColor; float lum = dot(c, vec3(0.3, 0.55, 0.15));
        c = mix(c, vec3(lum * 1.35, lum * 1.12, lum * 0.42), uSeason.x * 0.7); // autumn: straw and gold
        c = mix(c, vec3(0.86, 0.9, 0.95) * (0.75 + lum), uSeason.y * 0.8); // winter: frosted, snow-tipped
        c = mix(c, c * vec3(1.02, 1.1, 0.86), uSeason.z);
        // in the shade of a tree, a wall or a person: the live shadow map near the player, the baked canopy shadows beyond it
        c *= mix(1.0 - 0.42 * clamp(uSunK, 0.0, 1.0), 1.0, min(getShadowMask(), vSunVis));
        gl_FragColor = vec4(c * uTint, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  })
  // merge() clones every uniform, so the shared wind, player, picnic and ground values must be linked back in or the grass never sees them
  Object.assign(gm.uniforms, { uTime: windU.uTime, uWind: windU.uWind, uPlayer: windU.uPlayer, uCam: windU.uCam, uFar: windU.uFar, uPicnic: windU.uPicnic, uSeason: windU.uSeason },
    { uDetail: PBR.uDetail, uGroundAO: PBR.uGroundAO, uShadowBox: PBR.uShadowBox, uSunK: PBR.uSunK })
  const CELL = 36, cells = new Map<string, THREE.Mesh>()
  const dens = 2.4 * q.grass
  for (let cx = -Math.ceil(CORE / CELL); cx < Math.ceil(CORE / CELL); cx++) {
    for (let cz = -Math.ceil(CORE / CELL); cz < Math.ceil(CORE / CELL); cz++) {
      const x0 = cx * CELL, z0 = cz * CELL, pos: number[] = [], rnd: number[] = []
      const n = Math.round(CELL * CELL * dens)
      for (let i = 0; i < n; i++) {
        const x = x0 + R() * CELL, z = z0 + R() * CELL
        if (Math.hypot(x, z) > CORE) continue
        const y = height(x, z), wl = waterLevel(x, z)
        if (wl > -1e5 && y < wl + 0.28) continue
        if (slope(x, z) > 0.62) continue
        const pd = pathDist(x, z); if (pd < 1.7 && R() < 0.9 * (1 - pd / 2.4)) continue
        const d = fbm(x * 0.03 + 5, z * 0.03 + 5, 2); if (d < 0.3 && R() < 0.6) continue
        if (noGrass(x, z) || roadDist(x, z) < 3.7) continue
        let blocked = false
        for (const s of solids) if ((s.x - x) ** 2 + (s.z - z) ** 2 < (s.r * 0.8) ** 2) { blocked = true; break }
        if (blocked) continue
        pos.push(x, y - 0.02, z)
        rnd.push(R() * 3.1416, 0.26 + R() * 0.4 + d * 0.2, 0.08 + R() * 0.06, R())
      }
      if (!pos.length) continue
      const g = new THREE.InstancedBufferGeometry()
      g.index = blade.index; g.setAttribute('position', blade.attributes.position)
      g.setAttribute('aPos', new THREE.InstancedBufferAttribute(new Float32Array(pos), 3))
      g.setAttribute('aRand', new THREE.InstancedBufferAttribute(new Float32Array(rnd), 4))
      g.instanceCount = pos.length / 3
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(x0 + CELL / 2, 4, z0 + CELL / 2), CELL)
      const mesh = new THREE.Mesh(g, gm); mesh.frustumCulled = true; mesh.receiveShadow = true; mesh.layers.set(LAYER_DETAIL)
      group.add(mesh); cells.set(`${cx},${cz}`, mesh)
    }
  }
  void mix; void HILLS

  /* the open countryside's grass: grown a cell at a time as you come near (a cell is about 6 ms), then kept */
  const OC = 20, outerCells = new Map<string, THREE.Mesh>()
  const growCell = (cx: number, cz: number) => {
    const x0 = cx * OC, z0 = cz * OC, R3 = rng(((cx * 73856093) ^ (cz * 19349663) ^ 0x9e37) >>> 0), pos: number[] = [], rnd: number[] = []
    const near = solids.filter((s) => s.x > x0 - 4 && s.x < x0 + OC + 4 && s.z > z0 - 4 && s.z < z0 + OC + 4)
    const n = Math.round(OC * OC * 2.1 * q.grass)
    for (let i = 0; i < n; i++) {
      const x = x0 + R3() * OC, z = z0 + R3() * OC
      if (Math.hypot(x, z) <= CORE) continue
      const d = fbm(x * 0.03 + 5, z * 0.03 + 5, 2); if (d < 0.3 && R3() < 0.6) continue
      const rd = roadDist(x, z); if (rd < 3.7 || deckAt(x, z) !== -Infinity) continue
      if (noGrass(x, z) || (forestK(x, z) > 0.55 && R3() < 0.5)) continue
      const y = height(x, z), wl = waterLevel(x, z)
      if (wl > -1e5 && y < wl + 0.28) continue
      if (Math.hypot(height(x + 0.6, z) - y, height(x, z + 0.6) - y) / 0.6 > 0.62) continue
      const pd = anyPathDist(x, z); if (pd < 1.7 && R3() < 0.9 * (1 - pd / 2.4)) continue
      let blocked = false
      for (const s of near) if ((s.x - x) ** 2 + (s.z - z) ** 2 < (s.r * 0.8) ** 2) { blocked = true; break }
      if (blocked) continue
      pos.push(x, y - 0.02, z); rnd.push(R3() * 3.1416, 0.26 + R3() * 0.4 + d * 0.2, 0.08 + R3() * 0.06, R3())
    }
    const g = new THREE.InstancedBufferGeometry()
    g.index = blade.index; g.setAttribute('position', blade.attributes.position)
    g.setAttribute('aPos', new THREE.InstancedBufferAttribute(new Float32Array(pos), 3)); g.setAttribute('aRand', new THREE.InstancedBufferAttribute(new Float32Array(rnd), 4))
    g.instanceCount = pos.length / 3
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(x0 + OC / 2, 4, z0 + OC / 2), OC)
    const mesh = new THREE.Mesh(g, gm); mesh.receiveShadow = true; mesh.layers.set(LAYER_DETAIL); group.add(mesh); outerCells.set(`${cx},${cz}`, mesh)
  }

  windU.uFar.value = q.grassFar
  return {
    group, solids, bigTrees, canopies, flowerSpots, rockMats, grassTint: gm.uniforms.uTint.value as THREE.Vector3, treeSpots, bushSpots, rockSpots, nature: null as { update(p: THREE.Vector3): void } | null,
    update(player, cam) {
      this.nature?.update(player)
      windU.uPlayer.value.copy(player); windU.uCam.value.copy(cam)
      for (const m of cells.values()) {
        const c = (m.geometry as THREE.InstancedBufferGeometry).boundingSphere!.center
        m.visible = Math.hypot(c.x - cam.x, c.z - cam.z) < q.grassFar + CELL * 0.9
      }
      const reach = q.grassFar + OC; let grown = false
      if (Math.hypot(cam.x, cam.z) > CORE - reach) {
        for (let cz = Math.floor((cam.z - reach) / OC); cz <= Math.floor((cam.z + reach) / OC) && !grown; cz++)
          for (let cx = Math.floor((cam.x - reach) / OC); cx <= Math.floor((cam.x + reach) / OC); cx++) {
            const mx = (cx + 0.5) * OC, mz = (cz + 0.5) * OC
            if (Math.hypot(mx - cam.x, mz - cam.z) > reach || Math.hypot(mx, mz) + OC * 0.72 < CORE || edgeR(mx, mz) > WORLD.edge + OC || outerCells.has(`${cx},${cz}`)) continue
            growCell(cx, cz); grown = true; break // one cell a frame
          }
      }
      for (const m of outerCells.values()) { const c = (m.geometry as THREE.InstancedBufferGeometry).boundingSphere!.center; m.visible = Math.hypot(c.x - cam.x, c.z - cam.z) < reach }
    },
  }
}
