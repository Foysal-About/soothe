import { describe, expect, test, vi } from 'vitest'
import * as THREE from 'three'

// the ghost draws its glow on a canvas; a stub is enough for its brain
const ctx2d = { createRadialGradient: () => ({ addColorStop() {} }), fillRect() {}, set fillStyle(_v: unknown) {} }
vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) })
const { Ghost, GHOST, G } = await import('./ghost')
const { jungleK, height } = await import('./terrain')
const { FAST, JOG, SPRINT } = await import('./controller')
type B = import('./ghost').Body
const body = (x: number, z: number, o: Partial<B> = {}): B => ({ p: new THREE.Vector3(x, height(x, z), z), s: 0, yaw: 0, speed: 0, light: false, hide: -1, frozen: false, safe: false, ...o })

/** run the ghost against one player who moves away from it at `speed` once it hunts; returns what happened */
function chase(speed: number, horror: Partial<import('./ghost').GhostProfile> | null = null, light = false) {
  const g = new Ghost(), me = body(230, 0, { light }), seen: string[] = []
  if (horror) g.profile = { horror: true, hunt: 1.9, chase: 3.6, search: 2.2, hear: 1, see: 1, aggr: 0.5, cool: [2, 3], ...horror }
  g.ev = { appear: () => seen.push('appear'), chase: () => seen.push('chase'), boo: () => seen.push('boo'), lost: () => seen.push('lost') }
  for (let i = 0; i < 60 * 120; i++) {
    const dx = me.p.x - g.pos.x, dz = me.p.z - g.pos.z, d = Math.hypot(dx, dz) || 1
    if (g.state === G.HUNT) { me.p.x += (dx / d) * speed / 60; me.p.z += (dz / d) * speed / 60; me.p.y = height(me.p.x, me.p.z); me.speed = speed; me.yaw = Math.atan2(dx, dz) } else me.speed = 0
    g.update(1 / 60, { bodies: [me], night: 1 }, me.p)
    if (seen.includes('boo') || seen.includes('lost')) break
  }
  return seen
}

describe('the jungle ghost', () => {
  test('the start spot is deep jungle', () => expect(jungleK(230, 0)).toBeGreaterThan(0.7))
  test('it is faster than a brisk walk and a jog, slower than a sprint', () => { expect(GHOST.CHASE).toBeGreaterThan(JOG); expect(GHOST.CHASE).toBeLessThan(SPRINT) })
  test('meadow ghost: appears at night, sees you and catches a walker', () => expect(chase(FAST)).toEqual(['appear', 'chase', 'boo']))
  test('meadow ghost: sprinting gets you away', () => expect(chase(SPRINT)).toEqual(['appear', 'chase', 'lost']))
  test('Nightfall ghost: a lit walker is found and caught', () => expect(chase(FAST, {}, true)).toContain('boo'))
  test('Nightfall ghost: a dark sprinter shakes it off', () => expect(chase(SPRINT, {}, false)).not.toContain('boo'))
  test('leaves a frozen person alone', () => {
    const g = new Ghost(), me = body(230, 0, { frozen: true })
    for (let i = 0; i < 900; i++) g.update(1 / 60, { bodies: [me], night: 1 }, me.p)
    expect(g.state).toBe(G.HIDDEN)
  })
  test('a hidden person is found when it searches their hiding place', () => {
    const g = new Ghost(), me = body(230, 0, { hide: 0 }), hides = [{ x: 230, z: 0 }]
    g.profile = { horror: true, hunt: 2, chase: 3.6, search: 3, hear: 1, see: 1, aggr: 0, cool: [1, 1] }
    let found = false
    g.ev = { appear() {}, chase: () => { found = true }, boo() {}, lost() {} }
    g.hideUse.set(0, 5)
    for (let i = 0; i < 60 * 300 && !found; i++) g.update(1 / 60, { bodies: [me], night: 1, hides }, me.p) // its search is random: give it time
    expect(found).toBe(true)
  })
  test('never by day', () => {
    const g = new Ghost(), me = body(230, 0)
    for (let i = 0; i < 600; i++) g.update(1 / 60, { bodies: [me], night: 0 }, me.p)
    expect(g.state).toBe(G.HIDDEN)
  })
})

describe('ghost sight', () => {
  test('walls and trunks between it and you block its sight, not circles at either end', async () => {
    const { Ghost } = await import('./ghost')
    const g = new Ghost(); g.pos.set(0, 0, 0)
    const you = new THREE.Vector3(10, 0, 0)
    expect(g.blocked(you, [])).toBe(false)
    expect(g.blocked(you, [{ x: 5, z: 0, r: 0.8 }])).toBe(true)
    expect(g.blocked(you, [{ x: 5, z: 3, r: 0.8 }])).toBe(false)
    expect(g.blocked(you, [{ x: 10, z: 0, r: 1.5 }])).toBe(false) // you are standing inside it (a thicket)
  })
})
