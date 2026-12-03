import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { PASTURE } from './landmarks'
import { height } from './terrain'

// The flock wanders by the wall clock and fixed hashes, never Math.random, so both partners see the same sheep in
// the same places without sending anything. Only the little side-step away from a person is local.
const N = 9, SPEED = 0.5, LEG = 26 // m/s, seconds per wander leg
const hash = (a: number, b: number) => { const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return n - Math.floor(n) }
const sm = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t) }

function wool(r: number, seed: number, col: THREE.Color) {
  const g = new THREE.IcosahedronGeometry(r, 1), p = g.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < p.count; i++) { const k = 1 + 0.16 * (hash(i, seed) - 0.5); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k) }
  return paint(g.index ? g.toNonIndexed() : g, col)
}
function paint(g: THREE.BufferGeometry, col: THREE.Color) {
  const n = g.attributes.position.count, c = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) { c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.deleteAttribute('uv'); return g
}
const at = (g: THREE.BufferGeometry, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => { g.scale(sx, sy, sz); g.translate(x, y, z); return g }

interface One { root: THREE.Group; body: THREE.Mesh; head: THREE.Group; legs: THREE.Group[]; home: { x: number; z: number }; off: number; shy: THREE.Vector2; dist: number; yaw: number; bleat: number }

export class Flock {
  readonly group = new THREE.Group()
  onBaa?: (x: number, z: number) => void
  private sheep: One[] = []

  constructor() {
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })
    const face = new THREE.Color('#3b3330'), leg = new THREE.Color('#2f2926')
    const bodyFor = (c: THREE.Color, seed: number) => mergeGeometries([
      at(wool(0.34, seed, c), 0, 0.64, 0.12, 1, 0.92, 1.1), at(wool(0.33, seed + 1, c), 0, 0.66, -0.2, 1, 0.92, 1.05),
      at(wool(0.22, seed + 2, c), 0.17, 0.78, 0, 1, 1, 1.4), at(wool(0.22, seed + 3, c), -0.17, 0.78, -0.02, 1, 1, 1.4),
      at(wool(0.1, seed + 4, c), 0, 0.72, -0.5), // tail
    ])!
    const coats = [new THREE.Color('#f4efe4'), new THREE.Color('#ece3d1'), new THREE.Color('#f7f3ea'), new THREE.Color('#d8c7ad')]
    const bodies = coats.map((c, i) => bodyFor(c, i * 10 + 1))
    const headG = mergeGeometries([
      at(paint(new THREE.SphereGeometry(0.13, 10, 8).toNonIndexed(), face), 0, 0, 0.1, 0.85, 0.95, 1.35),
      at(paint(new THREE.SphereGeometry(0.06, 6, 5).toNonIndexed(), face), 0.13, 0.04, 0.02, 1.6, 0.5, 0.8), // ears
      at(paint(new THREE.SphereGeometry(0.06, 6, 5).toNonIndexed(), face), -0.13, 0.04, 0.02, 1.6, 0.5, 0.8),
      at(wool(0.1, 99, coats[0]), 0, 0.1, 0.02, 1.1, 0.8, 1), // a woolly fringe on top
      at(paint(new THREE.SphereGeometry(0.018, 5, 4).toNonIndexed(), new THREE.Color('#f2eee6')), 0.07, 0.04, 0.2), // eyes
      at(paint(new THREE.SphereGeometry(0.018, 5, 4).toNonIndexed(), new THREE.Color('#f2eee6')), -0.07, 0.04, 0.2),
    ])!
    const legG = at(paint(new THREE.CylinderGeometry(0.04, 0.035, 0.44, 6).toNonIndexed(), leg), 0, -0.22, 0)

    for (let i = 0; i < N; i++) {
      const root = new THREE.Group(), sc = 0.85 + hash(i, 3) * 0.3
      root.scale.setScalar(i === 4 ? 0.62 : sc) // one lamb
      const body = new THREE.Mesh(bodies[i === 6 ? 3 : i % 3], mat)
      const head = new THREE.Group(); head.position.set(0, 0.78, 0.44); head.add(new THREE.Mesh(headG, mat))
      const legs = [[0.14, 0.24], [-0.14, 0.24], [0.14, -0.24], [-0.14, -0.24]].map(([x, z]) => { const g = new THREE.Group(); g.position.set(x, 0.44, z); g.add(new THREE.Mesh(legG, mat)); root.add(g); return g })
      root.add(body, head)
      root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true } })
      const a = hash(i, 7) * Math.PI * 2, d = Math.sqrt(hash(i, 8)) * PASTURE.r * 0.6
      this.sheep.push({ root, body, head, legs, home: { x: PASTURE.x + Math.cos(a) * d, z: PASTURE.z + Math.sin(a) * d }, off: hash(i, 9) * LEG, shy: new THREE.Vector2(), dist: 0, yaw: hash(i, 11) * 6.28, bleat: -1 })
      this.group.add(root)
    }
  }

  private target(i: number, k: number) {
    const s = this.sheep[i], a = hash(i + 1, k) * Math.PI * 2, d = Math.sqrt(hash(k, i + 2)) * 5.5
    let x = s.home.x + Math.cos(a) * d, z = s.home.z + Math.sin(a) * d
    const dx = x - PASTURE.x, dz = z - PASTURE.z, r = Math.hypot(dx, dz)
    if (r > PASTURE.r) { x = PASTURE.x + (dx / r) * PASTURE.r; z = PASTURE.z + (dz / r) * PASTURE.r }
    return { x, z }
  }

  /** wall: seconds of shared wall-clock time. people: where the players are, to step aside from */
  update(wall: number, dt: number, people: THREE.Vector3[]) {
    this.sheep.forEach((s, i) => {
      const T = wall + s.off, k = Math.floor(T / LEG), f = T - k * LEG
      const A = this.target(i, k - 1), B = this.target(i, k), len = Math.hypot(B.x - A.x, B.z - A.z)
      const wait = hash(i, k + 0.3) * 8, walkT = len / SPEED, e = sm((f - wait) / walkT)
      const walking = f > wait && f < wait + walkT
      let x = A.x + (B.x - A.x) * e, z = A.z + (B.z - A.z) * e
      // step aside from anyone who comes close, then drift back
      for (const p of people) {
        const dx = x + s.shy.x - p.x, dz = z + s.shy.y - p.z, d = Math.hypot(dx, dz)
        if (d < 2.4 && d > 1e-3) { const push = (2.4 - d) * 2.2 * dt; s.shy.x += (dx / d) * push; s.shy.y += (dz / d) * push }
      }
      s.shy.multiplyScalar(Math.exp(-dt * 0.12)); if (s.shy.length() > 4) s.shy.setLength(4)
      x += s.shy.x; z += s.shy.y
      const moved = Math.hypot(x - s.root.position.x, z - s.root.position.z)
      if (moved > 0.002 && moved < 1) { s.dist += moved; const d = Math.atan2(x - s.root.position.x, z - s.root.position.z) - s.yaw; s.yaw += Math.atan2(Math.sin(d), Math.cos(d)) * (1 - Math.exp(-dt * 4)) }
      s.root.position.set(x, height(x, z), z); s.root.rotation.y = s.yaw
      // legs trot while moving; head down to graze, up now and then to look around and chew
      const go = Math.min(1, moved / Math.max(dt, 1e-4) / SPEED), ph = s.dist * 7.5
      s.legs.forEach((l, j) => { l.rotation.x = Math.sin(ph + (j === 0 || j === 3 ? 0 : Math.PI)) * 0.55 * go })
      const look = hash(i, Math.floor(T / 5)) > 0.7
      const graze = walking || look ? 0 : 1
      s.head.rotation.x += ((graze ? 0.95 + Math.sin(wall * 6 + i) * 0.06 : -0.1) - s.head.rotation.x) * (1 - Math.exp(-dt * 3))
      s.body.position.y = Math.abs(Math.sin(ph)) * 0.025 * go // body bob
      // a bleat now and then, on the same beat on both screens
      const b = Math.floor(wall / 9)
      if (b !== s.bleat) { if (s.bleat >= 0 && hash(i + 31, b) < 0.06) this.onBaa?.(x, z); s.bleat = b }
    })
  }
}
