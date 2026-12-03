import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { rng } from './noise'
import { LAKES, POND, RIVER, RIVER_W, height, pondLevel, waterDepth, waterLevel } from './terrain'

const N_RIPPLES = 8
export interface Water { group: THREE.Group; ripple(x: number, z: number, strength?: number): void; update(t: number): void; sky(sun: THREE.Vector3, horizon: THREE.Color, zenith: THREE.Color, light: number, night: number, glow: THREE.Color): void }

export function buildWater(sun: THREE.Vector3, horizon: THREE.Color, zenith: THREE.Color, fogDensity: number): Water {
  const ripples = Array.from({ length: N_RIPPLES }, () => new THREE.Vector4(0, 0, -100, 0))
  let next = 0
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    uTime: { value: 0 }, uRipples: { value: ripples }, uSun: { value: sun },
    uHorizon: { value: horizon }, uZenith: { value: zenith },
    uShallow: { value: new THREE.Color('#7fd8cf') }, uDeep: { value: new THREE.Color('#1f6a98') },
    uPond: { value: new THREE.Vector3(POND.x, POND.z, POND.r) }, uLight: { value: 1 }, uNight: { value: 0 }, uGlow: { value: new THREE.Color('#ffe6b3') },
  }])
  uniforms.uRipples.value = ripples // merge() copies; keep the live array
  // PART 1 draws only the pond, PART 2 only the river: the two meshes overlap near the outlet, and drawing that water twice would darken it
  const make = (part: number) => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true, uniforms, defines: { PART: part },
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
      uniform float uTime; uniform vec4 uRipples[${N_RIPPLES}]; uniform vec3 uSun, uHorizon, uZenith, uShallow, uDeep, uPond, uGlow; uniform float uLight, uNight;
      varying vec3 vW; varying float vDepth;
      #include <fog_pars_fragment>
      void main() {
        if (vDepth < 0.0) discard;
        vec2 dp = vW.xz - uPond.xy; float pa = atan(dp.y, dp.x);
        float pt = length(dp) / (uPond.z * (1.0 + 0.18 * sin(3.0 * pa + 1.0) + 0.1 * sin(5.0 * pa + 2.0))); // same shape as pondT() in terrain.ts
        if ((PART == 1 && pt >= 1.8) || (PART == 2 && pt < 1.8)) discard;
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
        vec2 sc = floor(R.xz * 38.0 / (R.y + 0.3)); // stars in the water at night
        sky += vec3(step(0.995, fract(sin(dot(sc, vec2(12.9898, 78.233))) * 43758.5453))) * uNight * smoothstep(0.1, 0.4, R.y) * (0.6 + 0.4 * sin(uTime * 2.0 + sc.x));
        float spec = pow(max(dot(R, normalize(uSun)), 0.0), 220.0) * 2.2;
        float dm = smoothstep(0.0, 1.7, vDepth);
        vec3 body = mix(uShallow, uDeep, dm);
        vec3 col = mix(body, sky, fres) + uGlow * spec;
        float foam = smoothstep(0.18, 0.0, vDepth) * (0.5 + 0.5 * sin(q.x * 3.0 + q.y * 2.4 + uTime * 1.5));
        col = mix(col, vec3(1.0), foam * 0.5) * uLight;
        gl_FragColor = vec4(col, smoothstep(0.0, 0.08, vDepth) * mix(0.68, 0.95, dm));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  })
  const pondMat = make(1), riverMat = make(2), lakeMat = make(3) // PART 3: no cut at all (the lakes are their own bodies of water)
  void fogDensity

  const group = new THREE.Group()
  const addGrid = (cx: number, cz: number, half: number, step: number, mat: THREE.Material = pondMat, flat = pondLevel) => {
    const n = Math.round((half * 2) / step) + 1, pos: number[] = [], dep: number[] = [], idx: number[] = []
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = cx - half + i * step, z = cz - half + j * step, w = waterLevel(x, z)
      pos.push(x, w > -1e5 ? w : flat, z); dep.push(w > -1e5 ? w - height(x, z) : -1)
    }
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) { const a = j * n + i; idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1) }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aDepth', new THREE.Float32BufferAttribute(dep, 1)); g.setIndex(idx)
    const m = new THREE.Mesh(g, mat); m.frustumCulled = true; m.renderOrder = 2; group.add(m)
  }
  addGrid(POND.x, POND.z, POND.r * 1.55, 0.7)
  for (const L of LAKES) addGrid(L.x, L.z, L.r * 2.4, 1.2, lakeMat, L.level)
  // river: one ribbon across the channel, so no water is drawn twice
  {
    const across = 2 * RIVER_W * 1.3, n = Math.ceil(across / 0.5) + 1, pos: number[] = [], dep: number[] = [], idx: number[] = []
    RIVER.forEach(([x, z], i) => {
      const [ax, az] = RIVER[Math.max(0, i - 1)], [bx, bz] = RIVER[Math.min(RIVER.length - 1, i + 1)]
      const l = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / l, nz = (bx - ax) / l
      for (let k = 0; k < n; k++) {
        const u = -across / 2 + (k * across) / (n - 1), px = x + nx * u, pz = z + nz * u, w = waterLevel(px, pz)
        pos.push(px, w > -1e5 ? w : height(px, pz), pz); dep.push(w > -1e5 ? w - height(px, pz) : -1)
      }
    })
    for (let j = 0; j < RIVER.length - 1; j++) for (let k = 0; k < n - 1; k++) { const a = j * n + k; idx.push(a, a + 1, a + n, a + 1, a + n + 1, a + n) } // wound to face up
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aDepth', new THREE.Float32BufferAttribute(dep, 1)); g.setIndex(idx)
    const m = new THREE.Mesh(g, riverMat); m.frustumCulled = false; m.renderOrder = 2; group.add(m)
  }

  group.add(buildLotusPond())

  return {
    group,
    ripple(x, z, strength = 1) { ripples[next].set(x, z, uniforms.uTime.value, strength); next = (next + 1) % N_RIPPLES },
    update(t) { uniforms.uTime.value = t },
    sky(s, h, z, light, night, glow) { uniforms.uSun.value.copy(s); uniforms.uHorizon.value.copy(h); uniforms.uZenith.value.copy(z); uniforms.uLight.value = light; uniforms.uNight.value = night; uniforms.uGlow.value.copy(glow) }, // merge() cloned the uniform values, so the atmosphere writes through here
  }
}

