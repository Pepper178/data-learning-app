import js from '@eslint/js'
import prettier from 'eslint-config-prettier'
import jsxA11y from 'eslint-plugin-jsx-a11y'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/dist-*/**',
      'web/e2e/.final-content/**',
      '**/coverage/**',
      '**/node_modules/**',
      'api/**',
      'docs/**',
      'tasks/**',
    ],
  },
  js.configs.recommended,
  tseslint.configs.strict,
  {
    files: ['web/**/*.{ts,tsx}', 'web/public/**/*.js'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-refresh': reactRefresh },
    extends: [reactHooks.configs.flat['recommended-latest'], jsxA11y.flatConfigs.strict],
    rules: {
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'react/no-danger': 'off',
      'no-restricted-syntax': [
        'error',
        {
          selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
          message: 'Render text as text. Use the sanitizing Markdown component instead.',
        },
      ],
    },
  },
  {
    files: ['scripts/**/*.ts', '*.config.{js,ts}', 'web/*.config.ts'],
    languageOptions: { globals: globals.node },
  },
  prettier,
)
