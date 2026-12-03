// Stands in for Supabase Realtime over a BroadcastChannel, so two tabs of one browser can play together without a backend.
// Used by `?dev=bf|gf` and by every build in dummy mode (the default unless VITE_REAL_BACKEND=1). Same surface as `Net` (see NetLike).
import { cleanEvent, cleanState, type Me, type Member, type NetState, type Presence, type ServerMsg } from './state'

export interface NetLike {
  status: Presence; rtt: number
  onMsg?: (m: ServerMsg) => void
  onStatus?: (s: Presence, reason?: string) => void
  send(m: { t: string; s?: NetState; n?: string; d?: unknown }): void
  close(): void
}

type Wire = { from: string; k: 'hi' | 'beat' | 'bye' | 's' | 'e'; member?: Member; re?: boolean; s?: NetState; n?: string; d?: unknown }

export class LoopNet implements NetLike {
  status: Presence = 'connecting'; rtt = 0
  onMsg?: (m: ServerMsg) => void
  onStatus?: (s: Presence, reason?: string) => void
  private bc = new BroadcastChannel('soothe-loop')
  private seen = 0; private known = false; private timer = 0; private shown: Presence = 'offline'
  private me: Member; private code: string
  constructor(me: Member, code: string) {
    this.me = me; this.code = code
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
  private bye = () => this.post({ k: 'bye' })
  private post(w: Omit<Wire, 'from'>) { this.bc.postMessage({ from: this.me.userId, ...w }) }
  private setPresence(p: Presence) { if (p !== this.shown) { this.shown = p; this.onMsg?.({ t: 'presence', status: p, state: null }) } }
  private recv(w: Wire) {
    if (w.from === this.me.userId) return
    this.seen = performance.now()
    if (w.k === 'hi' && w.member) {
      this.known = true; this.onMsg?.({ t: 'partner', partner: { ...w.member, status: 'online' } })
      if (!w.re) this.post({ k: 'hi', member: this.me, re: true }) // answer a hello once; answering the answer loops forever
      this.setPresence('online')
    } else if (w.k === 'beat') { if (this.known) this.setPresence('online') }
    else if (w.k === 'bye') this.setPresence('offline')
    else if (w.k === 's' && w.s) { const s = cleanState(w.s); if (s) this.onMsg?.({ t: 's', s }) } // same filter as the real channel, so a field it drops shows up in dev too
    else if (w.k === 'e') { const e = cleanEvent(w); if (e) this.onMsg?.(e) }
  }
  send(m: { t: string; s?: NetState; n?: string; d?: unknown }) {
    if (m.t === 's') this.post({ k: 's', s: m.s }); else if (m.t === 'e') this.post({ k: 'e', n: m.n, d: m.d })
  }
  close() { this.bye(); clearInterval(this.timer); removeEventListener('pagehide', this.bye); this.bc.close() }
}

/** DEV ONLY: a pretend signed-in couple so the game can start with `?dev=bf` or `?dev=gf` */
export function devMe(role: 'bf' | 'gf', defaultLook: (r: 'bf' | 'gf') => import('../three/humanoid').Look): Me {
  const other = role === 'bf' ? 'gf' : 'bf', mk = (r: 'bf' | 'gf', display: string): Member => ({ userId: `dev-${r}`, display, role: r, appearance: defaultLook(r), status: 'offline', state: null })
  const mine = mk(role, role === 'bf' ? 'Alex' : 'Bea')
  return { user: { id: mine.userId, name: `${role}@dev`, display: mine.display }, world: { id: 'dev', code: 'SOOTHE-DEV000', myRole: role, members: [mine, mk(other, other === 'bf' ? 'Alex' : 'Bea')] } }
}
