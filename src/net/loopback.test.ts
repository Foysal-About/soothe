import { afterEach, expect, test, vi } from 'vitest'
import { LoopNet } from './loopback'
import type { Member, ServerMsg } from './state'

vi.stubGlobal('window', globalThis)
vi.stubGlobal('addEventListener', () => {}); vi.stubGlobal('removeEventListener', () => {})
const member = (id: string, role: 'bf' | 'gf'): Member => ({ userId: id, display: id, role, appearance: null, status: 'offline', state: null })
const nets: LoopNet[] = []
afterEach(() => { nets.splice(0).forEach((n) => n.close()) })

test('two tabs say hello once each, not forever', async () => {
  const got: ServerMsg[] = []
  const a = new LoopNet(member('a', 'bf'), 'C'); a.onMsg = (m) => got.push(m); nets.push(a)
  await new Promise((r) => setTimeout(r, 20))
  const b = new LoopNet(member('b', 'gf'), 'C'); nets.push(b)
  await new Promise((r) => setTimeout(r, 300))
  expect(got.filter((m) => m.t === 'partner')).toHaveLength(1)
  expect(got.some((m) => m.t === 'presence' && m.status === 'online')).toBe(true)
})

test('events from the other tab pass the same whitelist as the real channel', async () => {
  const got: ServerMsg[] = []
  const a = new LoopNet(member('a', 'bf'), 'C'); a.onMsg = (m) => got.push(m); nets.push(a)
  const b = new LoopNet(member('b', 'gf'), 'C'); nets.push(b)
  b.send({ t: 'e', n: 'explode' }); b.send({ t: 'e', n: 'heart' })
  await new Promise((r) => setTimeout(r, 100))
  expect(got.filter((m) => m.t === 'e').map((m) => m.t === 'e' && m.n)).toEqual(['heart'])
})
