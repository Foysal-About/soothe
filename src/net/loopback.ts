// Stands in for Supabase Realtime over a BroadcastChannel, so two tabs of one browser can play together without a backend.
// Used by `?dev=bf|gf` and by every build in dummy mode (the default unless VITE_REAL_BACKEND=1). Same surface as `Net` (see NetLike).
import { cleanEvent, cleanState, type Me, type Member, type NetState, type Presence, type ServerMsg } from './state'
import { cleanFarmMsg } from '../farm/state'

export interface NetLike {
  status: Presence
  onMsg?: (m: ServerMsg) => void
  onStatus?: (s: Presence, reason?: string) => void
  send(m: { t: string; s?: NetState; n?: string; d?: unknown; f?: unknown }): void
  close(): void
}

type Wire = { from: string; code?: string; tab?: string; k: 'hi' | 'beat' | 'bye' | 's' | 'e' | 'f'; member?: Member; re?: boolean; s?: NetState; n?: string; d?: unknown; f?: unknown }

export class LoopNet implements NetLike {
  status: Presence = 'connecting'
  onMsg?: (m: ServerMsg) => void
  onStatus?: (s: Presence, reason?: string) => void
  private bc = new BroadcastChannel('soothe-loop')
  private tab = Math.random().toString(36).slice(2); private closed = false
  private seen = 0; private known = false; private timer = 0; private shown: Presence = 'offline'
  private me: Member; private code: string
  private persist?: (s: NetState) => void; private latest: NetState | null = null; private saveTimer = 0
  /** persist: saves my latest state every 3 s and when the page hides, so the next sign-in starts where I left off */
  constructor(me: Member, code: string, persist?: (s: NetState) => void) {
    this.me = me; this.code = code; this.persist = persist
    if (persist) { this.saveTimer = window.setInterval(this.flush, 3000); document.addEventListener('visibilitychange', this.flush) }
    this.bc.onmessage = (e) => this.recv(e.data as Wire)
    setTimeout(() => {
      this.status = 'online'; this.onStatus?.('online')
      this.onMsg?.({ t: 'welcome', me: this.me, partner: null, code: this.code })
      this.post({ k: 'hi', member: this.me })
    }, 0)
    this.timer = window.setInterval(() => {
      this.post({ k: 'beat' })
      if (this.shown === 'online' && performance.now() - this.seen > 3000) this.setPresence('offline')
    }, 1000)
    addEventListener('pagehide', this.bye)
  }
  private bye = () => { this.flush(); this.post({ k: 'bye' }) }
  private flush = () => { if (this.latest) { this.persist?.(this.latest); this.latest = null } }
  private post(w: Omit<Wire, 'from'>) { if (!this.closed) this.bc.postMessage({ from: this.me.userId, code: this.code, tab: this.tab, ...w }) }
  private setPresence(p: Presence) { if (p !== this.shown) { this.shown = p; this.onMsg?.({ t: 'presence', status: p, state: null }) } }
  private recv(w: Wire) {
    if (w.code !== undefined && w.code !== this.code) return // another room in this browser
    if (w.from === this.me.userId) { // the same account opened in a newer tab: that one takes over, this one goes quiet
      if (w.k === 'hi' && !w.re && w.tab && w.tab !== this.tab) { this.status = 'offline'; this.onStatus?.('offline', 'kicked'); this.close(false) }
      return
    }
    this.seen = performance.now()
    if (w.k === 'hi' && w.member) {
      this.known = true; this.onMsg?.({ t: 'partner', partner: { ...w.member, status: 'online' } })
      if (!w.re) this.post({ k: 'hi', member: this.me, re: true }) // answer a hello once; answering the answer loops forever
      this.setPresence('online')
    } else if (w.k === 'beat') { if (this.known) this.setPresence('online') }
    else if (w.k === 'bye') this.setPresence('offline')
    else if (w.k === 's' && w.s) { const s = cleanState(w.s); if (s) this.onMsg?.({ t: 's', s }) } // same filter as the real channel, so a field it drops shows up in dev too
    else if (w.k === 'e') { const e = cleanEvent(w); if (e) this.onMsg?.(e) }
    else if (w.k === 'f') { const f = cleanFarmMsg(w.f); if (f) this.onMsg?.({ t: 'f', f }) }
  }
  send(m: { t: string; s?: NetState; n?: string; d?: unknown; f?: unknown }) {
    if (m.t === 's') { this.post({ k: 's', s: m.s }); if (m.s) this.latest = m.s } else if (m.t === 'e') this.post({ k: 'e', n: m.n, d: m.d }); else if (m.t === 'f') this.post({ k: 'f', f: m.f })
  }
  close(save = true) { if (this.closed) return; if (save) this.bye(); this.closed = true; clearInterval(this.timer); if (this.persist) { clearInterval(this.saveTimer); document.removeEventListener('visibilitychange', this.flush) } removeEventListener('pagehide', this.bye); this.bc.close() }
}

/** DEV ONLY: a pretend signed-in couple so the game can start with `?dev=bf` or `?dev=gf` */
export function devMe(role: 'bf' | 'gf', defaultLook: (r: 'bf' | 'gf') => import('../character/rig').Look): Me {
  const other = role === 'bf' ? 'gf' : 'bf', mk = (r: 'bf' | 'gf', display: string): Member => ({ userId: `dev-${r}`, display, role: r, appearance: defaultLook(r), status: 'offline', state: null })
  const mine = mk(role, role === 'bf' ? 'Alex' : 'Bea')
  return { user: { id: mine.userId, name: `${role}@dev`, display: mine.display }, world: { id: 'dev', code: '000', myRole: role, members: [mine, mk(other, other === 'bf' ? 'Alex' : 'Bea')] } }
}
