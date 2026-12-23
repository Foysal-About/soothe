import { describe, expect, it } from 'vitest'
import { Governor, LADDER } from './quality'

/** run the governor at a steady frame rate for `secs`, from time `t0` (ms); returns the end time */
function run(g: Governor, fps: number, secs: number, t0: number) {
  let t = t0
  for (let i = 0; i < secs * fps; i++) { t += 1000 / fps; g.frame(t) }
  return t
}

describe('Governor', () => {
  it('steps down when slow, one step at a time, and never past the last step', () => {
    const g = new Governor(); g.start = 2; g.reset(0)
    run(g, 20, 10, 0)
    expect(g.lvl).toBe(3) // one step per 4 s cooldown plus a 3 s window
    run(g, 20, 120, 10000)
    expect(g.lvl).toBe(LADDER.length - 1)
  })
  it('leaves a 30 fps cap (Low Power Mode) and a steady 60 alone', () => {
    const g = new Governor(); g.start = 2; g.reset(0)
    run(g, 30, 60, 0); expect(g.lvl).toBe(2)
    run(g, 60, 60, 60000); expect(g.lvl).toBe(2) // already at its start: never climbs above it
  })
  it('climbs back after a long smooth stretch, but not to a step it just had to leave', () => {
    const g = new Governor(); g.start = 0; g.reset(0)
    let t = run(g, 20, 8, 0); expect(g.lvl).toBe(1)
    t = run(g, 60, 40, t); expect(g.lvl).toBe(0) // smooth again: back up
    t = run(g, 20, 8, t); expect(g.lvl).toBe(1) // struggled at 0 right after climbing: 0 is banned now
    run(g, 60, 120, t); expect(g.lvl).toBe(1)
  })
  it('does not turn shadows back on', () => {
    const off = LADDER.findIndex((s) => !s.sm)
    const g = new Governor(); g.start = off - 1; g.reset(0)
    const t = run(g, 20, 8, 0); expect(LADDER[g.lvl].sm).toBe(0)
    run(g, 60, 120, t); expect(g.lvl).toBe(off)
  })
  it('ignores hitches and paused time', () => {
    const g = new Governor(); g.start = 2; g.reset(0)
    let t = 0
    for (let i = 0; i < 40; i++) { t += 500; g.frame(t) } // 2 fps of hitches, all over 0.25 s
    for (let i = 0; i < 400; i++) { t += 50; g.frame(t, false) } // a slow but hidden stretch
    expect(g.lvl).toBe(2)
  })
})
