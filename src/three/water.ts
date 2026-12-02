import * as THREE from 'three'
import { POND, STREAM, height, pondLevel, waterLevel } from './terrain'

const N_RIPPLES = 8
export interface Water { group: THREE.Group; ripple(x: number, z: number, strength?: number): void; update(t: number): void }

export function buildWater(sun: THREE.Vector3, horizon: THREE.Color, zenith: THREE.Color, fogDensity: number): Water {
  const ripples = Array.from({ length: N_RIPPLES }, () => new THREE.Vector4(0, 0, -100, 0))
  let next = 0
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 }, uRipples: { value: ripples }, uSun: { value: sun },
      uHorizon: { value: horizon }, uZenith: { value: zenith },
      uShallow: { value: new THREE.Color('#7fd8cf') }, uDeep: { value: new THREE.Color('#1f6a98') },
    }]),
    vertexShader: /* glsl */ `
      attribute float aDepth; varying vec3 vW; varying float vDepth; uniform float uTime;
      #include <fog_pars_vertex>
      void main() {
        vec3 p = position;
        p.y += (sin(p.x * 0.6 + uTime * 1.1) + sin(p.z * 0.8 + uTime * 0.9)) * 0.012;
        vW = p; vDepth = aDepth;
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec4 uRipples[${N_RIPPLES}]; uniform vec3 uSun, uHorizon, uZenith, uShallow, uDeep;
      varying vec3 vW; varying float vDepth;
      #include <fog_pars_fragment>
      void main() {
        if (vDepth < 0.0) discard;
        vec2 q = vW.xz;
        vec3 V = normalize(cameraPosition - vW);
        float a = q.x * 1.7 + uTime * 0.9, b = q.x * 0.6 + q.y * 1.3 - uTime * 0.7, c = q.y * 1.9 - uTime * 1.1;
        vec2 g = vec2(cos(a) * 0.09 + cos(b) * 0.07, cos(c) * 0.09 + cos(b) * 0.09) + vec2(cos(q.y * 3.1 + uTime * 1.7), cos(q.x * 2.7 - uTime * 1.3)) * 0.025;
        for (int i = 0; i < ${N_RIPPLES}; i++) {
          vec4 r = uRipples[i]; float age = uTime - r.z;
          if (age > 0.0 && age < 7.0) {
            vec2 dd = q - r.xy; float d = length(dd), front = age * 1.9;
            float env = exp(-abs(d - front) * 1.5) * exp(-age * 0.5);
            g += normalize(dd + 1e-4) * cos((d - front) * 9.0) * env * r.w * 0.4;
          }
        }
        vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
        float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0) * 0.85 + 0.05;
        vec3 R = reflect(-V, N);
        vec3 sky = mix(uHorizon, uZenith, pow(clamp(R.y, 0.0, 1.0), 0.5));
        float cl = smoothstep(0.35, 0.8, sin(R.x * 5.0 / (R.y + 0.35) + uTime * 0.04) * sin(R.z * 4.0 / (R.y + 0.35) - uTime * 0.03) * 0.5 + 0.5);
        sky = mix(sky, vec3(1.0, 0.97, 0.92), cl * 0.35 * smoothstep(0.0, 0.3, R.y));
        float spec = pow(max(dot(R, normalize(uSun)), 0.0), 220.0) * 2.2;
        float dm = smoothstep(0.0, 1.7, vDepth);
        vec3 body = mix(uShallow, uDeep, dm);
        vec3 col = mix(body, sky, fres) + vec3(1.0, 0.9, 0.7) * spec;
        float foam = smoothstep(0.18, 0.0, vDepth) * (0.5 + 0.5 * sin(q.x * 3.0 + q.y * 2.4 + uTime * 1.5));
        col = mix(col, vec3(1.0), foam * 0.5);
        gl_FragColor = vec4(col, smoothstep(0.0, 0.08, vDepth) * mix(0.68, 0.95, dm));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  })
  void fogDensity

  const group = new THREE.Group()
  const addGrid = (cx: number, cz: number, half: number, step: number) => {
    const n = Math.round((half * 2) / step) + 1, pos: number[] = [], dep: number[] = [], idx: number[] = []
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = cx - half + i * step, z = cz - half + j * step, w = waterLevel(x, z)
      pos.push(x, w > -1e5 ? w : pondLevel, z); dep.push(w > -1e5 ? w - height(x, z) : -1)
    }
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = j * n + i; idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1) }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aDepth', new THREE.Float32BufferAttribute(dep, 1)); g.setIndex(idx)
    const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.renderOrder = 2; group.add(m)
  }
  addGrid(POND.x, POND.z, POND.r * 1.55, 0.7)
  // stream: overlapping grids along the channel
  for (let i = 0; i < STREAM.length; i += 7) addGrid(STREAM[i][0], STREAM[i][1], 7.5, 0.5)

  // lily pads
  const pads = new THREE.InstancedMesh(new THREE.CircleGeometry(0.34, 10).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#5ea34a', side: THREE.DoubleSide }), 16)
  const m4 = new THREE.Matrix4()
  for (let i = 0; i < 16; i++) {
    const a = i * 2.4, d = 3 + (i % 5) * 1.6
    m4.compose(new THREE.Vector3(POND.x + Math.cos(a) * d, pondLevel + 0.03, POND.z + Math.sin(a) * d), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, i, 0)), new THREE.Vector3(0.8 + (i % 3) * 0.3, 1, 0.8 + (i % 3) * 0.3))
    pads.setMatrixAt(i, m4)
  }
  group.add(pads)

  return {
    group,
    ripple(x, z, strength = 1) { ripples[next].set(x, z, mat.uniforms.uTime.value, strength); next = (next + 1) % N_RIPPLES },
    update(t) { mat.uniforms.uTime.value = t },
  }
}
