import * as THREE from 'three'
import { height, slope, waterDepth } from './terrain'

/** The picnic blanket: gingham cloth, a basket and two cups. One at a time, drawn locally on both screens. */
export class Picnic {
  readonly group = new THREE.Group()
  private tex: THREE.CanvasTexture
  constructor() {
    const c = document.createElement('canvas'); c.width = c.height = 128
    const x = c.getContext('2d')!; x.fillStyle = '#fbf4e4'; x.fillRect(0, 0, 128, 128)
    x.fillStyle = 'rgba(226,84,104,.7)'; for (let i = 0; i < 128; i += 32) { x.fillRect(i, 0, 16, 128); x.fillRect(0, i, 128, 16) }
    this.tex = new THREE.CanvasTexture(c); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.wrapS = this.tex.wrapT = THREE.RepeatWrapping; this.tex.repeat.set(3, 2.2)
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.9).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: this.tex }))
    cloth.receiveShadow = true
    const wood = new THREE.MeshLambertMaterial({ color: '#b98a55' })
    const basket = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.28, 0.36), wood); basket.position.set(0.7, 0.15, -0.5)
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.025, 6, 12, Math.PI), wood); handle.position.set(0.7, 0.29, -0.5)
    const cupG = new THREE.CylinderGeometry(0.06, 0.05, 0.1, 10), cupM = new THREE.MeshLambertMaterial({ color: '#f2efe6' })
    const a = new THREE.Mesh(cupG, cupM), b = new THREE.Mesh(cupG, cupM); a.position.set(-0.2, 0.06, 0.1); b.position.set(0.05, 0.06, 0.2)
    const apple = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), new THREE.MeshLambertMaterial({ color: '#d9433f' })); apple.position.set(-0.05, 0.08, -0.25)
    for (const m of [basket, handle, a, b, apple]) { m.castShadow = true; this.group.add(m) }
    this.group.add(cloth); this.group.visible = false
  }
  /** a flat, dry spot? */
  static ok(x: number, z: number) {
    return waterDepth(x, z) < 0.05 && [[1.3, 0.95], [-1.3, 0.95], [1.3, -0.95], [-1.3, -0.95]].every(([dx, dz]) => slope(x + dx, z + dz) < 0.3 && waterDepth(x + dx, z + dz) < 0.05)
  }
  place(x: number, z: number) { this.group.position.set(x, Math.max(height(x, z), height(x + 1.3, z + 0.95), height(x - 1.3, z + 0.95), height(x + 1.3, z - 0.95), height(x - 1.3, z - 0.95)) + 0.03, z); this.group.visible = true }
  clear() { this.group.visible = false }
  dispose() { this.tex.dispose() }
}
