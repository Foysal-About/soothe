import { useEffect, useState } from 'react'
import { api } from '../net/client'
import type { Me } from '../net/state'
import { defaultLook, type Role } from '../character/rig'
import { CHARACTERS, charCard, savedChar, type CharId } from '../character/proc/registry'
import { Card, Err, Screen, field, type Panel } from './Onboarding'

interface Props {
  me: Me | null // null = guest
  onMe: (m: Me) => void
  ready: boolean
  error: string
  onPlay: (m: Me | null, guest?: CharId | 'momo') => void
  onAccount: () => void // sign out, or go to sign in for a guest
  onPanel: (p: Panel) => void
}

// typed digits stay as typed; a pasted message ("…join with code 042") gives its last 3-digit group
const pickCode = (v: string) => { const d = v.replace(/\D/g, ''); return d.length <= 3 ? d : (v.match(/\d{3}(?=\D*$)/)?.[0] ?? d.slice(0, 3)) }
const GUEST: ['momo' | CharId, string][] = [['momo', 'Momo'], ...CHARACTERS.map((c): [CharId, string] => [c.id, c.name])]

/** The hub after sign-in: pick a character once, optionally join a partner, then Play. */
export function Home({ me, onMe, ready, error, onPlay, onAccount, onPanel }: Props) {
  const w = me?.world ?? null
  const partner = w?.members.find((m) => m.userId !== me!.user.id) ?? null
  // a signed-in player picks any body; its card's role is the seat it takes (Him and Pip: bf, Her and Prom: gf), Momo walks alone outside the room
  const [pick, setPick] = useState<'momo' | CharId>(() => { const r = w?.myRole ?? (partner?.role === 'bf' ? 'gf' : 'bf'), s = me?.user.cid ?? savedChar(me?.user.id); return s && charCard(s).role === r ? s : r })
  const role: Role | 'momo' = pick === 'momo' ? 'momo' : charCard(pick).role
  const [code, setCode] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [copied, setCopied] = useState(false)
  const [gc, setGc] = useState<'momo' | CharId>('momo')

  // notice the partner joining or taking a role while this screen is open
  useEffect(() => { if (!me) return; let last = JSON.stringify(me); const id = setInterval(() => api('me').then((m) => { const j = JSON.stringify(m); if (j !== last) { last = j; onMe(m) } }).catch(() => {}), 3000); return () => clearInterval(id) }, [me?.user.id, onMe]) // eslint-disable-line react-hooks/exhaustive-deps
  // the partner took my character (or holds it in the room I just joined): move to the free one
  useEffect(() => { if (partner?.role && partner.role === role) setPick(role === 'bf' ? 'gf' : 'bf') }, [partner?.role, role])

  const run = async (fn: () => Promise<Me | void>) => { setErr(''); setBusy(true); try { await fn() } catch (x) { setErr((x as Error).message) } finally { setBusy(false) } }
  const play = () => run(async () => {
    if (!me) return onPlay(null, gc)
    if (role === 'momo') return onPlay(null, 'momo') // Momo walks alone, outside the room
    let m = await api('me').catch(() => me) // fresh: the saved spot may have moved since this screen opened
    if (!m.world) m = await api('world/create', {})
    if (m.world!.myRole !== role) m = await api('world/role', { role, appearance: defaultLook(role) })
    onMe(m); onPlay(m, pick)
  })
  const join = () => run(async () => {
    if (code === w?.code) throw new Error("That's your own room code. Send it to your partner instead.")
    if (w && !partner) await api('world/leave', {}) // alone in my own world: swap it for theirs
    onMe(await api('world/join', { code }).catch(async (x) => { if (w && !partner) onMe(await api('world/create', {})); throw x })) // a wrong code leaves you with a fresh room, not none
    setCode('')
  })
  const copy = () => { if (w) navigator.clipboard?.writeText(w.code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800) }).catch(() => {}) }
  // phones open the share sheet (WhatsApp, Messages…); desktops without it just copy
  const share = () => { if (!w) return; const text = `Come to my soothe world. Sign in at ${location.origin} and join with code ${w.code}`; if (navigator.share) navigator.share({ title: 'soothe', text }).catch(() => {}); else copy() }

  return (
    <Screen tag={me ? `Hi, ${me.user.display}` : 'Guest visit'} onPanel={onPanel}>
        <Card>
          {me ? <>
            <div>
              <span className="mb-1.5 block text-sm font-semibold text-moss/80">Choose your character</span>
              <div className="grid grid-cols-3 gap-2">
                {GUEST.map(([id, n]) => {
                  const r = id === 'momo' ? 'momo' : charCard(id).role, taken = partner?.role === r
                  return <button key={id} aria-pressed={pick === id} disabled={busy || taken} onClick={() => setPick(id)} className="chip !min-h-14 !text-base disabled:cursor-default [&:disabled:not([aria-pressed=true])]:opacity-40">
                    {n}{taken ? ' · taken' : ''}
                  </button>
                })}
              </div>
              {role === 'momo' && <p className="mt-1.5 text-center text-xs text-moss/60">Momo walks alone. Choose another character to play together.</p>}
            </div>
            {partner
              ? <p className="rounded-2xl bg-[#eef5e4] px-4 py-2.5 text-center text-sm font-semibold text-moss">Playing with {partner.display}</p>
              : <div className="grid gap-2 rounded-2xl border-2 border-dashed border-moss/25 bg-[#eef5e4] p-3">
                {w ? <div className="flex items-center justify-between gap-2">
                  <span><span className="block text-[11px] font-semibold uppercase tracking-wider text-moss/60">Your room code · send it to your partner</span><span className="text-lg font-bold tracking-[.14em] text-moss">{w.code}</span></span>
                  <span className="flex shrink-0 gap-1.5">
                    <button className="chip !min-h-9 !px-3 !text-sm" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
                    <button className="chip !min-h-9 !px-3 !text-sm" onClick={share}>Share</button>
                  </span>
                </div> : <button className="chip w-full" disabled={busy} onClick={() => run(async () => onMe(await api('world/create', {})))}>Create a room</button>}
                <label htmlFor="room-code" className="-mb-1 text-sm font-semibold text-moss/80">Have your partner's code? Enter it to join</label>
                <form onSubmit={(e) => { e.preventDefault(); join() }} className="flex gap-2">
                  <input id="room-code" className={`${field} min-w-0 flex-1 !py-2 text-center !text-lg font-bold uppercase tracking-[.3em]`} value={code} onChange={(e) => setCode(pickCode(e.target.value))} placeholder="000" inputMode="numeric" autoComplete="off" />
                  {navigator.clipboard?.readText && <button type="button" className="chip shrink-0 !px-3" disabled={busy} onClick={() => navigator.clipboard.readText().then((t) => setCode(pickCode(t))).catch(() => setErr('Paste was blocked. Long-press the box and choose Paste.'))}>Paste</button>}
                  <button className="chip shrink-0" disabled={busy || code.length !== 3}>Join room</button>
                </form>
              </div>}
          </> : <div>
              <span className="mb-1.5 block text-sm font-semibold text-moss/80">Choose who to play as</span>
              <div className="grid grid-cols-3 gap-2">
                {GUEST.map(([r, n]) => <button key={r} aria-pressed={gc === r} onClick={() => setGc(r)} className="chip !min-h-14 !text-base">{n}</button>)}
              </div>
            </div>}
          <Err e={err} />
          {error
            ? <p role="alert" className="rounded-2xl bg-[#f8dcd6] px-4 py-3 text-sm text-[#7a2f25]">This browser can't show the 3D world: {error}</p>
            : <button className="cta w-full !text-xl" disabled={!ready || busy} onClick={play}>{!ready ? 'Growing the meadow…' : busy ? 'One moment…' : '▶  Play'}</button>}
          <p className="text-center text-xs text-moss/60">WASD or joystick to walk · Shift to jog, hold it to sprint · E to wave · M for the map</p>
          <button className="text-sm font-semibold text-moss/70 underline underline-offset-4 hover:text-moss" onClick={onAccount}>{me ? 'Sign out' : 'Sign in'}</button>
        </Card>
    </Screen>
  )
}
