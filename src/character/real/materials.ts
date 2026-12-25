import * as THREE from 'three'
import { iris, leather, strands, weave } from './textures'

// Red's materials. Skin, cloth and hair are MeshPhysicalMaterials with small shader patches: detail is computed from the
// rest (bind) position, so it sticks to the body as it moves and needs no UV layout. Built per rig: the partner's away
// ghost fades a rig's own materials.

const NOISE = /* glsl */ `
float rh3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float rvn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(rh3(i), rh3(i + vec3(1,0,0)), f.x), mix(rh3(i + vec3(0,1,0)), rh3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(rh3(i + vec3(0,0,1)), rh3(i + vec3(1,0,1)), f.x), mix(rh3(i + vec3(0,1,1)), rh3(i + vec3(1,1,1)), f.x), f.y), f.z); }
vec3 rPerturb(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection) {
  vec3 vSigmaX = normalize(dFdx(surf_pos)); vec3 vSigmaY = normalize(dFdy(surf_pos));
  vec3 R1 = cross(vSigmaY, surf_norm); vec3 R2 = cross(surf_norm, vSigmaX);
  float fDet = dot(vSigmaX, R1) * faceDirection;
  vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
  return normalize(abs(fDet) * surf_norm - vGrad);
}`

/** light that enters skin and comes out nearby: diffuse wraps past the terminator with a warm red edge, instead of a hard line */
const SSS = /* glsl */ `
	#ifdef R_SSS
		float rNl = dot( geometryNormal, directLight.direction );
		vec3 rWrap = directLight.color * saturate( ( rNl + 0.38 ) / 1.38 );
		vec3 rEdge = directLight.color * vec3( 0.42, 0.11, 0.05 ) * smoothstep( -0.38, 0.05, rNl ) * ( 1.0 - smoothstep( 0.05, 0.55, rNl ) );
		reflectedLight.directDiffuse += ( rWrap + rEdge ) * diffuseBRDF * ( 1.0 - F );
	#else
		reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );
	#endif`

const restVarying = (s: THREE.WebGLProgramParametersWithUniforms) => {
  s.vertexShader = s.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vRest;\nvarying vec3 vRestN;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position; vRestN = normal;')
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest;\nvarying vec3 vRestN;\n' + NOISE)
}

export interface SkinMat extends THREE.MeshPhysicalMaterial { userData: { blush: { value: number }; head: { value: THREE.Vector3 }; f: { value: number }; lip: { value: THREE.Color } } }

/**
 * Skin: painted vertex colours (lips, cheeks, knuckles, nails), per-vertex roughness (glossier lips and nose), soft
 * mottling, pore-scale bumps that fade with distance, peach-fuzz sheen at grazing angles and the wrap-scatter above.
 */
