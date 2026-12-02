import { useEffect, useState, type ReactNode } from 'react'
import { api, configured, signOut, type Me } from '../net/client'
import { PALETTE, STYLES, defaultLook, type Look, type Role } from '../three/humanoid'
import { CharacterPreview } from './CharacterPreview'

const field = 'w-full rounded-2xl border-2 border-moss/15 bg-white/70 px-4 py-3 text-base text-moss outline-none transition focus:border-moss/60 focus:bg-white'
const label = 'mb-1 block text-sm font-semibold text-moss/80'

function Card({ step, title, sub, children }: { step?: number; title: string; sub?: string; children: ReactNode }) {
  return (
    <div className="onb grid max-h-[100dvh] w-full max-w-md gap-4 overflow-y-auto rounded-[32px] bg-cream/95 p-6 text-left shadow-[0_30px_80px_-30px_rgba(47,74,54,.6)] sm:p-8">
      {step ? <div className="flex gap-1.5" aria-label={`Step ${step} of 3`}>{[1, 2, 3].map((i) => <span key={i} className={`h-1.5 flex-1 rounded-full transition-colors duration-500 ${i <= step ? 'bg-[#e58fa5]' : 'bg-moss/15'}`} />)}</div> : null}
      <div>
        <h2 className="font-serif text-[1.7rem] italic leading-tight text-moss">{title}</h2>
        {sub && <p className="mt-1 text-[.95rem] text-moss/70">{sub}</p>}
      </div>
      {children}
    </div>
  )
}
const Err = ({ e }: { e: string }) => (e ? <p role="alert" className="rounded-2xl bg-[#f8dcd6] px-4 py-2.5 text-sm text-[#7a2f25]">{e}</p> : null)

/* ---------------- 1. account ---------------- */
function Auth({ onMe, onSolo }: { onMe: (m: Me) => void; onSolo: () => void }) {
  const [mode, setMode] = useState<'in' | 'up'>('up')
  const [name, setName] = useState(''); const [display, setDisplay] = useState(''); const [pw, setPw] = useState('')
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  const go = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true)
    try {
      const m = await api(mode === 'up' ? 'register' : 'login', { name, password: pw, display: display || name })
      onMe(m)
    } catch (x) { setErr((x as Error).message) } finally { setBusy(false) }
  }
  return (
    <Card step={1} title={mode === 'up' ? 'Make a little home for two' : 'Welcome back'} sub={mode === 'up' ? 'First, an account of your own.' : 'Your world kept your place.'}>
      <form onSubmit={go} className="grid gap-3">
        <div><label className={label} htmlFor="u">Email</label><input id="u" type="email" className={field} value={name} onChange={(e) => setName(e.target.value)} autoComplete="email" autoCapitalize="none" required /></div>
        {mode === 'up' && <div><label className={label} htmlFor="d">What should they call you?</label><input id="d" className={field} value={display} onChange={(e) => setDisplay(e.target.value)} maxLength={24} placeholder="Optional" /></div>}
        <div><label className={label} htmlFor="p">Password</label><input id="p" type="password" className={field} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete={mode === 'up' ? 'new-password' : 'current-password'} required minLength={8} /></div>
        {!configured && <Err e="This build has no Supabase keys yet. Add them to .env.local and restart." />}
        <Err e={err} />
        <button className="cta mt-1 w-full" disabled={busy || !configured}>{busy ? 'One moment…' : mode === 'up' ? 'Create account' : 'Sign in'}</button>
      </form>
      <div className="flex items-center justify-between text-sm text-moss/75">
        <button className="underline underline-offset-4" onClick={() => { setMode(mode === 'up' ? 'in' : 'up'); setErr('') }}>{mode === 'up' ? 'I already have an account' : 'Create an account'}</button>
        <button className="underline underline-offset-4" onClick={onSolo}>Just visit Momo</button>
      </div>
    </Card>
  )
}

/* ---------------- 2. create or join ---------------- */
function WorldStep({ me, onMe }: { me: Me; onMe: (m: Me) => void }) {
  const [code, setCode] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  const run = async (fn: () => Promise<Me>) => { setErr(''); setBusy(true); try { onMe(await fn()) } catch (x) { setErr((x as Error).message) } finally { setBusy(false) } }
  return (
    <Card step={2} title={`Hello, ${me.user.display}`} sub="One of you makes the world. The other comes in with its code.">
      <button className="cta w-full" disabled={busy} onClick={() => run(() => api('world/create', {}))}>Create our world</button>
      <div className="flex items-center gap-3 text-sm text-moss/60"><span className="h-px flex-1 bg-moss/15" />or<span className="h-px flex-1 bg-moss/15" /></div>
      <form onSubmit={(e) => { e.preventDefault(); run(() => api('world/join', { code })) }} className="grid gap-3">
        <div><label className={label} htmlFor="c">Invitation code</label>
          <input id="c" className={`${field} text-center font-bold uppercase tracking-[.18em]`} value={code} onChange={(e) => setCode(e.target.value)} placeholder="SOOTHE-A7F2" autoCapitalize="characters" autoComplete="off" required /></div>
        <Err e={err} />
        <button className="chip w-full" disabled={busy || code.trim().length < 4}>Join their world</button>
      </form>
      <button className="text-sm text-moss/60 underline underline-offset-4" onClick={() => { signOut().finally(() => location.reload()) }}>Sign out</button>
    </Card>
  )
}

