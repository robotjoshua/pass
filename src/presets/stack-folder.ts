import { isRecord } from './json-values';

/**
 * Saved stacks as a real folder on the user's disk, through the browser's
 * File System Access API (Chrome and Edge). The folder holds one folder for
 * each stack, named after it:
 *
 *   Glitch title/
 *     stack.pass.json   the stack and its inputs
 *     preview.webp      a still of the preview when it was saved
 *     media/a/…         copies of the pictures and models its inputs use
 *     media/fonts/…     copies of the font files its text is set in
 *
 * so a stack can be copied, sent or put under version control as it is. The
 * browser remembers the folder (in IndexedDB) but asks again, after a visit
 * ends, before PASS may use it.
 */

/** One saved stack, as the Open dialog lists it. */
export interface StackListing {
  readonly name: string;
  /** How many layers it has. */
  readonly layers: number;
  /** When it was last saved, in milliseconds since 1970. */
  readonly saved: number;
}

/** A saved stack opened for reading: its file, and the files its inputs keep beside it. */
export interface OpenedStack {
  readonly text: string;
  /** A file kept with the stack, by its path inside the stack's folder, or null if it is not there. */
  readonly file: (path: string) => Promise<File | null>;
}

/** What a save writes. */
export interface StackWrite {
  /** The stack file's text. */
  readonly text: string;
  /** A still of the preview, or null if none could be taken. */
  readonly preview: Blob | null;
  /** Files of the inputs to keep beside it, by their path in the stack's folder. */
  readonly files: ReadonlyMap<string, File>;
  /**
   * Paths the stack refers to but has not loaded, such as a picture that
   * was not found when it was opened. They are kept where they are, and
   * copied across when the stack is saved under a new name.
   */
  readonly keep: ReadonlySet<string>;
  /** The stack this one was opened as, when it is saved under a new name. */
  readonly from: string | null;
}

/** Whether PASS may use the folder now, may ask to, or has been refused. */
export type FolderAccess = 'granted' | 'prompt' | 'denied';

const STACK_FILE = 'stack.pass.json';
const PREVIEW_FILE = 'preview.webp';
const MEDIA_FOLDER = 'media';

/** The longest name a stack may have, well inside what any disk allows for a folder. */
const NAME_LIMIT = 80;

