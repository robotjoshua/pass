import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'player/dist', 'site', 'eslint.config.js'] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  ...tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        // The app, the Node-side config files, the PASS Player package and
        // the gallery have a tsconfig each, so each file is checked against the one
        // that includes it.
        project: [
          './tsconfig.json',
          './tsconfig.node.json',
          './player/tsconfig.json',
          './gallery/tsconfig.json',
          './scripts/tsconfig.json',
        ],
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
            'AudioContext',
            'HTMLElement',
            'HTMLMediaElement',
            'HTMLVideoElement',
            'Image',
            'MediaStream',
            'cancelAnimationFrame',
            'customElements',
            'document',
            'requestAnimationFrame',
            'window',
            // Filled in by the exporter.
            '__PASS_CONTROLS__',
            '__PASS_MEDIA__',
            '__PASS_SHOTS__',
            '__PASS_STACK__',
            // Defined in runtime-audio.js, runtime-player.js,
            // runtime-timeline.js and runtime-values.js, which are inlined
            // beside their users.
            'createPassAudio',
            'createPassPlayer',
            'createPassTimeline',
            'parseValue',
          ].map((name) => [name, 'readonly']),
        ),
      },
    },
    rules: {
      ...tseslint.configs.disableTypeChecked.rules,
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          varsIgnorePattern: '^(createPass(Audio|Player|Timeline)|parseValue)$',
          argsIgnorePattern: '^_',
        },
      ],
      'no-redeclare': ['error', { builtinGlobals: false }],
    },
  },
  {
    // The service worker is plain JavaScript too: the build fills in its
    // placeholders and serves it as it is, in the worker's own scope.
    files: ['src/service-worker.js'],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: {
      ...tseslint.configs.disableTypeChecked.languageOptions,
      globals: Object.fromEntries(
        [
          'Promise',
          'Request',
          'URL',
          'caches',
          'fetch',
          'self',
          // Filled in by the build.
          '__PASS_FILES__',
          '__PASS_VERSION__',
        ].map((name) => [name, 'readonly']),
      ),
    },
  },
  {
    // The validation suite's runner is a Node script with no types. It
    // writes its report to the terminal through `process.stdout`.
    files: ['scripts/*.mjs'],
    ...tseslint.configs.disableTypeChecked,
    languageOptions: {
      ...tseslint.configs.disableTypeChecked.languageOptions,
      globals: Object.fromEntries(
        ['Buffer', 'WebSocket', 'console', 'fetch', 'process', 'setTimeout'].map((name) => [
          name,
          'readonly',
        ]),
      ),
    },
  },
  prettier,
);
