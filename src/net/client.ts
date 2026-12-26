// Supabase backend: auth, private worlds (SQL functions), and a private Realtime channel per world.
// The anon key is public by design. Every rule (membership, two-person limit, roles) is enforced in
// the database (supabase/migrations/0001_soothe.sql); this file only calls it.
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js'
import type { Look, Role } from '../character/rig'
import { localApi, localSignOut } from './local'
import { cleanEvent, cleanState, type Me, type NetState, type Presence, type ServerMsg } from './state'
import { cleanFarmMsg } from '../farm/state'
import { isCharId, type CharId } from '../character/charIds'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
/** Dummy (localStorage) accounts unless the build sets VITE_REAL_BACKEND=1 and has Supabase keys. */
export const dummy = import.meta.env.VITE_REAL_BACKEND !== '1'
export const configured = dummy || !!(url && anon)
// supabase-js is fetched only when the real backend is used (its own chunk), so dummy builds never download it
let client: Promise<SupabaseClient> | null = null
const supa = () => (client ??= import('@supabase/supabase-js').then(({ createClient }) => createClient(url || 'http://localhost:54321', anon || 'not-configured', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' }, // Google comes back with ?code=, exchanged once by supabase-js
  realtime: { params: { eventsPerSecond: 25 } },
})))
/** is someone signed in on this device already? (real backend; the dummy backend answers through api('me')) */
export const hasSession = async () => !!(await (await supa()).auth.getSession()).data.session

interface RawMember { user_id: string; display: string; role: Role | null; appearance: Look | null; last_state: unknown }
interface RawWorld { id: string; code: string; my_role: Role | null; members: RawMember[] }

async function toMe(): Promise<Me> {
  const sb = await supa()
  const { data: { user } } = await sb.auth.getUser()
  if (!user) throw new Error('Please sign in.')
  const [{ data, error }, prof] = await Promise.all([sb.rpc('my_world'), sb.rpc('my_profile')])
  if (error) throw new Error(error.message)
  const w = data as RawWorld | null
  // before migration 0006 there is no profile function: every account then counts as named. Any other failure is a real error,
  // or a network blip would let a new Google player skip choosing a username.
  const missing = prof.error && (prof.error.code === 'PGRST202' || /my_profile/.test(prof.error.message))
  if (prof.error && !missing) throw new Error(prof.error.message)
  const pr = prof.error ? null : prof.data as { username: string | null; display: string; avatar_url: string | null }
  const cid = user.user_metadata?.cid
  const display = pr?.username || pr?.display || (user.user_metadata?.display as string) || (user.email ?? 'Friend').split('@')[0]
  return {
    user: { id: user.id, name: user.email ?? '', display, username: pr ? pr.username : display, avatar: pr?.avatar_url ?? null, cid: isCharId(cid) ? cid : null, wd: user.user_metadata?.wd ?? null },
    world: w && { id: w.id, code: w.code, myRole: w.my_role, members: w.members.map((m) => ({
      userId: m.user_id, display: m.display, role: m.role, appearance: m.appearance, status: 'offline' as Presence, state: cleanState(m.last_state),
    })) },
  }
}

/** call a SQL function and hand back its JSON as is (the shared journal; the caller cleans it) */
export async function rpcData(fn: string, args?: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await (await supa()).rpc(fn, args)
  if (error) throw new Error(error.message)
  if (data && typeof data === 'object' && !Array.isArray(data) && 'error' in data) throw new Error(String((data as { error: unknown }).error))
  return data
}
async function rpc(fn: string, args?: Record<string, unknown>) {
  const { data, error } = await (await supa()).rpc(fn, args)
  if (error) throw new Error(error.message)
  if (data && typeof data === 'object' && 'error' in data) throw new Error((data as { error: string }).error)
  return toMe()
}

const friendly = (m: string) =>
  /invalid login/i.test(m) ? "That player ID and password don't match." :
  /already registered/i.test(m) ? 'That player ID is taken. Try signing in, or pick another.' :
  /password/i.test(m) && /6|short|weak/i.test(m) ? 'Please use a password with at least 6 characters.' : m