/** a lotus blossom: two rings of cupped petals around a golden seed pod (vertex colours; the instance colour tints it) */
function lotusGeometry(open: number) {
  const parts: THREE.BufferGeometry[] = [], col = (g: THREE.BufferGeometry, hex: string, tip?: string) => {
    const a = new THREE.Color(hex), b = new THREE.Color(tip ?? hex), pos = g.attributes.position, c = new Float32Array(pos.count * 3)
    g.computeBoundingBox(); const y0 = g.boundingBox!.min.y, y1 = g.boundingBox!.max.y
    for (let i = 0; i < pos.count; i++) { const k = (pos.getY(i) - y0) / Math.max(1e-3, y1 - y0); const m = a.clone().lerp(b, k); c[i * 3] = m.r; c[i * 3 + 1] = m.g; c[i * 3 + 2] = m.b }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3)); parts.push(g.index ? g.toNonIndexed() : g)
  }
  const ring = (n: number, len: number, tilt: number, r0: number, phase: number, base: string, tip: string) => {
    for (let k = 0; k < n; k++) {
      const g = new THREE.SphereGeometry(1, 6, 4); g.scale(len * 0.42, len * 0.12, len); g.translate(0, 0, len * 0.9) // a petal lying along +z
      g.rotateX(-tilt); g.translate(0, 0, r0); g.rotateY(phase + (k / n) * Math.PI * 2)
      col(g, base, tip)
    }
  }
  ring(9, 0.11, 0.35 + 0.25 * (1 - open), 0.02, 0, '#fbe3ec', '#ee7fa6')
  ring(7, 0.09, 0.75 + 0.35 * (1 - open), 0.015, 0.4, '#fff3f6', '#f59cbc')
  if (open > 0.5) col(new THREE.CylinderGeometry(0.03, 0.022, 0.035, 8).translate(0, 0.03, 0), '#e8c14d', '#f2d46b')
  return mergeGeometries(parts)!
}

/** Lily pads and lotus flowers scattered over the pond (fixed seed, so both partners see the same pond). */
function buildLotusPond() {
  const g = new THREE.Group(), R = rng(31), spots: { x: number; z: number; r: number }[] = []
  for (let i = 0; i < 900 && spots.length < 48; i++) {
    const a = R() * Math.PI * 2, d = Math.sqrt(R()) * POND.r * 1.15, x = POND.x + Math.cos(a) * d, z = POND.z + Math.sin(a) * d
    if (waterLevel(x, z) !== pondLevel || waterDepth(x, z) < 0.3) continue // open pond water only, not the river mouth or the shallows
    const r = 0.26 + R() * 0.2
    if (spots.some((s) => (s.x - x) ** 2 + (s.z - z) ** 2 < (s.r + r + 0.08) ** 2)) continue
    spots.push({ x, z, r })
  }
  // pads: a disc with a notch cut in, in a few greens
  const padGeo = new THREE.CircleGeometry(1, 14, 0.25, Math.PI * 2 - 0.5).rotateX(-Math.PI / 2)
  const pads = new THREE.InstancedMesh(padGeo, new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), spots.length)
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s3 = new THREE.Vector3(), C = new THREE.Color()
  const blooms: { x: number; z: number; s: number; open: boolean; c: string }[] = []
  spots.forEach((s, i) => {
    m4.compose(p.set(s.x, pondLevel + 0.03, s.z), q.setFromEuler(e.set(0, R() * 6.28, 0)), s3.set(s.r, 1, s.r)); pads.setMatrixAt(i, m4)
    pads.setColorAt(i, C.set(['#5ea34a', '#4f9440', '#6fae52'][i % 3]))
    if (R() < 0.6) blooms.push({ x: s.x + (R() - 0.5) * s.r * 0.6, z: s.z + (R() - 0.5) * s.r * 0.6, s: 1.2 + R() * 0.6, open: R() < 0.75, c: R() < 0.7 ? '#ffffff' : R() < 0.5 ? '#ffe9f0' : '#ffd6e6' })
  })
  g.add(pads)
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })
  for (const open of [true, false]) { // full blossoms, and closed buds
    const list = blooms.filter((b) => b.open === open); if (!list.length) continue
    const m = new THREE.InstancedMesh(lotusGeometry(open ? 1 : 0), mat, list.length)
    list.forEach((b, i) => { m4.compose(p.set(b.x, pondLevel + 0.05, b.z), q.setFromEuler(e.set(0, R() * 6.28, 0)), s3.setScalar(b.s * (open ? 1 : 0.8))); m.setMatrixAt(i, m4); m.setColorAt(i, C.set(b.c)) })
    g.add(m)
  }
  return g
}
