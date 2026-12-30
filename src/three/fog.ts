import * as THREE from 'three'

/**
 * The scene fog, made atmospheric: three's FogExp2 chunk is replaced once, for every material that draws fog (the built-in
 * ones and the water and grass shaders, which merge UniformsLib.fog). Two things are added:
 *  - height fog: the density thins with altitude, integrated along the view ray, so valleys and lake basins stay hazy while
 *    hill tops and the view from the air clear up;
 *  - in-scattering: fog looking toward the sun glows with the sun's colour (forward scattering), so distant hills melt into
 *    the bright horizon at sunrise and sunset instead of into a flat grey.
 * The uniform values are plain objects shared by reference: UniformsUtils.clone copies only three's own math types, so every
 * material keeps pointing at these and one write per frame reaches them all. A shader without the uniforms reads zeros,
 * which is plain FogExp2 again.
 */
export const FOG_FX = {
  /** direction toward the sun (unit) */
  sun: { x: 0, y: 1, z: 0 },
  /** colour added to the fog toward the sun (linear, already scaled by strength) */
  scatter: { x: 0, y: 0, z: 0 },
  /** x: height falloff (1/m), y: reference height (m), z: how much of the density follows height (0 = plain fog) */
  height: { x: 0, y: 0, z: 0 },
}

let done = false
export function installFog() {
  if (done) return; done = true
  const C = THREE.ShaderChunk
  C.fog_pars_vertex = /* glsl */`
#ifdef USE_FOG
	varying float vFogDepth;
	varying vec3 vFogWorld;
#endif
`
  // camera to vertex in world space: the view matrix's rotation is orthonormal, so its transpose undoes it
  C.fog_vertex = /* glsl */`
#ifdef USE_FOG
	vFogDepth = - mvPosition.z;
	vFogWorld = transpose( mat3( viewMatrix ) ) * mvPosition.xyz;
#endif
`
  C.fog_pars_fragment = /* glsl */`
#ifdef USE_FOG
	uniform vec3 fogColor;
	uniform vec3 fogSun;
	uniform vec3 fogScatter;
	uniform vec3 fogHeight;
	varying float vFogDepth;
	varying vec3 vFogWorld;
	#ifdef FOG_EXP2
		uniform float fogDensity;
	#else
		uniform float fogNear;
		uniform float fogFar;
	#endif
#endif
`
  C.fog_fragment = /* glsl */`
#ifdef USE_FOG
	#ifdef FOG_EXP2
		float fogDist = length( vFogWorld );
		float fogDen = fogDensity;
		if ( fogHeight.z > 0.0 ) {
			float fh0 = clamp( cameraPosition.y - fogHeight.y, -40.0, 400.0 );
			float ft = clamp( fogHeight.x * vFogWorld.y, -20.0, 20.0 );
			float favg = exp( - fogHeight.x * fh0 ) * ( abs( ft ) > 1e-3 ? ( 1.0 - exp( - ft ) ) / ft : 1.0 - 0.5 * ft );
			fogDen *= mix( 1.0, clamp( favg, 0.0, 3.0 ), fogHeight.z );
		}
		float fogFactor = 1.0 - exp( - fogDen * fogDen * fogDist * fogDist );
	#else
		float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
	#endif
	float fogMu = max( dot( vFogWorld, fogSun ) / max( length( vFogWorld ), 1e-3 ), 0.0 );
	vec3 fogCol = fogColor + fogScatter * ( pow( fogMu, 8.0 ) * 0.7 + fogMu * fogMu * 0.3 );
	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogCol, fogFactor );
#endif
`
  const add = (u: Record<string, THREE.IUniform>) => {
    if (!u.fogColor) return
    u.fogSun = { value: FOG_FX.sun }; u.fogScatter = { value: FOG_FX.scatter }; u.fogHeight = { value: FOG_FX.height }
  }
  add(THREE.UniformsLib.fog as unknown as Record<string, THREE.IUniform>)
  for (const k in THREE.ShaderLib) add((THREE.ShaderLib as unknown as Record<string, { uniforms: Record<string, THREE.IUniform> }>)[k].uniforms)
}
installFog()
