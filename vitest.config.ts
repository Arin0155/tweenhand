import { defineConfig } from 'vitest/config'
const SPEED = 'tests/**/*.speed.test.ts'
export default defineConfig({ test: {
  globals: true, globalSetup: './tests/helpers/temp.ts', testTimeout: 60_000,
  projects: [
    { extends: true, test: { name: 'all', include: ['tests/**/*.test.ts'], exclude: ['tests/app/**', SPEED], sequence: { groupOrder: 0 } } },
    // Alone, after the others: beside them it would measure what else the computer does.
    { extends: true, test: { name: 'speed', include: [SPEED], sequence: { groupOrder: 1 } } },
  ],
} })
