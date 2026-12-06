import { TriangleAlert, X } from 'lucide';
import { createToggle } from '../controls/toggle';
import { downloadBlob } from '../export/download';
import type { CodeFormat } from '../export/export-code';
import type { ExportFile } from '../export/export-text';
import { el, icon, iconButton } from './dom';
import { stepDot } from './pipeline-step';
import { createSegmented } from './segmented';

/** What can be exported at the moment the dialog opens. */
export interface ExportStatus {
  /** The preview in a line: how many passes, at what quality and size. */
  readonly summary: string;
  /** Why code cannot be exported now, or null when it can. */
  readonly problem: string | null;
  /**
   * Why the stack cannot be exported for three.js in particular, though the
   * other formats work, or null when it can.
   */
  readonly threeProblem: string | null;
  /** The selected layer's name, or null with no layer selected. */
  readonly layerName: string | null;
  /** The size of the frame in real pixels, as `960 × 540`. */
  readonly size: string;
  /** Whether this browser can record video. */
  readonly canRecord: boolean;
  /** The timeline's length in seconds while one plays, which a recording takes in full, or null. */
  readonly timeline: number | null;
}

export interface RecordRequest {
  /** How long to record, unless a timeline plays, which is recorded whole. */
  readonly seconds: number;
  /** Whether the transition progress runs from 0 to 1 over the recording, without a timeline. */
  readonly sweep: boolean;
  /** Aborting ends the recording early. */
  readonly signal: AbortSignal;
  /** Called every frame with how far through the recording is, 0–1. */
  readonly onProgress: (fraction: number) => void;
}

export interface ExportDialogOptions {
  readonly status: () => ExportStatus;
  /** Write the stack as code in one format. */
  readonly code: (format: CodeFormat) => ExportFile;
  /** Save the current frame as a PNG. */
  readonly frame: () => Promise<Blob>;
  /** Record the preview as a WebM video. */
  readonly record: (request: RecordRequest) => Promise<Blob>;
}

export interface ExportDialog {
  readonly open: () => void;
}

const CODE_ROWS: readonly {
  readonly format: CodeFormat;
  readonly name: string;
  readonly description: string;
}[] = [
  {
    format: 'page',
    name: 'Web page',
    description: 'A single HTML file, plain WebGL2.',
  },
  {
    format: 'component',
    name: 'Web component',
    description: 'A script that defines <pass-effect>.',
  },
  {
    format: 'player',
    name: 'Player file',
    description: 'A file the PASS Player package plays.',
  },
  {
    format: 'three',
    name: 'Three.js',
    description: 'A module for a three.js renderer.',
  },
];

const DURATIONS = [
  { id: '3', label: '3 s' },
  { id: '5', label: '5 s' },
  { id: '10', label: '10 s' },
] as const;

/** How long a button shows that its action worked before reading as before. */
const CONFIRM_MS = 1500;

const FRAME_FILE = 'pass-frame.png';
const VIDEO_FILE = 'pass-recording.webm';

/** A bordered text button, the secondary action of a dialog. */
function textButton(label: string, onClick: () => void): HTMLButtonElement {
  const button = el('button', { class: 'button', text: label, attrs: { type: 'button' } });
  button.addEventListener('click', onClick);
  return button;
}

/** Show other words on a button for a moment, then put its own back. */
function confirm(button: HTMLButtonElement, text: string): void {
  const label = button.textContent;
  button.textContent = text;
  window.setTimeout(() => {
    button.textContent = label;
  }, CONFIRM_MS);
}

/** One export: what it is on the left, what can be done with it on the right. */
function exportRow(
  name: string,
  description: HTMLElement,
  actions: readonly HTMLElement[],
): HTMLElement {
  return el('div', { class: 'export-row' }, [
    el('div', { class: 'export-row__text' }, [el('span', { text: name }), description]),
    el('div', { class: 'export-row__actions' }, actions),
  ]);
}

/**
 * The Export dialog: one row for each thing PASS can write. Code can be
 * copied or saved as a file; the frame and the recording are saved as files.
 * It is built afresh each time it opens, from the stack as it is then.
 */
