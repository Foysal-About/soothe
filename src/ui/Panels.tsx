import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { DEFAULTS, LOOK_RANGE, setSettings, useSettings, type Quality, type Season, type Settings, type SkyKind, type Weather } from '../settings'
import { sound } from '../audio/sound'
import { Icon } from './Icon'
import { api } from '../net/client'
import type { Me } from '../net/state'
import { canFullscreen, toggleFullscreen, useFullscreen } from './Landscape'

/** A centred card over a dim backdrop. Esc or a tap outside closes it; the card scrolls if the screen is short. */
export function Modal({ title, onClose, children, z = 50 }: { title: string; onClose: () => void; children: ReactNode; z?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    addEventListener('keydown', k, true); ref.current?.focus()
    return () => removeEventListener('keydown', k, true)
  }, [onClose])
  return (
    <div className="gm dim fixed inset-0 flex items-stretch" style={{ zIndex: z, padding: 'max(.75rem, env(safe-area-inset-top)) max(.75rem, env(safe-area-inset-right)) max(.75rem, env(safe-area-inset-bottom)) max(clamp(1.25rem, 5vw, 4rem), env(safe-area-inset-left))' }} onClick={onClose}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}
        className="my-auto grid max-h-full w-full max-w-md gap-4 overflow-y-auto overscroll-contain py-2 pr-1 text-left outline-none [@media(max-height:500px)]:max-w-3xl [@media(max-height:500px)]:grid-cols-2 [@media(max-height:500px)]:gap-x-8 [@media(max-height:500px)]:gap-y-2.5">
        <h2 className="pause-title">{title}</h2>
        {children}
        <div className="hidden items-center gap-6 pt-1 text-sm text-white/85 min-[561px]:flex [@media(max-height:500px)]:hidden"><span className="flex items-center gap-2"><kbd className="keycap">Esc</kbd>Back</span></div>
      </div>
    </div>
  )
}

function Slider({ label, value, min = 0, max = 1, onChange }: { label: string; value: number; min?: number; max?: number; onChange: (v: number) => void }) {
  return (
    <label className="grid gap-1 text-sm font-semibold text-moss/80">
      <span className="flex justify-between"><span>{label}</span><span className="tabular-nums text-moss/60">{Math.round(((value - min) / (max - min)) * 100)}%</span></span>
      <input type="range" min={min} max={max} step={(max - min) / 50} value={value} onChange={(e) => onChange(+e.target.value)} className="h-9 w-full cursor-pointer accent-[#2f4a36]" />
    </label>
  )
}

const QUALITY: { id: Quality; name: string; hint: string }[] = [
  { id: 'auto', name: 'Auto', hint: 'Follows how smoothly the world runs: eases off when the device struggles, and back up when it can.' },
  { id: 'low', name: 'Low', hint: 'Lower resolution, no shadows, fewer plants (from the next visit). Gentlest on a phone.' },
  { id: 'medium', name: 'Medium', hint: 'Shadows at a softer resolution; a good middle for newer phones.' },
  { id: 'high', name: 'High', hint: 'Sharper picture and shadows.' },
  { id: 'ultra', name: 'Ultra', hint: 'Crisp shadows over a wider area, grass reaching further. For strong computers.' },
]
const SKIES: [SkyKind, string][] = [['sunrise', 'Sunrise'], ['day', 'Day'], ['sunset', 'Sunset'], ['night', 'Night']]
const SEASON: [Season, string][] = [['spring', 'Spring'], ['summer', 'Summer'], ['autumn', 'Autumn'], ['winter', 'Winter'], ['auto', 'Calendar']]
const WEATHER: [Weather, string][] = [['clear', 'Clear'], ['rain', 'Rain'], ['snow', 'Snow'], ['mist', 'Mist'], ['storm', 'Storm']]
const KEYS: [string, string][] = [
  ['Walk', 'W A S D or arrow keys'], ['Slow walk', 'Hold Alt'], ['Brisk walk', 'Caps Lock on'], ['Jog', 'Hold Shift (keep holding to sprint)'],
  ['Look around', 'Move the mouse, or drag'], ['Zoom', 'Mouse wheel'],
  ['Fly', 'F, then Space up, C down, Shift faster'],
  ['Wave', 'E'], ['Map', 'M'], ['Photo', 'P'], ['Menu', 'Esc'],
]

