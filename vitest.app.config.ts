import { defineConfig } from 'vitest/config'
// These drive the built app, so there are only a few at a time: more would slow each other's playback down.
export default defineConfig({ test: { globals: true, globalSetup: './tests/helpers/temp.ts', testTimeout: 25_000, hookTimeout: 25_000, include: ['tests/app/**/*.test.ts'], maxWorkers: 3 } })