export function skinMat(head: THREE.Vector3, f: number, lipCol: string): SkinMat {
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.55, sheen: 0.32, sheenColor: new THREE.Color('#ff9b85'), sheenRoughness: 0.55, specularIntensity: 0.55 }) as SkinMat
  const u = { blush: { value: 0.3 }, head: { value: head.clone() }, f: { value: f }, lip: { value: new THREE.Color(lipCol) } }
  m.userData = u
  m.onBeforeCompile = (s) => {
    restVarying(s); Object.assign(s.uniforms, { uBlush: u.blush, uHead: u.head, uF: u.f, uLip: u.lip })
    s.defines = { ...s.defines, R_SSS: '' }
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aSkin;\nvarying vec3 vSkin;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSkin = aSkin;')
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSkin;\nuniform float uBlush; uniform vec3 uHead; uniform float uF; uniform vec3 uLip;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float mot = rvn(vRest * 38.0) * 0.6 + rvn(vRest * 160.0) * 0.4;
        diffuseColor.rgb *= 0.95 + mot * 0.1;
        // the face, painted per pixel in head space so the lip line and nostrils stay crisp at any mesh density
        vec3 hp = (vRest - uHead) / uF;
        float lu = abs(hp.x) / 0.0208, dy = hp.y - (-0.0358 - 0.0009 * lu * lu), w1 = sqrt(max(0.0, 1.0 - lu * lu));
        float lup = 0.0082 * pow(w1, 1.1) + 0.0007 * exp(-pow((abs(hp.x) - 0.0045) / 0.0025, 2.0)) - 0.0011 * exp(-pow(hp.x / 0.002, 2.0));
        float ldn = 0.0094 * pow(w1, 1.2), laa = fwidth(dy) + 1e-5;
        float lip = smoothstep(-laa, laa, min(lup - dy, dy + ldn)) * step(lu, 1.0) * smoothstep(0.082, 0.09, hp.z);
        float seam = (1.0 - smoothstep(0.0002, 0.0002 + 1.5 * laa, abs(dy))) * (1.0 - smoothstep(0.96, 1.04, lu)) * smoothstep(0.088, 0.095, hp.z);
        float nos = 1.0 - smoothstep(0.7, 1.05, length(vec3(abs(hp.x) - 0.0062, hp.y + 0.0112, hp.z - 0.1025) / vec3(0.0031, 0.0018, 0.0042)));
        vec3 bq = vec3(abs(hp.x) - 0.042, hp.y + 0.006, hp.z - 0.066);
        float bl = exp(-dot(bq, bq) / (2.0 * 0.0165 * 0.0165));
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.07, 0.8, 0.78), bl * uBlush);
        diffuseColor.rgb = mix(diffuseColor.rgb, uLip * (0.92 + 0.08 * rvn(vRest * 900.0)), lip * 0.85);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.08, 0.08), max(seam * 0.8, nos * 0.9));
        float sfade = 1.0 - smoothstep(0.5, 1.5, length(fwidth(vRest)) * 3200.0);
        float stub = vSkin.z * mix(0.55, 0.25 + 0.75 * smoothstep(0.3, 0.7, rvn(vRest * 3200.0)), sfade);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.58, 0.58, 0.62), stub * 0.75);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(vSkin.x * (0.9 + 0.2 * rvn(vRest * 120.0)), 0.3, lip);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { float pz = rvn(vRest * 1300.0) * 0.6 + rvn(vRest * 3100.0) * 0.4;
          float fade = 1.0 - smoothstep(0.5, 1.5, length(fwidth(vRest)) * 1300.0);
          normal = rPerturb(-vViewPosition, normal, vec2(dFdx(pz), dFdy(pz)) * 0.0011 * fade, faceDirection); }`)
      .replace('reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );', SSS)
  }
  m.customProgramCacheKey = () => 'red-skin'
  return m
}

export type Weave = 'plain' | 'twill' | 'knit' | 'leather'
/**
 * Cloth: a woven bump and an optional print, both projected three ways from the rest position (no seams, no UVs), and
 * sheen for the soft glow cloth has at grazing light. `tile` is the print repeat in metres.
 */
export function clothMat(color: string, kind: Weave, opts: { map?: THREE.Texture; tile?: number; weaveTile?: number; rough?: number; sheen?: number; bump?: number; side?: THREE.Side } = {}): THREE.MeshPhysicalMaterial {
  const leatherK = kind === 'leather'
  const m = new THREE.MeshPhysicalMaterial({
    color, roughness: opts.rough ?? (leatherK ? 0.48 : 0.86), sheen: opts.sheen ?? (leatherK ? 0 : 0.6), sheenColor: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.35), sheenRoughness: 0.7,
    map: opts.map ?? null, side: opts.side ?? THREE.FrontSide, specularIntensity: leatherK ? 0.7 : 0.35,
  })
  const bumpT = leatherK ? leather() : weave(kind as 'plain'), u = { uBumpT: { value: bumpT }, uTile: { value: 1 / (opts.tile ?? 0.14) }, uWT: { value: 1 / (opts.weaveTile ?? (kind === 'knit' ? 0.05 : leatherK ? 0.09 : 0.03)) }, uBumpS: { value: opts.bump ?? (leatherK ? 0.0006 : 0.0009) } }
  m.onBeforeCompile = (s) => {
    restVarying(s); Object.assign(s.uniforms, u)
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uBumpT; uniform float uTile; uniform float uWT; uniform float uBumpS;\nvec3 triW(vec3 n){ vec3 w = pow(abs(normalize(n)), vec3(6.0)); return w / (w.x + w.y + w.z); }\nvec4 tri(sampler2D t, vec3 p, vec3 w){ return texture2D(t, p.zy) * w.x + texture2D(t, p.xz) * w.y + texture2D(t, p.xy) * w.z; }')
      .replace('#include <map_fragment>', `
        #ifdef USE_MAP
          diffuseColor *= tri(map, vRest * uTile, triW(vRestN));
        #endif`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { float hb = tri(uBumpT, vRest * uWT, triW(vRestN)).r;
          normal = rPerturb(-vViewPosition, normal, vec2(dFdx(hb), dFdy(hb)) * uBumpS * 60.0 * (1.0 - smoothstep(0.6, 2.0, length(fwidth(vRest)) * uWT * 8.0)), faceDirection); }`)
  }
  m.customProgramCacheKey = () => 'red-cloth:' + (m.map ? 'map' : 'plain')
  return m
}

export interface HairMat extends THREE.MeshPhysicalMaterial { userData: { sway: { value: THREE.Vector3 }; wind: { value: THREE.Vector3 }; time: { value: number } } }
/**
 * Hair cards: strand texture with alpha test, root-to-tip colour on the vertices, an anisotropic highlight running across
 * the strands (the band of light real hair has), and tips that sway: `sway` is the spring offset from head motion (head
 * space, metres at a tip), `wind` the gust. Roots never move.
 */
export function hairMat(): HairMat {
  const m = new THREE.MeshPhysicalMaterial({
    map: strands(), alphaTest: 0.4, alphaToCoverage: true, vertexColors: true, side: THREE.DoubleSide, roughness: 0.48, metalness: 0,
    sheen: 0.3, sheenColor: new THREE.Color('#ffe6c8'), sheenRoughness: 0.45, specularIntensity: 0.45,
  }) as HairMat
  const sway = { value: new THREE.Vector3() }, wind = { value: new THREE.Vector3() }, time = { value: 0 }
  m.userData = { sway, wind, time }
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uSway: sway, uWind: wind, uTime: time })
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aTip; uniform vec3 uSway; uniform vec3 uWind; uniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        { float tw = pow(aTip.x, 1.5);
          float fl = sin(uTime * 2.1 + aTip.y * 6.283) * 0.6 + sin(uTime * 3.7 + aTip.y * 11.0) * 0.4;
          transformed += (uSway + uWind * (0.65 + 0.35 * fl)) * tw; }`)
  }
  m.customProgramCacheKey = () => 'red-hair'
  return m
}
/** shadow pass for hair: the same alpha cut-out and the same sway, so the shadow matches the cards */
export function hairDepth(h: HairMat): THREE.MeshDepthMaterial {
  const d = new THREE.MeshDepthMaterial({ map: h.map, alphaTest: h.alphaTest, depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide })
  d.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uSway: h.userData.sway, uWind: h.userData.wind, uTime: h.userData.time })
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aTip; uniform vec3 uSway; uniform vec3 uWind; uniform float uTime;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += (uSway + uWind) * pow(aTip.x, 1.5);')
  }
  return d
}

/** the eye: planar-mapped iris on a wet clearcoat, a touch of light from within so it never goes dead in shade */
export const eyeMat = (col: string) => new THREE.MeshPhysicalMaterial({ map: iris(col), roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.04, specularIntensity: 0.4, emissive: '#ffffff', emissiveMap: iris(col), emissiveIntensity: 0.06 })
export const plain = (color: string, rough = 0.6, extra: THREE.MeshPhysicalMaterialParameters = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: rough, ...extra })
