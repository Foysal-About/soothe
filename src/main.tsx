import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { Safe } from './ui/Safe'

// iOS Safari ignores user-scalable=no: stop a pinch from zooming the page itself (the canvas reads its own pinch as camera zoom)
for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, (e) => e.preventDefault())
// a double tap on a chip must not run its action twice (toggle on and straight back off, two emotes): drop a second click on the
// same button within 300 ms, before React sees it
{
  let last: Element | null = null, at = 0
  addEventListener('click', (e) => {
    const b = (e.target as Element | null)?.closest?.('button'); if (!b) return
    if (b === last && e.timeStamp - at < 300) { e.stopPropagation(); e.preventDefault() }
    last = b; at = e.timeStamp
  }, true)
}

// a promise nobody awaited (a failed fetch, a closed channel) is logged once here instead of surfacing as an uncaught error
addEventListener('unhandledrejection', (e) => { console.warn('[soothe] unhandled rejection', e.reason); e.preventDefault() })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Safe name="app" fatal><App /></Safe>
  </StrictMode>,
)
