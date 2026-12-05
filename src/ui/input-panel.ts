import { ChevronDown } from 'lucide';
import { createSlider } from '../controls/slider';
import type { BandValues } from '../media/audio-bands';
import { watchFileDrops } from '../media/drop-target';
import type {
  ColorFieldSettings,
  ColorFieldStyle,
  DepthWhite,
  FitMode,
  InputSlot,
  MediaInput,
  TextSettings,
} from '../media/media-input';
import type { Sample } from '../media/samples';
import { el, icon } from './dom';
import { chooseFiles } from './file-picker';
import type { FoldMemory } from './fold-button';
import { createFoldButton } from './fold-button';
import type { MenuItem } from './menu';
import { openMenu } from './menu';
import type { ModelOptions } from './model-options';
import { createModelOptions } from './model-options';
import { markStep } from './pipeline-step';
import { createColorFieldOptions } from './color-field-options';
import { createTextOptions } from './text-options';

export interface InputPanelOptions {
  readonly samples: readonly Sample[];
  /** The 3D models offered in the menus of inputs A and B. */
  readonly modelSamples: readonly Sample[];
  /** The depth maps offered in the depth input's menu. */
  readonly depthSamples: readonly Sample[];
  readonly onPickSample: (slot: InputSlot, sample: Sample) => void;
  /** One file, or several images to play as a sequence. */
  readonly onPickFiles: (slot: InputSlot, files: readonly File[]) => void;
  readonly onPickText: (slot: InputSlot) => void;
  readonly onPickColorField: (slot: InputSlot) => void;
  readonly onPickWebcam: (slot: InputSlot) => void;
  readonly onPickScreen: (slot: InputSlot) => void;
  readonly onFit: (slot: InputSlot, fit: FitMode) => void;
  /** Use the depth of the model in input A or B as the depth map. */
  readonly onPickModelDepth: (of: 'a' | 'b') => void;
  /** Empty an input. Only the depth input offers this. */
  readonly onClear: (slot: InputSlot) => void;
  /** Say which end of the depth map is close to the camera. */
  readonly onDepthWhite: (white: DepthWhite) => void;
  /** Called as a text input is edited, so its settings can be kept. */
  readonly onTextChange: (slot: InputSlot, settings: TextSettings) => void;
  /** Called as a colour field is changed, so its settings can be kept. */
  readonly onColorFieldChange: (slot: InputSlot, settings: ColorFieldSettings) => void;
  /**
   * Called when a slider of a model that the sound can move is set (one of
   * its view, or a shape key), with true when it was set to follow the sound.
   */
  readonly onModelDrivable: (driveSet: boolean) => void;
  readonly onError: (message: string) => void;
  /** Remembers which inputs have their settings folded away. */
  readonly folds: FoldMemory;
}

/** A shot of the timeline as an input row shows it, while the timeline fills A and B. */
export interface ShotOnShow {
  readonly label: string;
  /** Its place in the timeline, counting from 1. */
  readonly place: number;
}

export interface InputPanel {
  /** Show which media a slot currently holds. */
  setInput(slot: InputSlot, input: MediaInput | null): void;
  /**
   * Show the timeline's shot in input A or B in place of the slot's own
   * media, or with null show the media again. While a shot shows, the row's
   * menu offers only how the picture is fitted, since the timeline's strip
   * chooses the shots, and the media's settings are put away.
   */
  setShot(slot: 'a' | 'b', shot: ShotOnShow | null): void;
  /** Mark on each shape key that follows the sound where the sound has pushed it. */
  showBands(bands: Readonly<BandValues>): void;
  /** Show how a slot's picture is fitted, as an opened stack sets it. */
  setFit(slot: InputSlot, fit: FitMode): void;
  /** Show which end of the depth map is near, as an opened stack sets it. */
  setDepthWhite(white: DepthWhite): void;
}

/** The frame rate a sequence of files starts at, which a double-click returns to. */
const DEFAULT_FRAME_RATE = 24;

/** The letter each input's row starts with. */
const SLOT_LETTERS: Readonly<Record<InputSlot, string>> = { a: 'A', b: 'B', depth: 'D' };

/** The inputs that can hold a 3D model. */
const MODEL_SLOTS = ['a', 'b'] as const;

/** What a screen reader calls each input. */
const SLOT_NAMES: Readonly<Record<InputSlot, string>> = {
  a: 'Input A',
  b: 'Input B',
  depth: 'Depth input',
};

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
    case 'color-field':
      return 'Colour';
    case 'model':
    case 'model-depth':
      return 'Model';
  }
}

/** The kinds of file an input takes: pictures, video, and a model with its files. */
const FILE_TYPES = 'image/*,video/*,.glb,.gltf,.bin';

/** What a colour field's row is called in each of its styles. */
const FIELD_NAMES: Readonly<Record<ColorFieldStyle, string>> = {
  solid: 'Solid colour',
  linear: 'Linear gradient',
  radial: 'Radial gradient',
};

