import { defineConfig } from '@playwright/test';

// Counter HQ against the local Supabase stack (pnpm db:start), with the POS beside it so a
// new owner's set-up link can be followed all the way to their password.
export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  reporter: 'list',
  workers: 1,
  use: { baseURL: 'http://127.0.0.1:5286', viewport: { width: 1440, height: 900 } },
  webServer: [
    {
      command: 'pnpm exec vite --mode stack',
      url: 'http://127.0.0.1:5286',
      reuseExistingServer: true,
    },
    {
      command: 'pnpm --filter @repo/pos exec vite --mode e2e --port 5290 --strictPort',
      url: 'http://localhost:5290',
      reuseExistingServer: true,
    },
  ],
  projects: [{ name: 'desktop', use: { browserName: 'chromium' } }],
});
