// What a foot lands on, from the shared land functions (terrain.ts and friends), so your steps, your partner's and the
// crowd's all change between grass, gravel paths, boardwalks, snow, sand and stone with no extra data.
import { anyPathDist, height, jungleK, landHeight, roadDist, ROAD_W, waterDepth } from '../three/terrain'
import { ridgeDeck, inRidge } from '../three/ridge'
import { snowK, COVE } from '../three/outer'
import { placeAt } from '../three/atlas'
import { VILLAGE } from '../three/village'
import type { Surface } from './synth'

export interface SurfaceCtx { indoor?: boolean; cave?: boolean; winter?: boolean; snowing?: boolean }

export function surfaceAt(x: number, z: number, y: number, o: SurfaceCtx = {}): Surface {
  const wd = waterDepth(x, z)
  if (wd > 0.04) return 'water'
  if (o.indoor) return 'wood'
  if (o.cave) return 'stone'
  const far = placeAt(x, z)
  if (far) { // the far places: a fair guess per place
    const k = far.info.key
    return k === 'peaks' || (o.winter && far.info.seasonal) ? 'snow' : k === 'city' ? 'stone' : k === 'isles' ? (y < 3 ? 'sand' : 'grass') : k === 'mistwood' ? 'leaf' : 'grass'
  }
  const deck = ridgeDeck(x, z)
  if (deck) return deck.kind === 'stone' ? 'stone' : 'wood'
  if (height(x, z) > landHeight(x, z) + 0.05) return 'wood' // bridges, jetties, the pier, the treehouse
  if (snowK(x, z, y) > 0.4) return 'snow'
  if (Math.hypot(x - COVE.x, z - COVE.z) < COVE.r + 26 && y < COVE.level + 3.5) return 'sand'
  if (roadDist(x, z) < ROAD_W) return 'stone'
  if (anyPathDist(x, z) < 1.6 || inRidge(x, z) || Math.hypot(x - VILLAGE.x, z - VILLAGE.z) < 14) return o.winter || o.snowing ? 'snow' : 'gravel'
  if (o.winter || o.snowing) return 'snow'
  if (wd > 0 || waterDepth(x + 0.8, z) > 0.02 || waterDepth(x, z + 0.8) > 0.02) return 'mud' // the wet bank
  return jungleK(x, z) > 0.4 ? 'leaf' : 'grass'
}
