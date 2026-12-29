import { defineConfig } from 'vitest/config'
export default defineConfig({ test: { include: ['server/test/**/*.test.ts', 'sdk/test/**/*.test.ts', 'demo/**/*.test.ts'], testTimeout: 30_000, hookTimeout: 60_000 } })
