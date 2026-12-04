import { ChevronDown } from 'lucide';
import { createDriveList } from '../controls/drive-list';
import { createSlider } from '../controls/slider';
import type { BandValues } from '../media/audio-bands';
import type { Drive } from '../media/audio-drive';
import { drivenValue } from '../media/audio-drive';
import type { ModelInput } from '../media/media-input';
import { isShapeAnimated, shapeRange } from '../media/model-shapes';
import { el, icon } from './dom';

/**
 * With more shape keys than this the list starts folded, so that a face
 * with fifty of them does not push the stack out of the panel.
 */
const OPEN_LIMIT = 8;

export interface ShapeOptions {
  /** The row that names the list and folds it, and the list. */
  readonly elements: readonly HTMLElement[];
  /** Build the list again, after a different clip was chosen. */
  refresh(): void;
  /** Mark on each slider that follows the sound where the sound has pushed it. */
  showBands(bands: Readonly<BandValues>): void;
}

/**
 * The shape keys of a 3D model input: a slider for each, and the rows that
 * let a key follow the sound. They write straight to the input. `onChange`
 * is called after each change, with true when a key was set to follow the
 * sound.
 */
export function createShapeOptions(
  input: ModelInput,
  onChange: (driveSet: boolean) => void,
): ShapeOptions {
  const { shapes } = input.model;
  const sliders = new Map<number, HTMLElement>();
  /** The mark last written on each driven slider, so an unchanged one is left alone. */
  const marks = new Map<number, string>();

  const list = el('div', { class: 'shape-list' });
  const chevron = icon(ChevronDown, 'small');
  chevron.classList.add('row__chevron');
  const toggle = el(
    'button',
    {
      class: 'control choice shape-toggle',
      attrs: { type: 'button', 'aria-label': `Shape keys: ${String(shapes.length)}` },
    },
    [
      el('span', { class: 'control__label', text: 'Shape keys' }),
      el('span', { class: 'choice__value shape-toggle__count', text: String(shapes.length) }),
      chevron,
    ],
  );
  const fold = (folded: boolean): void => {
    list.hidden = folded;
    toggle.setAttribute('aria-expanded', String(!folded));
  };
  fold(shapes.length > OPEN_LIMIT);
  toggle.addEventListener('click', () => {
    fold(!list.hidden);
  });

  const setDrive = (name: string, drive: Drive | null): void => {
    const index = Number(name);
    const drives = new Map(input.settings.shapeDrives);
    const had = drives.has(index);
    if (drive) {
      drives.set(index, drive);
    } else {
      drives.delete(index);
    }
    input.setSettings({ ...input.settings, shapeDrives: drives });
    // A row was added or taken away. A change of band or amount is made
    // inside its row, which must not be rebuilt under the pointer.
    if (had !== (drive !== null)) {
      fill();
    }
    onChange(drive !== null);
  };

  const fill = (): void => {
    const clip = input.model.animations[input.settings.animation] ?? null;
    sliders.clear();
    marks.clear();
    const rows = shapes.map((shape, index) => {
      const { min, max } = shapeRange(shape);
      const slider = createSlider({
        label: shape.name,
        min,
        max,
        step: 0.01,
        value: input.settings.shapes[index] ?? shape.rest,
        defaultValue: shape.rest,
        // A clip that animates the key sets it every frame.
        disabledReason: isShapeAnimated(shape, clip) ? 'Set by the animation' : null,
        onInput: (weight) => {
          const weights = shapes.map((_, each) => input.settings.shapes[each] ?? null);
          weights[index] = weight;
          input.setSettings({ ...input.settings, shapes: weights });
          onChange(false);
        },
      });
      sliders.set(index, slider);
      return slider;
    });
    const drives = createDriveList({
      controls: shapes.map((shape, index) => ({ name: String(index), label: shape.name })),
      drives: new Map(
        [...input.settings.shapeDrives].map(([index, drive]) => [String(index), drive]),
      ),
      addLabel: 'Drive a shape key',
      onDrive: setDrive,
    });
    list.replaceChildren(...rows, ...drives);
  };
  fill();

  return {
    elements: [toggle, list],
    refresh: fill,
    showBands: (bands) => {
      for (const [index, drive] of input.settings.shapeDrives) {
        const slider = sliders.get(index);
        const shape = shapes[index];
        if (!slider || !shape) {
          continue;
        }
        const { min, max } = shapeRange(shape);
        const base = input.settings.shapes[index] ?? shape.rest;
        const mark = ((drivenValue(base, min, max, drive, bands) - min) / (max - min)).toFixed(3);
        if (marks.get(index) !== mark) {
          marks.set(index, mark);
          slider.style.setProperty('--live', mark);
        }
      }
    },
  };
}
