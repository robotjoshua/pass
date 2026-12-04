import { el } from '../ui/dom';

export interface SliderOptions {
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly value: number;
  /** The value a double-click returns to. */
  readonly defaultValue: number;
  readonly onInput: (value: number) => void;
  /**
   * Why the slider cannot be moved, when something else sets its value. It
   * is then shown dimmed, with this as its tooltip. Left out, it can be moved.
   */
  readonly disabledReason?: string | null;
}

/** With shift held, the pointer has to travel this many times further. */
const FINE_FACTOR = 0.1;

/** With shift held, an arrow key moves this many steps. */
const COARSE_STEPS = 10;

/** How each slider shows a value set from outside, kept out of sight on the element. */
const showers = new WeakMap<HTMLElement, (value: number) => void>();

/**
 * Show a new value on a slider without reporting it, for a value something
 * else moves, such as a key on the timeline. A slider being dragged keeps
 * the value under the pointer.
 */
export function showSliderValue(slider: HTMLElement, value: number): void {
  showers.get(slider)?.(value);
}

/**
 * A slider with its label on the left and its value on the right. Drag
 * anywhere on it to set the value, hold shift for fine adjustment, and
 * double-click to reset to the default.
 */
export function createSlider(options: SliderOptions): HTMLElement {
  const { min, max, step } = options;
  const range = max - min;
  const decimals = countDecimals(step);

  const valueText = el('span', { class: 'slider__value' });
  const element = el(
    'div',
    {
      class: 'slider',
      attrs: {
        role: 'slider',
        tabindex: '0',
        'aria-label': options.label,
        'aria-valuemin': String(min),
        'aria-valuemax': String(max),
      },
    },
    [
      el('span', { class: 'slider__label', text: options.label }),
      valueText,
      el('div', { class: 'slider__track' }, [
        el('div', { class: 'slider__fill' }),
        // Shows where the sound has pushed a driven slider. It has no width
        // until something sets `--live` on the slider.
        el('div', { class: 'slider__live' }),
      ]),
      el('div', { class: 'slider__thumb' }),
    ],
  );

  let value = options.value;
  // The position while dragging, before it is rounded to a step. Keeping it
  // unrounded lets slow, fine drags add up instead of being rounded away.
  let raw = value;

  const snap = (candidate: number): number => {
    const stepped = min + Math.round((candidate - min) / step) * step;
    return Number(Math.min(max, Math.max(min, stepped)).toFixed(decimals));
  };

  const render = (): void => {
    const text = value.toFixed(decimals);
    valueText.textContent = text;
    element.setAttribute('aria-valuenow', text);
    element.style.setProperty('--fraction', String(range === 0 ? 0 : (value - min) / range));
  };

  if (options.disabledReason) {
    // It shows its value and takes no input, from the pointer or the keys.
    element.setAttribute('aria-disabled', 'true');
    element.setAttribute('data-tooltip', options.disabledReason);
    element.removeAttribute('tabindex');
    render();
    return element;
  }

  const change = (candidate: number): void => {
    const next = snap(candidate);
    if (next === value) {
      return;
    }
    value = next;
    render();
    options.onInput(value);
  };

  const valueAt = (clientX: number): number => {
    const bounds = element.getBoundingClientRect();
    return min + ((clientX - bounds.left) / bounds.width) * range;
  };

  let lastX = 0;

  element.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) {
      return;
    }
    element.setPointerCapture(event.pointerId);
    element.classList.add('is-dragging');
    lastX = event.clientX;
    raw = event.shiftKey ? value : valueAt(event.clientX);
    change(raw);
  });

  element.addEventListener('pointermove', (event) => {
    if (!element.hasPointerCapture(event.pointerId)) {
      return;
    }
    if (event.shiftKey) {
      // Fine mode moves relative to where the value is, a fraction as fast.
      const travelled = (event.clientX - lastX) / element.getBoundingClientRect().width;
      raw = Math.min(max, Math.max(min, raw + travelled * range * FINE_FACTOR));
    } else {
      raw = valueAt(event.clientX);
    }
    lastX = event.clientX;
    change(raw);
  });

  const release = (event: PointerEvent): void => {
    if (element.hasPointerCapture(event.pointerId)) {
      element.releasePointerCapture(event.pointerId);
    }
    element.classList.remove('is-dragging');
  };
  element.addEventListener('pointerup', release);
  element.addEventListener('pointercancel', release);

  element.addEventListener('dblclick', () => {
    change(options.defaultValue);
  });

  element.addEventListener('keydown', (event) => {
    const amount = step * (event.shiftKey ? COARSE_STEPS : 1);
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowUp':
        change(value + amount);
        break;
      case 'ArrowLeft':
      case 'ArrowDown':
        change(value - amount);
        break;
      case 'Home':
        change(min);
        break;
      case 'End':
        change(max);
        break;
      default:
        return;
    }
    event.preventDefault();
  });

  showers.set(element, (next) => {
    if (!element.classList.contains('is-dragging')) {
      value = snap(next);
      raw = value;
      render();
    }
  });
  render();
  return element;
}

/** How many digits follow the decimal point, so values print at step precision. */
function countDecimals(step: number): number {
  const [, fraction = ''] = String(step).split('.');
  return fraction.length;
}