export function createExportDialog(options: ExportDialogOptions): ExportDialog {
  const dialog = el('dialog', { class: 'dialog', attrs: { 'aria-labelledby': 'export-title' } });
  const body = el('div', { class: 'dialog__body' });
  dialog.append(
    el('header', { class: 'dialog__header' }, [
      // Exporting is the Output step, as the preview is.
      el('h2', { class: 'dialog__title', attrs: { id: 'export-title' } }, [
        'Export',
        stepDot('output'),
      ]),
      iconButton({
        icon: X,
        label: 'Close',
        onClick: () => {
          dialog.close();
        },
      }),
    ]),
    body,
  );
  // A click on the dimmed area around the dialog lands on the dialog element
  // itself, not on its content, and closes it.
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) {
      dialog.close();
    }
  });

  let seconds = 5;
  let sweep = false;
  /** Ends the recording in progress, if there is one. */
  let recording: AbortController | null = null;
  dialog.addEventListener('close', () => {
    recording?.abort();
  });

  const describe = (text: string): HTMLElement =>
    el('span', { class: 'export-row__description', text });

  const codeRow = (
    format: CodeFormat,
    name: string,
    description: string,
    enabled: boolean,
  ): HTMLElement => {
    const copy = textButton('Copy', () => {
      void navigator.clipboard.writeText(options.code(format).text).then(
        () => {
          confirm(copy, 'Copied');
        },
        () => {
          confirm(copy, 'Not copied');
        },
      );
    });
    const download = textButton('Download', () => {
      const file = options.code(format);
      downloadBlob(new Blob([file.text], { type: file.type }), file.name);
    });
    copy.disabled = !enabled;
    download.disabled = !enabled;
    return exportRow(name, describe(description), [copy, download]);
  };

  const frameRow = (status: ExportStatus): HTMLElement => {
    const description = describe(`The current frame, ${status.size}.`);
    const download = textButton('Download', () => {
      options.frame().then(
        (blob) => {
          downloadBlob(blob, FRAME_FILE);
        },
        () => {
          description.textContent = 'The frame could not be saved.';
        },
      );
    });
    return exportRow('PNG', description, [download]);
  };

  const videoRow = (status: ExportStatus): HTMLElement => {
    const { timeline } = status;
    const description = describe(
      !status.canRecord
        ? 'This browser cannot record video.'
        : timeline === null
          ? `A recording of the preview, ${status.size}.`
          : `The whole timeline, ${timeline.toFixed(1)} s, ${status.size}.`,
    );
    const elapsed = el('span', { class: 'export-row__elapsed' });
    const record = textButton('Record', () => {
      if (recording) {
        recording.abort();
        return;
      }
      const controller = new AbortController();
      recording = controller;
      record.textContent = 'Stop';
      const total = timeline ?? seconds;
      const finish = (): void => {
        recording = null;
        record.textContent = 'Record';
        elapsed.textContent = '';
      };
      options
        .record({
          seconds: total,
          sweep,
          signal: controller.signal,
          onProgress: (fraction) => {
            elapsed.textContent = `${(fraction * total).toFixed(1)} s`;
          },
        })
        .then(
          (blob) => {
            // Closing the dialog while it records throws the recording away.
            if (dialog.open) {
              downloadBlob(blob, VIDEO_FILE);
            }
          },
          () => {
            description.textContent = 'The recording failed.';
          },
        )
        .finally(finish);
    });
    record.disabled = !status.canRecord;

    const settings = el('div', { class: 'export-settings' }, [
      el('div', { class: 'control' }, [
        el('span', { class: 'control__label', text: 'Length' }),
        createSegmented({
          label: 'Length',
          items: DURATIONS,
          value: DURATIONS.find((duration) => Number(duration.id) === seconds)?.id ?? '5',
          onChange: (value) => {
            seconds = Number(value);
          },
        }).element,
      ]),
      createToggle({
        label: 'Sweep progress from 0 to 1',
        value: sweep,
        onInput: (value) => {
          sweep = value;
        },
      }),
    ]);
    // A timeline sets its own length and runs its own transitions.
    return el('div', { class: 'export-video' }, [
      exportRow('WebM', description, [elapsed, record]),
      ...(status.canRecord && timeline === null ? [settings] : []),
    ]);
  };

  const fill = (): void => {
    const status = options.status();
    const ready = status.problem === null;
    const notice = ready
      ? el('p', { class: 'export-summary', text: status.summary })
      : el('p', { class: 'export-problem', attrs: { role: 'alert' } }, [
          icon(TriangleAlert),
          el('span', { text: status.problem }),
        ]);

    body.replaceChildren(
      notice,
      el('section', { class: 'export-group' }, [
        el('h3', { class: 'label', text: 'Code' }),
        ...CODE_ROWS.map((row) => {
          // A format that cannot carry this stack says why in place of what it is.
          const limit = row.format === 'three' ? status.threeProblem : null;
          return codeRow(row.format, row.name, limit ?? row.description, ready && limit === null);
        }),
        codeRow(
          'glsl',
          'GLSL',
          status.layerName === null
            ? 'Select a layer to export its shader.'
            : `The shader of the selected layer, ${status.layerName}.`,
          ready && status.layerName !== null,
        ),
      ]),
      el('section', { class: 'export-group' }, [
        el('h3', { class: 'label', text: 'Capture' }),
        frameRow(status),
        videoRow(status),
      ]),
    );
  };

  document.body.append(dialog);
  return {
    open: () => {
      if (!dialog.open) {
        fill();
        dialog.showModal();
      }
    },
  };
}
