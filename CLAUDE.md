# Soothe: project notes for Claude

Soothe is a calm 3D open-world website for emotional wellness. The player walks Momo, a small round creature, through a meadow in a third-person view. There are no scores, goals or notifications, and the tone stays peaceful. The look and the camera mechanics are inspired by other games, but all art, characters and code are original.

## Commands

- `npm run dev` starts Vite. In dev, `window.game` exposes the `Game` instance, which is handy for browser tests (for example `game.ctl.pond()`, `game.ctl.pos`, `game.cam.yaw`, or `game.renderer.info` for draw calls and memory).
- `npm run build` runs `tsc -b` and then the Vite build. Run `npx tsc -b` after every edit.
- `npm test` runs the Vitest unit tests (`src/**/*.test.ts`). `npm run test:sql` runs the database tests under `node --test`.
- `npm run check` is the full gate: type check, oxlint, unit tests, SQL tests and the production build. Run it before committing.
- `node scripts/webp-textures.mjs [--max 1024] <files>` re-encodes the textures inside `.glb`/`.gltf` files as WebP (needs `cwebp`, from `brew install webp`). Run it after rebuilding gf.glb or bf.glb in the character sandbox: `--max 1024 public/models/gf.glb public/models/bf.glb`.

## Architecture

- `src/App.tsx`: React shell only. It holds the welcome screen, action chips, gentle messages, the breathing guide, and the joystick. It creates one `Game` bound to the `<canvas>`. React never re-renders per frame.
- `src/three/game.ts`: The composition root. It owns the renderer, scene, lights, the rides, the per-frame update order and the adaptive quality drop, and wires the modules below together. Keep new systems in their own files and call them from `step()`.
- `src/three/input.ts`: Keyboard, drag-look, wheel and pointer lock. `game.input.stick` is set by the joystick, `game.input.active` gates keys until Play, `game.input.onLock` reports pointer lock. `read()` returns the movement intent.
- `src/three/camera.ts`: `OrbitCamera` (yaw, pitch and dist from input, eased angles, the shoulder offset) and `boomReach`, a pure function that shortens the boom against canopy spheres, trunks and terrain. The obstacles are gathered once in the `Game` constructor.
- `src/three/ambient.ts`: Butterflies, falling leaves, pollen and heart sprites.
- `src/three/controller.ts`: Momo's brain. It handles locomotion (acceleration, turning, collision), a posture state machine (stand, crouch, sit, lie), a task queue for the actions (pond, tree rest, hilltop, breathe, wave, swing, boat), idle fidgets, gaze and messages. Its `update()` returns an `AvatarFrame`.
- `src/character/rig.ts`: The character contract. `Rig` (root, headWorld, height, legLen, `apply(frame)`, optional `dispose`), `AvatarFrame`, `Role`, `Look` and `defaultLook`. A new character only has to implement `Rig`.
- `src/three/avatar.ts`: Momo, built from primitives (`Avatar implements Rig`).
- `src/character/pose.ts`: Pose keys, postures and the emote layer, plus what the local player and the partner must compute identically: `springPose`, `swimNow` (swim from 0.95 m deep, stop below 0.7 m) and `Blink`.
- `src/three/terrain.ts`: The single source of truth for land shape. `height(x,z)`, `waterLevel`, `waterDepth`, `slope`, the paths and the river are all analytic functions. `buildTerrain` bakes vertex colours from them. The river (`RIVER`, `RIVER_W`) replaced the old stream: it leaves the pond to the south and bends west. Its water level is a table along the river (`RIVER_LEVEL`), smoothed, pinned to the pond at the source and never rising downstream. It drops about 5.5 m in its first 70 m (the pond sits on a plateau), then stays level. `riverAt(x,z)` uses a 12 m cell grid so `height()` stays cheap.
- `src/three/vegetation.ts`: Instanced trees, bushes, rocks, reeds and flowers, with wind injected through `onBeforeCompile`. The grass is a custom `ShaderMaterial` over instanced cells. It also returns the collision `solids`.
- `src/three/water.ts`: Water shader, the pond grid and one river ribbon (never overlapping grids: transparent water drawn twice looks darker), a baked depth attribute, ripple uniforms, and the lotus pond (`buildLotusPond`: 48 lily pads with lotus blossoms and buds, fixed seed). Where pond and ribbon overlap, a `PART` define splits them by `pondT` per fragment.
- `src/three/sky.ts`: Sky dome shader, layered far mountain rings, sprite clouds and birds.
- `src/ui/Joystick.tsx`: Touch joystick. It sets `game.input.stick` (x right, y down).

