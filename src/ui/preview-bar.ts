import { createSlider } from '../controls/slider';
import { el } from './dom';
import { stepDot } from './pipeline-step';

export interface PreviewBar {
  /** Show a one-line message, such as a media error. Pass '' to clear it. */
  setStatus(message: string): void;
  /** Show the size of the rendered frame in pixels. */
  setSize(width: number, height: number): void;
}

/**
 * Fill the strip under the preview: a message area, the progress slider that
 * drives transitions, and the frame size, which is what the output draws and
 * so carries the Output step's dot.
 */
export function createPreviewBar(
  container: HTMLElement,
  onProgress: (progress: number) => void,
): PreviewBar {
  const status = el('p', { class: 'preview__status', attrs: { role: 'status' } });
  const sizeText = el('span');
  const size = el('span', { class: 'preview__size' }, [stepDot('output'), sizeText]);
  const progress = createSlider({
    label: 'Progress',
    min: 0,
    max: 1,
    step: 0.01,
    value: 0,
    defaultValue: 0,
    onInput: onProgress,
  });
  progress.classList.add('preview__progress');

  container.append(status, progress, size);

  return {
    setStatus: (message) => {
      status.textContent = message;
    },
    setSize: (width, height) => {
      sizeText.textContent = `${width} × ${height}`;
    },
  };
}
