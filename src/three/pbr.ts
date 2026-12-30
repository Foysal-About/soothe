import * as THREE from 'three'
import { rng } from './noise'
import { SUN_DIR } from './sky'

// Surface detail without downloading a single texture: tileable noise maps made at start-up, the ground's own material
// (detail, normals, roughness, wet shores, cavity and canopy occlusion), a baked map of ambient occlusion and canopy shadows
// over the whole meadow, and a light weathering pass for buildings, bridges and rocks. Everything reads world coordinates, so
// no mesh needs UVs.

/** the baked ground maps cover the terrain mesh: x and z from -450 to 450 */
export const GROUND_HALF = 450
const GLSL_DEFS = `#define GHALF ${GROUND_HALF.toFixed(1)}\n#define GSPAN ${(GROUND_HALF * 2).toFixed(1)}\n`

type Shader = { vertexShader: string; fragmentShader: string; uniforms: Record<string, THREE.IUniform> }

/** shared uniforms (objects shared by reference, like windU): every patched material reads these */
export const PBR = {
  /** RGBA tileable detail: r grass clumps, g soil and pebbles, b rock cracks, a broad blotches */
  uDetail: { value: null as THREE.Texture | null },
  /** RGBA tangent normals: rg from the soil, ba from the rock */
  uDetailN: { value: null as THREE.Texture | null },
  /** r ambient occlusion (contact and canopy), g canopy shadow cast along the sun */
  uGroundAO: { value: null as THREE.Texture | null },
  /** r ground height in metres (for grime at the foot of walls and rocks) */
  uGroundH: { value: null as THREE.Texture | null },
  /** the live sun shadow box: centre x, z, radius on the ground, w 1 while sun shadows are on */
  uShadowBox: { value: new THREE.Vector4(0, 0, 1, 0) },
  /** 0..1, how strong the sun is now: baked shadows fade with it at night, in rain, in caves */
  uSunK: { value: 1 },
  /** 0..1 rain wetness: darker, glossier ground, roads and stone */
  uWet: { value: 0 },
}

/* ---------------- tileable noise ---------------- */

/** periodic value noise: `cells` lattice cells across a `size` texture, added into `out` with weight `amp` */
function octave(out: Float32Array, size: number, cells: number, amp: number, R: () => number, ridged = false) {
  const lat = new Float32Array(cells * cells)
  for (let i = 0; i < lat.length; i++) lat[i] = R()
  const k = cells / size
  for (let y = 0; y < size; y++) {
    const fy = y * k, iy = Math.floor(fy), ty = fy - iy, sy = ty * ty * (3 - 2 * ty), y0 = (iy % cells) * cells, y1 = ((iy + 1) % cells) * cells
    for (let x = 0; x < size; x++) {
      const fx = x * k, ix = Math.floor(fx), tx = fx - ix, sx = tx * tx * (3 - 2 * tx), x0 = ix % cells, x1 = (ix + 1) % cells
      const a = lat[y0 + x0], b = lat[y0 + x1], c = lat[y1 + x0], d = lat[y1 + x1]
      let v = a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy
      if (ridged) v = 1 - Math.abs(2 * v - 1)
      out[y * size + x] += v * amp
    }
  }
}
/** a few octaves, stretched to use the whole 0..1 range */
function field(size: number, cells: number[], amps: number[], seed: number, ridged = false) {
  const out = new Float32Array(size * size), R = rng(seed)
  cells.forEach((c, i) => octave(out, size, Math.min(size, c), amps[i], R, ridged))
  let lo = Infinity, hi = -Infinity
  for (const v of out) { if (v < lo) lo = v; if (v > hi) hi = v }
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - lo) / (hi - lo || 1)
  return out
}
/** tangent-space normal (x, y) from a wrapped height field */
function normals(h: Float32Array, size: number, strength: number) {
  const out = new Float32Array(size * size * 2)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = h[y * size + ((x + 1) % size)] - h[y * size + ((x + size - 1) % size)], dy = h[((y + 1) % size) * size + x] - h[((y + size - 1) % size) * size + x]
    const nx = -dx * strength, ny = -dy * strength, l = Math.hypot(nx, ny, 1)
    out[(y * size + x) * 2] = nx / l; out[(y * size + x) * 2 + 1] = ny / l
  }
  return out
}
const dataTex = (d: Uint8Array, size: number, aniso: number) => {
  const t = new THREE.DataTexture(d, size, size, THREE.RGBAFormat)
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true
  return t
}

