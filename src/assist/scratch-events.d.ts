import 'vite/types/customEvent.d.ts';

/**
 * The messages between the page and the dev server's scratch file
 * (`vite-scratch.ts`), which travel over Vite's HMR connection.
 */
declare module 'vite/types/customEvent.d.ts' {
  interface CustomEventMap {
    /** The page has opened, with what its scratch holds. */
    'pass:scratch-hello': { readonly source: string };
    /**
     * The scratch compiled: its shader, its errors as text for the file, and
     * whether the shader is the text the page was last sent rather than its
     * own change.
     */
    'pass:scratch-write': {
      readonly source: string;
      readonly errors: string;
      readonly received: boolean;
    };
    /** The scratch was changed in the file or in another PASS window, and this is what it holds now. */
    'pass:scratch': { readonly source: string };
  }
}
