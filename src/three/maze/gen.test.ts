import { describe, expect, it } from 'vitest'
import { DIFFS, FACILITIES, genOpts } from './config'
import { EXIT, LOCK, SAFE, VENT, generate, needOf, reach, cellsOf, type Layout } from './gen'

const SEEDS = [1, 7, 42, 1234, 99991]
const layouts: [string, Layout][] = []
for (const f of FACILITIES) for (const s of f.seed ? [f.seed, ...SEEDS.slice(0, 2)] : SEEDS) layouts.push([`${f.id}#${s}`, generate(genOpts(f, DIFFS[1], s))])

describe('Site Umbra layouts', () => {
  it('is the same facility for the same seed, whatever the difficulty', () => {
    const f = FACILITIES[1], a = generate(genOpts(f, DIFFS[0], f.seed)), b = generate(genOpts(f, DIFFS[2], f.seed))
    expect([...a.edge]).toEqual([...b.edge])
    expect(a.gens).toEqual(b.gens)
  })

  it.each(layouts)('%s: every cell is reachable with every card', (_, L) => {
    expect(reach(L, 3).every((v) => v === 1)).toBe(true)
  })

  it.each(layouts)('%s: can be finished card by card', (_, L) => {
    const card = (lv: number) => L.items.find((i) => i.kind === 'card' && i.level === lv)!
    for (let lv = 1; lv <= 3; lv++) {
      const r = reach(L, lv - 1)
      expect(r[card(lv).cell], `card ${lv} reachable with card ${lv - 1}`).toBe(1)
    }
    const r3 = reach(L, 3)
    for (const g of L.gens) expect(r3[g.cell]).toBe(1)
    expect(r3[L.exit.cell]).toBe(1)
    expect(L.edge[L.exit.edge]).toBe(EXIT)
    expect(L.need[L.exit.cell]).toBe(3)
    // each generator lies in its own sector (or earlier, if a sector had no room for it)
    L.gens.forEach((g, i) => expect(L.need[g.cell]).toBeLessThanOrEqual(i + 1))
  })

  it.each(layouts)('%s: has four sectors split by keycard doors only', (_, L) => {
    for (let s = 0; s < 4; s++) expect(L.need.filter((n) => n === s).length, `sector ${s}`).toBeGreaterThan(4)
    for (let e = 0; e < L.edge.length; e++) {
      const [a, b] = cellsOf(L.W, L.H, e); if (b < 0 || L.edge[e] === 0) continue
      if (L.need[a] !== L.need[b]) { expect(L.edge[e]).toBe(LOCK); expect(L.lock[e]).toBe(Math.max(L.need[a], L.need[b])) }
    }
    expect([...needOf(L)]).toEqual([...L.need])
  })

  it.each(layouts)('%s: vents join cells of one sector; safe rooms have one door', (_, L) => {
    for (const e of L.vents) { const [a, b] = cellsOf(L.W, L.H, e); expect(L.edge[e]).toBe(VENT); expect(L.need[a]).toBe(L.need[b]) }
    for (const r of L.rooms.filter((q) => q.kind === 'safe')) {
      let doors = 0
      for (const c of r.cells) for (const [n, e] of [[c + 1, c * 2], [c + L.W, c * 2 + 1], [c - 1, (c - 1) * 2], [c - L.W, (c - L.W) * 2 + 1]]) if (n >= 0 && n < L.W * L.H && L.room[n] !== r.id && Math.abs((n % L.W) - (c % L.W)) <= 1 && L.edge[e]) { doors++; expect(L.edge[e]).toBe(SAFE) }
      expect(doors).toBe(1)
    }
    expect(L.rooms.filter((q) => q.kind === 'safe').length).toBeGreaterThan(0)
  })

  it.each(layouts)('%s: has loops (more than one route) and somewhere to hide', (_, L) => {
    let open = 0; for (const k of L.edge) if (k) open++
    expect(open).toBeGreaterThan(L.W * L.H - 1) // a tree would have exactly cells-1 openings
    expect(L.lockers.length).toBeGreaterThan(5)
    expect(L.items.filter((i) => i.kind === 'battery').length).toBeGreaterThan(1)
    expect(new Set(L.items.map((i) => i.cell)).size).toBe(L.items.length)
  })
})
