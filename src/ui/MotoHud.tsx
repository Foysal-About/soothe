import { useEffect, useMemo, useRef } from 'react'
import type { Game } from '../three/game'
import { IDLE, LIMIT, REDLINE } from '../three/vehicles/motorcycle'

// The Classic 350's instruments: an analogue speedometer (0 to 140 km/h over 240°) with a digital readout, a tachometer arc
// round it (red past 6100 rpm), the gear, fuel, engine status, headlight and indicator tell-tales; and the switchgear
// (indicators, hazards, light, horn, engine). On touch screens a throttle (press higher up for more, like twisting the
// grip) and a brake sit by the right thumb; the stick on the left leans the bike. Every value is written straight into the
// DOM from one animation frame loop, so React never re-renders while you ride.

const SWEEP = 240, R1 = 64, R2 = 72, C2 = 2 * Math.PI * R2, ARC = (C2 * SWEEP) / 360
const TICKS = Array.from({ length: 8 }, (_, i) => i * 20)
const at = (f: number, r: number) => { const a = ((150 + SWEEP * f) * Math.PI) / 180; return [80 + Math.cos(a) * r, 80 + Math.sin(a) * r] }

function Arrow({ dir }: { dir: 1 | -1 }) {
  return <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden><path d={dir < 0 ? 'M3 12l8-7v4h10v6H11v4z' : 'M21 12l-8-7v4H3v6h10v4z'} fill="currentColor" /></svg>
}

