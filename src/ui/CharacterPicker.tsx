import { useEffect, useRef, useState } from 'react'
import { CHARACTERS, charCard, type CharId } from '../character/proc/registry'
import { CharPreview } from '../three/charPreview'
import { RedStyle } from './RedStyle'
import { isRed } from '../character/real/looks'

/** The character screen: a live 3D stage (drag to turn, wheel to zoom), four characters to pick from, and one Equip button. */
/** `forName`: choosing for the partner (their body changes on both screens) instead of for yourself */
export function CharacterPicker({ current, onEquip, onClose, forName }: { current: CharId; onEquip: (id: CharId) => void; onClose: () => void; forName?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null), stage = useRef<CharPreview | null>(null)
  const [sel, setSel] = useState<CharId>(current)
  const [thumbs, setThumbs] = useState<Partial<Record<CharId, string>>>({})
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    let p: CharPreview
    try { p = new CharPreview(canvas.current!) } catch { setErr('This browser cannot show the 3D preview.'); return }
    stage.current = p; p.onLoading = setBusy
    const ro = new ResizeObserver(() => p.resize()); ro.observe(canvas.current!)
    return () => { ro.disconnect(); p.dispose(); stage.current = null }
  }, [])
  useEffect(() => { void stage.current?.show(sel) }, [sel])
  useEffect(() => { // portraits for the cards: procedural ones straight away, the others once their models are in
    const t: Partial<Record<CharId, string>> = {}
    for (const c of CHARACTERS) { try { const u = CharPreview.thumb(c.id); if (u) t[c.id] = u } catch { /* no thumbnail */ } }
    setThumbs(t)
  }, [busy])
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const i = CHARACTERS.findIndex((c) => c.id === sel)
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); onClose() }
      else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.stopPropagation(); setSel(CHARACTERS[(i + 1) % CHARACTERS.length].id) }
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.stopPropagation(); setSel(CHARACTERS[(i + CHARACTERS.length - 1) % CHARACTERS.length].id) }
      else if (e.key === 'Enter') { e.stopPropagation(); e.preventDefault(); if (sel !== current) onEquip(sel) }
    }
    addEventListener('keydown', k, true)
    return () => removeEventListener('keydown', k, true)
  })

  const card = charCard(sel), equipped = sel === current
  return (
    <div className="cp fixed inset-0 z-[60] overflow-hidden" role="dialog" aria-modal="true" aria-label={forName ? `Choose a character for ${forName}` : 'Choose your character'}>
      <div className="cp-bg" aria-hidden />
      <div className="relative mx-auto grid h-full max-w-6xl grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-4 p-4 max-[760px]:grid-cols-1 max-[760px]:grid-rows-[minmax(0,1fr)_auto] sm:p-6 [@media(max-height:500px)]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] [@media(max-height:500px)]:grid-rows-1 [@media(max-height:500px)]:p-2">
        <div className="relative min-h-0 overflow-hidden rounded-[28px] cp-stage">
          <canvas ref={canvas} className="h-full w-full touch-none cursor-grab active:cursor-grabbing" aria-label={`${card.name}, drag to turn`} />
          <p className="pointer-events-none absolute inset-x-0 bottom-3 text-center font-serif text-sm italic text-moss/70">{err || (busy ? 'Waking up…' : 'Drag to turn · scroll to zoom')}</p>
          <div className="absolute left-3 top-3 flex gap-2">
            <button className="chip !min-h-9 !px-3 !text-sm" onClick={() => stage.current?.gesture('wave')}>👋 Wave</button>
            <button className="chip !min-h-9 !px-3 !text-sm" onClick={() => stage.current?.gesture('dance')}>💃 Dance</button>
          </div>
        </div>
        <div className="flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[.18em] text-moss/55">{forName ? `For ${forName}` : 'Your character'}</p>
              <h2 className="font-serif text-3xl font-semibold text-moss max-[560px]:text-2xl">{card.name}</h2>
              <p className="mt-0.5 max-w-[34ch] text-sm text-moss/70">{card.blurb}</p>
            </div>
            <button className="chip !min-h-10 !px-3.5 !text-sm" onClick={onClose} aria-label="Close">✕</button>
          </div>
          <ul className="grid grid-cols-2 gap-2.5 max-[560px]:grid-cols-4 [@media(max-height:500px)]:grid-cols-2" role="listbox" aria-label="Characters">
            {CHARACTERS.map((c) => (
              <li key={c.id}>
                <button role="option" aria-selected={sel === c.id} onClick={() => setSel(c.id)} className="cp-card" data-on={sel === c.id}>
                  <span className="cp-thumb" style={{ background: `linear-gradient(160deg, ${c.swatch[0]}33, ${c.swatch[1]}55)` }}>
                    {thumbs[c.id] ? <img src={thumbs[c.id]} alt="" draggable={false} /> : <span className="font-serif text-3xl text-moss/40">{c.name[0]}</span>}
                    {c.id === current && <span className="cp-badge">{forName ? 'Wearing' : 'Equipped'}</span>}
                  </span>
                  <span className="mt-1 block text-sm font-bold leading-tight text-moss">{c.name}</span>
                  <span className="block text-[11px] font-semibold uppercase tracking-wider text-moss/50">{c.kind === 'real' ? 'Realistic' : c.kind === 'proc' ? 'New' : 'Original'}</span>
                </button>
              </li>
            ))}
          </ul>
          {isRed(sel) && !forName && <RedStyle key={sel} id={sel} onChange={() => { void stage.current?.show(sel, true); if (sel === current) onEquip(sel) }} />}
          <button className="cta mt-auto w-full !text-lg" disabled={equipped || busy} onClick={() => onEquip(sel)}>{equipped ? (forName ? `✓ ${forName} wears ${card.name}` : '✓ Equipped') : busy ? 'One moment…' : forName ? `Give ${forName} ${card.name}` : `Equip ${card.name}`}</button>
          <p className="text-center text-xs text-moss/55">{forName ? `${forName} keeps their place and progress, and can always change back.` : 'You keep your place, your progress and your partner. Your partner sees the change at once.'}</p>
        </div>
      </div>
    </div>
  )
}
