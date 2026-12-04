import 'vite/types/customEvent.d.ts';

/**
 * The messages between the page and the dev server's scratch file
 * (`vite-scratch.ts`), which travel over Vite's HMR connection.
 */
declare module 'vite/types/customEvent.d.ts' {
  interface CustomEventMap {
    /** The page has opened, with what its scratch holds. */
    'pass:scratch-hello': { readonly source: string };
    /** The scratch compiled: its shader, and its errors as text for the file. */
    'pass:scratch-write': { readonly source: string; readonly errors: string };
    /** The file was changed outside PASS, and this is what it holds now. */
    'pass:scratch': { readonly source: string };
  }
}
