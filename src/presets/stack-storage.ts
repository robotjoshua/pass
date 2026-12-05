import { downloadBlob } from '../export/download';
import type { StackDocument } from '../stack/layer';
import { isRecord } from './json-values';
import type { SavedInputs } from './saved-inputs';
import type { SavedStack } from './stack-file';
import { parseStack, serializeStack } from './stack-file';

const STORAGE_KEY = 'pass.stack';
const SESSION_KEY = 'pass.stack-session';

/** What a stack file's name ends in, so it is told apart from other JSON. */
export const STACK_FILE_SUFFIX = '.pass.json';

/** The kinds of file offered when opening a stack. */
export const STACK_FILE_TYPES = '.json,application/json';

/**
 * Which saved stack the working copy is, so a reload carries on with the
 * same one: its name, or null for a stack never saved, whether that name is
 * a stack in the stacks folder or only a file's, and whether it had been
 * changed since it was last saved or opened.
 */
export interface StackSession {
  readonly name: string | null;
  readonly inFolder: boolean;
  readonly edited: boolean;
}

/**
 * Keep the stack being worked on in the browser, with its inputs and which
 * saved stack it is, so a reload continues where it left off.
 */
export function rememberStack(
  stack: StackDocument,
  inputs: SavedInputs,
  session: StackSession,
): void {
  try {
    localStorage.setItem(STORAGE_KEY, serializeStack(stack, inputs));
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Storage can be full or blocked. The stack still works for this visit;
    // it just will not be there after a reload.
  }
}

/** The stack from the last visit, or null if there is none that can be read. */
export function recallStack(): SavedStack | null {
  try {
    const text = localStorage.getItem(STORAGE_KEY);
    return text === null ? null : parseStack(text);
  } catch {
    return null;
  }
}

/** Which saved stack the last visit was working on. */
export function recallSession(): StackSession {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null');
    if (isRecord(saved)) {
      const name = typeof saved.name === 'string' && saved.name !== '' ? saved.name : null;
      return {
        name,
        inFolder: name !== null && saved.inFolder === true,
        edited: saved.edited === true,
      };
    }
  } catch {
    // Unreadable storage is the same as none.
  }
  return { name: null, inFolder: false, edited: false };
}

/**
 * Save a stack as one JSON file through the browser's download. A file
 * cannot carry the inputs' own files, so pictures and models are kept by
 * name only and asked for again when it is opened.
 */
export function downloadStack(stack: StackDocument, inputs: SavedInputs, name: string): void {
  downloadBlob(
    new Blob([serializeStack(stack, inputs)], { type: 'application/json' }),
    `${name}${STACK_FILE_SUFFIX}`,
  );
}

/** Read a stack from a file the user chose or dropped, or null if it is not one. */
export async function readStackFile(file: File): Promise<SavedStack | null> {
  return parseStack(await file.text());
}

/** The name of a stack read from a file: the file's name without its ending. */
export function stackNameOfFile(file: File): string {
  const lower = file.name.toLowerCase();
  const ending = [STACK_FILE_SUFFIX, '.json'].find((each) => lower.endsWith(each)) ?? '';
  return file.name.slice(0, file.name.length - ending.length) || 'Untitled stack';
}

/** Whether a file looks like a saved stack rather than a picture or a video. */
export function isStackFile(file: File): boolean {
  return file.type === 'application/json' || file.name.toLowerCase().endsWith('.json');
}
