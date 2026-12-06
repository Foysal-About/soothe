// Supabase backend: auth, private worlds (SQL functions), and a private Realtime channel per world.
// The anon key is public by design. Every rule (membership, two-person limit, roles) is enforced in
// the database (supabase/migrations/0001_soothe.sql); this file only calls it.
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js'
import type { Look, Role } from '../character/rig'
import { COUPLE, checkCouple, localApi, localSignOut } from './local'
import { cleanEvent, cleanState, type Me, type NetState, type Presence, type ServerMsg } from './state'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
/** Dummy (localStorage) accounts unless the build sets VITE_REAL_BACKEND=1 and has Supabase keys. */
export const dummy = import.meta.env.VITE_REAL_BACKEND !== '1'
export const configured = dummy || !!(url && anon)
// supabase-js is fetched only when the real backend is used (its own chunk), so dummy builds never download it
let client: Promise<SupabaseClient> | null = null
const supa = () => (client ??= import('@supabase/supabase-js').then(({ createClient }) => createClient(url || 'http://localhost:54321', anon || 'not-configured', {
  auth: { persistSession: true, autoRefreshToken: true },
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
  const { data, error } = await sb.rpc('my_world')
  if (error) throw new Error(error.message)
  const w = data as RawWorld | null
  const display = (user.user_metadata?.display as string) || (user.email ?? 'Friend').split('@')[0]
  return {
    user: { id: user.id, name: user.email ?? '', display },
    world: w && { id: w.id, code: w.code, myRole: w.my_role, members: w.members.map((m) => ({
      userId: m.user_id, display: m.display, role: m.role, appearance: m.appearance, status: 'offline' as Presence, state: cleanState(m.last_state),
    })) },
  }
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
const idEmail = (id: unknown) => `${String(id ?? '').trim().toLowerCase()}@players.soothe.app`

/** Same call shape the UI always used; each path maps to Supabase auth or one SQL function. */
export async function api(path: string, body?: Record<string, unknown>): Promise<Me> {
  if (dummy) return localApi(path, body)
  if (!configured) throw new Error('Supabase is not set up yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to .env.local.')
  switch (path) {
    case 'register': {
      const id = String(body!.name ?? '').trim().toLowerCase()
      if (!/^[a-z0-9_.-]{3,20}$/.test(id)) throw new Error('Player ID: 3 to 20 letters, numbers, dots, dashes or underscores.')
      if (id in COUPLE) throw new Error('That player ID is taken. Try signing in, or pick another.')
      const { data, error } = await (await supa()).auth.signUp({ email: idEmail(id), password: String(body!.password), options: { data: { display: id } } })
      if (error) throw new Error(friendly(error.message))
      if (!data.session) throw new Error('Sign-up needs "Confirm email" turned off in Supabase Auth settings.')
      return toMe()
    }
    case 'login': {
      const sb = await supa(), id = String(body!.name ?? '').trim().toLowerCase(), raw = String(body!.password)
      // the fixed couple's passwords are shorter than Supabase allows, so they are padded the same way every time
      const password = id in COUPLE ? `soothe-couple:${raw}` : raw
      const { error } = await sb.auth.signInWithPassword({ email: idEmail(id), password })
      if (error && id in COUPLE && /invalid login/i.test(error.message) && (await checkCouple(id, raw))) { // their first sign-in: make the account
        const up = await sb.auth.signUp({ email: idEmail(id), password, options: { data: { display: id[0].toUpperCase() + id.slice(1) } } })
        if (up.error) throw new Error(friendly(up.error.message))
        if (!up.data.session) throw new Error('Sign-up needs "Confirm email" turned off in Supabase Auth settings.')
      } else if (error) throw new Error(friendly(error.message))
      return toMe()
    }
    case 'me': return toMe()
    case 'world/create': return rpc('create_world')
    case 'world/join': return rpc('join_world', { p_code: body!.code })
    case 'world/role': return rpc('set_role', { p_role: body!.role, p_look: body!.appearance })
    case 'world/appearance': return rpc('set_look', { p_look: body!.appearance })
    case 'world/leave': return rpc('leave_world')
  }
  throw new Error('Unknown request')
}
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

  constructor(me: Me) {
    this.me = me
    const w = me.world!
    this.partnerId = w.members.find((m) => m.userId !== me.user.id)?.userId ?? null
    void supa().then((sb) => { if (!this.closed) this.open(sb, w.id) })
    this.saveTimer = window.setInterval(() => void this.flush(), SAVE_MS)
    addEventListener('pagehide', this.onHide); document.addEventListener('visibilitychange', this.onHide)
  }

  private open(sb: SupabaseClient, worldId: string) {
    const me = this.me
    this.sb = sb
    this.ch = sb.channel(`world:${worldId}`, { config: { private: true, broadcast: { self: false }, presence: { key: me.user.id } } })
      .on('broadcast', { event: 's' }, ({ payload }) => { const s = cleanState(payload); if (s) this.onMsg?.({ t: 's', s }) })
      .on('broadcast', { event: 'e' }, ({ payload }) => { const e = cleanEvent(payload); if (e) this.onMsg?.(e) })
      .on('presence', { event: 'sync' }, () => void this.sync())
      .subscribe((st) => {
        if (this.closed) return
        if (st === 'SUBSCRIBED') void this.joined()
        else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT' || st === 'CLOSED') this.set(this.status === 'connecting' ? 'connecting' : 'reconnecting')
      })
  }

  private onHide = () => { if (document.visibilityState !== 'visible') void this.flush() }
  private set(s: Presence, reason?: string) { if (s !== this.status) { this.status = s; this.onStatus?.(s, reason) } }

  // joined, sync and send only run once the channel is open (after SUBSCRIBED), so this.ch is set there
  private async joined() {
    await this.ch!.track({ at: Date.now() })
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

  send(m: { t: string; s?: NetState; n?: string; d?: unknown }) {
    const ch = this.ch; if (this.status !== 'online' || !ch) return
    if (m.t === 's' && m.s) { this.latest = m.s; this.dirty = true; void ch.send({ type: 'broadcast', event: 's', payload: m.s }) }
    else if (m.t === 'e') void ch.send({ type: 'broadcast', event: 'e', payload: { n: m.n, d: m.d } })
  }

  /** save the latest position to the database so the world remembers it (clamped server-side) */
  private async flush() {
    if (!this.dirty || !this.latest) return
    this.dirty = false
    const s = this.latest
    await this.sb?.rpc('save_state', { p_state: { x: s.x, y: s.y, z: s.z, yaw: s.yaw, po: s.po, kb: s.kb ?? 0, ke: s.ke ?? 0 } })
  }

  close() {
    this.closed = true
    clearInterval(this.saveTimer); clearTimeout(this.grace)
    removeEventListener('pagehide', this.onHide); document.removeEventListener('visibilitychange', this.onHide)
    void this.flush().finally(() => { if (this.ch) void this.sb?.removeChannel(this.ch) })
  }
}
