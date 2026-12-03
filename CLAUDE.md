# Soothe: project notes for Claude

Soothe is a calm 3D open-world website for emotional wellness. The player walks Momo, a small round creature, through a meadow in a third-person view. There are no scores, goals or notifications, and the tone stays peaceful. The look and the camera mechanics are inspired by other games, but all art, characters and code are original.

## Commands

- `npm run dev` starts Vite. In dev, `window.game` exposes the `Game` instance, which is handy for browser tests (for example `game.ctl.pond()` or `game.ctl.pos`).
- `npm run build` runs `tsc -b` and then the Vite build. Run `npx tsc -b` after every edit.

## Architecture

- `src/App.tsx`: React shell only. It holds the welcome screen, action chips, gentle messages, the breathing guide, and the joystick. It creates one `Game` bound to the `<canvas>`. React never re-renders per frame.
- `src/three/game.ts`: Owns the renderer, scene, lights, input, orbit camera and main loop. It also owns butterflies, pollen, heart sprites and the adaptive quality drop.
- `src/three/controller.ts`: Momo's brain. It handles locomotion (acceleration, turning, collision), a posture state machine (stand, crouch, sit, lie), a task queue for the actions (pond, tree rest, hilltop, breathe, wave, swing, boat), idle fidgets, gaze and messages. Its `update()` returns an `AvatarFrame`.
- `src/three/avatar.ts`: The 3D rig, built from primitives, plus `apply(frame)`, which writes joint rotations.
- `src/character/pose.ts`: Pose keys, postures and the emote layer. The controller and avatar share it.
- `src/three/terrain.ts`: The single source of truth for land shape. `height(x,z)`, `waterLevel`, `waterDepth`, `slope`, the paths and the river are all analytic functions. `buildTerrain` bakes vertex colours from them. The river (`RIVER`, `RIVER_W`) replaced the old stream: it leaves the pond to the south and bends west. Its water level is a table along the river (`RIVER_LEVEL`), smoothed, pinned to the pond at the source and never rising downstream. It drops about 5.5 m in its first 70 m (the pond sits on a plateau), then stays level. `riverAt(x,z)` uses a 12 m cell grid so `height()` stays cheap.
- `src/three/vegetation.ts`: Instanced trees, bushes, rocks, reeds and flowers, with wind injected through `onBeforeCompile`. The grass is a custom `ShaderMaterial` over instanced cells. It also returns the collision `solids`.
- `src/three/water.ts`: Water shader, the pond grid and one river ribbon (never overlapping grids: transparent water drawn twice looks darker), a baked depth attribute, ripple uniforms and lily pads. Where pond and ribbon overlap, a `PART` define splits them by `pondT` per fragment.
- `src/three/sky.ts`: Sky dome shader, layered far mountain rings, sprite clouds and birds.
- `src/ui/Joystick.tsx`: Touch joystick. It sets `game.stick` (x right, y down).

## Couples multiplayer (Supabase)