function UsernameEdit({ me, onMe }: { me: Me; onMe: (m: Me) => void }) {
  const [name, setName] = useState(me.user.display), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false)
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg('')
    try { onMe(await api('profile/username', { name })); setMsg('Saved.') } catch (x) { setMsg((x as Error).message) } finally { setBusy(false) }
  }
  return (
    <form onSubmit={save} className="grid gap-1.5">
      <label htmlFor="uname" className="text-sm font-semibold text-moss/80">Username</label>
      <div className="flex gap-2"><input id="uname" value={name} maxLength={20} autoCapitalize="none" spellCheck={false} onChange={(e) => { setName(e.target.value); setMsg('') }} onKeyDown={(e) => e.stopPropagation()} className="min-w-0 flex-1 rounded-2xl border-[3px] border-moss/20 bg-white px-3 py-2 text-moss" /><button className="chip" disabled={busy || name.trim().toLowerCase() === me.user.display}>Save</button></div>
      {msg && <p role="status" className="text-xs text-moss/70">{msg}</p>}
    </form>
  )
}

type AudioKey = 'master' | 'music' | 'env' | 'sound' | 'life' | 'npc' | 'vehicle' | 'horror'
const AUDIO: { k: AudioKey; label: string; icon: string; hint?: string }[] = [
  { k: 'master', label: 'Everything', icon: 'sound' },
  { k: 'music', label: 'Music', icon: 'music' },
  { k: 'env', label: 'Nature and weather', icon: 'leaf', hint: 'Wind, rain, water, waves, crickets' },
  { k: 'sound', label: 'Sound effects', icon: 'whistle', hint: 'Doors, splashes, chimes, the whistle' },
  { k: 'life', label: 'Footsteps and animals', icon: 'paw', hint: 'You, your partner, Paapie, birds, sheep' },
  { k: 'npc', label: 'Voices', icon: 'chat', hint: 'People talking and laughing nearby' },
  { k: 'vehicle', label: 'Vehicles', icon: 'car', hint: 'Engines, the train, the helicopter' },
  { k: 'horror', label: 'Nightfall jolts', icon: 'moon', hint: 'How hard sudden scares hit. Lower is gentler.' },
]
/** one volume row: icon, a gold-filled slider and the value; letting go plays a little of what it controls */
function Vol({ a, value, disabled }: { a: (typeof AUDIO)[number]; value: number; disabled: boolean }) {
  const id = `vol-${a.k}`
  return (
    <div className="grid gap-0.5">
      <label htmlFor={id} className="flex items-baseline justify-between gap-2 text-sm font-semibold text-moss/80"><span>{a.label}</span>{a.hint && <span className="truncate text-xs font-normal text-moss/55">{a.hint}</span>}</label>
      <div className="vol-row">
        <span className="vol-ico"><Icon n={a.icon} size={18} /></span>
        <input id={id} type="range" className="vol" min={0} max={1} step={0.02} value={value} disabled={disabled} style={{ ['--v' as string]: `${value * 100}%` }}
          onChange={(e) => setSettings({ [a.k]: +e.target.value } as Partial<Settings>)} onPointerUp={() => sound.preview(a.k)} onKeyUp={() => sound.preview(a.k)} />
        <output htmlFor={id}>{Math.round(value * 100)}%</output>
      </div>
    </div>
  )
}
function AudioSettings() {
  const s = useSettings(), muted = useSyncExternalStore((f) => sound.onMute(f), () => sound.mutedNow)
  return (
    <fieldset className="grid gap-2.5 [@media(max-height:500px)]:col-span-2">
      <legend className="mb-1 text-sm font-semibold text-moss/80">Sound</legend>
      <button className="chip" role="switch" aria-checked={muted} aria-pressed={muted} onClick={() => sound.setMuted(!muted)}>
        <span className="flex items-center justify-center gap-2"><Icon n={muted ? 'mute' : 'sound'} />{muted ? 'All sound is off' : 'Sound is on'}</span>
      </button>
      <div className="grid gap-2.5 [@media(max-height:500px)]:grid-cols-2 [@media(max-height:500px)]:gap-x-8">
        {AUDIO.map((a) => <Vol key={a.k} a={a} value={s[a.k]} disabled={muted} />)}
      </div>
      <p className="text-xs text-moss/60">Sounds come from where they are in the world, so headphones help. Settings stay on this device.</p>
    </fieldset>
  )
}

