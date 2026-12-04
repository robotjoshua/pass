import { createDriveList } from '../controls/drive-list';
import { createSlider } from '../controls/slider';
import type { BandValues } from '../media/audio-bands';
import type { Drive } from '../media/audio-drive';
import { drivenValue } from '../media/audio-drive';
import type { ModelInput } from '../media/media-input';
import type { CameraControl } from '../media/model-camera';
import { CAMERA_SLIDERS } from '../media/model-camera';
import { DEFAULT_MODEL } from '../media/model-input';
import { el } from './dom';

export interface CameraOptions {
  /** The sliders, then the rows of the ones that follow the sound. */
  readonly elements: readonly HTMLElement[];
  /** Mark on each slider that follows the sound where the sound has pushed it. */
  showBands(bands: Readonly<BandValues>): void;
}

/**
 * The sliders of a 3D model's view that the sound can move (where the camera
 * stands, its lens, and the light) and the rows that let one follow the
 * sound. They write straight to the input. `onChange` is called after each
 * change, with true when a slider was set to follow the sound.
 */
export function createCameraOptions(
  input: ModelInput,
  onChange: (driveSet: boolean) => void,
): CameraOptions {
  /** The mark last written on each driven slider, so an unchanged one is left alone. */
  const marks = new Map<CameraControl, string>();

  const sliders = new Map(
    CAMERA_SLIDERS.map(({ id, label, min, max, step }) => [
      id,
      createSlider({
        label,
        min,
        max,
        step,
        value: input.settings[id],
        defaultValue: DEFAULT_MODEL[id],
        onInput: (value) => {
          input.setSettings({ ...input.settings, [id]: value });
          onChange(false);
        },
      }),
    ]),
  );

  const rows = el('div', { class: 'drive-rows' });

  const setDrive = (name: string, drive: Drive | null): void => {
    const slider = CAMERA_SLIDERS.find((each) => each.id === name);
    if (!slider) {
      return;
    }
    const drives = new Map(input.settings.cameraDrives);
    const had = drives.has(slider.id);
    if (drive) {
      drives.set(slider.id, drive);
    } else {
      drives.delete(slider.id);
      // The slider is the user's alone again, so its mark goes.
      marks.delete(slider.id);
      sliders.get(slider.id)?.style.removeProperty('--live');
    }
    input.setSettings({ ...input.settings, cameraDrives: drives });
    // A row was added or taken away. A change of band or amount is made
    // inside its row, which must not be rebuilt under the pointer.
    if (had !== (drive !== null)) {
      fill();
    }
    onChange(drive !== null);
  };

  const fill = (): void => {
    rows.replaceChildren(
      ...createDriveList({
        controls: CAMERA_SLIDERS.map(({ id, label }) => ({ name: id, label })),
        drives: input.settings.cameraDrives,
        addLabel: 'Drive the camera',
        onDrive: setDrive,
      }),
    );
  };
  fill();

  return {
    elements: [...sliders.values(), rows],
    showBands: (bands) => {
      for (const { id, min, max } of CAMERA_SLIDERS) {
        const drive = input.settings.cameraDrives.get(id);
        if (!drive) {
          continue;
        }
        const pushed = drivenValue(input.settings[id], min, max, drive, bands);
        const mark = ((pushed - min) / (max - min)).toFixed(3);
        if (marks.get(id) !== mark) {
          marks.set(id, mark);
          sliders.get(id)?.style.setProperty('--live', mark);
        }
      }
    },
  };
}
