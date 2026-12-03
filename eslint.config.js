import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'eslint.config.js'] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      'no-console': 'error',
      eqeqeq: ['error', 'always'],
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
    },
  },
  {
    // The export templates are plain browser JavaScript. Exporters inline
    // them into the files PASS exports, so they are linted as what they are:
    // scripts with no types, and placeholders where the stack goes.
    files: ['src/export/runtime-*.js'],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: {
      ...tseslint.configs.disableTypeChecked.languageOptions,
      globals: {
        ...Object.fromEntries(
          [
            'AbortController',
            'HTMLElement',
            'HTMLVideoElement',
            'Image',
            'cancelAnimationFrame',
            'customElements',
            'document',
            'requestAnimationFrame',
            'window',
            // Filled in by the exporter.
            '__PASS_CONTROLS__',
            '__PASS_MEDIA__',
            '__PASS_STACK__',
            // Defined in runtime-player.js, which is inlined beside its users.
            'createPassPlayer',
          ].map((name) => [name, 'readonly']),
        ),
      },
    },
    rules: {
      ...tseslint.configs.disableTypeChecked.rules,
      '@typescript-eslint/no-unused-vars': [
        'error',
        { varsIgnorePattern: '^createPassPlayer$', argsIgnorePattern: '^_' },
      ],
      'no-redeclare': ['error', { builtinGlobals: false }],
    },
  },
  prettier,
);
