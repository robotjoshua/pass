import type { Preset } from '../presets/effect-meta';
import type { UniformBinding } from '../renderer/uniforms';
import { el, emptyState } from '../ui/dom';
import { createSection } from '../ui/section';
import { createChoice } from './choice';
import { createColorSwatch } from './color-swatch';
import { createPresetMenu } from './preset-menu';
import { createSlider } from './slider';
import { createStepper } from './stepper';
import { createToggle } from './toggle';
import type { UniformSpec } from './uniform-spec';

export interface ControlsPanel {
  /**
   * Show one control per uniform of a layer, starting from the given values,
   * under a menu of the effect's presets. Calling it again for the same layer
   * with the same uniforms changes nothing, so controls keep their focus
   * while the shader is being edited.
   */
  render(
    layerId: string,
    specs: readonly UniformSpec[],
    bindings: readonly UniformBinding[],
    presets: readonly Preset[],
  ): void;
  /** Show that there is no layer to control. */
  clear(): void;
}

type ChangeHandler = (spec: UniformSpec, binding: UniformBinding) => void;

export interface ControlsPanelOptions {
  /** A control was moved. */
  readonly onChange: ChangeHandler;
  /** A preset was chosen: these values replace everything the user had set. */
  readonly onPreset: (values: ReadonlyMap<string, UniformBinding>) => void;
}

/**
 * The Controls tab: a control for each of the effect's own uniforms, built
 * from their `@ui` annotations and arranged under their group headings.
 */
export function createControlsPanel(
  container: HTMLElement,
  options: ControlsPanelOptions,
): ControlsPanel {
  // Remembered by group name, so a folded group stays folded when the
  // controls are rebuilt after an edit.
  const collapsed = new Set<string>();
  let shown = '';

  return {
    clear: () => {
      shown = '';
      container.replaceChildren(emptyState('Add an effect to the stack.'));
    },
    render: (layerId, specs, bindings, presets) => {
      const visible = specs.filter((spec) => !spec.hidden);
      const next = layerId + JSON.stringify(visible);
      if (next === shown) {
        return;
      }
      shown = next;

      if (visible.length === 0) {
        container.replaceChildren(emptyState('This effect has no controls.'));
        return;
      }

      const values = new Map(bindings.map((binding) => [binding.name, binding]));
      const presetMenu = createPresetMenu({ specs, presets, onPick: options.onPreset });
      presetMenu.setValues(bindings);
      // Every change is noted here first, so the preset menu can say whether
      // the controls still match a preset.
      const onChange: ChangeHandler = (spec, binding) => {
        values.set(spec.name, binding);
        presetMenu.setValues(specs.flatMap((each) => values.get(each.name) ?? []));
        options.onChange(spec, binding);
      };
      // Groups appear in the order the shader first mentions them. Uniforms
      // without a group share the unnamed one.
      const groups = new Map<string, HTMLElement[]>();
      for (const spec of visible) {
        const controls = groups.get(spec.group) ?? [];
        controls.push(...createControls(spec, values.get(spec.name), onChange));
        groups.set(spec.group, controls);
      }

      container.replaceChildren(
        el('div', { class: 'controls' }, [
          el('div', { class: 'controls__group' }, [presetMenu.element]),
          ...[...groups].map(([group, controls]) => {
            if (group === '') {
              return el('div', { class: 'controls__group' }, controls);
            }
            const section = createSection({
              title: group,
              collapsed: collapsed.has(group),
              onToggle: (isCollapsed) => {
                if (isCollapsed) {
                  collapsed.add(group);
                } else {
                  collapsed.delete(group);
                }
              },
            });
            section.body.classList.add('controls__group');
            section.body.append(...controls);
            return section.element;
          }),
        ]),
      );
    },
  };
}

/** Build the control, or pair of controls, that suits a uniform's type. */
function createControls(
  spec: UniformSpec,
  binding: UniformBinding | undefined,
  onChange: ChangeHandler,
): HTMLElement[] {
  const { name, label } = spec;
  switch (spec.type) {
    case 'float':
      return [
        createSlider({
          label,
          min: spec.min,
          max: spec.max,
          step: spec.step,
          value: binding?.type === 'float' ? binding.value : spec.defaultValue,
          defaultValue: spec.defaultValue,
          onInput: (value) => {
            onChange(spec, { name, type: 'float', value });
          },
        }),
      ];
    case 'int':
      if (spec.options.length > 0) {
        return [
          createChoice({
            label,
            options: spec.options,
            value: binding?.type === 'int' ? binding.value : spec.defaultValue,
            onInput: (value) => {
              onChange(spec, { name, type: 'int', value });
            },
          }),
        ];
      }
      return [
        createStepper({
          label,
          min: spec.min,
          max: spec.max,
          value: binding?.type === 'int' ? binding.value : spec.defaultValue,
          defaultValue: spec.defaultValue,
          onInput: (value) => {
            onChange(spec, { name, type: 'int', value });
          },
        }),
      ];
    case 'bool':
      return [
        createToggle({
          label,
          value: binding?.type === 'bool' ? binding.value : spec.defaultValue,
          onInput: (value) => {
            onChange(spec, { name, type: 'bool', value });
          },
        }),
      ];
    case 'vec2': {
      // The two sliders share one value, so each reports both components.
      const current = { x: spec.defaultValue[0], y: spec.defaultValue[1] };
      if (binding?.type === 'vec2') {
        [current.x, current.y] = binding.value;
      }
      const axis = (key: 'x' | 'y', index: 0 | 1): HTMLElement =>
        createSlider({
          label: `${label} ${key.toUpperCase()}`,
          min: spec.min,
          max: spec.max,
          step: spec.step,
          value: current[key],
          defaultValue: spec.defaultValue[index],
          onInput: (value) => {
            current[key] = value;
            onChange(spec, { name, type: 'vec2', value: [current.x, current.y] });
          },
        });
      return [axis('x', 0), axis('y', 1)];
    }
    case 'vec3':
      return [
        createColorSwatch({
          label,
          value: binding?.type === 'vec3' ? binding.value : spec.defaultValue,
          defaultValue: spec.defaultValue,
          onInput: (value) => {
            onChange(spec, { name, type: 'vec3', value });
          },
        }),
      ];
  }
}
