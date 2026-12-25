import { useEffect, useMemo, useRef, useState } from 'react'
import { CharPreview } from '../three/charPreview'
import { COLLECTIONS, COLL_NAME, ITEMS, NEEDED, SLOT_NAME, decodeWear, defaultWear, encodeWear, resolveWear, saveWear, savedWear, stockFor, wearItem, type Coll, type Item, type Slot, type Wear } from '../character/real/catalog'
import { savedLook, type RedId } from '../character/real/looks'
import { MAX_OUTFITS, balance, buy, deleteOutfit, owns, saveOutfit, unowned, useShop, wearChanged } from '../shop'
import { useProgress } from '../progress'
import { ItemIcon } from './ItemIcon'
import { sound } from '../audio/sound'

type Cat = 'all' | 'top' | 'dress' | 'outer' | 'bottom' | 'shoes' | 'acc' | 'outfits'
const CATS: [Cat, string][] = [['all', 'All'], ['top', 'Tops'], ['dress', 'Dresses'], ['outer', 'Outerwear'], ['bottom', 'Bottoms'], ['shoes', 'Shoes'], ['acc', 'Accessories'], ['outfits', 'Outfits']]
const ACC: Slot[] = ['head', 'eyes', 'neck', 'ears', 'wrist', 'bag', 'belt']
const inCat = (it: Item, c: Cat) => c === 'all' || (c === 'dress' ? !!it.fills : c === 'top' ? it.slot === 'top' && !it.fills : c === 'acc' ? ACC.includes(it.slot) : it.slot === c)
const catFor = (s: string): Cat => (s === 'all' ? 'all' : s === 'outfits' ? 'outfits' : ACC.includes(s as Slot) ? 'acc' : (s as Cat))
const NAME: Record<RedId, string> = { rb: 'Red · Him', rg: 'Red · Her' }
const P = (n: number) => `✿ ${n.toLocaleString()}`

/**
 * The boutique (and, outside it, the wardrobe): a large live preview to turn and zoom, the collection by category with
 * search and collection filters, colourways, try-on, buying and saved outfits. Trying on only changes the preview; "Wear
 * this look" saves it for that body (and the world and your partner follow, see App).
 */
