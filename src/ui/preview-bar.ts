import { ListPlus, ListRestart } from 'lucide';
import { createSlider } from '../controls/slider';
import { el, iconButton } from './dom';
import type { PreviewView } from './layout-store';
import { stepDot } from './pipeline-step';
import { createSegmented } from './segmented';

export interface PreviewBarOptions {
  readonly onView: (view: PreviewView) => void;
  readonly onProgress: (progress: number) => void;
  /** Add the scratch to the stack as a new layer. */
  readonly onAddToStack: () => void;
  /** Write the scratch back to the layer it was opened from. */
  readonly onSaveToLayer: () => void;
}

export interface PreviewBar {
  /** Show a one-line message, such as a media error. Pass '' to clear it. */
  setStatus(message: string): void;
  /** Show the size of the rendered frame in pixels. */
  setSize(width: number, height: number): void;
  /** Show which view the preview is in, and the scratch's actions while it is the scratch. */
  setView(view: PreviewView): void;
  /**
   * Name the layer the scratch was opened from, which Save to layer writes
   * back to, or pass null when there is none and the action goes.
   */
  setOrigin(name: string | null): void;
  /**
   * Show or hide the Progress slider. While a timeline plays, each
   * transition's progress comes from it and the slider has nothing to set.
   */
  setProgressShown(shown: boolean): void;
}

/**
 * Fill the strip under the preview: the switch between the stack and the
 * scratch with the scratch's actions, a message area, the progress slider
 * that drives transitions when no timeline does, and the frame size, which is what the output
 * draws and so carries the Output step's dot.
 */
export function createPreviewBar(container: HTMLElement, options: PreviewBarOptions): PreviewBar {
  const views = createSegmented<PreviewView>({
    label: 'Preview',
    items: [
      { id: 'stack', label: 'Stack' },
      { id: 'scratch', label: 'Scratch' },
    ],
    value: 'stack',
    onChange: options.onView,
  });
  const addToStack = iconButton({
    icon: ListPlus,
    label: 'Add to stack',
    onClick: options.onAddToStack,
  });
  const saveToLayer = iconButton({
    icon: ListRestart,
    label: 'Save to layer',
    onClick: options.onSaveToLayer,
  });
  const actions = el('div', { class: 'preview__actions' }, [addToStack, saveToLayer]);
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
    onInput: options.onProgress,
  });
  progress.classList.add('preview__progress');

  container.append(views.element, actions, status, progress, size);

  let origin: string | null = null;
  let view: PreviewView = 'stack';
  const show = (): void => {
    actions.hidden = view !== 'scratch';
    saveToLayer.hidden = origin === null;
    const label = origin === null ? 'Save to layer' : `Save to ${origin}`;
    saveToLayer.setAttribute('aria-label', label);
    saveToLayer.dataset.tooltip = label;
  };
  show();

  return {
    setStatus: (message) => {
      status.textContent = message;
    },
    setSize: (width, height) => {
      sizeText.textContent = `${width} × ${height}`;
    },
    setView: (next) => {
      view = next;
      views.select(next);
      show();
    },
    setOrigin: (name) => {
      origin = name;
      show();
    },
    setProgressShown: (shown) => {
      progress.hidden = !shown;
    },
  };
}
