import { Check } from 'lucide';
import { el, icon } from './dom';
import type { PipelineStep } from './pipeline-step';
import { markStep } from './pipeline-step';

export type MenuItem =
  | {
      readonly label: string;
      /**
       * Marks the item as the current choice, or not. An item that leaves it
       * out is an action rather than a choice.
       */
      readonly checked?: boolean;
      /** The keys that do the same, shown at the right. */
      readonly shortcut?: string;
      /** Shown faint and skipped, for an action that cannot be taken now. */
      readonly disabled?: boolean;
      /** The step of the pipeline the choice belongs to, whose colour its check takes. */
      readonly step?: PipelineStep;
      readonly onSelect: () => void;
    }
  | { readonly separator: true };

/** Space kept between the menu and the window edge. */
const MARGIN = 8;

/** The menu that is open now, if any. Only one can be open at a time. */
let active: { readonly anchor: HTMLElement; readonly close: () => void } | null = null;

/**
 * Open a menu under an element. Opening it again from the same element closes
 * it, so a menu button behaves as a toggle.
 */
export function openMenu(anchor: HTMLElement, items: readonly MenuItem[]): void {
  const reopening = active?.anchor === anchor;
  active?.close();
  if (reopening) {
    return;
  }

  const listeners = new AbortController();
  const { signal } = listeners;
  const menu = el('div', { class: 'menu', attrs: { role: 'menu' } });
  const buttons: HTMLButtonElement[] = [];

  const close = (): void => {
    listeners.abort();
    menu.remove();
    anchor.setAttribute('aria-expanded', 'false');
    active = null;
  };

  for (const item of items) {
    if ('separator' in item) {
      menu.append(el('div', { class: 'menu__separator', attrs: { role: 'separator' } }));
      continue;
    }
    const attrs: Record<string, string> =
      item.checked === undefined
        ? { type: 'button', role: 'menuitem', tabindex: '-1' }
        : {
            type: 'button',
            role: 'menuitemradio',
            tabindex: '-1',
            'aria-checked': String(item.checked),
          };
    const button = el('button', { class: 'menu__item', attrs }, [el('span', { text: item.label })]);
    if (item.checked === true) {
      button.append(icon(Check));
    }
    if (item.shortcut !== undefined) {
      button.append(el('span', { class: 'menu__shortcut', text: item.shortcut }));
    }
    if (item.disabled === true) {
      button.disabled = true;
      menu.append(button);
      continue;
    }
    if (item.step !== undefined) {
      markStep(button, item.step);
    }
    button.addEventListener('click', () => {
      close();
      anchor.focus();
      item.onSelect();
    });
    buttons.push(button);
    menu.append(button);
  }

  document.body.append(menu);
  anchor.setAttribute('aria-expanded', 'true');
  active = { anchor, close };

  // Place the menu under the anchor, kept inside the window.
  const bounds = anchor.getBoundingClientRect();
  const left = Math.min(bounds.left, window.innerWidth - menu.offsetWidth - MARGIN);
  const below = bounds.bottom + MARGIN / 2;
  const top =
    below + menu.offsetHeight > window.innerHeight
      ? bounds.top - MARGIN / 2 - menu.offsetHeight
      : below;
  menu.style.left = `${Math.round(Math.max(MARGIN, left))}px`;
  menu.style.top = `${Math.round(Math.max(MARGIN, top))}px`;

  const focusItem = (index: number): void => {
    const count = buttons.length;
    buttons[((index % count) + count) % count]?.focus();
  };
  focusItem(0);

  menu.addEventListener(
    'keydown',
    (event) => {
      const index = buttons.findIndex((button) => button === document.activeElement);
      switch (event.key) {
        case 'ArrowDown':
          focusItem(index + 1);
          break;
        case 'ArrowUp':
          focusItem(index - 1);
          break;
        case 'Home':
          focusItem(0);
          break;
        case 'End':
          focusItem(buttons.length - 1);
          break;
        case 'Escape':
        case 'Tab':
          close();
          anchor.focus();
          break;
        default:
          return;
      }
      event.preventDefault();
      event.stopPropagation();
    },
    { signal },
  );

  // A press anywhere outside the menu dismisses it. Presses on the anchor are
  // left to its own click handler, which toggles the menu.
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (
        event.target instanceof Node &&
        !menu.contains(event.target) &&
        !anchor.contains(event.target)
      ) {
        close();
      }
    },
    { signal, capture: true },
  );
  window.addEventListener('blur', close, { signal });
  window.addEventListener('resize', close, { signal });
}
