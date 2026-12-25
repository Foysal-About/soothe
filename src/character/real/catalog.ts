// The boutique's clothes for the two Red bodies: every wearable item, what it is built from, its colourways and price, and
// how a whole outfit packs into a short string for the partner (`rw` in NetState) and for saving. No three.js here (the
// network layer imports it); the meshes are made from these specs in dress.ts.
import { CATALOG, DEFAULT_LOOK, type RedId, type RedLook } from './looks'

/** where an item is worn. The order is the wire order: append only */
export const SLOTS = ['top', 'outer', 'bottom', 'shoes', 'head', 'eyes', 'neck', 'ears', 'wrist', 'bag', 'belt'] as const
export type Slot = typeof SLOTS[number]
export const SLOT_NAME: Record<Slot, string> = { top: 'Tops', outer: 'Outerwear', bottom: 'Bottoms', shoes: 'Shoes', head: 'Hats', eyes: 'Sunglasses', neck: 'Necklaces & scarves', ears: 'Earrings', wrist: 'Watches & bracelets', bag: 'Bags', belt: 'Belts' }
/** slots an outfit always has something in (a dress fills both top and bottom) */
export const NEEDED: Slot[] = ['top', 'bottom', 'shoes']

export const COLLECTIONS = ['casual', 'street', 'ranch', 'biker', 'formal', 'luxury', 'summer', 'beach', 'party'] as const
export type Coll = typeof COLLECTIONS[number]
export const COLL_NAME: Record<Coll, string> = { casual: 'Casual', street: 'Streetwear', ranch: 'Ranch', biker: 'Biker', formal: 'Formal', luxury: 'Luxury', summer: 'Summer', beach: 'Beach', party: 'Party' }

export type Neck = 'crew' | 'vee' | 'round' | 'square' | 'open'
export type ShoeKind = 'flats' | 'boots' | 'brogues' | 'tall' | 'sneakers' | 'sandals' | 'heels' | 'loafers' | 'hightops' | 'cowboy' | 'biker'
export type Hem = 'mini' | 'knee' | 'midi' | 'long'
/** what the mesh is built from (dress.ts reads it) */
export type Gen =
  | { k: 'tee'; neck: Neck; sleeve: 'short' | 'cap' | 'long' | 'none'; crop?: boolean; loose?: boolean; collar?: boolean; ease?: number }
  | { k: 'shirt'; rolled: boolean; short?: boolean }
  | { k: 'bodice'; neck: Neck; sleeve: 'puff' | 'short' | 'long' | 'none'; crop?: boolean }
  | { k: 'hoodie'; crop?: boolean }
  | { k: 'dress'; neck: Neck; sleeve: 'puff' | 'short' | 'long' | 'none'; hem: Hem; flare: number; folds: number; depth: number; ribbon?: boolean }
  | { k: 'jacket'; hem: number; ease: number; gap: number; neck: 'open' | 'vee'; arm?: number; long?: boolean; belt?: boolean }
  | { k: 'vest'; ease?: number }
  | { k: 'braces' }
  | { k: 'pants'; fit: 'straight' | 'slim' | 'wide' | 'cargo' | 'jogger' | 'legging'; short?: number }
  | { k: 'skirt'; hem: Hem; flare: number; folds: number; depth: number }
  | { k: 'shoe'; kind: ShoeKind }
  | { k: 'hat'; kind: 'felt' | 'cowboy' | 'sun' | 'cap' | 'beanie' }
  | { k: 'glasses'; kind: 'aviator' | 'square' | 'round' | 'cateye' }
  | { k: 'watch'; sport?: boolean }
  | { k: 'bracelet' }
  | { k: 'necklace'; kind: 'locket' | 'chain' | 'pearls' | 'pendant' | 'scarf' | 'bandana' }
  | { k: 'earrings'; kind: 'pearl' | 'hoop' | 'stud' }
  | { k: 'bag'; kind: 'satchel' | 'crossbody' | 'shoulder' | 'tote' }
  | { k: 'belt'; western?: boolean; thin?: boolean }

export type Weave = 'plain' | 'twill' | 'knit' | 'leather' | 'metal'
/** the fabric: weave (bump), roughness, sheen, an optional print */
export interface Fabric { w: Weave; rough?: number; sheen?: number; bump?: number; wt?: number; print?: 'floral' | 'check'; tile?: number }
/** a colourway: main colour, a second colour (sole, trim, print lines) and, for a floral print, its palette (ground, petal, petal 2, leaf, ribbon) */
export interface Variant { n: string; c: string; c2?: string; p?: string[] }
export interface Item {
  id: string; name: string; slot: Slot; who: RedId | 'any'; price: number; col: Coll[]; g: Gen; m: Fabric; v: Variant[]
  /** worn with nothing in these other slots (a dress has no separate bottom) */
  fills?: Slot[]
  /** owned from the start (the clothes the Red bodies came with): free */
  starter?: boolean
}

const V = (n: string, c: string, c2?: string, p?: string[]): Variant => ({ n, c, ...(c2 ? { c2 } : {}), ...(p ? { p } : {}) })
const COT: Fabric = { w: 'plain', rough: 0.92, sheen: 0.3 }, LIN: Fabric = { w: 'plain', rough: 0.9, sheen: 0.45 }, DEN: Fabric = { w: 'twill', rough: 0.86, sheen: 0.4, wt: 0.008 }
const WOOL: Fabric = { w: 'twill', rough: 0.88, sheen: 0.45, wt: 0.011 }, KNIT: Fabric = { w: 'knit', rough: 0.96, sheen: 0.7, bump: 0.0016 }, LEA: Fabric = { w: 'leather', rough: 0.42 }
const SATIN: Fabric = { w: 'plain', rough: 0.34, sheen: 1, bump: 0.0003 }, SUEDE: Fabric = { w: 'leather', rough: 0.85, bump: 0.0003 }, NYLON: Fabric = { w: 'plain', rough: 0.5, sheen: 0.8, bump: 0.0004 }
const SHOE: Fabric = { w: 'leather', rough: 0.45 }, CANVAS: Fabric = { w: 'plain', rough: 0.8, sheen: 0.2 }, GOLD: Fabric = { w: 'metal', rough: 0.25 }, STRAW: Fabric = { w: 'plain', rough: 0.95, sheen: 0.2, wt: 0.012, bump: 0.0014 }
const FLORAL = (tile = 0.16): Fabric => ({ w: 'plain', rough: 0.82, sheen: 0.55, print: 'floral', tile })
const CHECK: Fabric = { w: 'twill', rough: 0.9, sheen: 0.4, print: 'check', tile: 0.12 }
const NEUTRAL = [V('White', '#ece9e3'), V('Black', '#24221f'), V('Heather grey', '#9a9a98'), V('Navy', '#28344f'), V('Olive', '#5e6342'), V('Terracotta', '#b0573c')]
const METALS = [V('Gold', '#d4b06a'), V('Silver', '#c9ccd1'), V('Rose gold', '#d9a08a')]

/**
 * Every item. The index in this array is what goes on the wire and into saved outfits: APPEND ONLY, never reorder or
 * remove (retire an item by setting its price to -1: it stays wearable but leaves the shop).
 */