export function SettingsPanel({ onClose, me, onMe }: { onClose: () => void; me?: Me | null; onMe?: (m: Me) => void }) {
  const s = useSettings(), full = useFullscreen()
  return (
    <Modal title="Settings" onClose={onClose}>
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-semibold text-moss/80">Graphics quality</legend>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5" role="radiogroup" aria-label="Graphics quality">
          {QUALITY.map((q) => <button key={q.id} role="radio" aria-checked={s.quality === q.id} aria-pressed={s.quality === q.id} className="chip" onClick={() => setSettings({ quality: q.id })}>{q.name}</button>)}
        </div>
        <p className="text-xs text-moss/60">{QUALITY.find((q) => q.id === s.quality)!.hint}</p>
      </fieldset>
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-semibold text-moss/80">Sky and weather</legend>
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Sky">
          {SKIES.map(([id, name]) => <button key={id} role="radio" aria-checked={s.sky === id} aria-pressed={s.sky === id} className="chip" onClick={() => setSettings({ sky: id })}>{name}</button>)}
        </div>
        <div className="grid grid-cols-5 gap-2" role="radiogroup" aria-label="Weather">
          {WEATHER.map(([id, name]) => <button key={id} role="radio" aria-checked={s.weather === id} aria-pressed={s.weather === id} className="chip" onClick={() => setSettings({ weather: id })}>{name}</button>)}
        </div>
        <div className="grid grid-cols-5 gap-2" role="radiogroup" aria-label="Season">
          {SEASON.map(([id, name]) => <button key={id} role="radio" aria-checked={s.season === id} aria-pressed={s.season === id} className="chip" onClick={() => setSettings({ season: id })}>{name}</button>)}
        </div>
        <button className="chip" role="switch" aria-checked={s.cycle} aria-pressed={s.cycle} onClick={() => setSettings({ cycle: !s.cycle })}>{s.cycle ? 'Day and night: flowing' : 'Day and night: still'}</button>
        <p className="text-xs text-moss/60">When you play together, your sky, weather and season are shared. Calendar follows the month. Flowing day and night takes about eight minutes and matches on both screens.</p>
      </fieldset>
      {me && onMe && <UsernameEdit me={me} onMe={onMe} />}
      <AudioSettings />
      <button className="chip" role="switch" aria-checked={s.autoCam} aria-pressed={s.autoCam} onClick={() => setSettings({ autoCam: !s.autoCam })}>{s.autoCam ? 'Camera follows when you walk (stick): on' : 'Camera follows when you walk (stick): off'}</button>
      <Slider label="Camera sensitivity" value={s.look} min={LOOK_RANGE[0]} max={LOOK_RANGE[1]} onChange={(look) => setSettings({ look })} />
      {canFullscreen()
        ? <button className="chip" aria-pressed={full} onClick={() => void toggleFullscreen()}>{full ? 'Exit fullscreen' : 'Go fullscreen'}</button>
        : matchMedia('(pointer: coarse)').matches && <p className="rounded-2xl bg-[#eef5e4] px-4 py-2.5 text-xs text-moss/75">On iPhone, Safari cannot go fullscreen by itself. Tap Share, then Add to Home Screen, and open soothe from there to play fullscreen.</p>}
      <details className="[@media(max-height:500px)]:col-span-2 rounded-2xl bg-[#eef5e4] px-4 py-3 text-sm text-moss">
        <summary className="cursor-pointer select-none font-semibold">Controls</summary>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          {KEYS.map(([k, v]) => <div key={k} className="contents"><dt className="font-semibold">{k}</dt><dd className="text-moss/80">{v}</dd></div>)}
          <div className="contents"><dt className="font-semibold">On a phone</dt><dd className="text-moss/80">Joystick to walk (push fully to run), drag anywhere else to look.</dd></div>
        </dl>
      </details>
      <div className="sticky bottom-0 grid grid-cols-2 gap-2 pb-2 pt-3 [@media(max-height:500px)]:col-span-2">
        <button className="chip" onClick={() => setSettings(DEFAULTS)}>Reset</button>
        <button className="cta !min-h-12 !text-base" onClick={onClose}>Done</button>
      </div>
    </Modal>
  )
}

