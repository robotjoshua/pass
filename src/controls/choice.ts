import { ChevronDown } from 'lucide';
import { el, icon } from '../ui/dom';
import type { MenuItem } from '../ui/menu';
import { openMenu } from '../ui/menu';

export interface ChoiceOptions {
  readonly label: string;
  /** The names of the choices. The value is a choice's place in this list, from 0. */
  readonly options: readonly string[];
  readonly value: number;
  readonly onInput: (value: number) => void;
  /**
   * One more item at the foot of the menu that does something instead of
   * being a choice, such as opening a file picker to add to the list.
   */
  readonly action?: { readonly label: string; readonly onSelect: () => void };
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
    const items: MenuItem[] = options.options.map((label, index) => ({
      label,
      checked: index === value,
      onSelect: () => {
        value = index;
        render();
        options.onInput(value);
      },
    }));
    if (options.action) {
      items.push({ separator: true }, options.action);
    }
    openMenu(element, items);
  });

  render();
  return element;
}
