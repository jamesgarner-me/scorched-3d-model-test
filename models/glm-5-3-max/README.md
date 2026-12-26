# Planetary Artillery

A turn-based 3D artillery duel on a procedurally generated spherical planet.
One human tank versus one AI tank — or watch computer vs computer in demo mode.
The planet is the puzzle: curvature, planet-centred gravity, wind and terrain.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
```

Production build (static `dist/`, hostable anywhere — e.g. Vercel):

```bash
npm run build
npm run preview     # serve dist/ locally
```

## Play

- **← →** turret bearing · **↑ ↓** elevation (hold to sweep)
- **SPACE** hold to charge power, release to fire
- Drag to orbit, wheel to zoom, right-drag to pan
- **ESC** pause menu (sound, AI difficulty, planet preset, new match, mode switch)
- **`** developer debug panel (metrics, live tuning, seed)

Open `?mode=demo` to watch two AIs play. Every match generates a fresh seeded
planet — Earth-like (oceans, clouds, snow) or Mars-like (rust, dust, almost no
water) — with persistent craters, splash-only water impacts and a three-tier AI
that uses the same physics as you.

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | dev server |
| `npm run build` | typecheck + production build |
| `npm run test` | headless unit tests (physics, planet, blast, AI) |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript only |

## Tech

Vite + React + TypeScript + React Three Fiber + Three.js + Zustand.
The rules and simulation are pure TypeScript (no Three.js) and unit-tested;
the renderer consumes the same shared simulation as the trajectory guide,
the live shot and the AI.