const CREDITS: [string, string][] = [
  ['Characters & animation', 'Quaternius (CC0)'], ['Plants', 'Nature pack (CC0)'],
  ['Home music', '“Restful Meadow” by Tozan (CC0)'], ['Meadow music', 'The Cynic Project, cynicmusic.com (CC0)'],
  ['Birds and wind', 'Spring Spring (CC0)'], ['Sheep', 'AntumDeluge, from a recording by mikewest (CC0)'],
  ['Footsteps, doors and cloth', 'Kenney (CC0)'], ['Nature, animals and voices', 'Freesound contributors (CC0), listed in audio/CREDITS.md'],
  ['Made with', 'three.js and React'],
]
export function AboutPanel({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="About soothe" onClose={onClose}>
      <p className="text-moss/80">Soothe is a small, quiet world to slow down in. There are no scores and nothing to finish: walk Momo through the meadow, sit by the water, and stay as long as you like. Together, it is a place for two.</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        {CREDITS.map(([k, v]) => <div key={k} className="contents"><dt className="font-semibold text-moss">{k}</dt><dd className="text-moss/75">{v}</dd></div>)}
      </dl>
      <button className="cta !min-h-12 !text-base" onClick={onClose}>Close</button>
    </Modal>
  )
}

/** the in-game menu: a dark fade from the left, a big title and a plain list; arrows and Enter work, Esc resumes */
export function PauseMenu({ coupled, code, onResume, onSettings, onCharacters, onWardrobe, onJournal, onHome, onHorror }: { coupled: boolean; code?: string; onResume: () => void; onSettings: () => void; onCharacters: () => void; onWardrobe: () => void; onJournal: () => void; onHome: () => void; onHorror: () => void }) {
  const items = [{ label: 'Resume', run: onResume }, { label: 'Journal', run: onJournal }, { label: 'Characters', run: onCharacters }, { label: 'Wardrobe', run: onWardrobe }, { label: 'Settings', run: onSettings }, { label: 'Silent Maze · Horror survival', run: onHorror }, { label: coupled ? 'Leave room' : 'Quit to homepage', run: onHome }]
  const [sel, setSel] = useState(0)
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); onResume() }
      else if (e.key === 'ArrowDown' || e.key === 's') { e.stopPropagation(); setSel((i) => (i + 1) % items.length) }
      else if (e.key === 'ArrowUp' || e.key === 'w') { e.stopPropagation(); setSel((i) => (i + items.length - 1) % items.length) }
      else if (e.key === 'Enter') { e.stopPropagation(); e.preventDefault(); items[sel].run() }
    }
    addEventListener('keydown', k, true)
    return () => removeEventListener('keydown', k, true)
  })
  return (
    <div className="pause fixed inset-0 z-50 flex flex-col justify-end text-white" role="dialog" aria-modal="true" aria-label="Paused"
      style={{ padding: 'max(1.5rem, env(safe-area-inset-top)) max(1.5rem, env(safe-area-inset-right)) max(1.25rem, env(safe-area-inset-bottom)) max(clamp(1.5rem, 5vw, 4rem), env(safe-area-inset-left))' }}>
      <div className="mb-[8vh] max-[560px]:mb-2 [@media(max-height:500px)]:mb-3">
        <h2 className="pause-title">Paused</h2>
        <p className="mb-3 mt-1 max-w-xs text-sm text-white/60">{coupled ? `Your partner will see you standing quietly.${code ? ` Room code ${code}.` : ''}` : 'The meadow will wait for you.'}</p>
        <ul className="grid gap-0.5">
          {items.map((it, i) => (
            <li key={it.label}>
              <button className="pause-item" aria-current={sel === i} onMouseEnter={() => setSel(i)} onFocus={() => setSel(i)} onClick={it.run}>{it.label}</button>
            </li>
          ))}
        </ul>
      </div>
      <div className="flex items-center gap-6 text-sm text-white/85">
        <span className="flex items-center gap-2"><kbd className="keycap">Esc</kbd>Resume</span>
        <span className="flex items-center gap-2"><kbd className="keycap">Enter</kbd>Select</span>
      </div>
    </div>
  )
}

export function LeaveConfirm({ code, onStay, onLeave }: { code?: string; onStay: () => void; onLeave: () => void }) {
  return (
    <Modal title="Leave this room?" onClose={onStay} z={60}>
      <p className="text-moss/80">You will go back to the homepage and your partner will be on their own. The room stays; come back any time{code ? ` with code ${code}` : ''}.</p>
      <div className="grid grid-cols-2 gap-2">
        <button className="cta !min-h-12 !text-base" onClick={onStay}>Stay</button>
        <button className="chip" onClick={onLeave}>Leave</button>
      </div>
    </Modal>
  )
}
