import { ChevronDown } from 'lucide';
import type { Preset } from '../presets/effect-meta';
import { bindingsFromJson } from '../presets/json-values';
import type { UniformBinding } from '../renderer/uniforms';
import { el, icon } from '../ui/dom';
import { openMenu } from '../ui/menu';
import type { UniformSpec } from './uniform-spec';
import { resolveBindings } from './uniform-values';

export interface PresetMenuOptions {
  readonly specs: readonly UniformSpec[];
  /**
   * The presets the effect ships with. "Default" is offered as well, unless
   * one of them is already the effect as its shader declares it.
   */
  readonly presets: readonly Preset[];
  /**
   * A preset was chosen. The values are the ones it moves away from the
   * shader's defaults, by uniform name; every other control returns to default.
   */
  readonly onPick: (values: ReadonlyMap<string, UniformBinding>) => void;
}

export interface PresetMenu {
  readonly element: HTMLElement;
  /** Show which preset, if any, the current values of the controls match. */
  setValues(bindings: readonly UniformBinding[]): void;
}

/** A preset as the menu offers it. */
interface Choice {
  readonly name: string;
  /** The values it moves away from the shader's defaults. */
  readonly values: ReadonlyMap<string, UniformBinding>;
  /** Every control's value with the preset applied, as comparable text. */
  readonly print: string;
}

/** The name shown when the controls match no preset. */
const CUSTOM = 'Custom';

/** One comparable piece of text for a full set of control values. */
function fingerprint(bindings: readonly UniformBinding[]): string {
  return JSON.stringify(bindings.map(({ name, value }) => [name, value]));
}

/**
 * The row at the top of the Controls tab that names the preset in use and
 * opens the list of presets. Choosing one sets every control at once.
 */
export function createPresetMenu(options: PresetMenuOptions): PresetMenu {
  const { specs } = options;
  const describe = (preset: Preset): Choice => {
    const values = bindingsFromJson(specs, preset.values);
    return { name: preset.name, values, print: fingerprint(resolveBindings(specs, values)) };
  };
  // "Default" is the effect as its shader declares it, so it moves nothing.
  // An effect whose first preset is that same look lists it under its own
  // name only.
  const standard = describe({ name: 'Default', values: {} });
  const shipped = options.presets.map(describe);
  const choices = shipped.some((choice) => choice.print === standard.print)
    ? shipped
    : [standard, ...shipped];
  let current = CUSTOM;

  const name = el('span', { class: 'choice__value' });
  const chevron = icon(ChevronDown, 'small');
  chevron.classList.add('row__chevron');
  const element = el(
    'button',
    {
      class: 'control choice',
      attrs: { type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false' },
    },
    [el('span', { class: 'control__label', text: 'Preset' }), name, chevron],
  );

  element.addEventListener('click', () => {
    openMenu(
      element,
      choices.map((choice) => ({
        label: choice.name,
        checked: choice.name === current,
        onSelect: () => {
          options.onPick(choice.values);
        },
      })),
    );
  });

  return {
    element,
    setValues: (bindings) => {
      const print = fingerprint(bindings);
      current = choices.find((choice) => choice.print === print)?.name ?? CUSTOM;
      name.textContent = current;
      element.setAttribute('aria-label', `Preset: ${current}`);
    },
  };
}
