// The outer ring's regions (see index.ts): where each is, when it streams in, its spots, and its lazy scene chunk.
// Load radii leave a wide margin, so a region is built well before it is in sight (fog hides the rest) and dropped only
// once you are far away again (the gap stops a region flickering in and out at the boundary).
import type { RegionDef } from './index'
import { FARM, MERE, COVE } from '../outer'
import { FARM_SPOTS } from './farm'
import { MERE_SPOTS } from './mere'
import { FROST_SPOTS } from './frost'
import { COVE_SPOTS } from './cove'

export const REGION_DEFS: RegionDef[] = [
  { key: 'farm', name: 'Hayfield', x: FARM.x, z: FARM.z, loadR: 270, unloadR: 340, spots: FARM_SPOTS, load: () => import('./farmScene') },
  { key: 'mere', name: 'Long Mere', x: MERE.x, z: MERE.z, loadR: 240, unloadR: 310, spots: MERE_SPOTS, load: () => import('./mereScene') },
  { key: 'frost', name: 'Frostcrown', x: 262, z: -268, loadR: 260, unloadR: 330, spots: FROST_SPOTS, load: () => import('./frostScene') },
  { key: 'cove', name: 'Palm Cove', x: COVE.x, z: COVE.z, loadR: 250, unloadR: 320, spots: COVE_SPOTS, load: () => import('./coveScene') },
]
