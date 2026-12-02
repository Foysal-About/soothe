// Soothe couples server: accounts, private worlds, realtime relay, persistence.
// Node 24, built-in SQLite, one dependency (ws). All membership/role checks live here.
import http from 'node:http'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { WebSocketServer } from 'ws'
import { ROLES, cleanAppearance, cleanEvent, cleanState } from './rules.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.PORT || 8787)
const DB_FILE = process.env.SOOTHE_DB || path.join(here, 'data', 'soothe.db')
const DIST = path.join(here, '..', 'dist')
const GRACE_MS = Number(process.env.SOOTHE_GRACE_MS || 12000)

if (DB_FILE !== ':memory:') fs.mkdirSync(path.dirname(DB_FILE), { recursive: true })
const db = new DatabaseSync(DB_FILE)
db.exec(`
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, display TEXT NOT NULL,
  salt TEXT NOT NULL, hash TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS worlds (
  id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, created_by INTEGER NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS members (
  world_id INTEGER NOT NULL REFERENCES worlds(id), user_id INTEGER NOT NULL UNIQUE REFERENCES users(id),
  role TEXT CHECK (role IN ('bf','gf')), appearance TEXT, last_state TEXT, last_seen INTEGER,
  UNIQUE (world_id, role));
`)

/* ---------------- helpers ---------------- */
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex')
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 64).toString('hex')
const fail = (status, error) => Object.assign(new Error(error), { status })
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const newCode = () => 'SOOTHE-' + Array.from(crypto.randomBytes(4), (b) => ALPHABET[b % ALPHABET.length]).join('')

const hits = new Map()
function limit(key, max, ms) {
  const now = Date.now(), a = (hits.get(key) || []).filter((t) => now - t < ms)
  a.push(now); hits.set(key, a)
  if (a.length > max) throw fail(429, 'Too many tries. Please wait a moment.')
}
setInterval(() => { const now = Date.now(); for (const [k, a] of hits) if (!a.some((t) => now - t < 600000)) hits.delete(k) }, 60000).unref()

const q = {
  userByName: db.prepare('SELECT * FROM users WHERE name = ?'),
  addUser: db.prepare('INSERT INTO users (name, display, salt, hash, created) VALUES (?,?,?,?,?)'),
  addSession: db.prepare('INSERT INTO sessions (token_hash, user_id, created) VALUES (?,?,?)'),
  sessionUser: db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?'),
  delSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
  member: db.prepare('SELECT * FROM members WHERE user_id = ?'),
  worldByCode: db.prepare('SELECT * FROM worlds WHERE code = ?'),
  worldById: db.prepare('SELECT * FROM worlds WHERE id = ?'),
  addWorld: db.prepare('INSERT INTO worlds (code, created_by, created) VALUES (?,?,?)'),
  addMember: db.prepare('INSERT INTO members (world_id, user_id) VALUES (?,?)'),
  members: db.prepare('SELECT m.*, u.display FROM members m JOIN users u ON u.id = m.user_id WHERE m.world_id = ?'),
  setRole: db.prepare('UPDATE members SET role = ?, appearance = ? WHERE user_id = ? AND role IS NULL'),
  setAppearance: db.prepare('UPDATE members SET appearance = ? WHERE user_id = ?'),
  setDisplay: db.prepare('UPDATE users SET display = ? WHERE id = ?'),
  saveState: db.prepare('UPDATE members SET last_state = ?, last_seen = ? WHERE user_id = ?'),
  delMember: db.prepare('DELETE FROM members WHERE user_id = ?'),
  delWorld: db.prepare('DELETE FROM worlds WHERE id = ?'),
}
const tx = (fn) => { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r } catch (e) { db.exec('ROLLBACK'); throw e } }
const json = (s) => (s ? JSON.parse(s) : null)

/* ---------------- live presence ---------------- */
// worldId -> userId -> { ws, status: 'online'|'reconnecting'|'offline', timer, state, dirty, savedAt }
const live = new Map()
const slot = (wid, uid) => { let w = live.get(wid); if (!w) live.set(wid, (w = new Map())); let s = w.get(uid); if (!s) w.set(uid, (s = { ws: null, status: 'offline', timer: null, state: null, dirty: false })); return s }
const send = (ws, m) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)) }
const partnerOf = (wid, uid) => q.members.all(wid).find((m) => m.user_id !== uid)

function persist(wid, uid) {
  const s = slot(wid, uid)
  if (s.state && s.dirty) { q.saveState.run(JSON.stringify(s.state), Date.now(), uid); s.dirty = false }
}
function setStatus(wid, uid, status) {
  const s = slot(wid, uid); s.status = status
  const p = partnerOf(wid, uid)
  if (p) send(slot(wid, p.user_id).ws, { t: 'presence', status, state: s.state })
}
setInterval(() => { for (const [wid, w] of live) for (const uid of w.keys()) persist(wid, uid) }, 2000).unref()

function view(m) {
  const s = slot(m.world_id, m.user_id)
  return { userId: m.user_id, display: m.display, role: m.role, appearance: json(m.appearance), status: s.status, state: s.state ?? json(m.last_state) }
}

