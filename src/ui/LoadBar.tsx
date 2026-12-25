import { useSyncExternalStore } from 'react'
import { modelProgress, onModelProgress } from '../three/models'

/** a slim pill at the top while the character models download, over whichever screen is showing */
export function LoadBar() {
  const p = useSyncExternalStore(onModelProgress, modelProgress)
  if (p === null) return null
  const pc = Math.round(p * 100)
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[max(.75rem,env(safe-area-inset-top))] z-[70] flex justify-center px-4">
      <div role="progressbar" aria-label="Loading the characters" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pc}
        className="glass flex items-center gap-3 rounded-full px-4 py-2 text-sm font-semibold text-moss shadow-[0_8px_24px_-12px_rgba(47,74,54,.45)]">
        <span>Bringing the characters…</span>
        <span className="h-1.5 w-24 overflow-hidden rounded-full bg-moss/15 sm:w-32"><span className="block h-full rounded-full bg-moss transition-[width] duration-300" style={{ width: `${pc}%` }} /></span>
        <span className="w-9 text-right tabular-nums">{pc}%</span>
      </div>
    </div>
  )
}
