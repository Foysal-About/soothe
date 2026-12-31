import { describe, expect, it } from 'vitest'
import { DIFFS, FACILITIES, genOpts } from './config'
import { CELL, OPEN, WALL, cx, cz, generate, nbOf } from './gen'
import { MazeMap } from './map'
import { Crawler, Stalker, Watcher, type AIWorld, type Creature } from './ai'

const L = generate(genOpts(FACILITIES[1], DIFFS[1], FACILITIES[1].seed))
const fresh = () => { const m = new MazeMap(L); for (let e = 0; e < m.N * 2; e++) { m.unlocked[e] = 1; m.open[e] = 1 } return m }

function world(map: MazeMap, over: Partial<AIWorld> = {}) {
  let s = 7; const rand = () => { s = (s * 16807) % 2147483647; return s / 2147483647 }
  const hits: string[] = []
  const w: AIWorld = {
    map, diff: { ...DIFFS[1], check: 0 }, threat: 0, noises: [], heat: [], lockers: [],
    me: { x: 0, z: 0, vx: 0, vz: 0, crouch: false, hidden: -1, safe: false, light: true, dead: false },
    lit: () => 0, beam: () => 0, seen: () => false, rand,
    hit: (_c, _d, how) => { hits.push(how) }, cue: () => {}, force: (e) => map.setOpen(e, 1), pull: () => {},
    ...over,
  }
  return { w, hits }
}
/** two cells `steps` apart along the stalker's paths, in the first sector */
function apart(map: MazeMap, steps: number) {
  for (let a = 0; a < map.N; a++) { if (L.need[a]) continue; const f = map.flow(a, 'stalker'); for (let b = 0; b < map.N; b++) if (f[b] === steps && !L.need[b]) return [a, b] }
  throw new Error('no pair')
}
const run = (c: Creature, w: AIWorld, secs: number, each?: (t: number) => void) => { for (let t = 0; t < secs; t += 0.05) { each?.(t); c.update(w, 0.05); w.noises.length = 0 } }

describe('Site Umbra map', () => {
  it('sees along open edges and not through walls', () => {
    const m = fresh()
    let wall = -1, open = -1
    for (let c = 0; c < m.N && (wall < 0 || open < 0); c++) { const n = nbOf(L.W, L.H, c, 0); if (n < 0) continue; if (L.edge[c * 2] === WALL && wall < 0) wall = c; if (L.edge[c * 2] === OPEN && open < 0) open = c }
    expect(m.los(cx(L, wall), cz(L, wall), cx(L, wall + 1), cz(L, wall + 1))).toBe(false)
    expect(m.los(cx(L, open), cz(L, open), cx(L, open + 1), cz(L, open + 1))).toBe(true)
  })
  it('pushes the player out of walls', () => {
    const m = fresh(); const c = [...Array(m.N).keys()].find((q) => L.edge[q * 2] === WALL && nbOf(L.W, L.H, q, 0) >= 0)!
    const p = { x: ((c % L.W) + 1) * CELL - 0.05, z: cz(L, c) }; m.collide(p, 0.3, false)
    expect(((c % L.W) + 1) * CELL - p.x).toBeGreaterThanOrEqual(0.3 + 0.11)
  })
  it('lets a shut door block the crawler but not the tall one', () => {
    const m = new MazeMap(L), e = [...L.edge.keys()].find((q) => L.edge[q] === 2)!
    const [a, b] = m.cells(e)
    expect(m.flow(a, 'crawler')[b]).not.toBe(1)
    expect(m.flow(a, 'stalker')[b]).toBe(1)
  })
})

describe('Site Umbra creatures', () => {
  it('the tall one hears a running player, finds them and strikes', () => {
    const m = fresh(), [a, b] = apart(m, 7), { w, hits } = world(m), s = new Stalker()
    s.spawn(w, a, 0); w.me.x = cx(L, b); w.me.z = cz(L, b)
    run(s, w, 60, (t) => { if (hits.length === 0 && Math.floor(t * 20) % 10 === 0) w.noises.push({ x: w.me.x, z: w.me.z, r: 13 }) })
    expect(hits).toContain('claw')
  })
  it('the tall one does not find a player hidden out of its sight', () => {
    const m = fresh(), [a, b] = apart(m, 9), { w, hits } = world(m, { lockers: [{ x: cx(L, b), z: cz(L, b), yaw: 0 }] }), s = new Stalker()
    s.spawn(w, a, 0); w.me.x = cx(L, b); w.me.z = cz(L, b); w.me.hidden = 0
    run(s, w, 40)
    expect(hits).toEqual([])
  })
  it('the porcelain one never moves while watched, and strikes when it is not', () => {
    const m = fresh(), [a, b] = apart(m, 4)
    let watched = true
    const { w, hits } = world(m, { seen: () => watched })
    const wt = new Watcher(); wt.place(m, a); wt.shown = true; wt.set('stalk'); w.me.x = cx(L, b); w.me.z = cz(L, b)
    const x0 = wt.x, z0 = wt.z
    run(wt, w, 5)
    expect([wt.x, wt.z]).toEqual([x0, z0])
    watched = false
    run(wt, w, 12)
    expect(hits).toContain('snap')
  })
  it('the crawler bolts from a beam held on it', () => {
    const m = fresh(), [a, b] = apart(m, 3), { w } = world(m, { beam: () => 0.8 })
    const k = new Crawler(); k.place(m, a); k.shown = true; k.set('hunt'); w.me.x = cx(L, b); w.me.z = cz(L, b)
    run(k, w, 1.5)
    expect(['flee', 'lurk']).toContain(k.state)
  })
})
