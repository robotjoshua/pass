import { ChevronDown } from 'lucide';
import { el, icon } from '../ui/dom';
import { openMenu } from '../ui/menu';

export interface ChoiceOptions {
  readonly label: string;
  /** The names of the choices. The value is a choice's place in this list, from 0. */
  readonly options: readonly string[];
  readonly value: number;
  readonly onInput: (value: number) => void;
}

/**
 * A control that picks one of a few named options: its label on the left and
 * the current choice on the right, which opens a menu of all of them.
 */
export function createChoice(options: ChoiceOptions): HTMLElement {
  let value = options.value;

  const name = el('span', { class: 'choice__value' });
  const chevron = icon(ChevronDown, 'small');
  chevron.classList.add('row__chevron');
  const element = el(
    'button',
    {
      class: 'control choice',
      attrs: { type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false' },
    },
    [el('span', { class: 'control__label', text: options.label }), name, chevron],
  );

  const render = (): void => {
    const current = options.options[value] ?? '';
    name.textContent = current;
    element.setAttribute('aria-label', `${options.label}: ${current}`);
  };

  element.addEventListener('click', () => {
    openMenu(
      element,
      options.options.map((label, index) => ({
        label,
        checked: index === value,
        onSelect: () => {
          value = index;
          render();
          options.onInput(value);
        },
      })),
    );
  });

  render();
  return element;
}
