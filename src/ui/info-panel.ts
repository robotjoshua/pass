import type { ShaderHeader } from '../shaders/shader-header';
import { el } from './dom';

/** One input or output of a layer, as the Info tab lists it. */
export interface InfoSocket {
  readonly label: string;
  /** A muted line under it: what it carries and, for an input, whether it is wired. */
  readonly detail: string;
}

/** What a layer reads, writes and keeps, worked out from its shader and its wires. */
export interface InfoPasses {
  readonly reads: readonly InfoSocket[];
  readonly writes: readonly InfoSocket[];
  /** What the layer keeps between frames, one line each, or nothing. */
  readonly keeps: readonly string[];
}

/**
 * Show what an effect does, how it works and its interview line, which come
 * from the header comment of the shader itself, then what it reads, writes
 * and keeps, so a field it needs and does not have is plain to see.
 */
export function renderInfoPanel(
  container: HTMLElement,
  header: ShaderHeader,
  passes: InfoPasses,
): void {
  const block = (title: string, text: string): HTMLElement =>
    el('div', { class: 'info__block' }, [
      el('h3', { class: 'label', text: title }),
      el('p', { class: 'info__text', text }),
    ]);
  const list = (title: string, sockets: readonly InfoSocket[]): HTMLElement =>
    el('div', { class: 'info__block' }, [
      el('h3', { class: 'label', text: title }),
      el(
        'ul',
        { class: 'info__list' },
        sockets.map((socket) =>
          el('li', { class: 'info__item' }, [
            el('span', { text: socket.label }),
            el('span', { class: 'info__detail', text: socket.detail }),
          ]),
        ),
      ),
    ]);

  container.replaceChildren(
    el('div', { class: 'info' }, [
      el('h2', { class: 'info__title', text: header.name }),
      block('What it does', header.what),
      block('How it works', header.how),
      block('Interview line', header.interview),
      list('Reads', passes.reads),
      list('Writes', passes.writes),
      ...(passes.keeps.length > 0 ? [block('Keeps', passes.keeps.join(' '))] : []),
    ]),
  );
}