export function MotoHud({ game, driver }: { game: () => Game | null; driver: boolean }) {
  const touch = useMemo(() => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches, [])
  const needle = useRef<SVGGElement>(null), tach = useRef<SVGCircleElement>(null), kmh = useRef<HTMLSpanElement>(null), gear = useRef<HTMLSpanElement>(null)
  const rpm = useRef<HTMLSpanElement>(null), fuel = useRef<HTMLDivElement>(null), fuelLow = useRef<HTMLSpanElement>(null), status = useRef<HTMLSpanElement>(null)
  const indL = useRef<HTMLSpanElement>(null), indR = useRef<HTMLSpanElement>(null), head = useRef<HTMLSpanElement>(null), engBtn = useRef<HTMLButtonElement>(null)
  const lightBtn = useRef<HTMLButtonElement>(null), hazBtn = useRef<HTMLButtonElement>(null), lBtn = useRef<HTMLButtonElement>(null), rBtn = useRef<HTMLButtonElement>(null)
  const thrPad = useRef<HTMLDivElement>(null), thrFill = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let id = 0, sp = 0
    const loop = () => {
      id = requestAnimationFrame(loop)
      const m = game()?.outer.moto; if (!m) return
      sp += (Math.abs(m.v) * 3.6 - sp) * 0.25 // the needle has a little weight
      const f = Math.min(1, sp / 140), on = m.running || m.starting > 0, bl = m.blinkOn
      needle.current?.setAttribute('transform', `rotate(${150 + SWEEP * f} 80 80)`)
      tach.current?.setAttribute('stroke-dasharray', `${(ARC * Math.min(1, m.rpm / 7000)).toFixed(1)} ${C2.toFixed(1)}`)
      if (tach.current) tach.current.style.stroke = m.rpm > REDLINE ? '#ff5a4a' : '#f0c46a'
      if (kmh.current) kmh.current.textContent = String(Math.round(sp))
      if (gear.current) gear.current.textContent = !on ? '–' : m.gear === 0 ? 'N' : String(m.gear)
      if (rpm.current) rpm.current.textContent = on ? (m.rpm / 1000).toFixed(1) : '0.0'
      if (fuel.current) { fuel.current.style.height = `${Math.round(m.fuel * 100)}%`; fuel.current.style.background = m.fuel < 0.12 ? '#ff6b5a' : '#9fd39a' }
      if (fuelLow.current) fuelLow.current.style.opacity = m.fuel < 0.12 ? (Date.now() % 1000 < 500 ? '1' : '0.25') : '0'
      if (status.current) { const s = m.status; status.current.textContent = s === 'running' ? (m.rpm >= LIMIT - 60 ? 'Limiter' : m.rpm < IDLE * 1.3 && Math.abs(m.v) < 0.3 ? 'Idling' : 'Running') : s === 'starting' ? 'Starting…' : s === 'empty' ? 'No fuel' : 'Engine off'; status.current.dataset.s = s }
      if (indL.current) indL.current.style.opacity = bl && m.ind & 1 ? '1' : '0.18'
      if (indR.current) indR.current.style.opacity = bl && m.ind & 2 ? '1' : '0.18'
      if (head.current) head.current.style.opacity = on && m.head ? '1' : '0.18'
      engBtn.current?.setAttribute('aria-pressed', String(on)); lightBtn.current?.setAttribute('aria-pressed', String(m.head))
      hazBtn.current?.setAttribute('aria-pressed', String(m.ind === 3)); lBtn.current?.setAttribute('aria-pressed', String(m.ind === 1)); rBtn.current?.setAttribute('aria-pressed', String(m.ind === 2))
    }
    id = requestAnimationFrame(loop)
    return () => { cancelAnimationFrame(id); const g = game(); if (g) { g.input.pedal.gas = 0; g.input.pedal.brake = 0 } }
  }, [game])

  const ind = (side: 1 | 2 | 3) => { const g = game(); if (!g) return; g.outer.moto.toggleInd(side); g.mp?.sendNow() }
  const pedal = (k: 'gas' | 'brake', v: number) => { const g = game(); if (g) g.input.pedal[k] = v }
  // the throttle: how high up the pad you press is how far the grip is turned
  const twist = (e: React.PointerEvent) => { const r = thrPad.current!.getBoundingClientRect(), v = Math.max(0.2, Math.min(1, ((r.bottom - e.clientY) / r.height) * 1.15)); pedal('gas', v); if (thrFill.current) thrFill.current.style.height = `${v * 100}%`; thrPad.current!.setAttribute('aria-valuenow', String(Math.round(v * 100))) }
  const letGo = () => { pedal('gas', 0); if (thrFill.current) thrFill.current.style.height = '0%'; thrPad.current?.setAttribute('aria-valuenow', '0') }
  const hold = (k: 'gas' | 'brake') => ({
    onPointerDown: (e: React.PointerEvent) => { e.currentTarget.setPointerCapture(e.pointerId); if (k === 'gas') twist(e); else pedal('brake', 1) },
    onPointerMove: (e: React.PointerEvent) => { if (k === 'gas' && e.currentTarget.hasPointerCapture(e.pointerId)) twist(e) },
    onPointerUp: () => (k === 'gas' ? letGo() : pedal('brake', 0)), onPointerCancel: () => (k === 'gas' ? letGo() : pedal('brake', 0)), onLostPointerCapture: () => (k === 'gas' ? letGo() : pedal('brake', 0)),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  })
  const sw = 'moto-sw grid h-10 w-10 place-items-center rounded-full text-[#f3ead6] transition-colors sm:h-11 sm:w-11'

  return (
    <div className={`pointer-events-none absolute flex items-end gap-3 ${touch ? 'bottom-[max(.75rem,env(safe-area-inset-bottom))] right-3 sm:right-6' : 'bottom-[max(1.1rem,env(safe-area-inset-bottom))] right-6'}`} role="group" aria-label="Motorcycle">
      <div className="moto-glass pointer-events-auto flex flex-col items-center gap-2 rounded-[30px] px-3 pb-2.5 pt-2">
        <div className="flex w-full items-center justify-between px-1 text-[#9fe08a]">
          <span ref={indL} style={{ opacity: 0.18 }} aria-hidden><Arrow dir={-1} /></span>
          <span ref={head} className="text-[#8cc8ff]" style={{ opacity: 0.18 }} aria-hidden>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M11 5a7 7 0 0 0 0 14c1 0 2-.4 2-1.5V6.5C13 5.4 12 5 11 5Z" /><path d="M17 8h4M17 12h4M17 16h4" /></svg>
          </span>
          <span ref={indR} style={{ opacity: 0.18 }} aria-hidden><Arrow dir={1} /></span>
        </div>
        <div className="flex items-center gap-2.5">
          <div className="relative h-[150px] w-[150px] sm:h-[176px] sm:w-[176px]" aria-hidden>
            <svg viewBox="0 0 160 160" className="absolute inset-0 h-full w-full">
              <circle cx="80" cy="80" r={R2} fill="none" stroke="rgba(255,255,255,.12)" strokeWidth="5" strokeDasharray={`${ARC} ${C2}`} transform="rotate(150 80 80)" strokeLinecap="round" />
              <circle cx="80" cy="80" r={R2} fill="none" stroke="rgba(255,90,74,.55)" strokeWidth="5" strokeDasharray={`0 ${ARC * (REDLINE / 7000)} ${ARC * (1 - REDLINE / 7000)} ${C2}`} transform="rotate(150 80 80)" />
              <circle ref={tach} cx="80" cy="80" r={R2} fill="none" stroke="#f0c46a" strokeWidth="5" strokeDasharray={`0 ${C2}`} transform="rotate(150 80 80)" strokeLinecap="round" style={{ transition: 'stroke .2s' }} />
              {TICKS.map((v) => { const [x0, y0] = at(v / 140, R1), [x1, y1] = at(v / 140, R1 - 7), [tx, ty] = at(v / 140, R1 - 17); return <g key={v}><line x1={x0} y1={y0} x2={x1} y2={y1} stroke="#f3ead6" strokeWidth="2" strokeLinecap="round" /><text x={tx} y={ty} fill="rgba(243,234,214,.75)" fontSize="9" fontWeight="600" textAnchor="middle" dominantBaseline="central">{v}</text></g> })}
              {Array.from({ length: 14 }, (_, i) => { const f = (i * 10 + 10) / 140; if ((i + 1) % 2 === 0) return null; const [x0, y0] = at(f, R1), [x1, y1] = at(f, R1 - 4); return <line key={i} x1={x0} y1={y0} x2={x1} y2={y1} stroke="rgba(243,234,214,.6)" strokeWidth="1.2" /> })}
              <g ref={needle} transform="rotate(150 80 80)"><line x1="74" y1="80" x2="138" y2="80" stroke="#ff5a3c" strokeWidth="2.6" strokeLinecap="round" /><circle cx="80" cy="80" r="6" fill="#1c241f" stroke="#f0c46a" strokeWidth="1.5" /></g>
            </svg>
            <div className="absolute inset-x-0 top-[50%] flex flex-col items-center leading-none text-[#f3ead6]">
              <span ref={kmh} className="mt-3 text-[28px] font-bold tabular-nums sm:text-[32px]">0</span>
              <span className="text-[10px] font-semibold uppercase tracking-[.18em] text-[#f3ead6]/60">km/h</span>
            </div>
          </div>
          <div className="flex flex-col items-center gap-1.5 text-[#f3ead6]">
            <span className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#f3ead6]/60">Gear</span>
            <span ref={gear} className="grid h-11 w-11 place-items-center rounded-xl bg-black/35 text-[26px] font-bold tabular-nums text-[#f0c46a]">–</span>
            <span className="text-[10px] font-semibold tabular-nums text-[#f3ead6]/70"><span ref={rpm}>0.0</span>k rpm</span>
            <div className="relative mt-1 h-14 w-3 overflow-hidden rounded-full bg-black/40" title="Fuel"><div ref={fuel} className="absolute inset-x-0 bottom-0 rounded-full" style={{ height: '100%', background: '#9fd39a', transition: 'height .6s' }} /></div>
            <span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[.12em] text-[#f3ead6]/60">Fuel<span ref={fuelLow} className="text-[#ff6b5a]" style={{ opacity: 0 }}>●</span></span>
          </div>
        </div>
        <span ref={status} className="moto-status rounded-full px-3 py-0.5 text-[11px] font-semibold uppercase tracking-[.14em]">Engine off</span>
        {driver && <div className="flex items-center gap-1.5">
          <button ref={lBtn} className={sw} aria-label="Left indicator (Z)" title="Left indicator (Z)" onClick={() => ind(1)}><Arrow dir={-1} /></button>
          <button ref={hazBtn} className={sw} aria-label="Hazard lights" title="Hazard lights" onClick={() => ind(3)}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" aria-hidden><path d="M12 4 21 19H3Z" /><path d="M12 9.5 16.3 17H7.7Z" /></svg></button>
          <button ref={lightBtn} className={sw} aria-label="Headlight (L)" title="Headlight (L)" onClick={() => { const g = game(); if (g) { g.outer.moto.toggleHead(); g.mp?.sendNow() } }}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M11 5a7 7 0 0 0 0 14c1 0 2-.4 2-1.5V6.5C13 5.4 12 5 11 5Z" /><path d="M17 8h4M17 12h4M17 16h4" /></svg></button>
          <button className={sw} aria-label="Horn (H)" title="Horn (H)" onClick={() => game()?.horn()}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 10v4h3l5 4V6L7 10H4Z" /><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" /></svg></button>
          <button ref={engBtn} className={sw} aria-label="Engine start or stop (K)" title="Engine start / stop (K)" onClick={() => { const g = game(); if (g) { g.outer.moto.toggleEngine(); g.mp?.sendNow() } }}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M12 3v8" /><path d="M6.3 7.5a8 8 0 1 0 11.4 0" /></svg></button>
          <button ref={rBtn} className={sw} aria-label="Right indicator (X)" title="Right indicator (X)" onClick={() => ind(2)}><Arrow dir={1} /></button>
        </div>}
      </div>
      {driver && touch && (
        <div className="pointer-events-auto flex items-end gap-2.5 pb-1">
          <button className="moto-glass moto-pedal grid h-20 w-20 touch-none select-none place-items-center rounded-full text-sm font-bold uppercase tracking-wider text-[#f3ead6]" aria-label="Brake (hold)" {...hold('brake')}>Brake</button>
          <div ref={thrPad} className="moto-glass relative h-40 w-[4.5rem] touch-none select-none overflow-hidden rounded-[26px]" role="slider" aria-label="Throttle (press higher for more)" aria-valuemin={0} aria-valuemax={100} aria-valuenow={0} {...hold('gas')}>
            <div ref={thrFill} className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#f0c46a]/80 to-[#f0c46a]/25" style={{ height: '0%' }} />
            <span className="absolute inset-x-0 top-2 text-center text-[10px] font-bold uppercase tracking-[.14em] text-[#f3ead6]/80">Throttle</span>
          </div>
        </div>
      )}
    </div>
  )
}
