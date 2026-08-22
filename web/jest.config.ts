import type { Config } from 'jest';

const config: Config = {
  preset: 'ts-jest',
  testEnvironment: 'node', // Use 'jsdom' if testing code that runs in the browser
  transform: {
    '^.+\\.ts$': 'ts-jest', // Handles TypeScript files
  },
  moduleFileExtensions: ['js', 'ts', 'tsx'], // Extensions Jest will recognize
  // The two tsconfig path aliases. Without these, anything under src/ that
  // imports the way the application imports is unreachable from a test, which
  // is why the suite only ever covered two files that avoid aliases entirely.
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '^howl/(.*)$': '<rootDir>/src/$1',
  },
  testMatch: ['**/unit-jest/**/*.test.ts'], // Pattern to find test files (adjust as necessary)
};

export default config;