/** Characters no folder name may hold on Windows, and so on no disk PASS writes to. */
const FORBIDDEN = /[<>:"/\\|?*]/;

/** The first printable character: the ones before it are control codes, which no name may hold. */
const FIRST_PRINTABLE = 32;

/** Names Windows keeps for devices, which cannot be folders whatever follows the dot. */
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

const DATABASE = 'pass';
const HANDLES = 'handles';
const FOLDER_KEY = 'stacks-folder';

/** The methods Chrome and Edge give a handle to ask for access, which TypeScript's DOM types lack. */
interface PermissionMethods {
  queryPermission(descriptor: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(descriptor: { mode: 'readwrite' }): Promise<PermissionState>;
}

/** The folder picker, which TypeScript's DOM types lack too. */
interface DirectoryPicker {
  showDirectoryPicker(options: {
    id: string;
    mode: 'readwrite';
  }): Promise<FileSystemDirectoryHandle>;
}

function hasPermissionMethods(
  handle: FileSystemHandle,
): handle is FileSystemHandle & PermissionMethods {
  return 'queryPermission' in handle && 'requestPermission' in handle;
}

function hasDirectoryPicker(scope: object): scope is DirectoryPicker {
  return 'showDirectoryPicker' in scope;
}

function hasControlCode(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    if (text.charCodeAt(index) < FIRST_PRINTABLE) {
      return true;
    }
  }
  return false;
}

/**
 * Why a name cannot be given to a stack, or null if it can. `taken` holds
 * the names already in use; two names that differ only in capitals are the
 * same folder on Windows and macOS, so they count as one.
 */
export function stackNameProblem(name: string, taken: readonly string[]): string | null {
  if (name === '') {
    return 'Give the stack a name.';
  }
  if (name !== name.trim()) {
    return 'A name cannot start or end with a space.';
  }
  if (name.length > NAME_LIMIT) {
    return `A name can be at most ${String(NAME_LIMIT)} characters.`;
  }
  if (FORBIDDEN.test(name) || hasControlCode(name)) {
    return 'A name cannot hold any of < > : " / \\ | ? *';
  }
  if (name.endsWith('.') || RESERVED.test(name)) {
    return 'That name cannot be a folder on Windows.';
  }
  const lower = name.toLowerCase();
  return taken.some((each) => each.toLowerCase() === lower)
    ? 'A stack with that name already exists.'
    : null;
}

/** The first of "Name copy", "Name copy 2", … that is free. */
export function copyName(name: string, taken: readonly string[]): string {
  const lower = new Set(taken.map((each) => each.toLowerCase()));
  const base = `${name.slice(0, NAME_LIMIT - 8)} copy`;
  for (let count = 1; ; count += 1) {
    const candidate = count === 1 ? base : `${base} ${String(count)}`;
    if (!lower.has(candidate.toLowerCase())) {
      return candidate;
    }
  }
}

export class StackFolder {
  /**
   * The files of each stack PASS has read from or written to this folder
   * since it was opened, by their path. A save skips a file that is already
   * there, so pressing Save does not copy a large model again each time.
   */
  private readonly inPlace = new WeakMap<File, string>();

  private constructor(private readonly root: FileSystemDirectoryHandle) {}

  /** Whether this browser can keep stacks in a folder. */
  static isSupported(): boolean {
    return hasDirectoryPicker(window) && typeof indexedDB !== 'undefined';
  }

  /** The folder chosen on an earlier visit, or null if there is none. */
  static async remembered(): Promise<StackFolder | null> {
    try {
      const handle = await readHandle();
      return handle ? new StackFolder(handle) : null;
    } catch {
      return null;
    }
  }

  /**
   * Ask the user for a folder to keep stacks in, and remember it. Null if
   * they close the picker. It must be called from a click.
   */
  static async choose(): Promise<StackFolder | null> {
    if (!hasDirectoryPicker(window)) {
      return null;
    }
    try {
      const handle = await window.showDirectoryPicker({ id: 'pass-stacks', mode: 'readwrite' });
      await writeHandle(handle).catch(() => {
        // Without IndexedDB the folder works for this visit and is asked
        // for again on the next.
      });
      return new StackFolder(handle);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return null;
      }
      throw error;
    }
  }

  /** The folder's own name, for the menu. */
  get label(): string {
    return this.root.name;
  }

  /** Whether PASS may use the folder now, without asking. */
  async access(): Promise<FolderAccess> {
    if (!hasPermissionMethods(this.root)) {
      return 'granted';
    }
    return this.root.queryPermission({ mode: 'readwrite' });
  }

  /** Ask for access to the folder. It must be called from a click. */
  async requestAccess(): Promise<boolean> {
    if (!hasPermissionMethods(this.root)) {
      return true;
    }
    return (await this.root.requestPermission({ mode: 'readwrite' })) === 'granted';
  }

  /** Every stack in the folder, most recently saved first. */
  async list(): Promise<StackListing[]> {
    const listings: StackListing[] = [];
    for await (const entry of this.root.values()) {
      if (entry.kind !== 'directory') {
        continue;
      }
      const file = await fileIn(entry, STACK_FILE);
      if (file) {
        listings.push({
          name: entry.name,
          layers: countLayers(await file.text()),
          saved: file.lastModified,
        });
      }
    }
    return listings.sort((a, b) => b.saved - a.saved);
  }

  /** The names of the stacks in the folder. */
  async names(): Promise<string[]> {
    return (await this.list()).map((listing) => listing.name);
  }

  /** Open a saved stack, or null if it is not there. */
  async open(name: string): Promise<OpenedStack | null> {
    const folder = await this.stackFolder(name, false);
    const file = folder && (await fileIn(folder, STACK_FILE));
    if (!folder || !file) {
      return null;
    }
    return {
      text: await file.text(),
      file: async (path) => {
        const found = await fileAt(folder, path);
        if (!found) {
          return null;
        }
        // A file from disk can be read only while it is there unchanged. A
        // copy in memory keeps working when the stack is renamed, which
        // moves its files, or when the file is changed outside PASS.
        const copy = new File([await found.arrayBuffer()], found.name, {
          type: found.type,
          lastModified: found.lastModified,
        });
        this.inPlace.set(copy, `${name}/${path}`);
        return copy;
      },
    };
  }

  /** The still saved with a stack, or null if it has none. */
  async preview(name: string): Promise<Blob | null> {
    const folder = await this.stackFolder(name, false);
    return folder && fileIn(folder, PREVIEW_FILE);
  }

  /**
   * Save a stack under a name, making its folder if it is new. The stack
   * file is written last, so a save that fails part way leaves the last good
   * stack file in place. Files of the inputs that the stack no longer uses
   * are removed from its folder.
   */
  async save(name: string, write: StackWrite): Promise<void> {
    const folder = await this.stackFolder(name, true);
    if (!folder) {
      throw new Error(`The folder for ${name} could not be made.`);
    }
    for (const [path, file] of write.files) {
      if (this.inPlace.get(file) !== `${name}/${path}`) {
        await writeAt(folder, path, file);
        this.inPlace.set(file, `${name}/${path}`);
      }
    }
    const source =
      write.from !== null && write.from !== name ? await this.stackFolder(write.from, false) : null;
    if (source) {
      for (const path of write.keep) {
        const file = await fileAt(source, path);
        if (file) {
          await writeAt(folder, path, file);
        }
      }
    }
    const used = new Set([...write.files.keys(), ...write.keep]);
    await removeUnused(folder, MEDIA_FOLDER, used);
    if (write.preview) {
      await writeAt(folder, PREVIEW_FILE, write.preview);
    } else {
      await folder.removeEntry(PREVIEW_FILE).catch(() => {
        // There was no still to remove.
      });
    }
    await writeAt(folder, STACK_FILE, write.text);
  }

  /**
   * Give a stack a new name. A folder cannot be renamed through the browser,
   * so it is copied under the new name and the old one removed. A change of
   * capitals alone goes through a third name, because to Windows and macOS
   * the two names are one folder.
   */
  async rename(from: string, to: string): Promise<void> {
    if (from.toLowerCase() === to.toLowerCase()) {
      const between = `${to} (renaming)`;
      await this.copy(from, between);
      await this.remove(from);
      await this.copy(between, to);
      await this.remove(between);
      return;
    }
    await this.copy(from, to);
    await this.remove(from);
  }

  /** Copy a stack under a new name. */
  async copy(from: string, to: string): Promise<void> {
    const source = await this.stackFolder(from, false);
    const target = await this.stackFolder(to, true);
    if (!source || !target) {
      throw new Error(`${from} could not be copied.`);
    }
    await copyFolder(source, target);
  }

  /** Delete a stack's folder and everything in it. */
  async remove(name: string): Promise<void> {
    await this.root.removeEntry(name, { recursive: true });
  }

  private async stackFolder(
    name: string,
    create: boolean,
  ): Promise<FileSystemDirectoryHandle | null> {
    try {
      return await this.root.getDirectoryHandle(name, { create });
    } catch (error) {
      if (!create && error instanceof DOMException && error.name === 'NotFoundError') {
        return null;
      }
      throw error;
    }
  }
}

