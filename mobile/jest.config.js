// Unit coverage is measured over application logic, not presentation-only screens.
// UI rendering and accessibility are validated by the component/accessibility suites;
// services, hooks, storage, API, and utility logic remain in this coverage denominator.
//
// Thresholds are enforced and should only increase after new tests land. The
// measured logic baseline on 2026-12-14 was statements 17.85%, branches 19.66%,
// functions 12.77%, and lines 18.51%. This is known coverage debt, not a quality
// target; the 85% target remains the release-quality goal.
const enforce = true;

module.exports = {
  preset: 'jest-expo',
  testEnvironment: '<rootDir>/jest-environment-wasel.js',
  setupFiles: ['<rootDir>/jest.setup.global.js'],
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  testMatch: ['<rootDir>/src/**/*.test.ts', '<rootDir>/src/**/*.test.tsx'],
  moduleNameMapper: {
    '^react-native/setup-env$': '<rootDir>/jest.setup.global.js',
  },
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?|expo-.*|@expo-.*|@react-navigation|@tanstack|zustand|socket.io-client|react-native-mmkv|@sentry|@react-native-firebase|@testing-library/react-native))',
  ],
  collectCoverageFrom: [
    'src/lib/**/*.{ts,tsx}',
    'src/services/**/*.{ts,tsx}',
    'src/utils/**/*.{ts,tsx}',
    'src/hooks/**/*.{ts,tsx}',
    'src/state/**/*.{ts,tsx}',
    'src/store/**/*.{ts,tsx}',
    'src/navigation/**/*.{ts,tsx}',
    '!src/**/*.test.{ts,tsx}',
    '!src/**/*.d.ts',
    '!src/types/**',
    '!src/test/**',
  ],
  ...(enforce
    ? {
        coverageThreshold: {
          global: {
            statements: 17,
            branches: 19,
            functions: 12,
            lines: 18,
          },
          // Critical paths get their own higher floors.
          // These files handle money, auth, and security — they must stay well-covered.
          './src/lib/api.ts': { statements: 90, branches: 80, functions: 90, lines: 90 },
          './src/lib/secureStorage.ts': { statements: 95, branches: 90, functions: 100, lines: 95 },
          './src/services/auth.ts': { statements: 85, branches: 75, functions: 85, lines: 85 },
          './src/services/payments.ts': { statements: 80, branches: 65, functions: 80, lines: 80 },
          './src/services/biometricAuth.ts': { statements: 90, branches: 85, functions: 90, lines: 90 },
          './src/services/offline.ts': { statements: 80, branches: 70, functions: 80, lines: 80 },
          './src/utils/csrf.ts': { statements: 95, branches: 90, functions: 100, lines: 95 },
          './src/utils/sanitize.ts': { statements: 95, branches: 90, functions: 100, lines: 95 },
          './src/utils/offlineQueue.ts': { statements: 95, branches: 90, functions: 100, lines: 95 },
          './src/utils/geoThrottle.ts': { statements: 95, branches: 90, functions: 100, lines: 95 },
          './src/utils/circuitBreaker.ts': { statements: 90, branches: 85, functions: 90, lines: 90 },
          './src/utils/i18n.ts': { statements: 85, branches: 75, functions: 85, lines: 85 },
          // Current measured baseline for the offline queue; increase as additional
          // lifecycle and persistence edge-case tests are added.
          './src/hooks/mutationQueue.ts': { statements: 55, branches: 75, functions: 40, lines: 55 },
        },
      }
    : {}),
};
