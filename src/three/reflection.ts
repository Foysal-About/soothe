import * as THREE from 'three'

/**
 * A planar reflection for the water: the scene drawn once more from the camera mirrored under a horizontal plane, into a small
 * render target, with the near plane bent onto the water (oblique clipping, as in three's Reflector) so nothing under the
 * surface gets in the way. The pond, the river and the lakes all sample it; water at another height falls back to its
 * painted sky (water.ts).
 *
 * Cheap where it can be: a fraction of the screen's resolution, the previous frame's sun shadow map (no second shadow pass),
 * the detail layer (grass) skipped, and the target flagged like an XR target so every material renders with the screen's own
 * tone mapping and colour space. That keeps the pass on the shader programs already compiled for the screen (a plain render
 * target would compile a second variant of every material: a long hitch the first time water came into view). The pixels
 * are therefore sRGB-encoded; water.ts decodes them. The internal format is forced to plain RGBA8 so the GPU doesn't encode
 * them a second time.
 */
export class PlanarReflection {
  readonly rt: THREE.WebGLRenderTarget
  /** world position to reflection texture coordinates (after the divide by w) */
  readonly matrix = new THREE.Matrix4()
  private cam = new THREE.PerspectiveCamera()
  private size = new THREE.Vector2()
  private plane = new THREE.Plane(); private clip = new THREE.Vector4(); private q = new THREE.Vector4()
  private f = new THREE.Vector3(); private u = new THREE.Vector3(); private t = new THREE.Vector3()
  private bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)

  constructor() {
    this.rt = new THREE.WebGLRenderTarget(16, 16, { depthBuffer: true, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter })
    this.rt.texture.colorSpace = THREE.SRGBColorSpace
    this.rt.texture.internalFormat = 'RGBA8'
    Object.assign(this.rt, { isXRRenderTarget: true })
    this.cam.layers.set(0) // the main camera also sees the detail layer; the mirror doesn't
  }

  /** draw the reflection for a water plane at height `y`, at `scale` of the canvas resolution; `hide` (the water itself) is left out */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, y: number, scale: number, hide: THREE.Object3D[]) {
    renderer.getDrawingBufferSize(this.size)
    const w = Math.max(64, Math.round(this.size.x * scale)), h = Math.max(64, Math.round(this.size.y * scale))
    if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h)
    camera.updateMatrixWorld()
    const c = this.cam, p = camera.position
    // mirror the camera's position, view direction and up across the plane
    this.f.set(0, 0, -1).applyQuaternion(camera.quaternion); this.f.y = -this.f.y
    this.u.set(0, 1, 0).applyQuaternion(camera.quaternion); this.u.y = -this.u.y
    c.position.set(p.x, 2 * y - p.y, p.z); c.up.copy(this.u); c.lookAt(this.t.copy(c.position).add(this.f))
    c.near = camera.near; c.far = camera.far; c.updateMatrixWorld()
    c.projectionMatrix.copy(camera.projectionMatrix)
    this.matrix.copy(this.bias).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse)
    // oblique near plane on the water (Lengyel), so what lies below the surface is clipped away
    this.plane.set(new THREE.Vector3(0, 1, 0), -y).applyMatrix4(c.matrixWorldInverse)
    this.clip.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant)
    const e = c.projectionMatrix.elements, q = this.q
    q.x = (Math.sign(this.clip.x) + e[8]) / e[0]; q.y = (Math.sign(this.clip.y) + e[9]) / e[5]; q.z = -1; q.w = (1 + e[10]) / e[14]
    this.clip.multiplyScalar(2 / this.clip.dot(q))
    e[2] = this.clip.x; e[6] = this.clip.y; e[10] = this.clip.z + 1; e[14] = this.clip.w
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert()

    const vis = hide.map((o) => o.visible), auto = renderer.shadowMap.autoUpdate, prev = renderer.getRenderTarget()
    for (const o of hide) o.visible = false
    renderer.shadowMap.autoUpdate = false // last frame's sun shadows are fine in a ripply mirror
    try {
      renderer.setRenderTarget(this.rt)
      renderer.render(scene, c)
    } finally {
      renderer.setRenderTarget(prev); renderer.shadowMap.autoUpdate = auto
      hide.forEach((o, i) => { o.visible = vis[i] })
    }
  }

  dispose() { this.rt.dispose() }
}