/** How many layers a stack file has, or 0 if it cannot be read. */
function countLayers(text: string): number {
  try {
    const data: unknown = JSON.parse(text);
    return isRecord(data) && Array.isArray(data.layers) ? data.layers.length : 0;
  } catch {
    return 0;
  }
}

/** A file directly inside a folder, or null if it is not there. */
async function fileIn(folder: FileSystemDirectoryHandle, name: string): Promise<File | null> {
  try {
    return await (await folder.getFileHandle(name)).getFile();
  } catch {
    return null;
  }
}

/** A file at a path inside a folder, such as `media/a/photo.jpg`, or null if it is not there. */
async function fileAt(folder: FileSystemDirectoryHandle, path: string): Promise<File | null> {
  const parts = path.split('/');
  const name = parts.pop() ?? '';
  let current = folder;
  try {
    for (const part of parts) {
      current = await current.getDirectoryHandle(part);
    }
  } catch {
    return null;
  }
  return fileIn(current, name);
}

/** Write a file at a path inside a folder, making the folders on the way. */
async function writeAt(
  folder: FileSystemDirectoryHandle,
  path: string,
  data: Blob | string,
): Promise<void> {
  const parts = path.split('/');
  const name = parts.pop() ?? '';
  let current = folder;
  for (const part of parts) {
    current = await current.getDirectoryHandle(part, { create: true });
  }
  // The browser writes to a copy and swaps it in on close, so a file is
  // never left half written.
  const writable = await (await current.getFileHandle(name, { create: true })).createWritable();
  await writable.write(data);
  await writable.close();
}

