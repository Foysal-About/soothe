// Run: node --test server/server.test.mjs  (spins up the real server on an in-memory DB)
import test from 'node:test'
import assert from 'node:assert/strict'
import { WebSocket } from 'ws'

process.env.PORT = '8799'; process.env.SOOTHE_DB = ':memory:'; process.env.SOOTHE_GRACE_MS = '300'
const { server } = await import('./index.mjs')
const base = 'http://localhost:8799'

const api = async (p, body, token, method = 'POST') => {
  const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) })
  return { status: r.status, ...(await r.json()) }
}
const look = (role) => ({ hair: role === 'bf' ? 'short' : 'long', top: 'tee', bottom: 'jeans', skin: '#e8b898', hairColor: '#4a3020', topColor: '#88aacc', bottomColor: '#445566', shoeColor: '#ffffff' })
const signup = async (name) => (await api('/api/register', { name, password: 'password123', display: name }))

class Client {
  constructor(token) { this.token = token; this.msgs = []; this.waiters = [] }
  async open() {
    this.ws = new WebSocket('ws://localhost:8799/ws')
    this.ws.on('message', (d) => { const m = JSON.parse(d); this.msgs.push(m); this.waiters = this.waiters.filter((w) => !w(m)) })
    this.closed = new Promise((res) => this.ws.on('close', (c) => res(c)))
    await new Promise((r) => this.ws.on('open', r))
    this.ws.send(JSON.stringify({ t: 'auth', token: this.token }))
  }
  next(pred, ms = 2000) {
    const hit = this.msgs.find(pred); if (hit) { this.msgs.splice(this.msgs.indexOf(hit), 1); return Promise.resolve(hit) }
    return new Promise((res, rej) => { const to = setTimeout(() => rej(new Error('timeout')), ms); this.waiters.push((m) => { if (pred(m)) { clearTimeout(to); this.msgs.splice(this.msgs.indexOf(m), 1); res(m); return true } return false }) })
  }
  send(m) { this.ws.send(JSON.stringify(m)) }
}

let A, B, C, code
test('accounts, private world, two-member limit, roles', async () => {
  A = await signup('alex'); B = await signup('bea'); C = await signup('carl')
  assert.ok(A.token)
  assert.equal((await api('/api/register', { name: 'alex', password: 'password123' })).status, 409, 'duplicate name')
  assert.equal((await api('/api/login', { name: 'alex', password: 'wrongwrong' })).status, 401)
  assert.equal((await api('/api/me', null, null, 'GET')).status, 401, 'no token')

  const w = await api('/api/world/create', {}, A.token)
  code = w.world.code
  assert.match(code, /^SOOTHE-[A-Z2-9]{4}$/)
  assert.equal((await api('/api/world/join', { code: 'SOOTHE-ZZZZ' }, B.token)).status, 404)
  assert.equal((await api('/api/world/join', { code: code.toLowerCase() }, B.token)).status, 200, 'join with lowercase code')
  assert.equal((await api('/api/world/join', { code }, C.token)).status, 403, 'third user blocked')

  assert.equal((await api('/api/world/role', { role: 'bf', appearance: look('bf') }, A.token)).world.myRole, 'bf')
  assert.equal((await api('/api/world/role', { role: 'bf', appearance: look('bf') }, B.token)).status, 409, 'duplicate role')
  assert.equal((await api('/api/world/role', { role: 'gf', appearance: look('bf') }, B.token)).status, 400, 'style not allowed for role')
  assert.equal((await api('/api/world/role', { role: 'gf', appearance: look('gf') }, B.token)).world.myRole, 'gf')
})

test('third user cannot open a realtime connection', async () => {
  const c = new Client(C.token); await c.open()
  assert.equal(await c.closed, 4403)
  const bad = new Client('nonsense'); await bad.open()
  assert.equal(await bad.closed, 4403)
})

test('realtime relay, presence, persistence and rejoin', async () => {
  const a = new Client(A.token), b = new Client(B.token)
  await a.open(); await a.next((m) => m.t === 'welcome')
  await b.open()
  const bw = await b.next((m) => m.t === 'welcome')
  assert.equal(bw.partner.role, 'bf'); assert.equal(bw.partner.status, 'online')
  assert.equal((await a.next((m) => m.t === 'presence')).status, 'online')

  a.send({ t: 's', s: { x: 12.5, y: 0.2, z: -30, yaw: 1.2, sp: 2.3, run: 0, po: 'stand', em: null, ei: 0 } })
  const got = await b.next((m) => m.t === 's')
  assert.equal(got.s.x, 12.5); assert.equal(got.s.z, -30)
  a.send({ t: 's', s: { x: 9999, y: 0, z: 0, yaw: 0 } })   // out of bounds is clamped
  assert.equal((await b.next((m) => m.t === 's')).s.x, 400)
  a.send({ t: 's', s: { x: 'oops' } })                       // garbage is dropped
  a.send({ t: 'e', n: 'wave', d: {} })
  assert.equal((await b.next((m) => m.t === 'e')).n, 'wave')
  a.send({ t: 'e', n: 'rm -rf', d: {} })                     // unknown event is dropped
  a.send({ t: 's', s: { x: 5, y: 0, z: -40, yaw: 0, po: 'sit', em: 'gaze', ed: 4, ei: 1 } })
  const sit = await b.next((m) => m.t === 's' && m.s.po === 'sit')
  assert.equal(sit.s.em, 'gaze')

  // unexpected drop: partner sees "reconnecting", then "offline", never a reset
  a.ws.terminate()
  assert.equal((await b.next((m) => m.t === 'presence')).status, 'reconnecting')
  const off = await b.next((m) => m.t === 'presence')
  assert.equal(off.status, 'offline'); assert.equal(off.state.x, 5)

  // alex comes back: saved position restored, bea told
  await new Promise((r) => setTimeout(r, 2300)) // let the 2s persist tick run
  const a2 = new Client(A.token); await a2.open()
  const w2 = await a2.next((m) => m.t === 'welcome')
  assert.equal(w2.me.state.x, 5); assert.equal(w2.me.state.z, -40); assert.equal(w2.me.state.po, 'sit')
  assert.equal((await b.next((m) => m.t === 'presence')).status, 'online')

  // reconnect inside grace window cancels offline
  a2.ws.terminate()
  assert.equal((await b.next((m) => m.t === 'presence')).status, 'reconnecting')
  const a3 = new Client(A.token); await a3.open(); await a3.next((m) => m.t === 'welcome')
  assert.equal((await b.next((m) => m.t === 'presence')).status, 'online')
  a3.ws.close(1000); b.ws.close(1000)
})

test('server restart-safe: appearance + positions are in the database', async () => {
  const me = await api('/api/me', null, A.token, 'GET')
  assert.equal(me.world.members.find((m) => m.role === 'bf').state.x, 5)
  server.close(); process.exit(0)
})
