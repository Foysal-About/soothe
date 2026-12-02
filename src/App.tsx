import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Brain } from './character/brain'
import { makeLayout } from './world/layout'
import { World, type CamMode } from './world/World'
import { Joystick, useKeys } from './ui/Joystick'

function useLayout() {
  const get = () => makeLayout(window.innerWidth, window.innerHeight)
  const [L, setL] = useState(get)
  useEffect(() => {
    let raf = 0
    const on = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => setL((o) => {
      const n = get(); return Math.abs(n.vw - o.vw) < 2 && n.vh === o.vh ? o : n
    })) }
    window.addEventListener('resize', on); window.addEventListener('orientationchange', on)
    return () => { window.removeEventListener('resize', on); window.removeEventListener('orientationchange', on) }
  }, [])
  return L
}

const PHASE: Record<string, string> = { in: 'Breathe in', hold: 'Hold gently', out: 'Breathe out' }

export default function App() {
  const L = useLayout()
  const brain = useMemo(() => new Brain(L), []) // eslint-disable-line react-hooks/exhaustive-deps
  if (import.meta.env.DEV) (window as unknown as { brain: Brain }).brain = brain
  const [started, setStarted] = useState(false)
  const [msg, setMsg] = useState<{ id: number; t: string } | null>(null)
  const [quiet, setQuiet] = useState(false)
  const [mode, setMode] = useState<CamMode>('third')
  const [breath, setBreath] = useState<{ phase: 'in' | 'hold' | 'out'; n: number } | null>(null)
  const first = useRef(true)
  const timer = useRef<number>(0)

  useEffect(() => { if (first.current) { first.current = false; return } brain.relayout(L) }, [L, brain])
  useEffect(() => { brain.quiet = quiet }, [quiet, brain])

  const say = useCallback((t: string) => {
    setMsg({ id: Date.now(), t }); clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setMsg(null), 6500)
  }, [])
  useEffect(() => {
    brain.ev.message = (t) => { if (!brain.quiet && started) say(t) }
    brain.ev.breath = (phase, n) => setBreath(phase ? { phase, n } : null)
  }, [brain, say, started])

  const begin = () => { setStarted(true); brain.greet() }
  const act = (fn: () => void) => () => { setQuiet(false); fn() }
  const breathing = !!breath
  useKeys(brain, started)

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#1b1850]">
      <World brain={brain} L={L} mode={mode} onBackgroundTap={() => quiet && setQuiet(false)} />

      {/* wordmark */}
      <div className={`pointer-events-none absolute left-5 top-4 text-2xl font-bold tracking-tight text-cream [text-shadow:0_2px_10px_rgba(27,24,80,.6)] transition-opacity duration-700 sm:left-8 sm:top-6 ${started && !quiet ? 'opacity-90' : 'opacity-0'}`} style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        soothe
      </div>

      <div role="group" aria-label="Camera view" className={`absolute right-4 top-4 flex gap-1.5 transition-opacity duration-700 sm:right-8 sm:top-6 ${started && !quiet ? 'opacity-100' : 'pointer-events-none opacity-0'}`} style={{ marginTop: 'env(safe-area-inset-top)' }}>
        <button className="chip" aria-pressed={mode === 'third'} onClick={() => setMode('third')}>Third person</button>
        <button className="chip" aria-pressed={mode === 'first'} onClick={() => setMode('first')}>First person</button>
      </div>

      {/* gentle line */}
      <div aria-live="polite" className="pointer-events-none absolute inset-x-0 top-[12%] flex justify-center px-6 sm:top-[10%]">
        {msg && !breathing && (
          <p key={msg.id} className="msg max-w-[30ch] rounded-[28px] bg-cream/95 px-6 py-3.5 text-center font-serif text-lg italic leading-snug text-moss shadow-[0_10px_30px_-12px_rgba(47,74,54,.45)] sm:max-w-[36ch] sm:text-xl">
            {msg.t}
          </p>
        )}
      </div>

      {/* breathing guide */}
      {breathing && breath && (
        <div className="pointer-events-none absolute inset-x-0 top-[9%] flex flex-col items-center gap-3">
          <div className="relative grid h-28 w-28 place-items-center sm:h-32 sm:w-32">
            <div key={`${breath.n}-${breath.phase}`} className={`absolute inset-0 rounded-full bg-cream/80 ${breath.phase === 'in' ? 'breath-in' : breath.phase === 'out' ? 'breath-out' : 'breath-hold'}`} />
          </div>
          <p className="rounded-full bg-cream/95 px-5 py-2 font-serif text-lg italic text-moss">{PHASE[breath.phase]}</p>
        </div>
      )}

      {/* controls */}
      <nav aria-label="Things to do" className={`absolute inset-x-0 bottom-0 flex flex-wrap justify-end gap-2 pl-[148px] pr-3 sm:justify-center sm:gap-2.5 sm:px-4 transition-all duration-700 ${started && !quiet ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-6 opacity-0'}`} style={{ paddingBottom: 'max(1.1rem, env(safe-area-inset-bottom))' }}>
        <button className="chip" onClick={act(() => brain.pond())}>Sit by the pond</button>
        <button className="chip" onClick={act(() => brain.rest())}>Lie in the grass</button>
        <button className="chip" aria-pressed={breathing} onClick={act(() => brain.breathe())}>{breathing ? 'Stop breathing' : 'Breathe together'}</button>
        <button className="chip" onClick={act(() => brain.stretch())}>Stretch</button>
        <button className="chip" onClick={() => { brain.cancel(); setQuiet(true); setMsg(null) }}>Just watch</button>
      </nav>
      {quiet && <p className="pointer-events-none absolute inset-x-0 bottom-5 text-center font-serif text-sm italic text-cream/80">Tap anywhere to come back</p>}

      <div className={`transition-opacity duration-700 ${started && !quiet ? 'opacity-100' : 'pointer-events-none opacity-0'}`}>
        <Joystick onMove={(x, y) => { brain.stick.x = x; brain.stick.y = y }} />
      </div>

      {/* welcome */}
      <div className={`absolute inset-0 grid place-items-center bg-[#241a5a]/60 px-6 transition-opacity duration-[1400ms] ${started ? 'pointer-events-none opacity-0' : 'opacity-100'}`}>
        <div className="flex max-w-md flex-col items-center gap-5 text-center">
          <h1 className="text-[clamp(4rem,16vw,7.5rem)] font-bold leading-[.9] tracking-[-0.04em] text-cream">soothe</h1>
          <p className="font-serif text-xl italic leading-snug text-cream/90 sm:text-2xl">A small, quiet place to slow down.<br />Momo is already here.</p>
          <button className="cta mt-3" onClick={begin}>Come in</button>
        </div>
      </div>
    </div>
  )
}
