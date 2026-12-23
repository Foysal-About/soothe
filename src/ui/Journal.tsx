import { useEffect, useState } from 'react'
import { addPage, markRead, refreshJournal, removePage, useJournal } from '../net/journal'
import { Modal } from './Panels'
import { BADGES, COLLECT_TOTAL, update, useProgress } from '../progress'
import { FISH } from '../three/activities'
import type { ActView } from '../three/activities'
import { REALMS } from '../three/realms'
import { REGION_DEFS } from '../three/regions/defs'
/** every place with discoveries: the destinations, then the outer regions of home */
const FIND_PLACES = [...REGION_DEFS, ...REALMS]
import { SOUVENIRS } from '../three/hunt'

/** Journal: what you have found, badges, and memories: ones you write, shared moments kept on both screens, and photo thumbnails. Saved on this device. */
/** the pages you both write: stored with your world, so they are there on any device and on your partner's */
function Together() {
  const j = useJournal(), [text, setText] = useState('')
  useEffect(() => { void refreshJournal(); markRead() }, [])
  const send = async () => { if (await addPage(text)) setText('') }
  return (
    <section className="grid gap-2 rounded-2xl bg-cream/95 p-3 text-sm text-moss">
      <textarea value={text} maxLength={280} rows={2} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.stopPropagation()} placeholder="A page for both of you…" aria-label="A page for both of you" className="w-full rounded-xl border border-moss/20 bg-white/70 p-2" />
      <button className="chip" onClick={() => void send()} disabled={!text.trim() || j.busy} aria-busy={j.busy}>{j.busy ? 'Writing…' : 'Add to our journal'}</button>
      {j.error && <p role="status" className="text-xs text-[#9a4b3c]">{j.error}</p>}
      {!j.notes.length && !j.busy && <p className="text-xs opacity-70">Nothing here yet. Whatever you write, your person can read too.</p>}
      <ul className="grid gap-1.5">{j.notes.map((n) => (
        <li key={n.id} className={`rounded-xl px-3 py-1.5 ${n.mine ? 'bg-white/60' : 'bg-[#f3e6ea]'}`}>
          <span className="flex items-center gap-2 text-[11px] opacity-70"><b>{n.mine ? 'You' : n.by}</b>{n.at ? new Date(n.at * 1000).toLocaleString() : ''}
            {n.mine && <button className="ml-auto underline" onClick={() => void removePage(n.id)} aria-label="Take this page out">take out</button>}</span>
          {n.body}
        </li>))}</ul>
    </section>
  )
}

export function JournalPanel({ onClose, shared = false }: { onClose: () => void; shared?: boolean }) {
  const p = useProgress(), [tab, setTab] = useState<'found' | 'badges' | 'memories' | 'together'>(shared ? 'together' : 'found'), [text, setText] = useState(''), j = useJournal()
  const done = BADGES.filter((b) => b.done(p)).length
  const add = () => { const t = text.trim(); if (t) { update((s) => { s.notes.push({ t: Date.now(), text: t.slice(0, 280) }); return s }); setText('') } }
  return (
    <Modal title="Journal" onClose={onClose}>
      <div className="flex gap-2" role="tablist">
        {([...(shared ? [['together', j.unread ? 'Our journal •' : 'Our journal']] as const : []), ['found', 'Found'], ['badges', `Badges ${done}/${BADGES.length}`], ['memories', 'Album']] as const).map(([id, n]) => <button key={id} role="tab" aria-selected={tab === id} aria-pressed={tab === id} className="chip" onClick={() => setTab(id)}>{n}</button>)}
      </div>
      {tab === 'together' && shared && <Together />}
      {tab === 'found' && <section className="grid gap-3 rounded-2xl bg-cream/95 p-4 text-sm text-moss">
        <p><b>Star shells</b> · {p.found.length}/{COLLECT_TOTAL}. Hidden across the countryside; the Activities panel tells you warm or cold.</p>
        <p className="font-semibold">Fish · {Object.keys(p.fish).length}/{Object.values(FISH).flat().length}</p>
        {Object.entries(FISH).map(([body, list]) => <div key={body}><p className="text-xs uppercase tracking-wide opacity-60">{body}</p>
          <ul className="grid grid-cols-3 gap-1">{list.map((f) => <li key={f.name} className={p.fish[f.name] ? '' : 'opacity-35'}>{p.fish[f.name] ? `${f.name} ×${p.fish[f.name]}` : '???'}{f.rare ? ' ✦' : ''}</li>)}</ul></div>)}
        <p className="font-semibold">Souvenirs · {p.souvenirs.length}/{SOUVENIRS.length}</p>
        <ul className="grid grid-cols-2 gap-1 text-xs">{SOUVENIRS.map((s) => <li key={s.key} className={p.souvenirs.includes(s.key) ? '' : 'opacity-35'} title={p.souvenirs.includes(s.key) ? s.note : 'From a daily treasure hunt'}>{p.souvenirs.includes(s.key) ? `${s.icon} ${s.name}` : '???'}</li>)}</ul>
        <p className="font-semibold">Discoveries · {FIND_PLACES.reduce((n, r) => n + r.spots.filter((q) => q.kind === 'find' && p.finds.includes(`${r.key}:${q.key}`)).length, 0)}/{FIND_PLACES.reduce((n, r) => n + r.spots.filter((s) => s.kind === 'find').length, 0)}</p>
        {FIND_PLACES.map((r) => { const all = r.spots.filter((s) => s.kind === 'find'); return <div key={r.key}><p className="text-xs uppercase tracking-wide opacity-60">{r.name}</p>
          <ul className="grid grid-cols-2 gap-1 text-xs">{all.map((s) => <li key={s.key} className={p.finds.includes(`${r.key}:${s.key}`) ? '' : 'opacity-35'}>{p.finds.includes(`${r.key}:${s.key}`) ? s.label : '???'}</li>)}</ul></div> })}
        <p className="text-xs opacity-70">Places: {p.places.length}{p.places.length ? ` (${p.places.join(', ')})` : ''} · Wildlife seen: {p.seen.length ? p.seen.join(', ') : 'none yet'} · Garden: {p.plants.length} flowers · Fires lit: {p.count.fire} · Marshmallows: {p.count.marshmallow} · Tea: {p.count.tea}</p>
      </section>}
      {tab === 'badges' && <ul className="grid gap-1.5 rounded-2xl bg-cream/95 p-3 text-sm text-moss">
        {BADGES.map((b) => <li key={b.id} className={`flex justify-between gap-3 rounded-xl px-3 py-1.5 ${b.done(p) ? 'bg-[#e4f0d4]' : 'opacity-60'}`}><span className="font-semibold">{b.done(p) ? '✓ ' : ''}{b.name}</span><span className="text-xs">{b.hint}</span></li>)}
      </ul>}
      {tab === 'memories' && <section className="grid gap-2 rounded-2xl bg-cream/95 p-3 text-sm text-moss">
        <textarea value={text} maxLength={280} rows={2} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.stopPropagation()} placeholder="Something you want to remember…" className="w-full rounded-xl border border-moss/20 bg-white/70 p-2" />
        <button className="chip" onClick={add} disabled={!text.trim()}>Save memory</button>
        <ul className="grid gap-1.5">{[...p.notes].reverse().map((n) => <li key={n.t} className="rounded-xl bg-white/60 px-3 py-1.5">{n.img && <img src={n.img} alt={n.text} loading="lazy" className="mb-1.5 w-full rounded-lg" />}<span className="block text-[11px] opacity-60">{new Date(n.t).toLocaleString()}</span>{n.text}</li>)}</ul>
      </section>}
    </Modal>
  )
}

