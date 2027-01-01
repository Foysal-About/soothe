// Silent Maze's interface (a lazy chunk): the map select, the in-run HUD with touch controls, pause, death and escape.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import './maze.css'
import type { Game } from '../three/game'
import type { MazeOptions, MazeView } from '../three/maze/mode'
import { DIFFS, MAPS } from '../three/maze/config'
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

/* ------------------------------------------------------------------ the map select ------------------------------------------------------------------ */

export function MazeMenu({ onStart, onClose, from, error, busy }: { onStart: (o: MazeOptions) => void; onClose: () => void; from: 'title' | 'world' | 'maze'; error?: string; busy?: boolean }) {
  const rec = useMemo(() => records(), [])
  const [map, setMap] = useState(() => (MAPS.some((f) => f.id === rec.last.facility) ? rec.last.facility : MAPS[0].id))
  const [diff, setDiff] = useState(() => (DIFFS.some((d) => d.id === rec.last.diff) ? rec.last.diff : 'hunted'))
  const touch = coarse(), sel = MAPS.find((m) => m.id === map) ?? MAPS[0]
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }; addEventListener('keydown', k, true); return () => removeEventListener('keydown', k, true) }, [onClose])
  return (
    <div className="mz mz-screen" role="dialog" aria-modal="true" aria-label="Silent Maze">
      <div className="mx-auto grid min-h-full max-w-6xl content-center gap-5 px-5 py-6 [@media(max-height:500px)]:gap-3 [@media(max-height:500px)]:py-3" style={{ paddingLeft: 'max(1.25rem, env(safe-area-inset-left))', paddingRight: 'max(1.25rem, env(safe-area-inset-right))' }}>
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="mz-cap mz-mono">Horror survival · first person</p>
            <h1 className="mz-title mt-1 text-4xl sm:text-6xl [@media(max-height:500px)]:text-3xl">Silent Maze</h1>
          </div>
          <p className="max-w-xl text-sm text-[var(--dim)] [@media(max-height:500px)]:hidden">A labyrinth, a light, a plasma gun with a few cells, and something that hunts you by sound. Find three access items to open the way, reach the exit and survive until it lets you out. The longer you last, the faster it gets.</p>
        </header>
        <div className="grid gap-4 md:grid-cols-[1.7fr_1fr] [@media(max-height:500px)]:grid-cols-[1.7fr_1fr]">
          <section aria-label="Maze" className="mz-maps">
            {MAPS.map((f) => {
              const b = rec.best[bestKey(f.id, diff)]
              return (
                <button key={f.id} className="mz-opt mz-map" aria-pressed={map === f.id} onClick={() => setMap(f.id)}>
                  <span className="mz-sw" style={{ background: `linear-gradient(135deg, ${f.swatch[0]}, ${f.swatch[1]})` }} aria-hidden />
                  <span className="mz-cap mz-mono block truncate">{f.tag}</span>
                  <span className="block text-[15px] font-bold leading-tight">{f.name}</span>
                  <span className="mz-mono mt-0.5 block truncate text-[11px] text-[#ff8a7a]">{f.hunter.name}{f.hunter.count > 1 ? ` ×${f.hunter.count}` : ''}</span>
                  {b ? <span className="mz-mono block text-[11px] text-[var(--amber)]">Best {fmtTime(b)}</span> : null}
                </button>
              )
            })}
          </section>
          <section aria-label="Difficulty" className="grid content-start gap-2">
            <p className="text-xs leading-snug text-[var(--dim)] [@media(max-height:420px)]:hidden">{sel.blurb}</p>
            {DIFFS.map((d) => (
              <button key={d.id} className="mz-opt !py-2" aria-pressed={diff === d.id} onClick={() => setDiff(d.id)}>
                <span className="block font-bold">{d.name}</span><span className="block text-xs text-[var(--dim)] [@media(max-height:420px)]:hidden">{d.blurb}</span>
              </button>
            ))}
            {error && <p role="alert" className="text-sm text-[#ffb2a8]">{error}</p>}
            <button className="mz-go mt-1" disabled={busy} aria-busy={busy} onClick={() => onStart({ map, diff })}>{busy ? 'Entering…' : 'Enter the maze'}</button>
            <button className="mz-ghost" disabled={busy} onClick={onClose}>{from === 'world' ? 'Back to the meadow' : 'Back'}</button>
          </section>
        </div>
        <footer className="grid gap-1 text-xs text-[var(--dim)]">
          {touch
            ? <p>Left thumb moves · drag anywhere to look · Fire, Sprint, Use, Boost and Light on the right.</p>
            : <p className="mz-mono">WASD move · mouse look · Shift sprint · click / G plasma · F light · E use · B adrenaline · Q med kit · R battery · C crouch · Esc pause</p>}
          <p>Contains darkness, pursuit, jump scares and sudden loud sounds. Their strength follows Settings → Horror intensity. Runs {rec.runs} · escapes {rec.escapes}.</p>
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
const I = {
  bat: 'M7 7h10v12H7zM10 4h4v3M10 12h4', med: 'M5 7h14v12H5zM9 7V4h6v3M12 10v6M9 13h6', light: 'M9 3h6v5l-2 3v9h-2v-9L9 8z',
  fire: 'M3 12h9l2-3h7v6h-7l-2-3M7 12v5h3', boost: 'M13 2 4 14h7l-1 8 9-12h-7z',
  run: 'M13 4a1.5 1.5 0 1 0 0-.01M8 21l3-7 3 3v4M9 10l4-2 3 4 3 1M13 8l-2 6-4 1', crouch: 'M12 4a1.5 1.5 0 1 0 0-.01M8 20l2-5h5l1 5M10 15l-1-5 4-1 3 3',
  use: 'M8 13V6a1.5 1.5 0 0 1 3 0v5m0-6a1.5 1.5 0 0 1 3 0v6m0-4a1.5 1.5 0 0 1 3 0v6a7 7 0 0 1-7 7c-2.5 0-4-1.2-5.5-3L3 15a1.5 1.5 0 0 1 2.3-1.9L8 15.5',
}
const Keys = ({ n, small }: { n: number; small?: boolean }) => (
  <span className="flex gap-1" aria-label={`${n} of 3 found`}>{[1, 2, 3].map((i) => <span key={i} className={`mz-card ${small ? '!h-[9px] !w-[14px]' : ''}`} style={{ background: i <= n ? CARD[i] : 'transparent', borderColor: CARD[i] }} />)}</span>
)

interface HudProps { game: Game; blocked: boolean; from: 'title' | 'world'; onExit: () => void; onRestart: (o: MazeOptions) => void; onMenu: () => void; onSettings: () => void }

export function MazeHud({ game, blocked, from, onExit, onRestart, onMenu, onSettings }: HudProps) {
  const [v, setV] = useState<MazeView | null>(null)
  const last = useRef(''); const touch = useMemo(() => coarse(), []); const g0 = useMemo(() => grain(), [])
  useEffect(() => {
    const id = setInterval(() => { try { const n = game.maze?.view() ?? null; if (n) n.time = Math.floor(n.time); const j = n ? JSON.stringify(n) : ''; if (j !== last.current) { last.current = j; setV(n) } } catch (e) { console.warn('[soothe] maze hud', e) } }, 100)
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
  const m = game.maze!, play = v.phase === 'play', live = play || v.phase === 'paused', hold = (on: boolean) => (e: React.PointerEvent) => { e.preventDefault(); game.input.sprint = on }
  const tap = (f: () => void) => (e: React.PointerEvent) => { e.preventDefault(); f() }
  const low = v.hp < 35, boosted = v.boost > 0
  return (
    <div className="mz">
      {/* the picture: vignette with fear, grain, the red edge of a wound, the green rush of adrenaline */}
      <div className="mz-fx mz-vig" style={{ opacity: 0.55 + v.fear * 0.45 }} />
      {v.hurt > 0 && <div className="mz-fx mz-hurt" style={{ opacity: v.hurt }} />}
      {low && play && <div className="mz-fx mz-low" />}
      {boosted && play && <div className="mz-fx mz-boost" />}
      {v.chased && play && <div className="mz-fx mz-chase" />}
      <div className="mz-fx mz-grain" style={{ backgroundImage: `url(${g0})` }} />
      {(v.phase === 'dying' || v.phase === 'escaping') && <div className={`mz-fx ${v.phase === 'dying' ? 'mz-dying' : ''}`} style={v.phase === 'escaping' ? { background: 'rgba(255,248,230,.25)' } : undefined} />}

      {play && <span className="mz-reticle" style={{ ['--k' as string]: String(1 - v.cooldown / 0.85) }} aria-hidden />}

      {/* the run: timer and how angry it is, top centre */}
      {live && (
        <div className={`pointer-events-none fixed left-1/2 top-2 grid -translate-x-1/2 justify-items-center gap-1 ${touch ? 'w-[min(22rem,42vw)]' : 'w-64 sm:top-4'}`} style={{ marginTop: 'env(safe-area-inset-top)' }}>
          <p className="mz-timer mz-mono" aria-label="Time survived">{fmtTime(v.time)}</p>
          {touch && (
            <div aria-label="Condition" className="mz-panel flex w-full items-center gap-2 !rounded-full px-3 py-1.5">
              <span className={`mz-mono text-[11px] ${low ? 'text-[var(--red)]' : ''}`}>{v.hp}</span><span className="flex-1"><Bar k={v.hp / 100} color={low ? 'var(--red)' : '#d9d4c7'} seg label="Health" /></span>
              <span className="flex-1"><Bar k={boosted ? 1 : v.stamina} color={boosted ? 'var(--green)' : v.exhausted ? '#9a5a3a' : 'var(--teal)'} label="Stamina" /></span>
              <span className="flex-1"><Bar k={v.battery} color={v.battery < 0.15 ? 'var(--red)' : 'var(--amber)'} label="Flashlight battery" /></span>
            </div>
          )}
          <div className="mz-rage" title="Aggression" aria-label={`Aggression ${Math.round(v.rage * 100)} percent`}><i style={{ width: `${v.rage * 100}%` }} /></div>
          {v.chased && play && <p className="mz-hunted mz-mono">Hunted</p>}
        </div>
      )}

      {/* objective, top left */}
      {live && (
        <aside aria-label="Objective" className={`mz-panel pointer-events-none fixed left-3 top-3 p-3 ${touch ? 'max-w-[13rem] !p-2.5' : 'max-w-[17rem] sm:left-5 sm:top-5'}`} style={{ marginLeft: 'env(safe-area-inset-left)' }}>
          <p className="mz-cap mz-mono truncate">{v.map} · {v.diff}</p>
          <p className="mt-1 text-sm font-bold leading-snug text-[var(--amber)]">{v.objective}</p>
          <div className="mt-1.5 flex items-center justify-between gap-2"><Keys n={v.inv.card} small={touch} /><span className="mz-mono text-[10px] text-[var(--dim)]">{v.zone}</span></div>
          <p className="mt-1.5 text-[11px] leading-snug text-[var(--dim)] [@media(max-height:420px)]:hidden">{v.hint}</p>
        </aside>
      )}

      {/* vitals (desktop), bottom left */}
      {live && !touch && (
        <div aria-label="Condition" className="mz-panel pointer-events-none fixed bottom-5 left-5 grid w-56 gap-1.5 p-3">
          <div className="flex items-center justify-between text-[11px]"><span className="mz-cap">Health</span><span className={`mz-mono ${low ? 'text-[var(--red)]' : ''}`}>{v.hp}</span></div>
          <Bar k={v.hp / 100} color={low ? 'var(--red)' : '#d9d4c7'} seg label="Health" />
          <div className="flex items-center justify-between text-[11px]"><span className="mz-cap">{boosted ? 'Adrenaline' : v.exhausted ? 'Winded' : 'Stamina'}</span>{boosted && <span className="mz-mono text-[var(--green)]">{Math.ceil(v.boost)}s</span>}</div>
          <Bar k={boosted ? v.boost / 8 : v.stamina} color={boosted ? 'var(--green)' : v.exhausted ? '#9a5a3a' : 'var(--teal)'} label="Stamina" />
          <div className="flex items-center justify-between text-[11px]"><span className="mz-cap">Light {v.light ? 'on' : 'off'}</span><span className={`mz-mono ${v.battery < 0.15 ? 'text-[var(--red)]' : ''}`}>{Math.round(v.battery * 100)}%</span></div>
          <Bar k={v.battery} color={v.battery < 0.15 ? 'var(--red)' : 'var(--amber)'} label="Flashlight battery" />
        </div>
      )}

      {/* inventory (desktop), bottom centre */}
      {live && !touch && (
        <div aria-label="Inventory" className="fixed bottom-5 left-1/2 flex -translate-x-1/2 gap-1.5">
          <button className="mz-slot mz-slot-fire" data-empty={!v.inv.cell} aria-label={`Fire the plasma gun, ${v.inv.cell} cells`} onClick={() => m.fire()}><Ico d={I.fire} /><kbd>G</kbd><b className="mz-mono">{v.inv.cell}</b></button>
          <button className="mz-slot" data-empty={!v.inv.boost} aria-label={`Adrenaline, ${v.inv.boost} left`} onClick={() => m.useBoost()}><Ico d={I.boost} /><kbd>B</kbd><b className="mz-mono">{v.inv.boost}</b></button>
          <button className="mz-slot" data-empty={!v.inv.medkit} aria-label={`Use a med kit, ${v.inv.medkit} left`} onClick={() => m.useMedkit()}><Ico d={I.med} /><kbd>Q</kbd><b className="mz-mono">{v.inv.medkit}</b></button>
          <button className="mz-slot" data-empty={!v.inv.battery} aria-label={`Swap battery, ${v.inv.battery} spare`} onClick={() => m.swapBattery()}><Ico d={I.bat} /><kbd>R</kbd><b className="mz-mono">{v.inv.battery}</b></button>
        </div>
      )}

      {/* what you are looking at */}
      {play && v.prompt && (
        <div className="pointer-events-none fixed left-1/2 top-[60%] -translate-x-1/2" aria-live="polite">
          <div className={`mz-prompt ${v.prompt.ok ? '' : 'text-[var(--dim)]'}`}>{v.prompt.key && <span className="mz-key">{v.prompt.key}</span>}<span>{v.prompt.text}</span></div>
        </div>
      )}
      {v.msg && play && (
        <div key={v.msg.id} className={`mz-msg pointer-events-none fixed flex justify-center px-4 ${touch ? 'left-[14.5rem] right-3 top-[26%]' : 'inset-x-0 top-[17%]'}`} aria-live="polite">
          <p className={`mz-panel max-w-md px-4 py-2 text-center text-sm ${v.msg.kind === 'pa' ? 'mz-pa' : v.msg.kind === 'warn' ? 'mz-warn' : ''}`}>{v.msg.text}</p>
        </div>
      )}

      {/* touch: the stick and the right-hand cluster, kept clear of each other and of the prompt */}
      {touch && play && (
        <>
          <div className="mz-stick contents"><Joystick clip={false} onMove={(x, y) => { game.input.stick.x = x; game.input.stick.y = y }} /></div>
          <div className="fixed bottom-0 right-0 h-[240px] w-[260px]" style={{ marginRight: 'env(safe-area-inset-right)', marginBottom: 'env(safe-area-inset-bottom)' }}>
            <button className="mz-btn fire absolute bottom-5 right-5 h-[82px] w-[82px]" disabled={!v.inv.cell} aria-label={`Fire the plasma gun, ${v.inv.cell} cells`} onPointerDown={tap(() => m.fire())}><span className="grid place-items-center gap-0.5"><Ico d={I.fire} />{v.inv.cell}</span></button>
            <button className="mz-btn absolute bottom-6 right-[114px] h-[66px] w-[66px]" aria-label="Sprint (hold)" onPointerDown={hold(true)} onPointerUp={hold(false)} onPointerCancel={hold(false)} onPointerLeave={hold(false)}><span className="grid place-items-center"><Ico d={I.run} />Sprint</span></button>
            <button className="mz-btn use absolute bottom-[110px] right-[20px] h-[58px] w-[58px]" aria-label={v.prompt?.text ?? 'Use'} onPointerDown={tap(() => m.interact())}><span className="grid place-items-center"><Ico d={I.use} />Use</span></button>
            <button className="mz-btn boost absolute bottom-[96px] right-[96px] h-[52px] w-[52px]" disabled={!v.inv.boost} aria-pressed={boosted} aria-label={`Adrenaline, ${v.inv.boost} left`} onPointerDown={tap(() => m.useBoost())}><span className="grid place-items-center"><Ico d={I.boost} />{v.inv.boost}</span></button>
            <button className="mz-btn absolute bottom-[176px] right-[62px] h-[46px] w-[46px]" aria-pressed={v.light} aria-label="Flashlight" onPointerDown={tap(() => m.toggleLight())}><Ico d={I.light} /></button>
            <button className="mz-btn absolute bottom-[160px] right-[120px] h-[44px] w-[44px]" disabled={!v.inv.medkit} aria-label={`Use a med kit, ${v.inv.medkit} left`} onPointerDown={tap(() => m.useMedkit())}><span className="grid place-items-center"><Ico d={I.med} />{v.inv.medkit}</span></button>
            <button className="mz-btn absolute bottom-[100px] right-[162px] h-[44px] w-[44px]" disabled={!v.inv.battery} aria-label={`Swap battery, ${v.inv.battery} spare`} onPointerDown={tap(() => m.swapBattery())}><span className="grid place-items-center"><Ico d={I.bat} />{v.inv.battery}</span></button>
            <button className="mz-btn absolute bottom-[30px] right-[194px] h-[42px] w-[42px]" aria-pressed={v.crouch} aria-label="Crouch" onPointerDown={tap(() => m.toggleCrouch())}><Ico d={I.crouch} /></button>
          </div>
        </>
      )}

      {/* pause and fullscreen, top right */}
      {live && (
        <div className="fixed right-3 top-3 flex gap-1.5" style={{ marginRight: 'env(safe-area-inset-right)' }}>
          {touch && canFullscreen() && <button className="mz-btn h-10 w-10 !rounded-xl" aria-label="Fullscreen" onClick={() => void toggleFullscreen()}>⤢</button>}
          <button className="mz-btn h-10 w-10 !rounded-xl" aria-label="Pause" onClick={() => m.pause(true)}><Ico d="M8 5v14M16 5v14" /></button>
        </div>
      )}

      {v.phase === 'paused' && !blocked && (
        <Overlay label="Paused">
          <p className="mz-cap mz-mono">{v.map} · {v.tag} · {v.diff}</p>
          <h2 className="mz-end mt-1 text-3xl">Paused</h2>
          <p className="mz-mono mt-1 text-sm text-[var(--dim)]">Survived {fmtTime(v.time)} · {v.hunter} is still out there</p>
          <nav className="mt-4 grid w-full max-w-xs gap-1" aria-label="Pause menu">
            <button className="mz-item" onClick={resume}>Resume</button>
            <button className="mz-item" onClick={() => game.mazeOpts && onRestart(game.mazeOpts)}>Restart this maze</button>
            <button className="mz-item" onClick={() => game.mazeOpts && onRestart({ ...game.mazeOpts, seed: 0 })}>New layout</button>
            <button className="mz-item" onClick={onMenu}>Choose another maze</button>
            <button className="mz-item" onClick={onSettings}>Settings</button>
            <button className="mz-item text-[#ffb2a8]" onClick={onExit}>{from === 'world' ? 'Leave · back to the meadow' : 'Leave · back to the title'}</button>
          </nav>
        </Overlay>
      )}

      {v.end && (
        <Overlay label={v.end.title} kind={v.end.escaped ? 'mz-out' : 'mz-dead'}>
          <h2 className="mz-end text-4xl sm:text-6xl">{v.end.title}</h2>
          <p className="mt-3 max-w-md text-center text-sm text-[var(--dim)]">{v.end.cause}</p>
          <dl className="mz-mono mt-5 grid grid-cols-2 gap-x-8 gap-y-1 text-sm sm:grid-cols-4">
            <Stat k="Survived" v={fmtTime(v.end.time)} /><Stat k={`${v.key[0].toUpperCase()}${v.key.slice(1)}s`} v={`${v.end.cards}/3`} /><Stat k="Shots" v={String(v.end.shots)} /><Stat k="Hits" v={String(v.end.hits)} />
          </dl>
          {v.end.escaped && <p className="mz-mono mt-3 text-sm text-[var(--amber)]">{v.end.newBest ? 'New best escape' : v.end.best ? `Best ${fmtTime(v.end.best)}` : ''}</p>}
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <button className="mz-go" onClick={() => game.mazeOpts && onRestart(v.end!.escaped ? { ...game.mazeOpts, seed: 0 } : game.mazeOpts)}>{v.end.escaped ? 'Another run' : 'Try again'}</button>
            <button className="mz-ghost" onClick={onMenu}>Another maze</button>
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