/** Make the detail maps (about 40 ms at 512 px; phones use 256). Call once before the first frame. */
export function initPbr(lite: boolean, aniso: number) {
  if (PBR.uDetail.value) return
  const S = lite ? 256 : 512, f = S / 512
  const grass = field(S, [16, 32, 64, 128].map((c) => c * f), [0.45, 0.3, 0.17, 0.08], 11)
  const soil = field(S, [8, 32, 64, 128].map((c) => c * f), [0.38, 0.3, 0.2, 0.12], 23)
  { // pebbles: small rounded bumps scattered through the soil
    const R = rng(29), n = Math.round(S * S / 160)
    for (let i = 0; i < n; i++) {
      const cx = R() * S, cy = R() * S, r = (1 + R() * 2.4) * f + 0.6, hgt = 0.25 + R() * 0.35
      for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
        const d = Math.hypot(x - cx, y - cy) / r; if (d >= 1) continue
        const j = ((y + S) % S) * S + ((x + S) % S); soil[j] = Math.min(1, soil[j] + hgt * Math.sqrt(1 - d * d))
      }
    }
  }
  const rock = field(S, [4, 8, 16, 32, 64].map((c) => Math.max(2, c * f)), [0.35, 0.28, 0.18, 0.12, 0.07], 37, true)
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) rock[y * S + x] = rock[y * S + x] * 0.85 + 0.15 * (0.5 + 0.5 * Math.sin((y / S) * Math.PI * 2 * 6 + grass[y * S + x] * 3)) // faint strata
  const macro = field(S, [4, 8], [0.7, 0.3], 41)
  const d = new Uint8Array(S * S * 4), n8 = new Uint8Array(S * S * 4)
  const sn = normals(soil, S, 5 * f), rn = normals(rock, S, 7 * f)
  for (let i = 0; i < S * S; i++) {
    d[i * 4] = grass[i] * 255; d[i * 4 + 1] = soil[i] * 255; d[i * 4 + 2] = rock[i] * 255; d[i * 4 + 3] = macro[i] * 255
    n8[i * 4] = (sn[i * 2] * 0.5 + 0.5) * 255; n8[i * 4 + 1] = (sn[i * 2 + 1] * 0.5 + 0.5) * 255; n8[i * 4 + 2] = (rn[i * 2] * 0.5 + 0.5) * 255; n8[i * 4 + 3] = (rn[i * 2 + 1] * 0.5 + 0.5) * 255
  }
  PBR.uDetail.value = dataTex(d, S, aniso); PBR.uDetailN.value = dataTex(n8, S, aniso)
}

/* ---------------- baked ground occlusion and canopy shadows ---------------- */

/**
 * Paint the meadow's occlusion map: a soft dark spot at the foot of every collider (trunks, rocks, walls, benches), a broad
 * one under every canopy, and in a second channel each canopy's shadow thrown along the sun (an ellipse stretched by the sun's
 * low angle). The sun keeps its bearing in every sky, so one bake serves day, sunset and night. Plus a small height map for
 * the weathering. Takes 50-150 ms once, after the world is placed.
 */
