// Long Mere's meshes (a lazy chunk): log cabins on the shore, two jetties, a campsite with a fire you can light, a treehouse
// in an old oak, rowboats pulled up on the bank, reeds and lily pads, a heron, and birch and pine woods all round
// (instanced per 64 m cell, hidden beyond ~170 m). Static pieces are merged into one mesh per material.
import * as THREE from 'three'
import type { RealmQuality, RealmScene } from '../realms/types'
import type { Solid } from '../vegetation'
import type { Sphere } from '../camera'
import { seasonal } from '../vegetation'
import { LAKES, edgeR, height, landHeight, railDist, roadDist, slope, waterDepth } from '../terrain'
import { MERE } from '../outer'
import { box, cone, cyl, glow, instanced, merged, paint, place, rng, roomWalls } from '../realms/kit'
import { footY, nightGlow, pitched, tilt, windowAt, xf } from './farmScene'
import { CABINS, CAMP, HERON, JETTIES, LILIES, MERE_HELIPAD, MOTORBOAT_SPOT, TREEHOUSE, TREEHOUSE_FLOOR } from './mere'

const CELL = 64, TREE_FAR = 170

export function build(q: RealmQuality): RealmScene {
  const group = new THREE.Group(), solids: Solid[] = [], canopies: Sphere[] = [], parts: THREE.BufferGeometry[] = [], glass: THREE.BufferGeometry[] = [], leaves: THREE.BufferGeometry[] = []
  const R = rng(5521), glowM = nightGlow(), lake = LAKES.find((l) => l.name === 'Long Mere')!, deckY = lake.level + 0.35

  /* ---- log cabins: stacked logs, a green roof, a porch with a bench, a stone chimney ---- */
  CABINS.forEach((c, i) => {
    const w = 6, d = 5, H = 2.6, y0 = footY(c.x, c.z, w + 1, d + 3, c.yaw), p: THREE.BufferGeometry[] = [], gl: THREE.BufferGeometry[] = []
    const logA = i % 2 ? '#7a5434' : '#6e4a2e', logB = i % 2 ? '#8a6240' : '#7d5836'
    p.push(box(w + 0.4, 2.0, d + 0.4, '#7f7a70', 0, -1.8, 0))
    for (let k = 0; k < 8; k++) { const y = 0.2 + k * (H / 8), col = k % 2 ? logA : logB, t = H / 8 + 0.02
      p.push(box(w + 0.3, t, 0.32, col, 0, y, -d / 2), box(0.32, t, d + 0.3, col, -w / 2, y, 0), box(0.32, t, d + 0.3, col, w / 2, y, 0))
      p.push(box(1.9, t, 0.32, col, -w / 2 + 0.95, y, d / 2), box(2.5, t, 0.32, col, w / 2 - 1.25, y, d / 2)) } // front wall around the door
    p.push(box(1.6, 0.5, 0.32, logB, -w / 2 + 1.9 + 0.8, 0.2 + H - 0.5, d / 2), box(1.0, 1.95, 0.1, '#4a3424', -w / 2 + 2.7, 0.2, d / 2 + 0.05)) // over the door, the door
    p.push(...pitched(w + 0.3, d + 0.3, 1.9, H + 0.2, logA, '#3f5a44', 0.55))
    p.push(box(0.8, 3.6, 0.8, '#8f8a80', w / 2 - 0.2, 0.2, -d / 2 + 1.0)) // chimney on the gable side
    windowAt(p, gl, 1.0, 0.8, w / 2 - 1.3, 1.1, d / 2 + 0.17, 0, '#e8dcc0'); windowAt(p, gl, 0.8, 0.8, 0, 1.1, -d / 2 - 0.17, 0, '#e8dcc0')
    p.push(box(w, 0.16, 1.8, '#8a6a48', 0, 0.2, d / 2 + 0.9), box(w + 0.3, 0.12, 2.2, '#3f5a44', 0, 2.45, d / 2 + 1.0))
    for (const x of [-w / 2 + 0.2, w / 2 - 0.2]) p.push(box(0.16, 2.25, 0.16, '#6e4a2e', x, 0.2, d / 2 + 1.7))
    p.push(box(1.4, 0.08, 0.4, '#9a7a56', w / 2 - 1.2, 0.62, d / 2 + 0.5), box(0.1, 0.42, 0.36, '#6e4a2e', w / 2 - 1.8, 0.2, d / 2 + 0.5), box(0.1, 0.42, 0.36, '#6e4a2e', w / 2 - 0.6, 0.2, d / 2 + 0.5)) // porch bench
    parts.push(...xf(p, c.x, y0, c.z, c.yaw)); glass.push(...xf(gl, c.x, y0, c.z, c.yaw)); solids.push(...roomWalls(c.x, c.z, c.yaw, w, d, 0))
  })

  /* ---- jetties: plank decks on posts at the water's edge, a lantern at the end ---- */
  const lanterns: THREE.Sprite[] = []
  for (const j of JETTIES) {
    const p: THREE.BufferGeometry[] = [], len = j.len
    for (let s = 0; s < len; s += 0.32) p.push(box(1.9, 0.07, 0.28, s % 0.64 < 0.32 ? '#9a7a56' : '#8d6e4c', 0, deckY - 0.07, s + 0.16))
    for (const sx of [-0.85, 0.85]) {
      p.push(box(0.12, 0.12, len, '#6e5236', sx, deckY - 0.2, len / 2))
      for (let s = 0; s <= len; s += 2.5) { const wx = j.x + Math.sin(j.yaw) * s + Math.cos(j.yaw) * sx, wz = j.z + Math.cos(j.yaw) * s - Math.sin(j.yaw) * sx, floor = landHeight(wx, wz) - 0.4; p.push(cyl(0.1, 0.1, deckY - floor, '#5e4630', sx, floor, s, 6)) }
    }
    p.push(box(0.1, 1.4, 0.1, '#5e4630', 0.85, deckY, len - 0.3))
    xf(p, j.x, 0, j.z, j.yaw); parts.push(...p)
    const L = glow('#ffcf8a', 1.4, 0); L.position.set(j.x + Math.sin(j.yaw) * (len - 0.3) + Math.cos(j.yaw) * 0.85, deckY + 1.5, j.z + Math.cos(j.yaw) * (len - 0.3) - Math.sin(j.yaw) * 0.85); group.add(L); lanterns.push(L)
  }

  /* ---- rowboats pulled up on the bank beside each jetty, one turned over ---- */
  const rowboat = (x: number, z: number, yaw: number, over: boolean) => {
    const p = [box(0.9, 0.08, 2.6, '#6e5236', 0, 0.06, 0), box(0.07, 0.42, 2.6, '#3f6a8a', -0.48, 0.06, 0), box(0.07, 0.42, 2.6, '#3f6a8a', 0.48, 0.06, 0), box(1.0, 0.42, 0.07, '#3f6a8a', 0, 0.06, -1.3), paint(new THREE.ConeGeometry(0.52, 0.9, 4).rotateY(Math.PI / 4).rotateX(Math.PI / 2), '#3f6a8a', 0, 0.26, 1.75), box(0.9, 0.06, 0.3, '#9a7a56', 0, 0.3, 0.2)]
    if (over) for (const g of p) g.rotateZ(Math.PI).translate(0, 0.5, 0)
    parts.push(...xf(p, x, height(x, z), z, yaw)); solids.push({ x, z, r: 0.9 })
  }
  JETTIES.forEach((j, i) => rowboat(j.x - Math.sin(j.yaw) * 1.5 + Math.cos(j.yaw) * 3.2, j.z - Math.cos(j.yaw) * 1.5 - Math.sin(j.yaw) * 3.2, j.yaw + 0.3, i === 1))

  /* ---- the campsite: two tents, a ring of stones, logs to sit on, a fire to light ---- */
  const fire = new THREE.Group(), fy = height(CAMP.x, CAMP.z)
  {
    const p: THREE.BufferGeometry[] = []
    for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; p.push(paint(new THREE.DodecahedronGeometry(0.2, 0).scale(1, 0.6, 1), '#8f8a80', Math.cos(a) * 0.65, 0.08, Math.sin(a) * 0.65)) }
    for (let k = 0; k < 4; k++) p.push(tilt(new THREE.CylinderGeometry(0.06, 0.07, 0.8, 6), '#4a3424', Math.cos(k * 1.6) * 0.18, 0.2, Math.sin(k * 1.6) * 0.18, 1.0, 0, k * 1.6))
    for (const s of [1, -1]) p.push(tilt(new THREE.CylinderGeometry(0.22, 0.24, 2.0, 8), '#6e4a2e', s * 2.2, 0.24, 0, Math.PI / 2, 0, 0)) // log seats
    p.push(...[[-3.4, -3.2, 0.3, '#c96a3a'], [3.2, -3.6, -0.4, '#5a8a6a']].flatMap(([x, z, yaw, col]) => { // tents: a ridge prism and a dark doorway
      const t = [paint(new THREE.CylinderGeometry(1.25, 1.25, 2.4, 3, 1).rotateX(Math.PI / 2).rotateZ(Math.PI), col as string, 0, 0.62, 0), box(0.6, 0.9, 0.04, '#2c2620', 0, 0, 1.22)]
      return xf(t, x as number, 0, z as number, yaw as number)
    }))
    xf(p, CAMP.x, fy, CAMP.z, CAMP.yaw); parts.push(...p)
    solids.push({ x: CAMP.x, z: CAMP.z, r: 0.8 })
    for (const [x, z] of [[-3.4, -3.2], [3.2, -3.6]]) { const c = Math.cos(CAMP.yaw), s = Math.sin(CAMP.yaw); solids.push({ x: CAMP.x + x * c + z * s, z: CAMP.z - x * s + z * c, r: 1.3 }) }
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.75, 7).translate(0, 0.38, 0), new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true, opacity: 0.9 }))
    const flame2 = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.5, 6).translate(0, 0.25, 0), new THREE.MeshBasicMaterial({ color: '#fff0a0' }))
    const halo = glow('#ffa040', 3.2, 0.8); halo.position.y = 0.6
    fire.add(flame, flame2, halo); fire.position.set(CAMP.x, fy + 0.12, CAMP.z); fire.visible = false; group.add(fire)
  }

  /* ---- the treehouse in an old oak: trunk, boughs, a deck on the branches, a little hut, a ladder ---- */
  {
    const T = TREEHOUSE, y0 = TREEHOUSE_FLOOR.y - 4.8, p: THREE.BufferGeometry[] = [], dk = 4.6
    p.push(cyl(0.7, 1.05, 9, '#5e4630', 0, -0.6, 0, 10))
    for (let k = 0; k < 5; k++) { const a = k * 1.25; p.push(tilt(new THREE.CylinderGeometry(0.22, 0.38, 4.2, 7), '#5e4630', Math.cos(a) * 1.5, 7.2, Math.sin(a) * 1.5, Math.sin(a) * 0.9, -Math.cos(a) * 0.9)) }
    p.push(box(4.2, 0.2, 4.2, '#9a7a56', 0, dk, 0))
    for (const [x, z, w, d] of [[0, -2.05, 4.2, 0.1], [-2.05, 0, 0.1, 4.2], [2.05, 0, 0.1, 4.2]] as const) p.push(box(w, 0.9, d, '#8a6a48', x, dk + 0.2, z))
    p.push(box(2.4, 1.9, 2.0, '#b08a5c', 0.5, dk + 0.2, -0.8), ...xf(pitched(2.4, 2.0, 1.0, dk + 2.1, '#b08a5c', '#7a3f32', 0.3), 0.5, 0, -0.8, 0), box(0.7, 1.3, 0.06, '#4a3424', 0.5, dk + 0.2, 0.22))
    for (const s of [-0.3, 0.3]) p.push(tilt(new THREE.BoxGeometry(0.07, dk + 0.9, 0.07), '#6e5236', s, (dk + 0.9) / 2 - 0.2, 2.35, -0.12)) // ladder rails, leaning
    for (let y = 0.4; y < dk; y += 0.42) p.push(box(0.6, 0.05, 0.07, '#6e5236', 0, y, 2.35 + (dk / 2 - y) * 0.12 - 0.27))
    parts.push(...xf(p, T.x, y0, T.z, T.yaw))
    for (let k = 0; k < 6; k++) { const a = k * 1.05 + 0.3, r = k ? 2.6 : 0, cx = Math.cos(a) * r, cz = Math.sin(a) * r, cy = 9 + (k % 2) * 0.8
      leaves.push(paint(new THREE.IcosahedronGeometry(k ? 2.4 : 3.0, 1).scale(1, 0.75, 1), '#477f3a', ...rot(cx, cz, T.yaw, T.x, T.z, y0 + cy))) }
    solids.push({ x: T.x, z: T.z, r: 1.1 }); canopies.push({ x: T.x, y: y0 + 9.4, z: T.z, r: 4.6 })
  }

  /* ---- reeds along the shallows, lily pads in the bay, a heron standing very still ---- */
  const reedM: THREE.Matrix4[] = [], lilyM: THREE.Matrix4[] = []
  for (let k = 0; k < (q.mobile ? 160 : 320); k++) {
    const a = R() * Math.PI * 2; let r = 20
    while (r < 75 && waterDepth(MERE.x + Math.cos(a) * r, MERE.z + Math.sin(a) * r) > 0.35) r += 0.7
    r += (R() - 0.6) * 2.2; const x = MERE.x + Math.cos(a) * r, z = MERE.z + Math.sin(a) * r, dpt = waterDepth(x, z)
    if (dpt > 0.5 || dpt < 0.02 || JETTIES.some((j) => Math.hypot(x - j.x, z - j.z) < 6)) continue
    reedM.push(place(x, height(x, z), z, R() * 6, 0.8 + R() * 0.6))
  }
  for (let k = 0; k < 40; k++) { const x = LILIES.x + (R() - 0.5) * 9, z = LILIES.z + (R() - 0.5) * 9; if (waterDepth(x, z) > 0.25) lilyM.push(place(x, lake.level + 0.02, z, R() * 6, 0.6 + R() * 0.7)) }
  const reedGeo = merged([0, 1, 2].flatMap((k) => [tilt(new THREE.PlaneGeometry(0.05, 1.6).translate(0, 0.8, 0), '#6f8f44', Math.cos(k * 2.1) * 0.12, 0, Math.sin(k * 2.1) * 0.12, 0.08, 0, k * 1.2), tilt(new THREE.CylinderGeometry(0.035, 0.035, 0.26, 5), '#6b4a2e', Math.cos(k * 2.1) * 0.12, 1.45, Math.sin(k * 2.1) * 0.12)])).geometry
  group.add(instanced(reedGeo, seasonal(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })), reedM, false))
  const lilyGeo = merged([paint(new THREE.CircleGeometry(0.5, 9, 0.3, Math.PI * 2 - 0.3).rotateX(-Math.PI / 2), '#4f8a3e'), paint(new THREE.ConeGeometry(0.12, 0.14, 6), '#f4c8d8', 0.15, 0.06, 0.1)]).geometry
  group.add(instanced(lilyGeo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), lilyM, false))
  { const hy = Math.max(height(HERON.x, HERON.z), lake.level - 0.3), p = [box(0.03, 0.55, 0.03, '#d8b060', -0.05, 0, 0), box(0.03, 0.55, 0.03, '#d8b060', 0.05, 0, 0), paint(new THREE.SphereGeometry(0.22, 8, 6).scale(0.8, 0.9, 1.6), '#9aa4ae', 0, 0.75, 0), box(0.06, 0.45, 0.06, '#c8ccd0', 0, 0.85, 0.28), paint(new THREE.SphereGeometry(0.08, 8, 6), '#eef0f2', 0, 1.33, 0.32), paint(new THREE.ConeGeometry(0.025, 0.24, 5).rotateX(Math.PI / 2), '#d8b060', 0, 1.33, 0.5)]
    parts.push(...xf(p, HERON.x, hy, HERON.z, HERON.yaw + 1.2)) }

  /* ---- woods: birches and pines in a ring round the lake, kept off the shore, the buildings, the rail and the edge ---- */
  const keep = [...CABINS.map((c) => ({ x: c.x, z: c.z, r: 9 })), { x: CAMP.x, z: CAMP.z, r: 9 }, { x: TREEHOUSE.x, z: TREEHOUSE.z, r: 7 }, { x: MERE_HELIPAD.x, z: MERE_HELIPAD.z, r: 14 }, ...JETTIES.map((j) => ({ x: j.x, z: j.z, r: 7 })), { x: MOTORBOAT_SPOT.x, z: MOTORBOAT_SPOT.z, r: 4 }]
  const cells = new Map<string, { pine: THREE.Matrix4[]; birch: THREE.Matrix4[] }>()
  const want = Math.round((q.mobile ? 380 : 700) * Math.min(1, q.trees))
  for (let k = 0, n = 0; k < want * 4 && n < want; k++) {
    const a = R() * Math.PI * 2, r = 52 + Math.sqrt(R()) * 70, x = MERE.x + Math.cos(a) * r, z = MERE.z + Math.sin(a) * r
    if (edgeR(x, z) > 366 || waterDepth(x, z) > 0 || railDist(x, z) < 7 || roadDist(x, z) < 6 || slope(x, z) > 0.6 || keep.some((c) => (x - c.x) ** 2 + (z - c.z) ** 2 < c.r * c.r)) continue
    let shore = false; for (let s = 0; s < 6 && !shore; s++) if (waterDepth(x + Math.cos(s) * 5, z + Math.sin(s) * 5) > 0) shore = true // a strip of open bank all round
    if (shore) continue
    const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`; let c = cells.get(key); if (!c) cells.set(key, (c = { pine: [], birch: [] }))
    const y = height(x, z), s = 0.75 + R() * 0.6, pine = R() < 0.5
    ;(pine ? c.pine : c.birch).push(place(x, y - 0.1, z, R() * 6, s))
    solids.push({ x, z, r: pine ? 0.35 * s : 0.22 * s }); canopies.push({ x, y: y + (pine ? 4.5 : 5.2) * s, z, r: (pine ? 1.8 : 1.9) * s }); n++
  }
  const pineGeo = merged([cyl(0.18, 0.28, 2.2, '#5a4030', 0, 0, 0, 6), cone(2.0, 3.0, '#2f5a3a', 0, 1.6, 0, 8), cone(1.55, 2.6, '#356645', 0, 3.2, 0, 8), cone(1.0, 2.2, '#3c7050', 0, 4.8, 0, 8)]).geometry
  const birchTrunk = merged([cyl(0.12, 0.18, 6.2, '#ece8de', 0, 0, 0, 6), box(0.26, 0.08, 0.26, '#3a3430', 0, 1.4, 0), box(0.26, 0.08, 0.26, '#3a3430', 0, 2.7, 0), box(0.26, 0.08, 0.26, '#3a3430', 0, 4.1, 0)]).geometry
  const birchCrown = merged([paint(new THREE.IcosahedronGeometry(1.5, 0), '#7fb04e', 0, 5.6, 0), paint(new THREE.IcosahedronGeometry(1.1, 0), '#8cbc58', 0.6, 4.6, 0.3), paint(new THREE.IcosahedronGeometry(1.0, 0), '#75a648', -0.5, 4.8, -0.4)]).geometry
  const barkM = new THREE.MeshLambertMaterial({ vertexColors: true }), leafM = seasonal(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })), pineM = seasonal(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }))
  const woods: { m: THREE.InstancedMesh; x: number; z: number }[] = []
  for (const c of cells.values()) {
    const ms = [c.pine.length ? instanced(pineGeo, pineM, c.pine) : null, c.birch.length ? instanced(birchTrunk, barkM, c.birch) : null, c.birch.length ? instanced(birchCrown, leafM, c.birch) : null]
    for (const m of ms) if (m) { group.add(m); woods.push({ m, x: m.boundingSphere!.center.x, z: m.boundingSphere!.center.z }) }
  }

  group.add(merged(parts), merged(glass, glowM.m, false), merged(leaves, leafM))
  let fireOn = false
  return {
    group, solids, canopies,
    flowers: [new THREE.Vector3(LILIES.x, lake.level + 0.6, LILIES.z), new THREE.Vector3(CAMP.x + 6, fy + 1, CAMP.z)],
    actions: {
      'mere-campfire': () => { fireOn = !fireOn; fire.visible = fireOn; return fireOn ? 'The fire catches and crackles. Warm hands, slow evening.' : 'You let the fire settle into embers.' },
      'mere-skip': () => { const n = 2 + Math.floor(R() * 5); return `Plip${', plip'.repeat(n - 1)}… ${n} skips!` },
    },
    update(_dt, t, me, night) {
      glowM.set(night); for (const L of lanterns) L.material.opacity = night * 0.9
      if (fire.visible) { const f = 0.85 + 0.15 * Math.sin(t * 13) + 0.08 * Math.sin(t * 29); fire.children[0].scale.set(1, f, 1); fire.children[1].scale.set(1, 2 - f, 1) }
      for (const w of woods) w.m.visible = Math.hypot(w.x - me.x, w.z - me.z) < TREE_FAR + CELL * 0.5
    },
  }
}
/** rotate a local offset by yaw and add a world origin, as the x, y, z arguments of paint */
function rot(lx: number, lz: number, yaw: number, ox: number, oz: number, y: number): [number, number, number] {
  const c = Math.cos(yaw), s = Math.sin(yaw); return [ox + lx * c + lz * s, y, oz - lx * s + lz * c]
}
