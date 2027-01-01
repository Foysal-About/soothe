import { useState, type ReactNode } from 'react'
import { api, configured, dummy, signInWithGoogle } from '../net/client'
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

export type Panel = 'settings' | 'about' | 'characters' | 'dress' | 'horror'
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
              <button className="chip !min-h-10 !text-sm" onClick={() => onPanel('horror')} title="Silent Maze: first-person horror survival">Silent Maze · Horror</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

const GoogleG = () => (
  <svg viewBox="0 0 48 48" className="h-6 w-6" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" /><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.2 5.5-4.7 7.2l7.6 5.9c4.4-4.1 6.9-10.1 6.9-17.6z" /><path fill="#FBBC05" d="M10.5 28.7a14.500 14.500 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.600l7.900-6.100z" /><path fill="#34A853" d="M24 48c6.500 0 11.900-2.100 15.900-5.800l-7.600-5.900c-2.100 1.400-4.900 2.300-8.300 2.300-6.300 0-11.600-4.100-13.500-9.800l-7.900 6.100C6.500 42.600 14.600 48 24 48z" /></svg>
)

/** the legacy player-ID form (offline dev builds, and old accounts on the real backend) */
function IdForm({ onMe }: { onMe: (m: Me) => void }) {
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [name, setName] = useState(''); const [pw, setPw] = useState('')
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  const go = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true)
    try { onMe(await api(mode === 'up' ? 'register' : 'login', { name, password: pw })) } catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="grid gap-3">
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
    </div>
  )
}

/** Real backend: one Continue with Google button. Offline dev build: the old local player-ID form. */
export function Login({ onMe, onGuest, onPanel, notice = '' }: { onMe: (m: Me) => void; onGuest: () => void; onPanel: (p: Panel) => void; notice?: string }) {
  const [err, setErr] = useState(notice); const [busy, setBusy] = useState(false)
  const google = async () => { setErr(''); setBusy(true); try { await signInWithGoogle() } catch (x) { setErr((x as Error).message); setBusy(false) } } // on success the page leaves for Google
  return (
    <Screen tag="a calm world for two" onPanel={onPanel}>
      <Card title={dummy ? undefined : 'Welcome'} sub={dummy ? undefined : 'One tap and you are in. No passwords.'}>
        {dummy ? <>
          <p className="rounded-2xl bg-[#eef5e4] px-4 py-2 text-xs text-moss/75">Offline build: accounts stay in this browser. The real game signs in with Google.</p>
          <IdForm onMe={onMe} />
        </> : <>
          <button className="cta flex w-full items-center justify-center gap-3 !bg-white !text-moss" disabled={busy || !configured} onClick={google}><GoogleG />{busy ? 'Opening Google…' : 'Continue with Google'}</button>
          {!configured && <Err e="This build has no Supabase keys yet. Add them to .env.local and restart." />}
          <Err e={err} />
          <details className="text-sm text-moss/70">
            <summary className="cursor-pointer select-none text-center font-semibold underline underline-offset-4">I have an old player ID</summary>
            <div className="mt-3"><IdForm onMe={onMe} /></div>
          </details>
        </>}
        <button className="chip w-full" onClick={onGuest}>Play as guest</button>
      </Card>
    </Screen>
  )
}

/** First sign-in only: just a username. The Google name and picture are shown, never asked for. */
export function UsernameSetup({ me, onMe, onPanel, onSignOut }: { me: Me; onMe: (m: Me) => void; onPanel: (p: Panel) => void; onSignOut: () => void }) {
  const [name, setName] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  const clean = name.trim().toLowerCase(), ok = /^[a-z0-9_.-]{3,20}$/.test(clean)
  const go = async (e: React.FormEvent) => {
    e.preventDefault(); if (!ok) return setErr('Use 3 to 20 letters, numbers, dots, dashes or underscores.')
    setErr(''); setBusy(true)
    try { onMe(await api('profile/username', { name: clean })) } catch (x) { setErr((x as Error).message); setBusy(false) }
  }
  return (
    <Screen tag="one last thing" onPanel={onPanel}>
      <Card title="Pick a username" sub="This is the name your partner will see. You only do this once.">
        <div className="flex items-center gap-3 rounded-2xl bg-[#eef5e4] px-3 py-2">
          {me.user.avatar ? <img src={me.user.avatar} alt="" referrerPolicy="no-referrer" className="h-10 w-10 rounded-full" /> : <span className="grid h-10 w-10 place-items-center rounded-full bg-moss font-bold text-cream" aria-hidden>{me.user.display.slice(0, 1).toUpperCase()}</span>}
          <span className="text-sm font-semibold text-moss">{me.user.display}</span>
        </div>
        <form onSubmit={go} className="grid gap-3">
          <div><label className={label} htmlFor="un">Username</label><input id="un" className={field} value={name} onChange={(e) => { setName(e.target.value); setErr('') }} autoFocus autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder="e.g. sunny.day" maxLength={20} /></div>
          <Err e={err} />
          <button className="cta w-full" disabled={busy || !ok}>{busy ? 'Saving…' : 'Continue'}</button>
        </form>
        <button className="text-sm font-semibold text-moss/70 underline underline-offset-4" onClick={onSignOut}>Use a different Google account</button>
      </Card>
    </Screen>
  )
}

/** shown while the session and the previous world are being restored */
export function Splash({ text }: { text: string }) {
  return (
    <div className={`gm absolute inset-0 z-40 grid place-items-center ${SCRIM}`} role="status" aria-live="polite">
      <div className="grid justify-items-center gap-5 text-center text-white">
        <h1 className="game-logo text-[4rem] font-bold leading-none tracking-tight">soothe</h1>
        <span className="h-9 w-9 animate-spin rounded-full border-4 border-white/30 border-t-white" aria-hidden />
        <p className="font-serif text-lg italic text-white/90">{text}</p>
      </div>
    </div>
  )
}
