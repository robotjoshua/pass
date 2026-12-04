import { createChoice } from '../controls/choice';
import { createColorSwatch } from '../controls/color-swatch';
import { createSlider } from '../controls/slider';
import type { BandValues } from '../media/audio-bands';
import type { ModelInput, ModelSettings } from '../media/media-input';
import { DEFAULT_MODEL } from '../media/model-input';
import { createCameraOptions } from './camera-options';
import { el } from './dom';
import { createShapeOptions } from './shape-options';

export interface ModelOptions {
  readonly element: HTMLElement;
  /** Mark on each slider that follows the sound where the sound has pushed it. */
  showBands(bands: Readonly<BandValues>): void;
}

/**
 * The controls for a 3D model input: where the camera stands, its lens, and
 * the light, then which of the model's animations plays, if it has any, and
 * its shape keys, if it has any. They write straight to the input, which
 * works out the new view before the next frame. `onDrivable` is called when
 * a slider the sound can move is set, or a shape key is, with true when it
 * was set to follow the sound.
 */
export function createModelOptions(
  input: ModelInput,
  onDrivable: (driveSet: boolean) => void,
): ModelOptions {
  const set = (change: Partial<ModelSettings>): void => {
    input.setSettings({ ...input.settings, ...change });
  };
  const { settings } = input;
  const clips = input.model.animations;
  const camera = createCameraOptions(input, onDrivable);
  const shapes = input.model.shapes.length > 0 ? createShapeOptions(input, onDrivable) : null;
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
    ...camera.elements,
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
      camera.showBands(bands);
      shapes?.showBands(bands);
    },
  };
}