/* ---------------- REST ---------------- */
function me(user) {
  const m = q.member.get(user.id)
  const out = { user: { id: user.id, name: user.name, display: user.display }, world: null }
  if (m) {
    const w = q.worldById.get(m.world_id)
    out.world = { code: w.code, members: q.members.all(w.id).map(view), myRole: m.role }
  }
  return out
}

const routes = {
  'POST /api/register'({ body, ip }) {
    limit('reg' + ip, 10, 600000)
    const name = String(body.name ?? '').trim(), display = String(body.display ?? name).trim().slice(0, 24)
    if (!/^[a-zA-Z0-9_.-]{3,24}$/.test(name)) throw fail(400, 'Pick a name with 3–24 letters, numbers, dots or dashes.')
    if (String(body.password ?? '').length < 8) throw fail(400, 'Please use a password with at least 8 characters.')
    if (q.userByName.get(name)) throw fail(409, 'That name is already taken.')
    const salt = crypto.randomBytes(16).toString('hex')
    const r = q.addUser.run(name, display || name, salt, hashPw(body.password, salt), Date.now())
    return session(Number(r.lastInsertRowid))
  },
  'POST /api/login'({ body, ip }) {
    limit('login' + ip, 15, 600000)
    const u = q.userByName.get(String(body.name ?? '').trim())
    const ok = u && crypto.timingSafeEqual(Buffer.from(hashPw(String(body.password ?? ''), u.salt), 'hex'), Buffer.from(u.hash, 'hex'))
    if (!ok) throw fail(401, "That name and password don't match.")
    return session(u.id)
  },
  'POST /api/logout'({ token }) { if (token) q.delSession.run(sha(token)); return { ok: true } },
  'GET /api/me'({ user }) { return me(user) },
  'POST /api/profile'({ user, body }) {
    const display = String(body.display ?? '').trim().slice(0, 24)
    if (display) q.setDisplay.run(display, user.id)
    return me(q.userByName.get(user.name))
  },
  'POST /api/world/create'({ user }) {
    tx(() => {
      if (q.member.get(user.id)) throw fail(409, 'You are already part of a world.')
      for (let i = 0; i < 8; i++) {
        const code = newCode()
        if (q.worldByCode.get(code)) continue
        const w = q.addWorld.run(code, user.id, Date.now())
        q.addMember.run(Number(w.lastInsertRowid), user.id)
        return
      }
      throw fail(500, 'Could not make a code. Please try again.')
    })
    return me(user)
  },
  'POST /api/world/join'({ user, body, ip }) {
    limit('join' + user.id, 8, 600000); limit('joinip' + ip, 30, 600000)
    let code = String(body.code ?? '').trim().toUpperCase().replace(/\s+/g, '')
    if (!code.startsWith('SOOTHE-')) code = 'SOOTHE-' + code
    tx(() => {
      if (q.member.get(user.id)) throw fail(409, 'You are already part of a world.')
      const w = q.worldByCode.get(code)
      if (!w) throw fail(404, "We couldn't find a world with that code.")
      if (q.members.all(w.id).length >= 2) throw fail(403, 'This world already has two people in it.')
      q.addMember.run(w.id, user.id)
    })
    return me(user)
  },
  'POST /api/world/role'({ user, body }) {
    const m = q.member.get(user.id)
    if (!m) throw fail(409, 'Create or join a world first.')
    if (m.role) throw fail(409, 'Your role is already chosen.')
    const role = body.role
    if (!ROLES.includes(role)) throw fail(400, 'Choose boyfriend or girlfriend.')
    const look = cleanAppearance(role, body.appearance)
    if (!look) throw fail(400, 'That look is not available.')
    if (q.members.all(m.world_id).some((x) => x.role === role)) throw fail(409, 'That role is already taken in this world.')
    try { if (!q.setRole.run(role, JSON.stringify(look), user.id).changes) throw fail(409, 'Your role is already chosen.') } catch (e) {
      if (e.status) throw e
      throw fail(409, 'That role is already taken in this world.')
    }
    pushPartnerUpdate(m.world_id, user.id)
    return me(user)
  },
  'POST /api/world/appearance'({ user, body }) {
    const m = q.member.get(user.id)
    if (!m?.role) throw fail(409, 'Choose your role first.')
    const look = cleanAppearance(m.role, body.appearance)
    if (!look) throw fail(400, 'That look is not available.')
    q.setAppearance.run(JSON.stringify(look), user.id)
    pushPartnerUpdate(m.world_id, user.id)
    return me(user)
  },
  'POST /api/world/leave'({ user }) {
    const m = q.member.get(user.id)
    if (!m) return me(user)
    if (m.role) throw fail(409, 'You can only leave before choosing a role.')
    tx(() => { q.delMember.run(user.id); if (!q.members.all(m.world_id).length) q.delWorld.run(m.world_id) })
    return me(user)
  },
}

