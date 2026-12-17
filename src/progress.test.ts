import { describe, expect, it } from 'vitest'
import { BADGES, cleanProgress } from './progress'

describe('progress clean', () => {
  it('survives junk', () => { const p = cleanProgress({ found: [1, 1, 'x', 999], plants: [{ x: 'a', kind: 99 }], notes: [{ text: 5 }], fish: 3 }); expect(p.found).toEqual([1]); expect(p.plants[0].kind).toBe(4); expect(p.notes[0].text).toBe('5') })
  it('badges unlock from data', () => { const p = cleanProgress({ fish: { a: 1 }, notes: [{ t: 1, text: 'hi' }] }); expect(BADGES.filter((b) => b.done(p)).map((b) => b.id)).toEqual(['first-fish', 'note']) })
})