export const ITEMS: Item[] = [
  // ---------------- him: tops
  { id: 'm-tee', name: 'Crew-neck tee', slot: 'top', who: 'rb', price: 0, starter: true, col: ['casual', 'street', 'summer'], g: { k: 'tee', neck: 'crew', sleeve: 'short' }, m: COT, v: NEUTRAL },
  { id: 'm-vtee', name: 'V-neck tee', slot: 'top', who: 'rb', price: 90, col: ['casual', 'summer'], g: { k: 'tee', neck: 'vee', sleeve: 'short' }, m: COT, v: NEUTRAL },
  { id: 'm-ltee', name: 'Long-sleeve tee', slot: 'top', who: 'rb', price: 120, col: ['casual', 'street'], g: { k: 'tee', neck: 'crew', sleeve: 'long' }, m: COT, v: NEUTRAL },
  { id: 'm-henley', name: 'Waffle henley', slot: 'top', who: 'rb', price: 140, col: ['casual', 'ranch'], g: { k: 'tee', neck: 'vee', sleeve: 'long', ease: 0.0055 }, m: { w: 'knit', rough: 0.95, sheen: 0.5, bump: 0.0009, wt: 0.02 }, v: [V('Oatmeal', '#d9cdb4'), V('Charcoal', '#3b3b3d'), V('Rust', '#9a4a2c'), V('Forest', '#3c5a40')] },
  { id: 'm-tank', name: 'Tank top', slot: 'top', who: 'rb', price: 70, col: ['beach', 'summer'], g: { k: 'tee', neck: 'round', sleeve: 'none' }, m: COT, v: [V('White', '#ece9e3'), V('Black', '#24221f'), V('Sky', '#8fb4d6'), V('Coral', '#e47a5f')] },
  { id: 'm-polo', name: 'Piqué polo', slot: 'top', who: 'rb', price: 160, col: ['casual', 'luxury', 'summer'], g: { k: 'tee', neck: 'crew', sleeve: 'short', collar: true }, m: { w: 'knit', rough: 0.9, sheen: 0.4, bump: 0.0006, wt: 0.012 }, v: [V('White', '#f1efe9'), V('Navy', '#26314a'), V('Racing green', '#244a36'), V('Pale pink', '#e8b9b9'), V('Black', '#202020')] },
  { id: 'm-linen', name: 'Linen shirt, sleeves rolled', slot: 'top', who: 'rb', price: 0, starter: true, col: ['casual', 'ranch', 'summer'], g: { k: 'shirt', rolled: true }, m: LIN, v: [V('Natural', '#e8e1d2'), V('White', '#f2efe8'), V('Sky', '#b9cbe0'), V('Sage', '#b7c2a6')] },
  { id: 'm-oxford', name: 'Oxford shirt', slot: 'top', who: 'rb', price: 0, starter: true, col: ['formal', 'casual'], g: { k: 'shirt', rolled: false }, m: LIN, v: [V('Stone', '#dcd6c8'), V('White', '#f3f1ec'), V('Blue', '#a9bfdc'), V('Pink', '#e7c3c3'), V('Black', '#262526')] },
  { id: 'm-flannel', name: 'Flannel check shirt', slot: 'top', who: 'rb', price: 180, col: ['ranch', 'casual', 'street'], g: { k: 'shirt', rolled: true }, m: CHECK, v: [V('Red check', '#8e2b26', '#1c1a1a'), V('Green check', '#2f4f36', '#1a1f1b'), V('Blue check', '#2b3f66', '#111a2b'), V('Sand check', '#b59a6b', '#5a3a26')] },
  { id: 'm-western', name: 'Western snap shirt', slot: 'top', who: 'rb', price: 210, col: ['ranch'], g: { k: 'shirt', rolled: false }, m: { ...DEN, wt: 0.007 }, v: [V('Chambray', '#7d96b5'), V('Indigo', '#33496e'), V('Black', '#232325'), V('Tan', '#b59266')] },
  { id: 'm-camp', name: 'Floral camp shirt', slot: 'top', who: 'rb', price: 190, col: ['beach', 'summer', 'party'], g: { k: 'shirt', rolled: false, short: true }, m: FLORAL(0.2), v: [V('Lagoon', '#ffffff', undefined, ['#2c7a8a', '#f4f0e6', '#f2a25c', '#3f7a4a']), V('Sunset', '#ffffff', undefined, ['#d9643f', '#ffe7c4', '#f6c94c', '#4f7a3a']), V('Midnight', '#ffffff', undefined, ['#1e2438', '#e5e1f2', '#d46a8f', '#3f6a5a'])] },
  { id: 'm-hoodie', name: 'Heavyweight hoodie', slot: 'top', who: 'rb', price: 240, col: ['street', 'casual'], g: { k: 'hoodie' }, m: { w: 'knit', rough: 0.95, sheen: 0.5, bump: 0.0006, wt: 0.02 }, v: [V('Ash', '#9c9c9a'), V('Black', '#1f1f21'), V('Forest', '#2f4a36'), V('Oat', '#d8cdb5'), V('Burgundy', '#5e2230')] },
  { id: 'm-sweater', name: 'Lambswool crewneck', slot: 'top', who: 'rb', price: 220, col: ['casual', 'formal'], g: { k: 'tee', neck: 'crew', sleeve: 'long', loose: true, ease: 0.0085 }, m: KNIT, v: [V('Navy', '#29324a'), V('Camel', '#b08a5a'), V('Cream', '#ece3cf'), V('Bottle green', '#2c4c3a')] },
  { id: 'm-cable', name: 'Cable-knit jumper', slot: 'top', who: 'rb', price: 260, col: ['casual', 'luxury'], g: { k: 'tee', neck: 'crew', sleeve: 'long', loose: true, ease: 0.011 }, m: { ...KNIT, bump: 0.0024, wt: 0.07 }, v: [V('Ecru', '#e6dcc4'), V('Charcoal', '#3d3c3c'), V('Moss', '#5d6a44')] },
  // ---------------- him: outerwear
  { id: 'm-biker', name: 'Leather biker jacket', slot: 'outer', who: 'rb', price: 620, col: ['biker', 'street'], g: { k: 'jacket', hem: -0.09, ease: 0.017, gap: 0.04, neck: 'open', arm: 0.01 }, m: LEA, v: [V('Black', '#1c1a19'), V('Oxblood', '#4a1c1c'), V('Brown', '#4a3020')] },
  { id: 'm-denimj', name: 'Denim trucker jacket', slot: 'outer', who: 'rb', price: 340, col: ['casual', 'ranch', 'street'], g: { k: 'jacket', hem: -0.07, ease: 0.018, gap: 0.045, neck: 'open' }, m: DEN, v: [V('Mid wash', '#5a7497'), V('Light wash', '#8ea6c2'), V('Raw indigo', '#28385a'), V('Black', '#2a2b2e')] },
  { id: 'm-bomber', name: 'Nylon bomber', slot: 'outer', who: 'rb', price: 380, col: ['street', 'biker'], g: { k: 'jacket', hem: -0.1, ease: 0.024, gap: 0.035, neck: 'open', arm: 0.016 }, m: NYLON, v: [V('Sage', '#7c8a6a'), V('Black', '#1e1f22'), V('Navy', '#27304a'), V('Burnt orange', '#b5602c')] },
  { id: 'm-work', name: 'Canvas work jacket', slot: 'outer', who: 'rb', price: 0, starter: true, col: ['ranch', 'casual'], g: { k: 'jacket', hem: -0.13, ease: 0.021, gap: 0.05, neck: 'open' }, m: { w: 'plain', rough: 0.95, sheen: 0.35, wt: 0.008, bump: 0.0006 }, v: [V('Tobacco', '#86704f'), V('Olive', '#5d6142'), V('Navy', '#2a3247'), V('Black', '#262423')] },
  { id: 'm-blazer', name: 'Tailored blazer', slot: 'outer', who: 'rb', price: 560, col: ['formal', 'luxury', 'party'], g: { k: 'jacket', hem: -0.2, ease: 0.015, gap: 0.028, neck: 'vee', arm: 0.006 }, m: WOOL, v: [V('Charcoal', '#34343a'), V('Navy', '#232c44'), V('Camel', '#a88456'), V('Black', '#1b1b1d'), V('Ivory', '#e6dfcf')] },
  { id: 'm-coat', name: 'Wool overcoat', slot: 'outer', who: 'rb', price: 780, col: ['formal', 'luxury'], g: { k: 'jacket', hem: -0.16, ease: 0.02, gap: 0.03, neck: 'vee', arm: 0.008, long: true }, m: { ...WOOL, bump: 0.0012 }, v: [V('Camel', '#a98356'), V('Charcoal', '#38383d'), V('Navy', '#262e45'), V('Black', '#1d1c1d')] },
  { id: 'm-suede', name: 'Suede ranch jacket', slot: 'outer', who: 'rb', price: 520, col: ['ranch', 'luxury'], g: { k: 'jacket', hem: -0.12, ease: 0.019, gap: 0.045, neck: 'open' }, m: SUEDE, v: [V('Tan', '#a27a4e'), V('Chocolate', '#4e3222'), V('Sand', '#c4a77c')] },
  { id: 'm-vest', name: 'Wool waistcoat', slot: 'outer', who: 'rb', price: 0, starter: true, col: ['formal', 'ranch'], g: { k: 'vest' }, m: { w: 'twill', rough: 0.85, sheen: 0.5, wt: 0.01 }, v: [V('Walnut', '#5b4130'), V('Charcoal', '#36363a'), V('Navy', '#262e44'), V('Tweed', '#6e6450')] },
  { id: 'm-braces', name: 'Leather braces', slot: 'outer', who: 'rb', price: 0, starter: true, col: ['ranch', 'formal'], g: { k: 'braces' }, m: { w: 'leather', rough: 0.6 }, v: [V('Dark brown', '#2e2520'), V('Black', '#1a1a1a'), V('Tan', '#8a5a34')] },
  { id: 'm-gilet', name: 'Quilted gilet', slot: 'outer', who: 'rb', price: 300, col: ['casual', 'ranch'], g: { k: 'vest', ease: 0.026 }, m: NYLON, v: [V('Olive', '#56603f'), V('Navy', '#252c40'), V('Black', '#1d1d1f')] },
  { id: 'm-cardigan', name: 'Shawl cardigan', slot: 'outer', who: 'rb', price: 280, col: ['casual', 'formal'], g: { k: 'jacket', hem: -0.12, ease: 0.016, gap: 0.035, neck: 'vee', arm: 0.004 }, m: KNIT, v: [V('Oat', '#d4c6a8'), V('Charcoal', '#3a3a3c'), V('Navy', '#29314a')] },
  // ---------------- him: bottoms
  { id: 'm-slim', name: 'Slim jeans', slot: 'bottom', who: 'rb', price: 0, starter: true, col: ['casual', 'street', 'biker'], g: { k: 'pants', fit: 'slim' }, m: DEN, v: [V('Mid wash', '#4f6a8f'), V('Dark rinse', '#2b3a58'), V('Black', '#232427'), V('Light wash', '#8aa2c0')] },
  { id: 'm-straight', name: 'Straight jeans', slot: 'bottom', who: 'rb', price: 180, col: ['casual', 'ranch', 'biker'], g: { k: 'pants', fit: 'straight' }, m: DEN, v: [V('Indigo', '#33476b'), V('Stonewash', '#7088a8'), V('Black', '#252528'), V('Ecru', '#ddd5c2')] },
  { id: 'm-chino', name: 'Chinos', slot: 'bottom', who: 'rb', price: 150, col: ['casual', 'summer', 'formal'], g: { k: 'pants', fit: 'slim' }, m: { w: 'twill', rough: 0.88, sheen: 0.35, wt: 0.01 }, v: [V('Khaki', '#b8a27a'), V('Navy', '#2a3248'), V('Olive', '#5c6142'), V('Stone', '#d4cbb5')] },
  { id: 'm-trousers', name: 'Dress trousers', slot: 'bottom', who: 'rb', price: 0, starter: true, col: ['formal', 'luxury'], g: { k: 'pants', fit: 'straight' }, m: { w: 'twill', rough: 0.9, sheen: 0.4, wt: 0.012 }, v: [V('Charcoal', '#3a3936'), V('Navy', '#252c42'), V('Black', '#1c1c1d'), V('Grey', '#76767a')] },
  { id: 'm-worktrousers', name: 'Work trousers', slot: 'bottom', who: 'rb', price: 0, starter: true, col: ['ranch'], g: { k: 'pants', fit: 'straight' }, m: { w: 'twill', rough: 0.9, sheen: 0.4, wt: 0.012 }, v: [V('Umber', '#4b4339'), V('Moss', '#4f5236'), V('Slate', '#45484d')] },
  { id: 'm-cargo', name: 'Cargo pants', slot: 'bottom', who: 'rb', price: 200, col: ['street', 'casual'], g: { k: 'pants', fit: 'cargo' }, m: { w: 'twill', rough: 0.92, sheen: 0.3, wt: 0.01 }, v: [V('Olive', '#55593b'), V('Black', '#232325'), V('Sand', '#b8a684'), V('Grey', '#6f706c')] },
  { id: 'm-jogger', name: 'Fleece joggers', slot: 'bottom', who: 'rb', price: 140, col: ['street', 'casual'], g: { k: 'pants', fit: 'jogger' }, m: { w: 'knit', rough: 0.95, sheen: 0.5, bump: 0.0005, wt: 0.02 }, v: [V('Ash', '#9a9a98'), V('Black', '#1f1f21'), V('Navy', '#28304a')] },
  { id: 'm-shorts', name: 'Chino shorts', slot: 'bottom', who: 'rb', price: 110, col: ['summer', 'casual'], g: { k: 'pants', fit: 'straight', short: 0.27 }, m: { w: 'twill', rough: 0.88, sheen: 0.35, wt: 0.01 }, v: [V('Khaki', '#bba57c'), V('Navy', '#2a3248'), V('Stone', '#d6cdb7'), V('Sage', '#8f9c7a')] },
  { id: 'm-board', name: 'Board shorts', slot: 'bottom', who: 'rb', price: 120, col: ['beach'], g: { k: 'pants', fit: 'wide', short: 0.31 }, m: NYLON, v: [V('Teal', '#2d8a8c'), V('Coral', '#e06b52'), V('Navy', '#253458'), V('Palm', '#3f7a5a')] },
  { id: 'm-dshorts', name: 'Denim cut-offs', slot: 'bottom', who: 'rb', price: 130, col: ['summer', 'street'], g: { k: 'pants', fit: 'straight', short: 0.24 }, m: DEN, v: [V('Light wash', '#8ea6c2'), V('Mid wash', '#5a7497'), V('Black', '#2a2b2e')] },
  // ---------------- him: shoes
  { id: 'm-sneakers', name: 'Leather sneakers', slot: 'shoes', who: 'rb', price: 0, starter: true, col: ['casual', 'street', 'summer'], g: { k: 'shoe', kind: 'sneakers' }, m: SHOE, v: [V('White', '#f1efea', '#dedad2'), V('Black', '#232323', '#e8e4dc'), V('Grey', '#a3a3a0', '#ece8e0'), V('Navy', '#27304a', '#f0ece4')] },
  { id: 'm-hightops', name: 'Canvas high-tops', slot: 'shoes', who: 'rb', price: 150, col: ['street'], g: { k: 'shoe', kind: 'hightops' }, m: CANVAS, v: [V('Black', '#222224', '#eeeae2'), V('Red', '#a52a2a', '#eeeae2'), V('Cream', '#e8e0cc', '#e8e0cc')] },
  { id: 'm-workboots', name: 'Work boots', slot: 'shoes', who: 'rb', price: 0, starter: true, col: ['ranch', 'casual'], g: { k: 'shoe', kind: 'boots' }, m: SHOE, v: [V('Brown', '#4a2e1c', '#2a1d15'), V('Wheat', '#b98a4e', '#3a2a1c'), V('Black', '#1d1c1b', '#151515')] },
  { id: 'm-riding', name: 'Riding boots', slot: 'shoes', who: 'rb', price: 0, starter: true, col: ['ranch', 'luxury'], g: { k: 'shoe', kind: 'tall' }, m: SHOE, v: [V('Brown', '#4a2e1c', '#2a1d15'), V('Black', '#1b1a19', '#121212')] },
  { id: 'm-cowboy', name: 'Cowboy boots', slot: 'shoes', who: 'rb', price: 420, col: ['ranch'], g: { k: 'shoe', kind: 'cowboy' }, m: SHOE, v: [V('Cognac', '#8a4a22', '#2a1a10'), V('Black', '#1c1b1a', '#111111'), V('Bone', '#d8cbb0', '#3a2a1c')] },
  { id: 'm-bikerboots', name: 'Engineer boots', slot: 'shoes', who: 'rb', price: 380, col: ['biker'], g: { k: 'shoe', kind: 'biker' }, m: SHOE, v: [V('Black', '#1a1918', '#101010'), V('Brown', '#3e2718', '#1a120c')] },
  { id: 'm-brogues', name: 'Brogues', slot: 'shoes', who: 'rb', price: 0, starter: true, col: ['formal', 'luxury'], g: { k: 'shoe', kind: 'brogues' }, m: SHOE, v: [V('Chestnut', '#5a3320', '#2a1d15'), V('Black', '#1a1918', '#121212'), V('Tan', '#9a6a3c', '#3a2a1c')] },
  { id: 'm-loafers', name: 'Penny loafers', slot: 'shoes', who: 'rb', price: 260, col: ['formal', 'luxury', 'summer'], g: { k: 'shoe', kind: 'loafers' }, m: SHOE, v: [V('Burgundy', '#4e1e22', '#2a1414'), V('Black', '#1b1a19', '#121212'), V('Suede tan', '#a27a4e', '#3a2a1c')] },
  { id: 'm-slides', name: 'Leather sandals', slot: 'shoes', who: 'rb', price: 90, col: ['beach', 'summer'], g: { k: 'shoe', kind: 'sandals' }, m: SHOE, v: [V('Tan', '#9a6a3c', '#5a3a22'), V('Black', '#1d1c1b', '#2a2a2a')] },
  // ---------------- him: accessories
  { id: 'm-felt', name: 'Felt hat', slot: 'head', who: 'rb', price: 0, starter: true, col: ['ranch', 'formal'], g: { k: 'hat', kind: 'felt' }, m: { w: 'plain', rough: 0.95, sheen: 0.7, wt: 0.006, bump: 0.0005 }, v: [V('Brown', '#4b3b2d', '#211a15'), V('Charcoal', '#38383a', '#141414'), V('Fawn', '#a08868', '#3a2a1c')] },
  { id: 'm-stetson', name: 'Cowboy hat', slot: 'head', who: 'any', price: 360, col: ['ranch'], g: { k: 'hat', kind: 'cowboy' }, m: { w: 'plain', rough: 0.95, sheen: 0.6, wt: 0.006, bump: 0.0005 }, v: [V('Sand', '#c2a47a', '#4a3424'), V('Black', '#1e1d1c', '#3a2a1c'), V('Chocolate', '#4a3020', '#1a120c'), V('Straw', '#d8c08a', '#6a4a2a')] },
  { id: 'cap', name: 'Baseball cap', slot: 'head', who: 'any', price: 80, col: ['street', 'casual', 'summer'], g: { k: 'hat', kind: 'cap' }, m: CANVAS, v: [V('Navy', '#26304a', '#26304a'), V('Black', '#1f1f21', '#1f1f21'), V('Stone', '#d0c6b0', '#d0c6b0'), V('Red', '#a3302c', '#a3302c'), V('Forest', '#2f4a36', '#2f4a36')] },
  { id: 'beanie', name: 'Ribbed beanie', slot: 'head', who: 'any', price: 70, col: ['street', 'casual'], g: { k: 'hat', kind: 'beanie' }, m: KNIT, v: [V('Charcoal', '#3a3a3c'), V('Mustard', '#c29a3a'), V('Cream', '#e8dfca'), V('Burgundy', '#5e2230')] },
  { id: 'watch', name: 'Classic watch', slot: 'wrist', who: 'any', price: 0, starter: true, col: ['formal', 'luxury', 'casual'], g: { k: 'watch' }, m: GOLD, v: [V('Gold, brown strap', '#d4b06a', '#3a2416'), V('Steel, black strap', '#c9ccd1', '#1a1a1a'), V('Gold bracelet', '#d4b06a', '#d4b06a'), V('Steel bracelet', '#c9ccd1', '#c9ccd1')] },
  { id: 'sportwatch', name: 'Sport watch', slot: 'wrist', who: 'any', price: 160, col: ['street', 'beach'], g: { k: 'watch', sport: true }, m: GOLD, v: [V('Black', '#2a2a2c', '#1a1a1a'), V('White', '#e8e8e4', '#e8e8e4'), V('Orange', '#d06a2a', '#1a1a1a')] },
  { id: 'aviator', name: 'Aviator sunglasses', slot: 'eyes', who: 'any', price: 210, col: ['biker', 'luxury', 'summer'], g: { k: 'glasses', kind: 'aviator' }, m: GOLD, v: [V('Gold, green lens', '#d4b06a', '#2c3a2c'), V('Silver, grey lens', '#c9ccd1', '#2a2c30'), V('Gold, brown lens', '#d4b06a', '#4a3020')] },
  { id: 'square', name: 'Square sunglasses', slot: 'eyes', who: 'any', price: 170, col: ['street', 'casual', 'beach'], g: { k: 'glasses', kind: 'square' }, m: { w: 'plain', rough: 0.3 }, v: [V('Black', '#141414', '#1c1c20'), V('Tortoiseshell', '#5a3420', '#2a2018'), V('Clear', '#d8d4cc', '#30343a')] },
  { id: 'round', name: 'Round sunglasses', slot: 'eyes', who: 'any', price: 160, col: ['casual', 'summer'], g: { k: 'glasses', kind: 'round' }, m: GOLD, v: [V('Gold', '#d4b06a', '#2a2420'), V('Black', '#1a1a1a', '#202024'), V('Silver', '#c9ccd1', '#3a4a5a')] },
  { id: 'm-belt', name: 'Leather belt', slot: 'belt', who: 'rb', price: 0, starter: true, col: ['casual', 'formal'], g: { k: 'belt' }, m: LEA, v: [V('Dark brown', '#3e2618', '#b99556'), V('Tan', '#6b4428', '#b99556'), V('Black', '#1a1918', '#c9ccd1')] },
  { id: 'm-wbelt', name: 'Western belt', slot: 'belt', who: 'rb', price: 190, col: ['ranch'], g: { k: 'belt', western: true }, m: LEA, v: [V('Tooled brown', '#5a3820', '#c9ccd1'), V('Black', '#1b1a19', '#d4b06a')] },
  { id: 'm-satchel', name: 'Leather satchel', slot: 'bag', who: 'rb', price: 0, starter: true, col: ['ranch', 'casual'], g: { k: 'bag', kind: 'satchel' }, m: LEA, v: [V('Saddle', '#6b4528'), V('Black', '#1d1c1b'), V('Olive canvas', '#5d6142')] },
  { id: 'm-chain', name: 'Gold chain', slot: 'neck', who: 'rb', price: 300, col: ['street', 'party', 'luxury'], g: { k: 'necklace', kind: 'chain' }, m: GOLD, v: METALS },
  { id: 'bandana', name: 'Cotton bandana', slot: 'neck', who: 'any', price: 50, col: ['ranch', 'biker'], g: { k: 'necklace', kind: 'bandana' }, m: COT, v: [V('Red', '#a3302c'), V('Navy', '#26304a'), V('Black', '#1d1d1f')] },
  { id: 'scarf', name: 'Wool scarf', slot: 'neck', who: 'any', price: 120, col: ['casual', 'formal'], g: { k: 'necklace', kind: 'scarf' }, m: KNIT, v: [V('Camel', '#b08a5a'), V('Grey', '#8a8a88'), V('Burgundy', '#5e2230'), V('Navy', '#29314a')] },
  { id: 'studs', name: 'Stud earrings', slot: 'ears', who: 'any', price: 140, col: ['street', 'luxury'], g: { k: 'earrings', kind: 'stud' }, m: GOLD, v: [V('Gold', '#d4b06a'), V('Silver', '#d8dade'), V('Diamond', '#f4f6fa')] },

  // ---------------- her: tops
  { id: 'f-crop', name: 'Ribbed crop top', slot: 'top', who: 'rg', price: 90, col: ['street', 'summer', 'party'], g: { k: 'tee', neck: 'square', sleeve: 'short', crop: true }, m: { w: 'knit', rough: 0.9, sheen: 0.5, bump: 0.0005, wt: 0.012 }, v: [V('White', '#f1ede6'), V('Black', '#1f1e1f'), V('Butter', '#f1dd9a'), V('Rose', '#e3a1ad'), V('Sage', '#a9b896')] },
  { id: 'f-croptank', name: 'Cropped tank', slot: 'top', who: 'rg', price: 70, col: ['beach', 'summer', 'street'], g: { k: 'tee', neck: 'round', sleeve: 'none', crop: true }, m: COT, v: [V('White', '#f1ede6'), V('Black', '#1f1e1f'), V('Coral', '#e47a5f'), V('Aqua', '#7cc6c4')] },
  { id: 'f-tee', name: 'Fitted tee', slot: 'top', who: 'rg', price: 80, col: ['casual', 'summer'], g: { k: 'tee', neck: 'crew', sleeve: 'short' }, m: COT, v: NEUTRAL },
  { id: 'f-shirt', name: 'Fitted poplin shirt', slot: 'top', who: 'rg', price: 160, col: ['formal', 'casual'], g: { k: 'shirt', rolled: false }, m: LIN, v: [V('White', '#f4f2ed'), V('Pale blue', '#c9d6ea'), V('Black', '#242324'), V('Blush', '#ecc8c4')] },
  { id: 'f-blouse', name: 'Puff-sleeve blouse', slot: 'top', who: 'rg', price: 0, starter: true, col: ['casual', 'summer'], g: { k: 'bodice', neck: 'round', sleeve: 'puff' }, m: LIN, v: [V('Linen white', '#f2ece0'), V('Powder blue', '#c3d3e6'), V('Blush', '#efcfcb'), V('Butter', '#f3e3ac')] },
  { id: 'f-wrap', name: 'Wrap blouse', slot: 'top', who: 'rg', price: 180, col: ['formal', 'luxury'], g: { k: 'bodice', neck: 'vee', sleeve: 'long' }, m: SATIN, v: [V('Champagne', '#e6d3b4'), V('Emerald', '#1f5a46'), V('Black', '#1c1b1d'), V('Wine', '#5a1e2c')] },
  { id: 'f-cami', name: 'Silk camisole', slot: 'top', who: 'rg', price: 150, col: ['party', 'luxury', 'summer'], g: { k: 'bodice', neck: 'square', sleeve: 'none' }, m: SATIN, v: [V('Ivory', '#efe6d6'), V('Black', '#1b1a1c'), V('Rose', '#d99aa4'), V('Sky', '#a9c3dd')] },
  { id: 'f-square', name: 'Square-neck top', slot: 'top', who: 'rg', price: 110, col: ['casual', 'summer'], g: { k: 'bodice', neck: 'square', sleeve: 'short' }, m: COT, v: [V('White', '#f1ede6'), V('Rose', '#e3a1ad'), V('Navy', '#28344f'), V('Sage', '#a9b896')] },
  { id: 'f-hoodie', name: 'Oversized hoodie', slot: 'top', who: 'rg', price: 220, col: ['street', 'casual'], g: { k: 'hoodie' }, m: { w: 'knit', rough: 0.95, sheen: 0.5, bump: 0.0006, wt: 0.02 }, v: [V('Grey marl', '#a4a4a2'), V('Black', '#1f1f21'), V('Lilac', '#b9a6cf'), V('Cream', '#e9e0cc')] },
  { id: 'f-crophoodie', name: 'Cropped hoodie', slot: 'top', who: 'rg', price: 200, col: ['street', 'summer'], g: { k: 'hoodie', crop: true }, m: { w: 'knit', rough: 0.95, sheen: 0.5, bump: 0.0006, wt: 0.02 }, v: [V('Pink', '#e7a8b6'), V('Black', '#1f1f21'), V('Sage', '#9fb08c')] },
  { id: 'f-sweater', name: 'Cashmere sweater', slot: 'top', who: 'rg', price: 320, col: ['luxury', 'casual'], g: { k: 'tee', neck: 'crew', sleeve: 'long', loose: true, ease: 0.0085 }, m: KNIT, v: [V('Oat', '#dccfb3'), V('Camel', '#b28c5c'), V('Black', '#1e1d1e'), V('Baby blue', '#b5c9de')] },
  { id: 'f-ltee', name: 'Long-sleeve tee', slot: 'top', who: 'rg', price: 100, col: ['casual', 'street'], g: { k: 'tee', neck: 'crew', sleeve: 'long' }, m: COT, v: NEUTRAL },
  // ---------------- her: dresses
  { id: 'f-rose', name: 'Rose floral dress', slot: 'top', who: 'rg', price: 0, starter: true, fills: ['bottom'], col: ['summer', 'casual'], g: { k: 'dress', neck: 'square', sleeve: 'puff', hem: 'midi', flare: 0.3, folds: 13, depth: 0.011, ribbon: true }, m: FLORAL(), v: [V('Rose', '#ffffff', undefined, ['#eeb2c0', '#fff4ef', '#d65478', '#7d9a68', '#b9466c']), V('Butter', '#ffffff', undefined, ['#f1d98c', '#fffaf0', '#e5865c', '#7c9a5c', '#c79232']), V('Cornflower', '#ffffff', undefined, ['#b6c8e6', '#fffaf2', '#5a7cc4', '#7d9a68', '#3f5a9a'])] },
  { id: 'f-meadow', name: 'Butter floral dress', slot: 'top', who: 'rg', price: 0, starter: true, fills: ['bottom'], col: ['summer', 'casual'], g: { k: 'dress', neck: 'square', sleeve: 'puff', hem: 'midi', flare: 0.3, folds: 13, depth: 0.011, ribbon: true }, m: FLORAL(), v: [V('Butter', '#ffffff', undefined, ['#f1d98c', '#fffaf0', '#e5865c', '#7c9a5c', '#c79232']), V('Mint', '#ffffff', undefined, ['#bfe0cc', '#fffaf2', '#e58aa0', '#5a8a5c', '#3f7a5a'])] },
  { id: 'f-slip', name: 'Satin slip dress', slot: 'top', who: 'rg', price: 380, fills: ['bottom'], col: ['party', 'luxury'], g: { k: 'dress', neck: 'vee', sleeve: 'none', hem: 'midi', flare: 0.1, folds: 9, depth: 0.004 }, m: SATIN, v: [V('Champagne', '#e3cfae'), V('Black', '#18171a'), V('Emerald', '#1d5a45'), V('Ruby', '#7a1e2c'), V('Silver', '#c4c6cc')] },
  { id: 'f-sundress', name: 'Linen sundress', slot: 'top', who: 'rg', price: 260, fills: ['bottom'], col: ['summer', 'beach'], g: { k: 'dress', neck: 'square', sleeve: 'none', hem: 'knee', flare: 0.32, folds: 14, depth: 0.01 }, m: LIN, v: [V('White', '#f3efe6'), V('Terracotta', '#c06a4c'), V('Sky', '#b7cde2'), V('Lemon', '#f0dc84')] },
  { id: 'f-mini', name: 'Sequin mini dress', slot: 'top', who: 'rg', price: 460, fills: ['bottom'], col: ['party'], g: { k: 'dress', neck: 'square', sleeve: 'none', hem: 'mini', flare: 0.16, folds: 8, depth: 0.004 }, m: { w: 'knit', rough: 0.22, sheen: 1, bump: 0.003, wt: 0.008 }, v: [V('Silver', '#cfd1d6'), V('Gold', '#d6b46c'), V('Black', '#1c1b1e'), V('Fuchsia', '#c23a7c')] },
  { id: 'f-gown', name: 'Evening gown', slot: 'top', who: 'rg', price: 900, fills: ['bottom'], col: ['formal', 'luxury', 'party'], g: { k: 'dress', neck: 'vee', sleeve: 'none', hem: 'long', flare: 0.22, folds: 16, depth: 0.012 }, m: SATIN, v: [V('Midnight', '#1c2238'), V('Crimson', '#8a1a26'), V('Emerald', '#1b5440'), V('Pearl', '#ece4d6'), V('Black', '#161517')] },
  { id: 'f-shirtdress', name: 'Shirt dress', slot: 'top', who: 'rg', price: 280, fills: ['bottom'], col: ['casual', 'formal'], g: { k: 'dress', neck: 'vee', sleeve: 'long', hem: 'knee', flare: 0.2, folds: 10, depth: 0.006 }, m: LIN, v: [V('Chambray', '#8ea4c0'), V('Khaki', '#bba57c'), V('White', '#f2efe8'), V('Black', '#232224')] },
  { id: 'f-knitdress', name: 'Rib-knit midi dress', slot: 'top', who: 'rg', price: 300, fills: ['bottom'], col: ['casual', 'luxury'], g: { k: 'dress', neck: 'crew', sleeve: 'long', hem: 'midi', flare: 0.08, folds: 20, depth: 0.003 }, m: KNIT, v: [V('Oat', '#d9cdb2'), V('Chocolate', '#4a3226'), V('Black', '#1d1c1d'), V('Sage', '#9aa888')] },
  { id: 'f-maxi', name: 'Floral maxi dress', slot: 'top', who: 'rg', price: 340, fills: ['bottom'], col: ['beach', 'summer'], g: { k: 'dress', neck: 'vee', sleeve: 'short', hem: 'long', flare: 0.26, folds: 15, depth: 0.012, ribbon: true }, m: FLORAL(0.2), v: [V('Coral', '#ffffff', undefined, ['#f2b49c', '#fff6ee', '#d9553f', '#6f9a5c', '#c4573c']), V('Lagoon', '#ffffff', undefined, ['#9ccfd2', '#fffaf2', '#f2a25c', '#3f7a5a', '#2c7a8a']), V('Night bloom', '#ffffff', undefined, ['#2a2c40', '#f2e6f0', '#d46a8f', '#5a8a6a', '#8a3a5a'])] },
  { id: 'f-cocktail', name: 'Cocktail dress', slot: 'top', who: 'rg', price: 420, fills: ['bottom'], col: ['party', 'formal'], g: { k: 'dress', neck: 'square', sleeve: 'short', hem: 'knee', flare: 0.26, folds: 12, depth: 0.008, ribbon: true }, m: SATIN, v: [V('Red', '#a3202c'), V('Navy', '#202a48'), V('Blush', '#e6b4b4'), V('Black', '#18171a')] },
  // ---------------- her: skirts and bottoms
  { id: 'f-miniskirt', name: 'A-line mini skirt', slot: 'bottom', who: 'rg', price: 120, col: ['party', 'street', 'summer'], g: { k: 'skirt', hem: 'mini', flare: 0.22, folds: 8, depth: 0.004 }, m: WOOL, v: [V('Black', '#1d1c1e'), V('Burgundy', '#6a1e26'), V('Camel', '#a8865a'), V('Pink', '#e3a1ad')] },
  { id: 'f-pleated', name: 'Pleated midi skirt', slot: 'bottom', who: 'rg', price: 200, col: ['formal', 'casual', 'luxury'], g: { k: 'skirt', hem: 'midi', flare: 0.2, folds: 26, depth: 0.006 }, m: SATIN, v: [V('Champagne', '#dcc7a4'), V('Sage', '#9aa888'), V('Black', '#1b1a1c'), V('Dusty rose', '#c99a9e')] },
  { id: 'f-longskirt', name: 'Long cotton skirt', slot: 'bottom', who: 'rg', price: 0, starter: true, col: ['casual', 'ranch'], g: { k: 'skirt', hem: 'long', flare: 0.17, folds: 15, depth: 0.009 }, m: { w: 'plain', rough: 0.92, sheen: 0.5 }, v: [V('Sage', '#8d9c7c'), V('Denim blue', '#5a7090'), V('Cream', '#e9e1cf'), V('Rust', '#a5553a')] },
  { id: 'f-denimskirt', name: 'Denim mini skirt', slot: 'bottom', who: 'rg', price: 140, col: ['street', 'summer', 'ranch'], g: { k: 'skirt', hem: 'mini', flare: 0.1, folds: 5, depth: 0.002 }, m: DEN, v: [V('Mid wash', '#5a7497'), V('Light wash', '#8ea6c2'), V('Black', '#2a2b2e'), V('White', '#ece9e3')] },
  { id: 'f-satinskirt', name: 'Satin bias skirt', slot: 'bottom', who: 'rg', price: 240, col: ['luxury', 'party'], g: { k: 'skirt', hem: 'midi', flare: 0.08, folds: 7, depth: 0.004 }, m: SATIN, v: [V('Gold', '#cfae6a'), V('Silver', '#c4c6cc'), V('Black', '#18171a'), V('Bronze', '#9a7a4a')] },
  { id: 'f-skinny', name: 'Skinny jeans', slot: 'bottom', who: 'rg', price: 160, col: ['casual', 'street', 'biker'], g: { k: 'pants', fit: 'slim' }, m: DEN, v: [V('Mid wash', '#4f6a8f'), V('Black', '#232427'), V('White', '#ece9e3'), V('Dark rinse', '#2b3a58')] },
  { id: 'f-mom', name: 'High-rise straight jeans', slot: 'bottom', who: 'rg', price: 180, col: ['casual', 'ranch', 'street'], g: { k: 'pants', fit: 'straight' }, m: DEN, v: [V('Vintage blue', '#6f88aa'), V('Indigo', '#33476b'), V('Ecru', '#ddd5c2'), V('Washed black', '#3a3b3f')] },
  { id: 'f-shorts', name: 'Denim shorts', slot: 'bottom', who: 'rg', price: 110, col: ['summer', 'beach', 'street'], g: { k: 'pants', fit: 'slim', short: 0.13 }, m: DEN, v: [V('Light wash', '#8ea6c2'), V('Mid wash', '#5a7497'), V('White', '#ece9e3'), V('Black', '#2a2b2e')] },
  { id: 'f-cargo', name: 'Cargo trousers', slot: 'bottom', who: 'rg', price: 190, col: ['street'], g: { k: 'pants', fit: 'cargo' }, m: { w: 'twill', rough: 0.92, sheen: 0.3, wt: 0.01 }, v: [V('Khaki', '#a8996e'), V('Black', '#222224'), V('Olive', '#55593b'), V('Stone', '#cfc5ae')] },
  { id: 'f-trousers', name: 'Tailored wide trousers', slot: 'bottom', who: 'rg', price: 220, col: ['formal', 'luxury'], g: { k: 'pants', fit: 'wide' }, m: WOOL, v: [V('Black', '#1c1c1e'), V('Camel', '#a98657'), V('Ivory', '#e8e0cf'), V('Grey', '#77777b')] },
  { id: 'f-leggings', name: 'Leggings', slot: 'bottom', who: 'rg', price: 90, col: ['street', 'casual'], g: { k: 'pants', fit: 'legging' }, m: { w: 'knit', rough: 0.6, sheen: 0.7, bump: 0.0002, wt: 0.01 }, v: [V('Black', '#18181a'), V('Charcoal', '#38383c'), V('Mocha', '#6a5244')] },
  { id: 'f-linenshorts', name: 'Linen shorts', slot: 'bottom', who: 'rg', price: 100, col: ['beach', 'summer'], g: { k: 'pants', fit: 'wide', short: 0.17 }, m: LIN, v: [V('Natural', '#e2d8c2'), V('White', '#f2efe8'), V('Terracotta', '#c06a4c'), V('Sky', '#b7cde2')] },
  // ---------------- her: outerwear
  { id: 'f-leather', name: 'Cropped leather jacket', slot: 'outer', who: 'rg', price: 580, col: ['biker', 'street', 'party'], g: { k: 'jacket', hem: 0.02, ease: 0.016, gap: 0.035, neck: 'open', arm: 0.008 }, m: LEA, v: [V('Black', '#1c1a19'), V('Cherry', '#5a1a1e'), V('Cognac', '#7a4422'), V('Cream', '#e2d6bf')] },
  { id: 'f-denimj', name: 'Cropped denim jacket', slot: 'outer', who: 'rg', price: 300, col: ['casual', 'summer', 'ranch'], g: { k: 'jacket', hem: 0.03, ease: 0.017, gap: 0.04, neck: 'open' }, m: DEN, v: [V('Light wash', '#8ea6c2'), V('Mid wash', '#5a7497'), V('Black', '#2a2b2e'), V('White', '#ece9e3')] },
  { id: 'f-coat', name: 'Long wool coat', slot: 'outer', who: 'rg', price: 760, col: ['luxury', 'formal'], g: { k: 'jacket', hem: -0.16, ease: 0.019, gap: 0.03, neck: 'vee', arm: 0.007, long: true }, m: { ...WOOL, bump: 0.0012 }, v: [V('Camel', '#ad8858'), V('Black', '#1c1b1c'), V('Cream', '#e6dcc6'), V('Grey', '#7a7a7e')] },
  { id: 'f-trench', name: 'Trench coat', slot: 'outer', who: 'rg', price: 680, col: ['formal', 'luxury', 'casual'], g: { k: 'jacket', hem: -0.16, ease: 0.018, gap: 0.03, neck: 'open', arm: 0.007, long: true, belt: true }, m: { w: 'twill', rough: 0.82, sheen: 0.4, wt: 0.009 }, v: [V('Classic stone', '#c2ab82'), V('Navy', '#263049'), V('Black', '#1d1c1d')] },
  { id: 'f-cardigan', name: 'Knit cardigan', slot: 'outer', who: 'rg', price: 0, starter: true, col: ['casual'], g: { k: 'jacket', hem: 0.105, ease: 0.013, gap: 0.04, neck: 'vee', arm: 0.003 }, m: KNIT, v: [V('Cream', '#efe5d3'), V('Rose', '#e3aab2'), V('Sage', '#a9b896'), V('Navy', '#29314a')] },
  { id: 'f-blazer', name: 'Oversized blazer', slot: 'outer', who: 'rg', price: 480, col: ['formal', 'luxury', 'street'], g: { k: 'jacket', hem: -0.15, ease: 0.018, gap: 0.03, neck: 'vee', arm: 0.01 }, m: WOOL, v: [V('Black', '#1b1b1d'), V('Camel', '#a88456'), V('Ivory', '#e6dfcf'), V('Grey', '#77767a')] },
  { id: 'f-bomber', name: 'Satin bomber', slot: 'outer', who: 'rg', price: 360, col: ['street', 'party'], g: { k: 'jacket', hem: -0.04, ease: 0.024, gap: 0.035, neck: 'open', arm: 0.016 }, m: SATIN, v: [V('Black', '#1c1b1e'), V('Sage', '#8f9c7a'), V('Pink', '#e3a1ad'), V('Navy', '#27304a')] },
  // ---------------- her: shoes
  { id: 'f-flats', name: 'Mary-janes', slot: 'shoes', who: 'rg', price: 0, starter: true, col: ['casual', 'formal'], g: { k: 'shoe', kind: 'flats' }, m: SHOE, v: [V('Wine', '#7a2f3c', '#3a2a22'), V('Black', '#1b1a1a', '#2a2222'), V('Cream', '#e8dcc6', '#6a5a4a')] },
  { id: 'f-ankle', name: 'Ankle boots', slot: 'shoes', who: 'rg', price: 0, starter: true, col: ['casual', 'ranch'], g: { k: 'shoe', kind: 'boots' }, m: SHOE, v: [V('Brown', '#6b4a33', '#2a1d15'), V('Black', '#1c1b1a', '#151515'), V('Taupe suede', '#8a7a6a', '#3a2a1c')] },
  { id: 'f-sneakers', name: 'White sneakers', slot: 'shoes', who: 'rg', price: 120, col: ['casual', 'street', 'summer'], g: { k: 'shoe', kind: 'sneakers' }, m: SHOE, v: [V('White', '#f1efea', '#dedad2'), V('Blush', '#ecc8c4', '#f0ece4'), V('Black', '#232323', '#e8e4dc')] },
  { id: 'f-knee', name: 'Knee-high boots', slot: 'shoes', who: 'rg', price: 440, col: ['luxury', 'biker', 'party'], g: { k: 'shoe', kind: 'tall' }, m: SHOE, v: [V('Black', '#1a1918', '#121212'), V('Cognac', '#7a4422', '#2a1a10'), V('Chocolate suede', '#4a3020', '#1a120c')] },
  { id: 'f-sandals', name: 'Strappy sandals', slot: 'shoes', who: 'rg', price: 110, col: ['beach', 'summer'], g: { k: 'shoe', kind: 'sandals' }, m: SHOE, v: [V('Tan', '#a8774a', '#6a4a2c'), V('Gold', '#d4b06a', '#8a6a3a'), V('White', '#efeae0', '#c8c0b0')] },
  { id: 'f-heels', name: 'Pointed heels', slot: 'shoes', who: 'rg', price: 380, col: ['party', 'formal', 'luxury'], g: { k: 'shoe', kind: 'heels' }, m: { w: 'leather', rough: 0.22 }, v: [V('Black patent', '#151416', '#151416'), V('Nude', '#d9b8a0', '#a08060'), V('Red', '#a31e2a', '#601018'), V('Silver', '#c9ccd1', '#8a8c90')] },
  { id: 'f-cowboy', name: 'Western boots', slot: 'shoes', who: 'rg', price: 400, col: ['ranch'], g: { k: 'shoe', kind: 'cowboy' }, m: SHOE, v: [V('Bone', '#d8cbb0', '#3a2a1c'), V('Cognac', '#8a4a22', '#2a1a10'), V('Black', '#1c1b1a', '#111111')] },
  { id: 'f-loafers', name: 'Chunky loafers', slot: 'shoes', who: 'rg', price: 240, col: ['formal', 'casual', 'street'], g: { k: 'shoe', kind: 'loafers' }, m: SHOE, v: [V('Black', '#1b1a19', '#121212'), V('Burgundy', '#4e1e22', '#2a1414')] },
  // ---------------- her: accessories
  { id: 'f-pearls', name: 'Pearl earrings', slot: 'ears', who: 'rg', price: 0, starter: true, col: ['formal', 'luxury', 'casual'], g: { k: 'earrings', kind: 'pearl' }, m: GOLD, v: [V('White pearl', '#f6efe6'), V('Pink pearl', '#f2d6d6'), V('Black pearl', '#3a3a40')] },
  { id: 'f-hoops', name: 'Gold hoops', slot: 'ears', who: 'rg', price: 160, col: ['street', 'party', 'summer'], g: { k: 'earrings', kind: 'hoop' }, m: GOLD, v: METALS },
  { id: 'f-locket', name: 'Locket', slot: 'neck', who: 'rg', price: 0, starter: true, col: ['casual', 'formal'], g: { k: 'necklace', kind: 'locket' }, m: GOLD, v: METALS },
  { id: 'f-pearlnecklace', name: 'Pearl necklace', slot: 'neck', who: 'rg', price: 420, col: ['luxury', 'formal', 'party'], g: { k: 'necklace', kind: 'pearls' }, m: GOLD, v: [V('White', '#f6efe6'), V('Champagne', '#efe0c4'), V('Grey', '#a8a8b0')] },
  { id: 'f-pendant', name: 'Fine pendant', slot: 'neck', who: 'rg', price: 220, col: ['casual', 'party', 'summer'], g: { k: 'necklace', kind: 'pendant' }, m: GOLD, v: METALS },
  { id: 'f-silkscarf', name: 'Silk neck scarf', slot: 'neck', who: 'rg', price: 140, col: ['luxury', 'summer'], g: { k: 'necklace', kind: 'bandana' }, m: SATIN, v: [V('Ivory', '#efe6d6'), V('Navy', '#26304a'), V('Coral', '#e47a5f')] },
  { id: 'f-bracelet', name: 'Gold bangle', slot: 'wrist', who: 'rg', price: 0, starter: true, col: ['casual', 'party'], g: { k: 'bracelet' }, m: GOLD, v: METALS },
  { id: 'f-cateye', name: 'Cat-eye sunglasses', slot: 'eyes', who: 'rg', price: 190, col: ['luxury', 'party', 'summer'], g: { k: 'glasses', kind: 'cateye' }, m: { w: 'plain', rough: 0.3 }, v: [V('Black', '#141414', '#1c1c20'), V('Tortoiseshell', '#5a3420', '#2a2018'), V('White', '#efeae2', '#3a3036')] },
  { id: 'f-handbag', name: 'Structured shoulder bag', slot: 'bag', who: 'rg', price: 520, col: ['luxury', 'formal', 'party'], g: { k: 'bag', kind: 'shoulder' }, m: LEA, v: [V('Black', '#1c1b1b'), V('Cream', '#e6dcc6'), V('Cherry', '#6a1a22'), V('Tan', '#a8774a')] },
  { id: 'f-crossbody', name: 'Mini crossbody', slot: 'bag', who: 'rg', price: 280, col: ['street', 'summer', 'casual'], g: { k: 'bag', kind: 'crossbody' }, m: LEA, v: [V('Tan', '#a8774a'), V('Black', '#1c1b1b'), V('Lilac', '#b9a6cf'), V('Butter', '#f1dd9a')] },
  { id: 'f-tote', name: 'Canvas tote', slot: 'bag', who: 'rg', price: 120, col: ['beach', 'casual', 'summer'], g: { k: 'bag', kind: 'tote' }, m: CANVAS, v: [V('Natural', '#e2d8c2'), V('Navy stripe', '#26304a'), V('Black', '#222224')] },
  { id: 'f-sunhat', name: 'Wide straw sun hat', slot: 'head', who: 'rg', price: 180, col: ['beach', 'summer'], g: { k: 'hat', kind: 'sun' }, m: STRAW, v: [V('Natural straw', '#d8c08a', '#2a2420'), V('Black ribbon', '#d8c08a', '#141414'), V('Bleached', '#efe6cf', '#c46a5a')] },
  { id: 'f-belt', name: 'Skinny belt', slot: 'belt', who: 'rg', price: 0, starter: true, col: ['casual', 'formal'], g: { k: 'belt', thin: true }, m: LEA, v: [V('Brown', '#6a4128', '#b99556'), V('Black', '#1b1a19', '#d4b06a'), V('Cream', '#e2d6bf', '#c9ccd1')] },
  { id: 'f-wbelt', name: 'Western belt', slot: 'belt', who: 'rg', price: 170, col: ['ranch'], g: { k: 'belt', western: true, thin: true }, m: LEA, v: [V('Tan', '#9a6a3c', '#c9ccd1'), V('Black', '#1b1a19', '#d4b06a')] },
  { id: 'f-watch', name: 'Petite watch', slot: 'wrist', who: 'rg', price: 260, col: ['luxury', 'formal'], g: { k: 'watch' }, m: GOLD, v: [V('Gold, cream strap', '#d4b06a', '#e6dcc6'), V('Rose gold', '#d9a08a', '#d9a08a'), V('Steel', '#c9ccd1', '#c9ccd1')] },
]

