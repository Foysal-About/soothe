import type { Rig, Role, Look } from '../rig'
import { PRESETS } from './config'
import { ProceduralHuman } from './ProceduralHuman'
import { CHAR_IDS as IDS, isCharId, type CharId } from '../charIds'

export { isCharId, type CharId }

/**
 * The playable characters. `kind: 'glb'` are the original rigged models (skinned.ts); `proc` are built from code.
 * `role` is the seat a character naturally takes (bf: left, gf: right); the choice of body is independent of the role.
 */
export interface CharCard { id: CharId; name: string; blurb: string; role: Role; kind: 'glb' | 'proc'; swatch: [string, string] }
export const CHARACTERS: CharCard[] = [
  { id: 'bf', name: 'Him', blurb: 'The original: a long brown coat and an easy stride.', role: 'bf', kind: 'glb', swatch: ['#7a4a2c', '#c9a56b'] },
  { id: 'gf', name: 'Her', blurb: 'The original: a monogram dress and long waves.', role: 'gf', kind: 'glb', swatch: ['#4a2c1b', '#b88b4a'] },
  { id: 'cb', name: 'Pip', blurb: 'Fluffy hair, an oat hoodie and big kind eyes.', role: 'bf', kind: 'proc', swatch: ['#e8dac3', '#506a8c'] },
  { id: 'cg', name: 'Fern', blurb: 'Long hair, a rose knit and a hair clip.', role: 'gf', kind: 'proc', swatch: ['#d9a5a0', '#f1e6d6'] },
]
export const CHAR_IDS = IDS
export const defaultChar = (role: Role): CharId => role
export const charCard = (id: CharId) => CHARACTERS.find((c) => c.id === id)!

const KEY = 'soothe-char'
/** the saved choice (a single id, nothing else is stored) */
export function savedChar(): CharId | null { try { const v = localStorage.getItem(KEY); return isCharId(v) ? v : null } catch { return null } }
export function saveChar(id: CharId) { try { localStorage.setItem(KEY, id) } catch { /* private mode */ } }

/** build a body for a character. GLB characters need their assets loaded first (see loadAssets); procedural ones are ready at once. */
export function makeCharacter(id: CharId, look: Look, makeGlb: (role: Role, look: Look) => Rig): Rig {
  const p = PRESETS[id]
  return p ? new ProceduralHuman(p) : makeGlb(id as Role, look)
}
