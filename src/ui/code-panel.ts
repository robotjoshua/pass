import { el } from './dom';

/** Show a shader's source as read-only text. */
export function renderCodePanel(container: HTMLElement, source: string): void {
  container.replaceChildren(el('pre', { class: 'code-view', text: source }));
}
