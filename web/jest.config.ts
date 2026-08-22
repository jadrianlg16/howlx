import type { Config } from 'jest';

const config: Config = {
  preset: 'ts-jest',
  // Node by default; a component test opts into jsdom with an
  // `@jest-environment jsdom` docblock, so the pure tests keep the faster one.
  testEnvironment: 'node',
  transform: {
    // tsx as well as ts. React Testing Library and jsdom were both installed
    // and unreachable, which is why the two files in tests/unit-jest/auth
    // asserted that true is true and rendered nothing.
    '^.+\\.tsx?$': ['ts-jest', { tsconfig: { jsx: 'react-jsx' } }],
  },
  moduleFileExtensions: ['js', 'ts', 'tsx'], // Extensions Jest will recognize
  // The two tsconfig path aliases. Without these, anything under src/ that
  // imports the way the application imports is unreachable from a test, which
  // is why the suite only ever covered two files that avoid aliases entirely.
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '^howl/(.*)$': '<rootDir>/src/$1',
  },
  testMatch: ['**/unit-jest/**/*.test.ts', '**/unit-jest/**/*.test.tsx'],
};

export default config;
