import { useState } from 'react'
import { Brand, Fireflies, SCRIM } from './Onboarding'

interface Props {
  name: string | null // signed-in display name, null for a guest
  code: string | null
  partner: string | null
  ready: boolean
  error: string
  onPlay: () => void
  onAccount: () => void // sign out, or go to sign in for a guest
}

/** The title screen a player lands on after signing in, and returns to from "← Home". */
export function Home({ name, code, partner, ready, error, onPlay, onAccount }: Props) {
  const [copied, setCopied] = useState(false)
  const copy = () => { if (code) navigator.clipboard?.writeText(code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800) }).catch(() => {}) }
  return (
    <div className={`absolute inset-0 grid place-items-center overflow-y-auto px-4 py-6 ${SCRIM}`}>
      <Fireflies />
      <div className="relative w-full max-w-sm">
        <Brand tag={name ? `Welcome back, ${name}` : 'Guest visit'} />
        <div className="grid gap-4 rounded-[32px] border-4 border-[#2f4a36] bg-cream p-6 text-center shadow-[0_8px_0_#1d3023,0_40px_60px_-20px_rgba(10,30,18,.7)]">
          <p className="font-serif text-xl italic leading-snug text-moss">
            {name ? (partner ? `${partner} is waiting for you.` : 'Your world kept your place.') : 'Momo is already here.'}
          </p>
          {error
            ? <p role="alert" className="rounded-2xl bg-[#f8dcd6] px-4 py-3 text-sm text-[#7a2f25]">This browser can't show the 3D world: {error}</p>
            : <button className="cta w-full !text-xl" disabled={!ready} onClick={onPlay}>{ready ? '▶  Play' : 'Growing the meadow…'}</button>}
          {code && (
            <button onClick={copy} aria-label="Copy world code" className="flex items-center justify-between rounded-2xl border-2 border-dashed border-moss/25 bg-[#eef5e4] px-4 py-2.5 text-left">
              <span><span className="block text-[11px] font-semibold uppercase tracking-wider text-moss/60">World code · share with your partner</span><span className="text-lg font-bold tracking-[.14em] text-moss">{code}</span></span>
              <span className="text-sm font-semibold text-[#4f8a56]">{copied ? 'Copied' : 'Copy'}</span>
            </button>
          )}
          <p className="text-xs text-moss/60">WASD or joystick to walk · Shift to run · E to wave</p>
          <button className="text-sm font-semibold text-moss/70 underline underline-offset-4 hover:text-moss" onClick={onAccount}>{name ? 'Sign out' : 'Sign in or make an account'}</button>
        </div>
      </div>
    </div>
  )
}
