import { el } from './dom';

/**
 * The steps a picture goes through on its way to the screen, in order. Each
 * has a colour (`--color-step-*`), and a part of the interface that belongs
 * to one step carries it as a marker, so the panels read in the same order
 * as the pipeline.
 */
export type PipelineStep = 'load' | 'upload' | 'fit' | 'effects' | 'output';

/**
 * Mark an element as belonging to a step. The element and everything inside
 * it can then use `var(--step)` for that step's colour.
 */
export function markStep(element: Element, step: PipelineStep): void {
  element.setAttribute('data-step', step);
}

/** A small dot in a step's colour, set beside the title of what belongs to it. */
export function stepDot(step: PipelineStep): HTMLElement {
  const dot = el('span', { class: 'step-dot', attrs: { 'aria-hidden': 'true' } });
  markStep(dot, step);
  return dot;
}
