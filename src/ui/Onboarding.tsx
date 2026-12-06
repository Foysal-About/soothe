import { useState, type ReactNode } from 'react'
import { api, configured } from '../net/client'
import type { Me } from '../net/state'

export const field = 'w-full rounded-2xl border-[3px] border-moss/20 bg-white px-4 py-3 text-base text-moss outline-none transition focus:border-[#5f9a63] focus:ring-4 focus:ring-[#8fbf8a]/30'
export const label = 'mb-1 block text-sm font-semibold text-moss/80'

export function Brand({ tag = 'a cozy game for two' }: { tag?: string }) {
  return (
    <div className="brand mb-6 text-left">
      <svg viewBox="0 0 48 48" className="-mb-1 h-12 w-12 drop-shadow-[0_4px_0_rgba(20,45,28,.5)]" aria-hidden="true"><path d="M24 44V22" stroke="#e8ff7a" strokeWidth="3.5" strokeLinecap="round" fill="none" /><path d="M24 24C24 12 16 7 5 8c0 11 6 17 19 16Z" fill="#8fbf8a" stroke="#2f4a36" strokeWidth="2" /><path d="M24 20c0-9 6-13 19-12 0 10-6 15-19 12Z" fill="#b6e08a" stroke="#2f4a36" strokeWidth="2" /></svg>
      <h1 className="game-logo text-[5rem] font-bold leading-none tracking-tight text-white max-[560px]:text-[4rem]">soothe</h1>
      <p className="mt-3 text-sm font-semibold uppercase tracking-[.28em] text-white/75">{tag}</p>
    </div>
  )
}

export function Card({ title, sub, children }: { title?: string; sub?: string; children: ReactNode }) {
  return (
    <div className="onb grid w-full gap-4 rounded-[32px] border-4 border-[#2f4a36] bg-cream p-6 text-left shadow-[0_8px_0_#1d3023,0_40px_60px_-20px_rgba(10,30,18,.7)] sm:p-8">
      {title && <div>
        <h2 className="font-serif text-[1.7rem] italic leading-tight text-moss">{title}</h2>
        {sub && <p className="mt-1 text-[.95rem] text-moss/70">{sub}</p>}
      </div>}
      {children}
    </div>
  )
}
export const Err = ({ e }: { e: string }) => (e ? <p role="alert" className="rounded-2xl bg-[#f8dcd6] px-4 py-2.5 text-sm text-[#7a2f25]">{e}</p> : null)

/** the green title-screen backdrop shared by the login and home screens */
export const SCRIM = 'bg-[radial-gradient(ellipse_at_50%_20%,rgba(182,224,138,.35),transparent_60%),linear-gradient(to_bottom,rgba(47,90,58,.55),rgba(24,52,34,.88))] backdrop-blur-[6px]'

export type Panel = 'settings' | 'about' | 'characters'
/** Shared title-screen layout: logo and card stack on a phone held upright, sit side by side when there is little height. */
export function Screen({ tag, onPanel, children }: { tag?: string; onPanel: (p: Panel) => void; children: ReactNode }) {
  return (
    <div className="gm absolute inset-0 overflow-y-auto overscroll-contain">
      <div className="flex min-h-full items-center px-4 py-5" style={{ paddingLeft: 'max(clamp(1.25rem, 6vw, 6rem), env(safe-area-inset-left))', paddingRight: 'max(1rem, env(safe-area-inset-right))', paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}>
        <div className="w-full max-w-sm [@media(max-height:500px)]:grid [@media(max-height:500px)]:max-w-3xl [@media(max-height:500px)]:grid-cols-2 [@media(max-height:500px)]:items-center [@media(max-height:500px)]:gap-8">
          <Brand tag={tag} />
          <div className="grid gap-3">
            {children}
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button className="chip !min-h-10 !text-sm" onClick={() => onPanel('characters')}>Characters</button>
              <button className="chip !min-h-10 !text-sm" onClick={() => onPanel('settings')}>Settings</button>
              <button className="chip !min-h-10 !text-sm" onClick={() => onPanel('about')}>About &amp; credits</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/** Username + password. No email. */
export function Login({ onMe, onGuest, onPanel }: { onMe: (m: Me) => void; onGuest: () => void; onPanel: (p: Panel) => void }) {
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [name, setName] = useState(''); const [pw, setPw] = useState('')
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  const go = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true)
    try { onMe(await api(mode === 'up' ? 'register' : 'login', { name, password: pw })) } catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  return (
    <Screen onPanel={onPanel}>
        <Card>
          <div role="tablist" className="grid grid-cols-2 gap-1 rounded-full bg-moss/10 p-1">
            {(['in', 'up'] as const).map((m) => <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => { setMode(m); setErr('') }} className="rounded-full py-2 text-sm font-bold text-moss/70 transition aria-selected:bg-moss aria-selected:text-cream aria-selected:shadow-[0_3px_0_#1d3023]">{m === 'in' ? 'Sign in' : 'New player'}</button>)}
          </div>
          <form onSubmit={go} className="grid gap-3">
            <div><label className={label} htmlFor="u">Player ID</label><input id="u" className={field} value={name} onChange={(e) => setName(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="e.g. sunny" maxLength={20} required /></div>
            <div><label className={label} htmlFor="p">Password</label><input id="p" type="password" className={field} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete={mode === 'up' ? 'new-password' : 'current-password'} minLength={mode === 'up' ? 6 : undefined} required /></div>
            {!configured && <Err e="This build has no Supabase keys yet. Add them to .env.local and restart." />}
            <Err e={err} />
            <button className="cta mt-1 w-full" disabled={busy || !configured}>{busy ? 'One moment…' : mode === 'up' ? 'Create player' : 'Sign in'}</button>
          </form>
          <button className="chip w-full" onClick={onGuest}>Play as guest</button>
        </Card>
    </Screen>
  )
}