export const itemIndex = new Map(ITEMS.map((it, i) => [it.id, i]))
export const item = (id: string) => ITEMS[itemIndex.get(id)!]
/** the shop's stock for one body: its own collection plus what either can wear */
export const stockFor = (id: RedId) => ITEMS.filter((it) => (it.who === id || it.who === 'any') && it.price >= 0)

/** one outfit: for each slot, [item index, variant index], or nothing */
export type Wear = Partial<Record<Slot, [number, number]>>

const B36 = '0123456789abcdefghijklmnopqrstuvwxyz'
/** 3 characters per slot (two for the item + 1, one for the variant), in SLOTS order: 33 characters */
export function encodeWear(w: Wear): string {
  let s = ''
  for (const k of SLOTS) { const e = w[k]; const n = e ? e[0] + 1 : 0; s += B36[Math.floor(n / 36)] + B36[n % 36] + B36[e ? e[1] : 0] }
  return s
}
export const WEAR_RE = /^[0-9a-z]{33}$/
/** a code from storage or the partner: anything unknown or in the wrong slot is dropped (null for a code that is not one at all) */
export function decodeWear(s: unknown): Wear | null {
  if (typeof s !== 'string' || !WEAR_RE.test(s)) return null
  const w: Wear = {}
  SLOTS.forEach((k, i) => {
    const n = B36.indexOf(s[i * 3]) * 36 + B36.indexOf(s[i * 3 + 1]), v = B36.indexOf(s[i * 3 + 2]), it = ITEMS[n - 1]
    if (n > 0 && it && it.slot === k && v < it.v.length) w[k] = [n - 1, v]
  })
  return w
}

