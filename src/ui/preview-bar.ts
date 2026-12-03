import { createSlider } from '../controls/slider';
import { el } from './dom';

export interface PreviewBar {
  /** Show a one-line message, such as a media error. Pass '' to clear it. */
  setStatus(message: string): void;
  /** Show the size of the rendered frame in pixels. */
  setSize(width: number, height: number): void;
}

/**
 * Fill the strip under the preview: a message area, the progress slider that
 * drives transitions, and the frame size.
 */
export function createPreviewBar(
  container: HTMLElement,
  onProgress: (progress: number) => void,
): PreviewBar {
  const status = el('p', { class: 'preview__status', attrs: { role: 'status' } });
  const size = el('span', { class: 'preview__size' });
  const progress = createSlider({
    label: 'Progress',
    min: 0,
    max: 1,
    step: 0.01,
    value: 0,
    defaultValue: 0,
    onInput: onProgress,
  });
  progress.element.classList.add('preview__progress');

  container.append(status, progress.element, size);

  return {
    setStatus: (message) => {
      status.textContent = message;
    },
    setSize: (width, height) => {
      size.textContent = `${width} × ${height}`;
    },
  };
}
