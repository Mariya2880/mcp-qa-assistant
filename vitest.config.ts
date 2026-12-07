import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // The entry point only wires stdin/stdout; its logic (CLI, server) is tested directly.
      exclude: ['src/index.ts'],
      reporter: ['text-summary', 'json-summary', 'html'],
      // A few points below the current level: a real drop fails CI, normal changes don't.
      thresholds: { statements: 90, branches: 80, functions: 90, lines: 90 },
    },
  },
});
