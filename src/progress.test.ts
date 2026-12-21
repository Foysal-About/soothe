import { describe, expect, it } from 'vitest'
import { BADGES, cleanProgress, getProgress, remember } from './progress'

describe('progress clean', () => {
  it('survives junk', () => { const p = cleanProgress({ found: [1, 1, 'x', 999], plants: [{ x: 'a', kind: 99 }], notes: [{ text: 5 }], fish: 3 }); expect(p.found).toEqual([1]); expect(p.plants[0].kind).toBe(4); expect(p.notes[0].text).toBe('5') })
  it('badges unlock from data', () => { const p = cleanProgress({ fish: { a: 1 }, notes: [{ t: 1, text: 'hi' }] }); expect(BADGES.filter((b) => b.done(p)).map((b) => b.id)).toEqual(['first-fish', 'note']) })
})

describe('remember (shared moments and photo album)', () => {
  it('keeps a moment once per 10 minutes, but every photo', () => {
    const before = getProgress().notes.length
    remember('A hug with Sam.'); remember('A hug with Sam.')
    expect(getProgress().notes.length).toBe(before + 1)
    const img = 'data:image/jpeg;base64,AAAA'
    remember('A photo.', img); remember('A photo.', img)
    expect(getProgress().notes.filter((n) => n.img).length).toBe(2)
  })
  it('caps the thumbnails and drops a bad image on load', () => {
    for (let i = 0; i < 20; i++) remember(`p${i}`, 'data:image/jpeg;base64,AAAA')
    expect(getProgress().notes.filter((n) => n.img).length).toBe(16)
    expect(cleanProgress({ notes: [{ t: 1, text: 'x', img: 'javascript:alert(1)' }] }).notes[0].img).toBeUndefined()
  })
})
