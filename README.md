# Soothe

A small, quiet world to slow down in. Spend a few minutes with **Momo**, a round little creature who wanders a meadow, sits by the pond, lies in the grass and breathes with you. No scores, no goals, no notifications.

Animation and interaction are inspired by the feel of living-world companion apps (such as Tolan). Characters, art and code here are original.

## What's inside

- **Procedural character rig** (SVG). Walking is a real gait cycle, not a slide: hip/knee/arm swing, feet grounded by a tiny IK-style rule (the lowest foot always touches the floor, which produces natural body bob), weight sway, head lag and secondary motion on the sprout, scarf and tail.
- **Posture state machine** with transitions (`stand ⇄ crouch ⇄ sit ⇄ lie`), so Momo never snaps between poses. All joints are driven by springs for soft overshoot.
- **A living meadow**: swaying grass/flowers/trees, drifting clouds, birds, butterflies the character follows with its eyes, sun beams, floating motes, a pond with shimmer, lily pads and ripples.
- **Interactions**: tap the pond (ripples), tap Momo (acknowledges you), tap the ground (Momo walks there and routes around the pond), sit by the pond, lie in the grass, guided breathing, stretch, "Just watch" quiet mode. Gentle messages appear now and then.
- **Responsive**: the world re-composes for portrait and landscape; touch-friendly controls; respects `prefers-reduced-motion` for ambient effects.

## Stack

React 19 + TypeScript, Vite, Tailwind CSS v4. No animation library: the rig runs in one `requestAnimationFrame` loop and writes SVG transforms directly, so React never re-renders per frame.

## Run it

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # production build in dist/
```

## Layout

```
src/character/  pose.ts (postures + emotes), brain.ts (state machine, director), Character.tsx (SVG rig)
src/world/      layout.ts (responsive layout + pathing), Scene.tsx (props, pond, light), World.tsx (stage)
src/App.tsx     welcome screen, controls, messages, breathing guide
```
