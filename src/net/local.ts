// Dummy backend: accounts (player ID + password), worlds and roles live in this browser's localStorage. No Supabase, no email.
// Two tabs of one browser can make and join a world. Passwords are kept only as salted PBKDF2 hashes.
import { cleanState, type Me, type Member, type NetState } from './state'
import type { Look, Role } from '../character/rig'

interface DB {
  users: Record<string, { id: string; pass: string; display: string }> // pass = "<salt hex>:<hash hex>"
  session: string | null
  worlds: Record<string, { id: string; code: string; members: { userId: string; role: Role | null; appearance: Look | null }[] }>
}
const KEY = 'soothe-dummy-db'
// The signed-in player is per tab (sessionStorage), so two tabs can be two players. A new tab starts as the last one to sign in.
const SESSION = 'soothe-dummy-session'
const load = (): DB => {
  try {
    const d: DB = { users: {}, session: null, worlds: {}, ...JSON.parse(localStorage.getItem(KEY) || '{}') }
    const tab = sessionStorage.getItem(SESSION)
    if (tab !== null) d.session = tab || null
    return d
  } catch { return { users: {}, session: null, worlds: {} } }
}
const save = (d: DB) => { try { localStorage.setItem(KEY, JSON.stringify(d)); sessionStorage.setItem(SESSION, d.session ?? '') } catch { /* private mode: state lasts until reload */ } }
const hex = (b: ArrayBuffer | Uint8Array) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('')
async function hash(pw: string, saltHex: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits'])
  const salt = new Uint8Array(saltHex.match(/../g)!.map((h) => parseInt(h, 16)))
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256' }, key, 256))
}
/** The fixed couple: these two IDs always share one world (they can't create, join or leave another). ID -> salted password hash (never the password itself). */
export const COUPLE: Record<string, string> = {
  prom: 'fd32fe2ba3c3f757e6b4b7696672ca59:2b15ec4cf86ef5976b8ae261cfe8d667e2f176ccb881cdb6787360c612e038cf',
  joy: 'db918ed0b804906bf3a1889173f19fc5:ae6294603517b4a61fabc4f37e1b651f5acef2a83560d4b42516cc80c324e332',
}
/** is this the right password for one of the couple's IDs? (the real backend checks this before making their account) */
export async function checkCouple(id: string, pw: string) { const [salt, want] = (COUPLE[id] ?? '').split(':'); return !!salt && (await hash(pw, salt)) === want }
const COUPLE_CODE = 'SOOTHE-PRMJOY'
const isCouple = (userId: string) => userId.startsWith('couple-')
function seedCouple(d: DB) {
  for (const [id, pass] of Object.entries(COUPLE)) if (!d.users[id]) d.users[id] = { id: `couple-${id}`, pass, display: id[0].toUpperCase() + id.slice(1) }
  const ids = Object.keys(COUPLE).map((k) => d.users[k].id)
  for (const w of Object.values(d.worlds)) if (w.code !== COUPLE_CODE) { w.members = w.members.filter((m) => !ids.includes(m.userId)); if (!w.members.length) delete d.worlds[w.code] }
  const w = (d.worlds[COUPLE_CODE] ??= { id: 'couple-world', code: COUPLE_CODE, members: [] })
  w.members = w.members.filter((m) => ids.includes(m.userId))
  for (const id of ids) if (!w.members.some((m) => m.userId === id)) w.members.push({ userId: id, role: null, appearance: null })
  for (const m of w.members) m.role = m.userId === d.users.prom.id ? 'gf' : 'bf' // prom is the girl, joy is the boy, always
}

/** where each player last was, one key per player (two tabs writing one shared blob would overwrite each other) */
const STATE = (userId: string) => `soothe-state-${userId}`
export const localSaveState = (userId: string, s: NetState) => { try { localStorage.setItem(STATE(userId), JSON.stringify(s)) } catch { /* private mode */ } }
const savedState = (userId: string) => { try { return cleanState(JSON.parse(localStorage.getItem(STATE(userId)) || 'null')) } catch { return null } }

const uid = () => (crypto.randomUUID?.() ?? String(Math.random()).slice(2))

