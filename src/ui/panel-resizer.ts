import { el } from './dom';

export interface ResizerOptions {
  /**
   * The way the handle is dragged to make its panel larger. The left panel
   * grows to the right, the right panel to the left, and a section at the
   * bottom of a panel grows upward.
   */
  readonly grows: 'right' | 'left' | 'up';
  /** Names what the handle resizes, for screen readers. */
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly initial: number;
  readonly getSize: () => number;
  /** Called continuously while the size changes. */
  readonly onResize: (size: number) => void;
  /** Called once when the user finishes, so the new size can be saved. */
  readonly onCommit: () => void;
}

/** Size change for one press of an arrow key. */
const KEY_STEP = 8;

/**
 * A drag handle for the edge of a panel or section. Drag to resize,
 * double-click to restore the default size, or use the arrow keys.
 */
export function createResizer(options: ResizerOptions): HTMLElement {
  const vertical = options.grows === 'up';
  const handle = el('div', {
    class: vertical ? 'resizer resizer--row' : 'resizer',
    attrs: {
      role: 'separator',
      tabindex: '0',
      // A separator's orientation is that of its line, which is across the drag.
      'aria-orientation': vertical ? 'horizontal' : 'vertical',
      'aria-label': options.label,
    },
  });

  // Screen positions count rightward and downward, so growing to the left or
  // upward means the size rises as the position falls.
  const direction = options.grows === 'right' ? 1 : -1;
  const position = (event: PointerEvent): number => (vertical ? event.clientY : event.clientX);
  // Whole pixels only, so the edge always lands on the pixel grid.
  const clamp = (size: number): number =>
    Math.round(Math.min(options.max, Math.max(options.min, size)));

  let startPosition = 0;
  let startSize = 0;

  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) {
      return;
    }
    startPosition = position(event);
    startSize = options.getSize();
    handle.setPointerCapture(event.pointerId);
    handle.classList.add('is-dragging');
  });

  handle.addEventListener('pointermove', (event) => {
    if (!handle.hasPointerCapture(event.pointerId)) {
      return;
    }
    options.onResize(clamp(startSize + (position(event) - startPosition) * direction));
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

  const [shrinkKey, growKey] = vertical
    ? ['ArrowDown', 'ArrowUp']
    : options.grows === 'right'
      ? ['ArrowLeft', 'ArrowRight']
      : ['ArrowRight', 'ArrowLeft'];
  handle.addEventListener('keydown', (event) => {
    if (event.key !== shrinkKey && event.key !== growKey) {
      return;
    }
    const step = event.key === growKey ? KEY_STEP : -KEY_STEP;
    options.onResize(clamp(options.getSize() + step));
    options.onCommit();
    event.preventDefault();
  });

  return handle;
}