export function bakeGround(solids: { x: number; z: number; r: number }[], canopies: { x: number; y: number; z: number; r: number }[], heightAt: (x: number, z: number) => number, lite: boolean) {
  const N = lite ? 512 : 1024, S = GROUND_HALF * 2, px = N / S
  const cv = document.createElement('canvas'); cv.width = cv.height = N
  const x = cv.getContext('2d', { willReadFrequently: true })!
  const blob = (wx: number, wz: number, r: number, a: number) => {
    const cx = (wx + GROUND_HALF) * px, cy = (wz + GROUND_HALF) * px, rr = Math.max(1.2, r * px)
    if (cx < -rr || cy < -rr || cx > N + rr || cy > N + rr) return
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, rr)
    g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(0.45, `rgba(0,0,0,${a * 0.55})`); g.addColorStop(1, 'rgba(0,0,0,0)')
    x.fillStyle = g; x.fillRect(cx - rr, cy - rr, rr * 2, rr * 2)
  }
  x.fillStyle = '#fff'; x.fillRect(0, 0, N, N)
  for (const s of solids) blob(s.x, s.z, Math.max(0.9, s.r * 2.3), 0.5)
  for (const c of canopies) blob(c.x, c.z, c.r * 1.7, 0.26)
  const ao = x.getImageData(0, 0, N, N).data

  x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = '#fff'; x.fillRect(0, 0, N, N)
  const sd = SUN_DIR.clone().normalize(), el = Math.max(0.25, sd.y), az = Math.atan2(sd.z, sd.x)
  for (const c of canopies) {
    const up = Math.max(0, c.y - heightAt(c.x, c.z)), sx = c.x - (sd.x / el) * up, sz = c.z - (sd.z / el) * up
    const cx = (sx + GROUND_HALF) * px, cy = (sz + GROUND_HALF) * px, rr = Math.max(1.2, c.r * 1.08 * px)
    if (cx < -rr * 3 || cy < -rr * 3 || cx > N + rr * 3 || cy > N + rr * 3) continue
    x.setTransform(1, 0, 0, 1, cx, cy); x.rotate(az); x.scale(1 / el, 1)
    const g = x.createRadialGradient(0, 0, 0, 0, 0, rr)
    g.addColorStop(0, 'rgba(0,0,0,0.62)'); g.addColorStop(0.6, 'rgba(0,0,0,0.5)'); g.addColorStop(1, 'rgba(0,0,0,0)')
    x.fillStyle = g; x.fillRect(-rr, -rr, rr * 2, rr * 2)
  }
  x.setTransform(1, 0, 0, 1, 0, 0)
  const sh = x.getImageData(0, 0, N, N).data
  const out = new Uint8Array(N * N * 4)
  for (let i = 0; i < N * N; i++) { out[i * 4] = ao[i * 4]; out[i * 4 + 1] = sh[i * 4]; out[i * 4 + 2] = 255; out[i * 4 + 3] = 255 }
  const t = new THREE.DataTexture(out, N, N, THREE.RGBAFormat)
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true
  PBR.uGroundAO.value?.dispose(); PBR.uGroundAO.value = t

  if (!PBR.uGroundH.value) {
    const H = lite ? 128 : 256, hd = new Uint16Array(H * H)
    for (let j = 0; j < H; j++) for (let i = 0; i < H; i++) hd[j * H + i] = THREE.DataUtils.toHalfFloat(heightAt(-GROUND_HALF + ((i + 0.5) * S) / H, -GROUND_HALF + ((j + 0.5) * S) / H))
    const ht = new THREE.DataTexture(hd, H, H, THREE.RedFormat, THREE.HalfFloatType)
    ht.magFilter = ht.minFilter = THREE.LinearFilter; ht.needsUpdate = true
    PBR.uGroundH.value = ht
  }
}

/** GLSL shared by the ground, the grass and the weathering: map lookups and the baked sun term */
export const GROUND_GLSL = GLSL_DEFS + /* glsl */`
uniform sampler2D uGroundAO; uniform vec4 uShadowBox; uniform float uSunK;
vec2 groundUV( vec2 xz ) { return ( xz + GHALF ) / GSPAN; }
float groundIn( vec2 uv ) { vec2 e = step( vec2( 0.0 ), uv ) * step( uv, vec2( 1.0 ) ); return e.x * e.y; }
// the baked canopy shadow, faded out where the live shadow map already draws the trees
float groundSun( vec2 xz, float g ) {
  float k = uSunK;
  if ( uShadowBox.w > 0.5 ) k *= smoothstep( 0.62, 0.92, length( xz - uShadowBox.xy ) / uShadowBox.z );
  return mix( 1.0, g, clamp( k, 0.0, 1.0 ) );
}
`
const link = (s: Shader) => Object.assign(s.uniforms, PBR)

/* ---------------- the ground ---------------- */

