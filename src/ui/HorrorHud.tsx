import { useEffect, useRef, useState } from 'react'
import type { Game } from '../three/game'
import { CHAPTERS, DIFFS, ENDINGS, nightfallSave, type HorrorView } from '../three/horror/horror'
import { Modal } from './Panels'

/** Nightfall's start screen: difficulty and chapter (chapters unlock as you reach them on this device) */
export function NightfallStart({ game, onClose }: { game: Game; onClose: () => void }) {
  const s = nightfallSave()
  const [diff, setDiff] = useState(0), [ch, setCh] = useState(1)
  return (
    <Modal title="Nightfall" onClose={onClose}>
      <p className="text-sm opacity-85">A night in the jungle that does not want you to leave. Something hunts by sound and light. Stay together, stay quiet, and run when you have to.</p>
      <fieldset className="grid gap-1.5">
        <legend className="mb-1 text-xs uppercase tracking-wide opacity-70">Difficulty</legend>
        {DIFFS.map((d, i) => (
          <label key={d.name} className="flex items-center gap-2 text-sm">
            <input type="radio" name="nf-diff" checked={diff === i} onChange={() => setDiff(i)} />
            <span><b>{d.name}</b> · {i === 0 ? 'a fair chance' : i === 1 ? 'it hears more, hunts harder' : 'it is almost as fast as you'}</span>
          </label>
        ))}
      </fieldset>
      <fieldset className="grid gap-1.5">
        <legend className="mb-1 text-xs uppercase tracking-wide opacity-70">Chapter</legend>
        {CHAPTERS.map((c, i) => (
          <label key={c} className={`flex items-center gap-2 text-sm ${i + 1 > s.ch ? 'opacity-40' : ''}`}>
            <input type="radio" name="nf-ch" disabled={i + 1 > s.ch} checked={ch === i + 1} onChange={() => setCh(i + 1)} />
            <span>{i + 1}. {c}</span>
          </label>
        ))}
      </fieldset>
      {s.ends.length > 0 && <p className="text-xs opacity-70">Endings found: {s.ends.map((e) => ENDINGS[e]?.title).filter(Boolean).join(', ')}</p>}
      <p className="text-xs opacity-70">Shift or Sprint to run (it tires you) · L flashlight · E use, hide, open · R flare · T decoy · V walkie · G carry · Q hold hands. Your partner joins the run with you.</p>
      <div className="flex gap-2">
        <button className="chip" onClick={() => { game.horror.start(diff, ch); onClose() }}>Begin</button>
        <button className="chip" onClick={onClose}>Not tonight</button>
      </div>
    </Modal>
  )
}

const bar = (k: number, color: string) => (
  <span className="block h-1.5 w-28 overflow-hidden rounded-full bg-black/50"><span className="block h-full rounded-full transition-[width] duration-150" style={{ width: `${Math.round(k * 100)}%`, background: color }} /></span>
)
const arrow = (a: number, color: string) => (
  <span className="inline-block h-5 w-5 text-center leading-5" style={{ transform: `rotate(${-a}rad)`, color }} aria-hidden>▲</span>
)

