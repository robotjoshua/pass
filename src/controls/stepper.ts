import type { IconNode } from 'lucide';
import { Minus, Plus } from 'lucide';
import { el, icon } from '../ui/dom';

export interface StepperOptions {
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly value: number;
  /** The value a double-click returns to. */
  readonly defaultValue: number;
  readonly onInput: (value: number) => void;
}

/** With shift held, an arrow key moves this many whole numbers. */
const COARSE_STEPS = 10;

/**
 * A whole-number control: its label on the left, then minus and plus buttons
 * and the value. The arrow keys step it, and a double-click on the label or
 * the value resets it to the default.
 */
export function createStepper(options: StepperOptions): HTMLElement {
  const { min, max } = options;
  let value = options.value;

  const valueText = el('span', { class: 'stepper__value' });
  const label = el('span', { class: 'control__label', text: options.label });

  const change = (candidate: number): void => {
    const next = Math.min(max, Math.max(min, Math.round(candidate)));
    if (next === value) {
      return;
    }
    value = next;
    render();
    options.onInput(value);
  };

  // The buttons are left out of the tab order: the stepper itself takes focus
  // and the arrow keys do the same job.
  const stepButton = (node: IconNode, name: string, amount: number): HTMLButtonElement => {
    const button = el(
      'button',
      { class: 'icon-button', attrs: { type: 'button', tabindex: '-1', 'aria-label': name } },
      [icon(node, 'small')],
    );
    button.addEventListener('click', () => {
      change(value + amount);
    });
    return button;
  };
  const decrease = stepButton(Minus, 'Decrease', -1);
  const increase = stepButton(Plus, 'Increase', 1);

  const element = el(
    'div',
    {
      class: 'control',
      attrs: {
        role: 'spinbutton',
        tabindex: '0',
        'aria-label': options.label,
        'aria-valuemin': String(min),
        'aria-valuemax': String(max),
      },
    },
    [label, el('div', { class: 'stepper' }, [decrease, increase, valueText])],
  );

  function render(): void {
    const text = String(value);
    valueText.textContent = text;
    element.setAttribute('aria-valuenow', text);
    decrease.disabled = value <= min;
    increase.disabled = value >= max;
  }

  const reset = (): void => {
    change(options.defaultValue);
  };
  label.addEventListener('dblclick', reset);
  valueText.addEventListener('dblclick', reset);

  element.addEventListener('keydown', (event) => {
    const amount = event.shiftKey ? COARSE_STEPS : 1;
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
