// Site Umbra's interface (a lazy chunk): the descent menu, the in-run HUD with touch controls, pause, death and escape.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import './maze.css'
import type { Game } from '../three/game'
import type { MazeOptions, MazeView } from '../three/maze/mode'
import { DIFFS, FACILITIES } from '../three/maze/config'
import { bestKey, fmtTime, records } from '../three/maze/records'
import { Joystick } from './Joystick'
import { canFullscreen, toggleFullscreen } from './Landscape'

const coarse = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
const CARD = ['#555', '#3fbf6a', '#e0a92a', '#d8352a']

/** a little noise image for the film grain, made once */
let grainUrl = ''
function grain() {
  if (grainUrl) return grainUrl
  const c = document.createElement('canvas'); c.width = c.height = 160; const g = c.getContext('2d')!, d = g.createImageData(160, 160)
  for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255 }
  g.putImageData(d, 0, 0); return (grainUrl = c.toDataURL())
}

/* ------------------------------------------------------------------ the descent menu ------------------------------------------------------------------ */

export function MazeMenu({ onStart, onClose, from, error, busy }: { onStart: (o: MazeOptions) => void; onClose: () => void; from: 'title' | 'world' | 'maze'; error?: string; busy?: boolean }) {
  const rec = useMemo(() => records(), [])
  const [fac, setFac] = useState(() => (FACILITIES.some((f) => f.id === rec.last.facility) ? rec.last.facility : FACILITIES[0].id))
  const [diff, setDiff] = useState(() => (DIFFS.some((d) => d.id === rec.last.diff) ? rec.last.diff : 'operative'))
  const touch = coarse()
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }; addEventListener('keydown', k, true); return () => removeEventListener('keydown', k, true) }, [onClose])
  return (
    <div className="mz mz-screen" role="dialog" aria-modal="true" aria-label="Site Umbra">
      <div className="mx-auto grid min-h-full max-w-5xl content-center gap-6 px-5 py-6" style={{ paddingLeft: 'max(1.25rem, env(safe-area-inset-left))', paddingRight: 'max(1.25rem, env(safe-area-inset-right))' }}>
        <header>
          <p className="mz-cap mz-mono">Containment breach · first-person horror</p>
          <h1 className="mz-title mt-1 text-4xl sm:text-6xl">Site Umbra</h1>
          <p className="mt-2 max-w-2xl text-sm text-[var(--dim)]">You wake in a holding cell. The power is out, the doors are sealed and something tall is walking the corridors. Find the keycards, restart three generators and ride the evacuation lift up. Hide, crawl, keep your light on the things that hate it.</p>
        </header>
        <div className="grid gap-5 md:grid-cols-[1.4fr_1fr] [@media(max-height:500px)]:grid-cols-[1.4fr_1fr]">
          <section aria-label="Facility" className="grid gap-2 sm:grid-cols-2">
            {FACILITIES.map((f) => {
              const b = rec.best[bestKey(f.id, diff)]
              return (
                <button key={f.id} className="mz-opt" aria-pressed={fac === f.id} onClick={() => setFac(f.id)}>
                  <span className="mz-cap mz-mono">{f.sector} · {f.W}×{f.H}</span>
                  <span className="block text-lg font-bold">{f.name}</span>
                  <span className="block text-xs text-[var(--dim)]">{f.blurb}</span>
                  {b ? <span className="mz-mono mt-1 block text-[11px] text-[var(--amber)]">Best escape {fmtTime(b)}</span> : null}
                </button>
              )
            })}
          </section>
          <section aria-label="Difficulty" className="grid content-start gap-2">
            {DIFFS.map((d) => (
              <button key={d.id} className="mz-opt" aria-pressed={diff === d.id} onClick={() => setDiff(d.id)}>
                <span className="block font-bold">{d.name}</span><span className="block text-xs text-[var(--dim)]">{d.blurb}</span>
              </button>
            ))}
            {error && <p role="alert" className="text-sm text-[#ffb2a8]">{error}</p>}
            <button className="mz-go mt-2" disabled={busy} aria-busy={busy} onClick={() => onStart({ facility: fac, diff })}>{busy ? 'Descending…' : 'Descend'}</button>
            <button className="mz-ghost" disabled={busy} onClick={onClose}>{from === 'world' ? 'Back to the meadow' : 'Back'}</button>
          </section>
        </div>
        <footer className="grid gap-1 text-xs text-[var(--dim)]">
          {touch
            ? <p>Left thumb walks · drag anywhere to look · Use, Run, Crouch, Light and Pulse on the right · in a locker, hold Run to hold your breath.</p>
            : <p className="mz-mono">WASD move · mouse look · Shift run · C crouch · F light · E use / hide · Q med kit · R battery · G or click pulse · Space hold breath · Esc pause</p>}
          <p>Contains darkness, pursuit and sudden sounds. How hard the jolts hit follows Settings → Horror intensity. Runs {rec.runs} · escapes {rec.escapes}.</p>
        </footer>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ the HUD ------------------------------------------------------------------ */

const Bar = ({ k, color, seg, label }: { k: number; color: string; seg?: boolean; label: string }) => (
  <div className="mz-bar" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(k * 100)}>
    <i style={{ width: `${Math.max(0, Math.min(1, k)) * 100}%`, background: color }} />{seg && <span className="mz-seg" />}
  </div>
)
const Ico = ({ d }: { d: string }) => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
const I = { bat: 'M7 7h10v12H7zM10 4h4v3M10 12h4', med: 'M5 7h14v12H5zM9 7V4h6v3M12 10v6M9 13h6', pulse: 'M3 12h4l2-6 4 12 2-6h6', light: 'M9 3h6v5l-2 3v9h-2v-9L9 8z', hide: 'M5 3h14v18H5zM9 8h6M9 11h6M9 14h6', run: 'M13 4a1.5 1.5 0 1 0 0-.01M8 21l3-7 3 3v4M9 10l4-2 3 4 3 1M13 8l-2 6-4 1', crouch: 'M12 4a1.5 1.5 0 1 0 0-.01M8 20l2-5h5l1 5M10 15l-1-5 4-1 3 3', use: 'M8 13V6a1.5 1.5 0 0 1 3 0v5m0-6a1.5 1.5 0 0 1 3 0v6m0-4a1.5 1.5 0 0 1 3 0v6a7 7 0 0 1-7 7c-2.5 0-4-1.2-5.5-3L3 15a1.5 1.5 0 0 1 2.3-1.9L8 15.5' }

