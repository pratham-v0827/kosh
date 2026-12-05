import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Server code against the Firestore emulator (no network: market data is mocked). Run from the
// repo root with `pnpm test:rules`, which wraps vitest in `firebase emulators:exec`.
export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      'server-only': fileURLToPath(new URL('./test/stubs/server-only.ts', import.meta.url)),
    },
  },
  test: {
    include: ['test-emulator/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30_000,
    hookTimeout: 30_000,
    fileParallelism: false,
    env: {
      FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080',
      NEXT_PUBLIC_FIREBASE_PROJECT_ID: 'demo-kosh',
      KOSH_MOCK_PRICES: 'true',
    },
  },
});
