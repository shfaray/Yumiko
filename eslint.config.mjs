import js from '@eslint/js'
import tseslint from 'typescript-eslint'

const FORBID_ELECTRON = {
  group: ['electron'],
  message: 'Этот слой не импортирует electron: main владеет процессами, остальные — только контрактом.'
}

const FORBID_NODE = {
  group: ['node:*'],
  message: 'Этот слой не трогает Node API: I/O приходит аргументом из main.'
}

const FORBID_SIBLING_LAYERS = {
  group: ['**/main/**', '**/preload/**', '**/renderer/**'],
  message: 'Импорт соседнего слоя запрещён: слои общаются через src/shared.'
}

export default tseslint.config(
  { ignores: ['out/**', 'dist/**', 'node_modules/**', 'prototype/**', 'research/**', 'drizzle/**', 'playwright-report/**', 'test-results/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['e2e/launch.cjs'],
    languageOptions: { globals: { require: 'readonly', process: 'readonly', __dirname: 'readonly', URL: 'readonly', Response: 'readonly' } },
    rules: { '@typescript-eslint/no-require-imports': 'off' }
  },
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }]
    }
  },
  {
    files: ['src/core/**/*.ts', 'src/shared/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [FORBID_ELECTRON, FORBID_NODE, FORBID_SIBLING_LAYERS] }]
    }
  },
  {
    files: ['src/core/**/*.test.ts'],
    rules: {
      // Тесту чистоты нужен fs, чтобы прочитать исходники core.
      'no-restricted-imports': 'off'
    }
  },
  {
    files: ['src/renderer/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            FORBID_ELECTRON,
            FORBID_NODE,
            {
              group: ['**/main/**', '**/preload/**'],
              message: 'Рендерер видит только контракт из src/shared.'
            }
          ]
        }
      ]
    }
  },
  {
    files: ['src/preload/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            FORBID_NODE,
            {
              group: ['**/main/**', '**/renderer/**'],
              message: 'Preload — только мост между main и renderer.'
            }
          ]
        }
      ]
    }
  },
  {
    files: ['src/main/**/*.ts', '*.config.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/renderer/**', '**/preload/**'],
              message: 'Main не импортирует UI и preload.'
            }
          ]
        }
      ]
    }
  }
)
