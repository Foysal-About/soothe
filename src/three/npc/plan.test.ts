import { describe, expect, test } from 'vitest'
import { PEOPLE, TRAIT } from './people'
import { HUB_DEFS, hub, ringSlot, standable } from './places'
import { NavGrid, polyLen } from './nav'
import { Planner, blankState, planBlock, slotOf, turnAt, type Env } from './plan'
import { answer, greeting, menu, opener, type Ctx } from './dialogue'

const grids = new Map<string, NavGrid>()
const gridOf = (key: string) => { let g = grids.get(key); if (!g) { const h = hub(key); g = new NavGrid(h.x, h.z, h.r + 10, h.r > 30 ? 1.3 : 1, standable, () => 1, [], 0.38); grids.set(key, g) } return g }
const planner = (phase: 0 | 1 | 2 | 3, wet = false) => new Planner(() => phase, () => wet, (h) => gridOf(h.key))

describe('people', () => {
  test('a real population with the hand-written villagers in it', () => {
    expect(PEOPLE.length).toBeGreaterThan(80)
    for (const n of ['Rosa', 'Old Wren', 'Marl', 'Elder Hale', 'Tobi', 'Bram']) expect(PEOPLE.some((p) => p.name === n)).toBe(true)
    expect(new Set(PEOPLE.map((p) => p.name)).size).toBe(PEOPLE.length) // every name once
  })
  test('nobody in one place looks like a twin of someone else there', () => {
    for (const h of [...HUB_DEFS.map((d) => d.key), 'road', 'paths']) {
      const ps = PEOPLE.filter((p) => p.hub === h)
      for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
        const a = ps[i].look, b = ps[j].look
        expect(a.topColor === b.topColor && a.hair === b.hair && a.hairColor === b.hairColor && a.bottomColor === b.bottomColor).toBe(false)
      }
    }
  })
  test('friends come in pairs, both ways', () => {
    for (const p of PEOPLE) if (p.pal !== undefined) expect(PEOPLE[p.pal].pal).toBe(p.id)
    expect(PEOPLE.filter((p) => p.pal !== undefined).length).toBeGreaterThanOrEqual(30)
  })
})

describe('places', () => {
  test('every place has spots people can stand at', () => {
    for (const d of HUB_DEFS) {
      const h = hub(d.key)
      expect(h.spots.length, d.key).toBeGreaterThan(2)
      expect(h.exits.length, d.key).toBeGreaterThan(0)
      for (const s of h.spots) for (const sl of s.kind === 'ring' || s.kind === 'blanket' || s.kind === 'fire' || s.kind === 'lamp' ? [ringSlot(s, 0, 2)] : s.slots)
        if (sl.post !== 'perch' && s.kind !== 'swim' && s.kind !== 'vend' && s.kind !== 'tend') expect(standable(sl.x, sl.z) || s.kind === 'door', `${d.key} ${s.kind}`).toBe(true)
    }
  })
})

