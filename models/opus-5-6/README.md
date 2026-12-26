# Planetary Artillery

Turn-based 3D artillery on a small procedural planet. Static client-only app.

```
npm install
npm run dev        # play at the printed URL; add ?mode=demo for computer vs computer
npm run build      # static dist/ (Vercel: framework preset "Vite", this folder as root)
```

Checks: `npm run typecheck`, `npm run lint`, `npm test`, `npm run smoke`
(smoke needs `npx playwright install chromium`, or `PW_CHANNEL=chrome` to use installed Chrome).

- `src/sim`: rules, physics, generation and AI. No Three.js; one `stepShell` drives guide, live shot and AI.
- `src/game`: match lifecycle, input, camera, synthesised sound.
- `src/scene`, `src/ui`: rendering, HUD and screens.

The debug and tuning panel exists only under `npm run dev`; toggle it with the backquote key.
