import * as THREE from 'three'

/** Depth of field for photo mode only: the scene is drawn once into an HDR target with a depth texture, then a disc blur
 *  sized by each pixel's distance from the focus plane is drawn to the canvas (with the usual tone mapping). The game's own
 *  frames never pay for it; the targets are made on the first photo and resized as needed. */
export class PhotoDof {
  private rt: THREE.WebGLRenderTarget | null = null
  private quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private size = new THREE.Vector2()

  constructor() {
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: { tColor: { value: null }, tDepth: { value: null }, uNear: { value: 0.1 }, uFar: { value: 1000 }, uFocus: { value: 5 }, uRange: { value: 2 }, uMax: { value: 10 }, uPx: { value: new THREE.Vector2() } },
      depthTest: false, depthWrite: false,
      vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tColor, tDepth; uniform float uNear, uFar, uFocus, uRange, uMax; uniform vec2 uPx; varying vec2 vUv;
        float dist(vec2 uv) { float z = texture2D(tDepth, uv).x * 2.0 - 1.0; return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear)); }
        float coc(float d) { return clamp((abs(d - uFocus) - uRange * 0.5) / (d * 0.6 + 1.0), 0.0, 1.0) * uMax; }
        void main() {
          float c0 = coc(dist(vUv));
          vec4 sum = vec4(texture2D(tColor, vUv).rgb, 1.0);
          for (int i = 1; i < 40; i++) { // golden-angle disc
            float r = sqrt(float(i) / 40.0), a = float(i) * 2.39996;
            vec2 o = vec2(cos(a), sin(a)) * r * c0 * uPx;
            float cs = coc(dist(vUv + o));
            float w = smoothstep(r * c0 - 1.0, r * c0 + 1.0, cs + 0.5); // a sharp subject in front never smears onto its blurred background
            sum += vec4(texture2D(tColor, vUv + o).rgb * w, w);
          }
          gl_FragColor = vec4(sum.rgb / sum.a, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }))
  }

  /** draw one frame of `scene` to the canvas, sharp at `focus` metres from the camera */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, focus: number) {
    renderer.getDrawingBufferSize(this.size)
    const w = this.size.x, h = this.size.y
    if (!this.rt || this.rt.width !== w || this.rt.height !== h) {
      this.rt?.dispose()
      this.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(w, h) })
    }
    renderer.setRenderTarget(this.rt); renderer.render(scene, camera); renderer.setRenderTarget(null)
    const u = this.quad.material.uniforms
    u.tColor.value = this.rt.texture; u.tDepth.value = this.rt.depthTexture
    u.uNear.value = camera.near; u.uFar.value = camera.far; u.uFocus.value = focus; u.uRange.value = Math.max(1.2, focus * 0.25)
    u.uMax.value = h * 0.012; u.uPx.value.set(1 / w, 1 / h)
    renderer.render(this.quad, this.cam)
  }
}