- Setup: run `supabase/migrations/0001_soothe.sql` once in the Supabase SQL Editor. Put `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (the public anon key, never the service-role key) in `.env.local` (see `.env.example`) and in Vercel's environment variables. In Auth settings, turn off "Confirm email" for the easiest first run. `npm run test:sql` runs the migration in an in-memory Postgres (PGlite) and checks the rules.
- Security model: the tables have RLS on and no policies, so the browser cannot read or write them. All access goes through SECURITY DEFINER functions (`create_world`, `join_world`, `set_role`, `set_look`, `my_world`, `save_state`, `leave_world`) that enforce the two-person limit, unique roles, look validation, clamped positions and a join rate limit. `join_world` returns failures as `{error}` instead of raising, because a raised error would roll back the attempt counter. Realtime channels are private (`world:<world id>`) and a policy on `realtime.messages` only admits that world's two members.
- `src/net/client.ts`: Supabase auth, an `api(path)` shim over the SQL functions, and `Net` (Broadcast for movement and events at about 15 Hz, Presence for who is here, a 12 s "reconnecting" grace before "away", position saved to the DB every 3 s and on page hide). Everything received from the partner is clamped by `cleanState`. Movement is peer-to-peer through the channel, so it is trusted only between the two members.
- `src/three/multiplayer.ts`: `RemotePlayer` (buffered interpolation at 110 ms delay, brief extrapolation, same pose springs as the local avatar, ghost and label when away) and `Multiplayer` (state send, couple actions).
- `src/three/humanoid.ts`: `Look`/`Role` types and the old procedural rigs (now unused by the game; `makeRig` in `skinned.ts` replaces them) with the same `apply(frame)` API as Momo. `src/ui/Onboarding.tsx` is the login (player ID + password, no email; Supabase gets `<id>@players.soothe.app`). `src/ui/Home.tsx` is the hub: pick Him/Her once, share or join a code, Play. No look editor (the GLB outfits ignore Look). Game keys stay off until Play (`game.active`).
- Dev loopback: `npm run dev`, then open `?dev=bf` and `?dev=gf` in two tabs of one browser. `src/net/loopback.ts` fakes the backend over BroadcastChannel. Background tabs stop rendering, so they stop sending; keep both visible when testing.
- Locomotion (Momo only now; BF/GF use GLB clips, see last section): `src/character/gait.ts` is a foot-planted two-bone IK gait (stride and cycle rate come from ground speed and leg length, so feet do not skate). `src/character/swim.ts` is the swim pose. Swimming is derived from `waterDepth`, so the partner's client computes it with no protocol change.
- Tree swing: `src/three/swing.ts` plus `SWING` in `landmarks.ts` (hand-placed at a fixed terrain spot so it is identical on every device; vegetation keeps clear of it). Each client simulates its own pendulum. A rider sends `sg` (1 or 2 = plank slot). The partner is drawn on the local seat, not at the transmitted position. The lowest seated slot (or the only rider) is the authority: it sends `sa`/`sv` (angle, velocity) and the other screen eases onto them, so both see one phase. A push is a broadcast `push` event that only the authority applies. bf sits on slot 0, gf on slot 1.
- Adding an emote or event touches four places: `pose.ts` `applyEmote`, `client.ts` whitelist and `cleanState`, `multiplayer.ts` `onEvent` and send key, and the `App.tsx` button.
- Momo is still there as "Just visit Momo" (solo, no account). The game never sends state until the channel has joined, so a login can't overwrite the saved position.
- Not yet tested against a live Supabase project. Two tabs of the same account both broadcast.

## Decisions to keep

- **Real 3D, not a 2D camera.** An earlier SVG side-scroller was replaced after the request for a PUBG-style third-person view. Do not go back to a side-scrolling or fixed camera.
- **Plain three.js, no React Three Fiber.** The rendering loop is imperative, so there are no per-frame React renders.
- **No physics engine.** (Characters and nature are now GLB, see below.) Collision is slope limits, circle colliders for trunks and boulders, and a water-depth block. Momo is procedural, with no model files. Adding Rapier or a GLB is possible but was deliberately skipped.
- **Terrain functions are shared by everything.** Grass placement, water depth, collision and colours all read `terrain.ts`. If you change the land, change it there only.
- **Angle convention:** Pose angles are degrees, and a positive angle swings a limb backward. `rotation.x = angle` works directly because Momo faces +Z. A yaw of 0 means facing +Z, with forward `(sin yaw, 0, cos yaw)`.
- **Grounding rule:** The lowest foot is always on the floor. Body height is computed from leg angles plus `lift`. This gives natural bob, no foot skating, and a sit or lie that rests on the ground.
- **Movement is camera-relative.** Momo turns toward the travel direction. Pure S (backward) is a back-pedal that faces the camera direction. Walk speed is 1.6 m/s, run is 4.2 m/s. On keyboard, run needs Shift. With the joystick, run needs a near-full push.
- **Camera:** Orbit, over the shoulder. The sign of pitch matters: the camera sits above the pivot when pitch is positive. The camera lifts above the ground and its boom shortens against canopies, trunks, the swing and terrain.
- **Pose changes go through the task queue.** Transitions pass through intermediate postures, so Momo never snaps between poses. Pose values are spring-smoothed in `controller.ts`.
- **Wind is shared.** There is one clock and one gust value in `windU`. Each plant phases by its own position, so nothing is synchronised.
- **Quality:** Touch devices use fewer blades and trees, a smaller shadow map and a lower pixel ratio. The pixel ratio also drops automatically if the frame rate falls below 30.
- **Visual direction:** Golden-hour daylight, rich greens, soft shadows, a warm cream UI (cream, moss, sage, sand), the Gabarito and Lora fonts. A dusk or night look was tried earlier and was replaced with daylight.
- **Tone of copy:** Gentle, plain and without pressure. Keep the existing messages' voice when adding any.

## River, boat, sheep, sound, map, landscape

- `src/three/landmarks.ts`: `BOAT_ROUTE` (the level stretch of the river, ending inside r 118), `DOCK` (jetty on the bank facing the middle of the world) and `PASTURE` (open, gentle clearing for the sheep). The dock and pasture are in `KEEP_CLEAR`.
- `src/three/boat.ts`: `Ride` interface (shared with `Swing`) and `Boat`. The boat's whole state is `p` (metres along the route), `v` and `dir`. W/S row, A/D asks to turn around (it slows, then turns). An empty boat drifts back to the jetty after 25 s, the same on both screens. An invisible depth-only lid across the gunwales (renderOrder 1, water is 2) stops water drawing inside the hull.
- Controller: `seat` is `{ slot, ride }` for the swing or the boat (`onSwing`, `inBoat`, `boardBoat`, `leaveSeat`). Seated or mounting turns off swim detection. In the boat, keys go to `boat.row`, not to walking.
- Boat sync copies the swing: `bt` (bench 1/2), `bp`, `bv`, `bd` in `NetState`. The lower bench rows and is the authority; the other screen calls `boat.follow`. The partner is drawn on the local bench. `LoopNet` now runs `cleanState` too, so a field it drops shows up in dev.
- `src/three/sheep.ts`: `Flock` of 9 procedural sheep, driven by `Date.now()` and fixed hashes, so both partners see the same flock with no network. Only the step aside from people is local. Bleats on a shared 9 s beat.
- `src/audio/sound.ts`: Web Audio graph unlocked on the first tap or key. Music streams from `<audio>` through gain nodes (iOS ignores `.volume`). Home plays Restful Meadow; the world plays the three cynicmusic tracks with 30 to 70 s gaps of birds and water between them. Water is synthesised brown noise, louder near the river or pond. Mute is saved in localStorage. Sources: `public/audio/CREDITS.md`. Tracks were chosen from licence, tags and measured loudness, not by ear.
- `src/three/minimap.ts` + `src/ui/Minimap.tsx`: the map image is baked once from the terrain mesh's vertex colours (about 70 ms). North-up corner map that follows the player; tap or M opens the whole map. +x is right, +z is down.
- `src/ui/Landscape.tsx`: phones go fullscreen and lock to landscape on Play where the browser allows (Android). iPhone Safari cannot be rotated by a page, so a "turn your phone sideways" card covers portrait. `public/manifest.webmanifest` asks for landscape when installed.
- The stretch emote was removed on request (no chip, no idle stretch, not accepted from the network).

## Flower garden and benches

- `GARDEN` in `landmarks.ts` is found by a search (flat, dry, 11 to 15 m off a path, clear of the swing, pasture, dock and pond); its entrance (local +Z, `GARDEN.yaw`) faces the nearest path. `gardenKind(lx, lz)` is the analytic layout (gravel, bed, heart bed, hedge) in garden-local coordinates (`gardenLocal`/`gardenWorld`). The ground mesh, flower placement, grass exclusion (`noGrass`) and the minimap all read it.
- `src/three/garden.ts`: `buildGarden(q)` (fixed seed, so both partners see the same beds): a heart-shaped bed of red tulips edged with white pebbles in the middle, lavender, tulip drifts, rose bushes and foxglove spires in four beds, a clipped hedge, a rose arch over the entrance and a rose arbour over the far bench. It returns hedge and arch `solids` and butterfly `spots` (pushed into `veg.flowerSpots`).
- `Bench` (same file) is a `Ride`: Stockholm-style green slats on black cast-iron ends, two seats (slot = `mySlot`, bf left, gf right), `hello` line on sitting down. `BENCHES`: three garden alcoves, the pond shore, the river bank downstream of the jetty, the hilltop at the end of the long path. All are in `KEEP_CLEAR`.
- No new network field: a bench has no state, so the sender's seated position is exact. `RemotePlayer.perched` (posture `perch` while not on the swing or boat) makes the partner render seated. The stick or W stands you up (only the boat keeps the stick for rowing).
- `benchNear` only offers a bench you stand in front of, so the chip never shows through the hedge behind an alcove bench. Garden meshes are frustum-culled (bounding spheres computed after placement); the garden is about 190k triangles at desktop density.
- Seat height 0.45 suits the GLB characters (gf `legLen` 1.08 puts feet on the ground); Momo's feet dangle.

## Known gaps and remaining work

- Not tested on a real phone. Frame rate and touch feel are unmeasured. The look-drag has only been tested with synthetic pointer events.
- On phones the six action chips wrap onto three rows and cover part of the view.
- Momo is still primitives; the BF/GF characters are GLB (see the last section).
- No day/night cycle and no weather. The boat, sheep, minimap and landscape lock have not been tried on a real phone.
- Grass is pre-baked for the walkable circle (radius 138 m). Cell building at load takes a moment on slow devices.
- Dev-time code only: `window.game` is gated on `import.meta.env.DEV`.
- The GitHub repo has not been created or pushed. `gh` is not installed, and the classifier blocked reading the stored token. The git author is already set to Foysal-About. Create an empty `soothe` repo on github.com and run `git remote add origin https://github.com/Foysal-About/soothe.git && git push -u origin main`.