/** the horror HUD: it polls the game ten times a second and stays out of the way */
export function HorrorHud({ game, mobile }: { game: Game | null; mobile: boolean }) {
  const [v, setV] = useState<HorrorView | null>(null)
  const last = useRef('')
  useEffect(() => {
    if (!game) return
    const id = setInterval(() => { const n = game.horror.view(), j = n ? JSON.stringify(n) : ''; if (j !== last.current) { last.current = j; setV(n) } }, 100)
    return () => clearInterval(id)
  }, [game])
  if (!game || !v) return null
  const h = game.horror, hold = (on: boolean) => () => { game.input.sprint = on }
  const beat = 0.9 - v.fear * 0.55
  return (
    <>
      {/* fear: a dark vignette that pulses with the heartbeat */}
      <div aria-hidden className="pointer-events-none fixed inset-0" style={{ background: `radial-gradient(ellipse at center, transparent ${55 - v.fear * 25}%, rgba(0,0,0,${0.35 + v.fear * 0.5}) 100%)`, animation: v.fear > 0.3 ? `nf-beat ${beat}s ease-in-out infinite` : undefined }} />
      {v.frozen > 0 && <div aria-hidden className="pointer-events-none fixed inset-0" style={{ background: 'radial-gradient(ellipse at center, rgba(140,210,255,.05) 30%, rgba(120,190,255,.45) 100%)' }} />}
      <style>{'@keyframes nf-beat{0%,100%{opacity:1}50%{opacity:.75}}'}</style>

      <aside aria-label="Nightfall" className="absolute left-3 top-16 max-w-[16rem] rounded-2xl bg-black/70 p-3 text-sm text-stone-200 shadow-lg backdrop-blur-sm">
        <p className="text-[0.65rem] uppercase tracking-[0.2em] text-red-300/80">Chapter {v.chapter} · {v.diff}</p>
        <p className="font-serif text-base text-stone-100">{v.chapterName}</p>
        <ul className="mt-1 space-y-0.5 text-xs">{v.objectives.map((o) => <li key={o.text} className={o.done ? 'line-through opacity-50' : ''}>{o.text}</li>)}</ul>
        <div className="mt-2 grid gap-1 text-[0.7rem]">
          <span className="flex items-center gap-2">{bar(v.stamina, v.exhausted ? '#b84a3a' : '#d9d2c0')}<span>{v.exhausted ? 'exhausted' : v.injured ? 'hurt' : 'stamina'}</span></span>
          <span className="flex items-center gap-2">{bar(v.battery, v.battery < 0.15 ? '#b84a3a' : '#f3dc8a')}<span>light {v.light ? 'on' : 'off'}</span></span>
          <span>flares {v.flares} · decoys {v.decoys}{v.walkie ? ' · walkie' : ''}</span>
          {v.partner && <span className={v.partner.dist > 35 || v.partner.cond === 'frozen!' ? 'text-red-300' : ''}>{v.partner.name}: {Math.round(v.partner.dist)} m · {v.partner.cond}</span>}
          {v.compass !== null && <span className="flex items-center gap-1">{arrow(v.compass, '#f3dc8a')} objective</span>}
          {v.ping !== null && <span className="flex items-center gap-1">{arrow(v.ping, '#9fd8ff')} {v.partner?.name ?? 'partner'} calling</span>}
        </div>
        <div className="mt-2 flex flex-wrap gap-1">
          <button className="chip !min-h-8 !px-2 !text-xs" onClick={() => { if (confirm('Leave Nightfall for both of you?')) h.quit() }}>Leave Nightfall</button>
        </div>
      </aside>

      {v.prompt && !v.ending && (
        <div className="pointer-events-none absolute left-1/2 top-[62%] -translate-x-1/2 rounded-full bg-black/65 px-4 py-1.5 text-sm text-stone-100">
          {mobile ? '' : 'E · '}{v.prompt}
          {v.channel > 0 && <span className="mt-1 block h-1 overflow-hidden rounded bg-white/20"><span className="block h-full bg-amber-200" style={{ width: `${v.channel * 100}%` }} /></span>}
        </div>
      )}
      {v.hiding && (
        <div className="pointer-events-none absolute left-1/2 top-[30%] grid w-48 -translate-x-1/2 gap-1 text-center text-sm text-stone-300/90" role="status">
          <span className={v.close && !v.holding ? 'text-red-200' : ''}>{v.close ? (v.holding ? 'Hold it… hold it…' : `It is close. Hold your breath${mobile ? '' : ' (Space)'}!`) : 'Hiding. Keep still.'}</span>
          <span className="block h-1.5 overflow-hidden rounded bg-white/15" aria-label="Breath"><span className={`block h-full ${v.breath < 0.3 ? 'bg-red-300' : 'bg-sky-200'}`} style={{ width: `${v.breath * 100}%` }} /></span>
        </div>
      )}
      {v.frozen > 0 && <p className="pointer-events-none absolute left-1/2 top-[30%] -translate-x-1/2 rounded-full bg-sky-950/70 px-4 py-1.5 text-sm text-sky-100">Frozen · {Math.ceil(v.frozen)} s · {v.partner ? `${v.partner.name} must reach you` : 'hold on…'}</p>}
      {v.warn && <p className="pointer-events-none absolute left-1/2 top-[22%] -translate-x-1/2 text-sm text-red-200">{v.warn}</p>}
      {v.note && (
        <div className="pointer-events-none absolute left-1/2 top-[14%] w-[min(30rem,90vw)] -translate-x-1/2 rounded-xl bg-[#1d1812]/90 p-4 font-serif text-[#e9dcc0] shadow-xl">
          <p className="text-xs uppercase tracking-wide opacity-70">{v.note.title}</p>
          <p className="mt-1 text-sm leading-relaxed">{v.note.text}</p>
        </div>
      )}

      {/* the survival buttons (touch and mouse): sprint is hold-to-run */}
      {!v.ending && (
        <div className="absolute bottom-24 right-3 flex flex-col items-end gap-1.5" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
          <button className="chip !min-h-11 !px-4 select-none" onPointerDown={hold(true)} onPointerUp={hold(false)} onPointerLeave={hold(false)} onPointerCancel={hold(false)} aria-label={v.hiding ? 'Hold breath (hold)' : 'Sprint (hold)'}>{v.hiding ? 'Hold breath' : 'Sprint'}</button>
          <div className="flex gap-1.5">
            <button className="chip !min-h-10 !px-3 !text-xs" aria-pressed={v.light} onClick={() => h.toggleLight()}>Light</button>
            <button className="chip !min-h-10 !px-3 !text-xs" onClick={() => game.interact()}>{v.hiding ? 'Leave' : 'Use'}</button>
          </div>
          <div className="flex gap-1.5">
            <button className="chip !min-h-10 !px-3 !text-xs" disabled={v.flares < 1} onClick={() => h.throwFlare()}>Flare</button>
            <button className="chip !min-h-10 !px-3 !text-xs" disabled={v.decoys < 1} onClick={() => h.dropDecoy()}>Decoy</button>
            <button className="chip !min-h-10 !px-3 !text-xs" disabled={!v.walkie} onClick={() => h.pingPartner()}>Call</button>
          </div>
        </div>
      )}

      {v.ending && (
        <div className="fixed inset-0 z-40 grid place-items-center bg-black/85 p-6 text-center text-stone-200">
          <div className="max-w-md">
            <p className="text-xs uppercase tracking-[0.3em] text-red-300/80">Ending {v.ending.id} of 5</p>
            <h2 className="mt-2 font-serif text-3xl text-stone-100">{v.ending.title}</h2>
            <p className="mt-3 font-serif leading-relaxed">{v.ending.text}</p>
            <div className="mt-6 flex justify-center gap-2">
              <button className="chip" onClick={() => h.again()}>Play again</button>
              <button className="chip" onClick={() => h.quit()}>Back to the meadow</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
