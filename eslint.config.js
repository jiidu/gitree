import js from '@eslint/js';
import globals from 'globals';

/* only rules that find mistakes: the layout is Prettier's */
export default [
  { ignores: ['dist/'] },
  js.configs.recommended,
  { files: ['src/**'], languageOptions: { globals: globals.browser } },
  /* the browser tests also have functions that run in the page */
  {
    files: ['tests/**', 'scripts/**', '*.config.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
];
