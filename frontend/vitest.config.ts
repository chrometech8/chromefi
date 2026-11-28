import { defineConfig } from 'vitest/config'

// Deliberately standalone, not merged into vite.config.ts -- that file's
// config factory throws if VITE_API_BASE_URL isn't set for the current mode
// (see its own comment), which would fire for Vitest's "test" mode too.
// Nothing under test here needs Vite's plugins or env loading anyway.
export default defineConfig({
  test: {
    environment: 'node',
  },
})
