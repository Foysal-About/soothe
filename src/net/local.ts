// Dummy backend: accounts (player ID + password), worlds and roles live in this browser's localStorage. No Supabase, no email.
// Two tabs of one browser can make and join a world. Passwords are kept only as salted PBKDF2 hashes.
import { cleanState, type Me, type Member, type NetState } from './state'
import type { Look, Role } from '../character/rig'

interface DB {
  users: Record<string, { id: string; pass: string; display: string }> // pass = "<salt hex>:<hash hex>"
  session: string | null
  worlds: Record<string, { id: string; code: string; members: { userId: string; role: Role | null; appearance: Look | null }[]; journal?: { id: number; author: string; body: string; at: number }[] }>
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
/** where each player last was, one key per player (two tabs writing one shared blob would overwrite each other) */
const STATE = (userId: string) => `soothe-state-${userId}`
export const localSaveState = (userId: string, s: NetState) => { try { localStorage.setItem(STATE(userId), JSON.stringify({ ...s, at: Date.now() / 1000 })) } catch { /* private mode */ } }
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
  for (const [k, u] of Object.entries(d.users)) if (u.id.startsWith('couple-')) delete d.users[k] // the old fixed couple: prom and joy are free IDs now
  delete d.worlds['SOOTHE-PRMJOY']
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
    case 'profile/username': {
      const n = String(b.name ?? '').trim().toLowerCase()
      if (!/^[a-z0-9_.-]{3,20}$/.test(n)) throw new Error('Use 3 to 20 letters, numbers, dots, dashes or underscores.')
      if (Object.values(d.users).some((u) => u !== me() && u.display.toLowerCase() === n)) throw new Error('That username is taken. Try another.')
      me().display = n; break
    }
    case 'world/create': {
      if (mine()) throw new Error('You already have a world.')
      if (Object.keys(d.worlds).length >= 1000) throw new Error('Could not make a code. Please try again.')
      let code = ''; do { code = String(Math.floor(Math.random() * 1000)).padStart(3, '0') } while (d.worlds[code]) // three digits, easy to say
      d.worlds[code] = { id: uid(), code, members: [{ userId: me().id, role: null, appearance: null }] }; break
    }
    case 'world/join': {
      const c = String(b.code ?? '').replace(/\s+/g, '').toUpperCase()
      const w = d.worlds[c]
      if (w && w === mine()) throw new Error("That's your own room code. Send it to your partner instead.")
      if (!w) throw new Error('No world with that code in this browser. Offline mode keeps worlds per browser, so both players must use tabs of the same browser.')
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
    case 'world/leave': { const w = mine(); if (w) {
      if (w.members.length > 1 && w.members.find((m) => m.userId === me().id)?.role) throw new Error('You can only leave before choosing a role.')
      w.members = w.members.filter((m) => m.userId !== me().id); if (!w.members.length) delete d.worlds[w.code] } break }
    default: throw new Error('Unknown request')
  }
  save(d)
  return toMe(d)
}
export const localSignOut = async () => { const d = load(); d.session = null; save(d) }

/** the shared journal in the dummy backend: kept with the world in this browser's storage, same limits as 0008_journal.sql */
export function localJournal(op: 'list' | 'add' | 'delete', arg?: string | number): unknown {
  const d = load(), u = d.session && d.users[d.session]; if (!u) throw new Error('Please sign in.')
  const w = Object.values(d.worlds).find((x) => x.members.some((m) => m.userId === u.id)); if (!w) { if (op === 'add') throw new Error('Join a world first.'); return [] }
  const j = (w.journal ??= []), now = Date.now() / 1000
  if (op === 'add') {
    const b = String(arg ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 280)
    if (!b) throw new Error('Write a few words first.')
    if (j.some((n) => n.author === u.id && now - n.at < 5)) throw new Error('One moment, the ink is still wet.')
    if (j.filter((n) => n.author === u.id && now - n.at < 86400).length >= 40) throw new Error('That is a lot of pages for one day. Write more tomorrow.')
    j.push({ id: (j.at(-1)?.id ?? 0) + 1, author: u.id, body: b, at: Math.floor(now) }); w.journal = j.slice(-200); save(d)
  } else if (op === 'delete') { w.journal = j.filter((n) => !(n.id === arg && n.author === u.id)); save(d) }
  const name = (id: string) => Object.values(d.users).find((x) => x.id === id)?.display ?? 'Friend'
  return [...(w.journal ?? [])].reverse().slice(0, 100).map((n) => ({ id: n.id, body: n.body, at: n.at, mine: n.author === u.id, by: name(n.author) }))
}