function pushPartnerUpdate(wid, uid) {
  const m = q.members.all(wid).find((x) => x.user_id === uid), p = partnerOf(wid, uid)
  if (m && p) send(slot(wid, p.user_id).ws, { t: 'partner', partner: view(m) })
}
function session(userId) {
  const token = crypto.randomBytes(32).toString('base64url')
  q.addSession.run(sha(token), userId, Date.now())
  return { token, ...me(db.prepare('SELECT * FROM users WHERE id = ?').get(userId)) }
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' }
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  const ip = req.socket.remoteAddress ?? ''
  try {
    if (url.pathname.startsWith('/api/')) {
      const handler = routes[`${req.method} ${url.pathname}`]
      if (!handler) throw fail(404, 'Not found')
      let raw = ''
      for await (const c of req) { raw += c; if (raw.length > 20000) throw fail(413, 'Too large') }
      let body = {}
      try { body = raw ? JSON.parse(raw) : {} } catch { throw fail(400, 'Bad request') }
      const token = (req.headers.authorization ?? '').replace(/^Bearer /, '')
      const user = token ? q.sessionUser.get(sha(token)) : null
      if (!user && !['POST /api/register', 'POST /api/login', 'POST /api/logout'].includes(`${req.method} ${url.pathname}`)) throw fail(401, 'Please sign in.')
      const out = handler({ body, user, token, ip })
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(out))
      return
    }
    // static (production build)
    let file = path.join(DIST, path.normalize(url.pathname).replace(/^(\.\.[/\\])+/, ''))
    if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html')
    if (!fs.existsSync(file)) { res.writeHead(404).end('Run npm run build first.'); return }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' }).end(fs.readFileSync(file))
  } catch (e) {
    if (!e.status) console.error(e)
    res.writeHead(e.status ?? 500, { 'content-type': 'application/json' }).end(JSON.stringify({ error: e.status ? e.message : 'Something went wrong.' }))
  }
})

/* ---------------- realtime ---------------- */
const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 })
server.on('upgrade', (req, sock, head) => {
  if (new URL(req.url, 'http://x').pathname !== '/ws') return sock.destroy()
  wss.handleUpgrade(req, sock, head, (ws) => wss.emit('connection', ws))
})

wss.on('connection', (ws) => {
  let ctx = null
  let n = 0, win = Date.now()
  const authTimer = setTimeout(() => !ctx && ws.close(4401, 'auth timeout'), 5000)
  ws.isAlive = true
  ws.on('pong', () => { ws.isAlive = true })

  ws.on('message', (raw) => {
    if (Date.now() - win > 1000) { win = Date.now(); n = 0 }
    if (++n > 40) return // flood guard: ~40 msgs/s
    let m; try { m = JSON.parse(raw) } catch { return }
    if (!ctx) {
      if (m.t !== 'auth') return
      const user = typeof m.token === 'string' ? q.sessionUser.get(sha(m.token)) : null
      const mem = user && q.member.get(user.id)
      if (!user || !mem || !mem.role) return ws.close(4403, 'not allowed')
      clearTimeout(authTimer)
      ctx = { uid: user.id, wid: mem.world_id }
      const s = slot(ctx.wid, ctx.uid)
      if (s.ws && s.ws !== ws) { send(s.ws, { t: 'kicked' }); s.ws.close(4001, 'replaced') }
      clearTimeout(s.timer); s.ws = ws
      if (!s.state) s.state = json(mem.last_state)
      const mine = q.members.all(ctx.wid).find((x) => x.user_id === ctx.uid)
      const p = partnerOf(ctx.wid, ctx.uid)
      send(ws, { t: 'welcome', me: view(mine), partner: p ? view(p) : null, code: q.worldById.get(ctx.wid).code })
      setStatus(ctx.wid, ctx.uid, 'online')
      return
    }
    const s = slot(ctx.wid, ctx.uid)
    if (m.t === 'p') return send(ws, { t: 'q', c: m.c })
    if (m.t === 's') {
      const st = cleanState(m.s); if (!st) return
      s.state = st; s.dirty = true
      const p = partnerOf(ctx.wid, ctx.uid)
      if (p) send(slot(ctx.wid, p.user_id).ws, { t: 's', s: st })
    } else if (m.t === 'e') {
      const ev = cleanEvent(m); if (!ev) return
      const p = partnerOf(ctx.wid, ctx.uid)
      if (p) send(slot(ctx.wid, p.user_id).ws, { t: 'e', ...ev })
    }
  })

  ws.on('close', (code) => {
    clearTimeout(authTimer)
    if (!ctx) return
    const s = slot(ctx.wid, ctx.uid)
    if (s.ws !== ws) return // already replaced by a newer connection
    s.ws = null; persist(ctx.wid, ctx.uid)
    if (code === 1000 || code === 1001) return setStatus(ctx.wid, ctx.uid, 'offline')
    setStatus(ctx.wid, ctx.uid, 'reconnecting') // unexpected drop: keep the character, give them time to return
    s.timer = setTimeout(() => setStatus(ctx.wid, ctx.uid, 'offline'), GRACE_MS)
  })
})
setInterval(() => { for (const ws of wss.clients) { if (!ws.isAlive) { ws.terminate(); continue } ws.isAlive = false; ws.ping() } }, 10000).unref()

server.listen(PORT, () => console.log(`soothe server on http://localhost:${PORT}`))
export { server, db }
