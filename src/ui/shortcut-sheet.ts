import { X } from 'lucide';
import { el, iconButton } from './dom';
import type { Shortcut } from './shortcuts';
import { shortcutKeys } from './shortcuts';

export interface ShortcutSheet {
  readonly open: () => void;
}

/**
 * A dialog listing every keyboard shortcut, grouped by area. It is built the
 * first time it opens, from whatever shortcuts are registered by then.
 */
export function createShortcutSheet(shortcuts: readonly Shortcut[]): ShortcutSheet {
  let dialog: HTMLDialogElement | null = null;

  const build = (): HTMLDialogElement => {
    const groups = new Map<string, Shortcut[]>();
    for (const shortcut of shortcuts) {
      const group = groups.get(shortcut.group) ?? [];
      group.push(shortcut);
      groups.set(shortcut.group, group);
    }

    const body = el('div', { class: 'dialog__body' });
    for (const [name, members] of groups) {
      body.append(
        el('div', { class: 'shortcut-group' }, [
          el('h3', { class: 'label', text: name }),
          ...members.map((shortcut) =>
            el('div', { class: 'shortcut' }, [
              el('span', { text: shortcut.description }),
              el(
                'span',
                { class: 'shortcut__keys' },
                shortcutKeys(shortcut).map((key) => el('kbd', { class: 'key', text: key })),
              ),
            ]),
          ),
        ]),
      );
    }

    const sheet = el('dialog', {
      class: 'dialog',
      attrs: { 'aria-labelledby': 'shortcuts-title' },
    });
    const header = el('header', { class: 'dialog__header' }, [
      el('h2', {
        class: 'dialog__title',
        text: 'Keyboard shortcuts',
        attrs: { id: 'shortcuts-title' },
      }),
      iconButton({
        icon: X,
        label: 'Close',
        onClick: () => {
          sheet.close();
        },
      }),
    ]);
    sheet.append(header, body);

    // A click on the dimmed area around the dialog lands on the dialog element
    // itself, not on its content, and closes it.
    sheet.addEventListener('click', (event) => {
      if (event.target === sheet) {
        sheet.close();
      }
    });

    document.body.append(sheet);
    return sheet;
  };

  return {
    open: () => {
      dialog ??= build();
      if (!dialog.open) {
        dialog.showModal();
      }
    },
  };
}
