import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// Frontend tests: run with `npm test` (no server needed — API calls are faked)
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom', // a fake browser (document, window, localStorage)
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    restoreMocks: true,
  },
})
