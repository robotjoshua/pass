import {
  ChevronDown,
  Columns2,
  Dices,
  ListPlus,
  ListRestart,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  StepForward,
} from 'lucide';
import { createSlider } from '../controls/slider';
import { el, icon, iconButton } from './dom';
import { openMenu } from './menu';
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
  /** Hold time where it is, or let it run again. */
  readonly onHold: (held: boolean) => void;
  /** Move held time on by one tick, a sixtieth of a second. */
  readonly onStep: () => void;
  /** Start time and every simulation again. */
  readonly onRestart: () => void;
  /** Give every layer with a seed a new one, which grows a different system. */
  readonly onReseed: () => void;
  /** Show input A beside the result, or stop. */
  readonly onCompare: (compare: boolean) => void;
  /** Show the preview on the whole screen, or leave it. */
  readonly onFullscreen: () => void;
  /** The fields that can be inspected now, for the field view's menu. */
  readonly fields: () => readonly FieldChoice[];
  /** Show a field in place of the result, by its id, or null for the result. */
  readonly onField: (id: string | null) => void;
}

/** A field the field view can show: a node output that carries a quantity. */
export interface FieldChoice {
  /** Names the output: the layer's id and the output's number. */
  readonly id: string;
  /** What the menu calls it, as `Mycelium · Density`. */
  readonly label: string;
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
  /** Show whether time is held, which the step button needs. */
  setHeld(held: boolean): void;
  /** Show whether input A is shown beside the result. */
  setCompare(compare: boolean): void;
  /** Show whether the preview fills the screen. */
  setFullscreen(fullscreen: boolean): void;
  /** Name what the preview shows: a field's label, or null for the result. */
  setField(label: string | null): void;
  /** Let the seed button act, or not, as some layer has a seed or none does. */
  setSeedable(seedable: boolean): void;
}

/**
 * Fill the strip under the preview: the switch between the stack and the
 * scratch with the scratch's actions, a message area, the progress slider
 * that drives transitions when no timeline does, the controls of time (hold,
 * step, restart, reseed), what the preview shows (the result or a field,
 * beside input A or not, on the whole screen or not), and the frame size,
 * which is what the output draws and so carries the Output step's dot.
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

  // Time: hold it, step it while held, start it again, and reseed.
  let held = false;
  const hold = iconButton({
    icon: Pause,
    label: 'Hold time',
    shortcut: 'Space',
    onClick: () => {
      options.onHold(!held);
    },
  });
  const step = iconButton({
    icon: StepForward,
    label: 'Step one tick',
    shortcut: '.',
    onClick: options.onStep,
  });
  const restart = iconButton({
    icon: RotateCcw,
    label: 'Restart',
    shortcut: 'R',
    onClick: options.onRestart,
  });
  const reseed = iconButton({
    icon: Dices,
    label: 'New seed',
    shortcut: 'Shift R',
    onClick: options.onReseed,
  });
  const time = el('div', { class: 'preview__actions' }, [hold, step, restart, reseed]);

  // What the preview shows: the result, or a field drawn so it can be read.
  const fieldText = el('span', { text: 'Result' });
  const field = el(
    'button',
    {
      class: 'menu-button preview__field',
      attrs: {
        type: 'button',
        'aria-haspopup': 'menu',
        'aria-expanded': 'false',
        'aria-label': 'Field view',
        'data-tooltip': 'Field view',
        'data-shortcut': 'V',
      },
    },
    [fieldText, icon(ChevronDown, 'small')],
  );
  let fieldLabel: string | null = null;
  field.addEventListener('click', () => {
    const choices = options.fields();
    openMenu(field, [
      {
        label: 'Result',
        checked: fieldLabel === null,
        onSelect: () => {
          options.onField(null);
        },
      },
      ...(choices.length > 0 ? [{ separator: true as const }] : []),
      ...choices.map((choice) => ({
        label: choice.label,
        checked: choice.label === fieldLabel,
        onSelect: () => {
          options.onField(choice.id);
        },
      })),
    ]);
  });

  let comparing = false;
  const compare = iconButton({
    icon: Columns2,
    label: 'Compare with input A',
    shortcut: 'C',
    onClick: () => {
      options.onCompare(!comparing);
    },
  });
  const fullscreen = iconButton({
    icon: Maximize,
    label: 'Full screen',
    shortcut: 'F',
    onClick: options.onFullscreen,
  });
  const view = el('div', { class: 'preview__actions' }, [field, compare, fullscreen]);

  container.append(views.element, actions, status, progress, time, view, size);

  let origin: string | null = null;
  let shown: PreviewView = 'stack';
  const show = (): void => {
    actions.hidden = shown !== 'scratch';
    step.disabled = !held;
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
      shown = next;
      views.select(next);
      show();
    },
    setOrigin: (name) => {
      origin = name;
      show();
    },
    setProgressShown: (visible) => {
      progress.hidden = !visible;
    },
    setHeld: (next) => {
      held = next;
      const label = held ? 'Run time' : 'Hold time';
      hold.replaceChildren(icon(held ? Play : Pause));
      hold.setAttribute('aria-label', label);
      hold.dataset.tooltip = label;
      show();
    },
    setCompare: (next) => {
      comparing = next;
      compare.setAttribute('aria-pressed', String(next));
    },
    setFullscreen: (next) => {
      const label = next ? 'Leave full screen' : 'Full screen';
      fullscreen.replaceChildren(icon(next ? Minimize : Maximize));
      fullscreen.setAttribute('aria-label', label);
      fullscreen.dataset.tooltip = label;
    },
    setField: (label) => {
      fieldLabel = label;
      fieldText.textContent = label ?? 'Result';
    },
    setSeedable: (seedable) => {
      reseed.disabled = !seedable;
    },
  };
}
