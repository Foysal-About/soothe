import { useCallback, useEffect, useRef, useState } from 'react'
import { Game } from './three/game'
import { Joystick } from './ui/Joystick'

const PHASE: Record<string, string> = { in: 'Breathe in', hold: 'Hold gently', out: 'Breathe out' }

export default function App() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const game = useRef<Game | null>(null)
  const [started, setStarted] = useState(false)
  const [ready, setReady] = useState(false)
  const [msg, setMsg] = useState<{ id: number; t: string } | null>(null)
  const [quiet, setQuiet] = useState(false)
  const [breath, setBreath] = useState<{ phase: 'in' | 'hold' | 'out'; n: number } | null>(null)
  const [locked, setLocked] = useState(false)
  const [error, setError] = useState('')
  const timer = useRef(0)
  const state = useRef({ started: false, quiet: false })
  state.current = { started, quiet }

  const say = useCallback((t: string) => {
    setMsg({ id: Date.now(), t }); clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setMsg(null), 6500)
  }, [])

  useEffect(() => {
    let g: Game
    try {
      g = new Game(canvas.current!, {
        message: (t) => { if (state.current.started && !state.current.quiet) say(t) },
        breath: (phase, n) => setBreath(phase ? { phase, n } : null),
      })
    } catch (e) { setError(String(e)); return }
    g.onLock = setLocked
    game.current = g
    if (import.meta.env.DEV) (window as unknown as { game: Game }).game = g
    const id = requestAnimationFrame(() => setReady(true))
    return () => { cancelAnimationFrame(id); g.dispose(); game.current = null }
  }, [say])

  useEffect(() => { if (game.current) game.current.ctl.quiet = quiet }, [quiet])

  const begin = () => { setStarted(true); game.current?.ctl.greet() }
  const act = (fn: () => void) => () => { setQuiet(false); fn() }
  const breathing = !!breath
  const ui = started && !quiet

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#cfe3ee]">
      <canvas ref={canvas} className="absolute inset-0 h-full w-full touch-none" onPointerDown={() => quiet && setQuiet(false)} aria-label="A peaceful open meadow. Move Momo with WASD or the joystick, look with the mouse or by dragging." />

      <div className={`pointer-events-none absolute left-5 top-4 text-2xl font-bold tracking-tight text-cream [text-shadow:0_2px_10px_rgba(47,74,54,.55)] transition-opacity duration-700 sm:left-8 sm:top-6 ${ui ? 'opacity-95' : 'opacity-0'}`}>soothe</div>

      <div aria-live="polite" className="pointer-events-none absolute inset-x-0 top-[11%] flex justify-center px-6">
        {msg && !breathing && ui && (
          <p key={msg.id} className="msg max-w-[30ch] rounded-[28px] bg-cream/95 px-6 py-3.5 text-center font-serif text-lg italic leading-snug text-moss shadow-[0_10px_30px_-12px_rgba(47,74,54,.45)] sm:max-w-[36ch] sm:text-xl">{msg.t}</p>
        )}
      </div>

      {breathing && breath && (
        <div className="pointer-events-none absolute inset-x-0 top-[9%] flex flex-col items-center gap-3">
          <div className="relative grid h-28 w-28 place-items-center sm:h-32 sm:w-32">
            <div key={`${breath.n}-${breath.phase}`} className={`absolute inset-0 rounded-full bg-cream/80 ${breath.phase === 'in' ? 'breath-in' : breath.phase === 'out' ? 'breath-out' : 'breath-hold'}`} />
          </div>
          <p className="rounded-full bg-cream/95 px-5 py-2 font-serif text-lg italic text-moss">{PHASE[breath.phase]}</p>
        </div>
      )}

      <nav aria-label="Things to do" className={`absolute inset-x-0 bottom-0 flex flex-wrap justify-end gap-2 pl-[148px] pr-3 transition-all duration-700 sm:justify-center sm:gap-2.5 sm:px-4 ${ui ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-6 opacity-0'}`} style={{ paddingBottom: 'max(1.1rem, env(safe-area-inset-bottom))' }}>
        <button className="chip" onClick={act(() => game.current?.ctl.pond())}>Sit by the pond</button>
        <button className="chip" onClick={act(() => game.current?.ctl.treeRest())}>Rest under a tree</button>
        <button className="chip" onClick={act(() => game.current?.ctl.hilltop())}>Climb a hill</button>
        <button className="chip" aria-pressed={breathing} onClick={act(() => game.current?.ctl.breathe())}>{breathing ? 'Stop breathing' : 'Breathe together'}</button>
        <button className="chip" onClick={act(() => game.current?.ctl.stretch())}>Stretch</button>
        <button className="chip" onClick={() => { game.current?.ctl.cancel(); setQuiet(true); setMsg(null) }}>Just watch</button>
      </nav>

      <div className={`transition-opacity duration-700 ${ui ? 'opacity-100' : 'pointer-events-none opacity-0'}`}>
        <Joystick onMove={(x, y) => { if (game.current) { game.current.stick.x = x; game.current.stick.y = y } }} />
      </div>

      {ui && (
        <p className="pointer-events-none absolute right-5 top-5 hidden max-w-[22ch] text-right font-serif text-sm italic text-cream/90 [text-shadow:0_1px_8px_rgba(47,74,54,.7)] sm:block">
          {locked ? 'WASD to walk · Shift to run · Esc to free the mouse' : 'Click to look around · WASD to walk'}
        </p>
      )}
      {quiet && <p className="pointer-events-none absolute inset-x-0 bottom-5 text-center font-serif text-sm italic text-cream/90 [text-shadow:0_1px_8px_rgba(47,74,54,.7)]">Tap anywhere to come back</p>}

      <div className={`absolute inset-0 grid place-items-center bg-[#2f4a36]/45 px-6 transition-opacity duration-[1400ms] ${started ? 'pointer-events-none opacity-0' : 'opacity-100'}`}>
        <div className="flex max-w-md flex-col items-center gap-5 text-center">
          <h1 className="text-[clamp(4rem,16vw,7.5rem)] font-bold leading-[.9] tracking-[-0.04em] text-cream">soothe</h1>
          <p className="font-serif text-xl italic leading-snug text-cream/95 sm:text-2xl">A small, quiet place to slow down.<br />Momo is already here.</p>
          {error ? <p className="rounded-2xl bg-cream px-4 py-3 text-sm text-moss">This browser can't show the 3D world: {error}</p> : <button className="cta mt-3" disabled={!ready} onClick={begin}>{ready ? 'Come in' : 'Growing the meadow…'}</button>}
        </div>
      </div>
    </div>
  )
}
