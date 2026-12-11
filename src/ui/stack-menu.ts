import type { SavedInputs } from '../presets/saved-inputs';
import { STARTING_INPUTS, referencedPaths } from '../presets/saved-inputs';
import type { SavedStack } from '../presets/stack-file';
import { parseStack, serializeStack, stackFingerprint } from '../presets/stack-file';
import { StackFolder, copyName, stackNameProblem } from '../presets/stack-folder';
import type { StackSession } from '../presets/stack-storage';
import {
  STACK_FILE_TYPES,
  downloadStack,
  readStackFile,
  stackNameOfFile,
} from '../presets/stack-storage';
import type { StackDocument } from '../stack/layer';
import { EMPTY_TIMELINE } from '../stack/timeline';
import { chooseFile } from './file-picker';
import type { MenuItem } from './menu';
import { openMenu } from './menu';
import { askName, askUnsaved } from './stack-dialogs';
import { createStackTitle } from './stack-title';
import { openStacksDialog } from './stacks-dialog';

/** Reads a file kept beside a saved stack, by its path in the stack's folder. */
export type KeptFiles = (path: string) => Promise<File | null>;

/** The stack being worked on, as a save writes it. */
export interface WorkingStack {
  readonly stack: StackDocument;
  readonly inputs: SavedInputs;
  /** The files of its inputs that a stack's folder keeps, by their path in it. */
  readonly files: ReadonlyMap<string, File>;
}

/** What an opened stack's inputs could not bring back. */
export interface MissingInputs {
  /** Each one, such as "clip.mp4 for A", to ask for again. */
  readonly names: readonly string[];
  /** Whether any of them is a file the stack's folder keeps, which reconnecting the folder would load. */
  readonly kept: boolean;
}

export interface StackMenuOptions {
  /** Where the stack's name goes in the top bar. */
  readonly container: HTMLElement;
  readonly current: () => WorkingStack;
  /**
   * Replace the stack and its inputs with a saved one, and resolve once the
   * inputs have loaded. `kept` reads the files kept with it, or is null
   * when there are none to read. `fromClick` says the user asked for it
   * just now, which a sound needs before it may play.
   */
  readonly load: (
    saved: SavedStack,
    kept: KeptFiles | null,
    fromClick: boolean,
  ) => Promise<MissingInputs>;
  /** Load the inputs that could not be found, now that the folder they are kept in can be read. */
  readonly loadMissing: (kept: KeptFiles) => Promise<MissingInputs>;
  /** Called once a new, empty stack has been started, so what belonged to the last one can start again too. */
  readonly onNew: () => void;
  /** A still of the preview to save with the stack, or null if none can be taken. */
  readonly still: () => Promise<Blob | null>;
  /** Called when which stack this is, or whether it is saved, changes, so it can be remembered. */
  readonly onSession: () => void;
  readonly onStatus: (message: string) => void;
  /** Show the compositions that ship with PASS, to open one. */
  readonly onCompositions: () => void;
}

export interface StackMenu {
  /** Compare the stack with its saved copy and show whether it has been edited. */
  readonly check: () => void;
  /** Which saved stack this is, for the browser to remember. */
  readonly session: () => StackSession;
  readonly save: () => void;
  readonly saveAs: () => void;
  readonly open: () => void;
  /**
   * Open a stack file, dropped on the preview or named by a link. Settles
   * once the stack and its inputs have loaded, or once the user has said no.
   */
  readonly openFile: (file: File) => Promise<void>;
  /**
   * Open a stack built in PASS, such as a composition, under a name of its
   * own and not yet saved anywhere, asking first if the stack on screen has
   * unsaved changes.
   */
  readonly openBuilt: (saved: SavedStack, name: string) => void;
  /**
   * Carry on from the last visit. The stack is showing already; `start`
   * loads its inputs, with the files its folder keeps when the browser
   * still allows the folder.
   */
  readonly resume: (
    start: (kept: KeptFiles | null) => Promise<MissingInputs>,
    session: StackSession,
  ) => Promise<void>;
}

const UNTITLED = 'Untitled stack';

