import { ChevronDown } from 'lucide';
import { watchFileDrops } from '../media/drop-target';
import type { InputSlot, MediaInput } from '../media/media-input';
import type { Sample } from '../media/samples';
import { el, icon } from './dom';
import type { MenuItem } from './menu';
import { openMenu } from './menu';

export interface InputPanelOptions {
  readonly samples: readonly Sample[];
  readonly onPickSample: (slot: InputSlot, sample: Sample) => void;
  readonly onPickFile: (slot: InputSlot, file: File) => void;
  readonly onPickWebcam: (slot: InputSlot) => void;
}

export interface InputPanel {
  /** Show which media a slot currently holds. */
  setInput(slot: InputSlot, input: MediaInput | null): void;
}

const KIND_NAMES: Readonly<Record<MediaInput['kind'], string>> = {
  image: 'Image',
  video: 'Video',
  webcam: 'Live',
};

/**
 * The two media inputs, A and B. Each row opens a menu to pick a sample, a
 * file or the webcam, and accepts a dropped file.
 */
export function createInputPanel(container: HTMLElement, options: InputPanelOptions): InputPanel {
  const current: Record<InputSlot, MediaInput | null> = { a: null, b: null };
  const rows = { a: createRow('a'), b: createRow('b') };
  container.append(rows.a.element, rows.b.element);

  function createRow(slot: InputSlot): {
    readonly element: HTMLButtonElement;
    readonly name: HTMLElement;
    readonly kind: HTMLElement;
  } {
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

    element.addEventListener('click', () => {
      const items: MenuItem[] = options.samples.map((sample) => ({
        label: sample.label,
        checked: current[slot]?.kind === 'image' && current[slot].label === sample.label,
        onSelect: () => {
          options.onPickSample(slot, sample);
        },
      }));
      items.push(
        { separator: true },
        {
          label: 'Choose file…',
          onSelect: () => {
            chooseFile((file) => {
              options.onPickFile(slot, file);
            });
          },
        },
        {
          label: 'Webcam',
          checked: current[slot]?.kind === 'webcam',
          onSelect: () => {
            options.onPickWebcam(slot);
          },
        },
      );
      openMenu(element, items);
    });

    watchFileDrops(element, (file) => {
      options.onPickFile(slot, file);
    });

    return { element, name, kind };
  }

  return {
    setInput: (slot, input) => {
      current[slot] = input;
      const row = rows[slot];
      row.name.textContent = input?.label ?? 'None';
      row.kind.textContent = input ? KIND_NAMES[input.kind] : '';
      row.element.setAttribute(
        'aria-label',
        `Input ${slot.toUpperCase()}: ${input?.label ?? 'none'}`,
      );
    },
  };
}

/** Open the system file picker for one image or video. */
function chooseFile(onFile: (file: File) => void): void {
  const picker = el('input', { attrs: { type: 'file', accept: 'image/*,video/*' } });
  picker.addEventListener('change', () => {
    const file = picker.files?.[0];
    if (file) {
      onFile(file);
    }
  });
  picker.click();
}
