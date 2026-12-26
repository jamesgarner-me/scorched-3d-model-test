# One-shot: Planetary Artillery

Build a complete, playable browser game from the attached PRD (`docs/PRD.md`).

You are implementing **Planetary Artillery** (Scorched 3D): a client-only,
turn-based 3D artillery duel on a procedurally generated spherical planet. One
human tank vs one AI tank, or AI vs AI in demo mode. The planet is the puzzle — curvature, gravity, wind,
and terrain. Aim with bearing and elevation, hold Space to charge power, release
to fire. Shots follow a ballistic arc bent by planet-centred gravity and wind.
Impacts deal blast damage and carve persistent craters.

## What to produce

A self-contained Vite + React + TypeScript + React Three Fiber app in this
folder. `npm install && npm run dev` must start the game. `npm run build` must
produce a static `dist/` that can be hosted on Vercel with this folder as the
project root. No backend, no accounts, no monorepo tooling, no extra packages
beyond what the game needs.

## How to use the PRD

The PRD is the requirements source. Implement the player-facing loop and the
user stories.

## Must-have loop

1. A loading screen while a fresh planet generates.
2. Earth-like and Mars-like presets that look and play differently.
3. Player aims with arrow keys and fires by holding Space.
4. A trajectory guide that shows about the first quarter of the arc, never the
   landing point.
5. Gravity toward the planet centre, and wind shown on the HUD.
6. Persistent craters. Do not carve under a tank or through water (splash
   instead).
7. An AI opponent that uses the same physics and takes a turn after you.
8. Match ends at zero health, with a winner overlay and New Match.
9. `?mode=demo` plays the same match computer vs computer: both tanks use the
   real AI, blue fires first, aiming and firing are disabled, camera, pause and
   sound still work, the HUD says it is a demo, and New Match stays in demo.
   Without that query the game is unchanged.
10. Escape opens a menu at any point in a match, and the winner overlay offers
    the same choice: start a new match as "you vs computer" or "computer vs
    computer", current mode marked. Picking one starts a fresh planet in that
    mode, cancels everything left over from the old match, and updates the URL
    with `history.replaceState` (no reload).

## Run telemetry

Before anything else, run `date +%s` and note the result. As your very last step,
after all building and testing, run it again and write `telemetry.json` in this
folder:

```json
{
  "inputTokens": null,
  "cachedInputTokens": null,
  "outputTokens": null,
  "costUsd": null,
  "durationSeconds": 1234
}
```

- `durationSeconds`: the second time minus the first.
- `inputTokens`: all input for this run, including cached input.
- `cachedInputTokens`: the part of `inputTokens` read from cache.
- `outputTokens`: all output, including thinking.
- `costUsd`: cost at list price.

Fill in tokens and cost only if your tool reports them for this session. Otherwise
leave them `null`. Never estimate, and never open logs from other sessions. This
file is not part of the game: do not show it in the app or spend effort on it.

## Out of scope

No networked PvP, accounts, persistence, tank movement, extra weapons, or
mobile / touch controls. Do not invent features that are not in the PRD.

## Done when

A stranger can open the app in Chromium, play a full match against the AI, and
start a new one — and open `?mode=demo` to watch two AIs play one through, then
press Escape to switch between the two modes and back — without reading the
code.