/**
 * The terrain's material: the baked vertex colours stay the base, and per pixel it adds two scales of detail (plus broad
 * blotches against tiling), height-blended edges between grass, soil and rock, triplanar rock on cliffs (desktop), normal
 * detail, roughness per surface, wet dark shores and rain, cavity and canopy occlusion, and baked canopy shadows beyond the
 * reach of the live shadow map. `aSurf` (terrain.ts): x soil, y rock, z wet, w openness (1 open, lower in hollows).
 * `lite` (phones): Lambert, one detail scale, no normal or triplanar work.
 */
export function groundMaterial(lite: boolean, pre?: (s: Shader) => void) {
  const m = lite ? new THREE.MeshLambertMaterial({ vertexColors: true }) : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 })
  m.onBeforeCompile = (s) => { pre?.(s); groundShader(s, lite) }
  m.customProgramCacheKey = () => `ground:${lite ? 1 : 0}`
  return m
}
function groundShader(s: Shader, lite: boolean) {
  link(s)
  s.vertexShader = 'attribute vec4 aSurf;\nvarying vec4 vSurf;\nvarying vec3 vGW;\nvarying vec3 vGN;\n' + s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
    vSurf = aSurf; vGW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz; vGN = normalize( mat3( modelMatrix ) * objectNormal );`)
  s.fragmentShader = (lite ? '#define GROUND_LITE\n' : '#define GROUND_TRIPLANAR\n') + GROUND_GLSL + 'uniform sampler2D uDetail; uniform sampler2D uDetailN; uniform float uWet;\nvarying vec4 vSurf;\nvarying vec3 vGW;\nvarying vec3 vGN;\n' + s.fragmentShader
    .replace('#include <color_fragment>', `#include <color_fragment>
      vec3 gN = normalize( vGN );
      float gDist = length( vGW - cameraPosition );
      float gNear = 1.0 - smoothstep( 25.0, 120.0, gDist );
      vec2 gUvA = vGW.xz * 0.42, gUvB = vGW.xz * 0.093 + vec2( 0.37, 0.71 );
      #ifdef GROUND_LITE
        vec4 gD = texture2D( uDetail, gUvA );
      #else
        vec4 gD = mix( texture2D( uDetail, gUvB ), texture2D( uDetail, gUvA ), 0.35 + 0.65 * gNear );
      #endif
      float gMacro = texture2D( uDetail, vGW.xz * 0.0117 + vec2( 0.13, 0.57 ) ).a;
      #ifdef GROUND_TRIPLANAR
        vec3 gTw = pow( abs( gN ), vec3( 4.0 ) ); gTw /= gTw.x + gTw.y + gTw.z;
        float gRockD = texture2D( uDetail, vGW.zy * 0.19 ).b * gTw.x + texture2D( uDetail, vGW.xz * 0.19 ).b * gTw.y + texture2D( uDetail, vGW.xy * 0.19 ).b * gTw.z;
      #else
        float gRockD = texture2D( uDetail, vGW.xz * 0.19 ).b;
      #endif
      // surface weights with height-blended edges: soil shows between the grass clumps, rock breaks through along its cracks
      float gRock = clamp( max( vSurf.y, smoothstep( 0.42, 0.72, 1.0 - gN.y ) ) * 1.4 - 0.2 + ( gRockD - 0.5 ) * 0.6, 0.0, 1.0 );
      float gDirt = clamp( vSurf.x * 1.5 - 0.25 + ( gD.g - gD.r ) * 0.7, 0.0, 1.0 ) * ( 1.0 - gRock );
      float gGrass = max( 0.0, 1.0 - gRock - gDirt );
      float gWet = max( clamp( vSurf.z, 0.0, 1.0 ), uWet * ( 0.45 + 0.35 * gDirt + 0.2 * gRock ) );
      float gDet = gGrass * ( gD.r - 0.5 ) * 0.32 + gDirt * ( gD.g - 0.5 ) * 0.5 + gRock * ( gRockD - 0.5 ) * 0.65;
      diffuseColor.rgb *= ( 1.0 + gDet ) * ( 0.92 + 0.16 * gMacro );
      diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 1.1, 1.03, 0.8 ), gGrass * smoothstep( 0.55, 0.85, gMacro ) * 0.45 ); // drier, strawy patches
      diffuseColor.rgb *= 1.0 - 0.3 * gWet;`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = mix( gGrass * 0.88 + gDirt * 0.96 + gRock * ( 0.6 + 0.32 * gRockD ), 0.3, gWet );`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      #ifndef GROUND_LITE
      {
        vec2 gSoil = mix( texture2D( uDetailN, gUvB ).rg, texture2D( uDetailN, gUvA ).rg, gNear ) * 2.0 - 1.0;
        vec2 gRk = texture2D( uDetailN, vGW.xz * 0.19 ).ba * 2.0 - 1.0;
        vec2 gd = ( gSoil * ( gGrass * 0.3 + gDirt * 0.75 ) + gRk * gRock * 0.9 ) * ( 1.0 - smoothstep( 30.0, 140.0, gDist ) );
        vec3 gT = ( viewMatrix * vec4( 1.0, 0.0, 0.0, 0.0 ) ).xyz, gB = ( viewMatrix * vec4( 0.0, 0.0, 1.0, 0.0 ) ).xyz;
        normal = normalize( normal + ( gT * gd.x + gB * gd.y ) * 0.7 );
      }
      #endif`)
    .replace('#include <aomap_fragment>', `#include <aomap_fragment>
      {
        vec2 guv = groundUV( vGW.xz );
        vec2 gm = mix( vec2( 1.0 ), texture2D( uGroundAO, guv ).rg, groundIn( guv ) );
        float gOcc = gm.r * mix( 0.6, 1.0, clamp( vSurf.w, 0.0, 1.0 ) );
        float gSun = groundSun( vGW.xz, gm.g );
        reflectedLight.indirectDiffuse *= gOcc; reflectedLight.indirectSpecular *= gOcc;
        reflectedLight.directDiffuse *= gSun * mix( 1.0, gOcc, 0.4 ); reflectedLight.directSpecular *= gSun;
      }`)
}

