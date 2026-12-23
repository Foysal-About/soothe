// Mistwood meshes (lazy chunk). Seeded throughout, so both partners walk the same forest. Giant trees, moss and glowing
// mushrooms are instanced; the hollow tree, the cave roofs, the bridge, the giant and the props are merged per material.
// Caves: the land carves a walkable floor with steep walls; here a rock roof (an arch and a dome, DoubleSide) goes over it,
// with a rough lid above so the cut is never seen from outside.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { seasonal, type Solid } from '../vegetation'
import type { Sphere } from '../camera'
import type { RealmQuality, RealmScene } from './types'
import { MISTWOOD, HOLLOW_TREE, MOONWELL, FALLS_POOL, STONES, KNOLL, MASSIF, BRIDGE, GLADE, CLEFT, ravineZ, bridgeY } from './mistwood'
import { ground, water, paint, box, cyl, merged, instanced, place, glow, rng, rgb, lerpRGB, fbm, vnoise, type RGB } from './kit'

type Geo = THREE.BufferGeometry
const UP = new THREE.Vector3(0, 1, 0)
const H = (x: number, z: number) => MISTWOOD.height(x, z)

function rod(ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number, hex: string, seg = 5, r2 = r): Geo {
  const A = new THREE.Vector3(ax, ay, az), B = new THREE.Vector3(bx, by, bz), d = B.clone().sub(A), len = d.length()
  const g = new THREE.CylinderGeometry(r2, r, len, seg)
  g.applyMatrix4(new THREE.Matrix4().compose(A.add(B).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()), new THREE.Vector3(1, 1, 1)))
  return paint(g, hex)
}
/** displace a geometry's vertices along their direction from the origin by smooth noise (rocks, lumpy roofs) */
function lumpy(g: Geo, amt: number, f = 0.6, seed = 0): Geo {
  const p = g.attributes.position, v = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); const n = vnoise(v.x * f + seed, v.z * f + v.y * 0.7) - 0.5, l = v.length() || 1
    v.multiplyScalar(1 + (n * amt) / l); p.setXYZ(i, v.x, v.y, v.z)
  }
  g.computeVertexNormals()
  return g
}
/** colour by height: a (bottom) to b (top) over the geometry's own height (moss on top of stone) */
function grad(g: Geo, a: string, b: string, k = 1): Geo {
  g.computeBoundingBox(); const bb = g.boundingBox!, h = bb.max.y - bb.min.y || 1, ca = new THREE.Color(a), cb = new THREE.Color(b), c = new THREE.Color()
  const p = g.attributes.position, col = g.attributes.color
  for (let i = 0; i < p.count; i++) { c.copy(ca).lerp(cb, Math.min(1, Math.max(0, ((p.getY(i) - bb.min.y) / h - 0.5) * k + 0.5))); col.setXYZ(i, c.r, c.g, c.b) }
  return g
}
const ellipsoid = (sx: number, sy: number, sz: number, a: string, b: string, x: number, y: number, z: number, ry = 0, k = 2) =>
  grad(paint(lumpy(new THREE.IcosahedronGeometry(1, 2).scale(sx, sy, sz), 0.25 * Math.min(sx, sy, sz), 0.9), '#ffffff', x, y, z, ry), a, b, k)

/** points with the shared soft glow texture; positions are rewritten each frame by the caller */
function glowPoints(n: number, size: number, map: THREE.Texture | null, blending: THREE.Blending = THREE.AdditiveBlending) {
  const g = new THREE.BufferGeometry(), pos = new Float32Array(n * 3), col = new Float32Array(n * 3).fill(1)
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  const m = new THREE.PointsMaterial({ size, map, vertexColors: true, transparent: true, depthWrite: false, blending, opacity: 1 })
  const p = new THREE.Points(g, m); p.frustumCulled = false
  return { p, pos, col, m, g }
}