/** A stack with no layers, whose output shows input A as it is. */
const NEW_STACK: SavedStack = {
  stack: {
    layers: [],
    output: { kind: 'media', slot: 'a' },
    fixed: { a: null, b: null, depth: null, output: null },
    timeline: EMPTY_TIMELINE,
  },
  inputs: STARTING_INPUTS,
};

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The Stack menu, opened from the stack's name in the top bar: making,
 * saving and opening stacks. Where the browser allows it (Chrome and Edge)
 * stacks are kept in a folder on disk that the user chooses, one folder for
 * each stack; elsewhere a stack is saved and opened as a single file.
 *
 * Saving is explicit. The name shows "Edited" while the stack differs from
 * its saved copy, and anything that would replace it asks first.
 */
export function createStackMenu(options: StackMenuOptions): StackMenu {
  const supported = StackFolder.isSupported();
  const modifier = /Mac|iPhone|iPad/.test(navigator.userAgent) ? 'Cmd' : 'Ctrl';
  let folder: StackFolder | null = null;
  /** The stack's name, or null for one never saved or opened. */
  let name: string | null = null;
  /** Whether `name` is a stack in the folder, rather than the name of a file it came from. */
  let inFolder = false;
  /** How the stack read when it was last saved or opened, or null if it never was. */
  let savedPrint: string | null = null;
  let edited = false;
  /** Set while a stack is being replaced, when the changes on the way are not edits. */
  let loading = false;

  const title = createStackTitle((anchor) => {
    void showMenu(anchor);
  });
  options.container.append(title.element);

  const fingerprint = (): string => {
    const { stack, inputs } = options.current();
    return stackFingerprint(stack, inputs);
  };

  const check = (): void => {
    if (loading) {
      return;
    }
    const now = savedPrint !== fingerprint();
    title.set(name ?? UNTITLED, now);
    if (now !== edited) {
      edited = now;
      options.onSession();
    }
  };

  /** Take the stack as it is now as its saved copy, under a name. */
  const markSaved = (nextName: string | null, nextInFolder: boolean): void => {
    name = nextName;
    inFolder = nextInFolder;
    savedPrint = fingerprint();
    edited = false;
    title.set(name ?? UNTITLED, false);
    options.onSession();
  };

  /** Tell the user what an opened stack could not bring back. */
  const reportMissing = async (missing: MissingInputs): Promise<void> => {
    if (missing.names.length === 0) {
      return;
    }
    const list = missing.names.join(', ');
    const canReconnect = missing.kept && folder !== null && (await folder.access()) === 'prompt';
    options.onStatus(
      canReconnect
        ? `Reconnect ${folder?.label ?? 'the folder'} in the Stack menu to load ${list}.`
        : `Choose again under Input: ${list}.`,
    );
  };

  /** Replace the stack, and take it as saved under a name once its inputs have loaded. */
  const replace = async (
    saved: SavedStack,
    kept: KeptFiles | null,
    nextName: string | null,
    nextInFolder: boolean,
  ): Promise<void> => {
    loading = true;
    options.onStatus('');
    try {
      const missing = await options.load(saved, kept, true);
      loading = false;
      markSaved(nextName, nextInFolder);
      await reportMissing(missing);
    } finally {
      loading = false;
    }
  };

  /**
   * The stacks folder, ready to use: chosen first if there is none, and
   * access asked for if the browser needs it again. Null if the user says no.
   * Ask before any other dialog, while the click that started it still
   * counts as one.
   */
  const readyFolder = async (): Promise<StackFolder | null> => {
    folder ??= await StackFolder.choose();
    if (!folder) {
      return null;
    }
    const access = await folder.access();
    if (access === 'granted' || (access === 'prompt' && (await folder.requestAccess()))) {
      return folder;
    }
    options.onStatus(`PASS may not use ${folder.label}. Choose another folder from Open.`);
    return null;
  };

  /** Ask what to do with unsaved changes. True if the stack may be replaced. */
  const confirmReplace = async (replacing: string): Promise<boolean> => {
    if (!edited) {
      return true;
    }
    switch (await askUnsaved(name ?? UNTITLED, replacing)) {
      case 'save':
        return save();
      case 'discard':
        return true;
      case 'cancel':
        return false;
    }
  };

  const writeTo = async (target: StackFolder, nextName: string): Promise<boolean> => {
    const working = options.current();
    try {
      await target.save(nextName, {
        text: serializeStack(working.stack, working.inputs),
        preview: await options.still(),
        files: working.files,
        keep: referencedPaths(working.inputs),
        from: inFolder ? name : null,
      });
    } catch (error) {
      options.onStatus(`${nextName} could not be saved. ${errorText(error)}`);
      return false;
    }
    markSaved(nextName, true);
    return true;
  };

  /** Save as one file through the browser's download, where there is no folder to keep it in. */
  const exportFile = (): boolean => {
    const { stack, inputs } = options.current();
    downloadStack(stack, inputs, name ?? UNTITLED);
    return true;
  };

  /**
   * Ask for a name for the stack, offering its own, or "Untitled stack",
   * unless that is taken, when the first free copy of it is offered.
   */
  const askNewName = (
    heading: string,
    action: string,
    taken: readonly string[],
  ): Promise<string | null> => {
    const base = name ?? UNTITLED;
    return askName({
      title: heading,
      action,
      initial: stackNameProblem(base, taken) === null ? base : copyName(base, taken),
      problem: (candidate) => stackNameProblem(candidate, taken),
    });
  };

  const saveAs = async (): Promise<boolean> => {
    if (!supported) {
      const chosen = await askNewName('Save stack as', 'Save', []);
      if (chosen === null) {
        return false;
      }
      name = chosen;
      exportFile();
      markSaved(chosen, false);
      return true;
    }
    const target = await readyFolder();
    if (!target) {
      return false;
    }
    const chosen = await askNewName('Save stack as', 'Save', await target.names());
    return chosen !== null && writeTo(target, chosen);
  };

  async function save(): Promise<boolean> {
    if (!supported) {
      if (name === null) {
        return saveAs();
      }
      exportFile();
      markSaved(name, false);
      return true;
    }
    if (name === null || !inFolder) {
      return saveAs();
    }
    const target = await readyFolder();
    return target !== null && writeTo(target, name);
  }

  /** Save the stack as it is under the first free "Name copy", and carry on with the copy. */
  const duplicate = async (): Promise<void> => {
    const target = await readyFolder();
    if (target) {
      await writeTo(target, copyName(name ?? UNTITLED, await target.names()));
    }
  };

  /** Rename a stack in the folder, which may be the one open. */
  const rename = async (target: StackFolder, from: string): Promise<void> => {
    const taken = (await target.names()).filter((each) => each !== from);
    const chosen = await askName({
      title: 'Rename stack',
      action: 'Rename',
      initial: from,
      problem: (candidate) => stackNameProblem(candidate, taken),
    });
    if (chosen === null || chosen === from) {
      return;
    }
    try {
      await target.rename(from, chosen);
    } catch (error) {
      options.onStatus(`${from} could not be renamed. ${errorText(error)}`);
      return;
    }
    if (inFolder && name === from) {
      name = chosen;
      title.set(chosen, edited);
      options.onSession();
    }
  };

  /** Rename the stack being worked on: its folder if it has one, or just its name if not. */
  const renameCurrent = async (): Promise<void> => {
    if (inFolder && name !== null) {
      const target = await readyFolder();
      if (target) {
        await rename(target, name);
      }
      return;
    }
    const chosen = await askNewName('Rename stack', 'Rename', []);
    if (chosen !== null) {
      name = chosen;
      title.set(chosen, edited);
      options.onSession();
    }
  };

  const openNamed = async (target: StackFolder, chosen: string): Promise<void> => {
    if (!(await confirmReplace(`opening ${chosen}`))) {
      return;
    }
    const opened = await target.open(chosen);
    const saved = opened && parseStack(opened.text);
    if (!opened || !saved) {
      options.onStatus(`${chosen} could not be opened: its stack file is missing or unreadable.`);
      return;
    }
    await replace(saved, opened.file, chosen, true);
  };

  const open = async (): Promise<void> => {
    if (!supported) {
      importFile();
      return;
    }
    const target = await readyFolder();
    if (!target) {
      return;
    }
    openStacksDialog({
      folder: target.label,
      current: inFolder ? name : null,
      list: () => target.list(),
      preview: (each) => target.preview(each),
      onOpen: (chosen) => {
        void openNamed(target, chosen);
      },
      onRename: (each) => rename(target, each),
      onDuplicate: async (each) => {
        try {
          await target.copy(each, copyName(each, await target.names()));
        } catch (error) {
          options.onStatus(`${each} could not be duplicated. ${errorText(error)}`);
        }
      },
      onDelete: async (each) => {
        try {
          await target.remove(each);
        } catch (error) {
          options.onStatus(`${each} could not be deleted. ${errorText(error)}`);
          return;
        }
        // The stack on screen stays, as a stack that is not saved.
        if (inFolder && name === each) {
          inFolder = false;
          savedPrint = null;
          check();
          options.onSession();
        }
      },
      onChangeFolder: async () => {
        const chosen = await StackFolder.choose();
        if (!chosen) {
          return false;
        }
        folder = chosen;
        // The stack's name was a stack in the old folder, not this one.
        if (inFolder) {
          inFolder = false;
          savedPrint = null;
          check();
          options.onSession();
        }
        void open();
        return true;
      },
    });
  };

  const openFile = async (file: File): Promise<void> => {
    if (!(await confirmReplace(`opening ${file.name}`))) {
      return;
    }
    const saved = await readStackFile(file);
    if (saved) {
      await replace(saved, null, stackNameOfFile(file), false);
    } else {
      options.onStatus(`${file.name} is not a PASS stack.`);
    }
  };

  const openBuilt = async (saved: SavedStack, builtName: string): Promise<void> => {
    if (await confirmReplace(`opening ${builtName}`)) {
      await replace(saved, null, builtName, false);
    }
  };

  const importFile = (): void => {
    chooseFile(STACK_FILE_TYPES, (file) => {
      void openFile(file);
    });
  };

  const newStack = async (): Promise<void> => {
    if (await confirmReplace('starting a new stack')) {
      await replace(NEW_STACK, null, null, false);
      options.onNew();
    }
  };

  /** Ask for the folder again after a reload, and load the files it keeps that could not be read. */
  const reconnect = async (): Promise<void> => {
    if (!folder || !(await folder.requestAccess())) {
      return;
    }
    const opened = inFolder && name !== null ? await folder.open(name) : null;
    if (opened) {
      loading = true;
      try {
        const missing = await options.loadMissing(opened.file);
        options.onStatus('');
        await reportMissing(missing);
      } finally {
        loading = false;
        check();
      }
    }
  };

  const showMenu = async (anchor: HTMLElement): Promise<void> => {
    const needsAccess = folder !== null && (await folder.access()) === 'prompt';
    const items: MenuItem[] = [
      {
        label: 'New stack',
        onSelect: () => {
          void newStack();
        },
      },
      { separator: true },
      {
        label: supported ? 'Save' : 'Save file',
        shortcut: `${modifier}+S`,
        onSelect: () => {
          void save();
        },
      },
      {
        label: 'Save as…',
        shortcut: `${modifier}+Shift+S`,
        onSelect: () => {
          void saveAs();
        },
      },
      {
        label: 'Rename…',
        disabled: name === null,
        onSelect: () => {
          void renameCurrent();
        },
      },
    ];
    if (supported) {
      items.push({
        label: 'Duplicate',
        onSelect: () => {
          void duplicate();
        },
      });
    }
    items.push(
      { separator: true },
      {
        label: supported ? 'Open…' : 'Open file…',
        shortcut: `${modifier}+O`,
        onSelect: () => {
          void open();
        },
      },
    );
    items.push({ label: 'Compositions…', onSelect: options.onCompositions });
    if (needsAccess && folder) {
      items.push({
        label: `Reconnect ${folder.label}`,
        onSelect: () => {
          void reconnect();
        },
      });
    }
    if (supported) {
      items.push(
        { separator: true },
        { label: 'Import file…', onSelect: importFile },
        {
          label: 'Export file…',
          onSelect: () => {
            exportFile();
          },
        },
      );
    }
    openMenu(anchor, items);
  };

  return {
    check,
    session: () => ({ name, inFolder, edited }),
    save: () => {
      void save();
    },
    saveAs: () => {
      void saveAs();
    },
    open: () => {
      void open();
    },
    openFile,
    openBuilt: (saved, builtName) => {
      void openBuilt(saved, builtName);
    },
    resume: async (start, session) => {
      folder = supported ? await StackFolder.remembered() : null;
      // Files kept with the stack can be read now only if the browser still
      // allows the folder without asking, which needs a click.
      const opened =
        folder && session.inFolder && session.name !== null && (await folder.access()) === 'granted'
          ? await folder.open(session.name).catch(() => null)
          : null;
      loading = true;
      try {
        const missing = await start(opened?.file ?? null);
        loading = false;
        markSaved(session.name, session.inFolder && folder !== null);
        // A stack that had changes before the reload still has them.
        if (session.edited) {
          savedPrint = null;
          check();
        }
        await reportMissing(missing);
      } finally {
        loading = false;
      }
    },
  };
}
