/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

import { contentPlugin } from './plugins/vite-plugin-content.ts'

export default defineConfig({
  plugins: [react(), contentPlugin()],
  build: {
    sourcemap: false,
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test-setup.ts'],
    // A fixed zone away from UTC, so local-day rules (streaks, review dates) are tested.
    env: { TZ: 'Asia/Ho_Chi_Minh' },
  },
})
