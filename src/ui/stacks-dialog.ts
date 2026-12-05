import { Copy, Pencil, Trash2 } from 'lucide';
import type { StackListing } from '../presets/stack-folder';
import { el, iconButton } from './dom';
import { createDialogFrame, dialogButton } from './stack-dialogs';

export interface StacksDialogOptions {
  /** The name of the folder the stacks are in. */
  readonly folder: string;
  /** The stack open now, which the list marks, or null. */
  readonly current: string | null;
  readonly list: () => Promise<StackListing[]>;
  readonly preview: (name: string) => Promise<Blob | null>;
  /** Open a stack. The dialog has closed by then. */
  readonly onOpen: (name: string) => void;
  /** Ask for a new name and rename the stack. Resolves once done or given up. */
  readonly onRename: (name: string) => Promise<void>;
  readonly onDuplicate: (name: string) => Promise<void>;
  readonly onDelete: (name: string) => Promise<void>;
  /** Ask for another folder. Resolves true if one was chosen. */
  readonly onChangeFolder: () => Promise<boolean>;
}

const DAY = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
const DAY_AND_YEAR = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const TIME = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

/** When a stack was saved, as briefly as is clear: a time today, a date this year, else a full date. */
function describeSaved(saved: number): string {
  const date = new Date(saved);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return `saved ${TIME.format(date)}`;
  }
  return `saved ${(date.getFullYear() === now.getFullYear() ? DAY : DAY_AND_YEAR).format(date)}`;
}

/**
 * The Open dialog: the stacks in the folder, most recently saved first, each
 * with a still of its preview, its name, and how many layers it has and when
 * it was saved. A search field narrows the list. A click or Enter opens a
 * stack; Rename, Duplicate and Delete show on the row in use, and Delete
 * asks once more in the row itself.
 */
export function openStacksDialog(options: StacksDialogOptions): void {
  const { dialog, body } = createDialogFrame('Open stack', true);
  const search = el('input', {
    class: 'text-field text-field--line',
    attrs: {
      type: 'search',
      placeholder: 'Search stacks',
      'aria-label': 'Search stacks',
      spellcheck: 'false',
      autocomplete: 'off',
    },
  });
  const list = el('div', { class: 'stacks', attrs: { role: 'listbox', 'aria-label': 'Stacks' } });
  const empty = el('p', { class: 'dialog__note' });
  const folderName = el('span', { class: 'stacks__folder', text: `In ${options.folder}` });
  body.append(
    search,
    list,
    empty,
    el('div', { class: 'stacks__footer' }, [
      folderName,
      dialogButton('Change folder…', 'secondary', () => {
        void options.onChangeFolder().then((changed) => {
          if (changed) {
            dialog.close();
          }
        });
      }),
    ]),
  );

  /** Object URLs of the stills shown, released when the dialog closes. */
  const urls: string[] = [];
  dialog.addEventListener('close', () => {
    for (const url of urls) {
      URL.revokeObjectURL(url);
    }
  });
  let listings: StackListing[] = [];
  let rows: HTMLElement[] = [];

  const open = (name: string): void => {
    dialog.close();
    options.onOpen(name);
  };

  const row = (listing: StackListing): HTMLElement => {
    const still = el('div', { class: 'stacks__still' });
    void options.preview(listing.name).then((blob) => {
      if (blob) {
        const url = URL.createObjectURL(blob);
        urls.push(url);
        still.append(el('img', { attrs: { src: url, alt: '' } }));
      }
    });
    const layers = `${String(listing.layers)} ${listing.layers === 1 ? 'layer' : 'layers'}`;
    const meta = [layers, describeSaved(listing.saved)];
    if (listing.name === options.current) {
      meta.push('open now');
    }
    const actions = el('div', { class: 'stacks__actions' }, [
      iconButton({
        icon: Pencil,
        label: 'Rename',
        onClick: () => {
          void options.onRename(listing.name).then(refresh);
        },
      }),
      iconButton({
        icon: Copy,
        label: 'Duplicate',
        onClick: () => {
          void options.onDuplicate(listing.name).then(refresh);
        },
      }),
      iconButton({
        icon: Trash2,
        label: 'Delete',
        onClick: () => {
          confirmDelete();
        },
      }),
    ]);
    const element = el(
      'div',
      {
        class: 'stacks__row',
        attrs: { role: 'option', tabindex: '-1', 'aria-selected': 'false' },
      },
      [
        still,
        el('div', { class: 'stacks__text' }, [
          el('span', { class: 'stacks__name', text: listing.name }),
          el('span', { class: 'stacks__meta', text: meta.join(' · ') }),
        ]),
        actions,
      ],
    );
    /** Ask in the row itself before deleting: the folder is gone for good. */
    const confirmDelete = (): void => {
      actions.replaceChildren(
        el('span', { class: 'stacks__ask', text: 'Delete for good?' }),
        dialogButton('Cancel', 'secondary', () => {
          void refresh();
        }),
        dialogButton('Delete', 'secondary', () => {
          void options.onDelete(listing.name).then(refresh);
        }),
      );
      element.classList.add('is-asking');
    };
    // The buttons at the right act on the stack without opening it. Delete
    // swaps them for its question while its click is still on the way up,
    // so the test is whether a button was clicked, not where it is now.
    element.addEventListener('click', (event) => {
      if (!(event.target instanceof Element && event.target.closest('button'))) {
        open(listing.name);
      }
    });
    element.addEventListener('keydown', (event) => {
      if (event.key === 'Delete') {
        event.preventDefault();
        confirmDelete();
      }
    });
    return element;
  };

  const show = (): void => {
    const query = search.value.trim().toLowerCase();
    const shown = listings.filter((listing) => listing.name.toLowerCase().includes(query));
    rows = shown.map(row);
    list.replaceChildren(...rows);
    list.hidden = rows.length === 0;
    empty.hidden = rows.length > 0;
    empty.textContent =
      listings.length === 0
        ? 'No saved stacks here yet. Save the one you are working on to start.'
        : 'No stack has that in its name.';
  };

  const refresh = async (): Promise<void> => {
    listings = await options.list();
    show();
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
      const focused = rows.find((each) => each === document.activeElement);
      const index = focused ? rows.indexOf(focused) : event.target === search ? 0 : -1;
      const query = search.value.trim().toLowerCase();
      const name = listings.filter((listing) => listing.name.toLowerCase().includes(query))[index]
        ?.name;
      if (name !== undefined && !rows[index]?.classList.contains('is-asking')) {
        event.preventDefault();
        open(name);
      }
    }
  });

  dialog.showModal();
  search.focus();
  void refresh();
}
