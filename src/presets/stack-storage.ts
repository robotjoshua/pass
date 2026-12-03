import type { Layer, LayerData } from '../stack/layer';
import { parseStack, serializeStack } from './stack-file';

const STORAGE_KEY = 'pass.stack';

/** The name suggested when a stack is saved to a file. */
const FILE_NAME = 'stack.pass.json';

/** The kinds of file offered when opening a stack. */
export const STACK_FILE_TYPES = '.json,application/json';

/** Keep the current stack in the browser, so a reload continues where it left off. */
export function rememberStack(layers: readonly Layer[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, serializeStack(layers));
  } catch {
    // Storage can be full or blocked. The stack still works for this visit;
    // it just will not be there after a reload.
  }
}

/** The stack from the last visit, or null if there is none that can be read. */
export function recallStack(): LayerData[] | null {
  try {
    const text = localStorage.getItem(STORAGE_KEY);
    return text === null ? null : parseStack(text);
  } catch {
    return null;
  }
}

/** Save a stack as a JSON file through the browser's download. */
export function downloadStack(layers: readonly Layer[]): void {
  const url = URL.createObjectURL(new Blob([serializeStack(layers)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = FILE_NAME;
  link.click();
  URL.revokeObjectURL(url);
}

/** Read a stack from a file the user chose or dropped, or null if it is not one. */
export async function readStackFile(file: File): Promise<LayerData[] | null> {
  return parseStack(await file.text());
}

/** Whether a file looks like a saved stack rather than a picture or a video. */
export function isStackFile(file: File): boolean {
  return file.type === 'application/json' || file.name.toLowerCase().endsWith('.json');
}
