import { beforeEach, expect, test, vi } from 'vitest'

// the dummy backend keeps accounts in localStorage and the signed-in player in sessionStorage
const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), clear: () => m.clear() } }
let local: ReturnType<typeof store>
beforeEach(() => { local = store(); vi.stubGlobal('localStorage', local); vi.stubGlobal('sessionStorage', store()) })
const tab = () => vi.stubGlobal('sessionStorage', store()) // a second tab: same localStorage, its own session

test('register, create a world, a partner joins and picks the other role', async () => {
  const { localApi } = await import('./local')
  const a = await localApi('register', { name: 'Alex', password: 'secret1' })
  expect(a.user.display).toBe('alex')
  const w = (await localApi('world/create')).world!
  expect(w.code).toMatch(/^[0-9]{3}$/)
  await localApi('world/role', { role: 'bf', appearance: null })
  expect(local.getItem('soothe-dummy-db')).not.toContain('secret1') // only a salted hash is stored

  tab()
  await expect(localApi('login', { name: 'alex', password: 'wrong!!' })).rejects.toThrow(/don't match/)
  await localApi('register', { name: 'bea', password: 'secret2' })
  const j = await localApi('world/join', { code: ` ${w.code} ` })
  expect(j.world!.members).toHaveLength(2)
  await expect(localApi('world/role', { role: 'bf', appearance: null })).rejects.toThrow(/taken/)
  expect((await localApi('world/role', { role: 'gf', appearance: null })).world!.myRole).toBe('gf')

  tab()
  await localApi('register', { name: 'carl', password: 'secret3' })
  await expect(localApi('world/join', { code: w.code })).rejects.toThrow(/full/)
})

test('rejects bad player IDs and short passwords', async () => {
  const { localApi } = await import('./local')
  await expect(localApi('register', { name: 'a b', password: 'secret1' })).rejects.toThrow(/Player ID/)
  await expect(localApi('register', { name: 'okname', password: '123' })).rejects.toThrow(/6 characters/)
})

test('prom and joy are ordinary player IDs', async () => {
  const { localApi } = await import('./local')
  const p = await localApi('register', { name: 'prom', password: 'secret1' })
  expect(p.world).toBeNull()
  expect((await localApi('world/create')).world!.code).toMatch(/^[0-9]{3}$/)
})

test('a solo player with a character can join a partner room', async () => {
  const { localApi } = await import('./local')
  await localApi('register', { name: 'dana', password: 'secret1' })
  const w = (await localApi('world/create')).world!
  await localApi('world/role', { role: 'gf', appearance: null })
  await expect(localApi('world/join', { code: w.code })).rejects.toThrow(/own room/)

  tab()
  await localApi('register', { name: 'eli', password: 'secret2' })
  await localApi('world/create'); await localApi('world/role', { role: 'gf', appearance: null }) // played alone first
  await localApi('world/leave')
  const j = await localApi('world/join', { code: w.code })
  expect(j.world!.code).toBe(w.code)
  expect(j.world!.myRole).toBeNull() // picks again; gf is taken, so the hub offers bf
  await expect(localApi('world/leave')).resolves.toBeTruthy() // no role yet: may still leave
})

test('shared journal: both partners read the same pages, only your own can be taken out', async () => {
  const { localApi, localJournal } = await import('./local'), { cleanNotes } = await import('./journal')
  await localApi('register', { name: 'cara', password: 'secret1' })
  expect(() => localJournal('add', 'hi')).toThrow(/Join a world/)
  const w = (await localApi('world/create')).world!
  const a = cleanNotes(localJournal('add', 'our first page\u0007'))
  expect(a).toHaveLength(1); expect(a[0].mine).toBe(true); expect(a[0].body).toBe('our first page')
  expect(() => localJournal('add', 'too soon')).toThrow(/ink/)
  tab()
  await localApi('register', { name: 'dev', password: 'secret2' }); await localApi('world/join', { code: w.code })
  const b = cleanNotes(localJournal('list'))
  expect(b).toHaveLength(1); expect(b[0].mine).toBe(false); expect(b[0].by).toBe('cara')
  expect(cleanNotes(localJournal('delete', b[0].id))).toHaveLength(1) // not theirs
  expect(cleanNotes([{ id: 1, body: '' }, { id: 'x', body: 'a' }, { id: 2, body: 'ok', mine: 'yes' }])).toEqual([{ id: 2, body: 'ok', at: 0, mine: false, by: 'Friend' }])
})
