import type { ShaderHeader } from '../shaders/shader-header';
import { el } from './dom';

/**
 * Show what an effect does, how it works and its interview line. All three
 * come from the header comment of the shader itself.
 */
export function renderInfoPanel(container: HTMLElement, header: ShaderHeader): void {
  const block = (title: string, text: string): HTMLElement =>
    el('div', { class: 'info__block' }, [
      el('h3', { class: 'label', text: title }),
      el('p', { class: 'info__text', text }),
    ]);

  container.replaceChildren(
    el('div', { class: 'info' }, [
      el('h2', { class: 'info__title', text: header.name }),
      block('What it does', header.what),
      block('How it works', header.how),
      block('Interview line', header.interview),
    ]),
  );
}
