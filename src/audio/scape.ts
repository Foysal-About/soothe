/* What the world should sound like here and now, as plain numbers: the level of each ambience bed, how often each
   creature calls, the reverb space and what the music may do. Pure (no audio, no three.js), so it is unit-tested and the
   same rules serve the meadow, the outer regions and the far places. The director (world.ts) fills ScapeIn a few times a
   second and the engine eases every level toward what this returns. */
import type { Space } from './core'

export type SeasonName = 'spring' | 'summer' | 'autumn' | 'winter'
export interface ScapeIn {
  /** 0 day .. 1 night, and the glow of sunrise or sunset 0..1 */
  night: number; dawn: number
  rain: number; storm: number; snow: number; mist: number
  season: SeasonName
  /** biome weights 0..1 at the listener */
  jungle: number; forest: number; beach: number; village: number; farm: number; mountain: number
  /** metres above sea level (wind grows with height) */
  alt: number
  /** nearness of open water 0..1, and whether it flows (1 river .. 0 still pond or lake); `pond`: ducks about */
  water: number; flow: number; pond: number
  indoor: number; cave: number; grotto: boolean
  /** the camera under water 0..1 */
  under: number
  /** people chatting nearby 0..1 */
  crowd: number
  /** flying speed in m/s (0 on the ground), and sitting in a closed cabin (the car) 0..1 */
  flying: number; cabin: number
  /** 1 the peaceful world, 0 Nightfall (nature hushes, the horror takes over) */
  calm: number
}
export interface ScapeOut {
  birds: number; crickets: number; insects: number; jungleDay: number; jungleNight: number; frogs: number
  surf: number; wind: number; windF: number; leaves: number; rain: number; rainLP: number
  stream: number; cave: number; cavePad: number; crowd: number
  /** how shut off the outside is (0 open air .. 1 indoors) and the underwater muffle 0..1 */
  shut: number; under: number; space: Space
  /** calls per minute */
  rates: { song: number; owl: number; frog: number; gull: number; jungle: number; crow: number; woodpecker: number; dog: number; cow: number; duck: number; cuckoo: number }
  /** music: how much is allowed (0 none .. 1 full) and the mood it leans to */
  music: { allow: number; mood: 'piano' | 'ambient' | 'any' }
}

const cl = (x: number) => Math.min(1, Math.max(0, Number.isFinite(x) ? x : 0))
const BIRDS: Record<SeasonName, number> = { spring: 1.25, summer: 1, autumn: 0.6, winter: 0.25 }
const BUGS: Record<SeasonName, number> = { spring: 0.6, summer: 1, autumn: 0.4, winter: 0 }

export function mixScape(i: ScapeIn): ScapeOut {
  const night = cl(i.night), day = 1 - night, wet = cl(Math.max(i.rain, i.storm)), calm = cl(i.calm), under = cl(i.under)
  const temperate = 1 - cl(i.jungle), high = cl(i.mountain), open = 1 - high
  const birdsK = BIRDS[i.season], bugs = BUGS[i.season], dryK = 1 - 0.85 * wet
  const altK = cl((i.alt - 30) / 70), fly = cl(i.flying / 36)
  const wind = cl(0.14 + high * 0.55 + altK * 0.35 + cl(i.storm) * 0.6 + wet * 0.12 + cl(i.snow) * 0.15 + cl(i.beach) * 0.15 + fly * 0.85) * (1 - under)
  const dawnChorus = 1 + cl(i.dawn) * 1.4 * day
  const cave = cl(i.cave), indoor = cl(i.indoor)
  return {
    birds: day * temperate * open * birdsK * dryK * calm * (1 - cl(i.beach) * 0.6) * Math.min(1.2, dawnChorus * 0.85),
    crickets: night * temperate * open * Math.max(bugs, 0) * (1 - 0.7 * wet) * calm,
    insects: day * temperate * open * bugs * (1 - wet) * calm * (0.35 + cl(i.farm) * 0.4 + cl(i.forest) * 0.25),
    jungleDay: cl(i.jungle) * day * (1 - 0.5 * wet) * (0.3 + 0.7 * calm),
    jungleNight: cl(i.jungle) * night * (0.3 + 0.7 * calm),
    frogs: cl(i.water) * open * Math.max(night, cl(i.dawn) * 0.5) * (i.season === 'winter' ? 0 : 1) * calm,
    surf: cl(i.beach) * (0.8 + cl(i.storm) * 0.5),
    wind, windF: 260 + 520 * wind,
    leaves: (0.25 + cl(i.forest) * 0.7) * open * (i.season === 'winter' ? 0.35 : i.season === 'autumn' ? 1.25 : 1) * (0.35 + wind) * (1 - under),
    rain: wet * (1 - cl(i.snow)) * (1 - under),
    rainLP: cave > 0.5 ? 500 : indoor > 0.5 ? 1500 : i.cabin > 0.5 ? 2200 : 7000,
    stream: cl(i.water) * (0.45 + 0.55 * cl(i.flow)) * (1 - under * 0.5),
    cave, cavePad: cave * (i.grotto ? 1 : 0.6) * calm,
    crowd: cl(i.crowd) * calm * (1 - indoor * 0.7),
    shut: Math.max(indoor, cave * 0.9, cl(i.cabin) * 0.75), under,
    space: cave > 0.5 ? (i.grotto ? 'grotto' : 'cave') : indoor > 0.5 ? 'room' : cl(i.jungle) > 0.4 || cl(i.forest) > 0.6 ? 'forest' : high > 0.4 || i.alt > 70 ? 'valley' : 'open',
    rates: {
      song: day * temperate * open * birdsK * dryK * calm * (0.35 + 0.65 * cl(i.forest + 0.35)) * dawnChorus * 7 * (1 - indoor * 0.6),
      owl: night * temperate * open * calm * (1 - 0.7 * wet) * (0.3 + cl(i.forest) * 0.9) * 1.1,
      frog: cl(i.water) * (0.25 + night) * (i.season === 'winter' ? 0 : 1) * calm * 3,
      gull: cl(i.beach) * day * (1 - 0.5 * wet) * 4,
      jungle: cl(i.jungle) * (day * 6 + night * 1.6) * (0.25 + 0.75 * calm) * (1 - 0.5 * wet),
      crow: day * temperate * open * calm * (0.15 + cl(i.farm) * 0.7) * 1.2,
      woodpecker: day * temperate * open * calm * cl(i.forest) * dryK * 0.9,
      dog: cl(i.village) * (day + night * 0.3) * calm * 1.6,
      cow: cl(i.farm) * day * calm * 2.2,
      duck: cl(i.pond) * day * calm * 3,
      cuckoo: i.season === 'spring' ? day * cl(i.forest + 0.2) * calm * dryK * 0.7 : 0,
    },
    music: {
      allow: calm * (1 - cave) * (1 - cl(i.storm)) * (1 - under * 0.6) * (1 - cl(i.jungle) * night) * (wet > 0.3 ? 0.7 : 1),
      mood: i.dawn > 0.5 || wet > 0.3 ? 'piano' : night > 0.5 ? 'ambient' : 'any',
    },
  }
}
