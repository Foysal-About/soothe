// Lumen Ridge meshes (loaded lazily): water, ford stones, log, swinging bridge, rope posts, wall holds, base camp.
import * as THREE from 'three'
import type { Game } from './game'
import type { Adventure } from './adventure'
import { HOLD_Z, LINE_Z, holdY } from './adventure'
import { BASE_CAMP, BRIDGE, CREEK, LOG, POOLS, ROPE, STONES, STONE_Y, STREAM, WALL, ropeAt, wallFaceX } from './ridge'
import { height } from './terrain'

const mat = (c: string, r = 0.9) => new THREE.MeshStandardMaterial({ color: c, roughness: r })
const wood = mat('#8a6a46'), rock = mat('#8d8a82'), rope = mat('#c9b48a'), chain = mat('#6c7076', 0.5), cloth = mat('#e8d9b8')
const water = new THREE.MeshStandardMaterial({ color: '#5aa6b8', roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.72 })

function ribbon(f: { pts: [number, number, number][]; wb: number[] }) {
  const pos: number[] = [], idx: number[] = []
  f.pts.forEach((p, i) => {
    const a = f.pts[Math.max(0, i - 1)], b = f.pts[Math.min(f.pts.length - 1, i + 1)]
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l, w = f.wb[i]
    pos.push(p[0] + nx * w, p[2], p[1] + nz * w, p[0] - nx * w, p[2], p[1] - nz * w)
    if (i) { const k = i * 2; idx.push(k - 2, k, k - 1, k - 1, k, k + 1) }
  })
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx)
  g.computeVertexNormals(); return new THREE.Mesh(g, water)
}
function between(a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material) {
  const len = a.distanceTo(b), mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 6), m)
  mesh.position.copy(a).add(b).multiplyScalar(0.5); mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()); mesh.castShadow = true
  return mesh
}

export function buildRidgeScene(_game: Game) {
  const group = new THREE.Group()
  group.add(ribbon(CREEK), ribbon(STREAM))
  for (const p of POOLS) { const m = new THREE.Mesh(new THREE.CircleGeometry(p.r, 28).rotateX(-Math.PI / 2), water); m.position.set(p.x, p.y, p.z); group.add(m) }
  for (const s of STONES) { const m = new THREE.Mesh(new THREE.CylinderGeometry(s.r, s.r * 1.1, 0.7, 10), rock); m.position.set(s.x, STONE_Y - 0.35 + 0.06, s.z); m.castShadow = true; group.add(m) }
  { // fallen log
    const a = new THREE.Vector3(LOG.ax, LOG.y - 0.24, LOG.az), b = new THREE.Vector3(LOG.bx, LOG.y - 0.24, LOG.bz)
    group.add(between(a, b, LOG.hw, wood))
  }
  { // swinging bridge: planks following the sag, two rope rails
    const B = BRIDGE, N = 28, at = (t: number, dx = 0) => new THREE.Vector3(B.ax + dx, B.y - B.sag * Math.sin(Math.PI * t), B.az + (B.bz - B.az) * t)
    for (let i = 0; i < N; i++) {
      const t = (i + 0.5) / N, m = new THREE.Mesh(new THREE.BoxGeometry(B.hw * 2, 0.06, 0.62), wood), p = at(t)
      m.position.copy(p).setY(p.y - 0.03); m.rotation.x = -Math.atan2(-B.sag * Math.PI * Math.cos(Math.PI * t), B.bz - B.az); m.castShadow = true; group.add(m)
    }
    for (const s of [-1, 1]) for (let i = 0; i < N; i++) { const a = at(i / N, s * B.hw), b = at((i + 1) / N, s * B.hw); a.y += 1; b.y += 1; group.add(between(a, b, 0.025, rope)) }
    for (const z of [B.az, B.bz]) for (const s of [-1, 1]) { const y = height(B.ax + s * B.hw, z); group.add(between(new THREE.Vector3(B.ax + s * B.hw, y - 0.5, z), new THREE.Vector3(B.ax + s * B.hw, B.y + 1.1, z), 0.06, wood)) }
  }
  { // rope across the stream, tied to two posts
    for (const p of [{ x: ROPE.ax, z: ROPE.az }, { x: ROPE.bx, z: ROPE.bz }]) group.add(between(new THREE.Vector3(p.x, ROPE.y - 2.4, p.z), new THREE.Vector3(p.x, ROPE.y + 0.2, p.z), 0.09, wood))
    for (let i = 0; i < 16; i++) { const a = ropeAt(i / 16), b = ropeAt((i + 1) / 16); group.add(between(new THREE.Vector3(a.x, a.y, a.z), new THREE.Vector3(b.x, b.y, b.z), 0.03, rope)) }
  }
  // granite wall holds
  for (let k = 0; holdY(k) < WALL.y1 - 0.4; k++) {
    const y = holdY(k), m = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.3), mat(k % 2 ? '#d86f5a' : '#e0b04a', 0.7))
    m.position.set(wallFaceX(y) - 0.06, y, HOLD_Z + (k % 2 ? 0.25 : -0.25)); group.add(m)
  }
  const line = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, WALL.y1 - WALL.y0, 6), chain)
  line.position.set(wallFaceX((WALL.y0 + WALL.y1) / 2) - 0.05, (WALL.y0 + WALL.y1) / 2, LINE_Z); line.rotation.z = Math.atan(1 / WALL.steep); group.add(line)
  { // base camp: two tents and a flag
    const gy = height(BASE_CAMP.x, BASE_CAMP.z)
    for (const [dx, dz, r] of [[3, 3, 0.4], [-1.5, 5, -0.6]]) {
      const t = new THREE.Mesh(new THREE.ConeGeometry(1.6, 1.8, 4).rotateY(Math.PI / 4), cloth); t.position.set(BASE_CAMP.x + dx, gy + 0.9, BASE_CAMP.z + dz); t.rotation.y = r; t.castShadow = true; group.add(t)
    }
    group.add(between(new THREE.Vector3(BASE_CAMP.x, gy, BASE_CAMP.z), new THREE.Vector3(BASE_CAMP.x, gy + 3, BASE_CAMP.z), 0.05, wood))
    const f = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.55), new THREE.MeshStandardMaterial({ color: '#d86f5a', side: THREE.DoubleSide })); f.position.set(BASE_CAMP.x + 0.45, gy + 2.7, BASE_CAMP.z); f.rotation.y = Math.PI / 2; group.add(f)
  }
  group.traverse((o) => { if (o instanceof THREE.Mesh && o.material !== water) o.receiveShadow = true })
  return { group, update(_dt: number, _t: number, _a: Adventure) {} }
}
