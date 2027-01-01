import { afterAll, describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { BeastView, CrawlerView, Silhouette, StalkerView, WatcherView, releaseFlesh } from './creatures'
import { Crawler, Hunter, Watcher } from './ai'
import { MAPS } from './config'

afterAll(() => releaseFlesh())

const tris = (o: THREE.Object3D) => { let n = 0; const seen = new Set<THREE.BufferGeometry>(); o.traverse((m) => { if (m instanceof THREE.Mesh && !seen.has(m.geometry)) { seen.add(m.geometry); n += (m.geometry.index?.count ?? 0) / 3 } }); return n }
const finite = (o: THREE.Object3D) => { let ok = true; o.traverse((m) => { if (m instanceof THREE.Mesh) { const a = m.geometry.getAttribute('position').array as Float32Array, c = m.geometry.getAttribute('color')?.array as Float32Array | undefined; for (const v of a) if (!Number.isFinite(v)) ok = false; if (c) for (const v of c) if (!Number.isFinite(v) || v < 0) ok = false } }); return ok }

describe('Silent Maze creature bodies', () => {
  for (const lite of [false, true]) {
    it(`builds every body (${lite ? 'phone' : 'desktop'}) in reasonable time and size`, () => {
      const t0 = performance.now()
      const views = [new StalkerView(lite), new WatcherView(lite), new CrawlerView(lite), new BeastView(lite), new Silhouette(lite)]
      const ms = performance.now() - t0
      for (const v of views) { expect(finite(v.root)).toBe(true); const n = tris(v.root); expect(n).toBeGreaterThan(lite ? 3000 : 8000); expect(n).toBeLessThan(lite ? 60000 : 160000) }
      expect(ms).toBeLessThan(lite ? 4000 : 9000) // headless node is slower than a browser
      // a second stalker reuses the shapes
      const t1 = performance.now(); new StalkerView(lite); expect(performance.now() - t1).toBeLessThan(50)
      console.log(`${lite ? 'phone' : 'desktop'} bodies built in ${Math.round(ms)} ms; triangles`, views.map((v) => tris(v.root)))
    })
  }
  it('poses every body from its creature without throwing', () => {
    const look = { shine: 0.8, px: 3, pz: 3 }
    const s = new Hunter(MAPS[0].hunter); s.shown = true; s.state = 'chase'; s.v = 3; s.atk = 0.5
    const r = new Hunter(MAPS.find((m) => m.id === 'dino')!.hunter); r.shown = true; r.state = 'attack'; r.v = 4; r.atk = 0.7
    const w = new Watcher(); w.shown = true; w.pose = 3
    const k = new Crawler(); k.shown = true; k.state = 'hunt'; k.v = 3
    const vs = new StalkerView(false, [1.2, 1, 0.9], 1.1), vw = new WatcherView(false), vk = new CrawlerView(false), vr = new BeastView(false)
    for (let t = 0; t < 3; t += 0.05) { s.phase += 0.05; k.phase += 0.1; r.phase += 0.08; vs.apply(s, 0.05, t, look); vw.apply(w, 0.05, t, look); vk.apply(k, 0.05, t, look); vr.apply(r, 0.05, t, look) }
    expect(vs.root.visible && vw.root.visible && vk.root.visible && vr.root.visible).toBe(true)
  })
})
