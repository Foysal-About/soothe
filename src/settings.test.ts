import { describe, expect, it } from 'vitest'
import { DEFAULTS, clean } from './settings'

describe('settings clean', () => {
  it('falls back to defaults for junk', () => { expect(clean(null)).toEqual(DEFAULTS); expect(clean('x')).toEqual(DEFAULTS); expect(clean({ music: 'loud', quality: 'insane', sky: 'neon', rain: 'yes' })).toEqual(DEFAULTS) })
  it('clamps ranges', () => { const s = clean({ music: 5, sound: -1, look: 99, quality: 'low' }); expect(s).toEqual({ ...DEFAULTS, quality: 'low', music: 1, sound: 0, env: 0, life: 0, npc: 0, vehicle: 0, look: 2.2 }) })
  it('keeps valid values', () => { expect(clean({ music: 0.3, sound: 0.6, look: 1.5, quality: 'high', sky: 'night', weather: 'snow', season: 'autumn' })).toEqual({ quality: 'high', master: 1, music: 0.3, sound: 0.6, env: 0.6, life: 0.6, npc: 0.6, vehicle: 0.6, horror: 1, look: 1.5, sky: 'night', weather: 'snow', cycle: false, season: 'autumn', autoCam: true }) })
  it('starts the new audio sliders from an old Sounds level, and keeps them once set', () => {
    expect(clean({ sound: 0.4 })).toMatchObject({ sound: 0.4, env: 0.4, life: 0.4, npc: 0.4, vehicle: 0.4, master: 1, horror: 1 })
    expect(clean({ sound: 0.4, env: 0.9, horror: 0.2, master: 3 })).toMatchObject({ env: 0.9, life: 0.4, horror: 0.2, master: 1 })
  })
  it('turns an old rain switch into the rain preset', () => { expect(clean({ rain: true }).weather).toBe('rain'); expect(clean({ weather: 'hail', rain: false }).weather).toBe('clear') })
})