/* ---------------- 3. role + look ---------------- */
const Swatches = ({ title, colors, value, onPick }: { title: string; colors: string[]; value: string; onPick: (c: string) => void }) => (
  <div><span className={label}>{title}</span>
    <div className="flex flex-wrap gap-2">{colors.map((c) => (
      <button key={c} type="button" aria-label={`${title} ${c}`} aria-pressed={value.toLowerCase() === c} onClick={() => onPick(c)}
        className="h-8 w-8 rounded-full border-2 border-white shadow-[0_0_0_2px_rgba(47,74,54,.18)] transition aria-pressed:scale-110 aria-pressed:shadow-[0_0_0_3px_#2f4a36]" style={{ background: c }} />))}</div></div>
)
const Opts = ({ title, opts, value, onPick }: { title: string; opts: string[]; value: string; onPick: (o: string) => void }) => (
  <div><span className={label}>{title}</span>
    <div className="flex flex-wrap gap-2">{opts.map((o) => <button key={o} type="button" aria-pressed={value === o} onClick={() => onPick(o)} className="chip !min-h-9 !px-3.5 !text-sm capitalize">{o}</button>)}</div></div>
)

function RoleStep({ me, onMe }: { me: Me; onMe: (m: Me) => void }) {
  const world = me.world!
  const taken = new Set(world.members.filter((m) => m.userId !== me.user.id && m.role).map((m) => m.role as Role))
  const [role, setRole] = useState<Role>(taken.has('bf') ? 'gf' : 'bf')
  const [looks, setLooks] = useState<Record<Role, Look>>({ bf: defaultLook('bf'), gf: defaultLook('gf') })
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [copied, setCopied] = useState(false)
  const look = looks[role], set = (p: Partial<Look>) => setLooks({ ...looks, [role]: { ...look, ...p } })
  const partner = world.members.find((m) => m.userId !== me.user.id)

  // while choosing, notice if the other person grabs a role
  useEffect(() => { const id = setInterval(() => api('me').then(onMe).catch(() => {}), 3000); return () => clearInterval(id) }, [onMe])
  useEffect(() => { if (taken.has(role)) setRole(role === 'bf' ? 'gf' : 'bf') }, [taken, role])

  const save = async () => { setErr(''); setBusy(true); try { onMe(await api('world/role', { role, appearance: look })) } catch (x) { setErr((x as Error).message); api('me').then(onMe).catch(() => {}) } finally { setBusy(false) } }
  const copy = () => { navigator.clipboard?.writeText(world.code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800) }).catch(() => {}) }
  const S = STYLES[role]

  return (
    <Card step={3} title="Who are you in this world?" sub={partner ? `${partner.display} is already here.` : 'Your invitation code is ready to share.'}>
      <button onClick={copy} className="flex items-center justify-between rounded-2xl bg-[#fde7ec] px-4 py-3 text-left" aria-label="Copy invitation code">
        <span><span className="block text-xs font-semibold uppercase tracking-wider text-moss/60">Invitation code</span><span className="text-xl font-bold tracking-[.14em] text-moss">{world.code}</span></span>
        <span className="text-sm font-semibold text-[#b2506b]">{copied ? 'Copied' : 'Copy'}</span>
      </button>
      <div className="grid grid-cols-2 gap-2">
        {(['bf', 'gf'] as Role[]).map((r) => (
          <button key={r} aria-pressed={role === r} disabled={taken.has(r)} onClick={() => setRole(r)} className="chip !min-h-12 disabled:opacity-40">
            {r === 'bf' ? 'Boyfriend' : 'Girlfriend'}{taken.has(r) ? ' · taken' : ''}
          </button>))}
      </div>
      <div className="grid place-items-center rounded-3xl bg-gradient-to-b from-[#fbe9ef] to-[#e5f0dc]">
        <CharacterPreview role={role} look={look} className="h-[270px] w-full max-w-[260px]" />
      </div>
      <div className="grid gap-3">
        <Opts title="Hair" opts={S.hair} value={look.hair} onPick={(hair) => set({ hair })} />
        <Swatches title="Hair colour" colors={PALETTE.hair} value={look.hairColor} onPick={(hairColor) => set({ hairColor })} />
        <Swatches title="Skin" colors={PALETTE.skin} value={look.skin} onPick={(skin) => set({ skin })} />
        <Opts title="Top" opts={S.top} value={look.top} onPick={(top) => set({ top })} />
        <Swatches title="Top colour" colors={PALETTE.top} value={look.topColor} onPick={(topColor) => set({ topColor })} />
        <Opts title="Bottoms" opts={S.bottom} value={look.bottom} onPick={(bottom) => set({ bottom })} />
        <Swatches title="Bottoms colour" colors={PALETTE.bottom} value={look.bottomColor} onPick={(bottomColor) => set({ bottomColor })} />
        <Swatches title="Shoes" colors={PALETTE.shoe} value={look.shoeColor} onPick={(shoeColor) => set({ shoeColor })} />
      </div>
      <Err e={err} />
      <button className="cta w-full" disabled={busy} onClick={save}>{busy ? 'One moment…' : 'This is me'}</button>
      <p className="text-center text-xs text-moss/55">Your role is final once chosen. You can still change how you look later.</p>
    </Card>
  )
}

export function Onboarding({ me, onMe, onSolo }: { me: Me | null; onMe: (m: Me) => void; onSolo: () => void }) {
  return (
    <div className="absolute inset-0 grid place-items-center overflow-hidden bg-gradient-to-b from-[#f7d9e0]/55 via-[#2f4a36]/35 to-[#2f4a36]/55 px-4 backdrop-blur-[3px]">
      {!me ? <Auth onMe={onMe} onSolo={onSolo} /> : !me.world ? <WorldStep me={me} onMe={onMe} /> : <RoleStep me={me} onMe={onMe} />}
    </div>
  )
}
