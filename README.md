# Soothe

A small, quiet 3D world to slow down in. Walk through an open meadow alone with **Momo**, a round little creature, or together with your person: sit by the pond, row down the river, swing under the big tree, rest on a garden bench, breathe together. No scores, no goals, no notifications.

Camera and movement take their cue from third-person games (over-the-shoulder follow camera, free look, camera-relative movement). The world, character and code are original.

## Controls

| | Desktop | Mobile |
|---|---|---|
| Move | `W A S D` / arrow keys, `Shift` to run | Left joystick (push fully to run) |
| Look | Click the world to capture the mouse, move it to look. `Esc` releases. Scroll to zoom | Drag anywhere on the right side |
| Interact | Click Momo to say hi, click the water for ripples, `E` to wave | Tap Momo or the water |

`S` makes Momo back-pedal so you keep seeing Momo from behind; every other direction turns Momo smoothly toward the way of travel.

## What's inside

- **Real 3D (three.js)**: ~440 m of terrain with rolling hills, a pond on a plateau, a river that leaves it and winds west, paths, and mountain ranges around the walkable land. Terrain is a set of height and water functions (`src/three/terrain.ts`), so collision, grass, water depth, shading and the minimap all agree.
- **Living vegetation**: GPU-animated grass that bends away from you, instanced trees, bushes, ferns and flowers (real models near you, low-poly stand-ins far away), one shared wind clock with moving gusts.
- **Water**: custom shader with waves, sky reflection, sun glint, depth tint, shore foam and ripples. Wade in, swim, or row the boat.
- **Places**: a lotus pond, wild tulips along the paths, a tree swing for two, a rowing boat with a jetty, a walled flower garden with benches, a sheep pasture, benches by the pond, the river and the hilltop.
- **Characters**: Momo is procedural (primitives and a foot-planted gait). The couple are rigged GLB characters driven by animation clips with stride-matched blending, plus procedural gaze, waves and hugs.
- **Together**: two people share one private world. Partner movement is interpolated, the swing and the boat stay in sync, and you can wave, hug, send hearts, sit together or breathe together.
- **Sound**: gentle music, birds and water that gets louder near the river, all muted with one tap.
- **Adaptive quality**: fewer blades and trees, a smaller shadow map and a lower resolution on phones; resolution drops further if the frame rate does.

## Stack

React 19 + TypeScript (strict), Vite, Tailwind CSS v4, three.js, Supabase (optional), Vitest. No physics engine: collision is analytic (slopes, circle colliders, water depth). The app is about 300 KB of gzipped JavaScript. Models are glTF with WebP textures: a couple's session downloads about 12 MB (plants 5.6 MB, animations 1.9 MB, the two characters 4.1 MB), and the characters download only after sign-in.

## Run it

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # unit tests (Vitest)
npm run check    # type check, lint, unit tests, SQL tests and the production build
npm run build    # production build in dist/
```

Try the couple mode without any backend: open `http://localhost:5173/?dev=bf` and `?dev=gf` in two tabs of the same browser and keep both visible.

## Layout

```
src/App.tsx          React shell: home, chips, messages, breathing guide
src/three/game.ts    composition root: renderer, scene, update order
src/three/           input, camera, ambient, controller (movement + actions), terrain, vegetation, nature, water, sky,
                     swing, boat, garden + benches, sheep, minimap, avatar (Momo), skinned (GLB couple), multiplayer
src/character/       rig contract (rig.ts), poses and shared springs, gait, swim, hair/skirt springs, feminine walk
src/net/             wire format + validation (state.ts), Supabase client, dummy backend, two-tab loopback
src/audio/sound.ts   music and ambience
scripts/             webp-textures.mjs: re-encode model textures as WebP
supabase/            migration and its tests
```

## Couples multiplayer (Supabase)

By default every build uses a **dummy backend**: accounts and worlds live in the browser's localStorage, and partners sync between two tabs of one browser. To use Supabase, build with `VITE_REAL_BACKEND=1` and the two keys below.

1. Supabase Dashboard → SQL Editor → paste `supabase/migrations/0001_soothe.sql` → Run.
2. Authentication → Providers → Email: turn off "Confirm email" (easiest first run).
3. Copy `.env.example` to `.env.local`, add the anon key (Project Settings → API) and `VITE_REAL_BACKEND=1`. Never use the service-role key.
4. `npm run dev`, create an account, create a world, and send the `SOOTHE-XXXXXX` code to your partner.
5. Deploy: import the repo in Vercel and set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and `VITE_REAL_BACKEND=1`. No server of your own is needed.

`npm run test:sql` checks the database rules in an in-memory Postgres.


## Credits

Characters, animations and nature models are CC0 (Quaternius). Music and ambience sources are listed in `public/audio/CREDITS.md`. Everything else is original.