export function build(q: RealmQuality): RealmScene {
  const R = rng(60661)
  const group = new THREE.Group(), solids: Solid[] = [], canopies: Sphere[] = [], flowers: THREE.Vector3[] = []
  const stat: Geo[] = [], small: Geo[] = [], rock: Geo[] = [], owlEyes: THREE.Vector3[] = []
  const tk = Math.max(0.4, q.trees)
  const glowMap = (() => { const s = glow('#ffffff', 1), m = s.material as THREE.SpriteMaterial, t = m.map; m.dispose(); return t })()

  // ---------- ground ----------
  const PATHS: [number, number][][] = [
    [[0, 70], [0, 12]], [[6, 8], [40, 40], [62, 64]], [[-8, 4], [-40, 20], [-63, 28]], [[-66, 30], [-62, 60], [-60, 90]],
    [[4, -9], [22, -40], [30, -78]], [[30, -103], [10, -118], [-40, -121]], [[8, 0], [60, 6], [96, 10]], [[-8, -4], [-80, -20], [-150, -34]], [[22, -40], [38, -45]],
  ]
  const pathD = (x: number, z: number) => {
    let d = 1e9
    for (const p of PATHS) for (let i = 0; i < p.length - 1; i++) {
      const [ax, az] = p[i], [bx, bz] = p[i + 1], vx = bx - ax, vz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)))
      d = Math.min(d, Math.hypot(x - ax - vx * t, z - az - vz * t))
    }
    return d
  }
  const C = { moss: rgb('#3e5a2c'), moss2: rgb('#5b7c3a'), dark: rgb('#2f4424'), earth: rgb('#6e5a42'), rockC: rgb('#6d6a5e'), rockM: rgb('#56634a'), cave: rgb('#47423a'), glade: rgb('#6c9646'), wet: rgb('#3a4a36') }
  const groundCol = (x: number, z: number, h: number): RGB => {
    const s = Math.hypot(H(x + 1, z) - H(x - 1, z), H(x, z + 1) - H(x, z - 1)) / 2
    let c = lerpRGB(lerpRGB(C.dark, C.moss, fbm(x * 0.05, z * 0.05, 2) * 1.3), C.moss2, Math.max(0, fbm(x * 0.13 + 9, z * 0.13, 2) - 0.45) * 2)
    if (Math.hypot(x - GLADE.x, z - GLADE.z) < GLADE.r + 2) c = lerpRGB(c, C.glade, 0.6)
    const pd = pathD(x, z); if (pd < 2.2) c = lerpRGB(c, C.earth, Math.min(1, (2.2 - pd) / 1.2) * 0.85)
    const inCave = (x > KNOLL.tx0 && Math.abs(z - KNOLL.z) < 3 && Math.hypot(x - KNOLL.x, z - KNOLL.z) < KNOLL.r) || Math.hypot(x - KNOLL.cx, z - KNOLL.z) < KNOLL.cr + 0.5 ||
      (Math.abs(x - MASSIF.cx) < 3 && z < MASSIF.z1 && z > MASSIF.chz) || Math.hypot(x - MASSIF.cx, z - MASSIF.chz) < MASSIF.cr + 0.5
    if (inCave) return C.cave
    if (s > 0.8) c = lerpRGB(lerpRGB(C.rockC, C.rockM, fbm(x * 0.1, z * 0.1, 2)), c, Math.max(0, 1.6 - s) * 0.6)
    if (h > 30) c = lerpRGB(c, C.dark, 0.5)
    return c
  }
  group.add(ground(MISTWOOD, groundCol, q.mobile ? 200 : 240))

  // ---------- water: the moonwell (it glows), the falls pool, the ravine stream ----------
  const wellMat = new THREE.MeshStandardMaterial({ color: '#4d8f9c', emissive: new THREE.Color('#9fe8ff'), emissiveIntensity: 0.15, roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.85, depthWrite: false })
  const well = new THREE.Mesh(new THREE.CircleGeometry(MOONWELL.w + 0.3, 48).rotateX(-Math.PI / 2), wellMat)
  well.position.set(MOONWELL.x, MOONWELL.y - 0.12, MOONWELL.z); well.renderOrder = 2; group.add(well)
  group.add(water(FALLS_POOL.y - 0.15, FALLS_POOL.x, FALLS_POOL.z, { r: FALLS_POOL.w + 0.4 }, '#3f7f86', 0.84))
  {
    const P: number[] = [], I: number[] = []
    let n = 0
    for (let x = -205; x <= 139; x += 3) {
      const zr = ravineZ(x), y = MISTWOOD.water(x, zr); if (!Number.isFinite(y)) continue
      P.push(x, y, zr - 3.8, x, y, zr + 3.8)
      if (n > 0) { const a = (n - 1) * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
      n++
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals()
    const s = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: '#4a8f96', roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }))
    s.renderOrder = 2; group.add(s)
  }

  // ---------- keep-clear map for scattering ----------
  const CLEAR: [number, number, number][] = [
    [HOLLOW_TREE.x, HOLLOW_TREE.z, 22], [STONES.x, STONES.z, 17], [MOONWELL.x, MOONWELL.z, 12], [FALLS_POOL.x, FALLS_POOL.z, 16], [KNOLL.x, KNOLL.z, 33],
    [-60, 95, 7], [40, -45, 9], [-25, 52, 5], [0, 70, 9], [GLADE.x, GLADE.z, 15], [CLEFT.ax, CLEFT.az, 6],
  ]
  const clear = (x: number, z: number, pad = 0) => {
    for (const [cx, cz, r] of CLEAR) if ((x - cx) ** 2 + (z - cz) ** 2 < (r + pad) ** 2) return false
    if (x > MASSIF.x0 - 4 && x < MASSIF.x1 + 4 && z > MASSIF.z0 - 4 && z < MASSIF.z1 + 4) return false
    if (Math.abs(z - ravineZ(x)) < 12 && x < 165) return false
    return pathD(x, z) > 2.8 + pad
  }
  const flatEnough = (x: number, z: number, lim: number) => Math.hypot(H(x + 1.5, z) - H(x - 1.5, z), H(x, z + 1.5) - H(x, z - 1.5)) / 3 < lim

  // ---------- trees: giant, middling and ridge trees; moss; canopy spheres ----------
  const trunkGeo = new THREE.LatheGeometry([[1.75, 0], [1.3, 0.025], [1.02, 0.07], [0.86, 0.18], [0.72, 0.45], [0.58, 0.8], [0.46, 1.0]].map(([r, y]) => new THREE.Vector2(r, y)), 10)
  const trunkM: THREE.Matrix4[] = [], trunkC: THREE.Color[] = [], blobM: THREE.Matrix4[] = [], blobC: THREE.Color[] = [], mossM: THREE.Matrix4[] = []
  const shroom: { x: number; z: number; s: number }[] = []
  const LEAF = ['#2f5a3a', '#3a6a40', '#2a4f3c', '#46733f', '#355e46']
  const tree = (x: number, z: number, r: number, h: number, blobs: number, bs: number, solid: boolean, moss: number) => {
    const y = H(x, z) - 0.4, yaw = R() * 6.28
    trunkM.push(place(x, y, z, yaw, [r, h, r])); trunkC.push(new THREE.Color().setHSL(0.07 + R() * 0.03, 0.25, 0.22 + R() * 0.08))
    for (let i = 0; i < blobs; i++) {
      const a = yaw + (i / blobs) * 6.28, o = i === 0 ? 0 : bs * 0.7, s = bs * (0.8 + R() * 0.4)
      const bx = x + Math.cos(a) * o, by = y + h * (0.86 + R() * 0.12) + (i === 0 ? bs * 0.4 : 0), bz = z + Math.sin(a) * o
      blobM.push(place(bx, by, bz, R() * 6, [s, s * 0.62, s])); blobC.push(new THREE.Color(LEAF[Math.floor(R() * LEAF.length)]))
      if (solid && canopies.length < 220) canopies.push({ x: bx, y: by, z: bz, r: s * 0.85 })
      for (let j = 0; j < moss; j++) { const b = R() * 6.28, l = 2 + R() * 5; mossM.push(place(bx + Math.cos(b) * s * 0.75, by - s * 0.3, bz + Math.sin(b) * s * 0.75, R() * 6, [0.8 + R() * 0.6, l, 0.8 + R() * 0.6])) }
    }
    if (solid) {
      solids.push({ x, z, r: r * 1.15 })
      for (let i = 0; i < 3; i++) { const a = R() * 6.28, d = r * (1.4 + R() * 1.4); shroom.push({ x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, s: 0.7 + R() * 0.8 }) }
    }
  }
  {
    const nBig = Math.round(70 * tk), nMid = Math.round(150 * tk), nRidge = Math.round((q.mobile ? 90 : 170) * tk)
    let b = 0, m = 0, rr = 0
    for (let tries = 0; tries < 6000 && b < nBig; tries++) {
      const a = R() * 6.28, d = 12 + Math.sqrt(R()) * 175, x = Math.cos(a) * d, z = Math.sin(a) * d
      if (!clear(x, z, 3) || !flatEnough(x, z, 0.35)) continue
      tree(x, z, 1.4 + R() * 1.1, 24 + R() * 12, 3, 7 + R() * 3, true, 2); b++
    }
    for (let tries = 0; tries < 8000 && m < nMid; tries++) {
      const a = R() * 6.28, d = 10 + Math.sqrt(R()) * 182, x = Math.cos(a) * d, z = Math.sin(a) * d
      if (!clear(x, z, 1) || !flatEnough(x, z, 0.45)) continue
      tree(x, z, 0.55 + R() * 0.45, 12 + R() * 7, 2, 3.5 + R() * 1.8, true, 1); m++
    }
    for (let tries = 0; tries < 8000 && rr < nRidge; tries++) {
      const a = R() * 6.28, d = 212 + R() * 150, x = Math.cos(a) * d, z = Math.sin(a) * d
      if (Math.hypot(x - GLADE.x, z - GLADE.z) < GLADE.r + 6 || !flatEnough(x, z, 0.9)) continue
      tree(x, z, 0.8 + R() * 0.6, 14 + R() * 8, 2, 4 + R() * 2, false, 0); rr++
    }
    // the glade: a ring of trees round its edge, one of them the owl's
    for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.28 + 0.3, x = GLADE.x + Math.cos(a) * (GLADE.r - 2.5), z = GLADE.z + Math.sin(a) * (GLADE.r - 2.5); if (Math.hypot(x - CLEFT.bx, z - CLEFT.bz) > 7 && Math.hypot(x + 244, z + 34) > 5) tree(x, z, 0.7, 14, 2, 4, true, 1) }
  }
  const barkMat = new THREE.MeshLambertMaterial({ color: '#ffffff' })
  const trunks = instanced(trunkGeo, barkMat, trunkM); trunkC.forEach((c, i) => trunks.setColorAt(i, c)); group.add(trunks)
  const blobs = instanced(lumpy(new THREE.IcosahedronGeometry(1, 1), 0.25, 1.3), seasonal(new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true })), blobM)
  blobC.forEach((c, i) => blobs.setColorAt(i, c)); group.add(blobs)
  group.add(instanced(new THREE.ConeGeometry(0.28, 1, 4).rotateX(Math.PI).translate(0, -0.5, 0), new THREE.MeshLambertMaterial({ color: '#9fb07e' }), mossM, false))

  // ---------- the giant hollow tree ----------
  {
    const T = HOLLOW_TREE, y = T.y - 0.05, gap = 0.44, ts = gap / 2, tl = Math.PI * 2 - gap, door = 3.4
    const bark = '#5a4532', inner = '#7a5c40'
    const parts: Geo[] = [
      paint(new THREE.CylinderGeometry(7.9, 8.4, door, 32, 1, true, ts, tl), bark, T.x, y + door / 2, T.z),
      paint(new THREE.CylinderGeometry(5.6, 5.8, door, 28, 1, true, ts, tl), inner, T.x, y + door / 2, T.z),
      paint(new THREE.CylinderGeometry(7.6, 7.9, 1.0, 32, 1, true), bark, T.x, y + door + 0.5, T.z),
      paint(new THREE.CylinderGeometry(5.3, 5.6, 1.0, 28, 1, true), inner, T.x, y + door + 0.5, T.z),
      paint(new THREE.RingGeometry(5.6, 7.9, 32, 1, ts - Math.PI / 2, tl).rotateX(-Math.PI / 2), inner, T.x, y + door, T.z), // the lintel's underside
      paint(lumpy(new THREE.CylinderGeometry(4.2, 7.6, 30, 24, 6, true), 0.9, 0.35), bark, T.x, y + door + 1 + 15, T.z),
      paint(new THREE.CylinderGeometry(3.2, 5.3, 6.5, 24, 1, true), inner, T.x, y + door + 1 + 3.25, T.z),
      paint(new THREE.CircleGeometry(3.2, 24).rotateX(Math.PI / 2), '#4a3826', T.x, y + door + 7.5, T.z),
    ]
    // the doorway's two cheeks
    for (const s of [-1, 1]) {
      const a = s * ts, g = new THREE.PlaneGeometry(2.6, door).translate(6.75, door / 2, 0).rotateY(a - Math.PI / 2)
      parts.push(paint(g, inner, T.x, y, T.z))
    }
    // roots fanning out round the base (none across the door)
    for (let i = 0; i < 9; i++) {
      const a = 0.6 + (i / 9) * (Math.PI * 2 - 1.2), dx = Math.sin(a), dz = Math.cos(a)
      parts.push(paint(lumpy(new THREE.SphereGeometry(1, 10, 6).scale(1.3, 1.4, 5.5), 0.3, 0.9), bark, T.x + dx * 9.5, y + 0.2, T.z + dz * 9.5, a))
      for (let k = 0; k < 3; k++) solids.push({ x: T.x + dx * (8.6 + k * 2.4), z: T.z + dz * (8.6 + k * 2.4), r: 1.3 - k * 0.25 })
    }
    // great boughs and the crown
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * 6.28 + 0.4, top = y + 30
      parts.push(rod(T.x, top - 4, T.z, T.x + Math.cos(a) * 13, top + 3 + (i % 2) * 3, T.z + Math.sin(a) * 13, 1.4, bark, 6, 0.6))
    }
    stat.push(...parts)
    const crown: THREE.Matrix4[] = [], cc: THREE.Color[] = []
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * 6.28, o = i === 0 ? 0 : 11 + R() * 4, s = 9 + R() * 4
      const bx = T.x + Math.cos(a) * o, by = y + 36 + R() * 5, bz = T.z + Math.sin(a) * o
      crown.push(place(bx, by, bz, R() * 6, [s, s * 0.6, s])); cc.push(new THREE.Color(LEAF[i % LEAF.length]))
      canopies.push({ x: bx, y: by, z: bz, r: s * 0.85 })
      for (let j = 0; j < 4; j++) { const b = R() * 6.28, l = 4 + R() * 7; mossM.push(place(bx + Math.cos(b) * s * 0.8, by - s * 0.3, bz + Math.sin(b) * s * 0.8, R() * 6, [1.2, l, 1.2])) }
    }
    const cm = instanced(blobs.geometry, blobs.material as THREE.Material, crown); cc.forEach((c, i) => cm.setColorAt(i, c)); group.add(cm)
    // the trunk wall as colliders: a ring of circles between the inner and outer bark, open at the door
    for (let a = gap / 2 + 0.2; a < Math.PI * 2 - gap / 2 - 0.19; a += 0.2) solids.push({ x: T.x + Math.sin(a) * 6.85, z: T.z + Math.cos(a) * 6.85, r: 1.35 })
    // inside: a mossy stump, cushions of moss, a ring of glowing mushrooms
    stat.push(cyl(0.6, 0.7, 0.5, '#6a5038', T.x - 2, y, T.z - 2.5, 10), ellipsoid(1.2, 0.35, 0.9, '#4f6b37', '#6d8f45', T.x + 2.5, y + 0.15, T.z - 2))
    solids.push({ x: T.x - 2, z: T.z - 2.5, r: 0.6 })
    for (let i = 0; i < 14; i++) { const a = (i / 14) * 6.28, d = 4.6 + R() * 0.6; if (Math.cos(a) > 0.85) continue; shroom.push({ x: T.x + Math.sin(a) * d, z: T.z + Math.cos(a) * d, s: 1 + R() * 0.8 }) }
  }

  // ---------- the stone circle and its chimes ----------
  const stoneMat = new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true, emissive: new THREE.Color('#9fd8ff'), emissiveIntensity: 0 })
  const CHIMES = 6, chimeX0 = STONES.x - 2.5, chimeZ = STONES.z - 4, chimeTop = STONES.y + 3.2
  let chimes: THREE.InstancedMesh
  {
    const sm: THREE.Matrix4[] = [], sc: THREE.Color[] = []
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * 6.28 + 0.13, x = STONES.x + Math.cos(a) * STONES.ring, z = STONES.z + Math.sin(a) * STONES.ring, h = 2.4 + R() * 1.6
      sm.push(new THREE.Matrix4().compose(new THREE.Vector3(x, STONES.y - 0.3, z), new THREE.Quaternion().setFromEuler(new THREE.Euler((R() - 0.5) * 0.12, -a, (R() - 0.5) * 0.12)), new THREE.Vector3(0.9, h, 0.55)))
      sc.push(new THREE.Color('#8a877a').lerp(new THREE.Color('#5d6e48'), R() * 0.5))
      solids.push({ x, z, r: 0.85 })
    }
    const stoneGeo = lumpy(new THREE.BoxGeometry(1, 1, 1, 2, 3, 2).translate(0, 0.5, 0), 0.12, 2.2)
    const stones = instanced(stoneGeo, stoneMat, sm); sc.forEach((c, i) => stones.setColorAt(i, c)); group.add(stones)
    // the chime frame: two stone posts and a beam; the slabs hang from it and sway
    for (const s of [-1, 1]) { rock.push(paint(lumpy(new THREE.BoxGeometry(0.6, 3.4, 0.6, 1, 3, 1), 0.06, 2), '#7d7a6c', STONES.x + s * 3.6, STONES.y + 1.6, chimeZ)); solids.push({ x: STONES.x + s * 3.6, z: chimeZ, r: 0.45 }) }
    rock.push(paint(new THREE.BoxGeometry(8.2, 0.45, 0.55), '#7d7a6c', STONES.x, chimeTop + 0.2, chimeZ))
    const cm: THREE.Matrix4[] = []
    for (let i = 0; i < CHIMES; i++) cm.push(new THREE.Matrix4())
    chimes = instanced(new THREE.BoxGeometry(0.42, 1, 0.08).translate(0, -0.5, 0), new THREE.MeshLambertMaterial({ color: '#a8a493', emissive: new THREE.Color('#9fd8ff'), emissiveIntensity: 0 }), cm, false)
    chimes.frustumCulled = false; group.add(chimes)
    for (let i = 0; i < CHIMES; i++) small.push(rod(chimeX0 + i, chimeTop, chimeZ, chimeX0 + i, chimeTop - 0.35, chimeZ, 0.012, '#3a3328', 3))
    for (let i = 0; i < 20; i++) { const a = R() * 6.28, d = 3 + R() * 5; flowers.push(new THREE.Vector3(STONES.x + Math.cos(a) * d, STONES.y + 0.4, STONES.z + Math.sin(a) * d)) }
  }

  // ---------- the moonwell ----------
  const orbMat = new THREE.MeshLambertMaterial({ color: '#e8f6ff', emissive: new THREE.Color('#bfeaff'), emissiveIntensity: 0.4 })
  {
    const y = MOONWELL.y
    stat.push(grad(paint(new THREE.TorusGeometry(MOONWELL.w + 0.4, 0.45, 6, 36).rotateX(Math.PI / 2), '#ffffff', MOONWELL.x, y + 0.05, MOONWELL.z), '#7a776a', '#6f8458'))
    const om: THREE.Matrix4[] = []
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * 6.28 + 0.4, x = MOONWELL.x + Math.cos(a) * (MOONWELL.w + 1.4), z = MOONWELL.z + Math.sin(a) * (MOONWELL.w + 1.4)
      rock.push(paint(lumpy(new THREE.CylinderGeometry(0.35, 0.45, 1.3, 6), 0.05, 2), '#8a877a', x, y + 0.6, z)); om.push(place(x, y + 1.45, z)); solids.push({ x, z, r: 0.45 })
    }
    group.add(instanced(new THREE.IcosahedronGeometry(0.22, 1), orbMat, om, false))
    for (let i = 0; i < 10; i++) { const a = R() * 6.28, d = MOONWELL.w + 2 + R() * 4; flowers.push(new THREE.Vector3(MOONWELL.x + Math.cos(a) * d, y + 0.4, MOONWELL.z + Math.sin(a) * d)) }
  }

  // ---------- caves: the crystal grotto in the knoll, the cave behind the falls ----------
  const caveRock = '#5e594e', caveTop = '#59654a'
  const archX = (x0: number, x1: number, z: number) => { // a half-pipe roof along x, in short pieces that follow the floor
    for (let x = x0; x < x1; x += 4) { const y = H(x + 2, z); rock.push(paint(lumpy(new THREE.CylinderGeometry(3.3, 3.3, 4.4, 12, 2, true, 0, Math.PI).rotateZ(Math.PI / 2), 0.35, 0.8), caveRock, x + 2, y, z)) }
  }
  const archZ = (z0: number, z1: number, x: number) => {
    for (let z = z0; z < z1; z += 4) { const y = H(x, z + 2); rock.push(paint(lumpy(new THREE.CylinderGeometry(3.3, 3.3, 4.4, 12, 2, true, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2), 0.35, 0.8), caveRock, x, y, z + 2)) }
  }
  const dome = (x: number, z: number, r: number, lidY: number) => {
    const y = H(x, z)
    rock.push(paint(lumpy(new THREE.SphereGeometry(r, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.75, 1), 0.5, 0.7), caveRock, x, y - 0.2, z))
    rock.push(grad(paint(lumpy(new THREE.SphereGeometry(r + 1.2, 14, 8).scale(1, 0.62, 1), 1.0, 0.5), '#ffffff', x, lidY, z), caveRock, caveTop, 3))
  }
  const crystal: THREE.Matrix4[] = [], crystal2: THREE.Matrix4[] = []
  {
    const kz = KNOLL.z, gy = H(KNOLL.cx, kz)
    archX(KNOLL.tx0 + 1, KNOLL.cx - 4, kz)
    // a lid over the tunnel's cut, and the dome over the chamber
    for (let x = KNOLL.tx0 + 4; x < KNOLL.cx - 4; x += 6) { const y = H(x, kz); rock.push(grad(paint(lumpy(new THREE.BoxGeometry(7, 12, 9, 2, 2, 2), 1.2, 0.5), '#ffffff', x, y + 4.5 + 6, kz), caveRock, caveTop, 3)) }
    dome(KNOLL.cx, kz, KNOLL.cr + 1.4, gy + 13.5)
    // the mouth: a rough arch of boulders
    for (let i = 0; i <= 6; i++) { const a = (i / 6) * Math.PI, y = H(KNOLL.tx0 + 2, kz); rock.push(paint(lumpy(new THREE.IcosahedronGeometry(1.1, 1), 0.3, 1.5), '#6d6a5e', KNOLL.tx0 + 2, y + Math.sin(a) * 3.5, kz + Math.cos(a) * 3.6)) }
    // crystals round the chamber wall and along the last of the tunnel
    for (let i = 0; i < 34; i++) {
      const a = R() * 6.28, d = KNOLL.cr - 0.6 - R() * 1.2, x = KNOLL.cx + Math.cos(a) * d, z = kz + Math.sin(a) * d
      if (x < KNOLL.cx - 4 && Math.abs(z - kz) < 2.4) continue
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, H(x, z) - 0.1, z), new THREE.Quaternion().setFromEuler(new THREE.Euler((R() - 0.5) * 0.9, R() * 6, (R() - 0.5) * 0.9)), new THREE.Vector3(0.35, 0.9 + R() * 1.6, 0.35));
      (i % 2 ? crystal : crystal2).push(m)
    }
    for (let i = 0; i < 10; i++) {
      const x = KNOLL.cx - 12 + R() * 8, s = R() < 0.5 ? -1 : 1, z = kz + s * 2.4
      crystal.push(new THREE.Matrix4().compose(new THREE.Vector3(x, H(x, z) - 0.1, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(-s * 0.5, R() * 6, 0)), new THREE.Vector3(0.25, 0.6 + R(), 0.25)))
    }
  }
  {
    const cx = MASSIF.cx, gy = H(cx, MASSIF.chz)
    archZ(MASSIF.tz0 + 2, MASSIF.z1 + 1, cx)
    for (let z = MASSIF.tz0 + 3; z < MASSIF.z1; z += 6) { const y = H(cx, z); rock.push(grad(paint(lumpy(new THREE.BoxGeometry(9, 21, 7, 2, 2, 2), 1.2, 0.5), '#ffffff', cx, y + 4.5 + 10.5, z), caveRock, caveTop, 3)) }
    dome(cx, MASSIF.chz, MASSIF.cr + 1.4, gy + 19)
    for (let i = 0; i < 12; i++) { const a = R() * 6.28, d = MASSIF.cr - 0.8 - R(); crystal2.push(new THREE.Matrix4().compose(new THREE.Vector3(cx + Math.cos(a) * d, gy - 0.1, MASSIF.chz + Math.sin(a) * d), new THREE.Quaternion().setFromEuler(new THREE.Euler((R() - 0.5) * 0.8, R() * 6, (R() - 0.5) * 0.8)), new THREE.Vector3(0.25, 0.6 + R(), 0.25))) }
    // boulders along the foot of the cliff
    for (let x = MASSIF.x0 + 2; x < MASSIF.x1 - 1; x += 3.5) { if (Math.abs(x - cx) < 6) continue; const z = MASSIF.z1 + 0.5 + R(); rock.push(paint(lumpy(new THREE.IcosahedronGeometry(1.4 + R(), 1), 0.4, 1.2), '#6d6a5e', x, H(x, z) + 0.3, z)) }
  }
  const crystalMat = new THREE.MeshStandardMaterial({ color: '#c9a6ff', emissive: new THREE.Color('#a06bff'), emissiveIntensity: 0.7, roughness: 0.2, metalness: 0.1, flatShading: true })
  const crystalMat2 = new THREE.MeshStandardMaterial({ color: '#a6f2ff', emissive: new THREE.Color('#4fd8ff'), emissiveIntensity: 0.7, roughness: 0.2, metalness: 0.1, flatShading: true })
  const cGeo = new THREE.OctahedronGeometry(1, 0).translate(0, 0.6, 0)
  group.add(instanced(cGeo, crystalMat, crystal, false), instanced(cGeo, crystalMat2, crystal2, false))

  // ---------- the waterfall ----------
  const fallMats: THREE.MeshBasicMaterial[] = []
  {
    const c = document.createElement('canvas'); c.width = 64; c.height = 256; const x = c.getContext('2d')!
    x.fillStyle = '#cfe9ee'; x.fillRect(0, 0, 64, 256)
    for (let i = 0; i < 40; i++) { x.fillStyle = `rgba(255,255,255,${0.3 + R() * 0.6})`; x.fillRect(R() * 64, R() * 256, 1 + R() * 3, 20 + R() * 70) }
    for (let i = 0; i < 20; i++) { x.fillStyle = `rgba(90,140,150,${0.2 + R() * 0.3})`; x.fillRect(R() * 64, R() * 256, 1 + R() * 2, 30 + R() * 60) }
    const top = FALLS_POOL.y + MASSIF.h + 1, bot = FALLS_POOL.y - 0.2, zt = MASSIF.z1 - 4.6, zb = MASSIF.z1 + 0.9
    for (let k = 0; k < 2; k++) {
      const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1.5 + k, 2); t.colorSpace = THREE.SRGBColorSpace
      const m = new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.55 + k * 0.15, depthWrite: false, side: THREE.DoubleSide })
      const len = Math.hypot(top - bot, zb - zt), g = new THREE.PlaneGeometry(7 - k, len)
      const mesh = new THREE.Mesh(g, m); mesh.position.set(MASSIF.cx, (top + bot) / 2, (zt + zb) / 2 + k * 0.15); mesh.rotation.x = -Math.atan2(zb - zt, top - bot); mesh.renderOrder = 3
      group.add(mesh); fallMats.push(m)
    }
    // a spill of water across the top edge
    const lip = water(top - 0.1, MASSIF.cx, MASSIF.z1 - 9, { w: 5, d: 9 }, '#5c9ea6', 0.8); group.add(lip)
  }

  // ---------- the rope bridge over the ravine ----------
  {
    const { x0, x1, z0, z1 } = BRIDGE, wood = '#7a5c40', rope = '#c8b48a'
    for (let z = z0 + 0.3; z < z1; z += 0.55) stat.push(box(x1 - x0 - 0.4, 0.08, 0.42, R() < 0.5 ? wood : '#6b5038', (x0 + x1) / 2, bridgeY(z) - 0.09, z))
    for (const x of [x0 + 0.2, x1 - 0.2]) {
      for (let z = z0; z < z1 - 0.01; z += 2) {
        const za = z, zb = Math.min(z1, z + 2)
        small.push(rod(x, bridgeY(za) + 1.05, za, x, bridgeY(zb) + 1.05, zb, 0.035, rope, 4), rod(x, bridgeY(za) - 0.05, za, x, bridgeY(zb) - 0.05, zb, 0.03, rope, 4))
        small.push(rod(x, bridgeY(za) - 0.05, za, x, bridgeY(za) + 1.05, za, 0.015, rope, 3))
      }
      for (const z of [z0, z1]) { const y = H(x, z); stat.push(cyl(0.18, 0.22, 2.0, '#5a4532', x, y - 0.4, z, 7)); solids.push({ x, z, r: 0.25 }) }
    }
  }

  // ---------- the hidden way: roots over the cleft, the glade, the sleeping giant, the owl ----------
  {
    const dx = CLEFT.bx - CLEFT.ax, dz = CLEFT.bz - CLEFT.az, l = Math.hypot(dx, dz), ux = dx / l, uz = dz / l, yaw = Math.atan2(ux, uz)
    for (let i = 0; i < 3; i++) {
      const x = CLEFT.ax - ux * (1 - i * 2.2), z = CLEFT.az - uz * (1 - i * 2.2), y = H(x, z)
      stat.push(paint(lumpy(new THREE.TorusGeometry(3.4 - i * 0.3, 0.55 - i * 0.08, 6, 14, Math.PI), 0.25, 1.2), '#4e3c2c', x, y - 0.6, z, yaw + (i - 1) * 0.25))
      for (const s of [-1, 1]) solids.push({ x: x + uz * s * 3.4, z: z - ux * s * 3.4, r: 0.7 })
    }
    // a curtain of moss hanging from the first root
    for (let i = 0; i < 16; i++) {
      const t = (i / 15 - 0.5) * 5.2, x = CLEFT.ax + ux + uz * t, z = CLEFT.az + uz - ux * t, y = H(CLEFT.ax, CLEFT.az)
      if (Math.abs(t) < 0.9) continue
      mossM.push(place(x, y + 3.0 - Math.abs(t) * 0.25, z, R() * 6, [0.9, 1.6 + R() * 1.4, 0.9]))
    }
    // the giant: asleep on his back, head to the west, moss for a blanket
    const gy = H(GLADE.x, GLADE.z), gx = GLADE.x, gz = GLADE.z, st = '#86837a', mo = '#5f7d44'
    stat.push(
      ellipsoid(3.0, 2.6, 2.8, st, mo, gx - 13, gy + 1.0, gz), ellipsoid(1.0, 1.4, 0.9, st, mo, gx - 15.3, gy + 2.2, gz),
      ellipsoid(6.5, 2.4, 3.6, st, mo, gx - 5, gy + 0.9, gz), ellipsoid(1.4, 1.1, 1.2, st, mo, gx - 5, gy + 3.0, gz),
      ellipsoid(5.0, 1.3, 1.4, st, mo, gx + 4.5, gy + 0.5, gz - 1.7), ellipsoid(5.0, 1.3, 1.4, st, mo, gx + 4.5, gy + 0.5, gz + 1.7),
      ellipsoid(1.0, 1.6, 1.3, st, mo, gx + 9.4, gy + 1.0, gz - 1.7), ellipsoid(1.0, 1.6, 1.3, st, mo, gx + 9.4, gy + 1.0, gz + 1.7),
      ellipsoid(4.2, 1.0, 1.1, st, mo, gx - 4, gy + 0.6, gz - 4.3, 0.15), ellipsoid(4.2, 1.0, 1.1, st, mo, gx - 4, gy + 0.6, gz + 4.3, -0.15),
    )
    for (const [x, z, r] of [[-13, 0, 3], [-8, 0, 3.4], [-2, 0, 3.4], [4, -1.7, 1.5], [4, 1.7, 1.5], [8.5, -1.7, 1.3], [8.5, 1.7, 1.3], [-4, -4.3, 1.2], [-4, 4.3, 1.2]]) solids.push({ x: gx + x, z: gz + z, r })
    for (let i = 0; i < 40; i++) { const a = R() * 6.28, d = 6 + R() * 11; const x = gx + Math.cos(a) * d, z = gz + Math.sin(a) * d; small.push(paint(new THREE.IcosahedronGeometry(0.1, 0), ['#f4f0ff', '#c9b8ff', '#ffe9a8', '#a8d8ff'][i % 4], x, H(x, z) + 0.25, z)); if (i % 4 === 0) flowers.push(new THREE.Vector3(x, H(x, z) + 0.4, z)) }
    // the owl tree: a gnarled old oak with a round owl on a bough
    const ox = -244, oz = -34, oy = H(ox, oz)
    stat.push(paint(lumpy(new THREE.CylinderGeometry(0.8, 1.4, 9, 9, 4), 0.25, 0.8), '#4e3c2c', ox, oy + 4.5, oz), rod(ox, oy + 7, oz, ox + 3.5, oy + 8.5, oz - 2.5, 0.45, '#4e3c2c', 6, 0.25))
    const owl = [ellipsoid(0.45, 0.6, 0.42, '#7a6248', '#a08566', ox + 2.4, oy + 8.5, oz - 1.7, 0, 1), ellipsoid(0.38, 0.33, 0.36, '#8a7254', '#a08566', ox + 2.4, oy + 9.25, oz - 1.7, 0, 1)]
    stat.push(...owl)
    solids.push({ x: ox, z: oz, r: 1.3 })
    const om: THREE.Matrix4[] = [], oc: THREE.Color[] = []
    for (let i = 0; i < 4; i++) { om.push(place(ox + (R() - 0.5) * 5, oy + 10 + R() * 2.5, oz + (R() - 0.5) * 5, R() * 6, [4, 2.6, 4])); oc.push(new THREE.Color(LEAF[i])) }
    const ow = instanced(blobs.geometry, blobs.material as THREE.Material, om); oc.forEach((c, i) => ow.setColorAt(i, c)); group.add(ow)
    owlEyes.push(new THREE.Vector3(ox + 2.4 - 0.12, oy + 9.3, oz - 1.7 + 0.32), new THREE.Vector3(ox + 2.4 + 0.12, oy + 9.3, oz - 1.7 + 0.32))
  }

  // ---------- undergrowth: ferns, rocks, the mossy log, fairy ring, mushrooms ----------
  {
    const fern = (() => {
      const parts: Geo[] = []
      for (let i = 0; i < 6; i++) parts.push(paint(new THREE.ConeGeometry(0.16, 1.2, 3).scale(1, 1, 0.25).translate(0, 0.6, 0).rotateX(0.95).rotateY((i / 6) * 6.28), i % 2 ? '#4f7a36' : '#5f8a3e'))
      return mergeGeometries(parts)!
    })()
    const fm: THREE.Matrix4[] = [], rm: THREE.Matrix4[] = [], rc: THREE.Color[] = []
    const nF = Math.round((q.mobile ? 300 : 650) * tk), nR = Math.round(110 * tk)
    for (let tries = 0, n = 0; tries < 6000 && n < nF; tries++) {
      const a = R() * 6.28, d = Math.sqrt(R()) * 190, x = Math.cos(a) * d, z = Math.sin(a) * d
      if (!clear(x, z, -1.5) || !flatEnough(x, z, 0.6)) continue
      fm.push(place(x, H(x, z) - 0.05, z, R() * 6, 0.7 + R() * 0.9)); n++
    }
    for (let tries = 0, n = 0; tries < 3000 && n < nR; tries++) {
      const a = R() * 6.28, d = Math.sqrt(R()) * 195, x = Math.cos(a) * d, z = Math.sin(a) * d
      if (!clear(x, z, 0)) continue
      const s = 0.5 + R() * R() * 2.2
      rm.push(place(x, H(x, z) - s * 0.3, z, R() * 6, [s * (1 + R() * 0.6), s * 0.7, s])); rc.push(new THREE.Color('#7d7a6c').lerp(new THREE.Color('#4f6b37'), R() * 0.7)); n++
      if (s > 1.2) solids.push({ x, z, r: s * 0.9 })
    }
    group.add(instanced(fern, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), fm, false))
    const rocks = instanced(lumpy(new THREE.IcosahedronGeometry(1, 1), 0.3, 1.4), new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true }), rm); rc.forEach((c, i) => rocks.setColorAt(i, c)); group.add(rocks)
    // the mossy log you can sit on
    const lx = -25, lz = 52, ly = H(lx, lz)
    stat.push(grad(paint(lumpy(new THREE.CylinderGeometry(0.45, 0.55, 7, 10, 3).rotateZ(Math.PI / 2), 0.08, 1.5), '#ffffff', lx, ly + 0.3, lz - 0.05), '#5a4532', '#5f7d44', 3))
    for (let i = 0; i < 6; i++) shroom.push({ x: lx - 3 + i * 1.1, z: lz + 0.55, s: 0.6 + R() * 0.4 })
    // fairy ring
    for (let i = 0; i < 26; i++) { const a = (i / 26) * 6.28, d = 4.4 + (R() - 0.5) * 0.4; shroom.push({ x: -60 + Math.cos(a) * d, z: 95 + Math.sin(a) * d, s: 1.3 + R() * 0.6 }) }
    for (let i = 0; i < 12; i++) flowers.push(new THREE.Vector3(-60 + (R() - 0.5) * 6, H(-60, 95) + 0.5, 95 + (R() - 0.5) * 6))
    // scattered clusters
    for (let tries = 0, n = 0; tries < 2000 && n < 70 * tk; tries++) {
      const a = R() * 6.28, d = Math.sqrt(R()) * 185, x = Math.cos(a) * d, z = Math.sin(a) * d
      if (!clear(x, z, -1)) continue
      for (let k = 0; k < 4; k++) shroom.push({ x: x + (R() - 0.5) * 1.6, z: z + (R() - 0.5) * 1.6, s: 0.5 + R() * 0.7 })
      n++
    }
    // the wisps' glade: a few stones round a soft hollow
    for (let i = 0; i < 7; i++) { const a = (i / 7) * 6.28, x = 40 + Math.cos(a) * 6, z = -45 + Math.sin(a) * 6; rock.push(paint(lumpy(new THREE.IcosahedronGeometry(0.6 + R() * 0.4, 1), 0.15, 1.5), '#7d7a6c', x, H(x, z), z)) }
  }
  const stemM: THREE.Matrix4[] = [], capA: THREE.Matrix4[] = [], capB: THREE.Matrix4[] = []
  for (let i = 0; i < shroom.length; i++) {
    const m = shroom[i], y = H(m.x, m.z) - 0.02, yaw = (i * 2.39) % 6.28
    stemM.push(place(m.x, y, m.z, yaw, m.s)); (i % 3 === 0 ? capB : capA).push(place(m.x, y, m.z, yaw, m.s))
  }
  const capGeo = new THREE.SphereGeometry(0.17, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.6, 1).translate(0, 0.27, 0)
  const capMatA = new THREE.MeshLambertMaterial({ color: '#bff5ea', emissive: new THREE.Color('#3fe0c8'), emissiveIntensity: 0.4 })
  const capMatB = new THREE.MeshLambertMaterial({ color: '#e2ccff', emissive: new THREE.Color('#a77bff'), emissiveIntensity: 0.4 })
  group.add(instanced(new THREE.CylinderGeometry(0.035, 0.05, 0.28, 5, 1, true).translate(0, 0.14, 0), new THREE.MeshLambertMaterial({ color: '#e8e2d0' }), stemM, false))
  group.add(instanced(capGeo, capMatA, capA, false), instanced(capGeo, capMatB, capB, false))

  // light shafts through the canopy (daytime)
  const shaftMat = new THREE.MeshBasicMaterial({ color: '#fff3d0', transparent: true, opacity: 0.05, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })
  {
    const parts: Geo[] = []
    for (const [x, z] of [[18, 30], [-30, 40], [45, 12], [-15, -30], [60, -20], [-48, -8], [GLADE.x + 3, GLADE.z]] as const) {
      const y = H(x, z), g = new THREE.CylinderGeometry(1.2, 3.8, 34, 10, 1, true).translate(0, 17, 0).rotateZ(0.18).rotateY(0.7)
      parts.push(paint(g, '#ffffff', x, y, z))
    }
    const s = new THREE.Mesh(mergeGeometries(parts)!, shaftMat); s.renderOrder = 4; group.add(s)
  }

  // ---------- merge the statics ----------
  group.add(merged(stat, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), true))
  group.add(merged(rock, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true }), true))
  if (small.length) group.add(merged(small, undefined, false))

  // ---------- glows: wisps, fireflies, mist, mushroom and crystal halos, sparkles ----------
  const NW = 48, wisps = glowPoints(NW, 0.7, glowMap), wR = rng(707)
  const wA = Float32Array.from({ length: NW }, () => wR() * 6.28), wD = Float32Array.from({ length: NW }, () => 3 + wR() * 10), wS = Float32Array.from({ length: NW }, () => 0.1 + wR() * 0.25), wP = Float32Array.from({ length: NW }, () => wR() * 6.28)
  for (let i = 0; i < NW; i++) { wisps.col[i * 3] = 0.7; wisps.col[i * 3 + 1] = 0.95; wisps.col[i * 3 + 2] = 1 }
  group.add(wisps.p)
  const NF = q.mobile ? 120 : 220, flies = glowPoints(NF, 0.28, glowMap), fR = rng(808)
  const fB = Float32Array.from({ length: NF * 3 }, (_, i) => (i % 3 === 1 ? 0.4 + fR() * 2.6 : fR() * 90))
  for (let i = 0; i < NF; i++) { flies.col[i * 3] = 1; flies.col[i * 3 + 1] = 0.9; flies.col[i * 3 + 2] = 0.45 }
  group.add(flies.p)
  const NM = q.mobile ? 24 : 44, mist = glowPoints(NM, 34, glowMap, THREE.NormalBlending), mR = rng(909)
  const mB = Float32Array.from({ length: NM * 2 }, () => mR() * 200)
  for (let i = 0; i < NM * 3; i++) mist.col[i] = 0.9
  mist.m.opacity = 0.16; group.add(mist.p)
  const halos: number[] = [], haloCol: number[] = []
  const halo = (x: number, y: number, z: number, c: string) => { const k = new THREE.Color(c); halos.push(x, y, z); haloCol.push(k.r, k.g, k.b) }
  for (let i = 0; i < shroom.length; i += 3) { const m = shroom[i]; halo(m.x, H(m.x, m.z) + 0.3 * m.s, m.z, i % 2 ? '#3fe0c8' : '#a77bff') }
  for (const m of [...crystal, ...crystal2]) { const p = new THREE.Vector3().setFromMatrixPosition(m); halo(p.x, p.y + 0.7, p.z, '#b48cff') }
  for (const p of owlEyes) halo(p.x, p.y, p.z, '#ffd36a')
  const haloG = new THREE.BufferGeometry(); haloG.setAttribute('position', new THREE.Float32BufferAttribute(halos, 3)); haloG.setAttribute('color', new THREE.Float32BufferAttribute(haloCol, 3))
  const haloMat = new THREE.PointsMaterial({ size: 1.1, map: glowMap, vertexColors: true, transparent: true, opacity: 0.25, depthWrite: false, blending: THREE.AdditiveBlending })
  group.add(new THREE.Points(haloG, haloMat))
  const NB = 80, spark = glowPoints(NB, 0.3, glowMap), bv = new Float32Array(NB * 3), bl = new Float32Array(NB), bb = new Float32Array(NB * 3), sR = rng(5)
  group.add(spark.p)
  let bNext = 0
  const burst = (x: number, y: number, z: number, cols: string[], n: number, spread: number, up: number) => {
    const c = new THREE.Color()
    for (let k = 0; k < n; k++) {
      const i = bNext; bNext = (bNext + 1) % NB; c.set(cols[k % cols.length]); bb[i * 3] = c.r; bb[i * 3 + 1] = c.g; bb[i * 3 + 2] = c.b
      spark.pos[i * 3] = x + (sR() - 0.5) * spread; spark.pos[i * 3 + 1] = y; spark.pos[i * 3 + 2] = z + (sR() - 0.5) * spread
      bv[i * 3] = (sR() - 0.5) * 0.6; bv[i * 3 + 1] = up * (0.5 + sR()); bv[i * 3 + 2] = (sR() - 0.5) * 0.6; bl[i] = 3 + sR() * 2
    }
  }

  // ---------- actions and the frame ----------
  let wispT = 0, wispK = 0, wellT = 0, chimeT = 0, crystT = 0
  const actions: Record<string, (who: 'me' | 'pal') => string> = {
    wisps: (who) => { wispT = 30; return who === 'me' ? 'The wisps wake, and dance in circles round you.' : 'Your partner woke the wisps.' },
    moonwell: (who) => { wellT = 25; burst(MOONWELL.x, MOONWELL.y, MOONWELL.z, ['#e8f6ff', '#bfeaff', '#ffffff'], 40, MOONWELL.w * 1.4, 1.2); return who === 'me' ? 'The moonwell fills with soft silver light.' : 'Your partner touched the moonwell, and it glows.' },
    chimes: (who) => { chimeT = 9; return who === 'me' ? 'The stones ring low and clear, like a lullaby.' : 'Your partner played the stone chimes.' },
    crystals: (who) => { crystT = 16; burst(KNOLL.cx, H(KNOLL.cx, KNOLL.z) + 1, KNOLL.z, ['#c9a6ff', '#a6f2ff', '#ffffff', '#ffc6f0'], 50, 9, 0.8); return who === 'me' ? 'The crystals wake and hum in many colours.' : 'Your partner woke the crystals.' },
  }
  const WX = 40, WZ = -45, WY = H(WX, WZ), m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), v = new THREE.Vector3()
  const update = (dt: number, t: number, me: THREE.Vector3, night: number) => {
    // glows follow the night
    const glowK = 0.35 + night * 1.3
    capMatA.emissiveIntensity = capMatB.emissiveIntensity = glowK
    wellT = Math.max(0, wellT - dt); const wk = Math.min(1, wellT / 6)
    wellMat.emissiveIntensity = 0.15 + night * 0.35 + wk * 1.6; orbMat.emissiveIntensity = 0.3 + night * 0.8 + wk * 2
    crystT = Math.max(0, crystT - dt); const ck = Math.min(1, crystT / 5)
    crystalMat.emissiveIntensity = 0.6 + night * 0.6 + ck * (1.4 + Math.sin(t * 5) * 0.6); crystalMat2.emissiveIntensity = 0.6 + night * 0.6 + ck * (1.4 + Math.cos(t * 4) * 0.6)
    if (ck > 0) crystalMat.emissive.setHSL((0.75 + t * 0.1) % 1, 0.8, 0.6); else crystalMat.emissive.set('#a06bff')
    haloMat.opacity = 0.15 + night * 0.7 + ck * 0.3
    shaftMat.opacity = 0.05 * (1 - night)
    // chimes swing, the stones answer with a glow
    chimeT = Math.max(0, chimeT - dt); const amp = (chimeT / 9) ** 1.5
    for (let i = 0; i < CHIMES; i++) {
      const sw = amp * 0.45 * Math.sin(t * (3.2 + i * 0.37) + i) + 0.02 * Math.sin(t * 0.8 + i)
      qt.setFromEuler(e.set(sw, 0, amp * 0.15 * Math.sin(t * 2.1 + i * 2)))
      m4.compose(v.set(chimeX0 + i, chimeTop - 0.35, chimeZ), qt, sc.set(1, 0.9 + i * 0.12, 1)); chimes.setMatrixAt(i, m4)
    }
    chimes.instanceMatrix.needsUpdate = true
    stoneMat.emissiveIntensity = amp * 0.5 + night * 0.04; (chimes.material as THREE.MeshLambertMaterial).emissiveIntensity = amp * 0.8
    // the waterfall runs
    for (let k = 0; k < fallMats.length; k++) fallMats[k].map!.offset.y += dt * (0.9 + k * 0.5)
    // wisps: drifting round their glade, or swirling up round whoever woke them
    wispT = Math.max(0, wispT - dt); wispK += ((wispT > 0 ? 1 : 0) - wispK) * Math.min(1, dt * 1.2)
    for (let i = 0; i < NW; i++) {
      const a = wA[i] + t * wS[i], ix = WX + Math.cos(a) * wD[i], iz = WZ + Math.sin(a) * wD[i], iy = WY + 1.4 + Math.sin(t * 0.7 + wP[i]) * 0.8
      const b = wA[i] + t * (1.2 + wS[i] * 2), r = 1.2 + (i % 6) * 0.35, sx = WX + Math.cos(b) * r, sz = WZ + Math.sin(b) * r, sy = WY + 0.4 + ((i / NW + t * 0.12) % 1) * 4.5
      wisps.pos[i * 3] = ix + (sx - ix) * wispK; wisps.pos[i * 3 + 1] = iy + (sy - iy) * wispK; wisps.pos[i * 3 + 2] = iz + (sz - iz) * wispK
    }
    wisps.g.attributes.position.needsUpdate = true; wisps.m.opacity = 0.35 + night * 0.5 + wispK * 0.4; wisps.m.size = 0.7 + wispK * 0.5
    // fireflies and mist wrap round you, so they are always near
    for (let i = 0; i < NF; i++) {
      const w = (b: number, c: number) => c + ((((b - c) % 90) + 135) % 90) - 45
      flies.pos[i * 3] = w(fB[i * 3], me.x) + Math.sin(t * 0.5 + i) * 0.6; flies.pos[i * 3 + 2] = w(fB[i * 3 + 2], me.z) + Math.cos(t * 0.4 + i * 1.3) * 0.6
      flies.pos[i * 3 + 1] = me.y + fB[i * 3 + 1] + Math.sin(t * 0.9 + i * 0.7) * 0.3
    }
    flies.g.attributes.position.needsUpdate = true; flies.m.opacity = (0.15 + night * 0.85) * (0.75 + 0.25 * Math.sin(t * 3))
    for (let i = 0; i < NM; i++) {
      const w = (b: number, c: number) => c + ((((b - c) % 200) + 300) % 200) - 100
      mist.pos[i * 3] = w(mB[i * 2] + t * 0.3, me.x); mist.pos[i * 3 + 1] = me.y + 0.8 + (i % 3) * 0.6; mist.pos[i * 3 + 2] = w(mB[i * 2 + 1], me.z)
    }
    mist.g.attributes.position.needsUpdate = true
    // sparkles rise and fade
    for (let i = 0; i < NB; i++) {
      if (bl[i] <= 0) { spark.col[i * 3] = spark.col[i * 3 + 1] = spark.col[i * 3 + 2] = 0; continue }
      bl[i] -= dt; spark.pos[i * 3] += bv[i * 3] * dt; spark.pos[i * 3 + 1] += bv[i * 3 + 1] * dt; spark.pos[i * 3 + 2] += bv[i * 3 + 2] * dt
      const k = Math.min(1, Math.max(0, bl[i])); spark.col[i * 3] = bb[i * 3] * k; spark.col[i * 3 + 1] = bb[i * 3 + 1] * k; spark.col[i * 3 + 2] = bb[i * 3 + 2] * k
    }
    spark.g.attributes.position.needsUpdate = true; spark.g.attributes.color.needsUpdate = true
  }
  update(0, 0, new THREE.Vector3(MISTWOOD.spawn.x, H(MISTWOOD.spawn.x, MISTWOOD.spawn.z), MISTWOOD.spawn.z), 0)

  return { group, solids, canopies, flowers, actions, update }
}
