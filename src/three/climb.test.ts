import { expect, test } from 'vitest'
import { BIT, climbTasks, mergeClimb } from './climb'
import { cleanState } from '../net/state'

test('climb progress: the same climb adds up, a newer climb replaces an older one', () => {
  expect(mergeClimb({ kb: 0b0011, ke: 1 }, { kb: 0b0101, ke: 1 })).toEqual({ kb: 0b0111, ke: 1 })
  expect(mergeClimb({ kb: 0b1111, ke: 1 }, { kb: 0b0001, ke: 2 })).toEqual({ kb: 0b0001, ke: 2 }) // partner began a new climb
  expect(mergeClimb({ kb: 0b0001, ke: 2 }, { kb: 0b1111, ke: 1 })).toEqual({ kb: 0b0001, ke: 2 }) // their old save changes nothing
})

test('the journal counts lanterns and flowers', () => {
  const kb = 1 << BIT.gate | 1 << BIT.lantern | 1 << (BIT.lantern + 2) | 1 << BIT.flower
  const t = climbTasks(kb)
  expect(t.map((x) => x.done)).toEqual([true, false, false, false, false, false])
  expect(t[2].label).toContain('2/3'); expect(t[4].label).toContain('1/5')
})

test('progress crosses the wire clamped, and is absent (not zero) from older builds', () => {
  const base = { x: 0, y: 0, z: 0, yaw: 0 }
  expect(cleanState({ ...base, kb: 99999, ke: -5 })).toMatchObject({ kb: 4095, ke: 0 })
  expect(cleanState(base)!.kb).toBeUndefined()
})
