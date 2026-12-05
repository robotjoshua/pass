import { AudioLines, ChevronDown } from 'lucide';
import { createSlider } from '../controls/slider';
import { createToggle } from '../controls/toggle';
import type { AudioSettings } from '../media/audio-bands';
import { DEFAULT_AUDIO } from '../media/audio-bands';
import type { AudioInput } from '../media/audio-input';
import { watchFileDrops } from '../media/drop-target';
import { el, icon } from './dom';
import { chooseFile } from './file-picker';
import type { FoldMemory } from './fold-button';
import { createFoldButton } from './fold-button';
import { openMenu } from './menu';

export interface AudioRowOptions {
  readonly onPickBeat: () => void;
  readonly onPickFile: (file: File) => void;
  readonly onPickMicrophone: () => void;
  readonly onClear: () => void;
  /** Sensitivity or Smoothing was moved. */
  readonly onSettings: (settings: AudioSettings) => void;
  readonly onMuted: (muted: boolean) => void;
  /** Remembers whether the sound's settings are folded away. */
  readonly folds: FoldMemory;
}

/** The id the fold of the sound's settings is remembered under. */
const FOLD_ID = 'input-audio';

export interface AudioRow {
  /** Show which sound is in use. */
  setInput(input: AudioInput | null): void;
  /** Move the row's meter to the sound's loudness, 0–1. */
  setLevel(level: number): void;
  /** Show how the sound is measured, as an opened stack sets it. */
  setSettings(settings: AudioSettings): void;
}

/**
 * The sound input: a row under the media inputs that opens a menu of what to
 * listen to, with a small meter that shows the sound arriving. While a sound
 * is in use, the controls that tune how it is measured sit under the row,
 * and a chevron in the row's gutter folds them away.
 */
export function createAudioRow(container: HTMLElement, options: AudioRowOptions): AudioRow {
  let current: AudioInput | null = null;
  let settings = DEFAULT_AUDIO;
  let muted = false;
  let shownLevel = '';

  const slot = el('span', { class: 'row__slot' }, [icon(AudioLines, 'small')]);
  const name = el('span', { class: 'row__name', text: 'None' });
  const meter = el('span', { class: 'row__meter' }, [el('span', { class: 'row__meter-fill' })]);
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
        'aria-label': 'Audio input: None',
      },
    },
    [slot, name, meter, chevron],
  );
  const controls = el('div');
  controls.hidden = true;
  const fold = createFoldButton({
    what: 'settings of the audio input',
    folded: options.folds.isFolded(FOLD_ID),
    onToggle: (folded) => {
      controls.hidden = folded;
      options.folds.setFolded(FOLD_ID, folded);
    },
  });
  fold.hidden = true;
  container.append(el('div', { class: 'row-line' }, [element, fold]), controls);

  element.addEventListener('click', () => {
    openMenu(element, [
      { label: 'Beat', checked: current?.kind === 'beat', onSelect: options.onPickBeat },
      { separator: true },
      {
        label: 'Choose file…',
        onSelect: () => {
          chooseFile('audio/*,video/*', options.onPickFile);
        },
      },
      {
        label: 'Microphone',
        checked: current?.kind === 'microphone',
        onSelect: options.onPickMicrophone,
      },
      { label: 'None', checked: current === null, onSelect: options.onClear },
    ]);
  });

  watchFileDrops(element, ([file]) => {
    if (file) {
      options.onPickFile(file);
    }
  });

  const change = (next: AudioSettings): void => {
    settings = next;
    options.onSettings(next);
  };

  /** The controls under the row. They are built again for each sound, from the settings as they stand. */
  const createControls = (input: AudioInput): HTMLElement => {
    const rows = [
      createSlider({
        label: 'Sensitivity',
        min: 0,
        max: 4,
        step: 0.05,
        value: settings.sensitivity,
        defaultValue: DEFAULT_AUDIO.sensitivity,
        onInput: (sensitivity) => {
          change({ ...settings, sensitivity });
        },
      }),
      createSlider({
        label: 'Smoothing',
        min: 0,
        max: 1,
        step: 0.01,
        value: settings.smoothing,
        defaultValue: DEFAULT_AUDIO.smoothing,
        onInput: (smoothing) => {
          change({ ...settings, smoothing });
        },
      }),
    ];
    if (input.audible) {
      rows.push(
        createToggle({
          label: 'Mute',
          value: muted,
          onInput: (value) => {
            muted = value;
            options.onMuted(value);
          },
        }),
      );
    }
    return el('div', { class: 'input-options' }, rows);
  };

  /** Show the sound in use, and build its controls from the settings as they stand. */
  const show = (): void => {
    const label = current?.label ?? 'None';
    name.textContent = label;
    element.setAttribute('aria-label', `Audio input: ${label}`);
    fold.hidden = current === null;
    controls.hidden = current === null || options.folds.isFolded(FOLD_ID);
    controls.replaceChildren(...(current ? [createControls(current)] : []));
  };

  return {
    setInput: (input) => {
      current = input;
      show();
    },
    setSettings: (next) => {
      settings = next;
      show();
    },
    setLevel: (level) => {
      // Two decimals is finer than the meter is wide, and writing the style
      // only when it changes leaves a silent meter alone.
      const text = level.toFixed(2);
      if (text !== shownLevel) {
        shownLevel = text;
        meter.style.setProperty('--level', text);
      }
    },
  };
}
