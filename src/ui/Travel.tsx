import { Travel, type TravelView } from '../three/travel'
import type { Game } from '../three/game'
import { useProgress } from '../progress'
import { REALMS } from '../three/realms'
import { Modal } from './Panels'
import { Icon } from './Icon'

/** the travel cards: home and every destination, with what you have found there and where your partner is */
export function TravelPanel({ game, v, onClose }: { game: Game; v: TravelView; onClose: () => void }) {
  const p = useProgress()
  const go = (id: number) => { game.travelTo(id, id ? REALMS.find((r) => r.id === id)?.name ?? '' : 'Home meadow'); onClose() }
  const card = (id: number, name: string, blurb: string, found: string) => (
    <li key={id}>
      <button className="tile w-full !flex-col !items-start !justify-start gap-1 !py-2.5 text-left" aria-current={v.id === id || undefined} disabled={v.id === id} onClick={() => go(id)}>
        <span className="flex w-full items-center gap-2 font-serif text-base">{name}{v.id === id && <span className="ml-auto text-xs opacity-70">you are here</span>}{v.pal === id && v.id !== id && <span className="ml-auto text-xs opacity-80">{v.palName} is here</span>}</span>
        <span className="text-xs opacity-80">{blurb}</span>
        {found && <span className="text-[0.7rem] opacity-70">{found}</span>}
      </button>
    </li>
  )
  return (
    <Modal title="Travel" onClose={onClose}>
      <p className="text-sm opacity-85">Every place is on the same map as the meadow: walk or fly out through its mountain pass, or hop straight there from here. Holding hands or chained, you go together.</p>
      <ul className="grid max-h-[55vh] gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
        {card(0, 'Home meadow', 'The cottage, the pond, Paapie and everything you know.', '')}
        {REALMS.map((r) => {
          const all = r.spots.filter((s) => s.kind === 'find'), got = all.filter((s) => p.finds.includes(`${r.key}:${s.key}`)).length
          return card(r.id, r.name, r.blurb, `${p.places.includes(r.name) ? 'Visited' : 'Not visited yet'} · discoveries ${got}/${all.length}`)
        })}
      </ul>
      <p className="text-xs opacity-60">{Travel.list().length} places to go. Nightfall stays in the meadow's jungle.</p>
    </Modal>
  )
}

/** while away: the place's name, what is left to find, the nearest thing to sit on or use, and a way to join your partner */
export function RealmHud({ game, v }: { game: Game; v: TravelView }) {
  const joinable = v.pal >= 0 && v.pal !== v.id
  const palPlace = v.pal === 0 ? 'the meadow' : REALMS.find((r) => r.id === v.pal)?.name ?? ''
  return (
    <>
      {v.id > 0 && (
        <aside aria-label={v.name} className="pointer-events-none absolute left-3 top-16 rounded-2xl bg-cream/90 px-3 py-2 text-sm text-moss shadow">
          <p className="font-serif text-base">{v.name}</p>
          <p className="text-xs opacity-75">{v.loading ? 'Arriving…' : `Discoveries ${v.finds}/${v.total} · look for the soft sparkles`}</p>
        </aside>
      )}
      <div className="pointer-events-none absolute inset-x-0 top-[24%] flex flex-wrap justify-center gap-2">
        {v.spot && <button className="chip pointer-events-auto" onClick={() => game.travel.use(v.spot!.i)}><Icon n={v.spot.kind === 'sit' ? 'seat' : 'hand'} />{v.spot.kind === 'use' ? 'E · ' : ''}{v.spot.label}</button>}
        {joinable && <button className="chip pointer-events-auto" onClick={() => game.travelTo(v.pal, palPlace)}><Icon n="globe" />Join {v.palName} in {palPlace}</button>}
      </div>
    </>
  )
}
