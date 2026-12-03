// The few settings the player can change. Saved in localStorage; read by the game, the sound graph and the UI.
import { useSyncExternalStore } from 'react'

export type Quality = 'auto' | 'low' | 'high'
export type SkyKind = 'day' | 'sunset' | 'night'
export interface Settings { quality: Quality; music: number; sound: number; look: number; sky: SkyKind; rain: boolean }

export const DEFAULTS: Settings = { quality: 'auto', music: 1, sound: 1, look: 1, sky: 'day', rain: false }
export const LOOK_RANGE = [0.4, 2.2] as const
const KEY = 'soothe-settings'
const clamp = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d)

/** anything stored is clamped and whitelisted, so a stale or hand-edited value cannot break the game */
export function clean(raw: unknown): Settings {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    quality: o.quality === 'low' || o.quality === 'high' ? o.quality : 'auto',
    music: clamp(o.music, 0, 1, DEFAULTS.music),
    sound: clamp(o.sound, 0, 1, DEFAULTS.sound),
    look: clamp(o.look, LOOK_RANGE[0], LOOK_RANGE[1], DEFAULTS.look),
    sky: o.sky === 'sunset' || o.sky === 'night' ? o.sky : 'day',
    rain: o.rain === true,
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
