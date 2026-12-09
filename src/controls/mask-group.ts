import type { MaskSettings, Source } from '../stack/layer';
import { DEFAULT_MASK, MASK_CHANNELS } from '../stack/layer';
import { el } from '../ui/dom';
import { createChoice } from './choice';
import { createSlider, showSliderValue } from './slider';
import { createToggle } from './toggle';

/** One picture a layer's mask can be wired to, as the Mask group lists it. */
export interface MaskChoice {
  readonly label: string;
  /** Where the wire comes from, or null for no mask. */
  readonly source: Source | null;
}

/** What the Mask group shows for the selected layer. */
export interface MaskView {
  /** Everything the mask can be wired to without closing a loop, "None" first. */
  readonly choices: readonly MaskChoice[];
  /** The place of the wired picture in `choices`, 0 when there is no mask. */
  readonly current: number;
  /** Whether the wire carries a Mask field, which is always read by its amount. */
  readonly field: boolean;
  readonly settings: MaskSettings;
  /** Whether the preview shows this mask in place of the result. */
  readonly viewing: boolean;
}

export interface MaskGroupOptions {
  /** Wire the mask to a picture, or with null take the wire away. */
  readonly onSource: (source: Source | null) => void;
  readonly onSettings: (settings: MaskSettings) => void;
  /** Show the mask in the preview in place of the result, or stop. */
  readonly onView: (viewing: boolean) => void;
}

export interface MaskGroup {
  /** Show a layer's mask. Dragging a level leaves the rows as they are. */
  show(view: MaskView): void;
}

/**
 * The rows of the Mask group: which picture the layer is masked by, and
 * once it has one, how it is read (its channel, its invert and its levels)
 * and a switch that shows it in the preview.
 */
export function createMaskGroup(container: HTMLElement, options: MaskGroupOptions): MaskGroup {
  /** What the rows were last built from, leaving out the levels, which move in place. */
  let shown = '';
  let settings = DEFAULT_MASK;
  let low: HTMLElement | null = null;
  let high: HTMLElement | null = null;

  const change = (next: Partial<MaskSettings>): void => {
    options.onSettings({ ...settings, ...next });
  };

  const build = (view: MaskView): HTMLElement[] => {
    const source = createChoice({
      label: 'Mask',
      options: view.choices.map((choice) => choice.label),
      value: view.current,
      onInput: (index) => {
        options.onSource(view.choices[index]?.source ?? null);
      },
    });
    low = null;
    high = null;
    if (view.current === 0) {
      return [source, hint('The layer shows where the mask is bright and hides where it is dark.')];
    }
    // A Mask field holds its amount in red by its contract, so it has no
    // channel to choose.
    const channel = view.field
      ? []
      : [
          createChoice({
            label: 'Channel',
            options: MASK_CHANNELS.map((each) => each.label),
            value: MASK_CHANNELS.findIndex((each) => each.id === view.settings.channel),
            onInput: (index) => {
              change({ channel: MASK_CHANNELS[index]?.id ?? 'brightness' });
            },
          }),
        ];
    low = createSlider({
      label: 'Black point',
      min: 0,
      max: 1,
      step: 0.01,
      value: view.settings.low,
      defaultValue: DEFAULT_MASK.low,
      onInput: (value) => {
        change({ low: value });
      },
    });
    high = createSlider({
      label: 'White point',
      min: 0,
      max: 1,
      step: 0.01,
      value: view.settings.high,
      defaultValue: DEFAULT_MASK.high,
      onInput: (value) => {
        change({ high: value });
      },
    });
    return [
      source,
      ...channel,
      createToggle({
        label: 'Invert',
        value: view.settings.invert,
        onInput: (invert) => {
          change({ invert });
        },
      }),
      low,
      high,
      createToggle({ label: 'View mask', value: view.viewing, onInput: options.onView }),
    ];
  };

  return {
    show: (view) => {
      settings = view.settings;
      const next = JSON.stringify([
        view.choices.map((choice) => choice.label),
        view.current,
        view.field,
        view.settings.channel,
        view.settings.invert,
        view.viewing,
      ]);
      if (next !== shown) {
        shown = next;
        container.replaceChildren(...build(view));
        return;
      }
      // Moving one level can push the other, which then shows where it went.
      if (low && high) {
        showSliderValue(low, view.settings.low);
        showSliderValue(high, view.settings.high);
      }
    },
  };
}

function hint(text: string): HTMLElement {
  return el('p', { class: 'group-hint', text });
}
