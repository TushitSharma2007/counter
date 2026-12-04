import { defineConfig } from '@playwright/test';

// Records the tutorial video (tutorial/record.spec.ts) against the local stack with the demo
// seed: pnpm db:reset first. Test copies run on 5290 (POS) and 5286 (HQ), never the live ports.
export default defineConfig({
  testDir: './tutorial',
  outputDir: './test-results/tutorial',
  reporter: 'list',
  workers: 1,
  timeout: 30 * 60_000,
  use: { browserName: 'chromium', launchOptions: { slowMo: 40 } },
  webServer: [
    {
      command: 'pnpm exec vite --mode e2e --port 5290 --strictPort',
      url: 'http://localhost:5290',
      reuseExistingServer: true,
    },
    {
      command: 'pnpm --filter @repo/hq exec vite --mode stack',
      url: 'http://127.0.0.1:5286',
      reuseExistingServer: true,
    },
  ],
});
