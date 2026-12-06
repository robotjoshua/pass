import { el } from './dom';

export interface CompareOverlay {
  /** Show the split at a place, 0-1 from the left, or hide it with null. */
  show(split: number | null): void;
}

/**
 * The line over the preview while input A is compared with the result: input
 * A to its left, the result to its right, each side named in a small
 * caption. The renderer draws the two pictures; this only marks the split
 * and lets it be dragged, reporting each new place through `onMove`. It sits
 * just over `canvas`, the topmost picture in `stage`, and under anything
 * after it, such as the editor in overlay mode.
 */
export function createCompareOverlay(
  stage: HTMLElement,
  canvas: HTMLElement,
  onMove: (split: number) => void,
): CompareOverlay {
  const line = el('div', { class: 'compare__line' });
  const before = el('span', {
    class: 'compare__caption compare__caption--before',
    text: 'Input A',
  });
  const after = el('span', { class: 'compare__caption compare__caption--after', text: 'Result' });
  const overlay = el(
    'div',
    {
      class: 'compare',
      attrs: { role: 'slider', 'aria-label': 'Comparison split', tabindex: '0' },
    },
    [line, before, after],
  );
  overlay.hidden = true;
  canvas.after(overlay);

  let split = 0.5;
  const place = (next: number): void => {
    split = Math.min(1, Math.max(0, next));
    line.style.left = `${(split * 100).toFixed(3)}%`;
    overlay.setAttribute('aria-valuenow', split.toFixed(2));
  };

  // Dragging anywhere over the preview moves the split, so the line need
  // not be caught exactly.
  const follow = (event: PointerEvent): void => {
    const bounds = stage.getBoundingClientRect();
    place((event.clientX - bounds.left) / bounds.width);
    onMove(split);
  };
  overlay.addEventListener('pointerdown', (event) => {
    overlay.setPointerCapture(event.pointerId);
    follow(event);
  });
  overlay.addEventListener('pointermove', (event) => {
    if (overlay.hasPointerCapture(event.pointerId)) {
      follow(event);
    }
  });
  overlay.addEventListener('keydown', (event) => {
    const steps: Record<string, number> = { ArrowLeft: -0.05, ArrowRight: 0.05 };
    const by = steps[event.key];
    if (by !== undefined) {
      event.preventDefault();
      place(split + (event.shiftKey ? by / 10 : by));
      onMove(split);
    }
  });

  return {
    show: (next) => {
      overlay.hidden = next === null;
      if (next !== null) {
        place(next);
      }
    },
  };
}
