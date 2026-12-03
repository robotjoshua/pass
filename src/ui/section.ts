import { ChevronDown } from 'lucide';
import { el, icon } from './dom';

export interface SectionOptions {
  readonly title: string;
  readonly collapsed: boolean;
  readonly onToggle: (collapsed: boolean) => void;
}

/**
 * How tall a section is. `content` is as tall as what it holds. `fill` takes
 * the height its neighbours leave and scrolls inside it. `sized` has a height
 * of its own, which the user sets, and scrolls inside it too.
 */
export type SectionSizing = 'content' | 'fill' | 'sized';

export interface Section {
  readonly element: HTMLElement;
  /** Where the section's content goes. */
  readonly body: HTMLElement;
}

/** A titled group in a panel that folds away when its header is clicked. */
export function createSection(options: SectionOptions): Section {
  const chevron = icon(ChevronDown, 'small');
  chevron.classList.add('section__chevron');

  const header = el('button', { class: 'section__header', attrs: { type: 'button' } }, [
    chevron,
    el('span', { class: 'label', text: options.title }),
  ]);
  const body = el('div', { class: 'section__body' });

  const apply = (collapsed: boolean): void => {
    header.setAttribute('aria-expanded', String(!collapsed));
    body.hidden = collapsed;
  };
  apply(options.collapsed);

  header.addEventListener('click', () => {
    const collapsed = !body.hidden;
    apply(collapsed);
    options.onToggle(collapsed);
  });

  return { element: el('section', { class: 'section' }, [header, body]), body };
}