/** what a body wears, made whole: a dress clears the bottom, and the needed slots fall back to the starter clothes */
export function resolveWear(id: RedId, w: Wear): Wear {
  const out: Wear = { ...w }, ix = (k: string): [number, number] => [itemIndex.get(k)!, 0]
  if (!out.top) out.top = ix(id === 'rb' ? 'm-tee' : 'f-tee')
  const fills = ITEMS[out.top[0]].fills ?? []
  for (const s of fills) delete out[s]
  if (!out.bottom && !fills.includes('bottom')) out.bottom = ix(id === 'rb' ? 'm-slim' : 'f-longskirt')
  if (!out.shoes) out.shoes = ix(id === 'rb' ? 'm-sneakers' : 'f-flats')
  return out
}

/** put an item on: it replaces what is in its slot; a dress takes the bottom too, and a bottom takes off a dress */
export function wearItem(w: Wear, idx: number, v: number): Wear {
  const it = ITEMS[idx], out: Wear = { ...w }
  out[it.slot] = [idx, v]
  if (it.fills) for (const s of it.fills) delete out[s]
  if (it.slot === 'bottom' && out.top && ITEMS[out.top[0]].fills?.includes('bottom')) delete out.top
  return out
}
export const wearing = (w: Wear, idx: number) => { const it = ITEMS[idx]; return w[it.slot]?.[0] === idx }

