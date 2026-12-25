// Red's wardrobe: every choice is an index into a short list, so a whole look packs into one small integer that rides in
// the partner's state (`rl`) and is saved on this device. No three.js here (the network layer imports it).

export type RedId = 'rb' | 'rg'
export interface Opt { id: string; name: string }

export const HAIR_COLORS = [
  { id: 'chestnut', name: 'Chestnut', root: '#3b2416', tip: '#7a4c2c' },
  { id: 'espresso', name: 'Espresso', root: '#1e1410', tip: '#3d2a1e' },
  { id: 'auburn', name: 'Auburn', root: '#4a1d12', tip: '#9a4526' },
  { id: 'honey', name: 'Honey', root: '#6b4a26', tip: '#c49a5c' },
  { id: 'ash', name: 'Ash blonde', root: '#7c6a52', tip: '#cbb894' },
  { id: 'black', name: 'Black', root: '#0e0c0c', tip: '#26211e' },
  { id: 'copper', name: 'Copper', root: '#5a2310', tip: '#b8582a' },
  { id: 'silver', name: 'Silver', root: '#8a8580', tip: '#d6d2cb' },
] as const

export const HER = {
  hair: [{ id: 'waves', name: 'Long waves' }, { id: 'pony', name: 'Low ponytail' }, { id: 'bun', name: 'Low bun' }, { id: 'bob', name: 'Bob' }],
  outfit: [{ id: 'rose', name: 'Rose floral dress' }, { id: 'cardigan', name: 'Dress and cardigan' }, { id: 'blouse', name: 'Blouse and long skirt' }, { id: 'meadow', name: 'Butter floral dress' }],
  shoes: [{ id: 'flats', name: 'Mary-janes' }, { id: 'boots', name: 'Ankle boots' }],
  acc: [{ id: 'earrings', name: 'Pearl earrings' }, { id: 'necklace', name: 'Locket' }, { id: 'bracelet', name: 'Bracelet' }],
  extra: [{ id: 'none', name: '' }],
}
export const HIM = {
  hair: [{ id: 'swept', name: 'Swept back' }, { id: 'crop', name: 'Short crop' }, { id: 'shag', name: 'Loose and long' }, { id: 'buzz', name: 'Buzz' }, { id: 'textured', name: 'Short textured' }],
  outfit: [{ id: 'frontier', name: 'Shirt and waistcoat' }, { id: 'braces', name: 'Shirt and braces' }, { id: 'jacket', name: 'Work jacket' }, { id: 'sleeves', name: 'Shirt, sleeves down' }, { id: 'tee', name: 'Tee and jeans' }],
  shoes: [{ id: 'tall', name: 'Riding boots' }, { id: 'boots', name: 'Work boots' }, { id: 'brogues', name: 'Brogues' }, { id: 'sneakers', name: 'Sneakers' }],
  acc: [{ id: 'hat', name: 'Felt hat' }, { id: 'watch', name: 'Watch' }, { id: 'satchel', name: 'Satchel' }],
  extra: [{ id: 'stubble', name: 'Stubble' }, { id: 'beard', name: 'Short beard' }, { id: 'clean', name: 'Clean-shaven' }],
}
export const CATALOG = (id: RedId) => (id === 'rb' ? HIM : HER)

/** one look, as indices: hair style, hair colour, outfit, shoes, accessory bits, facial hair (him) */
export interface RedLook { hair: number; color: number; outfit: number; shoes: number; acc: number; extra: number }
export const DEFAULT_LOOK: Record<RedId, RedLook> = {
  rg: { hair: 0, color: 0, outfit: 0, shoes: 0, acc: 0b011, extra: 0 },
  rb: { hair: 4, color: 0, outfit: 4, shoes: 3, acc: 0b010, extra: 0 },
}

const clampI = (v: unknown, n: number) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) < n ? (v as number) : 0)
/** pack: 3 bits each for hair, colour, outfit, shoes, extra; 4 for accessories */
export function encodeLook(l: RedLook): number { return l.hair | (l.color << 3) | (l.outfit << 6) | (l.shoes << 9) | (l.extra << 12) | ((l.acc & 15) << 15) }
export function decodeLook(id: RedId, n: unknown): RedLook {
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n >= 1 << 19) return { ...DEFAULT_LOOK[id] }
  const C = CATALOG(id)
  return { hair: clampI(n & 7, C.hair.length), color: clampI((n >> 3) & 7, HAIR_COLORS.length), outfit: clampI((n >> 6) & 7, C.outfit.length), shoes: clampI((n >> 9) & 7, C.shoes.length), extra: clampI((n >> 12) & 7, C.extra.length), acc: (n >> 15) & ((1 << C.acc.length) - 1) }
}

const KEY = 'soothe-red'
/** the look saved on this device for one of the two Red bodies */
export function savedLook(id: RedId): RedLook {
  try { const o = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>; return decodeLook(id, o[id] ?? encodeLook(DEFAULT_LOOK[id])) } catch { return { ...DEFAULT_LOOK[id] } }
}
export function saveLook(id: RedId, l: RedLook) {
  try { const o = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>; o[id] = encodeLook(l); localStorage.setItem(KEY, JSON.stringify(o)) } catch { /* private mode */ }
}
export const isRed = (id: string): id is RedId => id === 'rb' || id === 'rg'
