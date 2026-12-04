import { ImagePlus, X } from 'lucide';
import type { AssistRequest, ImageMediaType } from '../assist/assist-prompt';
import { el, icon, iconButton } from './dom';
import { chooseFile } from './file-picker';
import { createSegmented } from './segmented';
import { formatModifier } from './shortcuts';

/** Whether a request writes a new effect, changes the selected layer or changes the scratch. */
export type AssistMode = 'new' | 'change' | 'scratch';

/** What the author asked for in the tab. */
export interface AssistInput {
  readonly description: string;
  readonly image: AssistRequest['image'];
  readonly mode: AssistMode;
}

/** The picture types the API reads, which are the ones the picker offers. */
const IMAGE_TYPES: readonly ImageMediaType[] = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
];

/** The largest reference picture the API takes, in bytes. */
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export interface AssistPanelOptions {
  /** The Claude tab's content area. */
  readonly container: HTMLElement;
  /** The name of the selected layer, or null when nothing is selected. */
  readonly selectedName: () => string | null;
  /**
   * Carry out a request. Resolves with the line to show when it is done and
   * rejects with an error whose message says why it could not be.
   */
  readonly onWrite: (
    input: AssistInput,
    onStatus: (status: string) => void,
    signal: AbortSignal,
  ) => Promise<string>;
  /**
   * The name of the selected layer if it can be saved into the library: a
   * layer that compiles and is not a library effect already. Null otherwise.
   */
  readonly savable: () => string | null;
  /** Save the selected layer into the library. Resolves and rejects as `onWrite` does. */
  readonly onSave: (onStatus: (status: string) => void, signal: AbortSignal) => Promise<string>;
}

export interface AssistPanel {
  /** Bring the wording up to date after the selection changed. */
  refresh(): void;
}

/** What the tab is busy with: writing a shader or saving one. */
type Task = 'write' | 'save';

/**
 * The Claude tab: a description, an optional reference picture, whether to
 * write a new effect or change the selected one, and a line that says what
 * Claude is doing. Under them, a layer that is not in the library can be
 * saved into it. Only one request runs at a time.
 */
