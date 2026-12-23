import * as THREE from 'three'

/**
 * The cottage's annex: a kitchen, dining and TV lounge and a small bathroom, attached to the house's left wall
 * (house-local x -8.3..-2.8). Every electric device carries a "NINJA" badge (a drawn wordmark with a shuriken
 * glyph, a stand-in for the brand, not official artwork) and its product name.
 */
export const ANNEX = { x0: -8.3, x1: -2.8 }

export interface AnnexCtx {
  G: THREE.Group; roof: THREE.Group; walls: THREE.Mesh[]; lit: THREE.MeshBasicMaterial[]
  part: (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, shadow?: boolean) => THREE.Mesh
  wall: (a: number, b: number, y0: number, y1: number, at: number, side: 'x' | 'z', inSign?: number) => void
  W: (lx: number, lz: number, r: number) => void
  box: (w: number, h: number, d: number, x?: number, y?: number, z?: number) => THREE.BufferGeometry
  merged: (p: [THREE.BufferGeometry, string][]) => THREE.BufferGeometry
  tex: (w: number, h: number, draw: (x: CanvasRenderingContext2D) => void) => THREE.Texture
  lam: (o: THREE.MeshLambertMaterialParameters) => THREE.MeshLambertMaterial
  floorMat: THREE.Material; wallMat: THREE.Material; stone: THREE.Material; white: THREE.Material
  roofMat: THREE.Material; paneMat: THREE.Material
  WZ: number; WH: number; TH: number; RIDGE_Z: number; RIDGE_Y: number; EAVE_Y: number
  /** the walls' extra lift (doorway lintels are divided by it so doors keep their height) */
  S: number
}

const badges = new Map<string, THREE.MeshBasicMaterial>()
function ninjaMat(c: AnnexCtx, name: string) {
  let m = badges.get(name); if (m) return m
  const t = c.tex(256, 96, (x) => {
    x.fillStyle = '#15171b'; x.fillRect(0, 0, 256, 96); x.strokeStyle = '#d9262c'; x.lineWidth = 5; x.strokeRect(3, 3, 250, 90)
    x.save(); x.translate(40, 38); x.fillStyle = '#d9262c'; x.beginPath()
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 - Math.PI / 2, r = i % 2 ? 7 : 24; x.lineTo(Math.cos(a) * r, Math.sin(a) * r) }
    x.closePath(); x.fill(); x.fillStyle = '#15171b'; x.beginPath(); x.arc(0, 0, 5, 0, 7); x.fill(); x.restore()
    x.fillStyle = '#fff'; x.font = '900 46px "Gabarito", Arial Black, sans-serif'; x.textBaseline = 'middle'; x.fillText('NINJA', 78, 38)
    x.fillStyle = '#d6d8dc'; x.font = '600 21px "Gabarito", Arial, sans-serif'; x.textAlign = 'center'; x.fillText(name.replace(/^Ninja /, ''), 128, 77)
  })
  m = new THREE.MeshBasicMaterial({ map: t, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); badges.set(name, m); return m
}

function kit(c: AnnexCtx) {
  const { G, box } = c
  const P: [THREE.BufferGeometry, string][] = []
  const add = (w: number, h: number, d: number, x: number, y: number, z: number, col: string) => P.push([box(w, h, d, x, y, z), col])
  const cyl = (r: number, h: number, x: number, y: number, z: number, col: string, r2 = r) => P.push([new THREE.CylinderGeometry(r2, r, h, 14).translate(x, y, z), col])
  /** a Ninja name plate: face = which way it looks (+z, -z, +x, -x, or up) */
  const badge = (name: string, w: number, x: number, y: number, z: number, face: '+z' | '-z' | '+x' | 'up') => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.375), ninjaMat(c, name)); m.position.set(x, y, z)
    if (face === '-z') m.rotation.y = Math.PI; else if (face === '+x') m.rotation.y = Math.PI / 2; else if (face === 'up') m.rotation.x = -Math.PI / 2
    G.add(m)
  }
  const screen = (w: number, h: number, a: string, b: string, x: number, y: number, z: number, ry: number, rx = 0) => {
    const t = c.tex(64, 64, (g) => { const gr = g.createLinearGradient(0, 0, 64, 64); gr.addColorStop(0, a); gr.addColorStop(1, b); g.fillStyle = gr; g.fillRect(0, 0, 64, 64) })
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t })); m.position.set(x, y, z); m.rotation.set(rx, ry, 0, 'YXZ'); G.add(m); return m
  }

  return { P, add, cyl, badge, screen }
}

