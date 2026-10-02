import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({
  baseDirectory: dirname(fileURLToPath(import.meta.url)),
});

/**
 * ESLint flat config, run with the ESLint CLI (`npm run lint`).
 *
 * eslint-config-next 15 still ships eslintrc-style configs, so they are loaded
 * through FlatCompat.
 */
const config = [
  {
    // This file is linted too: `next build` decides whether the Next.js
    // plugin is configured by resolving the config for this very file, and
    // warns that it is missing when the file is ignored.
    ignores: [".next/**", "node_modules/**", "next-env.d.ts"],
  },
  ...compat.config({
    parser: "@typescript-eslint/parser",
    parserOptions: {
      // Type information for the rules below that need it
      // (no-misused-promises).
      project: "./tsconfig.json",
    },
    plugins: ["@typescript-eslint"],
    extends: [
      "next/core-web-vitals",
      "plugin:@typescript-eslint/recommended",
      "plugin:@typescript-eslint/stylistic",
    ],
    rules: {
      // Both spellings are used across the codebase; neither is a defect.
      "@typescript-eslint/array-type": "off",
      "@typescript-eslint/consistent-type-definitions": "off",
      "@typescript-eslint/consistent-type-imports": [
        "warn",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/require-await": "off",
      "@typescript-eslint/no-misused-promises": [
        "error",
        // An async onClick is fine: React ignores the returned promise.
        { checksVoidReturn: { attributes: false } },
      ],
    },
    settings: {
      "import/resolver": {
        typescript: { project: "./tsconfig.json" },
      },
    },
  }),
  {
    // tsconfig.json does not include .mjs files, so this one is linted
    // without type information, and the one rule here that needs it is off.
    files: ["eslint.config.mjs"],
    languageOptions: { parserOptions: { project: null } },
    rules: { "@typescript-eslint/no-misused-promises": "off" },
  },
];

export default config;