export function createAssistPanel(options: AssistPanelOptions): AssistPanel {
  let mode: AssistMode = 'new';
  let image: AssistRequest['image'] = null;
  let running: AbortController | null = null;
  let task: Task | null = null;

  const field = el('textarea', {
    class: 'text-field assist__field',
    attrs: {
      rows: '5',
      spellcheck: 'true',
      'aria-label': 'Description',
      placeholder: 'Describe the effect',
    },
  });

  const imageName = el('span', { class: 'assist__image-name' });
  const removeImage = iconButton({
    icon: X,
    label: 'Remove picture',
    onClick: () => {
      image = null;
      arrange();
    },
  });
  const attach = el('button', { class: 'button assist__attach', attrs: { type: 'button' } }, [
    'Add picture',
  ]);
  attach.addEventListener('click', () => {
    chooseFile(IMAGE_TYPES.join(','), (file) => {
      void readImage(file).then((read) => {
        if (typeof read === 'string') {
          status.textContent = read;
          return;
        }
        image = read;
        imageName.textContent = file.name;
        arrange();
      });
    });
  });
  const imageRow = el('div', { class: 'assist__image' }, [icon(ImagePlus), imageName, removeImage]);

  const write = el('button', { class: 'button', attrs: { type: 'button' } });
  write.addEventListener('click', () => {
    if (running) {
      running.abort();
    } else {
      void send();
    }
  });
  field.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      if (!running) {
        void send();
      }
    }
  });

  const status = el('p', { class: 'assist__status', attrs: { role: 'status' } });
  const note = el('p', { class: 'assist__note' });

  const saveText = el('p', { class: 'assist__save-text' });
  const save = el('button', { class: 'button', attrs: { type: 'button' } });
  save.addEventListener('click', () => {
    if (running) {
      running.abort();
    } else {
      void run('save', (onStatus, signal) => options.onSave(onStatus, signal));
    }
  });
  const saveRow = el('div', { class: 'assist__save' }, [saveText, save]);

  const modes = createSegmented<AssistMode>({
    label: 'What Claude writes',
    items: [
      { id: 'new', label: 'New effect' },
      { id: 'change', label: 'Change layer' },
      { id: 'scratch', label: 'Scratch' },
    ],
    value: mode,
    onChange: (next) => {
      mode = next;
      arrange();
    },
  });

  options.container.append(
    el('div', { class: 'assist' }, [
      modes.element,
      field,
      imageRow,
      el('div', { class: 'assist__actions' }, [attach, write]),
      status,
      note,
      saveRow,
    ]),
  );

  /** Show the parts that apply to the current mode, picture and request. */
  function arrange(): void {
    const target = options.selectedName();
    field.placeholder =
      mode === 'scratch'
        ? 'Describe the change to the scratch'
        : mode === 'change'
          ? target === null
            ? 'Select a layer to change'
            : `Describe the change to ${target}`
          : 'Describe the effect';
    imageRow.hidden = image === null;
    attach.hidden = image !== null;
    write.textContent = task === 'write' ? 'Stop' : 'Write';
    write.disabled = task === 'save';
    // The shortcut writes; it does not stop, so Stop has no tooltip.
    if (task === 'write') {
      write.removeAttribute('data-tooltip');
      write.removeAttribute('data-shortcut');
    } else {
      write.setAttribute('data-tooltip', 'Write');
      write.setAttribute('data-shortcut', `${formatModifier()}+Enter`);
    }
    field.disabled = running !== null;
    attach.disabled = running !== null;
    removeImage.disabled = running !== null;

    const savable = options.savable();
    saveRow.hidden = savable === null && task !== 'save';
    if (savable !== null) {
      saveText.textContent = `${savable} is not in the library.`;
    }
    save.textContent = task === 'save' ? 'Stop' : 'Save to library';
    save.disabled = task === 'write';
  }

  /** Send the request, and show what happens until it ends. */
  async function send(): Promise<void> {
    const description = field.value.trim();
    if (description === '') {
      status.textContent = 'Describe the effect first.';
      field.focus();
      return;
    }
    if (mode === 'change' && options.selectedName() === null) {
      status.textContent = 'Select a layer to change.';
      return;
    }

    const written = await run('write', (onStatus, signal) =>
      options.onWrite({ description, image, mode }, onStatus, signal),
    );
    if (written) {
      field.value = '';
      image = null;
      arrange();
    }
  }

  /**
   * Run one task, showing its progress on the status line and its outcome
   * as the note. Resolves with whether it succeeded.
   */
  async function run(
    next: Task,
    work: (onStatus: (status: string) => void, signal: AbortSignal) => Promise<string>,
  ): Promise<boolean> {
    running = new AbortController();
    task = next;
    note.textContent = '';
    status.textContent = '';
    arrange();
    try {
      const done = await work((line) => {
        status.textContent = `${line}…`;
      }, running.signal);
      // Claude's own words on what it made read as the result, not a status.
      status.textContent = '';
      note.textContent = done;
      return true;
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : 'Something went wrong.';
      return false;
    } finally {
      running = null;
      task = null;
      arrange();
    }
  }

  arrange();
  return { refresh: arrange };
}

/**
 * Read a picture the author chose, as the API wants it, or return a
 * sentence saying why it cannot be sent.
 */
async function readImage(file: File): Promise<NonNullable<AssistRequest['image']> | string> {
  const mediaType = IMAGE_TYPES.find((type) => type === file.type);
  if (!mediaType) {
    return `${file.name} is not a JPEG, PNG, GIF or WebP picture.`;
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return `${file.name} is larger than 5 MB.`;
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return { mediaType, data: btoa(binary) };
}
