import { defineConfig } from '@playwright/test'

// Use the installed Chrome channel without downloading a separate browser.
// E2E_PORT: the signed-in specs need an origin the gateway CORS allows (5173); reuses a running dev server.
const port = process.env.E2E_PORT ?? '4179'
const apiPort = String(Number(port) + 1)
// These tests intercept the real API; demo fixtures would bypass their routes.
const apiSpecs =
  /(admin-(approvals|bank-review|dispute-detail|expert-lists|expert-reports|overview|payouts|platform-fees|policy-pricing|pricing|review-checklists|users)|booking-dossier|expert-case-chat|expert-fields|expert-pricing|expert-return|expert-violations|compensation-claim|fix-round|fix06-local|dashboard-recent|marketplace-list|wallet)\.spec\.ts/
const server = (serverPort: string, source: 'mock' | 'api') => ({
  command: `npm run dev -- --port ${serverPort} --strictPort`,
  url: `http://localhost:${serverPort}`,
  reuseExistingServer: !process.env.CI,
  env: { VITE_EXPERT_DATA_SOURCE: source },
})

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  // The dev server compiles lazy routes on first hit; with parallel sign-ins 5s is too tight
  expect: { timeout: 10_000 },
  use: {
    baseURL: `http://localhost:${port}`,
    channel: 'chrome',
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'demo', testIgnore: apiSpecs },
    {
      name: 'api',
      testMatch: apiSpecs,
      use: { baseURL: `http://localhost:${apiPort}` },
    },
  ],
  webServer: [server(port, 'mock'), server(apiPort, 'api')],
})
