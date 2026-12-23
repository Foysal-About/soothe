// The journal a couple shares: short pages either of you writes, stored with the world (0008_journal.sql, or this
// browser's storage in the dummy backend). Read on open and when the partner says they wrote (the `jnote` event, which
// carries no text), so Realtime never carries the words and the database is read only when something changed.
import { useSyncExternalStore } from 'react'
import { dummy, rpcData } from './client'
import { localJournal } from './local'

export interface JNote { id: number; body: string; at: number; mine: boolean; by: string }
interface View { notes: JNote[]; unread: boolean; busy: boolean; error: string }

/** whatever came back, as clean pages (newest first, at most 100) */
export function cleanNotes(raw: unknown): JNote[] {
  if (!Array.isArray(raw)) return []
  return raw.slice(0, 100).flatMap((n) => {
    const o = (n && typeof n === 'object' ? n : {}) as Record<string, unknown>
    if (typeof o.id !== 'number' || typeof o.body !== 'string' || !o.body.trim()) return []
    return [{ id: o.id, body: o.body.slice(0, 280), at: typeof o.at === 'number' ? o.at : 0, mine: o.mine === true, by: String(o.by ?? 'Friend').slice(0, 40) }]
  })
}

let view: View = { notes: [], unread: false, busy: false, error: '' }
const subs = new Set<() => void>()
const set = (p: Partial<View>) => { view = { ...view, ...p }; subs.forEach((f) => f()) }
export const useJournal = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => view)
/** told after I write, so the partner's screen can fetch (Multiplayer sets it to emit `jnote`) */
export const journalHooks = { wrote: () => {} }

const call = async (op: 'list' | 'add' | 'delete', arg?: string | number) =>
  cleanNotes(dummy ? localJournal(op, arg) : await rpcData(op === 'list' ? 'world_journal' : op === 'add' ? 'add_note' : 'delete_note', op === 'list' ? undefined : op === 'add' ? { p_body: arg } : { p_id: arg }))

async function run(op: 'list' | 'add' | 'delete', arg?: string | number) {
  set({ busy: true, error: '' })
  try { set({ notes: await call(op, arg), busy: false }); return true }
  catch (e) { set({ busy: false, error: e instanceof Error ? e.message : 'The journal could not be reached.' }); return false }
}
export const refreshJournal = () => run('list')
export async function addPage(body: string) { const ok = await run('add', body); if (ok) journalHooks.wrote(); return ok }
export async function removePage(id: number) { if (await run('delete', id)) journalHooks.wrote() }
/** the partner wrote (or took out) a page */
export function partnerWrote() { void refreshJournal().then(() => set({ unread: true })) }
export const markRead = () => { if (view.unread) set({ unread: false }) }
/** leaving the world: forget the pages on this screen */
export const clearJournal = () => set({ notes: [], unread: false, error: '' })