interface HudProps { game: Game; blocked: boolean; from: 'title' | 'world'; onExit: () => void; onRestart: (o: MazeOptions) => void; onMenu: () => void; onSettings: () => void }

export function MazeHud({ game, blocked, from, onExit, onRestart, onMenu, onSettings }: HudProps) {
  const [v, setV] = useState<MazeView | null>(null)
  const last = useRef(''); const touch = useMemo(() => coarse(), []); const g0 = useMemo(() => grain(), [])
  useEffect(() => {
    const id = setInterval(() => { try { const n = game.maze?.view() ?? null, j = n ? JSON.stringify(n) : ''; if (j !== last.current) { last.current = j; setV(n) } } catch (e) { console.warn('[soothe] maze hud', e) } }, 100)
    return () => clearInterval(id)
  }, [game])
  const resume = () => { const m = game.maze; if (!m) return; m.pause(false); if (!touch) { try { const p = game.renderer.domElement.requestPointerLock?.() as unknown as Promise<void> | undefined; p?.catch?.(() => {}) } catch { /* too soon after Esc: a click captures it */ } } }
  const blockedRef = useRef(blocked); blockedRef.current = blocked
  useEffect(() => { // Esc pauses and resumes (when the mouse is captured the browser lets it go first, and that pauses)
    const k = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || blockedRef.current) return
      const m = game.maze; if (!m) return
      if (m.phase === 'play') { e.stopPropagation(); m.pause(true) } else if (m.phase === 'paused') { e.stopPropagation(); resume() }
    }
    addEventListener('keydown', k, true); return () => removeEventListener('keydown', k, true)
  }) // eslint-disable-line react-hooks/exhaustive-deps
  if (!v) return null
  const m = game.maze!, play = v.phase === 'play', hold = (on: boolean) => (e: React.PointerEvent) => { e.preventDefault(); game.input.sprint = on }
  const tap = (f: () => void) => (e: React.PointerEvent) => { e.preventDefault(); f() }
  const low = v.hp < 35
  return (
    <div className="mz">
      {/* the picture: vignette with fear, grain, the red edge of a wound, the locker's slits */}
      <div className="mz-fx mz-vig" style={{ opacity: 0.55 + v.fear * 0.45 }} />
      {v.hurt > 0 && <div className="mz-fx mz-hurt" style={{ opacity: v.hurt }} />}
      {low && play && <div className="mz-fx mz-low" />}
      {v.hidden && <div className="mz-fx mz-slits" />}
      <div className="mz-fx mz-grain" style={{ backgroundImage: `url(${g0})` }} />
      {(v.phase === 'dying' || v.phase === 'escaping') && <div className="mz-fx" style={{ background: v.phase === 'dying' ? 'rgba(60,0,0,.55)' : 'rgba(255,248,230,.25)', transition: 'opacity 1s' }} />}

      {play && !v.hidden && <span className="mz-dot" aria-hidden />}

      {/* objectives */}
      {(play || v.phase === 'paused') && (
        <aside aria-label="Objectives" className={`mz-panel pointer-events-none fixed left-3 top-3 p-3 ${touch ? 'max-w-[12.5rem] !p-2.5' : 'max-w-[16rem] sm:left-5 sm:top-5'}`} style={{ marginLeft: 'env(safe-area-inset-left)' }}>
          <p className="mz-cap mz-mono">{v.facility} · {v.diff}</p>
          <p className="mt-0.5 text-sm font-bold text-[var(--amber)]">{v.sector}</p>
          <ul className="mt-1.5 grid gap-0.5 text-[13px]">
            {v.objectives.map((o) => <li key={o.text} className={o.done ? 'text-[var(--dim)] line-through' : ''}><span className="mz-mono mr-1.5">{o.done ? '■' : '□'}</span>{o.text}</li>)}
          </ul>
          <p className="mt-1.5 text-[11px] leading-snug text-[var(--dim)] [@media(max-height:420px)]:hidden">{v.hint}</p>
          <p className="mz-mono mt-1 flex items-center gap-2 text-[10px] text-[var(--dim)]">{fmtTime(v.time)}{touch && <><span className="mz-card !h-[9px] !w-[14px]" style={{ background: CARD[v.inv.card] }} />L{v.inv.card}</>}</p>
        </aside>
      )}

      {/* vitals: a panel bottom left on a desktop; on touch a slim strip at the top centre (the stick lives bottom left, the buttons bottom right) */}
      {(play || v.phase === 'paused') && !touch && (
        <div aria-label="Condition" className="mz-panel pointer-events-none fixed bottom-5 left-5 grid w-56 gap-1.5 p-3">
          <div className="flex items-center justify-between text-[11px]"><span className="mz-cap">Health</span><span className={`mz-mono ${low ? 'text-[var(--red)]' : ''}`}>{v.hp}</span></div>
          <Bar k={v.hp / 100} color={low ? 'var(--red)' : '#d9d4c7'} seg label="Health" />
          <div className="flex items-center justify-between text-[11px]"><span className="mz-cap">{v.exhausted ? 'Winded' : 'Stamina'}</span></div>
          <Bar k={v.stamina} color={v.exhausted ? '#9a5a3a' : 'var(--teal)'} label="Stamina" />
          <div className="flex items-center justify-between text-[11px]"><span className="mz-cap">Light {v.light ? 'on' : 'off'}</span><span className={`mz-mono ${v.battery < 0.15 ? 'text-[var(--red)]' : ''}`}>{Math.round(v.battery * 100)}%</span></div>
          <Bar k={v.battery} color={v.battery < 0.15 ? 'var(--red)' : 'var(--amber)'} label="Flashlight battery" />
          {v.safe >= 0 && <p className="mz-mono text-[11px] text-[#5dff95]">SEALED · {Math.ceil(v.safe)} s</p>}
        </div>
      )}
      {(play || v.phase === 'paused') && touch && (
        <div aria-label="Condition" className="mz-panel pointer-events-none fixed left-1/2 top-2 flex w-[min(21rem,40vw)] -translate-x-1/2 items-center gap-2 !rounded-full px-3 py-1.5">
          <span className={`mz-mono text-[11px] ${low ? 'text-[var(--red)]' : ''}`}>{v.hp}</span><span className="flex-1"><Bar k={v.hp / 100} color={low ? 'var(--red)' : '#d9d4c7'} seg label="Health" /></span>
          <span className="flex-1"><Bar k={v.stamina} color={v.exhausted ? '#9a5a3a' : 'var(--teal)'} label="Stamina" /></span>
          <span className="flex-1"><Bar k={v.battery} color={v.battery < 0.15 ? 'var(--red)' : 'var(--amber)'} label="Flashlight battery" /></span>
          {v.safe >= 0 && <span className="mz-mono text-[10px] text-[#5dff95]">{Math.ceil(v.safe)}s</span>}
        </div>
      )}

      {/* equipment (a desktop row; on touch the med kit and battery are buttons in the cluster, the card is in the objectives) */}
      {(play || v.phase === 'paused') && !touch && (
        <div aria-label="Equipment" className="fixed bottom-5 left-1/2 flex -translate-x-1/2 gap-1.5">
          <span className="mz-slot" title={`Keycard level ${v.inv.card}`} data-empty={!v.inv.card}><span className="mz-card" style={{ background: CARD[v.inv.card] }} /><kbd>ID</kbd><b className="mz-mono">L{v.inv.card}</b></span>
          <button className="mz-slot" data-empty={!v.inv.battery} aria-label={`Swap battery, ${v.inv.battery} spare`} onClick={() => m.swapBattery()}><Ico d={I.bat} /><kbd>R</kbd><b className="mz-mono">{v.inv.battery}</b></button>
          <button className="mz-slot" data-empty={!v.inv.medkit} aria-label={`Use a med kit, ${v.inv.medkit} left`} onClick={() => m.useMedkit()}><Ico d={I.med} /><kbd>Q</kbd><b className="mz-mono">{v.inv.medkit}</b></button>
          <span className="mz-slot" data-empty={!v.inv.cell} title="Pulse emitter charges"><Ico d={I.pulse} /><kbd>G</kbd><b className="mz-mono">{v.inv.cell}</b></span>
        </div>
      )}

      {/* what you are looking at */}
      {play && v.prompt && !v.note && (
        <div className="pointer-events-none fixed left-1/2 top-[60%] -translate-x-1/2" aria-live="polite">
          <div className={`mz-prompt ${v.prompt.ok ? '' : 'text-[var(--dim)]'}`}>
            {v.prompt.key && <span className="mz-key">{v.prompt.key}</span>}<span>{v.prompt.text}</span>
          </div>
          {v.prompt.progress > 0 && <div className="mz-bar mx-auto mt-1.5 w-40"><i style={{ width: `${v.prompt.progress * 100}%`, background: 'var(--amber)' }} /></div>}
        </div>
      )}
      {v.hidden && play && (
        <div className="pointer-events-none fixed left-1/2 top-[24%] grid w-60 -translate-x-1/2 gap-1.5 text-center text-sm" role="status">
          <span className={v.close && !v.holding ? 'text-[var(--red)]' : 'text-[var(--dim)]'}>{v.close ? (v.holding ? 'Hold it… hold it…' : `It is right outside. Hold your breath${touch ? '' : ' (Space)'}!`) : 'Hiding. Keep still.'}</span>
          <Bar k={v.breath} color={v.breath < 0.3 ? 'var(--red)' : '#9fd8ff'} label="Breath" />
        </div>
      )}
      {v.msg && play && (
        <div key={v.msg.id} className={`mz-msg pointer-events-none fixed flex justify-center px-4 ${touch ? 'left-[13.5rem] right-3 top-[15%]' : 'inset-x-0 top-[13%]'}`} aria-live="polite">
          <p className={`mz-panel max-w-md px-4 py-2 text-center text-sm ${v.msg.kind === 'pa' ? 'mz-pa' : v.msg.kind === 'warn' ? 'mz-warn' : ''}`}>{v.msg.kind === 'pa' && <span className="mz-mono mr-2 text-[10px] opacity-70">◉ PA</span>}{v.msg.text}</p>
        </div>
      )}
      {v.note && play && (
        <button className="mz-note fixed left-1/2 top-1/2 w-[min(26rem,88vw)] -translate-x-1/2 -translate-y-1/2 p-5 text-left" onClick={() => m.interact()}>
          <p className="text-xs uppercase tracking-widest opacity-60">{v.note.title}</p>
          <p className="mt-2 text-[15px] leading-relaxed">{v.note.text}</p>
          <p className="mt-3 text-xs opacity-50">{touch ? 'Tap to put it away' : 'E to put it away'}</p>
        </button>
      )}

      {/* touch: the stick and the right-hand cluster, kept clear of each other and of the prompt */}
      {touch && play && (
        <>
          <div className="mz-stick contents"><Joystick clip={false} onMove={(x, y) => { game.input.stick.x = x; game.input.stick.y = y }} /></div>
          <div className="fixed bottom-0 right-0 h-[230px] w-[250px]" style={{ marginRight: 'env(safe-area-inset-right)', marginBottom: 'env(safe-area-inset-bottom)' }}>
            <button className="mz-btn use absolute bottom-5 right-5 h-[78px] w-[78px]" aria-label={v.prompt?.text ?? 'Use'} onPointerDown={tap(() => m.interact())}><span className="grid place-items-center gap-0.5"><Ico d={v.hidden ? I.hide : I.use} />{v.hidden ? 'Leave' : 'Use'}</span></button>
            <button className="mz-btn absolute bottom-6 right-[110px] h-[62px] w-[62px]" aria-label={v.hidden ? 'Hold breath (hold)' : 'Run (hold)'} onPointerDown={hold(true)} onPointerUp={hold(false)} onPointerCancel={hold(false)} onPointerLeave={hold(false)}>
              <span className="grid place-items-center"><Ico d={I.run} />{v.hidden ? 'Breath' : 'Run'}</span>
            </button>
            <button className="mz-btn absolute bottom-[100px] right-[22px] h-[52px] w-[52px]" disabled={!v.inv.cell} aria-label={`Pulse emitter, ${v.inv.cell} charges`} onPointerDown={tap(() => m.fire())}><span className="grid place-items-center"><Ico d={I.pulse} />{v.inv.cell}</span></button>
            <button className="mz-btn absolute bottom-[90px] right-[96px] h-[50px] w-[50px]" aria-pressed={v.crouch} aria-label="Crouch" onPointerDown={tap(() => m.toggleCrouch())}><Ico d={I.crouch} /></button>
            <button className="mz-btn absolute bottom-[160px] right-[56px] h-[46px] w-[46px]" aria-pressed={v.light} aria-label="Flashlight" onPointerDown={tap(() => m.toggleLight())}><Ico d={I.light} /></button>
            <button className="mz-btn absolute bottom-[160px] right-[112px] h-[44px] w-[44px]" disabled={!v.inv.medkit} aria-label={`Use a med kit, ${v.inv.medkit} left`} onPointerDown={tap(() => m.useMedkit())}><span className="grid place-items-center"><Ico d={I.med} />{v.inv.medkit}</span></button>
            <button className="mz-btn absolute bottom-[100px] right-[166px] h-[44px] w-[44px]" disabled={!v.inv.battery} aria-label={`Swap battery, ${v.inv.battery} spare`} onPointerDown={tap(() => m.swapBattery())}><span className="grid place-items-center"><Ico d={I.bat} />{v.inv.battery}</span></button>
          </div>
        </>
      )}

      {/* pause and fullscreen, top right */}
      {(play || v.phase === 'paused') && (
        <div className="fixed right-3 top-3 flex gap-1.5" style={{ marginRight: 'env(safe-area-inset-right)' }}>
          {touch && canFullscreen() && <button className="mz-btn h-10 w-10 !rounded-xl" aria-label="Fullscreen" onClick={() => void toggleFullscreen()}>⤢</button>}
          <button className="mz-btn h-10 w-10 !rounded-xl" aria-label="Pause" onClick={() => m.pause(true)}><Ico d="M8 5v14M16 5v14" /></button>
        </div>
      )}

      {v.phase === 'paused' && !blocked && (
        <Overlay label="Paused">
          <p className="mz-cap mz-mono">{v.facility} · {v.level} · {v.diff}</p>
          <h2 className="mz-end mt-1 text-3xl">Paused</h2>
          <nav className="mt-4 grid w-full max-w-xs gap-1" aria-label="Pause menu">
            <button className="mz-item" onClick={resume}>Resume</button>
            <button className="mz-item" onClick={() => game.mazeOpts && onRestart(game.mazeOpts)}>Restart this run</button>
            <button className="mz-item" onClick={onMenu}>Choose another facility</button>
            <button className="mz-item" onClick={onSettings}>Settings</button>
            <button className="mz-item text-[#ffb2a8]" onClick={onExit}>{from === 'world' ? 'Leave · back to the meadow' : 'Leave · back to the title'}</button>
          </nav>
        </Overlay>
      )}

      {v.end && (
        <Overlay label={v.end.title} kind={v.end.escaped ? 'mz-out' : 'mz-dead'}>
          <h2 className="mz-end text-4xl sm:text-5xl">{v.end.title}</h2>
          <p className="mt-3 max-w-md text-center text-sm text-[var(--dim)]">{v.end.cause}</p>
          <dl className="mz-mono mt-5 grid grid-cols-2 gap-x-8 gap-y-1 text-sm sm:grid-cols-4">
            <Stat k="Time" v={fmtTime(v.end.time)} /><Stat k="Keycards" v={`${v.end.cards}/3`} /><Stat k="Generators" v={`${v.end.gens}/3`} /><Stat k="Pages" v={String(v.end.notes)} />
          </dl>
          {v.end.escaped && <p className="mz-mono mt-3 text-sm text-[var(--amber)]">{v.end.newBest ? 'New best escape' : v.end.best ? `Best ${fmtTime(v.end.best)}` : ''}</p>}
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <button className="mz-go" onClick={() => game.mazeOpts && onRestart(game.mazeOpts)}>{v.end.escaped ? 'Run it again' : 'Try again'}</button>
            <button className="mz-ghost" onClick={onMenu}>Another facility</button>
            <button className="mz-ghost" onClick={onExit}>Leave</button>
          </div>
        </Overlay>
      )}
    </div>
  )
}

function Overlay({ label, kind = '', children }: { label: string; kind?: string; children: ReactNode }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={label} className={`fixed inset-0 z-40 grid place-items-center overflow-y-auto bg-black/75 p-6 ${kind}`} style={{ backdropFilter: 'blur(3px)' }}>
      <div className="flex w-full flex-col items-center">{children}</div>
    </div>
  )
}
const Stat = ({ k, v }: { k: string; v: string }) => <div><dt className="mz-cap">{k}</dt><dd className="text-lg text-[var(--ink)]">{v}</dd></div>
