// An open-top off-road jeep for four (an original design: sage paint, a roll bar, a spare wheel on the back). Forward is +Z.
// Slot 0 (front left) drives; 1 front right; 2 and 3 behind.
import * as THREE from 'three'
import { VK, part, tube, wheel } from './vehicle'
import { GroundVehicle, type GroundSpec } from './ground'

const M = {
  paint: new THREE.MeshStandardMaterial({ color: '#7d9474', roughness: 0.55, metalness: 0.2 }),
  dark: new THREE.MeshStandardMaterial({ color: '#2b2a27', roughness: 0.85 }),
  hub: new THREE.MeshStandardMaterial({ color: '#c8c4b8', roughness: 0.4, metalness: 0.6 }),
  metal: new THREE.MeshStandardMaterial({ color: '#3b3d3f', roughness: 0.4, metalness: 0.7 }),
  seat: new THREE.MeshStandardMaterial({ color: '#a0784e', roughness: 0.7 }),
  lamp: new THREE.MeshStandardMaterial({ color: '#fff6dc', emissive: '#fff0c0', emissiveIntensity: 0.4, roughness: 0.2 }),
  glass: new THREE.MeshStandardMaterial({ color: '#d4e8ee', transparent: true, opacity: 0.3, roughness: 0.05, depthWrite: false }),
}
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z)

export class Jeep extends GroundVehicle {
  readonly kind = VK.jeep
  readonly name = 'Jeep'
  hello = 'W to drive, S to brake and reverse, A/D to steer. It goes almost anywhere.'
  protected spec: GroundSpec = { wb: 2.3, track: 1.5, rf: 0.42, rr: 0.42, top: 14, roadTop: 18, accel: 4.2, brake: 8, climb: 0.75, wade: 0.7, lock: 0.55 }
  protected seatPos = [V(0.4, 1.0, 0.1), V(-0.4, 1.0, 0.1), V(0.4, 1.05, -0.85), V(-0.4, 1.05, -0.85)]
  protected halfWidth = 0.95
  protected halfLength = 1.9

  constructor() {
    super()
    const b = this.body, S = this.spec
    part(new THREE.BoxGeometry(1.7, 0.55, 3.5), M.paint, 0, 0.82, -0.1, b) // tub
    part(new THREE.BoxGeometry(1.6, 0.42, 1.2), M.paint, 0, 1.15, 1.25, b) // hood
    part(new THREE.BoxGeometry(1.5, 0.3, 0.08), M.dark, 0, 0.95, 1.86, b) // grille
    for (const s of [1, -1]) { part(new THREE.SphereGeometry(0.1, 10, 8), M.lamp, s * 0.55, 1.08, 1.88, b); part(new THREE.BoxGeometry(0.34, 0.12, 1.1), M.dark, s * 0.95, 1.12, 1.2, b); part(new THREE.BoxGeometry(0.34, 0.12, 1.0), M.dark, s * 0.95, 1.12, -1.1, b) } // lamps, fenders
    part(new THREE.BoxGeometry(1.5, 0.5, 0.05), M.glass, 0, 1.6, 0.62, b).rotation.x = -0.25 // windscreen
    tube(V(-0.75, 1.36, 0.66), V(-0.75, 1.86, 0.54), 0.03, M.metal, b); tube(V(0.75, 1.36, 0.66), V(0.75, 1.86, 0.54), 0.03, M.metal, b); tube(V(-0.75, 1.86, 0.54), V(0.75, 1.86, 0.54), 0.03, M.metal, b)
    // the roll bar over the back seats
    for (const s of [1, -1]) tube(V(s * 0.78, 1.08, -0.55), V(s * 0.72, 1.95, -0.6), 0.045, M.metal, b)
    tube(V(-0.72, 1.95, -0.6), V(0.72, 1.95, -0.6), 0.045, M.metal, b)
    for (const s of this.seatPos) { part(new THREE.BoxGeometry(0.55, 0.12, 0.5), M.seat, s.x, s.y - 0.12, s.z, b); part(new THREE.BoxGeometry(0.55, 0.5, 0.1), M.seat, s.x, s.y + 0.16, s.z - 0.27, b) }
    // the wheel (steering) and the driver's hands on it
    const sw = new THREE.Group(); sw.position.set(0.4, 1.3, 0.55); sw.rotation.x = -1.0; b.add(sw)
    part(new THREE.TorusGeometry(0.19, 0.022, 8, 20), M.dark, 0, 0, 0, sw)
    for (const s of [1, -1]) { const o = new THREE.Object3D(); o.position.set(s * 0.18, 0, 0); sw.add(o); this.gripObj.push(o) }
    // the spare on the tail
    const sp = wheel(0.4, 0.28, M.dark, M.hub, 8); sp.rotation.y = Math.PI / 2; sp.position.set(0, 1.05, -2.0); b.add(sp)
    // four wheels: the front pair turn on pivots
    for (const s of [1, -1]) {
      const piv = new THREE.Group(); piv.position.set(s * S.track / 2, S.rf, S.wb / 2); b.add(piv); this.steerF.push(piv)
      const wf = wheel(S.rf, 0.32, M.dark, M.hub, 10); piv.add(wf); this.wheelsF.push(wf)
      const wr = wheel(S.rr, 0.32, M.dark, M.hub, 10); wr.position.set(s * S.track / 2, S.rr, -S.wb / 2); b.add(wr); this.wheelsR.push(wr)
    }
  }
}
