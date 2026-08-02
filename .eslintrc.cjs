module.exports = {
  root: true,
  parser: '@typescript-eslint/parser',
  plugins: ['@typescript-eslint'],
  extends: [
    'eslint:recommended',
    'plugin:@typescript-eslint/recommended',
  ],
  env: {
    node: true,
    es2022: true,
  },
  parserOptions: {
    ecmaVersion: 2022,
    sourceType: 'module',
  },
  rules: {
    '@typescript-eslint/no-explicit-any': 'off',
    '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    // Legacy codebase contains dynamic requires and regexes that pre-date this config;
    // disable until a dedicated cleanup PR addresses them.
    '@typescript-eslint/no-var-requires': 'off',
    'no-useless-escape': 'off',
    'no-control-regex': 'off',
    'no-empty': 'off',
    'prefer-const': 'off',
  },
};
