import { ChevronDown } from 'lucide';
import { el, icon } from './dom';

/** Remembers, by id, which folds the user has shut, so they stay shut between visits. */
export interface FoldMemory {
  isFolded(id: string): boolean;
  setFolded(id: string, folded: boolean): void;
}

export interface FoldButtonOptions {
  /** What the button folds, for screen readers: "settings of input A". */
  readonly what: string;
  readonly folded: boolean;
  readonly onToggle: (folded: boolean) => void;
}

/**
 * A 24px chevron button that shuts or opens what sits under a row, such as
 * the settings of an input. It sits in the row's gutter, under the chevron of
 * the section above, and turns sideways when shut, as a section's does.
 */
export function createFoldButton(options: FoldButtonOptions): HTMLButtonElement {
  const chevron = icon(ChevronDown, 'small');
  chevron.classList.add('fold-button__chevron');
  const button = el('button', { class: 'fold-button', attrs: { type: 'button' } }, [chevron]);

  let folded = options.folded;
  const apply = (): void => {
    button.setAttribute('aria-expanded', String(!folded));
    button.setAttribute('aria-label', `${folded ? 'Show' : 'Hide'} ${options.what}`);
    button.dataset.tooltip = folded ? 'Show settings' : 'Hide settings';
  };
  apply();

  button.addEventListener('click', () => {
    folded = !folded;
    apply();
    options.onToggle(folded);
  });
  return button;
}