/* ---------------- weathering ---------------- */

const patched = new WeakSet<THREE.Material>()
/** run `inject` after whatever the material already does to its shader, keeping program cache keys distinct */
function chain(m: THREE.Material, inject: (s: Shader) => void, key: string) {
  const prev = m.onBeforeCompile, own = m.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey
  const pk = own ? m.customProgramCacheKey.bind(m) : () => prev.toString() // the default key is the hook's source: take it before the hook is wrapped
  m.onBeforeCompile = (s, r) => { prev.call(m, s, r); inject(s as unknown as Shader) }
  m.customProgramCacheKey = () => pk() + key
  m.needsUpdate = true
}

/**
 * Weathering for lit materials of buildings, bridges, roads and rocks: world-space mottling (triplanar on desktop), grime and
 * contact occlusion at the foot of walls and stones (read from the baked ground maps), rain streaks down vertical faces, a
 * darker, glossier look in the rain. `k` is how weathered (0.2 subtle .. 1 rock); `rock` adds crack normals and contrast.
 */
export function weather(m: THREE.Material, k: number, lite: boolean, rock = false) {
  if (patched.has(m)) return
  const ok = (m as THREE.MeshLambertMaterial).isMeshLambertMaterial || (m as THREE.MeshStandardMaterial).isMeshStandardMaterial || (m as THREE.MeshPhongMaterial).isMeshPhongMaterial
  if (!ok || m.userData.noWeather) return
  const em = (m as THREE.MeshLambertMaterial).emissive
  if ((m.transparent && m.opacity < 0.99) || (em && em.getHex() !== 0)) return // glass, and anything that glows (lamps, windows, crystals), stays clean
  patched.add(m)
  chain(m, (s) => {
    link(s)
    s.vertexShader = 'varying vec3 vWxW;\nvarying vec3 vWxN;\n' + s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      { vec4 wxp = vec4( transformed, 1.0 ); vec3 wxn = objectNormal;
        #ifdef USE_INSTANCING
          wxp = instanceMatrix * wxp; wxn = mat3( instanceMatrix ) * wxn;
        #endif
        vWxW = ( modelMatrix * wxp ).xyz; vWxN = mat3( modelMatrix ) * wxn; }`)
    const defs = `#define WX_K ${k.toFixed(2)}\n#define WX_ROCK ${rock ? '1.0' : '0.0'}\n${lite ? '#define WX_LITE\n' : ''}${rock && !lite ? '#define WX_NORMAL\n' : ''}`
    s.fragmentShader = defs + GROUND_GLSL + 'uniform sampler2D uDetail; uniform sampler2D uDetailN; uniform sampler2D uGroundH; uniform float uWet;\nvarying vec3 vWxW;\nvarying vec3 vWxN;\n' + s.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 wxN = normalize( vWxN );
        vec3 wxT = pow( abs( wxN ), vec3( 3.0 ) ); wxT /= wxT.x + wxT.y + wxT.z;
        #ifdef WX_LITE
          vec4 wxD = texture2D( uDetail, vWxW.xz * 0.6 + vWxW.y * 0.37 );
        #else
          vec4 wxD = texture2D( uDetail, vWxW.zy * 0.6 ) * wxT.x + texture2D( uDetail, vWxW.xz * 0.6 ) * wxT.y + texture2D( uDetail, vWxW.xy * 0.6 ) * wxT.z;
        #endif
        float wxM = texture2D( uDetail, vWxW.xz * 0.04 + vWxW.y * 0.021 ).a;
        diffuseColor.rgb *= 1.0 + ( ( wxD.g - 0.5 ) * 0.3 + ( wxD.b - 0.5 ) * 0.35 * WX_ROCK + ( wxM - 0.5 ) * 0.3 ) * WX_K;
        vec2 wxUv = groundUV( vWxW.xz );
        float wxAbove = vWxW.y - texture2D( uGroundH, wxUv ).r;
        // grime and occlusion where a wall or a stone meets the ground (not on floors and decks, which are the ground)
        float wxFoot = groundIn( wxUv ) * ( 1.0 - smoothstep( 0.0, 1.3, wxAbove ) ) * smoothstep( -0.6, 0.0, wxAbove ) * ( 1.0 - smoothstep( 0.55, 0.9, wxN.y ) );
        diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 0.7, 0.66, 0.58 ), wxFoot * 0.6 * WX_K );
        #ifndef WX_LITE
          float wxStreak = texture2D( uDetail, vec2( dot( vWxW.xz, vec2( 0.71 ) ) * 1.7, vWxW.y * 0.07 ) ).r;
          diffuseColor.rgb *= 1.0 - ( 1.0 - abs( wxN.y ) ) * smoothstep( 0.55, 0.85, wxStreak ) * 0.14 * WX_K;
        #endif
        float wxWet = uWet * ( 0.35 + 0.65 * max( wxN.y, 0.0 ) );
        diffuseColor.rgb *= 1.0 - 0.25 * wxWet;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp( roughnessFactor * ( 0.85 + 0.3 * wxD.g ) * mix( 1.0, 0.45, wxWet ), 0.04, 1.0 );`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        #ifdef WX_NORMAL
        {
          vec2 wxNa = texture2D( uDetailN, vWxW.zy * 0.6 ).ba * 2.0 - 1.0, wxNb = texture2D( uDetailN, vWxW.xz * 0.6 ).ba * 2.0 - 1.0, wxNc = texture2D( uDetailN, vWxW.xy * 0.6 ).ba * 2.0 - 1.0;
          vec3 wxB = vec3( 0.0, wxNa.y, wxNa.x ) * wxT.x + vec3( wxNb.x, 0.0, wxNb.y ) * wxT.y + vec3( wxNc.x, wxNc.y, 0.0 ) * wxT.z;
          normal = normalize( normal + ( viewMatrix * vec4( wxB * 0.55, 0.0 ) ).xyz );
        }
        #endif`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
        { float wxOcc = mix( 1.0, texture2D( uGroundAO, wxUv ).r, wxFoot ); reflectedLight.indirectDiffuse *= wxOcc; reflectedLight.directDiffuse *= mix( 1.0, wxOcc, 0.3 ); }`)
  }, `|wx:${k.toFixed(2)}:${rock ? 1 : 0}:${lite ? 1 : 0}`)
}

/** weather every lit, static mesh material under `root` (skinned bodies, sprites, points and lines are left alone) */
export function weatherAll(root: THREE.Object3D, k: number, lite: boolean, rock = false) {
  root.traverse((o) => {
    const m = o as THREE.Mesh
    if (!m.isMesh || (m as unknown as THREE.SkinnedMesh).isSkinnedMesh) return
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) weather(mat, k, lite, rock)
  })
}
