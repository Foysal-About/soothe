/** The playable character ids. Kept in a file of its own (no three.js) so the network layer can whitelist them. */
export const CHAR_IDS = ['bf', 'gf', 'cb', 'cg', 'rb', 'rg'] as const // append only: the `dress` event sends an index
export type CharId = (typeof CHAR_IDS)[number]
export const isCharId = (v: unknown): v is CharId => typeof v === 'string' && (CHAR_IDS as readonly string[]).includes(v)
