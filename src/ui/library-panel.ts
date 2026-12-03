import { Plus } from 'lucide';
import { CATEGORIES } from '../presets/effect-meta';
import type { Effect } from '../shaders/effects';
import { el, icon } from './dom';

export interface LibraryPanelOptions {
  readonly effects: readonly Effect[];
  /** An effect was chosen to be added to the stack. */
  readonly onAdd: (effect: Effect) => void;
}

/**
 * The effect library: every effect PASS ships with, under its category.
 * Clicking one adds it to the stack after the selected layer.
 */
export function createLibraryPanel(container: HTMLElement, options: LibraryPanelOptions): void {
  const groups = CATEGORIES.flatMap((category) => {
    const effects = options.effects.filter((effect) => effect.category === category);
    if (effects.length === 0) {
      return [];
    }
    const heading = el('h3', { class: 'label library__category', text: category });
    const rows = effects.map((effect) => {
      const add = icon(Plus, 'small');
      add.classList.add('row__chevron', 'library__add');
      const row = el(
        'button',
        { class: 'row', attrs: { type: 'button', 'aria-label': `Add ${effect.name}` } },
        [el('span', { class: 'row__name', text: effect.name }), add],
      );
      row.addEventListener('click', () => {
        options.onAdd(effect);
      });
      return row;
    });
    return [el('div', { class: 'library__group' }, [heading, ...rows])];
  });

  container.append(el('div', { class: 'library' }, groups));
}
