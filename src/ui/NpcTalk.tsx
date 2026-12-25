import { useEffect, useRef, useState } from 'react'
import type { Crowd, TalkView } from '../three/npc/crowd'

const TRAIT_WORD: Record<string, string> = { friendly: 'friendly', shy: 'a little shy', talkative: 'chatty', quiet: 'quiet', cheerful: 'cheerful', serious: 'thoughtful', curious: 'curious', helpful: 'helpful', relaxed: 'easy-going', playful: 'playful' }

/**
 * A conversation with someone in the world: their words, and what you could say back (tap, or press 1 to 5). Esc or
 * Goodbye ends it; they wave and go back to what they were doing.
 */
export function NpcTalk({ crowd, id, onClose }: { crowd: Crowd; id: number; onClose: () => void }) {
  const [v, setV] = useState<TalkView | null>(null)
  const [shown, setShown] = useState(0) // characters of the line revealed so far
  const box = useRef<HTMLDivElement>(null), closing = useRef(false)
  const end = () => { if (closing.current) return; closing.current = true; crowd.close(); onClose() }
  useEffect(() => {
    const first = crowd.open(id)
    if (!first) { onClose(); return }
    setV(first); box.current?.focus()
    return () => { if (!closing.current) { closing.current = true; crowd.close() } }
  }, []) // the conversation belongs to this mount: opened once, closed on unmount
  // the line appears a few letters at a time, like someone talking (a tap shows it all)
  useEffect(() => {
    if (!v) return
    setShown(matchMedia('(prefers-reduced-motion: reduce)').matches ? v.line.length : 0)
    const t = setInterval(() => setShown((n) => { if (n >= v.line.length) { clearInterval(t); return n } return n + 2 }), 22)
    return () => clearInterval(t)
  }, [v])
  useEffect(() => { if (v?.done) { const t = setTimeout(end, 1800); return () => clearTimeout(t) } }, [v])
  const say = (key: string) => { if (!v || v.done) return; if (shown < v.line.length) { setShown(v.line.length); return } const n = crowd.choose(key); if (n) setV(n); else end() }
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); end(); return }
      const i = Number(e.key) - 1
      if (v && !v.done && i >= 0 && i < v.options.length) { e.preventDefault(); say(v.options[i].key) }
    }
    addEventListener('keydown', k, true); return () => removeEventListener('keydown', k, true)
  })
  if (!v) return null
  const full = shown >= v.line.length
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-4" style={{ paddingBottom: 'max(5.5rem, calc(env(safe-area-inset-bottom) + 4.5rem))' }}>
      <div ref={box} tabIndex={-1} role="dialog" aria-label={`Talking with ${v.name}`} className="glass pointer-events-auto w-full max-w-lg rounded-[26px] p-4 text-moss shadow-[0_18px_40px_-18px_rgba(40,60,45,.6)] outline-none [@media(max-height:500px)]:max-w-2xl [@media(max-height:500px)]:p-3" style={{ background: 'rgba(251,246,234,.9)' }}>
        <div className="flex items-baseline justify-between gap-3">
          <p className="font-semibold">{v.name} <span className="text-xs font-semibold uppercase tracking-wider text-moss/50">· {v.tag}</span></p>
          <button className="rounded-full px-2 text-sm text-moss/60 hover:text-moss" onClick={end} aria-label="End the conversation">Esc</button>
        </div>
        <p className="mt-1 min-h-[3em] cursor-pointer font-serif text-[1.05rem] leading-snug [@media(max-height:500px)]:min-h-0" aria-live="polite" onClick={() => setShown(v.line.length)}>
          “{v.line.slice(0, shown)}{full ? '”' : ''}
        </p>
        {!v.done && <p className="sr-only">{v.name} seems {TRAIT_WORD[v.trait] ?? v.trait}.</p>}
        {!v.done && (
          <ol className={`mt-3 grid gap-1.5 transition-opacity duration-300 [@media(max-height:500px)]:grid-cols-2 ${full ? 'opacity-100' : 'opacity-40'}`}>
            {v.options.map((o, i) => (
              <li key={o.key}>
                <button className="flex w-full items-center gap-2.5 rounded-2xl bg-white/55 px-3 py-2 text-left text-sm font-semibold hover:bg-white/85 active:scale-[.99]" onClick={() => say(o.key)}>
                  <kbd className="keycap !min-w-6 !text-xs max-[560px]:hidden">{i + 1}</kbd>{o.text}
                </button>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  )
}