/** the old fixed outfits (the look's outfit, shoes and accessory bits) as separate pieces: the default wardrobe and older partners */
export function wearFromLook(id: RedId, l: RedLook): Wear {
  const C = CATALOG(id), o = C.outfit[l.outfit]?.id, sh = C.shoes[l.shoes]?.id, has = (k: string) => C.acc.some((a, i) => a.id === k && (l.acc >> i) & 1)
  const w: Wear = {}, put = (k: string, v = 0) => { const i = itemIndex.get(k)!; w[ITEMS[i].slot] = [i, v] }
  if (id === 'rg') {
    if (o === 'blouse') { put('f-blouse'); put('f-longskirt'); put('f-belt') } else if (o === 'meadow') { put('f-meadow') } else { put('f-rose'); if (o === 'cardigan') put('f-cardigan') }
    put(sh === 'boots' ? 'f-ankle' : 'f-flats')
    if (has('earrings')) put('f-pearls'); if (has('necklace')) put('f-locket'); if (has('bracelet')) put('f-bracelet')
  } else {
    if (o === 'tee') { put('m-tee'); put('m-slim'); put('m-belt', 1) } else {
      put(o === 'frontier' || o === 'braces' ? 'm-linen' : 'm-oxford')
      put(o === 'braces' ? 'm-worktrousers' : 'm-trousers')
      if (o === 'frontier') put('m-vest'); if (o === 'braces') put('m-braces'); if (o === 'jacket') put('m-work')
      if (o !== 'braces') put('m-belt')
    }
    put(sh === 'tall' ? 'm-riding' : sh === 'boots' ? 'm-workboots' : sh === 'brogues' ? 'm-brogues' : 'm-sneakers')
    if (has('hat')) put('m-felt'); if (has('watch')) put('watch'); if (has('satchel')) put('m-satchel')
  }
  return w
}
export const defaultWear = (id: RedId) => wearFromLook(id, DEFAULT_LOOK[id])

const KEY = 'soothe-wear'
/** the outfit saved on this device for a Red body; without one, the old look's clothes */
export function savedWear(id: RedId, look: RedLook): Wear {
  try { const o = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>; return decodeWear(o[id]) ?? wearFromLook(id, look) } catch { return wearFromLook(id, look) }
}
export function saveWear(id: RedId, w: Wear) {
  try { const o = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>; o[id] = encodeWear(w); localStorage.setItem(KEY, JSON.stringify(o)) } catch { /* private mode */ }
  wearSubs.forEach((f) => f())
}
/** told when a saved outfit changes (the shop's preview and the world follow it) */
export const wearSubs = new Set<() => void>()
