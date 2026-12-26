# Planetary Artillery

Run `npm install && npm run dev`. Open the Vite URL in desktop Chromium. Add `?mode=demo` to watch two computers play.

- **← →** adjust bearing. **↑ ↓** adjust elevation.
- Hold **Space** to charge. Release to fire. The guide previews the first quarter of the shot using the last power setting until you charge again.
- Drag to orbit, right-drag to pan, scroll to zoom. The wind dial uses the opening camera orientation.
- **Esc** pauses. Choose a planet and difficulty, then select a mode to start fresh.
- In development, **backquote** opens diagnostics, tuning and seeded regeneration.

## Verification

Use Node 22.14 or later for the TypeScript tests.

```sh
npm run lint
npm test
npm run build
npm run smoke
```

Smoke tests serve the built game on port 4183. They use Chrome on macOS, a Chromium executable specified by `CHROME_PATH`, or Playwright's Chromium (`npx playwright install chromium`).

For Vercel, use the repository root, build with `npm run build`, and publish `dist/`.
