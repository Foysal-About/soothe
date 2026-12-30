// The boutique's bookkeeping: what you own, the outfits you saved and how many petals you have spent. Petals are not a
// currency anyone buys: they are earned by playing (star shells, fish, souvenirs, badges, discoveries, friends), counted
// from the progress this device already keeps, so nothing new has to be tracked. Saved in localStorage and, with the real
// backend, mirrored into the account's auth metadata (no table, no migration), like the chosen character.
import { useSyncExternalStore } from 'react'
import { BADGES, getProgress, type Progress } from './progress'
import { ITEMS, WEAR_RE, decodeWear, encodeWear, item, itemIndex, saveWear, savedWear, type Wear } from './character/real/catalog'
import { savedLook, type RedId } from './character/real/looks'

export interface Outfit { name: string; who: RedId; code: string }
export interface ShopState { owned: string[]; outfits: Outfit[]; spent: number; /** the Classic 350 is yours, and how it is painted (motorcycle.ts lookCode) */ moto: boolean; mlook: number }
/** the Classic 350 at the Enfield garage, in petals */
export const MOTO_PRICE = 600
export const MAX_OUTFITS = 12
const KEY = 'soothe-shop'

const isRedId = (v: unknown): v is RedId => v === 'rb' || v === 'rg'
/** whitelist everything read from storage or the account */
export function cleanShop(raw: unknown): ShopState {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const owned = Array.isArray(o.owned) ? [...new Set(o.owned.filter((s): s is string => typeof s === 'string' && itemIndex.has(s)))] : []
  const outfits = (Array.isArray(o.outfits) ? o.outfits : []).slice(0, MAX_OUTFITS).flatMap((f: Record<string, unknown>) =>
    f && isRedId(f.who) && typeof f.code === 'string' && WEAR_RE.test(f.code) ? [{ name: String(f.name ?? 'Outfit').replace(/\p{Cc}/gu, '').slice(0, 24) || 'Outfit', who: f.who, code: f.code }] : [])
  const spent = typeof o.spent === 'number' && isFinite(o.spent) ? Math.max(0, Math.min(1e7, Math.floor(o.spent))) : 0
  const mlook = Number.isInteger(o.mlook) ? Math.max(0, Math.min(15, o.mlook as number)) : 0
  return { owned, outfits, spent, moto: o.moto === true, mlook }
}

let cur: ShopState = (() => { try { return cleanShop(JSON.parse(localStorage.getItem(KEY) ?? 'null')) } catch { return cleanShop(null) } })()
const subs = new Set<() => void>()
/** set by App with the account's sync (real backend only) */
export const shopHooks: { sync: ((wd: unknown) => void) | null } = { sync: null }
let syncT = 0
function set(s: ShopState) {
  cur = s
  try { localStorage.setItem(KEY, JSON.stringify(cur)) } catch { /* private mode: still applies this visit */ }
  subs.forEach((f) => f())
  clearTimeout(syncT); syncT = window.setTimeout(() => shopHooks.sync?.(accountData()), 1500) // one write for a burst of changes
}
export const getShop = () => cur
export const useShop = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, getShop)

/** petals earned so far, from what this device has done */
export function earned(p: Progress = getProgress()) {
  const fish = Math.min(200, Object.values(p.fish).reduce((a, n) => a + n, 0))
  return 800 + p.found.length * 30 + fish * 8 + p.souvenirs.length * 150 + BADGES.filter((b) => b.done(p)).length * 50 + p.finds.length * 20 + p.places.length * 10
    + p.count.talk * 10 + p.count.befriend * 25 + p.count.bloom * 40 + Math.min(40, p.count.photo) * 5
}
export const balance = (p?: Progress) => Math.max(0, earned(p) - cur.spent)
export const owns = (id: string) => item(id).starter || item(id).price <= 0 || cur.owned.includes(id)

export type BuyResult = 'ok' | 'owned' | 'poor'
/** buy an item: once only, never past what you have */
export function buy(id: string): BuyResult {
  if (owns(id)) return 'owned'
  const price = item(id).price
  if (price > balance()) return 'poor'
  set({ ...cur, owned: [...cur.owned, id], spent: cur.spent + price })
  return 'ok'
}
/** everything in an outfit you do not own yet */
export const unowned = (w: Wear) => Object.values(w).flatMap((e) => (e && !owns(ITEMS[e[0]].id) ? [ITEMS[e[0]].id] : []))

export function saveOutfit(name: string, who: RedId, w: Wear): boolean {
  if (cur.outfits.length >= MAX_OUTFITS) return false
  set({ ...cur, outfits: [...cur.outfits, { name: name.trim().slice(0, 24) || `Outfit ${cur.outfits.length + 1}`, who, code: encodeWear(w) }] })
  return true
}
export const deleteOutfit = (i: number) => set({ ...cur, outfits: cur.outfits.filter((_, k) => k !== i) })

/** buy the motorcycle: once, never past what you have */
export function buyMoto(): BuyResult {
  if (cur.moto) return 'owned'
  if (MOTO_PRICE > balance()) return 'poor'
  set({ ...cur, moto: true, spent: cur.spent + MOTO_PRICE })
  return 'ok'
}
/** paint and finish, kept even before buying (it is how the showroom bike is shown) */
export const setMotoLook = (code: number) => { if (code !== cur.mlook) set({ ...cur, mlook: Math.max(0, Math.min(15, Math.floor(code))) }) }

/** what goes into the account: owned ids, spent, outfits, and what each Red body has on */
function accountData() { return { owned: cur.owned, spent: cur.spent, outfits: cur.outfits, moto: cur.moto, mlook: cur.mlook, wear: { rb: encodeWear(savedWear('rb', savedLook('rb'))), rg: encodeWear(savedWear('rg', savedLook('rg'))) } } }
/** call when the outfit on a body changes, so the account copy follows */
export const wearChanged = () => { clearTimeout(syncT); syncT = window.setTimeout(() => shopHooks.sync?.(accountData()), 1500) }

/** on sign-in: join what the account holds with this device (owned items from both, the higher spend, the account's outfits and clothes) */
export function mergeAccount(raw: unknown) {
  if (!raw || typeof raw !== 'object') { shopHooks.sync?.(accountData()); return }
  const r = cleanShop(raw), w = (raw as { wear?: Record<string, unknown> }).wear
  set({ owned: [...new Set([...cur.owned, ...r.owned])], spent: Math.max(cur.spent, r.spent), outfits: r.outfits.length ? r.outfits : cur.outfits, moto: cur.moto || r.moto, mlook: r.moto ? r.mlook : cur.mlook })
  if (w && typeof w === 'object') for (const id of ['rb', 'rg'] as const) { const d = decodeWear(w[id]); if (d) saveWear(id, d) }
}