## GLB characters, movement, camera, nature (overhaul)

- Assets in `public/models/` (CC0: Quaternius Universal Base Characters + Universal Animation Library; nature pack in `models/nature/`). `src/three/models.ts` loads them; `src/three/skinned.ts` (`SkinnedHuman`, `makeRig`) clones the skeleton, drives an `AnimationMixer` by hand (walk/jog/sprint share one stride-matched phase, STRIDE in that file), builds clothes as skinned shells cut from the body mesh, rebinds hair GLBs by bone name, and adds procedural aim/IK overlays (wave, hug, reach, finger relax, sit/lie).
- Free clips have NO strafe, backward walk, lie or wave. A/D "face camera and strafe" is not possible: the character turns toward travel; S is a backpedal. Paid Pro pack would add them.
- `controller.ts`: velocity-vector motion (WALK 1.6, RUN 4.2 m/s, ACCEL 3.6, DECEL 6), yaw turn-rate cap, pivot slowdown. Multiplayer sends real speed `sp`, animation derives from it.
- Camera boom shortens against canopy spheres, trunks, the swing solid and terrain (snap in, ease out).
- `nature.ts`: near-ring instanced GLB trees/bushes/ferns/flowers with shader wind (`windify`); far low-poly proxies hide near the player. Falling leaves live in `game.ts`.
- Limits: no facial morphs (no blink/expressions), no foot IK on slopes, bodies are muscular, wardrobe/hair choices map coarsely onto the available hair GLBs, ~39 MB of models, never tested on a real phone or live Supabase.

