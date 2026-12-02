# Soothe

A small, quiet 3D world to slow down in. Walk through an open meadow with **Momo**, a round little creature: sit by the pond, climb a hill, rest under a tree, breathe together. No scores, no goals, no notifications.

Camera and movement take their cue from third-person games (over-the-shoulder follow camera, free look, camera-relative movement). The world, character and code are original.

## Controls

| | Desktop | Mobile |
|---|---|---|
| Move | `W A S D` / arrow keys, `Shift` to run | Left joystick (push fully to run) |
| Look | Click the world to capture the mouse, move it to look. `Esc` releases. Scroll to zoom | Drag anywhere on the right side |
| Interact | Click Momo to say hi, click the water for ripples, `E` to wave | Tap Momo or the water |

`S` makes Momo back-pedal so you keep seeing Momo from behind; every other direction turns Momo smoothly toward the way of travel.

## What's inside

- **Real 3D (three.js)**: ~440 m of terrain with rolling hills, summits, a pond basin, a shallow stream, winding paths, and mountain ranges that rise around the walkable land plus three layers of hazy ranges beyond for atmospheric depth. Terrain is a height function (`src/three/terrain.ts`) so collision, grass, water depth and shading all agree.
- **Living vegetation**: ~70k GPU-animated grass blades in culled cells that bend away from Momo; instanced trees (oak, pine, birch), bushes, rocks, reeds and flowers with per-plant wind phase. One shared wind clock with moving gusts; different areas sway at different speeds.
- **Water**: custom shader with waves, sky + cloud reflection, sun glint, depth tint, shore foam and radial ripples (click it, wade into it, or let Momo dip a hand in).
- **Sky and life**: gradient dome with a low sun, drifting cloud sprites, birds circling in the distance, butterflies around flowers (Momo watches them), drifting pollen.
- **Momo**: a rigged 3D character built from primitives with a procedural gait. The lowest foot is always grounded, so bob and weight come from the legs; arms counter-swing, the torso leans into speed, the body banks in turns, and the sprout, scarf and tail follow through. Spring-smoothed pose blending between stand, crouch, sit and lie, with idle breathing, blinking and fidgets.
- **Collision**: slope limits make mountains solid, circle colliders for trunks and boulders, and deep water is blocked while shallows can be waded.
- **Adaptive quality**: fewer blades, trees and a smaller shadow map on touch devices; resolution drops automatically if the frame rate does.

## Stack

React 19 + TypeScript, Vite, Tailwind CSS v4, three.js. No physics engine or model files: terrain collision is analytic and the character is procedural, which keeps the download small (about 190 KB gzipped).

## Run it

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # production build in dist/
```

## Layout

```
src/three/   terrain, vegetation (wind + grass shader), water, sky, avatar (3D rig), controller (movement + actions), game (camera, input, loop)
src/character/pose.ts   postures and emotes shared by the rig
src/ui/      joystick
src/App.tsx  welcome screen, controls, messages, breathing guide
```
