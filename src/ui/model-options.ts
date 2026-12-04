import { createChoice } from '../controls/choice';
import { createColorSwatch } from '../controls/color-swatch';
import { createSlider } from '../controls/slider';
import type { BandValues } from '../media/audio-bands';
import type { ModelInput, ModelSettings } from '../media/media-input';
import { DEFAULT_MODEL } from '../media/model-input';
import { el } from './dom';
import { createShapeOptions } from './shape-options';

/** How far the camera can be raised or lowered, short of straight up or down. */
const TILT_LIMIT = 85;

export interface ModelOptions {
  readonly element: HTMLElement;
  /** Mark on each shape key that follows the sound where the sound has pushed it. */
  showBands(bands: Readonly<BandValues>): void;
}

/**
 * The controls for a 3D model input: where the camera stands, its lens, and
 * the light, then which of the model's animations plays, if it has any, and
 * its shape keys, if it has any. They write straight to the input, which
 * works out the new view before the next frame. `onShapes` is called when a
 * shape key is set, with true when it was set to follow the sound.
 */
export function createModelOptions(
  input: ModelInput,
  onShapes: (driveSet: boolean) => void,
): ModelOptions {
  const set = (change: Partial<ModelSettings>): void => {
    input.setSettings({ ...input.settings, ...change });
  };
  const { settings } = input;
  const clips = input.model.animations;
  const shapes = input.model.shapes.length > 0 ? createShapeOptions(input, onShapes) : null;
  // "None" comes first in the menu, so a clip's place in it is one more than
  // its place in the model's list.
  const playing = settings.animation < clips.length ? settings.animation : -1;
  const animation =
    clips.length === 0
      ? []
      : [
          createChoice({
            label: 'Animation',
            options: ['None', ...clips.map((clip) => clip.name)],
            value: playing + 1,
            onInput: (choice) => {
              set({ animation: choice - 1 });
              // Which shape keys the clip sets may have changed with it.
              shapes?.refresh();
            },
          }),
          createSlider({
            label: 'Speed',
            min: 0,
            max: 2,
            step: 0.01,
            value: settings.speed,
            defaultValue: DEFAULT_MODEL.speed,
            onInput: (speed) => {
              set({ speed });
            },
          }),
        ];

  const element = el('div', { class: 'input-options' }, [
    createSlider({
      label: 'Spin',
      min: -180,
      max: 180,
      step: 1,
      value: settings.spin,
      defaultValue: DEFAULT_MODEL.spin,
      onInput: (spin) => {
        set({ spin });
      },
    }),
    createSlider({
      label: 'Rotate',
      min: -180,
      max: 180,
      step: 1,
      value: settings.rotate,
      defaultValue: DEFAULT_MODEL.rotate,
      onInput: (rotate) => {
        set({ rotate });
      },
    }),
    createSlider({
      label: 'Tilt',
      min: -TILT_LIMIT,
      max: TILT_LIMIT,
      step: 1,
      value: settings.tilt,
      defaultValue: DEFAULT_MODEL.tilt,
      onInput: (tilt) => {
        set({ tilt });
      },
    }),
    createSlider({
      label: 'Distance',
      min: 0.5,
      max: 3,
      step: 0.01,
      value: settings.distance,
      defaultValue: DEFAULT_MODEL.distance,
      onInput: (distance) => {
        set({ distance });
      },
    }),
    createSlider({
      label: 'Lens',
      min: 10,
      max: 90,
      step: 1,
      value: settings.lens,
      defaultValue: DEFAULT_MODEL.lens,
      onInput: (lens) => {
        set({ lens });
      },
    }),
    createSlider({
      label: 'Light',
      min: -180,
      max: 180,
      step: 1,
      value: settings.light,
      defaultValue: DEFAULT_MODEL.light,
      onInput: (light) => {
        set({ light });
      },
    }),
    createColorSwatch({
      label: 'Background',
      value: settings.background,
      defaultValue: DEFAULT_MODEL.background,
      onInput: (background) => {
        set({ background });
      },
    }),
    ...animation,
    ...(shapes?.elements ?? []),
  ]);
  return {
    element,
    showBands: (bands) => {
      shapes?.showBands(bands);
    },
  };
}