export function buildAnnex(c: AnnexCtx) {
  const { G, WZ, WH, TH, box, part } = c
  const { x0, x1 } = ANNEX, len = x1 - x0, cx = (x0 + x1) / 2
  const { P, add, cyl, badge, screen } = kit(c)

  // --- shell: floor, footing, walls (the far wall and the two long walls), roof extension, gable, windows
  part(c.box(len, 0.1, WZ * 2, cx, -0.04, 0), c.floorMat, 0, 0, 0, false)
  for (const sz of [-1, 1]) part(box(len + 0.4, 0.9, 0.36, cx, -0.31, sz * WZ), c.stone, 0, 0, 0, false)
  part(box(0.36, 0.9, WZ * 2 + 0.2, x0, -0.31, 0), c.stone, 0, 0, 0, false)
  // the front wall rises to the roof like the house's own front (the roof meets it at FRONT_H, not at the eaves height WH)
  c.wall(x0, -2.8, 0, WH, -WZ, 'z'); c.wall(x0, -2.8, 0, c.RIDGE_Y - (WZ - c.RIDGE_Z) * 0.522, WZ, 'z'); c.wall(-WZ, WZ, 0, WH, x0, 'x')
  {
    const sh = new THREE.Shape(), sl = c.EAVE_Y + 0.157
    sh.moveTo(-WZ, WH); sh.lineTo(WZ, WH); sh.lineTo(WZ, c.RIDGE_Y - (WZ - c.RIDGE_Z) * 0.522); sh.lineTo(c.RIDGE_Z, c.RIDGE_Y); sh.lineTo(-WZ, sl)
    const g = new THREE.ExtrudeGeometry(sh, { depth: TH, bevelEnabled: false }); g.rotateY(-Math.PI / 2); g.translate(x0 + TH / 2, 0, 0)
    c.walls.push(part(g, c.wallMat, 0, 0, 0))
  }
  const slope = Math.atan(1.75 / 3.35), rw = len + 0.35 - 0.0, rx = x0 - 0.35 + rw / 2 - 0.0
  for (const front of [false, true]) {
    // like the house: the back slope stops over the back wall (the wing is behind it; an overhang poked out of the wing's side wall)
    const run = front ? 3.35 : c.RIDGE_Z + WZ, rl = Math.hypot(run, run * 1.75 / 3.35) + 0.12, d = rl / 2 - 0.06
    const g = box(rw, 0.14, rl); const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * 5, u.getY(i) * 2.4)
    const m = new THREE.Mesh(g, c.roofMat); m.castShadow = m.receiveShadow = true
    m.position.set(rx, c.RIDGE_Y + 0.04 - d * Math.sin(slope), c.RIDGE_Z + (front ? d : -d) * Math.cos(slope)); m.rotation.x = front ? slope : -slope; c.roof.add(m)
  }
  const cap = new THREE.Mesh(box(rw, 0.14, 0.34), c.lam({ color: '#5e3a30' })); cap.position.set(rx, c.RIDGE_Y + 0.08, c.RIDGE_Z); c.roof.add(cap)
  const fas = new THREE.Mesh(box(rw, 0.16, 0.06), c.white); fas.position.set(rx, c.EAVE_Y - 0.06, c.RIDGE_Z + 3.35 + 0.02); c.roof.add(fas)
  for (const [x, z, ry] of [[-7.0, WZ + TH / 2 + 0.01, 0], [-4.4, WZ + TH / 2 + 0.01, 0], [-6.1, -WZ - TH / 2 - 0.01, Math.PI]] as const) {
    const wg = new THREE.Group(); wg.position.set(x, 1.5, z); wg.rotation.y = ry
    wg.add(new THREE.Mesh(box(1.0, 0.9, 0.02), c.paneMat))
    for (const [w, h, px, py] of [[1.14, 0.07, 0, 0.485], [1.14, 0.07, 0, -0.485], [0.07, 0.9, -0.535, 0], [0.07, 0.9, 0.535, 0], [0.04, 0.9, 0, 0], [1.0, 0.04, 0, 0]] as const) { const f = new THREE.Mesh(box(w, h, 0.05, px, py, 0.02), c.white); wg.add(f) }
    G.add(wg)
  }
  { const fh = c.RIDGE_Y - (WZ - c.RIDGE_Z) * 0.522; c.walls.push(part(box(TH + 0.06, fh, TH + 0.06, 0, fh / 2, 0), c.lam({ color: '#5a3b26' }), x0, 0, WZ)) } // oak corner post (closes the walls' notch)
  // bathroom partition: a wall at x -5.05 and a short return at z 0.6 (the opening faces the dining area)
  const thin = (w: number, d: number, x: number, z: number) => { const m = part(box(w, WH, d), c.wallMat, x, WH / 2, z); c.walls.push(m); return m }
  thin(0.12, 1.05, -5.05, 1.62); thin(0.9, 0.12, -4.6, 0.6)

  // --- kitchen run along the back wall (interior face z -2.15; counters 0.6 deep, tops at 0.9)
  const KZ = -1.85
  add(0.8, 1.85, 0.7, -7.75, 0.925, -1.8, '#c9ced4'); add(0.74, 0.02, 0.01, -7.75, 1.2, -1.44, '#7c838b'); add(0.04, 0.5, 0.04, -7.45, 1.0, -1.42, '#7c838b') // fridge
  badge('Ninja CoolBox Fridge', 0.5, -7.75, 1.52, -1.447, '+z')
  add(1.0, 0.86, 0.6, -6.85, 0.43, KZ, '#8b5a36'); add(1.02, 0.04, 0.62, -6.85, 0.88, KZ, '#c79660') // cabinet + sink counter
  add(0.46, 0.03, 0.34, -6.85, 0.9, KZ + 0.02, '#2b2d31'); cyl(0.012, 0.28, -6.85, 1.04, KZ - 0.2, '#c5c9ce'); add(0.03, 0.03, 0.16, -6.85, 1.17, KZ - 0.12, '#c5c9ce')
  add(0.8, 0.86, 0.6, -5.9, 0.43, KZ, '#222428'); add(0.7, 0.4, 0.02, -5.9, 0.42, KZ + 0.31, '#0d1a22'); add(0.6, 0.03, 0.03, -5.9, 0.72, KZ + 0.33, '#c5c9ce') // oven
  add(0.82, 0.04, 0.62, -5.9, 0.88, KZ, '#17181b'); for (const [dx, dz] of [[-0.18, -0.12], [0.18, -0.12], [-0.18, 0.12], [0.18, 0.12]]) cyl(0.09, 0.012, -5.9 + dx, 0.91, KZ + dz, '#4a4d54')
  badge('Ninja Smart Oven', 0.34, -5.9, 0.8, KZ + 0.312, '+z'); badge('Ninja Induction Hob', 0.3, -5.9, 0.918, KZ + 0.02, 'up')
  add(2.1, 0.86, 0.6, -4.45, 0.43, KZ, '#8b5a36'); add(2.12, 0.04, 0.62, -4.45, 0.88, KZ, '#c79660')
  for (let i = 0; i < 5; i++) add(0.38, 0.7, 0.01, -5.2 + i * 0.42, 0.45, KZ + 0.305, '#a06c44')
  add(0.5, 0.3, 0.38, -5.15, 1.05, KZ, '#2a2c30'); add(0.34, 0.24, 0.02, -5.22, 1.05, KZ + 0.2, '#0d1a22'); add(0.08, 0.24, 0.02, -4.98, 1.05, KZ + 0.2, '#6d727a') // microwave
  badge('Ninja Microwave', 0.2, -4.98, 1.14, KZ + 0.212, '+z')
  add(0.3, 0.34, 0.34, -4.62, 1.07, KZ, '#26282c'); cyl(0.06, 0.02, -4.62, 1.25, KZ + 0.18, '#555a62'); badge('Ninja Air Fryer', 0.2, -4.62, 1.0, KZ + 0.172, '+z')
  add(0.2, 0.12, 0.2, -4.2, 0.96, KZ, '#2a2c30'); cyl(0.085, 0.3, -4.2, 1.17, KZ, '#d8e6ea', 0.1); badge('Ninja Blender', 0.17, -4.2, 0.96, KZ + 0.102, '+z')
  add(0.22, 0.32, 0.24, -3.86, 1.06, KZ, '#2c2f33'); cyl(0.05, 0.1, -3.86, 1.0, KZ + 0.15, '#f3efe6'); badge('Ninja Coffee Maker', 0.17, -3.86, 1.2, KZ + 0.122, '+z')
  add(0.24, 0.17, 0.16, -3.58, 0.985, KZ, '#c9ced4'); add(0.2, 0.01, 0.02, -3.58, 1.07, KZ, '#25272b'); badge('Ninja Toaster', 0.14, -3.58, 1.0, KZ + 0.082, '+z')
  cyl(0.1, 0.2, -6.5, 1.0, KZ - 0.05, '#c9ced4', 0.12); cyl(0.04, 0.03, -6.5, 1.12, KZ - 0.05, '#25272b'); badge('Ninja Kettle', 0.13, -6.5, 1.0, KZ + 0.077, '+z')
  cyl(0.13, 0.22, -7.2, 1.01, KZ - 0.05, '#f1ece0', 0.15); badge('Ninja Rice Cooker', 0.16, -7.2, 1.0, KZ + 0.103, '+z')
  add(0.8, 0.7, 0.32, -4.1, 1.85, -2.0, '#8b5a36'); add(0.8, 0.7, 0.32, -7.0, 1.85, -2.0, '#8b5a36'); add(0.9, 0.08, 0.5, -5.9, 1.55, -1.92, '#b87333'); add(0.3, 0.55, 0.3, -5.9, 1.85, -2.0, '#b87333') // wall cabinets + hood
  for (let i = 0; i < 5; i++) cyl(0.018, 0.02, -5.2 + i * 0.42, 0.72, KZ + 0.315, '#d8b04a') // brass knobs
  // open oak shelves over the run with plates and storage jars
  for (const y of [1.45, 1.8]) add(1.5, 0.04, 0.26, -4.4, y, -2.02, '#7a4e2e')
  const plate = (r: number, x: number, y: number, z: number, col: string) => P.push([new THREE.CylinderGeometry(r, r * 0.8, 0.015, 14).rotateX(Math.PI / 2 - 0.25).translate(x, y, z), col])
  for (let i = 0; i < 6; i++) plate(0.1, -4.98 + i * 0.22, 1.58, -2.06, '#f3ead9')
  for (let i = 0; i < 5; i++) cyl(0.055, 0.16, -5.0 + i * 0.25, 1.9, -2.02, ['#d9c08a', '#b5524a', '#e8dcc3', '#6f9a86', '#c58f8a'][i])
  badge('Ninja Range Hood', 0.3, -5.9, 1.55, -1.664, '+z')

  // --- dining table, four chairs, laptop, smart speaker
  add(1.3, 0.05, 0.8, -5.0, 0.75, 0.1, '#8b5a36'); for (const [dx, dz] of [[-0.58, -0.32], [0.58, -0.32], [-0.58, 0.32], [0.58, 0.32]]) add(0.06, 0.73, 0.06, -5.0 + dx, 0.37, 0.1 + dz, '#a9824f')
  for (const dx of [-0.32, 0.32]) for (const s of [-1, 1]) { add(0.4, 0.04, 0.4, -5.0 + dx, 0.45, 0.1 + s * 0.68, '#7a4e2e'); add(0.4, 0.4, 0.04, -5.0 + dx, 0.68, 0.1 + s * 0.88, '#7a4e2e'); for (const [ax, az] of [[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]]) add(0.04, 0.44, 0.04, -5.0 + dx + ax, 0.22, 0.1 + s * 0.68 + az, '#a9824f') }
  add(0.32, 0.02, 0.22, -4.75, 0.785, 0.2, '#b9bec6'); { const lid = box(0.32, 0.22, 0.015).rotateX(-0.3).translate(-4.75, 0.9, 0.09); P.push([lid, '#b9bec6']) }
  screen(0.28, 0.18, '#9fd0ff', '#e8f3ff', -4.75, 0.9, 0.1 + 0.0, 0).position.z = 0.112; badge('Ninja Laptop', 0.14, -4.75, 0.9, 0.078, '-z')
  cyl(0.055, 0.15, -5.35, 0.86, -0.1, '#26282c'); cyl(0.058, 0.012, -5.35, 0.94, -0.1, '#5fd3ff'); badge('Ninja Smart Speaker', 0.11, -5.35, 0.85, -0.04, '+z')

  // --- TV lounge on the far wall: media cabinet, TV, soundbar, sofa, tower fan, wall air-conditioner, robot vacuum
  add(0.4, 0.45, 1.7, -7.9, 0.225, 0.4, '#a9824f'); add(0.1, 0.07, 0.95, -7.9, 0.485, 0.4, '#1d1e22'); badge('Ninja Soundbar', 0.2, -7.848, 0.485, 0.4, '+x')
  add(0.05, 0.62, 1.05, -8.1, 1.25, 0.4, '#16171a'); screen(0.98, 0.56, '#1d3b5c', '#6a4c93', -8.07, 1.25, 0.4, Math.PI / 2); badge('Ninja Smart TV', 0.28, -8.07, 0.9, 0.4, '+x')
  // the farmhouse island (the coffee corner sits on it, see coffee.ts): oak base with panelled doors, a thick butcher-block top, turned legs
  add(0.7, 0.8, 1.45, -6.6, 0.42, 0.55, '#8b5a36'); add(0.86, 0.08, 1.62, -6.6, 0.88, 0.55, '#c79660')
  for (const dz of [-0.36, 0.0, 0.36]) { add(0.012, 0.55, 0.3, -6.244, 0.45, 0.55 + dz, '#a06c44'); add(0.012, 0.55, 0.3, -6.956, 0.45, 0.55 + dz, '#a06c44'); cyl(0.016, 0.02, -6.236, 0.62, 0.55 + dz + 0.1, '#d8b04a') }
  for (const dx of [-0.38, 0.38]) for (const dz of [-0.76, 0.76]) cyl(0.04, 0.84, -6.6 + dx, 0.42, 0.55 + dz, '#7a4e2e')
  for (const dz of [-0.1, 1.2]) { cyl(0.13, 0.04, -7.15, 0.6, dz, '#8b5a36'); for (const [ax, az] of [[-0.08, -0.08], [0.08, -0.08], [-0.08, 0.08], [0.08, 0.08]]) add(0.03, 0.6, 0.03, -7.15 + ax, 0.3, dz + az, '#7a4e2e') }
  // hanging pot rack over the island: an oak frame on chains, copper pans
  add(0.05, 0.05, 1.3, -6.85, 2.05, 0.55, '#7a4e2e'); add(0.05, 0.05, 1.3, -6.35, 2.05, 0.55, '#7a4e2e'); for (const dz of [-0.62, 0.62]) add(0.55, 0.05, 0.05, -6.6, 2.05, 0.55 + dz, '#7a4e2e')
  for (const dz of [-0.62, 0.62]) add(0.01, 0.5, 0.01, -6.6, 2.3, 0.55 + dz, '#3a3a3a')
  for (let i = 0; i < 4; i++) { const z = 0.08 + i * 0.32, r = 0.09 + (i % 2) * 0.03; add(0.01, 0.16, 0.01, -6.6, 1.95, z, '#3a3a3a'); cyl(r, 0.06, -6.6, 1.84 - r * 0.2, z, '#c0743f'); add(0.02, 0.02, 0.2, -6.6, 1.84, z + r + 0.08, '#2b2b2b') }
  // a Welsh dresser on the front wall: cupboards below, plate rails above
  add(1.4, 0.85, 0.45, -7.25, 0.425, 1.88, '#7a4e2e'); add(1.46, 0.05, 0.5, -7.25, 0.875, 1.88, '#c79660'); add(1.4, 1.2, 0.22, -7.25, 1.5, 2.0, '#7a4e2e'); add(1.5, 0.08, 0.3, -7.25, 2.14, 1.98, '#4f3220')
  for (const y of [1.25, 1.65]) { add(1.32, 0.03, 0.2, -7.25, y, 1.9, '#8b5a36'); for (let i = 0; i < 5; i++) { const g = new THREE.CylinderGeometry(0.11, 0.09, 0.015, 14).rotateX(-Math.PI / 2 + 0.25).translate(-7.78 + i * 0.26, y + 0.12, 1.96); P.push([g, ['#f3ead9', '#9db8c9', '#f3ead9', '#c58f8a', '#f3ead9'][i]]) } }
  for (const dx of [-0.35, 0.35]) { add(0.6, 0.65, 0.012, -7.25 + dx, 0.42, 1.65, '#8b5a36'); cyl(0.018, 0.02, -7.25 + dx * 0.25, 0.48, 1.64, '#d8b04a') }
  cyl(0.1, 0.05, -7.7, 0.025, -0.75, '#26282c'); cyl(0.07, 1.0, -7.7, 0.55, -0.75, '#e9e9ea'); badge('Ninja Tower Fan', 0.12, -7.7, 0.8, -0.675, '+z')
  add(0.22, 0.28, 0.85, -8.05, 2.15, -0.9, '#f2f2f0'); add(0.1, 0.03, 0.8, -7.97, 2.06, -0.9, '#8a8f96'); badge('Ninja Cool Air AC', 0.3, -7.935, 2.17, -0.9, '+x')

  // --- bathroom: shower stall, washing machine, toilet with a smart seat, vanity with a smart mirror, water heater
  add(0.7, 0.04, 0.7, -4.62, 0.02, 1.78, '#dfe6ea'); for (const [px, pz] of [[-4.97, 1.43], [-4.27, 1.43], [-4.27, 2.13]]) add(0.04, 2.0, 0.04, px, 1.0, pz, '#b5bac1'); add(0.74, 0.04, 0.04, -4.62, 2.0, 1.43, '#b5bac1')
  cyl(0.012, 0.5, -4.9, 1.6, 2.1, '#c5c9ce'); cyl(0.07, 0.02, -4.78, 1.88, 2.06, '#c5c9ce', 0.05); badge('Ninja Rain Shower', 0.12, -4.62, 1.2, 2.1, '-z')
  add(0.6, 0.85, 0.6, -3.7, 0.425, 1.82, '#eceff2'); add(0.34, 0.34, 0.02, -3.7, 0.4, 1.51, '#2a3138'); add(0.5, 0.1, 0.02, -3.7, 0.76, 1.51, '#c8ccd2'); badge('Ninja Washer', 0.24, -3.7, 0.76, 1.508, '-z')
  add(0.38, 0.36, 0.5, -3.15, 0.18, 1.88, '#f3f5f7'); add(0.38, 0.45, 0.16, -3.15, 0.58, 2.06, '#f3f5f7'); add(0.36, 0.03, 0.4, -3.15, 0.38, 1.86, '#dfe3e7'); badge('Ninja Bidet Seat', 0.13, -3.15, 0.6, 1.975, '-z')
  add(0.7, 0.8, 0.45, -4.5, 0.4, 0.89, '#efe3cd'); add(0.72, 0.04, 0.47, -4.5, 0.82, 0.89, '#dfe6ea'); add(0.03, 0.14, 0.03, -4.5, 0.93, 0.74, '#c5c9ce')
  add(0.55, 0.75, 0.025, -4.5, 1.55, 0.675, '#b7d7ee'); badge('Ninja Smart Mirror', 0.2, -4.5, 1.12, 0.68, '+z')
  add(0.3, 0.4, 0.18, -3.5, 1.9, 2.05, '#f4f4f2'); badge('Ninja Water Heater', 0.16, -3.5, 1.95, 1.955, '-z')

  const body = new THREE.Mesh(c.merged(P), c.lam({ vertexColors: true })); body.castShadow = body.receiveShadow = true; G.add(body)
  // the robot vacuum patrols a slow ring by the doorway
  const rv = new THREE.Group(); const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.07, 18), c.lam({ color: '#25272b' })); disc.position.y = 0.045; rv.add(disc)
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.004, 14), new THREE.MeshBasicMaterial({ color: '#5fd3ff' })); ring.position.y = 0.082; rv.add(ring)
  const rb = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.056), ninjaMat(c, 'Ninja Robot Vacuum')); rb.rotation.x = -Math.PI / 2; rb.position.y = 0.088; rv.add(rb); G.add(rv)

  // --- collision: long walls, far wall, partition, counters, fridge, table, sofa
  for (let x = x0; x < -2.7; x += 0.45) { c.W(x, -WZ, 0.3); c.W(x, WZ, 0.3) }
  for (let z = -WZ; z <= WZ + 0.01; z += 0.45) c.W(x0, z, 0.3)
  for (let z = 1.1; z <= 2.2; z += 0.4) c.W(-5.05, z, 0.2)
  for (let x = -5.0; x < -4.1; x += 0.4) c.W(x, 0.6, 0.2)
  for (let x = -7.75; x < -3.4; x += 0.45) c.W(x, -1.8, 0.35)
  c.W(-5.0, 0.1, 0.55); c.W(-5.4, 0.1, 0.4); c.W(-4.6, 0.1, 0.4)
  for (let z = -0.15; z <= 1.3; z += 0.36) c.W(-6.6, z, 0.4) // island
  for (let x = -7.85; x <= -6.6; x += 0.4) c.W(x, 1.9, 0.28) // dresser
  for (let z = -0.3; z <= 1.1; z += 0.45) c.W(-7.9, z, 0.25)
  c.W(-4.5, 0.9, 0.35)

  return {
    tick(t: number) {
      const a = t * 0.6; rv.position.set(-3.8 + Math.cos(a) * 0.35, 0, -0.35 + Math.sin(a) * 0.35); rv.rotation.y = -a - Math.PI / 2
    },
  }
}

