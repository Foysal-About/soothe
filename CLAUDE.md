# Soothe: project notes for Claude

Soothe is a calm 3D open-world website for emotional wellness. The player walks Momo, a small round creature, through a meadow in a third-person view. There are no scores, goals or notifications, and the tone stays peaceful. The look and the camera mechanics are inspired by other games, but all art, characters and code are original.

## Commands

- `npm run dev` starts Vite. In dev, `window.game` exposes the `Game` instance, which is handy for browser tests (for example `game.ctl.pond()` or `game.ctl.pos`).
- `npm run build` runs `tsc -b` and then the Vite build. Run `npx tsc -b` after every edit.

## Architecture

- `src/App.tsx`: React shell only. It holds the welcome screen, action chips, gentle messages, the breathing guide, and the joystick. It creates one `Game` bound to the `<canvas>`. React never re-renders per frame.
- `src/three/game.ts`: Owns the renderer, scene, lights, input, orbit camera and main loop. It also owns butterflies, pollen, heart sprites and the adaptive quality drop.
- `src/three/controller.ts`: Momo's brain. It handles locomotion (acceleration, turning, collision), a posture state machine (stand, crouch, sit, lie), a task queue for the actions (pond, tree rest, hilltop, breathe, stretch, wave), idle fidgets, gaze and messages. Its `update()` returns an `AvatarFrame`.
- `src/three/avatar.ts`: The 3D rig, built from primitives, plus `apply(frame)`, which writes joint rotations.
- `src/character/pose.ts`: Pose keys, postures and the emote layer. The controller and avatar share it.
- `src/three/terrain.ts`: The single source of truth for land shape. `height(x,z)`, `waterLevel`, `waterDepth`, `slope`, the paths and the stream are all analytic functions. `buildTerrain` bakes vertex colours from them.
- `src/three/vegetation.ts`: Instanced trees, bushes, rocks, reeds and flowers, with wind injected through `onBeforeCompile`. The grass is a custom `ShaderMaterial` over instanced cells. It also returns the collision `solids`.
- `src/three/water.ts`: Water shader, grid meshes with a baked depth attribute, ripple uniforms and lily pads.
- `src/three/sky.ts`: Sky dome shader, layered far mountain rings, sprite clouds and birds.
- `src/ui/Joystick.tsx`: Touch joystick. It sets `game.stick` (x right, y down).

## Decisions to keep

- **Real 3D, not a 2D camera.** An earlier SVG side-scroller was replaced after the request for a PUBG-style third-person view. Do not go back to a side-scrolling or fixed camera.
- **Plain three.js, no React Three Fiber.** The rendering loop is imperative, so there are no per-frame React renders.
- **No physics engine and no GLB model.** Collision is slope limits, circle colliders for trunks and boulders, and a water-depth block. Momo is procedural, with no model files. Adding Rapier or a GLB is possible but was deliberately skipped.
- **Terrain functions are shared by everything.** Grass placement, water depth, collision and colours all read `terrain.ts`. If you change the land, change it there only.
- **Angle convention:** Pose angles are degrees, and a positive angle swings a limb backward. `rotation.x = angle` works directly because Momo faces +Z. A yaw of 0 means facing +Z, with forward `(sin yaw, 0, cos yaw)`.
- **Grounding rule:** The lowest foot is always on the floor. Body height is computed from leg angles plus `lift`. This gives natural bob, no foot skating, and a sit or lie that rests on the ground.
- **Movement is camera-relative.** Momo turns toward the travel direction. Pure S (backward) is a back-pedal that faces the camera direction. Walk speed is 2.3 m/s, run is 4.4 m/s. On keyboard, run needs Shift. With the joystick, run needs a near-full push.
- **Camera:** Orbit, over the shoulder. The sign of pitch matters: the camera sits above the pivot when pitch is positive. The camera lifts above the ground but does not avoid trees yet.
- **Pose changes go through the task queue.** Transitions pass through intermediate postures, so Momo never snaps between poses. Pose values are spring-smoothed in `controller.ts`.
- **Wind is shared.** There is one clock and one gust value in `windU`. Each plant phases by its own position, so nothing is synchronised.
- **Quality:** Touch devices use fewer blades and trees, a smaller shadow map and a lower pixel ratio. The pixel ratio also drops automatically if the frame rate falls below 30.
- **Visual direction:** Golden-hour daylight, rich greens, soft shadows, a warm cream UI (cream, moss, sage, sand), the Gabarito and Lora fonts. A dusk or night look was tried earlier and was replaced with daylight.
- **Tone of copy:** Gentle, plain and without pressure. Keep the existing messages' voice when adding any.

## Known gaps and remaining work

- Not tested on a real phone. Frame rate and touch feel are unmeasured. The look-drag has only been tested with synthetic pointer events.
- The camera does not avoid trees or rocks, so a trunk can fill the screen.
- On phones the six action chips wrap onto three rows and cover part of the view.
- Momo is built from primitives. A GLB with a real skeleton and an animation mixer would be a quality upgrade.
- No sound, no day/night cycle, and no weather.
- Grass is pre-baked for the walkable circle (radius 138 m). Cell building at load takes a moment on slow devices.
- Dev-time code only: `window.game` is gated on `import.meta.env.DEV`.
- The GitHub repo has not been created or pushed. `gh` is not installed, and the classifier blocked reading the stored token. The git author is already set to Foysal-About. Create an empty `soothe` repo on github.com and run `git remote add origin https://github.com/Foysal-About/soothe.git && git push -u origin main`.
