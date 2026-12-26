import { defineConfig } from '@playwright/test';

// Uses Playwright's Chromium (`npx playwright install chromium`), or an installed
// browser with e.g. PW_CHANNEL=chrome.
export default defineConfig({
  testDir: 'e2e',
  timeout: 180_000,
  workers: 1,
  use: {
    baseURL: 'http://localhost:4173',
    viewport: { width: 1280, height: 760 },
    channel: process.env.PW_CHANNEL,
    launchOptions: { args: ['--enable-gpu', '--ignore-gpu-blocklist', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])] },
  },
  webServer: { command: 'npm run build && npm run preview -- --port 4173 --strictPort', port: 4173, reuseExistingServer: false },
});
