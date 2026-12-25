import { useState } from 'react'
import { CATALOG, HAIR_COLORS, saveLook, savedLook, type RedId, type RedLook } from '../character/real/looks'

/**
 * The style of a Red body: hair, hair colour and facial hair (him); clothes live in the Wardrobe and at Linden Atelier. Every change is saved on
 * this device at once and `onChange` rebuilds the preview (and the body in the world, if it is the one being worn).
 */
export function RedStyle({ id, onChange }: { id: RedId; onChange: () => void }) {
  const C = CATALOG(id), [look, setLook] = useState<RedLook>(() => savedLook(id))
  const set = (p: Partial<RedLook>) => { const l = { ...look, ...p }; setLook(l); saveLook(id, l); onChange() }
  const row = (label: string, opts: readonly { id: string; name: string }[], val: number, k: keyof RedLook) => (
    <label className="flex items-center justify-between gap-3 text-sm text-moss">
      <span className="font-semibold">{label}</span>
      <select className="rounded-xl border border-moss/20 bg-cream/80 px-2.5 py-1.5 text-sm" value={val} onChange={(e) => set({ [k]: Number(e.target.value) } as Partial<RedLook>)}>
        {opts.map((o, i) => <option key={o.id} value={i}>{o.name}</option>)}
      </select>
    </label>
  )
  return (
    <div className="glass flex flex-col gap-2 rounded-2xl p-3" aria-label="Style">
      <p className="text-xs font-semibold uppercase tracking-[.18em] text-moss/55">Style</p>
      {row('Hair', C.hair, look.hair, 'hair')}
      <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Hair colour">
        {HAIR_COLORS.map((h, i) => (
          <button key={h.id} role="radio" aria-checked={look.color === i} aria-label={h.name} title={h.name} onClick={() => set({ color: i })}
            className="h-7 w-7 rounded-full border-2 transition-transform" style={{ background: `linear-gradient(160deg, ${h.tip}, ${h.root})`, borderColor: look.color === i ? '#4a5a3a' : 'transparent', transform: look.color === i ? 'scale(1.12)' : undefined }} />
        ))}
      </div>
      {id === 'rb' && row('Face', C.extra, look.extra, 'extra')}
      <p className="text-xs text-moss/60">Clothes, shoes and accessories: open the Wardrobe from the menu, or visit Linden Atelier in Lindenbrook.</p>
    </div>
  )
}
