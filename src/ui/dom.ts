import type { IconNode } from 'lucide';
import { createElement } from 'lucide';

type Child = Node | string;

export interface ElementOptions {
  readonly class?: string;
  readonly text?: string;
  readonly attrs?: Readonly<Record<string, string>>;
}

/** Create an element with a class, text, attributes and children in one call. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options: ElementOptions = {},
  children: readonly Child[] = [],
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (options.class !== undefined) {
    element.className = options.class;
  }
  if (options.text !== undefined) {
    element.textContent = options.text;
  }
  for (const [name, value] of Object.entries(options.attrs ?? {})) {
    element.setAttribute(name, value);
  }
  element.append(...children);
  return element;
}

/** Create a Lucide icon. Its size and stroke come from the `.icon` class. */
export function icon(node: IconNode, size: 'regular' | 'small' = 'regular'): SVGElement {
  return createElement(node, {
    class: size === 'small' ? 'icon icon--small' : 'icon',
    'aria-hidden': 'true',
  });
}

export interface IconButtonOptions {
  readonly icon: IconNode;
  /** Names the action for screen readers and the tooltip. */
  readonly label: string;
  /** Key shown beside the label in the tooltip. */
  readonly shortcut?: string;
  readonly onClick: () => void;
}

/** A square button that shows only an icon, with its name in a tooltip. */
export function iconButton(options: IconButtonOptions): HTMLButtonElement {
  const attrs: Record<string, string> = {
    type: 'button',
    'aria-label': options.label,
    'data-tooltip': options.label,
  };
  if (options.shortcut !== undefined) {
    attrs['data-shortcut'] = options.shortcut;
  }
  const button = el('button', { class: 'icon-button', attrs }, [icon(options.icon)]);
  button.addEventListener('click', options.onClick);
  return button;
}

/** One line of text for a panel or section that has nothing to show. */
export function emptyState(text: string): HTMLParagraphElement {
  return el('p', { class: 'empty', text });
}
