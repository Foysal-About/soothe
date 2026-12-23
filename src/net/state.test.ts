import { describe, expect, test } from 'vitest'
import { cleanEvent, cleanState } from './state'

const ok = { x: 1, y: 2, z: 3, yaw: 0.5, sp: 1.2, run: 0, po: 'sit', em: 'wave', ed: 2.6, ei: 7, br: 1, sg: 2, sa: 0.3, sv: 1, bt: 1, bp: 40, bv: 0.5, bd: -1 }

describe('cleanState (trust boundary for everything the partner sends)', () => {
  test('keeps a valid state as it is (Paapie fields default to "no update")', () => expect(cleanState(ok)).toEqual({ ...ok, pt: 0, px: 0, pz: 0, py: 0, pa: 0, pf: 0, fl: 0, bl: 0, ct: 0 }))
  test('passes Paapie fields through, clamped', () => expect(cleanState({ ...ok, pt: 1, px: 9999, pz: -3, py: 1, pa: 12, pf: 1 })).toMatchObject({ pt: 1, px: 400, pz: -3, py: 1, pa: 12, pf: 1 }))
  test('keeps a known character id and drops anything else', () => {
    expect(cleanState({ ...ok, cid: 'cg' })).toMatchObject({ cid: 'cg' })
    for (const bad of ['evil', 7, null, { a: 1 }]) expect(cleanState({ ...ok, cid: bad })).not.toHaveProperty('cid')
  })
  test('passes the shared sky through, clamped', () => expect(cleanState({ ...ok, sn: 4, sk: 99, wx: -2, cy: 1 })).toMatchObject({ sn: 4, sk: 7, wx: 0, cy: 1 }))
  test('passes the ghost through, clamped', () => expect(cleanState({ ...ok, gs: 9, gx: 1e4, gz: 3, gt: 5 })).toMatchObject({ gs: 7, gx: 460, gz: 3, gt: 0 }))
  test('passes a Nightfall run through, clamped', () => expect(cleanState({ ...ok, hs: 12, hd: 9, hm: -1, hi: 3, hp: 99, he: 2 })).toMatchObject({ hs: 12, hd: 2, hm: 0, hi: 3, hp: 63, he: 2 }))
  test('accepts the dance emote', () => expect(cleanState({ ...ok, em: 'dance' })).toMatchObject({ em: 'dance' }))
  test('rejects non-objects and missing or non-finite positions', () => {
    for (const bad of [null, undefined, 3, 'x', [], { ...ok, x: NaN }, { ...ok, z: Infinity }, { ...ok, yaw: '1' }, { y: 0, z: 0, yaw: 0 }]) expect(cleanState(bad)).toBeNull()
  })
  test('clamps every number into its range', () => {
    const s = cleanState({ ...ok, x: 1e6, y: -1e6, sp: 99, run: 5, sa: 9, sv: -99, bp: 1e9, bv: 9, ei: -5 })!
    expect(s).toMatchObject({ x: 400, y: -50, sp: 40, run: 1, sa: 1, sv: -8, bp: 500, bv: 3, ei: 0 })
  })
  test('whitelists posture, emote and seat slots', () => {
    const s = cleanState({ ...ok, po: 'fly', em: '<script>', sg: 3, bt: 'x', bd: 7, br: 0 })!
    expect(s).toMatchObject({ po: 'stand', em: null, ed: 0, sg: 0, bt: 0, bd: 1, br: 0 })
  })
  test('the car: seat and pose are clamped, and the pose only appears when sent', () => {
    expect(cleanState({ ...ok, ct: 2 })).toMatchObject({ ct: 2 })
    expect(cleanState({ ...ok, ct: 9 })).toMatchObject({ ct: 0 })
    expect(Object.keys(cleanState({ ...ok, ct: 1 })!)).not.toContain('cx')
    expect(cleanState({ ...ok, cx: 9e9, cz: -3, cw: 1, cv: 99, cs: 4, cb: 1 })).toMatchObject({ cx: 460, cz: -3, cw: 1, cv: 40, cs: 1, cb: 1 })
  })
  test('drops unknown fields', () => expect(Object.keys(cleanState({ ...ok, evil: 1 })!)).not.toContain('evil'))
})

describe('cleanEvent', () => {
  test('accepts whitelisted events and clamps the spot', () => {
    expect(cleanEvent({ n: 'hug', d: { x: 9999, z: 2 } })).toEqual({ t: 'e', n: 'hug', d: { x: 400, z: 2 } })
    expect(cleanEvent({ n: 'heart' })).toEqual({ t: 'e', n: 'heart', d: { x: undefined, z: undefined } })
  })
  test('rejects anything else', () => {
    for (const bad of [null, {}, { n: 'explode' }, { n: 3 }, 'wave']) expect(cleanEvent(bad)).toBeNull()
  })
})

test('the drag flag is 0/1 and only rides with the adventure fields', () => {
  const base = { x: 0, y: 0, z: 0, yaw: 0 }
  expect(cleanState({ ...base, ac: 0, dg: 'yes' })?.dg).toBe(1)
  expect(cleanState({ ...base, ac: 0 })?.dg).toBeUndefined()
  expect(cleanState({ ...base, dg: 1 })?.dg).toBeUndefined()
})

test('tandem fields are clamped and optional', () => {
  const base = { x: 0, y: 0, z: 0, yaw: 0 }
  const s = cleanState({ ...base, yt: 2, yx: 9999, yz: 1, yv: 50 })!
  expect([s.yt, s.yx, s.yv]).toEqual([2, 460, 10])
  expect(cleanState({ ...base, yt: 3 })?.yt).toBeUndefined()
})

test('the destination is a small whole number and optional', () => {
  const base = { x: 1, y: 0, z: 2, yaw: 0, po: 'stand' }
  expect(cleanState({ ...base, rg: 3 })?.rg).toBe(3)
  expect(cleanState({ ...base, rg: 99.7 })?.rg).toBe(15)
  expect(cleanState({ ...base, rg: -2 })?.rg).toBe(0)
  expect(cleanState(base)?.rg).toBeUndefined()
  expect(cleanEvent({ t: 'e', n: 'ruse', d: { x: 4, z: 2 } })?.n).toBe('ruse')
})

describe('vehicle fields', () => {
  test('seat and pose survive, clamped', () => {
    const s = cleanState({ ...ok, vk: 1, vs: 2, vq: 1, vx: 999, vy: 500, vz: -12, vw: 0.5, vv: 99, vp: 3, vr: -3, va: 1 })!
    expect(s.vk).toBe(1); expect(s.vs).toBe(2); expect(s.vx).toBe(460); expect(s.vy).toBe(200); expect(s.vv).toBe(40); expect(s.vp).toBe(1.5); expect(s.vr).toBe(-1.5)
  })
  test('junk is dropped', () => { const s = cleanState({ ...ok, vk: 'x', vq: 2 })!; expect(s.vk).toBeUndefined(); expect(s.vq).toBeUndefined() })
  test('new events pass', () => expect(cleanEvent({ n: 'rotor', d: { x: 1 } })?.n).toBe('rotor'))
})

test('the sender clock is optional, whole and clamped', () => {
  const base = { x: 0, y: 0, z: 0, yaw: 0 }
  expect(cleanState(base)).not.toHaveProperty('tm')
  expect(cleanState({ ...base, tm: 1234.7 })?.tm).toBe(1234)
  expect(cleanState({ ...base, tm: 9e9 })?.tm).toBe(1e7)
  expect(cleanState({ ...base, tm: 'now' })).not.toHaveProperty('tm')
})
