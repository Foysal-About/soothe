import { describe, expect, it } from 'vitest'
import { DIFFS, MAPS, genOpts } from './config'
import { EXIT, LOCK, VENT, generate, needOf, reach, cellsOf, type Layout } from './gen'

const SEEDS = [1, 7, 42, 1234, 99991]
const layouts: [string, Layout][] = []
for (const f of MAPS) for (const s of SEEDS.slice(0, 3)) layouts.push([`${f.id}#${s}`, generate(genOpts(f, DIFFS[1], s))])
const degree = (L: Layout, c: number) => { let n = 0; for (const [nb, e] of [[c + 1, c * 2], [c + L.W, c * 2 + 1], [c - 1, (c - 1) * 2], [c - L.W, (c - L.W) * 2 + 1]]) if (nb >= 0 && nb < L.W * L.H && Math.abs((nb % L.W) - (c % L.W)) <= 1 && e >= 0 && L.edge[e] && L.edge[e] !== EXIT) n++; return n }

describe('Silent Maze layouts', () => {
  it('is the same maze for the same seed, whatever the difficulty', () => {
    const f = MAPS[0], a = generate(genOpts(f, DIFFS[0], 555)), b = generate(genOpts(f, DIFFS[2], 555))
    expect([...a.edge]).toEqual([...b.edge])
    expect(a.items.filter((i) => i.kind === 'card')).toEqual(b.items.filter((i) => i.kind === 'card'))
  })

  it.each(layouts)('%s: every cell is reachable with every access item', (_, L) => {
    expect(reach(L, 3).every((v) => v === 1)).toBe(true)
  })

  it.each(layouts)('%s: can be finished item by item, and the exit is in the last zone', (_, L) => {
    const card = (lv: number) => L.items.find((i) => i.kind === 'card' && i.level === lv)!
    for (let lv = 1; lv <= 3; lv++) expect(reach(L, lv - 1)[card(lv).cell], `item ${lv} reachable with item ${lv - 1}`).toBe(1)
    expect(reach(L, 3)[L.exit.cell]).toBe(1)
    expect(L.edge[L.exit.edge]).toBe(EXIT)
    expect(L.need[L.exit.cell]).toBe(3)
  })

  it.each(layouts)('%s: has four zones split by locked doors only', (_, L) => {
    for (let s = 0; s < 4; s++) expect(L.need.filter((n) => n === s).length, `zone ${s}`).toBeGreaterThan(4)
    for (let e = 0; e < L.edge.length; e++) {
      const [a, b] = cellsOf(L.W, L.H, e); if (b < 0 || L.edge[e] === 0) continue
      if (L.need[a] !== L.need[b]) { expect(L.edge[e]).toBe(LOCK); expect(L.lock[e]).toBe(Math.max(L.need[a], L.need[b])) }
    }
    expect([...needOf(L)]).toEqual([...L.need])
    for (const e of L.vents) { const [a, b] = cellsOf(L.W, L.H, e); expect(L.edge[e]).toBe(VENT); expect(L.need[a]).toBe(L.need[b]) }
  })

  it.each(layouts)('%s: is a labyrinth: mostly corridor, dead ends, loops, supplies', (_, L) => {
    const N = L.W * L.H, corridor = [...L.room].filter((r) => r < 0).length
    expect(corridor / N).toBeGreaterThan(0.75)
    let open = 0; for (const k of L.edge) if (k) open++
    expect(open).toBeGreaterThan(N - 1) // a tree would have exactly cells-1 openings
    const dead = [...Array(N).keys()].filter((c) => L.room[c] < 0 && degree(L, c) === 1).length
    expect(dead).toBeGreaterThan(N * 0.04)
    for (const k of ['battery', 'medkit', 'cell', 'boost'] as const) expect(L.items.filter((i) => i.kind === k).length, k).toBeGreaterThan(0)
    expect(new Set(L.items.map((i) => i.cell)).size).toBe(L.items.length)
  })
})
