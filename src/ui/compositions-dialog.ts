import type { Composition } from '../presets/composition-stack';
import { el } from './dom';
import { createDialogFrame } from './stack-dialogs';

export interface CompositionsDialogOptions {
  readonly compositions: readonly Composition[];
  /** The still of a composition, as a URL, or null when it has none yet. */
  readonly still: (composition: Composition) => string | null;
  /** Open a composition as a new stack. The dialog has closed by then. */
  readonly onOpen: (composition: Composition) => void;
}

/**
 * The Compositions dialog: the stacks that ship with PASS, each a few
 * library effects art-directed to work on each other. It has the build of
 * the Open dialog: a search field, then a row for each with a still, its
 * name, and how many layers it has and what it does. A click or Enter opens
 * one as a new, unsaved stack.
 */
export function openCompositionsDialog(options: CompositionsDialogOptions): void {
  const { dialog, body } = createDialogFrame('Compositions', true);
  const search = el('input', {
    class: 'text-field text-field--line',
    attrs: {
      type: 'search',
      placeholder: 'Search compositions',
      'aria-label': 'Search compositions',
      spellcheck: 'false',
      autocomplete: 'off',
    },
  });
  const list = el('div', {
    class: 'stacks',
    attrs: { role: 'listbox', 'aria-label': 'Compositions' },
  });
  const empty = el('p', { class: 'dialog__note', text: 'No composition matches that.' });
  body.append(search, list, empty);

  let shown: readonly Composition[] = [];
  let rows: HTMLElement[] = [];

  const open = (composition: Composition): void => {
    dialog.close();
    options.onOpen(composition);
  };

  const row = (composition: Composition): HTMLElement => {
    const url = options.still(composition);
    const still = el('div', { class: 'stacks__still' });
    if (url !== null) {
      still.append(el('img', { attrs: { src: url, alt: '' } }));
    }
    const count = composition.layers.length;
    const element = el(
      'div',
      {
        class: 'stacks__row',
        attrs: { role: 'option', tabindex: '-1', 'aria-selected': 'false' },
      },
      [
        still,
        el('div', { class: 'stacks__text' }, [
          el('span', { class: 'stacks__name', text: composition.name }),
          el('span', {
            class: 'stacks__meta',
            text: `${String(count)} ${count === 1 ? 'layer' : 'layers'} · ${composition.description}`,
          }),
        ]),
      ],
    );
    element.addEventListener('click', () => {
      open(composition);
    });
    return element;
  };

  const matches = (composition: Composition, query: string): boolean =>
    `${composition.name} ${composition.description}`.toLowerCase().includes(query);

  const show = (): void => {
    const query = search.value.trim().toLowerCase();
    shown = options.compositions.filter((composition) => matches(composition, query));
    rows = shown.map(row);
    list.replaceChildren(...rows);
    list.hidden = rows.length === 0;
    empty.hidden = rows.length > 0;
  };

  /** Move the keyboard through the rows, wrapping at the ends. */
  const step = (by: number): void => {
    if (rows.length === 0) {
      return;
    }
    const index = rows.findIndex((each) => each === document.activeElement);
    const next = index === -1 ? (by > 0 ? 0 : rows.length - 1) : index + by;
    rows[((next % rows.length) + rows.length) % rows.length]?.focus();
  };

  search.addEventListener('input', show);
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      step(event.key === 'ArrowDown' ? 1 : -1);
    } else if (event.key === 'Enter') {
      const focused = rows.findIndex((each) => each === document.activeElement);
      const composition = shown[focused === -1 && event.target === search ? 0 : focused];
      if (composition) {
        event.preventDefault();
        open(composition);
      }
    }
  });

  dialog.showModal();
  search.focus();
  show();
}
