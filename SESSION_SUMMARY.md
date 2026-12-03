# Soothe: session summary

Last updated: 2026-12-03. Latest commit: `867e38a`.

## Done and pushed (to `origin main`)
1. Homepage, settings, pause menu and mobile-responsive title screens (`settings.ts`, `ui/Panels.tsx`, `ui/Onboarding.tsx`, `Game.reset()`).
2. Removed the greeting wave at start.
3. Design and gameplay: sky presets (day, sunset, night), rain, stars, photo mode (P key), kiss, flower, picnic and stargaze moments, Together panel (`atmosphere.ts`, `picnic.ts`, `sky.ts`, `water.ts`, `ambient.ts`).
4. Couple-experience polish: richer picnic, flying hearts and flowers, photo framing for both players.
5. Crash fix: `Object.assign(mesh, {position})` is invalid because three's `position` is read-only (`9e4f5ce`).
6. Phone landscape fullscreen: retries on the first touch, iPhone "Add to Home Screen" hint (`867e38a`).

## Gotchas
- `UniformsUtils.merge` clones uniforms, so shared uniforms must be relinked.
- Never assign `position` through `Object.assign`.
- `flat` is a reserved GLSL word.
- Esc is swallowed under pointer lock.
- iPhone Safari has no Fullscreen API.
- `leave_world` only works before a role is chosen.
- Net events are whitelisted in `src/net/state.ts`.

## Pending
- The "Stability & Quality" brief was interrupted and never done (movement polish, Low-mobile performance, reconnection and sync, touch camera, leak cleanup). Confirm before starting.
- Hand-holding is not built.
- Not tested on a real phone, a live Supabase project, or visually in a browser (the new atmosphere, picnic and Together panel).

## Working pattern
Implement, run `npm run check`, commit with the co-author trailer, push to `origin main`. The user prefers no browser automation or long tests.
