// Runs the real migration inside an in-memory Postgres (PGlite) with a stubbed Supabase auth/realtime layer.
// Run: node --test supabase/sql.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'

const db = new PGlite({ extensions: { pgcrypto } })
await db.exec(`
  create schema extensions; create extension pgcrypto schema extensions;
  create role anon nologin; create role authenticated nologin;
  create schema auth; create schema realtime;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, encrypted_password text, raw_user_meta_data jsonb default '{}');
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create table realtime.messages (id serial primary key);
  create function realtime.topic() returns text language sql stable as $$ select current_setting('realtime.topic', true) $$;
  grant usage on schema public, auth, realtime to anon, authenticated;
  alter table realtime.messages enable row level security; grant select, insert on realtime.messages to authenticated;
`)
for (const f of fs.readdirSync(new URL('./migrations/', import.meta.url)).sort()) await db.exec(fs.readFileSync(new URL(`./migrations/${f}`, import.meta.url), 'utf8'))

const user = async (email, display) => (await db.query(`insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`, [email, { display }])).rows[0].id
// call a function as a signed-in user, the way PostgREST does (role + jwt sub)
const as = async (uid, sql, params = [], role = 'authenticated') => {
  await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false)`)
  try { return (await db.query(sql, params)).rows } finally { await db.exec('reset role') }
}
const rpc = async (uid, fn, ...args) => (await as(uid, `select public.${fn}(${args.map((_, i) => `$${i + 1}`).join(',')}) as r`, args))[0].r
const bad = async (p, re) => assert.rejects(p, (e) => re.test(e.message))
const look = (role) => ({ hair: role === 'bf' ? 'short' : 'long', top: 'tee', bottom: 'jeans', skin: '#e8b898', hairColor: '#4a3020', topColor: '#88aacc', bottomColor: '#445566', shoeColor: '#ffffff' })

let A, B, C, code
test('profiles, worlds, two-member limit, roles', async () => {
  A = await user('alex@x.io', 'Alex'); B = await user('bea@x.io', 'Bea'); C = await user('carl@x.io', 'Carl')
  assert.equal((await db.query('select display from public.profiles where id = $1', [A])).rows[0].display, 'Alex', 'trigger made a profile')
  await bad(as(null, 'select public.my_world()'), /sign in/)

  const w = await rpc(A, 'create_world'); code = w.code
  assert.match(code, /^[0-9]{3}$/)
  await bad(rpc(A, 'create_world'), /already part/)
  assert.match((await rpc(B, 'join_world', 'ZZZ')).error, /couldn't open/)
  assert.equal((await rpc(B, 'join_world', ` ${code} `)).members.length, 2, 'spaces are ignored')
  assert.match((await rpc(C, 'join_world', code)).error, /couldn't open/) // third person: same answer as unknown code

  assert.equal((await rpc(A, 'set_role', 'bf', look('bf'))).my_role, 'bf')
  await bad(rpc(B, 'set_role', 'bf', look('bf')), /already taken/)   // duplicate role
  await bad(rpc(B, 'set_role', 'gf', look('bf')), /not available/)   // bf hair on a gf
  await bad(rpc(B, 'set_role', 'gf', { ...look('gf'), skin: 'red' }), /not available/)
  const w2 = await rpc(B, 'set_role', 'gf', look('gf'))
  assert.equal(w2.members.find((m) => m.role === 'bf').display, 'Alex')
  assert.equal((await rpc(B, 'set_role', 'gf', look('gf'))).my_role, 'gf') // picking again is fine
  await bad(rpc(A, 'set_role', 'gf', look('gf')), /already taken/)     // switching onto the partner's role is not
})

test('rate limit on joining', async () => {
  const D = await user('dan@x.io', 'Dan')
  for (let i = 0; i < 6; i++) assert.match((await rpc(D, 'join_world', 'AAA')).error, /couldn't open/)
  assert.match((await rpc(D, 'join_world', 'AAA')).error, /Too many/)
})

test('browser can not touch tables directly', async () => {
  await bad(as(A, 'select * from public.members'), /permission denied/)
  await bad(as(A, `update public.members set role = 'gf' where true`), /permission denied/)
  await bad(as(A, 'select * from public.worlds'), /permission denied/)
  await bad(as(null, 'select public.my_world_id()', [], 'anon'), /permission denied/)
  await bad(as(null, 'select public.my_world()', [], 'anon'), /permission denied/)
  await bad(as(A, 'select public.need_user()'), /permission denied/)
})

test('state is clamped, persisted, and visible to the partner only', async () => {
  await rpc(A, 'save_state', { x: 12.5, y: 0.2, z: -30, yaw: 1.2, po: 'sit' })
  const { at, ...kept } = (await rpc(B, 'my_world')).members.find((m) => m.role === 'bf').last_state
  assert.deepEqual(kept, { x: 12.5, y: 0.2, z: -30, yaw: 1.2, po: 'sit', kb: 0, ke: 0 }); assert.ok(at > 1.7e9, 'saved time')
  await rpc(A, 'save_state', { x: 1, y: 0, z: 2, yaw: 0, po: 'perch', ct: 1, cx: 999, cz: -3.5, cw: 2, yt: 7, bp: 40, bd: -1, ch: 1, fl: 'yes', jc: 1e9, sg: '2; drop' })
  const { at: _t, ...sc } = (await rpc(A, 'my_world')).members.find((m) => m.role === 'bf').last_state
  assert.deepEqual(sc, { x: 1, y: 0, z: 2, yaw: 0, po: 'perch', kb: 0, ke: 0, ct: 1, cx: 460, cz: -3.5, cw: 2, yt: 2, bp: 40, bd: -1, ch: 1, jc: 32767 }, 'scene kept, clamped, junk dropped')
  await rpc(A, 'save_state', { x: 99999, y: 0, z: 0, yaw: 0, po: 'fly' })
  const s = (await rpc(A, 'my_world')).members.find((m) => m.role === 'bf').last_state
  assert.equal(s.x, 400); assert.equal(s.po, 'stand')
  await rpc(A, 'save_state', { x: 'oops' }) // garbage ignored, no error, no change
  assert.equal((await rpc(A, 'my_world')).members.find((m) => m.role === 'bf').last_state.x, 400)
  const C2 = await user('eve@x.io', 'Eve')
  assert.equal(await rpc(C2, 'create_world').then((w) => w.members.length), 1) // a different couple sees none of this
})

test('realtime policy: only your own world topic', async () => {
  const wid = (await rpc(A, 'my_world')).id
  const can = async (uid, topic, op) => {
    await db.exec(`select set_config('realtime.topic', '${topic}', false)`)
    return (await as(uid, `select count(*)::int as n from (select 1 from realtime.messages limit 1) s`)).length >= 0 && op
  }
  void can
  await db.exec(`insert into realtime.messages default values`)
  const read = async (uid, topic) => { await db.exec(`select set_config('realtime.topic', '${topic}', false)`); return (await as(uid, 'select count(*)::int as n from realtime.messages'))[0].n }
  assert.equal(await read(A, `world:${wid}`), 1, 'member A can listen')
  assert.equal(await read(B, `world:${wid}`), 1, 'member B can listen')
  assert.equal(await read(C, `world:${wid}`), 0, 'outsider C cannot')
  assert.equal(await read(A, `world:${crypto.randomUUID()}`), 0, 'other topic denied')
})

test('leaving, and code format', async () => {
  const E = await user('fay@x.io', 'Fay'), w = await rpc(E, 'create_world')
  assert.equal(await rpc(E, 'leave_world'), null)
  assert.equal((await db.query('select count(*)::int n from public.worlds where code = $1', [w.code])).rows[0].n, 0, 'empty world removed')
  await bad(rpc(A, 'leave_world'), /only leave before/) // has a role and a partner
  const F = await user('gus@x.io', 'Gus'); await rpc(F, 'create_world'); await rpc(F, 'set_role', 'bf', look('bf'))
  assert.equal(await rpc(F, 'leave_world'), null, 'alone with a role: may leave to join someone else')
  for (let i = 0; i < 200; i++) assert.match((await db.query('select public.new_world_code() c')).rows[0].c, /^[0-9]{3}$/)
})

test('prom and joy are ordinary players; saved progress is clamped', async () => {
  const P = await user('prom@players.soothe.app', 'Prom'), J = await user('joy@players.soothe.app', 'Joy')
  const w = await rpc(P, 'create_world'); assert.match(w.code, /^[0-9]{3}$/)
  assert.equal((await rpc(J, 'join_world', w.code)).members.length, 2)
  await rpc(P, 'set_role', 'gf', look('gf'))
  await rpc(P, 'save_state', { x: 5, y: 1, z: 6, yaw: 0, po: 'stand', kb: 37, ke: 2 })
  const st = (await rpc(P, 'my_world')).members.find((m) => m.role === 'gf').last_state
  assert.equal(st.x, 5, 'position kept'); assert.equal(st.kb, 37, 'climb kept'); assert.equal(st.ke, 2)
  await rpc(P, 'save_state', { x: 5, y: 1, z: 6, yaw: 0, po: 'stand', kb: '1; drop', ke: -3 })
  const s2 = (await rpc(P, 'my_world')).members.find((m) => m.role === 'gf').last_state
  assert.deepEqual([s2.kb, s2.ke], [0, 0], 'junk progress dropped')
  assert.equal(await rpc(J, 'leave_world'), null, 'no role yet: may leave')
})

test('google profile and usernames', async () => {
  const G = (await db.query(`insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`, ['gina@gmail.com', { full_name: 'Gina Rossi', picture: 'https://lh3.googleusercontent.com/a/x' }])).rows[0].id
  const H = (await db.query(`insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`, ['hugo@gmail.com', { full_name: 'Hugo', picture: 'http://insecure/x.png' }])).rows[0].id
  const p = await rpc(G, 'my_profile')
  assert.equal(p.username, null); assert.equal(p.display, 'Gina Rossi'); assert.match(p.avatar_url, /^https:/)
  assert.equal((await rpc(H, 'my_profile')).avatar_url, null, 'only https pictures')
  assert.match((await rpc(G, 'set_username', 'x')).error, /3 to 20/)
  assert.match((await rpc(G, 'set_username', 'bad name!')).error, /3 to 20/)
  assert.match((await rpc(G, 'set_username', 'Admin')).error, /reserved/)
  assert.equal((await rpc(G, 'set_username', '  Gina_R ')).username, 'gina_r')
  assert.match((await rpc(H, 'set_username', 'GINA_R')).error, /taken/, 'case-insensitive duplicates')
  assert.equal((await rpc(G, 'set_username', 'gina_r')).username, 'gina_r', 'keeping your own name is fine')
  assert.equal((await rpc(G, 'set_username', 'gina2')).display, 'gina2', 'a change renames the display too')
  assert.equal((await rpc(H, 'set_username', 'gina_r')).username, 'gina_r', 'freed names can be taken')
  await bad(as(null, 'select public.set_username($1)', ['abc']), /sign in/)
  await bad(as(null, 'select public.set_username($1)', ['abc'], 'anon'), /permission denied/)
  await bad(as(G, 'update public.profiles set username = $1', ['hack']), /permission denied/)
  // the world is found again through my_world(), never through a username
  const w = await rpc(G, 'create_world'); assert.equal((await rpc(G, 'my_world')).code, w.code)
})

test('shared journal', async () => {
  const X = await user('xia@x.io', 'Xia'), Y = await user('yon@x.io', 'Yon'), Z = await user('zed@x.io', 'Zed')
  assert.match((await rpc(X, 'add_note', 'hello')).error, /Join a world/)
  const w = await rpc(X, 'create_world'); await rpc(Y, 'join_world', w.code)
  assert.match((await rpc(X, 'add_note', '   ')).error, /few words/)
  const a = await rpc(X, 'add_note', 'first\u0007 page ' + 'x'.repeat(400))
  assert.equal(a.length, 1); assert.equal(a[0].body.length, 280, 'clipped'); assert.ok(!a[0].body.includes('\u0007'), 'control characters gone'); assert.equal(a[0].mine, true)
  assert.match((await rpc(X, 'add_note', 'again')).error, /ink/, 'five-second limit')
  const b = await rpc(Y, 'add_note', 'from yon')
  assert.equal(b.length, 2); assert.equal(b[0].by, 'Yon'); assert.equal(b[1].mine, false, 'the partner sees it, not as theirs')
  assert.equal((await rpc(X, 'world_journal')).length, 2, 'both read the same pages')
  assert.deepEqual(await rpc(Z, 'world_journal'), [], 'outsiders see nothing')
  assert.equal((await rpc(X, 'delete_note', b[0].id)).length, 2, "cannot remove the partner's page")
  assert.equal((await rpc(Y, 'delete_note', b[0].id)).length, 1, 'can remove your own')
  await bad(as(X, 'select * from public.journal'), /permission denied/)
  await bad(as(null, 'select public.world_journal()', [], 'anon'), /permission denied/)
})

test('shared farm', async () => {
  const P = await user('pia@x.io', 'Pia'), Q = await user('quin@x.io', 'Quin'), R = await user('rue@x.io', 'Rue')
  assert.match((await rpc(P, 'save_farm', { v: 1, rev: 1 })).error, /Join a world/)
  const w = await rpc(P, 'create_world'); await rpc(Q, 'join_world', w.code)
  assert.equal(await rpc(P, 'world_farm'), null, 'no farm yet')
  assert.match((await rpc(P, 'save_farm', { v: 2, rev: 1 })).error, /Not a farm/)
  assert.match((await rpc(P, 'save_farm', [1, 2])).error, /Not a farm/)
  assert.match((await rpc(P, 'save_farm', { v: 1, rev: 3, junk: 'x'.repeat(70000) })).error, /too big/)
  assert.equal((await rpc(P, 'save_farm', { v: 1, rev: 3, coins: 10 })).rev, 3)
  assert.equal((await rpc(Q, 'world_farm')).coins, 10, 'the partner reads the same farm')
  await db.exec(`update public.worlds set farm_at = now() - interval '1 minute'`)
  assert.equal((await rpc(Q, 'save_farm', { v: 1, rev: 2, coins: 99 })).rev, 3, 'an older copy is not kept')
  assert.equal((await rpc(P, 'world_farm')).coins, 10)
  assert.equal((await rpc(Q, 'save_farm', { v: 1, rev: 4, coins: 20 })).rev, 4)
  assert.match((await rpc(P, 'save_farm', { v: 1, rev: 5 })).error, /moment ago/, 'one save per five seconds')
  assert.equal(await rpc(R, 'world_farm'), null, 'outsiders see nothing')
  await bad(as(null, 'select public.world_farm()', [], 'anon'), /permission denied/)
})
