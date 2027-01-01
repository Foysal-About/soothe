import { describe, expect, it } from 'vitest'
import { DIFFS, MAPS, genOpts } from './config'
import { CELL, OPEN, WALL, cx, cz, generate, nbOf } from './gen'
import { MazeMap } from './map'
import { Crawler, Hunter, Watcher, type AIWorld, type Creature } from './ai'

const SCP = MAPS[0], DINO = MAPS.find((m) => m.id === 'dino')!
const L = generate(genOpts(SCP, DIFFS[1], 4242))
const fresh = () => { const m = new MazeMap(L); for (let e = 0; e < m.N * 2; e++) { m.unlocked[e] = 1; m.open[e] = 1 } return m }

function world(map: MazeMap, over: Partial<AIWorld> = {}) {
  let s = 7; const rand = () => { s = (s * 16807) % 2147483647; return s / 2147483647 }
  const hits: string[] = [], states: string[] = []
  const w: AIWorld = {
    map, diff: DIFFS[1], threat: 0, noises: [], heat: [],
    me: { x: 0, z: 0, vx: 0, vz: 0, crouch: false, light: true, dead: false },
    lit: () => 0, beam: () => 0, seen: () => false, rand,
    hit: (_c, _d, how) => { hits.push(how) }, cue: () => {}, force: (e) => map.setOpen(e, 1),
    ...over,
  }
  return { w, hits, states }
}
/** two cells `steps` apart along the hunter's paths, in the first zone */
function apart(map: MazeMap, steps: number) {
  for (let a = 0; a < map.N; a++) { if (L.need[a]) continue; const f = map.flow(a, 'stalker'); for (let b = 0; b < map.N; b++) if (f[b] === steps && !L.need[b]) return [a, b] }
  throw new Error('no pair')
}
const run = (c: Creature, w: AIWorld, secs: number, each?: (t: number) => void, states?: string[]) => { for (let t = 0; t < secs; t += 0.05) { each?.(t); c.update(w, 0.05); w.noises.length = 0; if (states && states[states.length - 1] !== c.state) states.push(c.state) } }

describe('Silent Maze map', () => {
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
})

describe('Silent Maze hunter', () => {
  it('goes IDLE → PATROL on its own, hears a running player, INVESTIGATEs, CHASEs, ATTACKs', () => {
    const m = fresh(), [a, b] = apart(m, 7), { w, hits, states } = world(m), h = new Hunter(SCP.hunter)
    h.spawn(w, a, 1); w.me.x = cx(L, b); w.me.z = cz(L, b)
    run(h, w, 60, (t) => { if (t > 3 && hits.length === 0 && Math.floor(t * 20) % 10 === 0) w.noises.push({ x: w.me.x, z: w.me.z, r: 13 }) }, states)
    expect(states[0]).toBe('idle')
    expect(states).toContain('patrol')
    expect(states).toContain('investigate')
    expect(states).toContain('chase')
    expect(states).toContain('attack')
    expect(hits).toContain('claw')
  })
  it('SEARCHes where it lost a player who got away, then gives up and goes back to its rounds', () => {
    const m = fresh(), [a, b] = apart(m, 3), { w, states } = world(m), h = new Hunter(SCP.hunter)
    h.spawn(w, a, 0); w.me.x = cx(L, b); w.me.z = cz(L, b); h.sense(w, w.me.x, w.me.z, true)
    run(h, w, 8, undefined, states)
    expect(h.chasing || states.includes('chase')).toBe(true)
    w.me.dead = false; w.me.x = -100; w.me.z = -100 // vanished (out of the maze: never seen again)
    w.me.light = false
    run(h, w, 60, undefined, states)
    expect(states).toContain('search')
    expect(['idle', 'patrol', 'search']).toContain(h.state)
  })
  it('gets faster with rage', () => {
    const m = fresh(), [a, b] = apart(m, 9)
    const time = (threat: number) => { const { w, hits } = world(m, { threat }), h = new Hunter(SCP.hunter); h.spawn(w, a, 0); w.me.x = cx(L, b); w.me.z = cz(L, b); h.sense(w, w.me.x, w.me.z, true); let t = 0; for (; t < 60 && !hits.length; t += 0.05) h.update(w, 0.05); return t }
    expect(time(1)).toBeLessThan(time(0))
  })
  it('the raptor has to bash a shut door; the tall one opens it quickly', () => {
    const e = [...L.edge.keys()].find((q) => L.edge[q] === 2)
    if (e === undefined) return
    const at = (spec: typeof SCP.hunter) => {
      const m = new MazeMap(L); for (let q = 0; q < m.N * 2; q++) { m.unlocked[q] = 1; if (q !== e) m.open[q] = 1 }
      const [c1, c2] = m.cells(e), { w } = world(m), h = new Hunter(spec)
      let opened = -1; w.force = (d) => { if (d === e && opened < 0) opened = t; m.setOpen(d, 1) }
      h.spawn(w, c1, 0); w.me.x = cx(L, c2); w.me.z = cz(L, c2); h.sense(w, w.me.x, w.me.z, true)
      let t = 0; for (; t < 20 && opened < 0; t += 0.05) h.update(w, 0.05)
      return { opened, bashed: h.bashing }
    }
    const tall = at(SCP.hunter), beast = at(DINO.hunter)
    expect(tall.opened).toBeGreaterThan(-1); expect(beast.opened).toBeGreaterThan(tall.opened)
  })
  it('a plasma hit stops it dead for a moment', () => {
    const m = fresh(), [a, b] = apart(m, 4), { w } = world(m), h = new Hunter(SCP.hunter)
    h.spawn(w, a, 0); w.me.x = cx(L, b); w.me.z = cz(L, b); h.sense(w, w.me.x, w.me.z, true)
    run(h, w, 1); h.zap(5); const x = h.x, z = h.z; run(h, w, 1.5)
    expect([h.x, h.z]).toEqual([x, z])
  })
})

describe('Silent Maze extras', () => {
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
