const js = require("@eslint/js");
const globals = require("globals");

module.exports = [
  { ignores: ["coverage/", "playwright-report/", "test-results/"] },
  js.configs.recommended,
  {
    files: ["extension/**/*.js"],
    languageOptions: {
      sourceType: "script",
      globals: { ...globals.browser, ...globals.webextensions }
    }
  },
  {
    // Google Apps Script
    files: ["gas/**/*.gs"],
    languageOptions: {
      sourceType: "script",
      globals: {
        CalendarApp: "readonly",
        ContentService: "readonly",
        SpreadsheetApp: "readonly"
      }
    },
    rules: {
      // doPost は Webhook、resetSync はエディタから呼ばれるので未使用扱いにしない
      "no-unused-vars": ["error", { varsIgnorePattern: "^(doPost|resetSync)$" }]
    }
  },
  {
    files: ["tests/**/*.js", "*.config.js"],
    languageOptions: { sourceType: "commonjs", globals: { ...globals.node, ...globals.browser } }
  }
];
