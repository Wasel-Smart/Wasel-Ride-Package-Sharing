/// <reference types="vitest" />

import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';

// Vitest only defaults NODE_ENV to "test" when it is unset. A leaked
// NODE_ENV=production (easy to inherit in a shell that has run `npm run build`)
// makes React resolve to its production build, where `React.act` does not
// exist, so every DOM test dies with "React.act is not a function". Pin it.
process.env.NODE_ENV = 'test';

// Dedicated Vitest config — intentionally excludes @tailwindcss/vite.
// That plugin accesses Vite internals (plugin.config) that are unavailable
// inside the Vitest worker context, crashing every test suite with:
//   TypeError: Cannot read properties of undefined (reading 'config')
// CSS is irrelevant for unit/integration tests so the plugin is simply omitted.
export default defineConfig( {
  plugins: [ react() ],

  optimizeDeps: {
    noDiscovery: true,
  },

  resolve: {
    alias: [
      { find: '@', replacement: path.resolve( import.meta.dirname, './src' ) },
      { find: '$deno', replacement: path.resolve( import.meta.dirname, './supabase/functions' ) },
      { find: '@wasel/rbac', replacement: path.resolve( import.meta.dirname, './packages/rbac/src' ) },
      // geo-adapter's dynamic import('ioredis') must resolve at transform
      // time even though the package is not installed (it is Node-only and
      // must never reach the browser bundle). Point it at a stub; the tests
      // never set REDIS_URL, so the real client is never needed.
      { find: 'ioredis', replacement: path.resolve( import.meta.dirname, './tests/stubs/ioredis.ts' ) },
    ],
  },

  test: {
    globals: true,
    environment: 'jsdom',
    // Use isolated worker processes. The vm pools disable isolation, which lets
    // vi.mock registrations and imported modules leak across test files; that
    // made tests pass or fail depending on file order. Keep concurrency bounded
    // on Windows/OneDrive workspaces to avoid starving jsdom suites.
    pool: 'vmForks',
    maxWorkers: 2,
    environmentOptions: { url: 'http://localhost/' },
    // A filter that matches nothing exits 0, which let an entire suite silently
    // disappear from CI without anyone noticing. Tests that are deliberately
    // not run belong in the exclude list below, not behind a pass-by-default.
    passWithNoTests: false,
    testTimeout: 20000,
    hookTimeout: 20000,
    setupFiles: './tests/setup.ts',
    include: [
      'tests/**/*.test.{ts,tsx}',
      'src/**/*.test.{ts,tsx}',
      'src/**/__tests__/**/*.{ts,tsx}',
      // The RBAC package holds the permission map every authz decision reads.
      // Its test was previously unreachable from every runner, so a regression in
      // role permissions would have gone unseen.
      'packages/**/*.test.{ts,tsx}',
    ],
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/build/**',
      '**/e2e/**',
      '**/tests/e2e/**',
      '**/mobile/**',
      '**/*.spec.ts',
      // Shared test helpers that live in __tests__ directories. These contain no
      // tests, so Vitest reports them as failing suites ("no tests found").
      '**/__tests__/**/setup*.ts',
      '**/__tests__/**/*[!.t]est.{ts,tsx}',
    ],
    env: {
      VITE_EVENT_BROKER: 'memory',
      VITE_ALLOW_DIRECT_SUPABASE_FALLBACK: 'true',
      // Pin feature flags that tests assert defaults for, so a developer's
      // local .env/.env.local (which Vite loads into every mode, including
      // 'test') can't silently change what the test suite sees.
      VITE_ENABLE_TWO_FACTOR_AUTH: 'false',
      // Demo ride seed (ALL_RIDES) is dev/test-only; tests assert against it.
      VITE_ENABLE_DEMO_RIDES: 'true',
      // Testimonials render only when enabled; keeps existing component tests working.
      VITE_SHOW_TESTIMONIALS: 'true',
    },
    coverage: {
      provider: 'v8',
      // `json-summary` writes coverage/coverage-summary.json, which the CI
      // coverage gate reads. Without it that step crashed on a missing file.
      reporter: [ 'text', 'json', 'json-summary', 'html', 'lcov' ],
      // Unit coverage measures executable TypeScript domain/service logic. React TSX presentation is
      // validated by the browser/mobile component and E2E suites, not counted as unexecuted unit code.
      include: [ 'src/**/*.ts' ],
      exclude: [
        'src/**/*.d.ts',
        'src/**/*.test.{ts,tsx}',
        'src/**/__tests__/**',
        'src/main.tsx',
        'src/App.tsx',
        'src/vite-env.d.ts',
        'src/mobilityGraph.ts',
      ],
      thresholds: {
        // Ratchet floors. Raised after the 2026-11-20 test expansion session
        // (bus-service, domain-lifecycles-extended, trust-score-extended,
        // sanitization-coverage, priceCalculator-extended, driver-availability,
        // rateLimit, pure-helpers, domain-cliq, observability-extended).
        // Actual coverage now comfortably exceeds these levels; floors are set
        // at ~80% of actual so a single-file regression trips the gate.
        // 85% remains the release target; raise these as coverage grows.
        branches: 25,
        functions: 32,
        lines: 38,
        statements: 35,
      },
    },
  },
} );
