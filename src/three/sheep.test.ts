import { expect, test } from 'vitest'
import { Flock } from './sheep'

test('the flock is the same on both screens for the same wall-clock time (no network)', () => {
  const a = new Flock(), b = new Flock(), pos = (f: Flock) => f.group.children.map((c) => [c.position.x.toFixed(4), c.position.z.toFixed(4)].join())
  // different frame rates, same wall time
  for (let t = 0; t <= 5; t += 1 / 60) a.update(1_700_000_000 + t, 1 / 60, [])
  for (let t = 0; t <= 5; t += 1 / 20) b.update(1_700_000_000 + t, 1 / 20, [])
  expect(pos(a)).toEqual(pos(b))
})
