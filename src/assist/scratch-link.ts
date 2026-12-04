import type { ViteHotContext } from 'vite/types/hot.d.ts';
import type { ShaderError } from '../editor/shader-errors';

/** The page's end of the scratch's file, `.pass/scratch.frag` (see `vite-scratch.ts`). */
export interface ScratchLink {
  /** Write the scratch and what its compile said, after it compiles. */
  write(source: string, errors: readonly ShaderError[]): void;
}

/**
 * Link the scratch to its file through the dev server. The page starts by
 * sending what its scratch holds, and is sent the file whenever the file
 * holds something else: at once if it changed while PASS was closed, and
 * again each time something outside PASS changes it.
 */
export function linkScratchFile(
  hot: ViteHotContext,
  source: string,
  onFile: (source: string) => void,
): ScratchLink {
  /**
   * The text the page was last sent, until it next compiles. Its compile is
   * marked as received, so the server does not pass it back round as a new
   * change.
   */
  let sent: string | null = null;
  hot.on('pass:scratch', (message) => {
    sent = message.source;
    onFile(message.source);
  });
  hot.send('pass:scratch-hello', { source });
  return {
    write: (text, errors) => {
      const received = text === sent;
      sent = null;
      hot.send('pass:scratch-write', { source: text, errors: describeErrors(errors), received });
    },
  };
}

/**
 * The compile's outcome as plain text, one error a line, for whoever is
 * editing the file to read.
 */
function describeErrors(errors: readonly ShaderError[]): string {
  if (errors.length === 0) {
    return 'The scratch compiles.\n';
  }
  const count = errors.length === 1 ? '1 error' : `${errors.length} errors`;
  const lines = errors.map(({ line, message }) =>
    line === null ? message : `Line ${String(line)}: ${message}`,
  );
  return [`${count}. PASS keeps drawing the last version that compiled.`, ...lines, ''].join('\n');
}
