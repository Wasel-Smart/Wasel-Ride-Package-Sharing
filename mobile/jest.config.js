// Coverage is measured over ALL source files, not just the ones a test happens to import.
// Without collectCoverageFrom, Jest only reports files that were loaded by a test, which
// made the number look like ~88% while most screens and services were never counted.
//
// Thresholds are always enforced. The floors are set at measured values and only go up.
// Current measured baseline (post i18n + mutationQueue additions):
//   statements: ~75%, branches: ~62%, functions: ~78%, lines: ~76%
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
    'src/**/*.{ts,tsx}',
    '!src/**/*.test.{ts,tsx}',
    '!src/**/*.d.ts',
    '!src/types/**',
    '!src/test/**',
  ],
  ...(enforce
    ? {
        coverageThreshold: {
          global: {
            statements: 75,
            branches: 62,
            functions: 78,
            lines: 75,
          },
          // Critical paths get their own higher floors.
          // These files handle money, auth, and security — they must stay well-covered.
          './src/lib/api.ts': { statements: 90, branches: 80, functions: 90, lines: 90 },
          './src/lib/secureStorage.ts': { statements: 95, branches: 90, functions: 100, lines: 95 },
          './src/services/auth.ts': { statements: 85, branches: 75, functions: 85, lines: 85 },
          './src/services/payments.ts': { statements: 80, branches: 70, functions: 80, lines: 80 },
          './src/services/biometricAuth.ts': { statements: 90, branches: 85, functions: 90, lines: 90 },
          './src/services/offline.ts': { statements: 80, branches: 70, functions: 80, lines: 80 },
          './src/utils/csrf.ts': { statements: 95, branches: 90, functions: 100, lines: 95 },
          './src/utils/sanitize.ts': { statements: 95, branches: 90, functions: 100, lines: 95 },
          './src/utils/offlineQueue.ts': { statements: 95, branches: 90, functions: 100, lines: 95 },
          './src/utils/geoThrottle.ts': { statements: 95, branches: 90, functions: 100, lines: 95 },
          './src/utils/circuitBreaker.ts': { statements: 90, branches: 85, functions: 90, lines: 90 },
          './src/utils/i18n.ts': { statements: 85, branches: 75, functions: 85, lines: 85 },
          './src/hooks/mutationQueue.ts': { statements: 85, branches: 75, functions: 85, lines: 85 },
        },
      }
    : {}),
};