## Styled girl (gf.glb)

- `public/models/gf.glb` (built in `~/gf-character-sandbox`, script `scripts/build_dress_and_rig.py`) replaces the base female for the `gf` role when it loads (`assets.gf`); without it the old base female and procedural clothes are used. Finished outfit and hair: the Look choices (hair, top, bottom, colours) are ignored for gf in this mode.
- Extra bones: `hair_{a..e}_NN`, `skirt_{0..7}_NN`, `eye_l/eye_r`. `src/character/secondary.ts` runs the hair/skirt spring chains; `src/character/feminineWalk.ts` builds `Walk_Feminine` from `Walk_Formal_Loop` at load and measures its stride. `skinned.ts` (`setupStyled`) wires both and aims the eyes.
- `public/models/bf.glb` is the boyfriend (built by `~/gf-character-sandbox/scripts/build_bf_coat.py` from the male base: long open brown/gold monogram overcoat with collar, espresso work suit with bib, tan leather belt/strap/bag, cognac lace-up boots, swept dark hair and beard, lean build; previous hoodie version kept as `~/gf-character-sandbox/output/bf_hoodie_backup.glb` and `build_bf.py`). Same loader path (`assets.bf`); he keeps the stock walk/jog clips (only gf gets the feminine restyles) and has eye bones, no spring chains.
- Not tested: sit/lie/swim/emotes with the styled model, run blends (walk phase may not line up with jog), a real phone, two-player view. gf.glb is ~17 MB.
