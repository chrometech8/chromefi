import { defineConfig } from '@playwright/test'

// Runs against the local-dev docker-compose.yml stack (db + backend +
// frontend, same ports as native local dev) -- CI brings that stack up
// itself before running these tests; see .github/workflows/ci.yml's "e2e"
// job. Not meant to run against staging/production.
export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:3100',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
})