/** Floating contextual list: only what you can do right now is enabled. */
export function ActivityMenu({ v, g, folk, pupNear, inside, onClose }: { v: ActView; g: { fish(): void; campfire(): void; toast(): void; tea(): void; plant(): void; waterFlowers(): void; carePup(k: 'treat' | 'groom'): void; talkVillager(): void; homeLight(): number }; pupNear: boolean; folk: string | null; inside: boolean; onClose: () => void }) {
  const row = (icon: string, label: string, on: boolean, fn: () => void, why = '') => (
    <button key={label} className="tile" disabled={!on} title={on ? '' : why} onClick={() => { fn(); onClose() }}><span aria-hidden className="w-6 shrink-0 text-center text-lg">{icon}</span><span>{label}{!on && why ? <small className="block text-[10px] opacity-60">{why}</small> : null}</span></button>
  )
  return (
    <div className="absolute bottom-24 left-1/2 z-20 grid w-[min(22rem,calc(100vw-1.5rem))] -translate-x-1/2 gap-1.5 rounded-[26px] bg-cream/95 p-3 shadow-[0_14px_36px_-14px_rgba(47,74,54,.6)] max-h-[calc(100dvh-8rem)] overflow-y-auto" role="group" aria-label="Activities">
      <p className="px-1 text-[11px] font-bold uppercase tracking-[.14em] text-moss/55">Star shells {v.shells}/{COLLECT_TOTAL}{v.hint ? ` · ${v.hint}` : ''}</p>
      <div className="grid grid-cols-2 gap-1.5 [@media(max-height:500px)]:grid-cols-3">
        {row('🎣', v.fish === 'idle' ? 'Fish' : v.fish === 'bite' ? 'Reel in!' : 'Reel in', v.canFish, g.fish, 'Face the water')}
        {row('🔥', v.fire ? 'Put out fire' : 'Light a campfire', true, g.campfire)}
        {row('🍡', v.toasting ? 'Toasting…' : 'Toast marshmallow', v.fireNear && !v.toasting, g.toast, 'Stand by a fire')}
        {row('🫖', 'Brew tea', v.tea, g.tea, 'By a fire or indoors')}
        {row('🌱', 'Plant a flower', true, g.plant)}
        {row('💬', folk ? `Talk to ${folk}` : 'Talk to a villager', !!folk, g.talkVillager, 'Walk up to someone')}
        {row('🦴', 'Give Paapie a treat', pupNear, () => g.carePup('treat'), 'Stand near Paapie')}
        {row('🪮', 'Brush Paapie', pupNear, () => g.carePup('groom'), 'Stand near Paapie')}
        {row('💡', 'Change home lights', inside, () => g.homeLight(), 'Step inside the cottage')}
        {row('💧', 'Water flowers', v.canWater, g.waterFlowers, 'Stand near a flower')}
      </div>
    </div>
  )
}
