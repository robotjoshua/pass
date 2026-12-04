import { el } from './dom';

export interface SegmentedItem<T extends string> {
  readonly id: T;
  readonly label: string;
}

export interface SegmentedOptions<T extends string> {
  /** Names the group for screen readers. */
  readonly label: string;
  readonly items: readonly SegmentedItem<T>[];
  readonly value: T;
  readonly onChange: (value: T) => void;
}

export interface Segmented<T extends string> {
  readonly element: HTMLElement;
  /** Show another option as chosen, without calling `onChange`. */
  readonly select: (value: T) => void;
}

/**
 * A quiet text switch between a few options, such as Source and Compiled.
 * The chosen option is bright and the others are muted.
 */
export function createSegmented<T extends string>(options: SegmentedOptions<T>): Segmented<T> {
  const group = el('div', {
    class: 'segmented',
    attrs: { role: 'radiogroup', 'aria-label': options.label },
  });
  const buttons = new Map<T, HTMLButtonElement>();

  const show = (value: T): void => {
    for (const [id, button] of buttons) {
      const checked = id === value;
      button.setAttribute('aria-checked', String(checked));
      button.tabIndex = checked ? 0 : -1;
    }
  };

  for (const { id, label } of options.items) {
    const button = el('button', {
      class: 'segmented__item',
      text: label,
      attrs: { type: 'button', role: 'radio' },
    });
    button.addEventListener('click', () => {
      show(id);
      options.onChange(id);
    });
    buttons.set(id, button);
    group.append(button);
  }

  group.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
      return;
    }
    const ids = options.items.map((item) => item.id);
    const current = ids.findIndex((id) => buttons.get(id) === document.activeElement);
    const step = event.key === 'ArrowRight' ? 1 : -1;
    const next = ids[(current + step + ids.length) % ids.length];
    if (next !== undefined) {
      buttons.get(next)?.click();
      buttons.get(next)?.focus();
    }
    event.preventDefault();
  });

  show(options.value);
  return { element: group, select: show };
}
