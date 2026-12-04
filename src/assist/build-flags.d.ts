/**
 * Set by `vite.config.ts`: true only under the dev server with an Anthropic
 * key in `.env.local`. Everything Claude does in PASS sits behind it, so a
 * build carries none of it.
 */
declare const __PASS_ASSIST__: boolean;

/**
 * The secret path on the dev server that passes Claude requests on to the
 * API with the key added, or an empty string when `__PASS_ASSIST__` is false.
 */
declare const __PASS_ASSIST_PATH__: string;

/**
 * The secret path on the dev server that saves an effect into the library
 * (see `vite-library.ts`), or an empty string when `__PASS_ASSIST__` is false.
 */
declare const __PASS_LIBRARY_PATH__: string;
