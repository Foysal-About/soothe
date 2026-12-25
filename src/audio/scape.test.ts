import { describe, expect, it } from 'vitest'
import { mixScape, type ScapeIn } from './scape'

const base: ScapeIn = {
  night: 0, dawn: 0, rain: 0, storm: 0, snow: 0, mist: 0, season: 'summer', jungle: 0, forest: 0.3, beach: 0, village: 0, farm: 0, mountain: 0,
  alt: 10, water: 0, flow: 0, pond: 0, indoor: 0, cave: 0, grotto: false, under: 0, crowd: 0, flying: 0, cabin: 0, calm: 1,
}
const mix = (p: Partial<ScapeIn>) => mixScape({ ...base, ...p })

describe('soundscape', () => {
  it('a summer meadow by day: birds sing, no crickets, music allowed', () => {
    const s = mix({}); expect(s.birds).toBeGreaterThan(0.5); expect(s.crickets).toBe(0); expect(s.rates.song).toBeGreaterThan(2); expect(s.music.allow).toBe(1); expect(s.space).toBe('open')
  })
  it('night swaps birds for crickets and owls, and the music turns ambient', () => {
    const s = mix({ night: 1 }); expect(s.birds).toBe(0); expect(s.crickets).toBeGreaterThan(0.5); expect(s.rates.owl).toBeGreaterThan(0); expect(s.rates.song).toBe(0); expect(s.music.mood).toBe('ambient')
  })
  it('sunset asks for the piano and brings a dawn chorus', () => { const s = mix({ dawn: 1 }); expect(s.music.mood).toBe('piano'); expect(s.rates.song).toBeGreaterThan(mix({}).rates.song) })
  it('rain hushes the birds and insects; a storm stops the music and raises the wind', () => {
    const r = mix({ rain: 1 }), st = mix({ storm: 1 })
    expect(r.rain).toBe(1); expect(r.birds).toBeLessThan(mix({}).birds * 0.3); expect(r.insects).toBe(0); expect(r.music.allow).toBeCloseTo(0.7)
    expect(st.music.allow).toBe(0); expect(st.wind).toBeGreaterThan(mix({}).wind + 0.4)
  })
  it('the jungle has its own day and night', () => {
    expect(mix({ jungle: 1 }).jungleDay).toBeGreaterThan(0.9); expect(mix({ jungle: 1 }).birds).toBe(0)
    const n = mix({ jungle: 1, night: 1 }); expect(n.jungleNight).toBeGreaterThan(0.9); expect(n.crickets).toBe(0); expect(n.music.allow).toBe(0)
  })
  it('mountains are windy and silent of birds; height adds wind', () => {
    const m = mix({ mountain: 1, alt: 120 }); expect(m.wind).toBeGreaterThan(0.8); expect(m.birds).toBe(0); expect(m.space).toBe('valley')
    expect(mix({ alt: 90 }).wind).toBeGreaterThan(mix({ alt: 10 }).wind)
  })
  it('the beach has surf and gulls, bigger in a storm', () => { const b = mix({ beach: 1 }); expect(b.surf).toBeGreaterThan(0.7); expect(b.rates.gull).toBeGreaterThan(2); expect(mix({ beach: 1, storm: 1 }).surf).toBeGreaterThan(b.surf) })
  it('caves: reverb, drips and a pad instead of music; indoors shuts the outside out', () => {
    const c = mix({ cave: 1, grotto: true }); expect(c.space).toBe('grotto'); expect(c.cavePad).toBe(1); expect(c.music.allow).toBe(0); expect(c.shut).toBeGreaterThan(0.8)
    const h = mix({ indoor: 1, rain: 1 }); expect(h.space).toBe('room'); expect(h.shut).toBe(1); expect(h.rainLP).toBeLessThan(2000)
  })
  it('Nightfall hushes nature but keeps the surf and the wind', () => {
    const n = mix({ calm: 0, night: 1, jungle: 0.5, beach: 0.5 }); expect(n.crickets).toBe(0); expect(n.music.allow).toBe(0); expect(n.surf).toBeGreaterThan(0.3); expect(n.jungleNight).toBeGreaterThan(0)
  })
  it('winter: no insects or frogs, few birds', () => { const w = mix({ season: 'winter', water: 1, night: 1 }); expect(w.crickets).toBe(0); expect(w.frogs).toBe(0); expect(mix({ season: 'winter' }).birds).toBeLessThan(mix({}).birds * 0.4) })
  it('underwater muffles and silences the wind and rain', () => { const u = mix({ under: 1, rain: 1 }); expect(u.under).toBe(1); expect(u.wind).toBe(0); expect(u.rain).toBe(0) })
  it('never returns NaN or out-of-range levels for junk input', () => {
    const s = mixScape({ ...base, night: NaN, rain: 5, jungle: -3, alt: Infinity, flying: 999 })
    for (const [k, v] of Object.entries(s)) if (typeof v === 'number') { expect(Number.isFinite(v), k).toBe(true); if (k !== 'windF' && k !== 'rainLP') expect(v).toBeLessThanOrEqual(1.25) }
  })
})
