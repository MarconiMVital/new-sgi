import js from '@eslint/js'
import next from '@next/eslint-plugin-next'
import hooks from 'eslint-plugin-react-hooks'
import { defineConfig, globalIgnores } from 'eslint/config'
import ts from 'typescript-eslint'

export default defineConfig(
  globalIgnores([
    '.next/**',
    '.cursor/**',
    '.agents/**',
    '.codex/**',
    '.husky/**',
    'codex-sdd-skills/**',
    'coverage/**',
    'playwright-report/**',
    'test-results/**',
    'artifacts/**',
    'supabase/**',
    'next-env.d.ts',
  ]),
  js.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    extends: [ts.configs.recommended],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    files: ['app/**/*.{ts,tsx}', 'components/**/*.tsx'],
    extends: [next.configs['core-web-vitals'], hooks.configs.flat.recommended],
  },
)