describe('the daily plan', () => {
  const envs: Env[] = [{ phase: 0, wet: false }, { phase: 1, wet: false }, { phase: 2, wet: false }, { phase: 3, wet: false }, { phase: 1, wet: true }]
  test('a seat, a stool or a fishing stand is never given to two people at once', () => {
    for (const d of HUB_DEFS) for (const env of envs) for (let b = 100; b < 140; b++) {
      const h = hub(d.key), plan = planBlock(h, PEOPLE.filter((p) => p.hub === d.key), b, env), seen = new Map<string, number>()
      for (const [id, a] of plan.assign) {
        if (a.act === 'home') continue
        const s = slotOf(h, a), key = `${s.x.toFixed(2)},${s.z.toFixed(2)}`
        expect(seen.has(key), `${d.key} b${b} ${a.act} ${id} vs ${seen.get(key)}`).toBe(false)
        seen.set(key, id)
      }
    }
  })
  test('people form groups of two to six, and friends stay together', () => {
    let groups = 0, together = 0, pairsOut = 0
    for (const d of HUB_DEFS) for (let b = 0; b < 60; b++) {
      const h = hub(d.key), plan = planBlock(h, PEOPLE.filter((p) => p.hub === d.key), b, { phase: 1, wet: false })
      for (const g of plan.groups) { expect(g.members.length).toBeGreaterThanOrEqual(2); expect(g.members.length).toBeLessThanOrEqual(6); groups++ }
      for (const [id, a] of plan.assign) { const p = PEOPLE[id]; if (p.pal === undefined || p.pal < id || a.act === 'home') continue; const q = plan.assign.get(p.pal); if (!q || q.act === 'home') continue; pairsOut++; if (a.spot === q.spot) together++ }
    }
    expect(groups).toBeGreaterThan(200)
    expect(together / pairsOut).toBeGreaterThan(0.85)
  })
  test('the baker keeps the stall by day and goes home at night; most visitors leave after dark', () => {
    const h = hub('village'), rosa = PEOPLE.find((p) => p.name === 'Rosa')!
    let day = 0, night = 0, visDay = 0, visNight = 0
    for (let b = 0; b < 50; b++) {
      const d = planBlock(h, PEOPLE.filter((p) => p.hub === 'village'), b, { phase: 1, wet: false }), n = planBlock(h, PEOPLE.filter((p) => p.hub === 'village'), b, { phase: 3, wet: false })
      if (d.assign.get(rosa.id)!.act === 'vend') day++
      if (n.assign.get(rosa.id)!.act === 'home') night++
      for (const p of PEOPLE.filter((q) => q.hub === 'pic0')) { const ph = hub('pic0'), pd = planBlock(ph, PEOPLE.filter((q) => q.hub === 'pic0'), b, { phase: 1, wet: false }), pn = planBlock(ph, PEOPLE.filter((q) => q.hub === 'pic0'), b, { phase: 3, wet: false }); if (pd.assign.get(p.id)!.act !== 'home') visDay++; if (pn.assign.get(p.id)!.act !== 'home') visNight++ }
    }
    expect(day).toBe(50); expect(night).toBe(50)
    expect(visNight).toBeLessThan(visDay * 0.4)
  })
  test('time of day changes what people do: fires and lamps in the evening, swims and sunbathing by day', () => {
    const count = (key: string, phase: 0 | 1 | 2 | 3, acts: string[]) => { let n = 0; for (let b = 0; b < 80; b++) for (const a of planBlock(hub(key), PEOPLE.filter((p) => p.hub === key), b, { phase, wet: false }).assign.values()) if (acts.includes(a.act)) n++; return n }
    expect(count('mere', 2, ['campfire'])).toBeGreaterThan(count('mere', 1, ['campfire']))
    expect(count('cove', 1, ['swim', 'sunbathe', 'volley'])).toBeGreaterThan(30)
    expect(count('cove', 3, ['swim', 'sunbathe', 'volley'])).toBe(0)
  })
  test('two screens compute the same people in the same places', () => {
    const a = planner(1), b = planner(1), sa = blankState(), sb = blankState()
    for (const p of PEOPLE) for (const T of [1.7e9, 1.7e9 + 333.3, 1.7e9 + 1001]) {
      a.state(p, T, sa); b.state(p, T, sb)
      expect([sa.mode, sa.act, sa.x.toFixed(3), sa.z.toFixed(3)]).toEqual([sb.mode, sb.act, sb.x.toFixed(3), sb.z.toFixed(3)])
    }
  })
  test('nobody teleports: between seconds a visible person moves no faster than a brisk walk (or a jog)', () => {
    const P = planner(1), s = blankState()
    let maxV = 0, checked = 0
    for (const p of PEOPLE.filter((_q, i) => i % 3 === 0)) {
      let prev: { x: number; z: number; mode: string } | null = null
      for (let T = 1.7e9; T < 1.7e9 + 900; T += 0.5) {
        P.state(p, T, s)
        if (prev && prev.mode !== 'hidden' && s.mode !== 'hidden') { const v = Math.hypot(s.x - prev.x, s.z - prev.z) / 0.5; if (p.role !== 'jogger') maxV = Math.max(maxV, v); checked++ }
        prev = { x: s.x, z: s.z, mode: s.mode }
      }
    }
    expect(checked).toBeGreaterThan(10000)
    expect(maxV).toBeLessThan(2.6)
  })
  test('a conversation takes turns: nobody talks twice in a row', () => {
    const g = { id: 4242, spot: 0, members: [PEOPLE[0].id, PEOPLE[1].id, PEOPLE[2].id], act: 'chat' as const }
    let last = -1, turns = 0
    for (let T = 0; T < 400; T += 0.25) { const t = turnAt(g, T); if (t.t < 0.25) { expect(t.speaker).not.toBe(last); last = t.speaker; turns++ } }
    expect(turns).toBeGreaterThan(50)
  })
})

describe('walking routes', () => {
  test('a route goes round an obstacle and ends exactly at the goal', () => {
    const g = new NavGrid(0, 0, 20, 0.5, () => true, () => 1, [{ x: 0, z: 0, r: 4 }], 0.4)
    const r = g.route(-10, 0, 10, 0)
    expect(r[0]).toEqual([-10, 0]); expect(r[r.length - 1]).toEqual([10, 0])
    expect(polyLen(r)).toBeGreaterThan(20.5)
    for (let i = 1; i < r.length; i++) for (let k = 0; k <= 20; k++) { const t = k / 20, x = r[i - 1][0] + (r[i][0] - r[i - 1][0]) * t, z = r[i - 1][1] + (r[i][1] - r[i - 1][1]) * t; expect(Math.hypot(x, z)).toBeGreaterThan(3.9) }
  })
  test('an open field is crossed in a straight line', () => {
    const g = new NavGrid(0, 0, 20, 0.5, () => true, () => 1, [], 0.4)
    expect(g.route(-8, -8, 8, 8).length).toBe(2)
  })
})

describe('conversation', () => {
  const ctx: Ctx = { phase: 1, weather: 'clear', season: 'summer', place: 'Lindenbrook', kind: 'village', act: 'chat', pal: null, pup: false, tip: { name: 'Palm Cove', where: 'a good walk to the north-west', why: 'The water is turquoise.' }, met: 0 }
  test('every option gets an answer, and a goodbye is always offered', () => {
    for (const p of PEOPLE.slice(0, 30)) {
      const opts = menu(p, ctx, new Set())
      expect(opts[opts.length - 1].key).toBe('bye'); expect(opts.length).toBeGreaterThanOrEqual(4)
      for (const o of opts) expect(answer(p, o.key, ctx, 1).length).toBeGreaterThan(3)
      expect(opener(p, ctx).length).toBeGreaterThan(3)
    }
  })
  test('personality changes the voice, and greetings do not repeat back to back', () => {
    const shy = PEOPLE.find((p) => p.trait === 'shy' && !p.lines)!, chatty = PEOPLE.find((p) => p.trait === 'talkative' && !p.lines)!
    expect(answer(shy, 'weather', ctx, 2).length).toBeLessThan(answer(chatty, 'weather', ctx, 2).length)
    for (const p of PEOPLE.filter((q) => TRAIT[q.trait].wave > 0.5).slice(0, 10)) { const a = greeting(p, ctx, 3), b = greeting(p, ctx, 4); expect(a === b && a.length > 12).toBe(false) }
    expect(answer(chatty, 'visit', ctx, 1)).toContain('Palm Cove')
  })
})
