import { el } from '../ui/dom';

/** One kind of node the menu offers, such as an effect from the library. */
export interface AddChoice {
  readonly id: string;
  readonly name: string;
}

/** The choices under one heading, in the order they are listed. */
export interface AddGroup {
  readonly title: string;
  readonly choices: readonly AddChoice[];
}

/** Space kept between the menu and the window edge. */
const MARGIN = 8;

/** Closes the menu that is open now, if any. Only one can be open at a time. */
let closeActive: (() => void) | null = null;

/**
 * Open the add menu with its top-left corner at a point on the page: a search
 * field over the choices, listed under their headings. Typing narrows the
 * list by name, the arrow keys move through what is left, Enter adds the
 * current choice and Escape closes the menu. Focus goes back to `returnTo`
 * when the menu closes without a choice.
 */
export function openAddMenu(
  at: { readonly x: number; readonly y: number },
  groups: readonly AddGroup[],
  onPick: (id: string) => void,
  returnTo: HTMLElement | null,
): void {
  closeActive?.();

  const listeners = new AbortController();
  const { signal } = listeners;
  const search = el('input', {
    class: 'text-field add-menu__search',
    attrs: {
      type: 'text',
      placeholder: 'Search effects',
      'aria-label': 'Search effects',
      autocomplete: 'off',
      spellcheck: 'false',
    },
  });
  const list = el('div', { class: 'add-menu__list', attrs: { role: 'listbox' } });
  const menu = el(
    'div',
    { class: 'menu add-menu', attrs: { role: 'dialog', 'aria-label': 'Add node' } },
    [search, list],
  );

  const items = groups.flatMap(({ title, choices }) => {
    const heading = el('div', { class: 'label add-menu__heading', text: title });
    return choices.map((choice) => {
      const item = el(
        'button',
        {
          class: 'menu__item add-menu__item',
          attrs: { type: 'button', role: 'option', tabindex: '-1', 'aria-selected': 'false' },
        },
        [el('span', { text: choice.name })],
      );
      return { choice, item, heading };
    });
  });

  /** The choices the search leaves, in the order they are listed. */
  let shown = items;
  let current = 0;

  const close = (): void => {
    listeners.abort();
    menu.remove();
    closeActive = null;
  };

  const pick = (id: string): void => {
    close();
    onPick(id);
  };

  const markCurrent = (index: number): void => {
    current = shown.length === 0 ? 0 : (index + shown.length) % shown.length;
    shown.forEach(({ item }, position) => {
      const isCurrent = position === current;
      item.classList.toggle('is-current', isCurrent);
      item.setAttribute('aria-selected', String(isCurrent));
      if (isCurrent) {
        item.scrollIntoView({ block: 'nearest' });
      }
    });
  };

  /** List the choices whose name holds the search text, each group under its heading. */
  const filter = (): void => {
    const query = search.value.trim().toLowerCase();
    shown = items.filter(({ choice }) => choice.name.toLowerCase().includes(query));
    const headings = new Set(shown.map(({ heading }) => heading));
    const rows: HTMLElement[] = [];
    for (const { item, heading } of shown) {
      if (headings.delete(heading)) {
        rows.push(heading);
      }
      rows.push(item);
    }
    list.replaceChildren(
      ...(rows.length > 0
        ? rows
        : [el('p', { class: 'add-menu__none', text: 'No effect has that name.' })]),
    );
    markCurrent(0);
  };

  for (const { choice, item } of items) {
    item.addEventListener('click', () => {
      pick(choice.id);
    });
    item.addEventListener('pointermove', () => {
      const index = shown.findIndex((entry) => entry.item === item);
      if (index !== current) {
        markCurrent(index);
      }
    });
  }

  search.addEventListener('input', filter, { signal });
  search.addEventListener(
    'keydown',
    (event) => {
      switch (event.key) {
        case 'ArrowDown':
          markCurrent(current + 1);
          break;
        case 'ArrowUp':
          markCurrent(current - 1);
          break;
        case 'Enter': {
          const choice = shown[current]?.choice;
          if (choice) {
            pick(choice.id);
          }
          break;
        }
        case 'Escape':
        case 'Tab':
          close();
          returnTo?.focus();
          break;
        default:
          return;
      }
      event.preventDefault();
      event.stopPropagation();
    },
    { signal },
  );

  // A press anywhere outside the menu dismisses it.
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (event.target instanceof Node && !menu.contains(event.target)) {
        close();
      }
    },
    { signal, capture: true },
  );
  window.addEventListener('blur', close, { signal });
  window.addEventListener('resize', close, { signal });

  filter();
  document.body.append(menu);
  closeActive = close;

  // Open at the point, moved back inside the window if it would leave it.
  const left = Math.min(at.x, window.innerWidth - menu.offsetWidth - MARGIN);
  const top = Math.min(at.y, window.innerHeight - menu.offsetHeight - MARGIN);
  menu.style.left = `${Math.round(Math.max(MARGIN, left))}px`;
  menu.style.top = `${Math.round(Math.max(MARGIN, top))}px`;
  search.focus();
}