/**
 * Remove every file under a folder of the stack's that is not in `used`,
 * by its path from the stack's folder, and any folder that is left empty.
 */
async function removeUnused(
  stack: FileSystemDirectoryHandle,
  name: string,
  used: ReadonlySet<string>,
): Promise<void> {
  let folder: FileSystemDirectoryHandle;
  try {
    folder = await stack.getDirectoryHandle(name);
  } catch {
    return;
  }
  const visit = async (current: FileSystemDirectoryHandle, prefix: string): Promise<boolean> => {
    let empty = true;
    // The entries are listed first, because removing them while the
    // browser walks the folder can skip some.
    const entries: (FileSystemDirectoryHandle | FileSystemFileHandle)[] = [];
    for await (const entry of current.values()) {
      entries.push(entry);
    }
    for (const entry of entries) {
      const path = `${prefix}/${entry.name}`;
      if (entry.kind === 'directory') {
        if (await visit(entry, path)) {
          await current.removeEntry(entry.name, { recursive: true });
        } else {
          empty = false;
        }
      } else if (used.has(path)) {
        empty = false;
      } else {
        await current.removeEntry(entry.name);
      }
    }
    return empty;
  };
  if (await visit(folder, name)) {
    await stack.removeEntry(name, { recursive: true });
  }
}

async function copyFolder(
  source: FileSystemDirectoryHandle,
  target: FileSystemDirectoryHandle,
): Promise<void> {
  for await (const entry of source.values()) {
    if (entry.kind === 'directory') {
      await copyFolder(entry, await target.getDirectoryHandle(entry.name, { create: true }));
    } else {
      await writeAt(target, entry.name, await entry.getFile());
    }
  }
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.addEventListener('upgradeneeded', () => {
      request.result.createObjectStore(HANDLES);
    });
    request.addEventListener('success', () => {
      resolve(request.result);
    });
    request.addEventListener('error', () => {
      reject(request.error ?? new Error('The browser’s storage could not be opened.'));
    });
  });
}

async function readHandle(): Promise<FileSystemDirectoryHandle | null> {
  const database = await openDatabase();
  try {
    const value = await new Promise<unknown>((resolve, reject) => {
      const request = database.transaction(HANDLES).objectStore(HANDLES).get(FOLDER_KEY);
      request.addEventListener('success', () => {
        resolve(request.result);
      });
      request.addEventListener('error', () => {
        reject(request.error ?? new Error('The stacks folder could not be read back.'));
      });
    });
    return value instanceof FileSystemDirectoryHandle ? value : null;
  } finally {
    database.close();
  }
}

async function writeHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  const database = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(HANDLES, 'readwrite');
      transaction.objectStore(HANDLES).put(handle, FOLDER_KEY);
      transaction.addEventListener('complete', () => {
        resolve();
      });
      transaction.addEventListener('error', () => {
        reject(transaction.error ?? new Error('The stacks folder could not be remembered.'));
      });
    });
  } finally {
    database.close();
  }
}
