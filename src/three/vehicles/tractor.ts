// A little red farm tractor (an original design): big back wheels, small front ones, an exhaust stack that puffs.
// Forward is +Z. Slot 0 drives from the seat; slot 1 perches on the left fender.
import * as THREE from 'three'
import { VK, part, tube, wheel, type DriveIn } from './vehicle'
import { GroundVehicle, type GroundSpec } from './ground'

const M = {
  red: new THREE.MeshStandardMaterial({ color: '#c0463a', roughness: 0.5, metalness: 0.2 }),
  dark: new THREE.MeshStandardMaterial({ color: '#2b2a27', roughness: 0.9 }),
  hub: new THREE.MeshStandardMaterial({ color: '#e7d6a8', roughness: 0.5, metalness: 0.3 }),
  metal: new THREE.MeshStandardMaterial({ color: '#3b3d3f', roughness: 0.4, metalness: 0.7 }),
  seat: new THREE.MeshStandardMaterial({ color: '#2f2f2f', roughness: 0.6 }),
  smoke: new THREE.MeshBasicMaterial({ color: '#d9d6cf', transparent: true, opacity: 0.5, depthWrite: false }),
}
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

export class Tractor extends GroundVehicle {
  readonly kind = VK.tractor
  readonly name = 'Tractor'
  hello = 'Slow and steady. W to chug along, A/D to steer.'
  protected spec: GroundSpec = { wb: 1.9, track: 1.5, rf: 0.38, rr: 0.75, top: 5.5, roadTop: 5.5, accel: 2.2, brake: 5, climb: 0.6, wade: 0.6, lock: 0.6 }
  protected seatPos = [V(0, 1.42, -0.35), V(-0.8, 1.62, -0.55)]
  protected halfWidth = 0.95
  protected halfLength = 1.6
  private puffs: THREE.Mesh[] = []; private puffT = 0; private next = 0

  constructor() {
    super()
    const b = this.body, S = this.spec
    part(new THREE.BoxGeometry(0.8, 0.7, 1.6), M.red, 0, 1.0, 0.75, b) // hood and engine
    part(new THREE.BoxGeometry(0.9, 0.12, 1.7), M.metal, 0, 0.6, 0.75, b) // frame
    part(new THREE.BoxGeometry(0.7, 0.5, 0.06), M.dark, 0, 1.0, 1.56, b) // grille
    part(new THREE.BoxGeometry(1.0, 0.45, 0.8), M.red, 0, 0.95, -0.4, b) // the body under the seat
    for (const s of [1, -1]) part(new THREE.BoxGeometry(0.42, 0.08, 1.2), M.red, s * 0.8, 1.55, -0.5, b) // fenders over the big wheels
    part(new THREE.BoxGeometry(0.5, 0.1, 0.45), M.seat, 0, 1.3, -0.4, b); part(new THREE.BoxGeometry(0.5, 0.45, 0.08), M.seat, 0, 1.55, -0.66, b)
    tube(V(0.25, 1.35, 1.2), V(0.25, 2.2, 1.2), 0.05, M.metal, b) // the exhaust stack
    const sw = new THREE.Group(); sw.position.set(0, 1.75, 0.05); sw.rotation.x = -0.7; b.add(sw)
    tube(V(0, 1.3, 0.3), V(0, 1.75, 0.05), 0.025, M.metal, b)
    part(new THREE.TorusGeometry(0.18, 0.02, 8, 20), M.dark, 0, 0, 0, sw)
    for (const s of [1, -1]) { const o = new THREE.Object3D(); o.position.set(s * 0.17, 0, 0); sw.add(o); this.gripObj.push(o) }
    for (const s of [1, -1]) {
      const piv = new THREE.Group(); piv.position.set(s * 0.6, S.rf, S.wb / 2 + 0.25); b.add(piv); this.steerF.push(piv)
      const wf = wheel(S.rf, 0.22, M.dark, M.hub, 8); piv.add(wf); this.wheelsF.push(wf)
      const wr = wheel(S.rr, 0.38, M.dark, M.hub, 14); wr.position.set(s * S.track / 2, S.rr, -S.wb / 2 + 0.25); b.add(wr); this.wheelsR.push(wr)
    }
    for (let i = 0; i < 6; i++) { const p = new THREE.Mesh(new THREE.SphereGeometry(0.12, 6, 5), M.smoke.clone()); p.visible = false; this.group.add(p); this.puffs.push(p) }
  }

  update(dt: number, input: DriveIn | null, simulate: boolean) {
    super.update(dt, input, simulate)
    // exhaust puffs: more often with more revs; each rises, swells and fades
    const rate = this.engine().rate
    if (this.alive > 0.2 && (this.puffT -= dt) <= 0) {
      this.puffT = 0.7 - rate * 0.5
      const p = this.puffs[this.next++ % this.puffs.length]; p.visible = true; p.userData.t = 0
      this.body.localToWorld(p.position.set(0.25, 2.25, 1.2)); this.group.worldToLocal(p.position)
    }
    for (const p of this.puffs) {
      if (!p.visible) continue
      const t = (p.userData.t += dt); p.position.y += dt * 0.8; p.scale.setScalar(1 + t * 2.5); (p.material as THREE.MeshBasicMaterial).opacity = 0.5 * Math.max(0, 1 - t / 1.4)
      if (t > 1.4) p.visible = false
    }
  }
}
