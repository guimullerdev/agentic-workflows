// ui-tour: its own Playwright project (own package.json). Run from this folder:
//   npm run login       (= playwright test --project=setup: login only)
//   npm run discover    (crawl → screens.json)
//   npm run capture     (screenshots → out/runs/<run>/index.html)
// Specs end in .tour.ts so the host's Jest/Vitest (*.spec.*, *.test.*) never pick them up.
// Target: UI_TOUR_TARGET=stage (see ui-tour.config.json). Everything else lives in lib.cjs.
import { defineConfig } from '@playwright/test';
import tour from './lib.cjs';

const c = tour.config();
tour.runId(); // shared with the workers through the environment
const storageState = tour.statePath();
const first = c.viewports[0];

export default defineConfig({
  testDir: '.',
  outputDir: './out/test-results',
  timeout: 60_000,
  fullyParallel: true,
  workers: c.workers,
  retries: 0,
  reporter: [['list']],
  globalTeardown: './teardown.ts',
  webServer: tour.webServer(),
  use: {
    baseURL: c.target.baseURL,
    channel: c.channel || undefined,
    ignoreHTTPSErrors: !!c.ignoreHTTPSErrors,
    locale: c.locale || undefined,
    timezoneId: c.timezoneId || undefined,
    trace: 'off',
    video: 'off',
    screenshot: 'off',
  },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts$/ },
    {
      name: 'discover',
      testMatch: /discover\.tour\.ts$/,
      dependencies: ['setup'],
      use: { storageState, viewport: { width: first.width, height: first.height } },
    },
    ...c.viewports.map((v: any) => ({
      name: 'capture-' + v.name,
      testMatch: /capture\.tour\.ts$/,
      dependencies: ['setup'],
      use: {
        storageState,
        viewport: { width: v.width, height: v.height },
        deviceScaleFactor: v.scale || 1,
        isMobile: !!v.mobile,
        hasTouch: !!v.mobile,
      },
    })),
  ],
});
