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
  expect(w.code).toMatch(/^SOOTHE-[A-Z0-9]{4}$/)
  await localApi('world/role', { role: 'bf', appearance: null })
  expect(local.getItem('soothe-dummy-db')).not.toContain('secret1') // only a salted hash is stored

  tab()
  await expect(localApi('login', { name: 'alex', password: 'wrong!!' })).rejects.toThrow(/don't match/)
  await localApi('register', { name: 'bea', password: 'secret2' })
  const j = await localApi('world/join', { code: w.code.toLowerCase() })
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
