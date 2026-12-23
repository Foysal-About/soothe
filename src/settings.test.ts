import { describe, expect, it } from 'vitest'
import { DEFAULTS, clean } from './settings'

describe('settings clean', () => {
  it('falls back to defaults for junk', () => { expect(clean(null)).toEqual(DEFAULTS); expect(clean('x')).toEqual(DEFAULTS); expect(clean({ music: 'loud', quality: 'insane', sky: 'neon', rain: 'yes' })).toEqual(DEFAULTS) })
  it('clamps ranges', () => { const s = clean({ music: 5, sound: -1, look: 99, quality: 'low' }); expect(s).toEqual({ ...DEFAULTS, quality: 'low', music: 1, sound: 0, look: 2.2 }) })
  it('keeps valid values', () => { expect(clean({ music: 0.3, sound: 0.6, look: 1.5, quality: 'high', sky: 'night', weather: 'snow', season: 'autumn' })).toEqual({ quality: 'high', music: 0.3, sound: 0.6, look: 1.5, sky: 'night', weather: 'snow', cycle: false, season: 'autumn', autoCam: true }) })
  it('turns an old rain switch into the rain preset', () => { expect(clean({ rain: true }).weather).toBe('rain'); expect(clean({ weather: 'hail', rain: false }).weather).toBe('clear') })
})
