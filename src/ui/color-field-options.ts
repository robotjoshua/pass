import { createChoice } from '../controls/choice';
import { createColorSwatch } from '../controls/color-swatch';
import { formatHexColor, parseHexColor } from '../controls/hex-color';
import { createSlider } from '../controls/slider';
import { DEFAULT_COLOR_FIELD } from '../media/color-field-input';
import type { ColorFieldInput, ColorFieldSettings, ColorFieldStyle } from '../media/media-input';
import type { Vec3 } from '../renderer/uniforms';
import { el } from './dom';

const STYLES: readonly ColorFieldStyle[] = ['solid', 'linear', 'radial'];
const STYLE_NAMES = ['Solid', 'Linear', 'Radial'] as const;

/** What each colour is called in each style, so the label says where it goes. */
const COLOR_NAMES: Readonly<Record<ColorFieldStyle, readonly [string, string]>> = {
  solid: ['Colour', ''],
  linear: ['Start', 'End'],
  radial: ['Centre', 'Edge'],
};

const BLACK: Vec3 = [0, 0, 0];

function toColor(hex: string): Vec3 {
  return parseHexColor(hex) ?? BLACK;
}

/**
 * The controls for a colour field: its style, then its colours, and the
 * angle of a linear gradient. They write straight to the input, which
 * redraws its picture, and are built again when the style changes, so only
 * the controls that style uses are shown.
 */
export function createColorFieldOptions(
  input: ColorFieldInput,
  onChange: (settings: ColorFieldSettings) => void,
): HTMLElement {
  const element = el('div', { class: 'input-options' });

  const set = (change: Partial<ColorFieldSettings>): void => {
    const settings = { ...input.settings, ...change };
    input.setSettings(settings);
    onChange(settings);
  };

  const build = (): void => {
    const settings = input.settings;
    const [fromName, toName] = COLOR_NAMES[settings.style];
    const controls: HTMLElement[] = [
      createChoice({
        label: 'Style',
        options: STYLE_NAMES,
        value: STYLES.indexOf(settings.style),
        onInput: (index) => {
          set({ style: STYLES[index] ?? DEFAULT_COLOR_FIELD.style });
          build();
        },
      }),
      createColorSwatch({
        label: fromName,
        value: toColor(settings.from),
        defaultValue: toColor(DEFAULT_COLOR_FIELD.from),
        onInput: (color) => {
          set({ from: formatHexColor(color) });
        },
      }),
    ];
    if (settings.style !== 'solid') {
      controls.push(
        createColorSwatch({
          label: toName,
          value: toColor(settings.to),
          defaultValue: toColor(DEFAULT_COLOR_FIELD.to),
          onInput: (color) => {
            set({ to: formatHexColor(color) });
          },
        }),
      );
    }
    if (settings.style === 'linear') {
      controls.push(
        createSlider({
          label: 'Angle',
          min: 0,
          max: 360,
          step: 1,
          value: settings.angle,
          defaultValue: DEFAULT_COLOR_FIELD.angle,
          onInput: (angle) => {
            set({ angle });
          },
        }),
      );
    }
    element.replaceChildren(...controls);
  };
  build();

  return element;
}