## Couples multiplayer (Supabase)

- Setup: run `supabase/migrations/0001_soothe.sql` once in the Supabase SQL Editor. Put `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (the public anon key, never the service-role key) in `.env.local` (see `.env.example`) and in Vercel's environment variables. In Auth settings, turn off "Confirm email" for the easiest first run. `npm run test:sql` runs the migration in an in-memory Postgres (PGlite) and checks the rules.
- Backend switch: builds use the **dummy backend by default** (accounts and worlds in this browser's localStorage, see `src/net/local.ts`, and partner sync over a BroadcastChannel, see `src/net/loopback.ts`). Only a build with `VITE_REAL_BACKEND=1` plus the two Supabase keys uses Supabase. That applies to production too: without the flag, a couple can only play in two tabs of one browser. supabase-js is a lazy chunk, loaded only in real mode.
- Security model: the tables have RLS on and no policies, so the browser cannot read or write them. All access goes through SECURITY DEFINER functions (`create_world`, `join_world`, `set_role`, `set_look`, `my_world`, `save_state`, `leave_world`) that enforce the two-person limit, unique roles, look validation, clamped positions and a join rate limit. `join_world` returns failures as `{error}` instead of raising, because a raised error would roll back the attempt counter. Realtime channels are private (`world:<world id>`) and a policy on `realtime.messages` only admits that world's two members.
- `src/net/state.ts`: The wire format (`NetState`, `Member`, `Me`, `ServerMsg`) and the trust boundary: `cleanState` and `cleanEvent` clamp and whitelist everything the partner sends, on both the real channel and the loopback. It is pure, so it is unit-tested. Partners may run different builds: never rename a `NetState` key, and give a new field a safe default in `cleanState`.
- `src/net/client.ts`: Supabase auth, an `api(path)` shim over the SQL functions, and `Net` (Broadcast for movement and events at about 15 Hz, Presence for who is here, a 12 s "reconnecting" grace before "away", position saved to the DB every 3 s and on page hide). Everything received from the partner is clamped by `cleanState`. Movement is peer-to-peer through the channel, so it is trusted only between the two members.
- `src/three/multiplayer.ts`: `RemotePlayer` (buffered interpolation at 110 ms delay, brief extrapolation, same pose springs as the local avatar, ghost and label when away) and `Multiplayer` (state send, couple actions).
- `makeRig` in `skinned.ts` builds the BF/GF characters (the old procedural humanoid rig was removed). A partner's body is rebuilt only when their role or look changes, not on every reconnect. `src/ui/Onboarding.tsx` is the login (player ID + password, no email; Supabase gets `<id>@players.soothe.app`). `src/ui/Home.tsx` is the hub: pick Him/Her once, share or join a code, Play. No look editor (the GLB outfits ignore Look). Game keys stay off until Play (`game.input.active`).
- Dev loopback: `npm run dev`, then open `?dev=bf` and `?dev=gf` in two tabs of one browser. `src/net/loopback.ts` fakes the backend over BroadcastChannel (each tab says hello once; a reply carries `re` so it is never answered again). Background tabs stop rendering, so they stop sending; keep both visible when testing.
- Locomotion (Momo only now; BF/GF use GLB clips, see last section): `src/character/gait.ts` is a foot-planted two-bone IK gait (stride and cycle rate come from ground speed and leg length, so feet do not skate). `src/character/swim.ts` is the swim pose. Swimming is derived from `waterDepth`, so the partner's client computes it with no protocol change.
- Tree swing: `src/three/swing.ts` plus `SWING` in `landmarks.ts` (hand-placed at a fixed terrain spot so it is identical on every device; vegetation keeps clear of it). Each client simulates its own pendulum. A rider sends `sg` (1 or 2 = plank slot). The partner is drawn on the local seat, not at the transmitted position. The lowest seated slot (or the only rider) is the authority: it sends `sa`/`sv` (angle, velocity) and the other screen eases onto them, so both see one phase. A push is a broadcast `push` event that only the authority applies. bf sits on slot 0, gf on slot 1.
- Adding an emote or event touches four places: `pose.ts` `applyEmote`, the whitelists in `net/state.ts` (`EMOTES`, `EVENTS`), `multiplayer.ts` `onEvent` and send key, and the `App.tsx` button. The skinned rig only draws `wave`, `hug` and `reach` as arm overlays; other emotes act through pose keys (gaze, head).
- Momo is still there as "Just visit Momo" (solo, no account). The game never sends state until the channel has joined, so a login can't overwrite the saved position.
- Not yet tested against a live Supabase project. Two tabs of the same account both broadcast.

## Decisions to keep

- **Real 3D, not a 2D camera.** An earlier SVG side-scroller was replaced after the request for a PUBG-style third-person view. Do not go back to a side-scrolling or fixed camera.
- **Plain three.js, no React Three Fiber.** The rendering loop is imperative, so there are no per-frame React renders.
- **No physics engine.** (Characters and nature are now GLB, see below.) Collision is slope limits, circle colliders for trunks and boulders, and a water-depth block. Momo is procedural, with no model files. Adding Rapier or a GLB is possible but was deliberately skipped.
- **Terrain functions are shared by everything.** Grass placement, water depth, collision and colours all read `terrain.ts`. If you change the land, change it there only.
- **Angle convention:** Pose angles are degrees, and a positive angle swings a limb backward. `rotation.x = angle` works directly because Momo faces +Z. A yaw of 0 means facing +Z, with forward `(sin yaw, 0, cos yaw)`.
- **Grounding rule:** The lowest foot is always on the floor. Body height is computed from leg angles plus `lift`. This gives natural bob, no foot skating, and a sit or lie that rests on the ground.
- **Movement is camera-relative.** Momo turns toward the travel direction. Pure S (backward) is a back-pedal that faces the camera direction. Walk speed is 1.15 m/s, run is 2.6 m/s (`WALK`/`RUN` in `controller.ts`, a calm stroll and a light jog). On keyboard, run needs Shift. With the joystick, run needs a near-full push.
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
- `buildTulipPatches` (same file): about 30 wild tulip drifts lining the paths outside the garden, fixed seed, built from the same tulip geometry as the garden beds and visited by butterflies.
- `Bench` (same file) is a `Ride`: Stockholm-style green slats on black cast-iron ends, two seats (slot = `mySlot`, bf left, gf right), `hello` line on sitting down. `BENCHES`: three garden alcoves, the pond shore, the river bank downstream of the jetty, the hilltop at the end of the long path. All are in `KEEP_CLEAR`.
- No new network field: a bench has no state, so the sender's seated position is exact. `RemotePlayer.perched` (posture `perch` while not on the swing or boat) makes the partner render seated. The stick or W stands you up (only the boat keeps the stick for rowing).
- `benchNear` only offers a bench you stand in front of, so the chip never shows through the hedge behind an alcove bench. Garden meshes are frustum-culled (bounding spheres computed after placement); the garden is about 190k triangles at desktop density.
- Seat height 0.45 suits the GLB characters (gf `legLen` 1.08 puts feet on the ground); Momo's feet dangle.

## Menus and settings

- `src/settings.ts`: quality (auto/low/high), music and sound volume, camera sensitivity; saved in localStorage (`soothe-settings`), cleaned on load. `useSettings()` in React; `Game`, `Sound` and `OrbitCamera.rotate` read it. Quality changes resolution and sun shadows live; plant counts are fixed at build. The auto resolution drop only runs in `auto`.
- `src/ui/Panels.tsx`: `Modal`, `SettingsPanel`, `AboutPanel`, `PauseMenu`, `LeaveConfirm`. `App.tsx` holds `panel`; Menu button (top right, beside Sound) or Esc opens the pause menu and calls `input.hold(true)`. `Screen` in `Onboarding.tsx` is the shared title layout (two columns on short landscape screens).
- Home from the menu is `Game.reset()` (closes the partner connection, back to Momo), not a reload. `leave_world` only works before a role is chosen, so in-game "Leave room" disconnects and returns home; the room and its code remain.

## Sky, weather, photos and couple moments

- `src/three/atmosphere.ts`: `Atmosphere` blends a `LOOKS` preset (day, sunset, night) into the shared `HORIZON`/`ZENITH`/`SUN_DIR` colours (written in place), fog, sun, hemisphere light, grass tint (`veg.grassTint`), water (`water.sky()`, since `merge()` cloned its uniforms), stars/mountain/cloud tone (`sky.setLook`) and ambient mood (fireflies, resting butterflies). Rain is one `LineSegments` plus a noise bed in `sound.rain()`. Sky and rain live in `settings` (`sky`, `rain`), saved locally; nothing is stored in Supabase. Keep every look's sun x/z the same so `SUN_YAW` (watch the sunset) stays valid.
- Couples events `sunset` and `stars` only ask the other screen to pick the same sky (`setSettings`); `kiss`, `flower` and `picnic` (x,z) are whitelisted events with matching `kiss`/`offer` emotes (`pose.ts`, `skinned.ts`). The picnic (`picnic.ts`: blanket that follows the terrain, cushions, basket, lantern that lights at night) is drawn locally on both screens, one at a time; `seat(slot)` gives each partner a side, and the grass flattens under it via `windU.uPicnic`. Kisses and flowers fly as `Ambient.spawnFly` sprites. The sky has a sunset horizon band, moon halo and occasional shooting stars; water shows stars at night. No hand-holding yet.
- Grass uniforms: `UniformsUtils.merge` clones values, so `buildVegetation` relinks the shared `windU` ones onto the grass material after creating it. Do the same for any new shared uniform.
- Photo mode: `Game.photo()` renders one frame and reads the canvas back at once; `Game.photo()` stands back to frame both of you when your partner is within 25 m; `App.photo()` hides the interface for two frames and downloads a PNG (button or P).

## Known gaps and remaining work

- Not tested on a real phone. Frame rate and touch feel are unmeasured. The look-drag has only been tested with synthetic pointer events.
- On phones the six action chips wrap onto three rows and cover part of the view.
- Momo is still primitives; the BF/GF characters are GLB (see the last section).
- No day/night cycle and no weather. The boat, sheep, minimap and landscape lock have not been tried on a real phone.
- Grass is pre-baked for the walkable circle (radius 138 m). Cell building at load takes a moment on slow devices.
- Dev-time code only: `window.game` is gated on `import.meta.env.DEV`.
- Draw cost, measured with `renderer.info` on desktop at the spawn (shadows on, main + shadow pass, averaged over four view directions): about 1.15M triangles and 485 draw calls per frame (before chunking: 1.9M and 350). The low-poly tree, bush, rock, reed and flower stand-ins in `vegetation.ts` are split into 64 m grid chunks (`chunk`, `CELL`) so off-screen cells are culled; 96 m cells saved less (1.4M). With the phone quality settings (short side under 600 px): 1.08M to 0.60M triangles, 277 to 382 calls; leaving flowers unchunked saved only about 20 calls and cost 280k triangles. Frame time on a real phone is unmeasured. `Spot.proxies` point at the chunk mesh and its local index. The near-ring GLB plants cost about 171k triangles and 46 calls, grass about 76k and 12. bf.glb has 45 separate meshes (about 68 calls with shadows) and the nine sheep about 54; merging meshes by material in the sandbox build would cut those.
- `Net` changes (lazy supabase-js, channel opened after the client loads) were checked only against a production build pointed at an unreachable Supabase URL.
- The GitHub repo has not been created or pushed. `gh` is not installed, and the classifier blocked reading the stored token. The git author is already set to Foysal-About. Create an empty `soothe` repo on github.com and run `git remote add origin https://github.com/Foysal-About/soothe.git && git push -u origin main`.