export function Boutique({ mode, start, body: startBody, current, onClose, onWear }: {
  mode: 'shop' | 'wardrobe'; start: string; body: RedId; current: string | null; onClose: () => void
  /** the outfit for `id` was saved; `now`: also put that body on */
  onWear: (id: RedId, now: boolean) => void
}) {
  const shopMode = mode === 'shop'
  const canvas = useRef<HTMLCanvasElement>(null), stage = useRef<CharPreview | null>(null)
  const [body, setBody] = useState<RedId>(startBody)
  const [trial, setTrial] = useState<Wear>(() => savedWear(startBody, savedLook(startBody)))
  const [cat, setCat] = useState<Cat>(catFor(start))
  const [q, setQ] = useState('')
  const [coll, setColl] = useState<Coll | null>(null)
  const [ownedOnly, setOwnedOnly] = useState(!shopMode)
  const [sel, setSel] = useState<number | null>(null)
  const [busy, setBusy] = useState(true)
  const [err, setErr] = useState('')
  const [toast, setToast] = useState<{ t: string; bad?: boolean } | null>(null)
  const [name, setName] = useState('')
  const shop = useShop(); const prog = useProgress()
  const petals = balance(prog); void shop // re-render when purchases change
  const say = (t: string, bad = false) => { setToast({ t, bad }); window.setTimeout(() => setToast((o) => (o?.t === t ? null : o)), 4200) }

  useEffect(() => {
    let p: CharPreview
    try { p = new CharPreview(canvas.current!) } catch { setErr('This browser cannot show the 3D preview.'); return }
    stage.current = p
    const ro = new ResizeObserver(() => p.resize()); ro.observe(canvas.current!)
    return () => { ro.disconnect(); p.dispose(); stage.current = null }
  }, [])
  // rebuild the preview when the outfit changes (after a frame, so "Fitting…" shows: a build takes a moment)
  const code = encodeWear(resolveWear(body, trial))
  useEffect(() => {
    setBusy(true)
    const id = window.setTimeout(() => { try { stage.current?.showRed(body, resolveWear(body, trial)) } catch (e) { console.error('[soothe] try-on failed', e) } setBusy(false) }, 60)
    return () => clearTimeout(id)
  }, [body, code]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !(e.target as HTMLElement)?.closest?.('input')) { e.stopPropagation(); e.preventDefault(); onClose() } }
    addEventListener('keydown', k, true); return () => removeEventListener('keydown', k, true)
  })

  const items = useMemo(() => {
    const s = q.trim().toLowerCase()
    return stockFor(body).map((it) => ITEMS.indexOf(it)).filter((i) => {
      const it = ITEMS[i]
      return inCat(it, cat) && (!coll || it.col.includes(coll)) && (!ownedOnly || owns(it.id)) && (!s || it.name.toLowerCase().includes(s) || it.col.some((c) => COLL_NAME[c].toLowerCase().includes(s)) || SLOT_NAME[it.slot].toLowerCase().includes(s) || it.v.some((v) => v.n.toLowerCase().includes(s)))
    })
  }, [body, cat, coll, ownedOnly, q, shop]) // eslint-disable-line react-hooks/exhaustive-deps

  const worn = (i: number) => trial[ITEMS[i].slot]?.[0] === i
  const tryOn = (i: number, v?: number) => { setSel(i); setTrial((w) => wearItem(w, i, v ?? (w[ITEMS[i].slot]?.[0] === i ? w[ITEMS[i].slot]![1] : 0))) }
  const takeOff = (s: Slot) => setTrial((w) => { const o = { ...w }; delete o[s]; return o })
  const buyOne = (i: number) => {
    const it = ITEMS[i], r = buy(it.id)
    if (r === 'ok') { sound.chime('bell'); say(`${it.name} is yours to keep.`) }
    else if (r === 'poor') say(`You need ${P(it.price - balance())} more. Petals come from star shells, fish, souvenirs, badges and new places.`, true)
  }
  const missing = unowned(resolveWear(body, trial)), cost = missing.reduce((a, id) => a + ITEMS.find((x) => x.id === id)!.price, 0)
  const saved = encodeWear(resolveWear(body, savedWear(body, savedLook(body)))) === code
  const wearLook = (now: boolean) => {
    if (missing.length) {
      if (!shopMode) { say('Some of these pieces are still in the shop.', true); return }
      if (cost > balance()) { say(`This look needs ${P(cost)} and you have ${P(balance())}. Try it on as long as you like, or take off a piece or two.`, true); return }
      for (const id of missing) buy(id)
      sound.chime('bell')
    }
    saveWear(body, trial); wearChanged(); onWear(body, now)
    say(now || current === body ? 'Lovely. That is what you are wearing now.' : `Saved for ${NAME[body]}. It shows whenever you wear them.`)
  }
  const keep = () => {
    if (missing.length) { say('Buy the pieces first, then save the look.', true); return }
    if (!saveOutfit(name || `Look ${shop.outfits.filter((o) => o.who === body).length + 1}`, body, resolveWear(body, trial))) { say(`You can keep up to ${MAX_OUTFITS} outfits. Remove one to make room.`, true); return }
    setName(''); say('Outfit saved to your wardrobe.')
  }
  const it = sel != null ? ITEMS[sel] : null, selV = it && worn(sel!) ? trial[it.slot]![1] : 0
  const zoom = (k: number) => stage.current?.zoomTo(Math.max(0.3, Math.min(1.25, (stage.current?.zoomLevel ?? 1) * k)))

  return (
    <div className="cp fixed inset-0 z-[60] overflow-hidden" role="dialog" aria-modal="true" aria-label={shopMode ? 'Linden Atelier' : 'Wardrobe'}>
      <div className="cp-bg" aria-hidden />
      <div className="relative mx-auto grid h-full max-w-7xl grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] gap-4 p-4 max-[760px]:grid-cols-1 max-[760px]:grid-rows-[38vh_minmax(0,1fr)] max-[760px]:gap-2 max-[760px]:p-2 sm:p-6 [@media(max-height:500px)]:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] [@media(max-height:500px)]:grid-rows-1 [@media(max-height:500px)]:p-2"
        style={{ paddingLeft: 'max(0.5rem, env(safe-area-inset-left))', paddingRight: 'max(0.5rem, env(safe-area-inset-right))' }}>
        {/* the stage */}
        <div className="relative min-h-0 overflow-hidden rounded-[28px] cp-stage">
          <canvas ref={canvas} className="h-full w-full touch-none cursor-grab active:cursor-grabbing" aria-label={`${NAME[body]} in the outfit you are trying, drag to turn`} />
          <div className="absolute left-3 top-3 flex gap-1.5" role="tablist" aria-label="Whose clothes">
            {(['rb', 'rg'] as RedId[]).map((id) => <button key={id} role="tab" aria-selected={body === id} className="chip !min-h-9 !px-3 !text-xs" aria-pressed={body === id} onClick={() => { if (id !== body) { setBody(id); setTrial(savedWear(id, savedLook(id))); setSel(null); if (cat === 'dress') setCat('all') } }}>{NAME[id]}</button>)}
          </div>
          <div className="absolute right-3 top-3 flex flex-col gap-1.5">
            <button className="chip ico !min-h-9 !w-9" aria-label="Zoom in" onClick={() => zoom(0.8)}>＋</button>
            <button className="chip ico !min-h-9 !w-9" aria-label="Zoom out" onClick={() => zoom(1.25)}>－</button>
            <button className="chip ico !min-h-9 !w-9" aria-label="Turn left" onClick={() => stage.current?.turn(-0.6)}>⟲</button>
            <button className="chip ico !min-h-9 !w-9" aria-label="Turn right" onClick={() => stage.current?.turn(0.6)}>⟳</button>
          </div>
          <p className="pointer-events-none absolute inset-x-0 bottom-3 text-center font-serif text-sm italic text-moss/70" aria-live="polite">{err || (busy ? 'Fitting…' : 'Drag to turn · scroll or ＋/－ to zoom')}</p>
          <div className="absolute bottom-10 left-3 right-3 flex flex-wrap justify-center gap-1.5 max-[760px]:bottom-8">
            <button className="chip !min-h-8 !px-3 !text-xs" disabled={saved} onClick={() => setTrial(savedWear(body, savedLook(body)))}>Undo changes</button>
            <button className="chip !min-h-8 !px-3 !text-xs" onClick={() => { setTrial(defaultWear(body)); say('Back to the clothes they came with. Wear the look to keep it.') }}>Default clothes</button>
          </div>
        </div>

        {/* the collection */}
        <div className="flex min-h-0 flex-col gap-2">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold uppercase tracking-[.18em] text-moss/55">{shopMode ? 'Lindenbrook' : 'Your clothes'}</p>
              <h2 className="font-serif text-3xl font-semibold leading-tight text-moss max-[560px]:text-2xl">{shopMode ? 'Linden Atelier' : 'Wardrobe'}</h2>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="rounded-full bg-moss px-3 py-1.5 text-sm font-bold text-cream" title="Petals: earned by playing" aria-label={`${petals} petals`}>{P(petals)}</span>
              <button className="chip !min-h-10 !px-3.5 !text-sm" onClick={onClose} aria-label="Close">✕</button>
            </div>
          </div>
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Categories">
            {CATS.filter(([c]) => c !== 'dress' || body === 'rg').map(([c, label]) => <button key={c} role="tab" aria-selected={cat === c} aria-pressed={cat === c} className="chip !min-h-9 shrink-0 !px-3 !text-sm" onClick={() => setCat(c)}>{label}</button>)}
          </div>
          {cat !== 'outfits' && <div className="flex flex-wrap items-center gap-1.5">
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search: denim, boots, party…" aria-label="Search the collection" className="min-w-0 flex-1 rounded-xl border border-moss/20 bg-white/80 px-3 py-2 text-sm text-moss placeholder:text-moss/45" />
            <select value={coll ?? ''} onChange={(e) => setColl((e.target.value || null) as Coll | null)} aria-label="Collection" className="rounded-xl border border-moss/20 bg-white/80 px-2.5 py-2 text-sm text-moss">
              <option value="">Every collection</option>
              {COLLECTIONS.map((c) => <option key={c} value={c}>{COLL_NAME[c]}</option>)}
            </select>
            {shopMode && <button className="chip !min-h-9 !px-3 !text-xs" aria-pressed={ownedOnly} onClick={() => setOwnedOnly(!ownedOnly)}>Owned</button>}
          </div>}

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-2xl pr-0.5">
            {cat === 'outfits' ? (
              <div className="flex flex-col gap-2">
                <div className="glass flex flex-wrap items-center gap-2 rounded-2xl p-3">
                  <input value={name} onChange={(e) => setName(e.target.value.slice(0, 24))} placeholder="Name this look" aria-label="Outfit name" className="min-w-0 flex-1 rounded-xl border border-moss/20 bg-white/80 px-3 py-2 text-sm text-moss" />
                  <button className="chip !min-h-9 !px-3 !text-sm" onClick={keep}>Save this look</button>
                </div>
                {shop.outfits.map((o, i) => ({ o, i })).filter(({ o }) => o.who === body).map(({ o, i }) => {
                  const w = decodeWear(o.code) ?? {}
                  return (
                    <div key={i} className="glass flex items-center gap-2 rounded-2xl p-2.5">
                      <div className="flex -space-x-3">{(['top', 'bottom', 'shoes'] as Slot[]).map((s) => { const e = resolveWear(body, w)[s]; return e ? <ItemIcon key={s} it={ITEMS[e[0]]} v={ITEMS[e[0]].v[e[1]]} size={34} /> : null })}</div>
                      <span className="min-w-0 flex-1 truncate text-sm font-bold text-moss">{o.name}</span>
                      <button className="chip !min-h-8 !px-3 !text-xs" onClick={() => { setTrial(w); setSel(null) }}>Try on</button>
                      <button className="chip !min-h-8 !px-2.5 !text-xs" aria-label={`Remove ${o.name}`} onClick={() => deleteOutfit(i)}>✕</button>
                    </div>
                  )
                })}
                {!shop.outfits.some((o) => o.who === body) && <p className="px-2 text-sm text-moss/60">Put together a look, name it and save it here. Up to {MAX_OUTFITS} outfits, for both bodies together.</p>}
              </div>
            ) : (
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-2" aria-label="Items">
                {items.map((i) => {
                  const x = ITEMS[i], on = worn(i), v = on ? x.v[trial[x.slot]![1]] : x.v[0], mine = owns(x.id)
                  return (
                    <li key={x.id}>
                      <button className="cp-card !p-2 text-center" data-on={sel === i} aria-pressed={on} aria-label={`${x.name}, ${mine ? 'owned' : P(x.price)}${on ? ', trying on' : ''}`} onClick={() => (sel === i && on ? setSel(i) : tryOn(i))}>
                        <span className="relative mx-auto grid aspect-square w-full place-items-center rounded-xl" style={{ background: 'linear-gradient(160deg, #fff, #efe6d3)' }}>
                          <ItemIcon it={x} v={v} size={64} />
                          {on && <span className="cp-badge">On</span>}
                          <span className={`absolute bottom-1 right-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${mine ? 'bg-sage/70 text-moss' : 'bg-moss text-cream'}`}>{mine ? '✓ Owned' : P(x.price)}</span>
                        </span>
                        <span className="mt-1 block truncate text-xs font-bold leading-tight text-moss">{x.name}</span>
                        <span className="block text-[10px] font-semibold uppercase tracking-wider text-moss/50">{x.v.length} colours</span>
                      </button>
                    </li>
                  )
                })}
                {!items.length && <li className="col-span-full px-2 py-6 text-center text-sm text-moss/60">{ownedOnly ? 'Nothing here yet. The shop in Lindenbrook has more.' : 'Nothing matches. Try another word or collection.'}</li>}
              </ul>
            )}
          </div>

          {/* the chosen item: colourways, buy, take off */}
          {it && cat !== 'outfits' && (
            <div className="glass flex flex-col gap-2 rounded-2xl p-3">
              <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-moss">{it.name} <span className="font-normal text-moss/60">· {it.v[selV].n}</span></p>
                  <p className="truncate text-[11px] uppercase tracking-wider text-moss/50">{SLOT_NAME[it.slot]} · {it.col.map((c) => COLL_NAME[c]).join(', ')}</p>
                </div>
                {shopMode && !owns(it.id) && <button className="chip !min-h-9 !px-3 !text-sm" onClick={() => buyOne(sel!)} aria-label={`Buy ${it.name} for ${it.price} petals`}>Buy {P(it.price)}</button>}
                {owns(it.id) && <span className="text-xs font-bold text-moss/70">✓ Owned</span>}
                {worn(sel!) && !NEEDED.includes(it.slot) && <button className="chip !min-h-9 !px-3 !text-sm" onClick={() => takeOff(it.slot)}>Take off</button>}
              </div>
              <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Colour">
                {it.v.map((v, vi) => <button key={v.n} role="radio" aria-checked={worn(sel!) && selV === vi} aria-label={v.n} title={v.n} onClick={() => tryOn(sel!, vi)}
                  className="h-8 w-8 rounded-full border-2 transition-transform" style={{ background: v.p ? `radial-gradient(circle at 35% 35%, ${v.p[2]} 0 22%, ${v.p[0]} 24%)` : v.c2 && it.m.print ? `repeating-linear-gradient(45deg, ${v.c} 0 5px, ${v.c2} 5px 7px)` : v.c, borderColor: worn(sel!) && selV === vi ? '#2f4a36' : 'rgba(47,74,54,.2)', transform: worn(sel!) && selV === vi ? 'scale(1.12)' : undefined }} />)}
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button className="cta min-w-[10rem] flex-1 !text-base" disabled={busy} onClick={() => wearLook(false)}>
              {missing.length ? `Buy ${missing.length} ${missing.length === 1 ? 'piece' : 'pieces'} · ${P(cost)} and wear` : saved ? (current === body ? '✓ Wearing this look' : '✓ Saved for them') : 'Wear this look'}
            </button>
            {current !== body && <button className="chip !min-h-12 !px-4 !text-sm" disabled={busy || (!!missing.length && !shopMode)} onClick={() => wearLook(true)}>Wear as {NAME[body]} now</button>}
          </div>
          {toast && <p role="status" className={`rounded-xl px-3 py-2 text-center text-sm font-semibold ${toast.bad ? 'bg-[#f6dccf] text-[#7a3a24]' : 'bg-white/80 text-moss'}`}>{toast.t}</p>}
        </div>
      </div>
    </div>
  )
}
