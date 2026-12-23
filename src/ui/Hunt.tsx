import { useEffect, useState } from 'react'
import type { Game } from '../three/game'
import type { HuntView } from '../three/hunt'

/** Today's treasure hunt: the clue card (when opened from the bottom row) and, whenever it applies, a Dig or Open chip. */
export function HuntHud({ game, open, onClose }: { game: Game; open: boolean; onClose: () => void }) {
  const [v, setV] = useState<HuntView | null>(null)
  useEffect(() => {
    const id = setInterval(() => { const n = game.huntView(); setV((o) => (o && n && JSON.stringify(o) === JSON.stringify(n) ? o : n)) }, 400)
    return () => clearInterval(id)
  }, [game])
  if (!v) return null
  const chip = v.dig ? <button className="chip" onClick={() => game.digTreasure()}>⛏ Dig here</button>
    : v.open ? <button className="chip" onClick={() => game.openTreasure()}>🗝 Open the chest</button>
    : v.wait ? <span className="chip opacity-80" aria-live="polite">🗝 {v.wait}</span> : null
  return (
    <>
      {chip && <div className="absolute bottom-[38%] left-1/2 -translate-x-1/2">{chip}</div>}
      {open && (
        <section className="absolute right-3 top-40 z-10 w-[min(18rem,calc(100vw-1.5rem))] rounded-2xl bg-[#f6ecd6]/95 p-3 font-serif text-[#3a2a1c] shadow-[0_12px_30px_-12px_rgba(47,74,54,.6)] sm:right-5 sm:top-44" aria-label="Today's treasure hunt">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold">Today's treasure hunt</h2>
            <span className="ml-auto flex gap-1" aria-label={`Stage ${Math.min(v.stage + 1, 5)} of 5`}>{[0, 1, 2, 3, 4].map((i) => <span key={i} className={`h-2 w-2 rounded-full ${i < v.stage ? 'bg-[#b5863a]' : 'bg-[#3a2a1c]/20'}`} />)}</span>
            <button className="text-xs underline" onClick={onClose} aria-label="Close the treasure hunt">close</button>
          </div>
          <p className="mt-1.5 text-sm italic leading-snug">{v.clue}</p>
          {v.warmth && <p className="mt-1 text-xs font-sans font-semibold text-[#9a5b2c]">{v.warmth}</p>}
          <p className="mt-1.5 font-sans text-[11px] opacity-70">{v.done ? 'In the journal under Souvenirs.' : `Today's chest holds a souvenir. Same hunt for both of you, a new one each day.`}</p>
        </section>
      )}
    </>
  )
}
