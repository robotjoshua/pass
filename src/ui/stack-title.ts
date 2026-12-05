import { ChevronDown } from 'lucide';
import { el, icon } from './dom';

export interface StackTitle {
  readonly element: HTMLButtonElement;
  /** Show the stack's name, and whether it has changed since it was saved. */
  set(name: string, edited: boolean): void;
}

/**
 * The name of the stack being worked on, in the top bar after the wordmark,
 * with a muted "Edited" while it has changes that are not saved. It is the
 * button that opens the Stack menu, which `onOpen` builds, so the menu always
 * reflects the state at the moment it opens.
 */
export function createStackTitle(onOpen: (anchor: HTMLElement) => void): StackTitle {
  const name = el('span', { class: 'stack-title__name' });
  const edited = el('span', { class: 'stack-title__edited', text: 'Edited' });
  const chevron = icon(ChevronDown, 'small');
  chevron.classList.add('stack-title__chevron');
  const element = el(
    'button',
    {
      class: 'stack-title',
      attrs: { type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false' },
    },
    [name, edited, chevron],
  );
  element.addEventListener('click', () => {
    onOpen(element);
  });
  return {
    element,
    set: (text, isEdited) => {
      name.textContent = text;
      edited.hidden = !isEdited;
      element.setAttribute('aria-label', `Stack: ${text}${isEdited ? ', edited' : ''}`);
      document.title = `${text}${isEdited ? ' (edited)' : ''} · PASS`;
    },
  };
}
