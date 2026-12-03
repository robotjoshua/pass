import { el } from '../ui/dom';
import type { GraphNode, InputRef, OutputRef } from './graph-model';

/** A node's element, and each of its sockets by key. */
export interface NodeView {
  readonly element: HTMLElement;
  readonly sockets: ReadonlyMap<string, HTMLElement>;
}

/** The key of an output socket. Wires leave on the right, hence the arrow. */
export const outputKey = (ref: OutputRef): string => `${ref.node}>${ref.output}`;

/** The key of an input socket. */
export const inputKey = (ref: InputRef): string => `${ref.node}<${ref.input}`;

/**
 * Build one node: its title, then a row for each output with the socket on
 * the right edge, then a row for each input with the socket on the left.
 * `wired` holds the keys of the sockets that have a wire.
 */
export function createNodeView(node: GraphNode, wired: ReadonlySet<string>): NodeView {
  const sockets = new Map<string, HTMLElement>();

  const row = (
    kind: 'output' | 'input',
    label: string,
    key: string,
    data: Readonly<Record<string, string>>,
  ): HTMLElement => {
    const socket = el('span', { class: 'node__socket' });
    socket.classList.toggle('is-wired', wired.has(key));
    sockets.set(key, socket);
    return el('div', { class: `node__row node__row--${kind}`, attrs: data }, [
      el('span', { class: 'node__label', text: label }),
      socket,
    ]);
  };

  // The title is a button so a node can be reached and moved from the keyboard.
  const title = el('button', { class: 'node__title', text: node.title, attrs: { type: 'button' } });
  if (node.isLayer) {
    title.setAttribute('aria-pressed', String(node.selected));
  }

  const element = el('div', { class: 'node', attrs: { 'data-node': node.id } }, [
    title,
    ...node.outputs.map((label, output) =>
      row('output', label, outputKey({ node: node.id, output }), { 'data-output': String(output) }),
    ),
    ...node.inputs.map((input) =>
      row('input', input.label, inputKey({ node: node.id, input: input.name }), {
        'data-input': input.name,
      }),
    ),
  ]);
  element.classList.toggle('is-selected', node.selected);
  element.classList.toggle('is-bypassed', node.bypassed);
  return { element, sockets };
}
