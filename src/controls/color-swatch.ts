import type { Vec3 } from '../renderer/uniforms';
import { el } from '../ui/dom';
import { formatHexColor, parseHexColor } from './hex-color';

export interface ColorSwatchOptions {
  readonly label: string;
  readonly value: Vec3;
  /** The colour a double-click returns to. */
  readonly defaultValue: Vec3;
  readonly onInput: (value: Vec3) => void;
}

/**
 * A colour control: its label on the left, then a small swatch and the colour
 * written as hex. Clicking the swatch opens the browser's colour picker, and
 * a double-click on the label or the hex text resets to the default.
 */
export function createColorSwatch(options: ColorSwatchOptions): HTMLElement {
  let hex = formatHexColor(options.value);

  // The real colour input lies invisibly over the swatch, so the swatch gets
  // the browser's picker, keyboard support and focus without imitating them.
  const input = el('input', { attrs: { type: 'color', 'aria-label': options.label } });
  const swatch = el('span', { class: 'swatch' }, [input]);
  const valueText = el('span', { class: 'swatch__value' });
  const label = el('span', { class: 'control__label', text: options.label });

  const render = (): void => {
    input.value = hex;
    valueText.textContent = hex;
    swatch.style.setProperty('--swatch-color', hex);
  };

  const change = (next: string): void => {
    const color = parseHexColor(next);
    if (!color || next === hex) {
      return;
    }
    hex = next;
    render();
    options.onInput(color);
  };

  input.addEventListener('input', () => {
    change(input.value);
  });

  const reset = (): void => {
    change(formatHexColor(options.defaultValue));
  };
  label.addEventListener('dblclick', reset);
  valueText.addEventListener('dblclick', reset);

  render();
  return el('div', { class: 'control' }, [
    label,
    el('div', { class: 'swatch-field' }, [swatch, valueText]),
  ]);
}