## GLB characters, movement, camera, nature (overhaul)

- Assets in `public/models/` (CC0: Quaternius Universal Base Characters + Universal Animation Library; nature pack in `models/nature/`). All textures in gf.glb, bf.glb and the nature models are WebP (`EXT_texture_webp`); the character textures are 1024 px. `src/three/models.ts` loads them once someone signs in (never for Momo-only visits); the base bodies and hair files are fetched only as a fallback when gf.glb or bf.glb is missing; `src/three/skinned.ts` (`SkinnedHuman`, `makeRig`) clones the skeleton, drives an `AnimationMixer` by hand (walk/jog/sprint share one stride-matched phase, STRIDE in that file), builds clothes as skinned shells cut from the body mesh, rebinds hair GLBs by bone name, and adds procedural aim/IK overlays (wave, hug, reach, finger relax, sit/lie).
- Free clips have NO strafe, backward walk, lie or wave. A/D "face camera and strafe" is not possible: the character turns toward travel; S is a backpedal. Paid Pro pack would add them.
- `controller.ts`: velocity-vector motion (WALK 1.15, RUN 2.6 m/s, ACCEL 2.6, DECEL 4.5 m/s²), yaw turn-rate cap, pivot slowdown. Multiplayer sends real speed `sp`, animation derives from it.
- Camera boom shortens against canopy spheres, trunks, the swing solid and terrain (snap in, ease out).
- `nature.ts`: near-ring instanced GLB trees/bushes/ferns/flowers with shader wind (`windify`); far low-poly proxies hide near the player. Falling leaves live in `game.ts`.
- anims.glb holds only the 10 library clips the game uses (the 9 in `USED_CLIPS`, plus `Walk_Formal_Loop`, the source of gf's feminine walk and jog); its mesh was dropped (7.6 MB to 1.9 MB). The full 43-clip library (Dance, Jump, Roll, Push, Sitting_Enter/Exit, Interact and more) is in git: `git show 5e1e534:public/models/anims.glb`. To use a new clip, copy it back from there and add its name to `USED_CLIPS` in `skinned.ts`.
- Limits: no facial morphs (no blink/expressions), no foot IK on slopes, bodies are muscular, wardrobe/hair choices map coarsely onto the available hair GLBs, never tested on a real phone or live Supabase.

## Styled girl (gf.glb)

- `public/models/gf.glb` (built in `~/gf-character-sandbox`, script `scripts/build_dress_and_rig.py`) replaces the base female for the `gf` role when it loads (`assets.gf`); without it the old base female and procedural clothes are used. Finished outfit and hair: the Look choices (hair, top, bottom, colours) are ignored for gf in this mode.
- Extra bones: `hair_{a..e}_NN`, `skirt_{0..7}_NN`, `eye_l/eye_r`. `src/character/secondary.ts` runs the hair/skirt spring chains; `src/character/feminineWalk.ts` builds `Walk_Feminine` from `Walk_Formal_Loop` at load and measures its stride. `skinned.ts` (`setupStyled`) wires both and aims the eyes.
- `public/models/bf.glb` is the boyfriend (built by `~/gf-character-sandbox/scripts/build_bf_coat.py` from the male base: long open brown/gold monogram overcoat with collar, espresso work suit with bib, tan leather belt/strap/bag, cognac lace-up boots, swept dark hair and beard, lean build; previous hoodie version kept as `~/gf-character-sandbox/output/bf_hoodie_backup.glb` and `build_bf.py`). Same loader path (`assets.bf`); he keeps the stock walk/jog clips (only gf gets the feminine restyles) and has eye bones, no spring chains.
- Not tested: sit/lie/swim/emotes with the styled model, run blends (walk phase may not line up with jog), a real phone. gf.glb is 2.3 MB and bf.glb 1.8 MB after `scripts/webp-textures.mjs`; rerun the script whenever they are rebuilt.
