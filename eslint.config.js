import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['vendor/**', 'art/**', '_site/**', 'playwright-report/**', 'test-results/**'] },
  js.configs.recommended,
  {
    rules: {
      eqeqeq: 'error',
      'no-var': 'error',
      'prefer-const': 'error',
      'no-shadow': 'error',
      'no-param-reassign': 'error',
      complexity: ['warn', 20],
    },
  },
  // The math must stay free of the browser, so only the page itself gets browser globals.
  {
    files: ['src/main.js', 'src/ui/**', 'src/island/**'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['tests/**', 'scripts/**', 'playwright.config.js'],
    languageOptions: { globals: globals.node },
  },
  // Browser tests run in Node, but hand small functions to the page.
  { files: ['e2e/**'], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
];
