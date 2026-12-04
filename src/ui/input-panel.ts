import { ChevronDown } from 'lucide';
import { createSlider } from '../controls/slider';
import { watchFileDrops } from '../media/drop-target';
import type { FitMode, InputSlot, MediaInput, TextSettings } from '../media/media-input';
import type { Sample } from '../media/samples';
import { el, icon } from './dom';
import { chooseFiles } from './file-picker';
import type { MenuItem } from './menu';
import { openMenu } from './menu';
import { createTextOptions } from './text-options';

export interface InputPanelOptions {
  readonly samples: readonly Sample[];
  readonly onPickSample: (slot: InputSlot, sample: Sample) => void;
  /** One file, or several images to play as a sequence. */
  readonly onPickFiles: (slot: InputSlot, files: readonly File[]) => void;
  readonly onPickText: (slot: InputSlot) => void;
  readonly onPickWebcam: (slot: InputSlot) => void;
  readonly onPickScreen: (slot: InputSlot) => void;
  readonly onFit: (slot: InputSlot, fit: FitMode) => void;
  /** Called as a text input is edited, so its settings can be kept. */
  readonly onTextChange: (slot: InputSlot, settings: TextSettings) => void;
  readonly onError: (message: string) => void;
}

export interface InputPanel {
  /** Show which media a slot currently holds. */
  setInput(slot: InputSlot, input: MediaInput | null): void;
}

/** The frame rate a sequence of files starts at, which a double-click returns to. */
const DEFAULT_FRAME_RATE = 24;

/** The word beside an input's name that says what kind of thing it is. */
function describe(input: MediaInput): string {
  switch (input.kind) {
    case 'image':
      return 'Image';
    case 'video':
      return 'Video';
    case 'webcam':
    case 'screen':
      return 'Live';
    case 'sequence':
      return `${String(input.frameCount)} frames`;
    case 'text':
      return 'Text';
  }
}

/** A text input is named by its first line, so the row shows what it says. */
function nameOf(input: MediaInput): string {
  return input.kind === 'text' ? (input.settings.text.split('\n')[0] ?? '') : input.label;
}

interface Row {
  readonly element: HTMLButtonElement;
  readonly name: HTMLElement;
  readonly kind: HTMLElement;
  /** Holds the controls of an input that has some, under its row. */
  readonly options: HTMLElement;
}

/**
 * The two media inputs, A and B. Each row opens a menu to pick a sample, a
 * file, text or a live picture, and accepts dropped files. An input with
 * settings of its own, such as text, shows them under its row.
 */
export function createInputPanel(container: HTMLElement, options: InputPanelOptions): InputPanel {
  const current: Record<InputSlot, MediaInput | null> = { a: null, b: null };
  const fits: Record<InputSlot, FitMode> = { a: 'fill', b: 'fill' };
  const rows = { a: createRow('a'), b: createRow('b') };
  container.append(rows.a.element, rows.a.options, rows.b.element, rows.b.options);

  function createRow(slot: InputSlot): Row {
    const name = el('span', { class: 'row__name', text: 'None' });
    const kind = el('span', { class: 'row__meta' });
    const chevron = icon(ChevronDown, 'small');
    chevron.classList.add('row__chevron');

    const element = el(
      'button',
      {
        class: 'row',
        attrs: { type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false' },
      },
      [el('span', { class: 'row__slot', text: slot.toUpperCase() }), name, kind, chevron],
    );

    const setFit = (fit: FitMode): void => {
      fits[slot] = fit;
      options.onFit(slot, fit);
    };

    element.addEventListener('click', () => {
      const input = current[slot];
      const items: MenuItem[] = options.samples.map((sample) => ({
        label: sample.label,
        checked: input?.kind === 'image' && input.label === sample.label,
        onSelect: () => {
          options.onPickSample(slot, sample);
        },
      }));
      items.push(
        { separator: true },
        {
          label: 'Choose files…',
          onSelect: () => {
            chooseFiles('image/*,video/*', (files) => {
              options.onPickFiles(slot, files);
            });
          },
        },
        {
          label: 'Text',
          checked: input?.kind === 'text',
          onSelect: () => {
            options.onPickText(slot);
          },
        },
        {
          label: 'Webcam',
          checked: input?.kind === 'webcam',
          onSelect: () => {
            options.onPickWebcam(slot);
          },
        },
        {
          label: 'Screen or window',
          checked: input?.kind === 'screen',
          onSelect: () => {
            options.onPickScreen(slot);
          },
        },
      );
      // Text is drawn at the size of the frame, so it has nothing to fit.
      if (input?.kind !== 'text') {
        items.push(
          { separator: true },
          {
            label: 'Fill frame',
            checked: fits[slot] === 'fill',
            onSelect: () => {
              setFit('fill');
            },
          },
          {
            label: 'Show whole picture',
            checked: fits[slot] === 'whole',
            onSelect: () => {
              setFit('whole');
            },
          },
        );
      }
      openMenu(element, items);
    });

    watchFileDrops(element, (files) => {
      options.onPickFiles(slot, files);
    });

    return { element, name, kind, options: el('div') };
  }

  /** The controls an input brings with it, or none. */
  function createOptions(slot: InputSlot, input: MediaInput | null): HTMLElement | null {
    if (input?.kind === 'text') {
      return createTextOptions(input, {
        onChange: (settings) => {
          rows[slot].name.textContent = nameOf(input);
          options.onTextChange(slot, settings);
        },
        onError: options.onError,
      });
    }
    // An animated image keeps its own timing; a set of files needs a rate.
    if (input?.kind === 'sequence' && input.frameRate !== null) {
      return el('div', { class: 'input-options' }, [
        createSlider({
          label: 'Frame rate',
          min: 1,
          max: 60,
          step: 1,
          value: input.frameRate,
          defaultValue: DEFAULT_FRAME_RATE,
          onInput: (framesPerSecond) => {
            input.setFrameRate(framesPerSecond);
          },
        }),
      ]);
    }
    return null;
  }

  return {
    setInput: (slot, input) => {
      current[slot] = input;
      const row = rows[slot];
      const name = input ? nameOf(input) : 'None';
      row.name.textContent = name;
      row.kind.textContent = input ? describe(input) : '';
      row.element.setAttribute('aria-label', `Input ${slot.toUpperCase()}: ${name}`);

      const controls = createOptions(slot, input);
      row.options.hidden = controls === null;
      row.options.replaceChildren(...(controls ? [controls] : []));
    },
  };
}
