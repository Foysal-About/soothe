// Character configuration: everything that makes one procedural character different from another is data here.
// Add a character = add an entry to PRESETS (and a card to CHARACTERS in registry.ts). No other code changes.

export type HairStyle = 'fluffy' | 'bob' | 'long' | 'bun' | 'none'
export type TopStyle = 'hoodie' | 'sweater' | 'tee'
export type BottomStyle = 'trousers' | 'skirt' | 'shorts'
export type ShoeStyle = 'sneaker' | 'boot' | 'flat'
export type AccessoryId = 'beanie' | 'scarf' | 'glasses' | 'satchel' | 'hairclip' | 'earrings' | 'bracelet'

export interface CharacterConfig {
  id: string
  /** body proportions in metres. legLen = hip joint to the sole; the seat, the stride and the camera derive from it */
  body: { height: number; legLen: number; shoulder: number; hip: number; torsoLen: number; limb: number; build: number }
  /** head: size multiplier, and the face. eye = size and spacing (metres), height is relative to the head centre */
  head: { size: number; width: number; chin: number }
  eyes: { size: number; gap: number; y: number; iris: string; lashes: boolean }
  brows: { color: string; thick: number; y: number }
  mouth: { color: string; width: number; y: number }
  skin: { tone: string; blush: string }
  hair: { style: HairStyle; color: string; tip: string; length: number; fringe: boolean }
  top: { style: TopStyle; color: string; trim: string; oversize: number; pocket: boolean }
  bottom: { style: BottomStyle; color: string; length: number }
  shoes: { style: ShoeStyle; color: string; sole: string; accent: string }
  accessories: AccessoryId[]
}

const MALE_BODY = { height: 1.76, legLen: 0.9, shoulder: 0.2, hip: 0.095, torsoLen: 0.5, limb: 1, build: 1 }
const FEMALE_BODY = { height: 1.66, legLen: 0.85, shoulder: 0.172, hip: 0.098, torsoLen: 0.46, limb: 0.92, build: 0.92 }

/** Coordinated pair: oat hoodie + indigo jeans for him, dusty-rose knit + cream trousers for her, matching sneakers and cocoa trim. */
export const PRESETS: Record<string, CharacterConfig> = {
  cb: {
    id: 'cb', body: MALE_BODY,
    head: { size: 1.26, width: 1.02, chin: 0.1 },
    eyes: { size: 1, gap: 0.062, y: -0.004, iris: '#6a4128', lashes: false },
    brows: { color: '#5a3b27', thick: 1, y: 0.047 },
    mouth: { color: '#c9606c', width: 1, y: -0.075 },
    skin: { tone: '#f2c9a8', blush: '#f08c8c' },
    hair: { style: 'fluffy', color: '#7a4e32', tip: '#a8754c', length: 1, fringe: true },
    top: { style: 'hoodie', color: '#e8dac3', trim: '#b79b7e', oversize: 1.12, pocket: true },
    bottom: { style: 'trousers', color: '#506a8c', length: 1 },
    shoes: { style: 'sneaker', color: '#f6f2ea', sole: '#efe6d3', accent: '#d9a5a0' },
    accessories: [],
  },
  cg: {
    id: 'cg', body: FEMALE_BODY,
    head: { size: 1.26, width: 1, chin: 0.14 },
    eyes: { size: 1.08, gap: 0.06, y: -0.004, iris: '#7a4a2c', lashes: true },
    brows: { color: '#6b4630', thick: 0.8, y: 0.048 },
    mouth: { color: '#d4707c', width: 0.9, y: -0.074 },
    skin: { tone: '#f6d3b8', blush: '#f3989b' },
    hair: { style: 'long', color: '#6e422b', tip: '#a1693f', length: 1, fringe: true },
    top: { style: 'sweater', color: '#d9a5a0', trim: '#f1e6d6', oversize: 1.14, pocket: false },
    bottom: { style: 'trousers', color: '#f1e6d6', length: 1 },
    shoes: { style: 'sneaker', color: '#f6f2ea', sole: '#efe6d3', accent: '#506a8c' },
    accessories: ['hairclip'],
  },
}

/** deep copy with a few fields replaced: how customization (and a future editor) derives a variant from a preset */
export function variant(base: CharacterConfig, over: Partial<{ [K in keyof CharacterConfig]: Partial<CharacterConfig[K]> | CharacterConfig[K] }>): CharacterConfig {
  const out = JSON.parse(JSON.stringify(base)) as Record<string, unknown>
  for (const [k, v] of Object.entries(over)) out[k] = Array.isArray(v) || typeof v !== 'object' || v === null ? v : { ...(out[k] as object), ...v }
  return out as unknown as CharacterConfig
}
