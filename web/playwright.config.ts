import { defineConfig, devices } from '@playwright/test'

const PORT = 4173
// The visuals gallery (/dev/visuals) exists only in the dev server.
const DEV_PORT = 5174

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: /gallery\.spec\.ts$/,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'gallery',
      testMatch: /gallery\.spec\.ts$/,
      use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${DEV_PORT}` },
    },
  ],
  webServer: [
    {
      command: `pnpm build && pnpm preview --port ${PORT} --strictPort`,
      url: `http://localhost:${PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: `pnpm dev --port ${DEV_PORT} --strictPort`,
      url: `http://localhost:${DEV_PORT}/dev/visuals`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
})
