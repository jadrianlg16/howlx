import type { Config } from "jest";

const config: Config = {
  preset: "ts-jest",
  // Node by default; a component test opts into jsdom with an
  // `@jest-environment jsdom` docblock, so the pure tests keep the faster one.
  testEnvironment: "node",
  transform: {
    // tsx as well as ts, so component tests can render with React Testing
    // Library.
    "^.+\\.tsx?$": ["ts-jest", { tsconfig: { jsx: "react-jsx" } }],
  },
  moduleFileExtensions: ["js", "ts", "tsx"],
  // The two tsconfig path aliases, so a test can import any module under src/
  // the way the application does.
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/src/$1",
    "^howl/(.*)$": "<rootDir>/src/$1",
  },
  testMatch: ["**/unit-jest/**/*.test.ts", "**/unit-jest/**/*.test.tsx"],
};

export default config;
