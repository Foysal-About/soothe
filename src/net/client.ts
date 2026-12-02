import type { Look, Role } from '../three/humanoid'

export type Presence = 'connecting' | 'online' | 'reconnecting' | 'offline'
export interface NetState { x: number; y: number; z: number; yaw: number; sp: number; run: number; po: 'stand' | 'crouch' | 'sit' | 'lie'; em: string | null; ed: number; ei: number; br: number }
export interface Member { userId: number; display: string; role: Role | null; appearance: Look | null; status: Presence; state: NetState | null }
export interface Me { user: { id: number; name: string; display: string }; world: { code: string; members: Member[]; myRole: Role | null } | null; token?: string }

const KEY = 'soothe.token'
export const token = {
  get: () => { try { return localStorage.getItem(KEY) } catch { return null } },
  set: (t: string | null) => { try { t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY) } catch { /* private mode */ } },
}

export async function api<T = Me>(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<T> {
  const t = token.get()
  const r = await fetch(`/api/${path}`, { method, headers: { 'content-type': 'application/json', ...(t ? { authorization: `Bearer ${t}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(j.error ?? 'Something went wrong. Please try again.'), { status: r.status })
  return j
}

export interface Welcome { t: 'welcome'; me: Member; partner: Member | null; code: string }
export type ServerMsg =
  | Welcome
  | { t: 'presence'; status: Presence; state: NetState | null }
  | { t: 'partner'; partner: Member }
  | { t: 's'; s: NetState }
  | { t: 'e'; n: string; d: { x?: number; z?: number } }
  | { t: 'q'; c: number }
  | { t: 'kicked' }

/** One realtime connection that heals itself: backoff reconnect plus a heartbeat watchdog. */
export class Net {
  status: Presence = 'connecting'
  rtt = 0
  onMsg?: (m: ServerMsg) => void
  onStatus?: (s: Presence, reason?: string) => void
  private ws: WebSocket | null = null
  private tries = 0; private closed = false; private lastQ = 0
  private timers: number[] = []

  private tok: string
  constructor(tok: string) { this.tok = tok; this.open() }

  private set(s: Presence, reason?: string) { if (s !== this.status) { this.status = s; this.onStatus?.(s, reason) } }

  private open() {
    if (this.closed) return
    const ws = (this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`))
    ws.onopen = () => { ws.send(JSON.stringify({ t: 'auth', token: this.tok })); this.lastQ = performance.now() }
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data) as ServerMsg
      if (m.t === 'welcome') { this.tries = 0; this.set('online') }
      else if (m.t === 'q') { this.rtt = performance.now() - m.c; this.lastQ = performance.now(); return }
      else if (m.t === 'kicked') { this.closed = true; this.set('offline', 'kicked') }
      this.onMsg?.(m)
    }
    ws.onclose = (e) => {
      clearInterval(beat)
      if (this.ws !== ws || this.closed) return
      if (e.code === 4403 || e.code === 4401) { this.closed = true; this.set('offline', 'denied'); return }
      this.set(this.tries === 0 && this.status === 'connecting' ? 'connecting' : 'reconnecting')
      const wait = Math.min(5000, 400 * 2 ** this.tries++)
      this.timers.push(window.setTimeout(() => this.open(), wait))
    }
    ws.onerror = () => ws.close()
    // watchdog: if the server stops answering pings the link is half-dead, so recycle it
    const beat = window.setInterval(() => {
      if (this.ws !== ws || ws.readyState !== 1) return
      ws.send(JSON.stringify({ t: 'p', c: performance.now() }))
      if (performance.now() - this.lastQ > 10000) ws.close()
    }, 4000)
    this.timers.push(beat)
  }

  send(m: unknown) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  get open_() { return this.ws?.readyState === 1 }
  close() { this.closed = true; this.timers.forEach((t) => { clearTimeout(t); clearInterval(t) }); this.ws?.close(1000) }
}
