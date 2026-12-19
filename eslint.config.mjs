import js from "@eslint/js";
import tseslint from "typescript-eslint";
import prettier from "eslint-config-prettier";
import globals from "globals";

export default tseslint.config(
  {
    ignores: [
      "node_modules/**",
      ".local/**",
      "coverage/**",
      "playwright-report/**",
      "test-results/**",
      "extensions/firefox/vendor/**",
      "**/*.min.js",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // TypeScript already resolves identifiers; no-undef only produces false
    // positives for DOM and Node globals in TS files.
    files: ["**/*.ts"],
    rules: {
      "no-undef": "off",
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
      ],
    },
  },
  {
    files: ["scripts/**/*.mjs", "*.mjs", "*.ts"],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    // Extension scripts run in the browser with the WebExtension APIs on top.
    // They also share globals through the manifest load order and dual-export
    // (`module.exports`) so the Node unit tests can import them directly.
    files: ["extensions/firefox/*.js"],
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.webextensions,
        browser: "readonly",
        chrome: "readonly",
        module: "writable",
        require: "readonly",
        FireDrillBackgroundUtils: "readonly",
        FireDrillGatewayBridge: "readonly",
        FireDrillWebMcpLint: "readonly",
        FireDrillWebMcpConformance: "readonly",
      },
    },
    rules: {
      "@typescript-eslint/no-require-imports": "off",
      "@typescript-eslint/no-unused-expressions": "off",
    },
  },
  prettier,
);
