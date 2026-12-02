// Shared validation rules. The server is the only place these are enforced.
export const ROLES = ['bf', 'gf']
export const POSTURES = ['stand', 'crouch', 'sit', 'lie']
export const EMOTES = ['wave', 'stretch', 'giggle', 'gaze', 'look', 'reach', 'doze', 'hug']
export const EVENTS = ['wave', 'heart', 'hug', 'breathe', 'sunset']

export const STYLES = {
  bf: { hair: ['short', 'quiff', 'curly', 'messy'], top: ['tee', 'sweater', 'hoodie'], bottom: ['jeans', 'shorts'] },
  gf: { hair: ['long', 'ponytail', 'bob', 'bun'], top: ['tee', 'sweater', 'hoodie'], bottom: ['skirt', 'jeans', 'shorts'] },
}
const HEX = /^#[0-9a-fA-F]{6}$/

export function cleanAppearance(role, a) {
  const s = STYLES[role]
  if (!s || !a || typeof a !== 'object') return null
  if (!s.hair.includes(a.hair) || !s.top.includes(a.top) || !s.bottom.includes(a.bottom)) return null
  for (const k of ['skin', 'hairColor', 'topColor', 'bottomColor', 'shoeColor']) if (typeof a[k] !== 'string' || !HEX.test(a[k])) return null
  return { hair: a.hair, top: a.top, bottom: a.bottom, skin: a.skin, hairColor: a.hairColor, topColor: a.topColor, bottomColor: a.bottomColor, shoeColor: a.shoeColor }
}

const num = (v, lo, hi) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null)

/** Clamp and whitelist a position/animation snapshot from a client. */
export function cleanState(s) {
  if (!s || typeof s !== 'object') return null
  const x = num(s.x, -400, 400), y = num(s.y, -50, 200), z = num(s.z, -400, 400), yaw = num(s.yaw, -10, 10)
  if (x === null || y === null || z === null || yaw === null) return null
  const po = POSTURES.includes(s.po) ? s.po : 'stand'
  const em = EMOTES.includes(s.em) ? s.em : null
  return { x, y, z, yaw, sp: num(s.sp, 0, 8) ?? 0, run: num(s.run, 0, 1) ?? 0, po, em, ed: em ? num(s.ed, 0, 60) ?? 3 : 0, ei: Math.floor(num(s.ei, 0, 1e9) ?? 0), br: s.br ? 1 : 0 }
}

export function cleanEvent(e) {
  if (!e || !EVENTS.includes(e.n)) return null
  const d = e.d && typeof e.d === 'object' ? { x: num(e.d.x, -400, 400) ?? 0, z: num(e.d.z, -400, 400) ?? 0 } : {}
  return { n: e.n, d }
}
