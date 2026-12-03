import { el } from '../ui/dom';

export interface ScrubberOptions {
  /** Names the value for screen readers. */
  readonly label: string;
  readonly min: number;
  readonly max: number;
  /** How much the value changes for each pixel dragged or key pressed. */
  readonly step: number;
  readonly value: number;
  /** The value a double-click returns to. */
  readonly defaultValue: number;
  /** Turn a value into the text that is shown. */
  readonly format: (value: number) => string;
  readonly onInput: (value: number) => void;
}

/** With shift held, the pointer has to travel this many times further. */
const FINE_FACTOR = 0.1;

/** With shift held, an arrow key moves this many steps. */
const COARSE_STEPS = 10;

/**
 * A number that is changed by dragging sideways on it, for places too small
 * for a slider. Hold shift for fine adjustment and double-click to reset.
 */
export function createScrubber(options: ScrubberOptions): HTMLElement {
  const { min, max, step } = options;
  let value = options.value;
  // The position while dragging, before it is rounded to a step, so slow
  // drags add up instead of being rounded away.
  let raw = value;
  let lastX = 0;

  const element = el('div', {
    class: 'scrubber',
    attrs: {
      role: 'slider',
      tabindex: '0',
      'aria-label': options.label,
      'aria-valuemin': String(min),
      'aria-valuemax': String(max),
    },
  });

  const render = (): void => {
    element.textContent = options.format(value);
    element.setAttribute('aria-valuenow', String(value));
  };

  const change = (candidate: number): void => {
    const stepped = Math.round(candidate / step) * step;
    // Rounding to a step leaves float noise such as 0.30000000000000004.
    const next = Number(Math.min(max, Math.max(min, stepped)).toFixed(6));
    if (next === value) {
      return;
    }
    value = next;
    render();
    options.onInput(value);
  };

  element.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) {
      return;
    }
    element.setPointerCapture(event.pointerId);
    element.classList.add('is-dragging');
    lastX = event.clientX;
    raw = value;
  });

  element.addEventListener('pointermove', (event) => {
    if (!element.hasPointerCapture(event.pointerId)) {
      return;
    }
    const travelled = event.clientX - lastX;
    lastX = event.clientX;
    raw = Math.min(max, Math.max(min, raw + travelled * step * (event.shiftKey ? FINE_FACTOR : 1)));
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

  render();
  return element;
}
