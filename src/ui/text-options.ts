import { createChoice } from '../controls/choice';
import { createColorSwatch } from '../controls/color-swatch';
import { formatHexColor, parseHexColor } from '../controls/hex-color';
import { createSlider } from '../controls/slider';
import type { TextInput, TextSettings } from '../media/media-input';
import { DEFAULT_TEXT, loadFontFile, textFonts } from '../media/text-input';
import type { Vec3 } from '../renderer/uniforms';
import { el } from './dom';
import { chooseFile } from './file-picker';

/** The kinds of font file the browser can load. */
const FONT_FILE_TYPES = '.ttf,.otf,.woff,.woff2';

const ALIGNMENTS = ['left', 'center', 'right'] as const;
const ALIGNMENT_NAMES = ['Left', 'Centre', 'Right'] as const;

const BLACK: Vec3 = [0, 0, 0];

function toColor(hex: string): Vec3 {
  return parseHexColor(hex) ?? BLACK;
}

export interface TextOptionsCallbacks {
  /** Called with the new settings after every change. */
  readonly onChange: (settings: TextSettings) => void;
  /** Called when something could not be done, with a message to show. */
  readonly onError: (message: string) => void;
}

/**
 * The controls for a text input: the text itself, then how it is set. They
 * write straight to the input, which redraws its picture.
 */
export function createTextOptions(input: TextInput, callbacks: TextOptionsCallbacks): HTMLElement {
  const element = el('div', { class: 'input-options' });

  const set = (change: Partial<TextSettings>): void => {
    const settings = { ...input.settings, ...change };
    input.setSettings(settings);
    callbacks.onChange(settings);
  };

  // Built again after a font is loaded, so the Font menu lists it.
  const build = (): void => {
    const settings = input.settings;
    const fonts = textFonts();

    const field = el('textarea', {
      class: 'text-field',
      attrs: { rows: '2', spellcheck: 'false', 'aria-label': 'Text' },
    });
    field.value = settings.text;
    field.addEventListener('input', () => {
      set({ text: field.value });
    });

    element.replaceChildren(
      field,
      createChoice({
        label: 'Font',
        options: fonts.map((font) => font.label),
        value: Math.max(
          0,
          fonts.findIndex((font) => font.family === settings.family),
        ),
        onInput: (index) => {
          const font = fonts[index];
          if (font) {
            set({ family: font.family });
          }
        },
        action: {
          label: 'Load font file…',
          onSelect: () => {
            chooseFile(FONT_FILE_TYPES, (file) => {
              loadFontFile(file).then(
                (font) => {
                  set({ family: font.family });
                  build();
                },
                () => {
                  callbacks.onError(`${file.name} is not a font this browser can read.`);
                },
              );
            });
          },
        },
      }),
      createSlider({
        label: 'Weight',
        min: 100,
        max: 900,
        step: 100,
        value: settings.weight,
        defaultValue: DEFAULT_TEXT.weight,
        onInput: (weight) => {
          set({ weight });
        },
      }),
      createSlider({
        label: 'Size',
        min: 0.02,
        max: 0.8,
        step: 0.005,
        value: settings.size,
        defaultValue: DEFAULT_TEXT.size,
        onInput: (size) => {
          set({ size });
        },
      }),
      createSlider({
        label: 'Tracking',
        min: -0.1,
        max: 0.5,
        step: 0.005,
        value: settings.tracking,
        defaultValue: DEFAULT_TEXT.tracking,
        onInput: (tracking) => {
          set({ tracking });
        },
      }),
      createSlider({
        label: 'Line height',
        min: 0.7,
        max: 2,
        step: 0.01,
        value: settings.leading,
        defaultValue: DEFAULT_TEXT.leading,
        onInput: (leading) => {
          set({ leading });
        },
      }),
      createChoice({
        label: 'Align',
        options: ALIGNMENT_NAMES,
        value: ALIGNMENTS.indexOf(settings.align),
        onInput: (index) => {
          set({ align: ALIGNMENTS[index] ?? DEFAULT_TEXT.align });
        },
      }),
      createColorSwatch({
        label: 'Colour',
        value: toColor(settings.color),
        defaultValue: toColor(DEFAULT_TEXT.color),
        onInput: (color) => {
          set({ color: formatHexColor(color) });
        },
      }),
      createColorSwatch({
        label: 'Background',
        value: toColor(settings.background),
        defaultValue: toColor(DEFAULT_TEXT.background),
        onInput: (color) => {
          set({ background: formatHexColor(color) });
        },
      }),
    );
  };
  build();

  return element;
}
