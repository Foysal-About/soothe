import type { Rig, Role, Look } from '../rig'
import { PRESETS } from './config'
import { ProceduralHuman } from './ProceduralHuman'
import { CHAR_IDS as IDS, isCharId, type CharId } from '../charIds'
import { RedHuman } from '../real/RedHuman'
import { decodeLook, isRed, savedLook } from '../real/looks'
import { decodeWear, savedWear, wearFromLook } from '../real/catalog'

export { isCharId, type CharId }

/**
 * The playable characters. `kind: 'glb'` are the original rigged models (skinned.ts); `proc` are built from code.
 * `role` is the seat a character naturally takes (bf: left, gf: right); the choice of body is independent of the role.
 */
export interface CharCard { id: CharId; name: string; blurb: string; role: Role; kind: 'glb' | 'proc' | 'real'; swatch: [string, string] }
export const CHARACTERS: CharCard[] = [
  { id: 'bf', name: 'Him', blurb: 'The original: a long brown coat and an easy stride.', role: 'bf', kind: 'glb', swatch: ['#7a4a2c', '#c9a56b'] },
  { id: 'gf', name: 'Her', blurb: 'The original: a monogram dress and long waves.', role: 'gf', kind: 'glb', swatch: ['#4a2c1b', '#b88b4a'] },
  { id: 'cb', name: 'Pip', blurb: 'Fluffy hair, an oat hoodie and big kind eyes.', role: 'bf', kind: 'proc', swatch: ['#e8dac3', '#506a8c'] },
  { id: 'cg', name: 'Prom', blurb: 'Long hair, a rose knit and a hair clip.', role: 'gf', kind: 'proc', swatch: ['#d9a5a0', '#f1e6d6'] },
  { id: 'rb', name: 'Red · Him', blurb: 'True to life: a linen shirt, a waistcoat and riding boots. Choose his hair, clothes and more.', role: 'bf', kind: 'real', swatch: ['#5b4130', '#e8e1d2'] },
  { id: 'rg', name: 'Red · Her', blurb: 'True to life: a rose floral dress and long waves. Choose her hair, dress and more.', role: 'gf', kind: 'real', swatch: ['#eeb2c0', '#d65478'] },
]
export const CHAR_IDS = IDS
export const defaultChar = (role: Role): CharId => role
export const charCard = (id: CharId) => CHARACTERS.find((c) => c.id === id)!

const KEY = 'soothe-char'
/** the saved choice on this device (a single id, nothing else is stored), kept per account so two players on one browser do not swap bodies */
export function savedChar(uid?: string): CharId | null { try { const v = (uid && localStorage.getItem(`${KEY}:${uid}`)) || localStorage.getItem(KEY); return isCharId(v) ? v : null } catch { return null } }
export function saveChar(id: CharId, uid?: string) { try { localStorage.setItem(uid ? `${KEY}:${uid}` : KEY, id) } catch { /* private mode */ } }

/** build a body for a character. GLB characters need their assets loaded first (see loadAssets); procedural ones are ready at once.
 *  `red`: a Red body's look as its packed code (the partner's); without it, the look saved on this device.
 *  `wear`: a Red body's outfit code (the partner's `rw`); an older partner sends only `red`, whose old outfit is used */
export function makeCharacter(id: CharId, look: Look, makeGlb: (role: Role, look: Look) => Rig, red?: number | null, wear?: string | null): Rig {
  if (isRed(id)) {
    const l = red != null ? decodeLook(id, red) : savedLook(id)
    return new RedHuman(id, l, undefined, (wear != null ? decodeWear(wear) : null) ?? (red != null ? wearFromLook(id, l) : savedWear(id, l)))
  }
  const p = PRESETS[id]
  return p ? new ProceduralHuman(p) : makeGlb(id as Role, look)
}