/** the back wing behind both houses: a hall, then a bedroom, an office and a gym, under a taller roof (house-local z -2.3..-11.5) */
export const WING = { z0: -2.3, z1: -11.5, x0: -8.3, x1: 2.8, h: 3.2, ridge: 4.75 }
export function buildWing(c: AnnexCtx) {
  const { G, TH, part, box, W } = c
  const { z0, z1, x0, x1, h, ridge } = WING, { P, add, cyl, badge, screen } = kit(c)
  const cxm = (x0 + x1) / 2, cz = (z0 + z1) / 2, lenX = x1 - x0, lenZ = z0 - z1
  part(box(lenX, 0.1, lenZ, cxm, -0.04, cz), c.floorMat, 0, 0, 0, false)
  part(box(lenX + 0.4, 1.2, 0.36, cxm, -0.46, z1), c.stone, 0, 0, 0, false)
  for (const x of [x0, x1]) part(box(0.36, 1.2, lenZ + 0.2, x, -0.46, cz), c.stone, 0, 0, 0, false)
  c.wall(x0, x1, 0, h, z1, 'z'); c.wall(z1, z0, 0, h, x0, 'x'); c.wall(z1, z0, 0, h, x1, 'x')
  for (const x of [x0, x1]) c.walls.push(part(box(TH + 0.06, h, TH + 0.06, 0, h / 2, 0), c.lam({ color: '#5a3b26' }), x, 0, z1)) // oak corner posts
  c.wall(x0, x1, 2.45, h, z0, 'z', -1) // the wall above the old back eaves (the wing is behind it, so its lining faces -z)
  // gables and the roof (a gentler pitch than the cottage, ridge along x)
  for (const x of [x0, x1]) {
    const sh = new THREE.Shape(); sh.moveTo(z1, h); sh.lineTo(z0, h); sh.lineTo(cz, ridge); sh.closePath()
    const g = new THREE.ExtrudeGeometry(sh, { depth: TH, bevelEnabled: false }); g.rotateY(-Math.PI / 2); g.translate(x + TH / 2, 0, 0)
    c.walls.push(part(g, c.wallMat, 0, 0, 0))
  }
  const half = lenZ / 2, th = Math.atan((ridge - h) / half), rl = Math.hypot(half, ridge - h) + 0.25, rw = lenX + 0.7 // 0.25 overhang at the eaves only
  for (const front of [false, true]) {
    const g = box(rw, 0.14, rl); const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * 6, u.getY(i) * 3)
    const m = new THREE.Mesh(g, c.roofMat); m.castShadow = m.receiveShadow = true
    // the slab's upper end stops at the ridge (under the cap) instead of poking through the other slope
    m.position.set(cxm, ridge + 0.07 - (rl / 2) * Math.sin(th), cz + (front ? 1 : -1) * (rl / 2) * Math.cos(th)); m.rotation.x = front ? th : -th; c.roof.add(m)
  }
  const cap = new THREE.Mesh(box(rw, 0.14, 0.34), c.lam({ color: '#5e3a30' })); cap.position.set(cxm, ridge + 0.1, cz); c.roof.add(cap)
  for (const [x, z, ry] of [[-6.4, z1 - TH / 2 - 0.01, Math.PI], [-2.75, z1 - TH / 2 - 0.01, Math.PI], [1.0, z1 - TH / 2 - 0.01, Math.PI], [x0 - TH / 2 - 0.01, -7.5, -Math.PI / 2], [x1 + TH / 2 + 0.01, -6.5, Math.PI / 2], [x1 + TH / 2 + 0.01, -9.2, Math.PI / 2]] as const) {
    const wg = new THREE.Group(); wg.position.set(ry === Math.PI ? x : x, 1.6, ry === Math.PI ? z : z); wg.rotation.y = ry
    if (ry !== Math.PI) wg.position.set(x, 1.6, z); else wg.position.set(x, 1.6, z)
    wg.add(new THREE.Mesh(box(1.1, 1.0, 0.02), c.paneMat))
    for (const [w, hh, px, py] of [[1.24, 0.07, 0, 0.535], [1.24, 0.07, 0, -0.535], [0.07, 1.0, -0.585, 0], [0.07, 1.0, 0.585, 0], [0.04, 1.0, 0, 0], [1.1, 0.04, 0, 0]] as const) wg.add(new THREE.Mesh(box(w, hh, 0.05, px, py, 0.02), c.white))
    G.add(wg)
  }
  // partitions: a hall along the old back wall (z -3.7) with three doorways, and two walls splitting the rooms
  const tz = (a: number, b: number, z: number, y0 = 0, y1 = h) => { c.walls.push(part(box(b - a, y1 - y0, 0.12, (a + b) / 2, (y0 + y1) / 2, z), c.wallMat, 0, 0, 0)) }
  const tx = (a: number, b: number, x: number) => { c.walls.push(part(box(0.12, h, b - a, x, h / 2, (a + b) / 2), c.wallMat, 0, 0, 0)) }
  const doors = [-5.4, -2.75, 1.6]; let px = x0
  for (const d of doors) { tz(px, d - 0.5, -3.7); px = d + 0.5; tz(d - 0.5, d + 0.5, -3.7, 2.2 / c.S, h) } tz(px, x1, -3.7) // lintels only over the doorways (a full-width one z-fought the wall)
  tx(z1, -3.7, -4.6); tx(z1, -3.7, -0.9)

  // hall: shoe bench, console with a lamp, air purifier
  add(1.1, 0.45, 0.36, -7.2, 0.225, -2.5, '#a9824f'); add(0.5, 0.75, 0.3, -1.9, 0.375, -3.3, '#a9824f'); cyl(0.07, 0.3, -1.9, 0.9, -3.3, '#f2e6c8', 0.1)
  badge('Ninja Smart Lamp', 0.12, -1.9, 0.9, -3.17, '+z')
  cyl(0.15, 0.7, -3.8, 0.35, -3.2, '#e9e9ea'); badge('Ninja Air Purifier', 0.14, -3.8, 0.45, -3.05, '+z')
  // bedroom (x -8.3..-4.6): bed, nightstands with lamps, wardrobe, TV, AC, purifier
  add(1.8, 0.4, 2.1, -6.4, 0.2, -10.2, '#8a6544'); add(1.72, 0.2, 2.0, -6.4, 0.5, -10.2, '#f1e8d8'); add(1.72, 0.06, 1.3, -6.4, 0.63, -9.8, '#c58f8a'); add(1.9, 1.0, 0.1, -6.4, 0.8, -11.25, '#8a6544')
  for (const dx of [-0.65, 0.65]) add(0.5, 0.2, 0.34, -6.4 + dx, 0.76, -10.9, '#fbf6ee')
  for (const sx of [-1.35, 1.35]) { add(0.4, 0.5, 0.4, -6.4 + sx, 0.25, -11.0, '#a9824f'); cyl(0.05, 0.28, -6.4 + sx, 0.64, -11.0, '#f2e6c8', 0.08); badge('Ninja Smart Lamp', 0.1, -6.4 + sx, 0.62, -10.86, '+z') }
  add(0.6, 2.2, 1.4, -7.85, 1.1, -6.2, '#e6d8be'); add(0.9, 0.04, 0.1, -7.5, 1.0, -6.2, '#b8bdc4')
  add(1.0, 0.6, 0.05, -7.0, 1.4, -3.82, '#16171a'); screen(0.94, 0.54, '#2a3d5c', '#7a4c93', -7.0, 1.4, -3.848, Math.PI); badge('Ninja Smart TV', 0.26, -7.0, 1.05, -3.85, '-z')
  add(0.22, 0.28, 0.85, -8.05, 2.35, -8.2, '#f2f2f0'); badge('Ninja Cool Air AC', 0.3, -7.935, 2.37, -8.2, '+x')
  cyl(0.15, 0.7, -5.0, 0.35, -10.8, '#e9e9ea'); badge('Ninja Air Purifier', 0.14, -5.0, 0.45, -10.65, '+z')
  // gym (x -0.9..2.8): treadmill, smart scale, fitness mirror, tower fan, smart speaker, mat, weights
  add(0.9, 0.18, 1.8, 1.0, 0.14, -9.9, '#26282c'); add(0.8, 0.02, 1.5, 1.0, 0.24, -9.9, '#3a3d44'); add(0.06, 1.0, 0.06, 0.65, 0.7, -10.75, '#8a8f96'); add(0.06, 1.0, 0.06, 1.35, 0.7, -10.75, '#8a8f96'); add(0.86, 0.22, 0.12, 1.0, 1.2, -10.8, '#1d1e22')
  badge('Ninja Treadmill', 0.22, 1.0, 1.2, -10.73, '+z')
  add(0.34, 0.03, 0.34, 2.0, 0.015, -6.0, '#25272b'); screen(0.14, 0.05, '#7affc0', '#7affc0', 2.0, 0.035, -6.0, 0, -Math.PI / 2); badge('Ninja Smart Scale', 0.12, 2.0, 0.036, -5.8, 'up')
  add(0.04, 1.6, 1.2, 2.72, 1.1, -7.0, '#16171a'); screen(0.0 + 0.9, 1.5, '#cfe6ee', '#9cc3d0', 2.69, 1.1, -7.0, -Math.PI / 2); badge('Ninja Fitness Mirror', 0.3, 2.68, 0.45, -7.0, '+x')
  cyl(0.1, 0.05, 0.1, 0.025, -5.0, '#26282c'); cyl(0.07, 1.0, 0.1, 0.55, -5.0, '#e9e9ea'); badge('Ninja Tower Fan', 0.12, 0.1, 0.8, -4.93, '+z')
  cyl(0.055, 0.15, 2.5, 0.075, -4.4, '#26282c'); badge('Ninja Smart Speaker', 0.11, 2.5, 0.1, -4.34, '+z')
  add(0.7, 0.02, 1.8, 0.3, 0.01, -7.4, '#c58f8a'); for (let i = 0; i < 4; i++) add(0.12, 0.12, 0.36, -0.5 + i * 0.2, 0.06, -4.6 + 0 * i, '#3a3d44')
  add(0.22, 0.28, 0.85, 0.2, 2.35, -11.3, '#f2f2f0'); badge('Ninja Cool Air AC', 0.3, 0.2, 2.37, -11.17, '+z')
  const body = new THREE.Mesh(c.merged(P), c.lam({ vertexColors: true })); body.castShadow = body.receiveShadow = true; G.add(body)

  // collision: the outer walls, the partitions (gaps at the doorways), the big furniture
  for (let x = x0; x <= x1 + 0.01; x += 0.45) W(x, z1, 0.3)
  for (let z = z0 - 0.45; z > z1; z -= 0.45) { W(x0, z, 0.3); W(x1, z, 0.3) }
  for (let x = x0; x <= x1 + 0.01; x += 0.4) if (!doors.some((d) => Math.abs(x - d) < 0.62)) W(x, -3.7, 0.2)
  for (let z = -3.9; z > z1; z -= 0.4) { W(-4.6, z, 0.2); W(-0.9, z, 0.2) }
  W(-6.4, -10.2, 1.0); W(-6.4, -10.2, 0.5); for (let z = -5.6; z > -6.9; z -= 0.4) W(-7.85, z, 0.4)
  W(1.0, -9.9, 0.6); W(1.0, -10.5, 0.5)
}
