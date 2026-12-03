import { el } from './dom';

export interface TabDefinition<T extends string> {
  readonly id: T;
  readonly label: string;
}

export interface Tabs<T extends string> {
  /** The row of tab buttons. */
  readonly list: HTMLElement;
  /** The content areas, in the same order as the tabs. */
  readonly panels: readonly HTMLElement[];
  /** The content area that belongs to a tab. */
  panel(id: T): HTMLElement;
  select(id: T): void;
}

/** A row of text tabs, each showing one content area at a time. */
export function createTabs<T extends string>(
  definitions: readonly TabDefinition<T>[],
  initial: T,
  onChange: (id: T) => void,
): Tabs<T> {
  const list = el('div', { class: 'tabs', attrs: { role: 'tablist' } });
  const buttons = new Map<T, HTMLButtonElement>();
  const panels = new Map<T, HTMLElement>();

  const show = (id: T): void => {
    for (const [tabId, button] of buttons) {
      const selected = tabId === id;
      button.setAttribute('aria-selected', String(selected));
      // Only the selected tab is in the tab order; arrow keys move between tabs.
      button.tabIndex = selected ? 0 : -1;
    }
    for (const [tabId, panel] of panels) {
      panel.hidden = tabId !== id;
    }
  };

  const select = (id: T): void => {
    show(id);
    onChange(id);
  };

  for (const { id, label } of definitions) {
    const button = el('button', {
      class: 'tab',
      text: label,
      attrs: { type: 'button', role: 'tab', id: `tab-${id}`, 'aria-controls': `panel-${id}` },
    });
    button.addEventListener('click', () => {
      select(id);
    });
    buttons.set(id, button);
    list.append(button);

    panels.set(
      id,
      el('div', {
        class: 'tab-panel',
        attrs: { role: 'tabpanel', id: `panel-${id}`, 'aria-labelledby': `tab-${id}` },
      }),
    );
  }

  list.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
      return;
    }
    const ids = definitions.map((definition) => definition.id);
    const current = ids.findIndex((id) => buttons.get(id) === document.activeElement);
    const step = event.key === 'ArrowRight' ? 1 : -1;
    const next = ids[(current + step + ids.length) % ids.length];
    if (next !== undefined) {
      select(next);
      buttons.get(next)?.focus();
    }
    event.preventDefault();
  });

  show(initial);

  return {
    list,
    panels: [...panels.values()],
    panel: (id) => {
      const panel = panels.get(id);
      if (!panel) {
        throw new Error(`Unknown tab: ${id}`);
      }
      return panel;
    },
    select,
  };
}
