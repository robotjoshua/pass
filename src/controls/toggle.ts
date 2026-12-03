import { el } from '../ui/dom';

export interface ToggleOptions {
  readonly label: string;
  readonly value: boolean;
  readonly onInput: (value: boolean) => void;
}

/**
 * An on/off switch with its label on the left. The whole row is the button,
 * so the label is as easy to hit as the switch.
 */
export function createToggle(options: ToggleOptions): HTMLElement {
  let value = options.value;

  const element = el(
    'button',
    { class: 'control toggle', attrs: { type: 'button', role: 'switch' } },
    [
      el('span', { class: 'control__label', text: options.label }),
      el('span', { class: 'toggle__track' }, [el('span', { class: 'toggle__thumb' })]),
    ],
  );

  const render = (): void => {
    element.setAttribute('aria-checked', String(value));
  };

  element.addEventListener('click', () => {
    value = !value;
    render();
    options.onInput(value);
  });

  render();
  return element;
}