/** Players sign in with an ID, not an email; Supabase auth still wants an email, so the ID is wrapped in a fixed fake domain. */
// prom and joy were once a reserved couple; their old emails may still be blocked by a database trigger (see 0005), so they sign in under another domain
const idEmail = (id: unknown) => { const v = String(id ?? '').trim().toLowerCase(); return `${v}@${v === 'prom' || v === 'joy' ? 'free.' : ''}players.soothe.app` }

/** Same call shape the UI always used; each path maps to Supabase auth or one SQL function. */
export async function api(path: string, body?: Record<string, unknown>): Promise<Me> {
  if (dummy) return localApi(path, body)
  if (!configured) throw new Error('Supabase is not set up yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.local.')
  switch (path) {
    case 'register': {
      const id = String(body!.name ?? '').trim().toLowerCase()
      if (!/^[a-z0-9_.-]{3,20}$/.test(id)) throw new Error('Player ID: 3 to 20 letters, numbers, dots, dashes or underscores.')
      const { data, error } = await (await supa()).auth.signUp({ email: idEmail(id), password: String(body!.password), options: { data: { display: id } } })
      if (error) throw new Error(friendly(error.message))
      if (!data.session) throw new Error('Sign-up needs "Confirm email" turned off in Supabase Auth settings.')
      return toMe()
    }
    case 'login': {
      const id = String(body!.name ?? '').trim().toLowerCase()
      const { error } = await (await supa()).auth.signInWithPassword({ email: idEmail(id), password: String(body!.password) })
      if (error) throw new Error(friendly(error.message))
      return toMe()
    }
    case 'me': return toMe()
    case 'profile/username': return rpc('set_username', { p_name: body!.name })
    case 'world/create': return rpc('create_world')
    case 'world/join': return rpc('join_world', { p_code: body!.code })
    case 'world/role': return rpc('set_role', { p_role: body!.role, p_look: body!.appearance })
    case 'world/appearance': return rpc('set_look', { p_look: body!.appearance })
    case 'world/leave': return rpc('leave_world')
  }
  throw new Error('Unknown request')
}
/** Google sign-in: leaves the page for Google and returns to this address with a code that supabase-js trades for a session */
export async function signInWithGoogle() {
  const { error } = await (await supa()).auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: 'select_account' } } })
  if (error) throw new Error(error.message)
}
/** what Google or Supabase said if the round trip failed or was cancelled (read once, then removed from the address bar) */
export function oauthError(): string {
  const q = new URLSearchParams(location.search), h = new URLSearchParams(location.hash.replace(/^#/, ''))
  const code = q.get('error') ?? h.get('error'); if (!code) return ''
  const desc = q.get('error_description') ?? h.get('error_description') ?? ''
  history.replaceState(null, '', location.pathname)
  return code === 'access_denied' || /denied|cancel/i.test(desc) ? 'Sign-in was cancelled. Whenever you are ready.' : `Google sign-in did not work${desc ? `: ${desc.replace(/\+/g, ' ')}` : '.'} Please try again.`
}
/** keep the chosen body with the account (auth user metadata, no table), so another device starts as the same character */
export function rememberChar(cid: CharId) { if (!dummy && configured) void supa().then((sb) => sb.auth.updateUser({ data: { cid } })).catch(() => {}) }
/** keep the boutique's wardrobe with the account the same way (owned items, outfits, petals spent, what each Red body wears) */
export function rememberWardrobe(wd: unknown) { if (!dummy && configured) void supa().then((sb) => sb.auth.updateUser({ data: { wd } })).catch(() => {}) }
/** tell the app when the session ends elsewhere (expired, signed out in another tab) */
export async function onSignedOut(f: () => void) { if (!dummy) (await supa()).auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') f() }) }
export const signOut = async () => { if (dummy) return localSignOut(); await (await supa()).auth.signOut() }

/* ---------------- realtime ---------------- */
const GRACE_MS = 12000
const SAVE_MS = 3000

/**
 * One private channel per world ("world:<id>"). Broadcast carries movement and events, Presence says who
 * is here. supabase-js rejoins on its own; we translate its states into the same Presence values the UI uses.
 */
export class Net {
  status: Presence = 'connecting'
  onMsg?: (m: ServerMsg) => void
  onStatus?: (s: Presence, reason?: string) => void
  private ch: RealtimeChannel | null = null; private sb: SupabaseClient | null = null
  private me: Me
  private partnerId: string | null
  private partnerHere = false; private partnerShown: Presence = 'offline'
  private grace = 0; private saveTimer = 0
  private latest: NetState | null = null; private dirty = false; private closed = false
  private tab = Math.random().toString(36).slice(2); private at = 0 // this window, and when it joined: a newer window of the same account wins

  constructor(me: Me) {
    this.me = me
    const w = me.world!
    this.partnerId = w.members.find((m) => m.userId !== me.user.id)?.userId ?? null
    void supa().then((sb) => { if (!this.closed) void this.open(sb, w.id) })
    this.saveTimer = window.setInterval(() => void this.flush(), SAVE_MS)
    addEventListener('pagehide', this.onHide); document.addEventListener('visibilitychange', this.onHide)
  }

  private async open(sb: SupabaseClient, worldId: string) {
    const me = this.me
    this.sb = sb
    // a channel with this topic may still be leaving (Home, then Play again): supabase-js would hand it back already subscribed
    for (const c of sb.getChannels()) if (c.topic === `realtime:world:${worldId}`) await sb.removeChannel(c)
    if (this.closed) return
    const ch: RealtimeChannel = this.ch = sb.channel(`world:${worldId}`, { config: { private: true, broadcast: { self: false }, presence: { key: me.user.id } } })
      .on('broadcast', { event: 's' }, ({ payload }) => { const s = cleanState(payload); if (s) this.onMsg?.({ t: 's', s }) })
      .on('broadcast', { event: 'e' }, ({ payload }) => { const e = cleanEvent(payload); if (e) this.onMsg?.(e) })
      .on('broadcast', { event: 'f' }, ({ payload }) => { const f = cleanFarmMsg(payload); if (f) this.onMsg?.({ t: 'f', f }) })
      .on('presence', { event: 'sync' }, () => void this.sync())
      .subscribe((st) => {
        if (this.closed) return
        if (this.closed || this.ch !== ch) return
        if (st === 'SUBSCRIBED') void this.joined()
        else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT' || st === 'CLOSED') this.set(this.status === 'connecting' ? 'connecting' : 'reconnecting')
        // errors and timeouts rejoin by themselves; a closed channel (say the token expired while the tab slept) never does, so open a new one
        if (st === 'CLOSED') setTimeout(() => { if (!this.closed && this.ch === ch) void this.open(sb, worldId) }, 2000)
      })
  }

  private onHide = () => { if (document.visibilityState !== 'visible') void this.flush() }
  private set(s: Presence, reason?: string) { if (s !== this.status) { this.status = s; this.onStatus?.(s, reason) } }

  // joined, sync and send only run once the channel is open (after SUBSCRIBED), so this.ch is set there
  private async joined() {
    this.at = Date.now()
    try { await this.ch!.track({ at: this.at, tab: this.tab }) } catch { /* presence comes back on the next sync; play goes on */ }
    let fresh = this.me
    try { fresh = await toMe(); this.me = fresh } catch { /* keep what we had */ }
    const w = fresh.world!
    const mine = w.members.find((m) => m.userId === fresh.user.id)!, other = w.members.find((m) => m.userId !== fresh.user.id) ?? null
    this.partnerId = other?.userId ?? null
    this.partnerHere = !!this.partnerId && this.partnerId in this.ch!.presenceState()
    this.partnerShown = this.partnerHere ? 'online' : 'offline'
    this.onMsg?.({ t: 'welcome', me: mine, partner: other && { ...other, status: this.partnerShown }, code: w.code })
    this.set('online')
  }

  private async sync() {
    if (this.closed) return
    // the same account opened in a newer window or device: that one takes over, this one goes quiet (no sending, no saving)
    const mine = (this.ch!.presenceState()[this.me.user.id] ?? []) as unknown as { at?: number; tab?: string }[]
    if (this.at && mine.some((p) => p.tab && p.tab !== this.tab && (p.at ?? 0) > this.at)) { this.set('offline', 'kicked'); this.close(false); return }
    const here = !!this.partnerId && this.partnerId in this.ch!.presenceState()
    if (!this.partnerId || (here && !this.me.world!.members.find((m) => m.userId === this.partnerId)?.role)) { // partner just arrived or chose a role: refresh who they are
      try { this.me = await toMe(); const p = this.me.world!.members.find((m) => m.userId !== this.me.user.id); if (p) { this.partnerId = p.userId; this.onMsg?.({ t: 'partner', partner: { ...p, status: here ? 'online' : 'offline' } }) } } catch { /* next sync retries */ }
    }
    if (here === this.partnerHere) return
    this.partnerHere = here
    clearTimeout(this.grace)
    if (here) { this.partnerShown = 'online'; this.onMsg?.({ t: 'presence', status: 'online', state: null }) }
    else { // dropped: keep their character where it was, "reconnecting" first, "away" only after the grace period
      this.partnerShown = 'reconnecting'; this.onMsg?.({ t: 'presence', status: 'reconnecting', state: null })
      this.grace = window.setTimeout(() => { if (!this.partnerHere) { this.partnerShown = 'offline'; this.onMsg?.({ t: 'presence', status: 'offline', state: null }) } }, GRACE_MS)
    }
  }

  send(m: { t: string; s?: NetState; n?: string; d?: unknown; f?: unknown }) {
    if (this.closed) return
    if (m.t === 's' && m.s) { this.latest = m.s; this.dirty = true } // saved over HTTP every few seconds, even while the channel is down
    const ch = this.ch; if (this.status !== 'online' || !ch) return
    const drop = () => {} // a send that fails (socket mid-reconnect) is simply lost: the next state message supersedes it
    if (m.t === 's' && m.s) ch.send({ type: 'broadcast', event: 's', payload: m.s }).catch(drop)
    else if (m.t === 'e') ch.send({ type: 'broadcast', event: 'e', payload: { n: m.n, d: m.d } }).catch(drop)
    else if (m.t === 'f') ch.send({ type: 'broadcast', event: 'f', payload: m.f }).catch(drop)
  }

  /** save the latest position to the database so the world remembers it (clamped server-side) */
  private async flush() {
    if (!this.dirty || !this.latest) return
    this.dirty = false
    const s = this.latest
    const r = await Promise.resolve(this.sb?.rpc('save_state', { p_state: { x: s.x, y: s.y, z: s.z, yaw: s.yaw, po: s.po, kb: s.kb ?? 0, sg: s.sg, bt: s.bt, bp: s.bp, bd: s.bd, ct: s.ct, cx: s.cx, cz: s.cz, cw: s.cw, yt: s.yt, yx: s.yx, yz: s.yz, yw: s.yw, ch: s.ch, fl: s.fl, jc: s.jc } })).catch((e: unknown) => ({ error: e })) // before 0007 runs the server keeps only the position
    if (r?.error && this.latest === s) this.dirty = true // offline or refused: try again on the next tick, never throw into the game
  }

  /** save once more (unless another window took over) and leave the channel */
  close(save = true) {
    if (save) void this.flush()
    this.closed = true; this.status = 'offline'
    clearInterval(this.saveTimer); clearTimeout(this.grace)
    removeEventListener('pagehide', this.onHide); document.removeEventListener('visibilitychange', this.onHide)
    if (this.ch) void this.sb?.removeChannel(this.ch)
  }
}
