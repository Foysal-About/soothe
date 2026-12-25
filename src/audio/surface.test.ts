import { describe, expect, it, vi } from 'vitest'
vi.mock('./sound', () => ({ sound: { core: {} } })) // world.ts reaches for the live engine; only its pure helper is tested here
import { surfaceAt } from './surface'
import { stepPower } from './world'
import { POND, ROADS, height } from '../three/terrain'
import { COVE } from '../three/outer'

describe('footstep surfaces', () => {
  it('reads water, road, sand, snow and the indoors from the land', () => {
    expect(surfaceAt(POND.x, POND.z, height(POND.x, POND.z))).toBe('water')
    const r = ROADS[0][Math.floor(ROADS[0].length / 2)]; expect(surfaceAt(r[0], r[1], height(r[0], r[1]))).toBe('stone')
    const sx = COVE.x + (COVE.r + 6) * Math.SQRT1_2, sz = COVE.z + (COVE.r + 6) * Math.SQRT1_2
    expect(['sand', 'water']).toContain(surfaceAt(sx, sz, height(sx, sz)))
    expect(surfaceAt(30, 30, height(30, 30), { indoor: true })).toBe('wood')
    expect(surfaceAt(30, 30, height(30, 30), { cave: true })).toBe('stone')
    expect(['snow', 'water']).toContain(surfaceAt(60, 60, height(60, 60), { winter: true }))
  })
  it('the five paces have rising step power', () => {
    const p = [0.9, 1.5, 2.2, 3.3, 5.2].map(stepPower)
    expect(p[0]).toBe(0); expect(p[4]).toBe(1); for (let i = 1; i < 5; i++) expect(p[i]).toBeGreaterThan(p[i - 1])
  })
})
