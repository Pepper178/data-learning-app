import { defineConfig, devices } from '@playwright/test'

const SLOT = Number(process.env.E2E_SLOT ?? 0) * 10
const PORT = 4173 + SLOT
// The visuals gallery (/dev/visuals) exists only in the dev server.
const DEV_PORT = 5174 + SLOT
// A build with a fixture final-test bank (e2e/fixtures/final-content.ts).
const FINAL_PORT = 4175 + SLOT
// The full stack (Caddy, Keycloak, API) for the sign-in tests: scripts/e2e-auth.sh.
const STACK_URL = process.env.STACK_URL ?? 'http://localhost:8080'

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
      testIgnore: /(gallery|content-render|auth|final)\.spec\.ts$/,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'gallery',
      testMatch: /(gallery|content-render)\.spec\.ts$/,
      use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${DEV_PORT}` },
    },
    {
      name: 'final',
      testMatch: /final\.spec\.ts$/,
      use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${FINAL_PORT}` },
    },
    {
      name: 'auth',
      testMatch: /auth\.spec\.ts$/,
      use: { ...devices['Desktop Chrome'], baseURL: STACK_URL },
    },
  ],
  // scripts/e2e-auth.sh tests a running stack and needs no local servers.
  webServer: process.env.AUTH_E2E
    ? []
    : [
        {
          command: `pnpm build && pnpm preview --port ${PORT} --strictPort`,
          url: `http://localhost:${PORT}`,
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
        },
        {
          command:
            'node e2e/fixtures/final-content.ts e2e/.final-content && ' +
            'CONTENT_DIR=e2e/.final-content pnpm exec vite build --outDir dist-final && ' +
            `pnpm exec vite preview --outDir dist-final --port ${FINAL_PORT} --strictPort --bypass-lock`,
          url: `http://localhost:${FINAL_PORT}`,
          reuseExistingServer: !process.env.CI,
          timeout: 180_000,
        },
        {
          command: `pnpm dev --port ${DEV_PORT} --strictPort`,
          url: `http://localhost:${DEV_PORT}/dev/visuals`,
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
        },
      ],
})
