import { el } from './dom';

export interface StackPanel {
  /** Show the layers of the stack, top first, and mark the selected one. */
  setLayers(names: readonly string[], selectedIndex: number): void;
}

/** The list of effect layers. Each layer is one render pass. */
export function createStackPanel(container: HTMLElement): StackPanel {
  const list = el('div', { attrs: { role: 'listbox', 'aria-label': 'Effect stack' } });
  container.append(list);

  return {
    setLayers: (names, selectedIndex) => {
      list.replaceChildren(
        ...names.map((name, index) => {
          const selected = index === selectedIndex;
          return el(
            'div',
            {
              class: selected ? 'row is-selected' : 'row',
              attrs: { role: 'option', 'aria-selected': String(selected) },
            },
            [el('span', { class: 'row__name', text: name })],
          );
        }),
      );
    },
  };
}