function toMe(d: DB): Me {
  const email = d.session, u = email && d.users[email]
  if (!email || !u) throw new Error('Please sign in.')
  const w = Object.values(d.worlds).find((x) => x.members.some((m) => m.userId === u.id))
  const name = (id: string) => Object.values(d.users).find((x) => x.id === id)?.display ?? 'Friend'
  return {
    user: { id: u.id, name: email, display: u.display },
    world: w ? { id: w.id, code: w.code, myRole: w.members.find((m) => m.userId === u.id)?.role ?? null,
      members: w.members.map((m): Member => ({ userId: m.userId, display: name(m.userId), role: m.role, appearance: m.appearance, status: 'offline', state: savedState(m.userId) })) } : null,
  }
}

export async function localApi(path: string, b: Record<string, unknown> = {}): Promise<Me> {
  const d = load()
  seedCouple(d)
  const email = String(b.name ?? '').trim().toLowerCase(), pw = String(b.password ?? '') // email = the player ID
  const me = () => { const u = d.session && d.users[d.session]; if (!u) throw new Error('Please sign in.'); return u }
  const mine = () => Object.values(d.worlds).find((w) => w.members.some((m) => m.userId === me().id))
  switch (path) {
    case 'register': {
      if (!/^[a-z0-9_.-]{3,20}$/.test(email)) throw new Error('Player ID: 3 to 20 letters, numbers, dots, dashes or underscores.')
      if (d.users[email]) throw new Error('That player ID is taken. Try signing in, or pick another.')
      if (pw.length < 6) throw new Error('Please use a password with at least 6 characters.')
      const salt = hex(crypto.getRandomValues(new Uint8Array(16)))
      d.users[email] = { id: uid(), pass: `${salt}:${await hash(pw, salt)}`, display: email }
      d.session = email; break
    }
    case 'login': {
      const [salt, want] = (d.users[email]?.pass ?? '').split(':')
      if (!salt || !want || (await hash(pw, salt)) !== want) throw new Error("That player ID and password don't match.")
      d.session = email; break
    }
    case 'me': break
    case 'world/create': {
      if (isCouple(me().id) || mine()) throw new Error('You already have a world.')
      if (Object.keys(d.worlds).length >= 1000) throw new Error('Could not make a code. Please try again.')
      let code = ''; do { code = String(Math.floor(Math.random() * 1000)).padStart(3, '0') } while (d.worlds[code]) // three digits, easy to say
      d.worlds[code] = { id: uid(), code, members: [{ userId: me().id, role: null, appearance: null }] }; break
    }
    case 'world/join': {
      const c = String(b.code ?? '').replace(/\s+/g, '').toUpperCase()
      const w = d.worlds[c]
      if (isCouple(me().id)) throw new Error('You already have a world.')
      if (w && w === mine()) throw new Error("That's your own room code. Send it to your partner instead.")
      if (!w || w.code === COUPLE_CODE) throw new Error('No world with that code in this browser. Offline mode keeps worlds per browser, so both players must use tabs of the same browser.')
      if (mine()) throw new Error('You already have a world.')
      if (w.members.length >= 2) throw new Error('That world is full.')
      w.members.push({ userId: me().id, role: null, appearance: null }); break
    }
    case 'world/role': {
      const w = mine(); if (!w) throw new Error('Join a world first.')
      if (w.members.some((m) => m.userId !== me().id && m.role === b.role)) throw new Error('That role is taken.')
      const m = w.members.find((x) => x.userId === me().id)!; m.role = b.role as Role; m.appearance = b.appearance as Look; break
    }
    case 'world/appearance': { const m = mine()?.members.find((x) => x.userId === me().id); if (m) m.appearance = b.appearance as Look; break }
    case 'world/leave': { if (isCouple(me().id)) throw new Error('Prom and Joy always share one world.'); const w = mine(); if (w) {
      if (w.members.length > 1 && w.members.find((m) => m.userId === me().id)?.role) throw new Error('You can only leave before choosing a role.')
      w.members = w.members.filter((m) => m.userId !== me().id); if (!w.members.length) delete d.worlds[w.code] } break }
    default: throw new Error('Unknown request')
  }
  save(d)
  return toMe(d)
}
export const localSignOut = async () => { const d = load(); d.session = null; save(d) }
