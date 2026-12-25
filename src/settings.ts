// The few settings the player can change. Saved in localStorage; read by the game, the sound graph and the UI.
import { useSyncExternalStore } from 'react'

export type Quality = 'auto' | 'low' | 'medium' | 'high' | 'ultra'
export type SkyKind = 'day' | 'sunset' | 'night' | 'sunrise'
export const SKY_KINDS: SkyKind[] = ['day', 'sunset', 'night', 'sunrise'] // index is the wire value (`sk`, the `weather` event's z): append only
export type Weather = 'clear' | 'rain' | 'snow' | 'mist' | 'storm'
export const WEATHERS: Weather[] = ['clear', 'rain', 'snow', 'mist', 'storm'] // index is the wire value of the `weather` event: append only
export type Season = 'summer' | 'spring' | 'autumn' | 'winter' | 'auto'
export const SEASONS: Season[] = ['summer', 'spring', 'autumn', 'winter', 'auto'] // index is the wire value (`ss` in NetState): append only
/** the audio mix: `music` and `sound` (effects) are the old two sliders; the rest arrived with the audio overhaul and start from the old Sounds level */
export const VOLUMES = ['master', 'music', 'env', 'sound', 'life', 'npc', 'vehicle'] as const
export type VolumeKey = typeof VOLUMES[number]
export interface Settings { quality: Quality; master: number; music: number; sound: number; env: number; life: number; npc: number; vehicle: number; horror: number; look: number; sky: SkyKind; weather: Weather; cycle: boolean; season: Season; autoCam: boolean }

export const DEFAULTS: Settings = { quality: 'auto', master: 1, music: 1, sound: 1, env: 1, life: 1, npc: 1, vehicle: 1, horror: 1, look: 1, sky: 'day', weather: 'clear', cycle: false, season: 'summer', autoCam: true }
export const LOOK_RANGE = [0.4, 2.2] as const
const KEY = 'soothe-settings'
const clamp = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d)

/** anything stored is clamped and whitelisted, so a stale or hand-edited value cannot break the game */
export function clean(raw: unknown): Settings {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    quality: ['low', 'medium', 'high', 'ultra'].includes(o.quality as string) ? o.quality as Quality : 'auto',
    master: clamp(o.master, 0, 1, DEFAULTS.master),
    music: clamp(o.music, 0, 1, DEFAULTS.music),
    sound: clamp(o.sound, 0, 1, DEFAULTS.sound),
    // saves from before the overhaul had one Sounds slider for everything that is not music: the new sliders start there
    env: clamp(o.env, 0, 1, clamp(o.sound, 0, 1, DEFAULTS.env)),
    life: clamp(o.life, 0, 1, clamp(o.sound, 0, 1, DEFAULTS.life)),
    npc: clamp(o.npc, 0, 1, clamp(o.sound, 0, 1, DEFAULTS.npc)),
    vehicle: clamp(o.vehicle, 0, 1, clamp(o.sound, 0, 1, DEFAULTS.vehicle)),
    horror: clamp(o.horror, 0, 1, DEFAULTS.horror), // how hard Nightfall's sudden sounds hit (0 = gentle)
    look: clamp(o.look, LOOK_RANGE[0], LOOK_RANGE[1], DEFAULTS.look),
    sky: o.sky === 'sunset' || o.sky === 'night' || o.sky === 'sunrise' ? o.sky : 'day',
    cycle: o.cycle === true,
    autoCam: o.autoCam !== false, // the camera eases behind you while you walk with the stick (on unless turned off)
    season: SEASONS.includes(o.season as Season) ? o.season as Season : 'summer',
    weather: WEATHERS.includes(o.weather as Weather) ? o.weather as Weather : o.rain === true ? 'rain' : 'clear', // older saves had a rain on/off
  }
}

let cur: Settings = (() => { try { return clean(JSON.parse(localStorage.getItem(KEY) ?? 'null')) } catch { return { ...DEFAULTS } } })()
const subs = new Set<() => void>()

export const getSettings = () => cur
export function setSettings(p: Partial<Settings>) {
  cur = clean({ ...cur, ...p })
  try { localStorage.setItem(KEY, JSON.stringify(cur)) } catch { /* private mode: still applies this visit */ }
  subs.forEach((f) => f())
}
export function onSettings(f: () => void) { subs.add(f); return () => { subs.delete(f) } }
export const useSettings = () => useSyncExternalStore(onSettings, getSettings)

/** the season actually shown: 'auto' follows the calendar month (northern hemisphere), the same on every screen */
export function seasonNow(s: Season, d = new Date()): Exclude<Season, 'auto'> {
  if (s !== 'auto') return s
  const m = d.getMonth()
  return m >= 2 && m <= 4 ? 'spring' : m >= 5 && m <= 7 ? 'summer' : m >= 8 && m <= 10 ? 'autumn' : 'winter'
}
