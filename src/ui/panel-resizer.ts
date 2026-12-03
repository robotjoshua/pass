import { el } from './dom';

export interface ResizerOptions {
  /** Which side of the app the panel sits on; it decides the drag direction. */
  readonly side: 'left' | 'right';
  readonly min: number;
  readonly max: number;
  readonly initial: number;
  readonly getWidth: () => number;
  /** Called continuously while the width changes. */
  readonly onResize: (width: number) => void;
  /** Called once when the user finishes, so the new width can be saved. */
  readonly onCommit: () => void;
}

/** Width change for one press of an arrow key. */
const KEY_STEP = 8;

/**
 * A drag handle for the inner edge of a side panel. Drag to resize,
 * double-click to restore the default width, or use the arrow keys.
 */
export function createResizer(options: ResizerOptions): HTMLElement {
  const handle = el('div', {
    class: 'resizer',
    attrs: {
      role: 'separator',
      tabindex: '0',
      'aria-orientation': 'vertical',
      'aria-label': `Resize ${options.side} panel`,
    },
  });

  // Dragging right widens the left panel and narrows the right one.
  const direction = options.side === 'left' ? 1 : -1;
  // Whole pixels only, so the panel edge always lands on the pixel grid.
  const clamp = (width: number): number =>
    Math.round(Math.min(options.max, Math.max(options.min, width)));

  let startX = 0;
  let startWidth = 0;

  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) {
      return;
    }
    startX = event.clientX;
    startWidth = options.getWidth();
    handle.setPointerCapture(event.pointerId);
    handle.classList.add('is-dragging');
  });

  handle.addEventListener('pointermove', (event) => {
    if (!handle.hasPointerCapture(event.pointerId)) {
      return;
    }
    options.onResize(clamp(startWidth + (event.clientX - startX) * direction));
  });

  const finish = (event: PointerEvent): void => {
    if (!handle.hasPointerCapture(event.pointerId)) {
      return;
    }
    handle.releasePointerCapture(event.pointerId);
    handle.classList.remove('is-dragging');
    options.onCommit();
  };
  handle.addEventListener('pointerup', finish);
  handle.addEventListener('pointercancel', finish);

  handle.addEventListener('dblclick', () => {
    options.onResize(options.initial);
    options.onCommit();
  });

  handle.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
      return;
    }
    const step = (event.key === 'ArrowRight' ? KEY_STEP : -KEY_STEP) * direction;
    options.onResize(clamp(options.getWidth() + step));
    options.onCommit();
    event.preventDefault();
  });

  return handle;
}