/**
 * A text input is named by its first line, so the row shows what it says,
 * and a colour field by its style.
 */
function nameOf(input: MediaInput): string {
  switch (input.kind) {
    case 'text':
      return input.settings.text.split('\n')[0] ?? '';
    case 'color-field':
      return FIELD_NAMES[input.settings.style];
    default:
      return input.label;
  }
}

interface Row {
  /** The row and the button in its gutter that folds its settings. */
  readonly line: HTMLElement;
  readonly element: HTMLButtonElement;
  readonly name: HTMLElement;
  readonly kind: HTMLElement;
  /** Holds the controls of an input that has some, under its row. */
  readonly options: HTMLElement;
  /** Shows the controls again or folds them away; hidden when there are none. */
  readonly fold: HTMLButtonElement;
}

/** The id a slot's fold is remembered under. */
function foldId(slot: InputSlot): string {
  return `input-${slot}`;
}

/**
 * The media inputs: A, B and the depth map. Each row opens a menu to pick
 * what the input is and how it is placed, and accepts dropped files. An
 * input with settings of its own, such as text or a 3D model, shows them
 * under its row, and a chevron in the row's gutter folds them away.
 */
export function createInputPanel(container: HTMLElement, options: InputPanelOptions): InputPanel {
  const current: Record<InputSlot, MediaInput | null> = { a: null, b: null, depth: null };
  const fits: Record<InputSlot, FitMode> = { a: 'fill', b: 'fill', depth: 'fill' };
  const shots: Record<InputSlot, ShotOnShow | null> = { a: null, b: null, depth: null };
  /** Whether each slot has settings of its own to show under its row. */
  const hasOptions: Record<InputSlot, boolean> = { a: false, b: false, depth: false };
  let depthWhite: DepthWhite = 'near';
  const rows: Readonly<Record<InputSlot, Row>> = {
    a: createRow('a'),
    b: createRow('b'),
    depth: createRow('depth'),
  };
  container.append(...Object.values(rows).flatMap((row) => [row.line, row.options]));

  function createRow(slot: InputSlot): Row {
    const name = el('span', { class: 'row__name', text: 'None' });
    const kind = el('span', { class: 'row__meta' });
    const chevron = icon(ChevronDown, 'small');
    chevron.classList.add('row__chevron');

    const element = el(
      'button',
      {
        class: 'row',
        attrs: {
          type: 'button',
          'aria-haspopup': 'menu',
          'aria-expanded': 'false',
          // An input that is never loaded, as the depth input often is not,
          // keeps this name.
          'aria-label': `${SLOT_NAMES[slot]}: None`,
        },
      },
      [el('span', { class: 'row__slot', text: SLOT_LETTERS[slot] }), name, kind, chevron],
    );
    markStep(element, 'load');

    const setFit = (fit: FitMode): void => {
      fits[slot] = fit;
      options.onFit(slot, fit);
    };

    const setDepthWhite = (white: DepthWhite): void => {
      depthWhite = white;
      options.onDepthWhite(white);
    };

    /** How the picture is placed in the frame, as menu items. */
    const fitItems = (): MenuItem[] => [
      {
        label: 'Fill frame',
        checked: fits[slot] === 'fill',
        step: 'fit',
        onSelect: () => {
          setFit('fill');
        },
      },
      {
        label: 'Show whole picture',
        checked: fits[slot] === 'whole',
        step: 'fit',
        onSelect: () => {
          setFit('whole');
        },
      },
    ];

    element.addEventListener('click', () => {
      // A shot is chosen on the timeline's strip; only its fit is the slot's.
      if (shots[slot]) {
        openMenu(element, fitItems());
        return;
      }
      const input = current[slot];
      const samples = slot === 'depth' ? options.depthSamples : options.samples;
      const items: MenuItem[] = samples.map((sample) => ({
        label: sample.label,
        checked: input?.kind === 'image' && input.label === sample.label,
        onSelect: () => {
          options.onPickSample(slot, sample);
        },
      }));
      if (slot !== 'depth') {
        items.push(
          { separator: true },
          ...options.modelSamples.map((sample) => ({
            label: sample.label,
            checked: input?.kind === 'model' && input.label === sample.label,
            onSelect: () => {
              options.onPickSample(slot, sample);
            },
          })),
        );
      }
      items.push(
        { separator: true },
        {
          label: 'Choose files…',
          onSelect: () => {
            chooseFiles(slot === 'depth' ? 'image/*,video/*' : FILE_TYPES, (files) => {
              options.onPickFiles(slot, files);
            });
          },
        },
      );
      if (slot === 'depth') {
        // A model knows its own depth, so each one in use is offered.
        for (const of of MODEL_SLOTS) {
          if (current[of]?.kind === 'model') {
            items.push({
              label: `Depth of model ${SLOT_LETTERS[of]}`,
              checked: input?.kind === 'model-depth' && input.of === of,
              onSelect: () => {
                options.onPickModelDepth(of);
              },
            });
          }
        }
        // Otherwise a depth map is a file or nothing: text and live pictures
        // say nothing about distance.
        items.push({
          label: 'None',
          checked: input === null,
          onSelect: () => {
            options.onClear(slot);
          },
        });
      } else {
        items.push(...liveItems(slot, input));
      }
      // Text, colour fields and models are drawn at the size of the frame,
      // so they have nothing to fit.
      const drawn =
        input?.kind === 'text' ||
        input?.kind === 'color-field' ||
        input?.kind === 'model' ||
        input?.kind === 'model-depth';
      if (!drawn) {
        items.push({ separator: true }, ...fitItems());
      }
      // A model's depth is drawn by PASS, which knows which end is near.
      if (slot === 'depth' && input?.kind !== 'model-depth') {
        items.push(
          { separator: true },
          {
            label: 'White is near',
            checked: depthWhite === 'near',
            step: 'fit',
            onSelect: () => {
              setDepthWhite('near');
            },
          },
          {
            label: 'White is far',
            checked: depthWhite === 'far',
            step: 'fit',
            onSelect: () => {
              setDepthWhite('far');
            },
          },
        );
      }
      openMenu(element, items);
    });

    // A file dropped while a shot shows would change only what waits behind it.
    watchFileDrops(element, (files) => {
      if (!shots[slot]) {
        options.onPickFiles(slot, files);
      }
    });

    const settings = el('div');
    const fold = createFoldButton({
      what: `settings of ${SLOT_NAMES[slot]}`,
      folded: options.folds.isFolded(foldId(slot)),
      onToggle: (folded) => {
        settings.hidden = folded;
        options.folds.setFolded(foldId(slot), folded);
      },
    });
    fold.hidden = true;
    const line = el('div', { class: 'row-line' }, [element, fold]);
    return { line, element, name, kind, options: settings, fold };
  }

  /** The menu items for the sources that are not files: text, colour and live pictures. */
  function liveItems(slot: InputSlot, input: MediaInput | null): MenuItem[] {
    return [
      {
        label: 'Text',
        checked: input?.kind === 'text',
        onSelect: () => {
          options.onPickText(slot);
        },
      },
      {
        label: 'Colour field',
        checked: input?.kind === 'color-field',
        onSelect: () => {
          options.onPickColorField(slot);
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
    ];
  }

  /** The controls of the model in each slot that holds one. */
  const models: Partial<Record<InputSlot, ModelOptions>> = {};

  /** The controls an input brings with it, or none. */
  function createOptions(slot: InputSlot, input: MediaInput | null): HTMLElement | null {
    models[slot] = undefined;
    if (input?.kind === 'text') {
      return createTextOptions(input, {
        onChange: (settings) => {
          showRow(slot);
          options.onTextChange(slot, settings);
        },
        onError: options.onError,
      });
    }
    if (input?.kind === 'color-field') {
      return createColorFieldOptions(input, (settings) => {
        showRow(slot);
        options.onColorFieldChange(slot, settings);
      });
    }
    if (input?.kind === 'model') {
      const made = createModelOptions(input, options.onModelDrivable);
      models[slot] = made;
      return made.element;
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

  /** Write a row from the shot it shows, or from the slot's own media. */
  function showRow(slot: InputSlot): void {
    const row = rows[slot];
    const shot = shots[slot];
    const input = current[slot];
    const name = shot ? shot.label : input ? nameOf(input) : 'None';
    row.name.textContent = name;
    row.kind.textContent = shot ? `Shot ${String(shot.place)}` : input ? describe(input) : '';
    row.element.setAttribute(
      'aria-label',
      shot
        ? `${SLOT_NAMES[slot]}: shot ${String(shot.place)}, ${name}`
        : `${SLOT_NAMES[slot]}: ${name}`,
    );
    if (shot) {
      row.element.setAttribute(
        'data-tooltip',
        'The timeline fills this input. Shots change on its strip.',
      );
    } else {
      row.element.removeAttribute('data-tooltip');
    }
    row.fold.hidden = !hasOptions[slot] || shot !== null;
    row.options.hidden = !hasOptions[slot] || shot !== null || options.folds.isFolded(foldId(slot));
  }

  return {
    setInput: (slot, input) => {
      current[slot] = input;
      const controls = createOptions(slot, input);
      hasOptions[slot] = controls !== null;
      rows[slot].options.replaceChildren(...(controls ? [controls] : []));
      showRow(slot);
    },
    setShot: (slot, shot) => {
      const shown = shots[slot];
      if (shown?.label === shot?.label && shown?.place === shot?.place) {
        return;
      }
      shots[slot] = shot;
      showRow(slot);
    },
    showBands: (bands) => {
      models.a?.showBands(bands);
      models.b?.showBands(bands);
    },
    setFit: (slot, fit) => {
      fits[slot] = fit;
    },
    setDepthWhite: (white) => {
      depthWhite = white;
    },
  };
}
