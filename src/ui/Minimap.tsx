import { useEffect, useRef, useState } from 'react'
import type { Game } from '../three/game'
import { ATLAS_SPAN, MAP_SPAN, PLACES } from '../three/minimap'

const VIEW = 140 // metres across the small map

/** draw the part of a map image (covering ±span/2 round 0,0) that falls inside the view (viewSpan wide round cx,cz) */
function blit(x: CanvasRenderingContext2D, img: CanvasImageSource & { width: number }, span: number, cx: number, cz: number, viewSpan: number, W: number) {
  const h = span / 2, v = viewSpan / 2, ip = img.width / span, ppm = W / viewSpan
  const x0 = Math.max(-h, cx - v), x1 = Math.min(h, cx + v), z0 = Math.max(-h, cz - v), z1 = Math.min(h, cz + v)
  if (x1 <= x0 || z1 <= z0) return
  x.drawImage(img, (x0 + h) * ip, (z0 + h) * ip, (x1 - x0) * ip, (z1 - z0) * ip, W / 2 + (x0 - cx) * ppm, W / 2 + (z0 - cz) * ppm, (x1 - x0) * ppm, (z1 - z0) * ppm)
}

/** A north-up map in the corner that follows you (tap it or press M for the whole world), like a battle-royale map without the battle. */
export function Minimap({ game, visible }: { game: () => Game | null; visible: boolean }) {
  const small = useRef<HTMLCanvasElement>(null), big = useRef<HTMLCanvasElement>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable]')) return
      if ((e.key ?? '').toLowerCase() === 'm' && visible) setOpen((o) => !o)
      else if (e.key === 'Escape') setOpen(false)
    }
    addEventListener('keydown', key); return () => removeEventListener('keydown', key)
  }, [visible])

  useEffect(() => {
    if (!visible) return
    let raf = 0, last = 0
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw)
      if (now - last < 66) return // about 15 redraws a second is plenty for a map
      last = now
      const g = game(); if (!g) return
      const v = g.mapView(), img = g.mapImage, world = g.atlasImage
      for (const [c, whole] of [[small.current, false], [big.current, true]] as const) {
        if (!c || !c.offsetWidth) continue
        const dpr = Math.min(2, devicePixelRatio), W = c.offsetWidth
        if (c.width !== Math.round(W * dpr)) { c.width = c.height = Math.round(W * dpr) }
        const x = c.getContext('2d')!; x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, W)
        const span = whole ? ATLAS_SPAN : v.driving ? VIEW * 2.2 : VIEW, ppm = W / span, cx = whole ? 0 : v.x, cz = whole ? 0 : v.z
        const sx = (wx: number) => W / 2 + (wx - cx) * ppm, sy = (wz: number) => W / 2 + (wz - cz) * ppm
        x.imageSmoothingEnabled = true
        blit(x, world, ATLAS_SPAN, cx, cz, span, W) // the whole big map, then the meadow's sharper image over its middle
        blit(x, img, MAP_SPAN, cx, cz, span, W)
        // places, sheep, boat, partner, then you on top
        x.textAlign = 'center'; x.textBaseline = 'middle'
        for (const p of PLACES) {
          if (!!p.big !== whole) continue // the whole map names the places; the corner map shows what is round you
          x.font = `${whole ? 18 : 13}px system-ui, sans-serif`; x.fillStyle = '#fbf4e4'; x.strokeStyle = 'rgba(47,74,54,.85)'; x.lineWidth = 3
          x.strokeText(p.icon, sx(p.x), sy(p.z)); x.fillText(p.icon, sx(p.x), sy(p.z))
          if (whole) { x.font = '600 13px Gabarito, system-ui, sans-serif'; x.strokeText(p.label, sx(p.x), sy(p.z) + 17); x.fillText(p.label, sx(p.x), sy(p.z) + 17) }
        }
        x.fillStyle = '#ffffff'
        for (const s of v.sheep) { x.beginPath(); x.arc(sx(s.x), sy(s.z), whole ? 2.2 : 2, 0, 6.283); x.fill() }
        x.save(); x.translate(sx(v.car.x), sy(v.car.z)); x.rotate(Math.PI - v.car.yaw) // the car
        x.fillStyle = '#26282e'; x.strokeStyle = '#fbf4e4'; x.lineWidth = 1.5; const cw = Math.max(5, 2.2 * ppm), cl = Math.max(9, 5.2 * ppm)
        x.beginPath(); x.roundRect(-cw / 2, -cl / 2, cw, cl, 2); x.fill(); x.stroke(); x.restore()
        x.save(); x.translate(sx(v.boat.x), sy(v.boat.z)); x.rotate(Math.PI - v.boat.yaw)
        x.fillStyle = '#8a5f3c'; x.beginPath(); x.ellipse(0, 0, 2.6, 6, 0, 0, 6.283); x.fill(); x.restore()
        if (v.bloom && whole) { // a rare starbloom is open: a lilac ring on the full map only, so the corner map still leaves some searching
          x.strokeStyle = '#b9a8ff'; x.lineWidth = 2.5; x.beginPath(); x.arc(sx(v.bloom.x), sy(v.bloom.z), 9 + 2 * Math.sin(performance.now() / 300), 0, 6.283); x.stroke()
          x.fillStyle = '#efeaff'; x.beginPath(); x.arc(sx(v.bloom.x), sy(v.bloom.z), 3, 0, 6.283); x.fill()
        }
        if (v.partner) {
          x.globalAlpha = v.partner.here ? 1 : 0.5
          x.fillStyle = '#f56f92'; x.strokeStyle = '#fbf4e4'; x.lineWidth = 2
          x.beginPath(); x.arc(sx(v.partner.x), sy(v.partner.z), whole ? 7 : 5.5, 0, 6.283); x.fill(); x.stroke()
          if (whole) { x.font = '600 13px Gabarito, system-ui, sans-serif'; x.fillStyle = '#fbf4e4'; x.strokeStyle = 'rgba(47,74,54,.85)'; x.lineWidth = 3; x.strokeText(v.partner.name, sx(v.partner.x), sy(v.partner.z) - 15); x.fillText(v.partner.name, sx(v.partner.x), sy(v.partner.z) - 15) }
          x.globalAlpha = 1
        }
        const px = sx(v.x), py = sy(v.z)
        if (!whole) { // what the camera is looking at
          x.save(); x.translate(px, py); x.rotate(Math.PI - v.look)
          const gr = x.createRadialGradient(0, 0, 0, 0, 0, 34); gr.addColorStop(0, 'rgba(251,244,228,.55)'); gr.addColorStop(1, 'rgba(251,244,228,0)')
          x.fillStyle = gr; x.beginPath(); x.moveTo(0, 0); x.arc(0, 0, 34, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55); x.closePath(); x.fill(); x.restore()
        }
        x.save(); x.translate(px, py); x.rotate(Math.PI - v.yaw); const a = whole ? 1.3 : 1
        x.fillStyle = '#fbf4e4'; x.strokeStyle = '#2f4a36'; x.lineWidth = 2
        x.beginPath(); x.moveTo(0, -8 * a); x.lineTo(6 * a, 6 * a); x.lineTo(0, 3 * a); x.lineTo(-6 * a, 6 * a); x.closePath(); x.fill(); x.stroke(); x.restore()
        if (!whole) { x.font = '700 11px Gabarito, system-ui, sans-serif'; x.fillStyle = '#fbf4e4'; x.strokeStyle = 'rgba(47,74,54,.85)'; x.lineWidth = 3; x.strokeText('N', W / 2, 9); x.fillText('N', W / 2, 9) }
      }
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [visible, open, game])

  if (!visible) return null
  return <>
    <button aria-label="Map. Press M for the whole world" title="Map (M)" onClick={() => setOpen(true)}
      className="absolute right-3 top-3 z-20 h-32 w-32 overflow-hidden rounded-[22px] border-[3px] border-cream/95 bg-[#cfe3ee] shadow-[0_10px_28px_-10px_rgba(47,74,54,.6)] sm:right-5 sm:top-4 sm:h-44 sm:w-44 [@media(max-height:500px)]:right-2 [@media(max-height:500px)]:top-2 [@media(max-height:500px)]:h-[6.5rem] [@media(max-height:500px)]:w-[6.5rem]">
      <canvas ref={small} className="h-full w-full" />
    </button>
    {open && (
      <div className="absolute inset-0 z-40 grid place-items-center bg-[#2f4a36]/40 p-4" onClick={() => setOpen(false)} role="dialog" aria-label="Map of the world">
        <div className="relative w-[min(82vh,92vw)] overflow-hidden rounded-[30px] border-4 border-cream bg-[#cfe3ee] shadow-[0_20px_60px_-20px_rgba(47,74,54,.7)]" onClick={(e) => e.stopPropagation()}>
          <canvas ref={big} className="block aspect-square w-full" />
          <button className="chip absolute right-3 top-3 !min-h-9 !px-3 !text-sm" onClick={() => setOpen(false)}>Close · M</button>
        </div>
      </div>
    )}
  </>
}
