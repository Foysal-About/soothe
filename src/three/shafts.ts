import * as THREE from 'three'
import { SUN_DIR } from './sky'

/**
 * Sunbeams through the woods: soft additive light shafts slanting down along the sun from gaps in the canopies near the camera.
 * A cheap stand-in for volumetric light (no ray marching, no extra pass): one instanced draw of camera-facing ribbons, each
 * turned about its own axis toward the viewer, brightest when you look toward the sun (forward scattering), fading out up
 * close, far off, and wherever the canopy is thin. The atmosphere sets how strong they are (low sun and mist bring them
 * out; rain, storms and night all but remove them).
 */
export class Shafts {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>
  private aP: THREE.InstancedBufferAttribute; private aW: THREE.InstancedBufferAttribute
  private dense: number[] = [] // indices of canopies with neighbours close by (woods, not a lone tree)
  private at = new THREE.Vector3(1e9, 0, 1e9)
  private max: number
  private lim = 0
  /** how many beams at most on this quality step (0 hides them) */
  set limit(n: number) { n = Math.min(this.max, n); if (n !== this.lim) { this.lim = n; this.at.set(1e9, 0, 1e9) } }
  private canopies: { x: number; y: number; z: number; r: number }[]
  private ground: (x: number, z: number) => number

  constructor(canopies: { x: number; y: number; z: number; r: number }[], ground: (x: number, z: number) => number, max: number) {
    this.max = max; this.canopies = canopies; this.ground = ground
    const g = new THREE.InstancedBufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3)); g.setIndex([0, 1, 2, 1, 3, 2])
    this.aP = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); this.aW = new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2)
    g.setAttribute('aP', this.aP); g.setAttribute('aW', this.aW); g.instanceCount = 0
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide,
      uniforms: { uSun: { value: SUN_DIR }, uColor: { value: new THREE.Color() }, uK: { value: 0 }, uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec4 aP; attribute vec2 aW; uniform vec3 uSun; uniform float uTime;
        varying vec2 vUv; varying float vA; varying vec3 vView;
        void main() {
          vec3 axis = -normalize(uSun);
          vec3 mid = aP.xyz + axis * aP.w * 0.5;
          vec3 toCam = cameraPosition - mid;
          vec3 side = cross(axis, toCam); side /= max(length(side), 1e-4);
          vec3 p = aP.xyz + axis * (position.y * aP.w) + side * position.x * aW.x * (0.7 + 0.7 * position.y); // widens as it falls
          float d = length(toCam);
          vA = smoothstep(3.0, 9.0, d) * (1.0 - smoothstep(32.0, 52.0, d)) * (0.65 + 0.35 * sin(uTime * 0.23 + aW.y * 6.283));
          vUv = position.xy; vView = p - cameraPosition;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uSun, uColor; uniform float uK; varying vec2 vUv; varying float vA; varying vec3 vView;
        void main() {
          float across = 1.0 - vUv.x * vUv.x; across *= across;
          float along = smoothstep(0.0, 0.18, vUv.y) * (1.0 - smoothstep(0.5, 1.0, vUv.y));
          float phase = 0.3 + 0.7 * pow(max(dot(normalize(vView), normalize(uSun)), 0.0), 3.0);
          gl_FragColor = vec4(uColor * across * along * vA * uK * phase, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = 4; this.mesh.visible = false
    // woods: a canopy with at least two others within 9 m (a 10 m cell grid keeps this quick)
    const cell = new Map<number, number[]>(), key = (x: number, z: number) => Math.floor(x / 10) * 8192 + Math.floor(z / 10)
    canopies.forEach((c, i) => { const k = key(c.x, c.z); let l = cell.get(k); if (!l) cell.set(k, l = []); l.push(i) })
    canopies.forEach((c, i) => {
      let n = 0
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const j of cell.get(key(c.x + dx * 10, c.z + dz * 10)) ?? []) if (j !== i && (canopies[j].x - c.x) ** 2 + (canopies[j].z - c.z) ** 2 < 81) n++
      if (n >= 2) this.dense.push(i)
    })
  }

  /** `k` 0..1 how strong (from the atmosphere), `color` the sunlight; re-seats the beams when the camera has moved a few metres */
  update(cam: THREE.Vector3, t: number, k: number, color: THREE.Color) {
    const u = this.mesh.material.uniforms
    u.uK.value = k; u.uTime.value = t; u.uColor.value.copy(color)
    this.mesh.visible = k > 0.01 && this.lim > 0 && this.dense.length > 0
    if (!this.mesh.visible || cam.distanceToSquared(this.at) < 36) return
    this.at.copy(cam)
    const sd = SUN_DIR.clone().normalize(), el = Math.max(0.2, sd.y), near: number[] = []
    for (const i of this.dense) { const c = this.canopies[i], d = (c.x - cam.x) ** 2 + (c.z - cam.z) ** 2; if (d < 46 * 46) near.push(i) }
    // the same beams from the same trees every time (hashed by index), nearest first
    near.sort((a, b) => ((this.canopies[a].x - cam.x) ** 2 + (this.canopies[a].z - cam.z) ** 2) - ((this.canopies[b].x - cam.x) ** 2 + (this.canopies[b].z - cam.z) ** 2))
    let n = 0
    for (const i of near) {
      if (n >= this.lim) break
      const h = Math.sin(i * 127.1 + 311.7) * 43758.5453 - Math.floor(Math.sin(i * 127.1 + 311.7) * 43758.5453)
      if (h > 0.55) continue // not every tree lets a beam through
      const c = this.canopies[i], a = h * 11.4, off = c.r * (0.45 + h * 0.6)
      const x = c.x + Math.cos(a) * off, z = c.z + Math.sin(a) * off, y = c.y - c.r * 0.25 // from inside the foliage, so the beam never shows against the sky
      const len = Math.min(24, Math.max(4, (y - this.ground(x, z)) / el))
      this.aP.setXYZW(n, x, y, z, len); this.aW.setXY(n, 0.35 + h * 1.3, h); n++
    }
    this.aP.needsUpdate = this.aW.needsUpdate = true
    this.mesh.geometry.instanceCount = n
  }
}
