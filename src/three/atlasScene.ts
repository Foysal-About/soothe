// The big map's own meshes (atlas.ts): the wild mountains between and around the tiles, a gravel trail along each pass
// and a signpost at both ends. Built once; the places' own scenes stream in separately (travel.ts).
import * as THREE from 'three'
import { HOME, PLACES, TILE, passes } from './atlas'
import { height, landHeight } from './terrain'
import { fbm } from './noise'
import { box, cyl, merged, sign } from './realms/kit'
import { groundMaterial } from './pbr'

const CELL = 50, REACH = 2200
/** strictly inside the meadow's or a place's tile: their own ground is drawn there */
const inside = (x: number, z: number) => (Math.abs(x) < HOME && Math.abs(z) < HOME) || PLACES.some((p) => Math.abs(x - p.x) < TILE && Math.abs(z - p.z) < TILE)

/** The mountains outside the tiles. Tile edges fall on the 50 m grid; the ring of cells just inside a tile is kept with its
 *  inner corners sunk 80 m, so it tucks under the tile's ground and covers any hairline gap where the two meshes meet. */
function mountains(lite: boolean): THREE.Mesh {
  const n = (2 * REACH) / CELL, row = n + 1, pos = new Float32Array(row * row * 3), col = new Float32Array(row * row * 3), idx: number[] = []
  const rock = new THREE.Color('#857d6f'), moss = new THREE.Color('#5d7448'), snow = new THREE.Color('#eef1f4'), c = new THREE.Color()
  const sunk = new Uint8Array(row * row)
  for (let j = 0; j < row; j++) for (let i = 0; i < row; i++) {
    const x = -REACH + i * CELL, z = -REACH + j * CELL, k = j * row + i, inn = inside(x, z)
    const y = landHeight(x, z) - (inn ? 80 : 0); sunk[k] = inn ? 1 : 0
    pos.set([x, y, z], k * 3)
    c.copy(rock).lerp(moss, Math.max(0, 0.8 - (y - 40) / 60) * fbm(x * 0.01, z * 0.01, 2)).lerp(snow, Math.min(1, Math.max(0, (y - 105) / 25)))
    col.set([c.r, c.g, c.b], k * 3)
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = j * row + i, b = a + 1, d = a + row, e = d + 1
    if (sunk[a] && sunk[b] && sunk[d] && sunk[e]) continue // deep inside a tile
    idx.push(a, d, b, b, d, e)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals()
  const surf = new Float32Array((pos.length / 3) * 4); for (let i = 0; i < surf.length; i += 4) { surf[i + 1] = 0.25; surf[i + 3] = 1 } // mostly stone; slopes add rock in the shader
  g.setAttribute('aSurf', new THREE.BufferAttribute(surf, 4))
  const mat = groundMaterial(lite); mat.side = THREE.DoubleSide
  const m = new THREE.Mesh(g, mat); m.receiveShadow = true
  return m
}

/** a gravel trail along each pass floor, a little above the ground */
function trails(): THREE.Mesh {
  const pos: number[] = [], col: number[] = [], idx: number[] = [], a = new THREE.Color('#b9a582'), b = new THREE.Color('#8f7d60'), c = new THREE.Color()
  const across = [-3.4, -1.7, 0, 1.7, 3.4]
  for (const p of passes()) {
    const nx = -p.dz, nz = p.dx, steps = Math.ceil(p.len / 2), base = pos.length / 3
    for (let s = 0; s <= steps; s++) {
      const d = Math.min(p.len, s * 2), cx = p.ax + p.dx * d, cz = p.az + p.dz * d
      for (const o of across) {
        const x = cx + nx * o, z = cz + nz * o
        pos.push(x, height(x, z) + 0.07, z)
        c.copy(a).lerp(b, fbm(x * 0.4, z * 0.4, 2) * (Math.abs(o) > 3 ? 1 : 0.6)); col.push(c.r, c.g, c.b)
      }
      if (s) for (let k = 0; k < across.length - 1; k++) { const q = base + (s - 1) * across.length + k, r = q + across.length; idx.push(q, r, q + 1, q + 1, r, r + 1) }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals()
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }))
  m.receiveShadow = true
  return m
}

/** a wooden signpost beside the trail at x,z, the board facing back along the way you came (yaw) */
function signpost(x: number, z: number, yaw: number, text: string): THREE.Group {
  const g = new THREE.Group(), y = height(x, z)
  g.add(merged([cyl(0.09, 0.11, 2.3, '#6b4a32', 0, 0, 0, 8), box(0.12, 0.12, 0.12, '#5a3d29', 0, 2.3, 0)]))
  const board = sign(text, 2.4, 0.5, '#f3e6c8', '#3a2a1c'); board.position.set(0, 1.85, 0.08); g.add(board)
  g.position.set(x, y, z); g.rotation.y = yaw
  return g
}

export function buildAtlas(lite = false): THREE.Group {
  const g = new THREE.Group()
  g.add(mountains(lite), trails())
  for (const p of passes()) {
    const nx = -p.dz, nz = p.dx, out = Math.atan2(-p.dx, -p.dz) // facing back toward the meadow
    g.add(signpost(p.mouthA[0] + nx * 5.2, p.mouthA[1] + nz * 5.2, out, p.name))
    g.add(signpost(p.mouthB[0] - p.dx * 6 + nx * 5.2, p.mouthB[1] - p.dz * 6 + nz * 5.2, out + Math.PI, 'Home meadow'))
  }
  return g
}
