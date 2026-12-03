import { useEffect, useState } from 'react'

const phone = () => matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820

/**
 * Phones play sideways. Where the browser allows it (Android Chrome, installed app) we go fullscreen and lock to
 * landscape; Safari on iPhone cannot be rotated by a page, so there a calm card asks for the phone to be turned.
 */
export async function goLandscape() {
  if (!phone()) return
  try { if (!fsOn()) await toggleFullscreen() } catch { /* not allowed here (iOS Safari, desktop) */ }
  try { await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape') } catch { /* needs fullscreen on Android; the card below covers the rest */ }
}

/**
 * Phones: the request made at Play can be refused (it ran after a network call, or the browser wanted a fresh tap), so
 * until fullscreen has worked once, the next touch in the game tries again. After that, leaving fullscreen is respected.
 */
export function useAutoFullscreen(playing: boolean) {
  useEffect(() => {
    if (!playing || !phone() || !canFullscreen()) return
    let done = fsOn()
    const seen = () => { if (fsOn()) done = true }
    const tap = () => { if (!done && !fsOn()) void goLandscape() }
    document.addEventListener('fullscreenchange', seen); document.addEventListener('webkitfullscreenchange', seen)
    addEventListener('pointerup', tap, true)
    return () => { document.removeEventListener('fullscreenchange', seen); document.removeEventListener('webkitfullscreenchange', seen); removeEventListener('pointerup', tap, true) }
  }, [playing])
}

export function RotateCard() {
  const q = '(orientation: portrait)'
  const [portrait, setPortrait] = useState(() => phone() && matchMedia(q).matches)
  useEffect(() => {
    const m = matchMedia(q), on = () => setPortrait(phone() && m.matches)
    m.addEventListener('change', on); addEventListener('resize', on)
    return () => { m.removeEventListener('change', on); removeEventListener('resize', on) }
  }, [])
  if (!portrait) return null
  return (
    <div role="dialog" aria-label="Turn your phone sideways" onClick={() => void goLandscape()}
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-6 bg-[#2f4a36] px-8 text-center text-cream">
      <div className="rotate-hint h-24 w-14 rounded-[14px] border-4 border-cream/90" aria-hidden />
      <p className="font-serif text-2xl italic leading-snug">Turn your phone sideways</p>
      <p className="max-w-[26ch] text-sm text-cream/75">soothe opens up in landscape. If it doesn't turn, switch off rotation lock, or tap here.</p>
    </div>
  )
}

type FsDoc = Document & { webkitFullscreenElement?: Element; webkitExitFullscreen?: () => Promise<void> }
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> }
/** iPhone Safari has no fullscreen for pages, so the control is hidden there rather than doing nothing */
export const canFullscreen = () => !!(document.documentElement.requestFullscreen || (document.documentElement as FsEl).webkitRequestFullscreen)
const fsOn = () => !!(document.fullscreenElement || (document as FsDoc).webkitFullscreenElement)
export async function toggleFullscreen() {
  try {
    if (fsOn()) await (document.exitFullscreen?.() ?? (document as FsDoc).webkitExitFullscreen?.())
    else { const el = document.documentElement as FsEl; await (el.requestFullscreen?.({ navigationUI: 'hide' }) ?? el.webkitRequestFullscreen?.()) }
  } catch { /* refused by the browser */ }
}
export function useFullscreen() {
  const [on, setOn] = useState(fsOn)
  useEffect(() => { const f = () => setOn(fsOn()); document.addEventListener('fullscreenchange', f); document.addEventListener('webkitfullscreenchange', f); return () => { document.removeEventListener('fullscreenchange', f); document.removeEventListener('webkitfullscreenchange', f) } }, [])
  return on
}
