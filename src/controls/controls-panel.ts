import type { BandValues } from '../media/audio-bands';
import type { Drive } from '../media/audio-drive';
import { drivenValue } from '../media/audio-drive';
import type { Preset } from '../presets/effect-meta';
import type { UniformBinding } from '../renderer/uniforms';
import type { MaskSettings, Source } from '../stack/layer';
import { el, emptyState } from '../ui/dom';
import { createSection } from '../ui/section';
import { createChoice } from './choice';
import { createColorSwatch } from './color-swatch';
import { createDriveList } from './drive-list';
import { createKeyList } from './key-list';
import type { MaskView } from './mask-group';
import { createMaskGroup } from './mask-group';
import { createPresetMenu } from './preset-menu';
import { createSlider, showSliderValue } from './slider';
import { createStepper } from './stepper';
import { createToggle } from './toggle';
import type { FloatSpec, UniformSpec } from './uniform-spec';

export interface ControlsPanel {
  /**
   * Show one control per uniform of a layer, starting from the given values,
   * under a menu of the effect's presets, and the controls that follow the
   * sound under those. Calling it again for the same layer with the same
   * uniforms leaves the controls as they are, so they keep their focus while
   * the shader is being edited.
   */
  render(
    layerId: string,
    specs: readonly UniformSpec[],
    bindings: readonly UniformBinding[],
    presets: readonly Preset[],
    drives: ReadonlyMap<string, Drive>,
    keys: KeysView | null,
  ): void;
  /**
   * Show the Mask group for a stack layer, or pass null to leave it out, as
   * for the scratch, which is never masked.
   */
  showMask(view: MaskView | null): void;
  /** Show on each animated slider its value at the playhead. */
  showKeyValues(values: ReadonlyMap<string, number>): void;
  /**
   * Mark, on each slider that follows the sound, where the sound has pushed
   * it. Called once a frame while there is something to show.
   */
  showBands(bands: Readonly<BandValues>): void;
  /** Show that there is no layer to control. */
  clear(): void;
}

type ChangeHandler = (spec: UniformSpec, binding: UniformBinding) => void;

/** The timeline's keys on a layer's sliders, for the Keys group. */
export interface KeysView {
  /** How many keys each animated slider has, by uniform name. */
  readonly counts: ReadonlyMap<string, number>;
  /** Whether a timeline plays, which is what keys need. */
  readonly playable: boolean;
}

export interface ControlsPanelOptions {
  /** A control was moved. */
  readonly onChange: ChangeHandler;
  /** A preset was chosen: these values replace everything the user had set. */
  readonly onPreset: (values: ReadonlyMap<string, UniformBinding>) => void;
  /** A control was set to follow the sound, or with null to stop. */
  readonly onDrive: (name: string, drive: Drive | null) => void;
  /** Set a key at the playhead for a slider, to its value there, which starts animating it. */
  readonly onSetKey: (name: string) => void;
  /** Stop animating a slider. */
  readonly onStopAnimating: (name: string) => void;
  /** Wire the layer's mask to a picture, or with null take the wire away. */
  readonly onMaskSource: (source: Source | null) => void;
  readonly onMaskSettings: (settings: MaskSettings) => void;
  /** Show the layer's mask in the preview in place of the result, or stop. */
  readonly onMaskView: (viewing: boolean) => void;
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
  let audioCollapsed = false;
  let keysCollapsed = false;
  let shown = '';
  /** Which controls follow which band, as last drawn. The amounts are left out. */
  let shownDrives = '';

  // What the layer on show is made of, kept for the Audio group and for
  // marking the driven sliders each frame.
  let values = new Map<string, UniformBinding>();
  let sliders = new Map<string, HTMLElement>();
  let drivable: readonly FloatSpec[] = [];
  let drives: ReadonlyMap<string, Drive> = new Map();
  let driveList: HTMLElement | null = null;
  let keys: KeysView | null = null;
  /** Which sliders have how many keys, and whether they play, as last drawn. */
  let shownKeys = '';
  let keyList: HTMLElement | null = null;
  /** The mark last written on each driven slider, so an unchanged one is left alone. */
  const marks = new Map<string, string>();

  // The Mask group is built once and kept, since what it shows comes from
  // the stack rather than the shader, and is placed again whenever the
  // controls are rebuilt.
  const maskSection = createSection({ title: 'Mask', collapsed: false });
  maskSection.body.classList.add('controls__group');
  maskSection.element.hidden = true;
  const maskGroup = createMaskGroup(maskSection.body, {
    onSource: options.onMaskSource,
    onSettings: options.onMaskSettings,
    onView: options.onMaskView,
  });

  /** Build the rows of the Audio group again, and unmark sliders that were let go. */
  const showDrives = (): void => {
    driveList?.replaceChildren(
      ...createDriveList({ controls: drivable, drives, onDrive: options.onDrive }),
    );
    for (const [name, slider] of sliders) {
      if (!drives.has(name)) {
        slider.style.removeProperty('--live');
        marks.delete(name);
      }
    }
  };

  /** Build the rows of the Keys group again. */
  const showKeys = (): void => {
    if (keys) {
      keyList?.replaceChildren(
        ...createKeyList({
          controls: drivable,
          keys: keys.counts,
          playable: keys.playable,
          onSetKey: options.onSetKey,
          onStopAnimating: options.onStopAnimating,
        }),
      );
    }
  };

  return {
    clear: () => {
      shown = '';
      shownDrives = '';
      shownKeys = '';
      keys = null;
      drives = new Map();
      container.replaceChildren(emptyState('Add an effect to the stack.'));
    },
    showBands: (bands) => {
      for (const [name, drive] of drives) {
        const slider = sliders.get(name);
        const spec = drivable.find((each) => each.name === name);
        if (!slider || !spec || spec.max === spec.min) {
          continue;
        }
        const binding = values.get(name);
        const base = binding?.type === 'float' ? binding.value : spec.defaultValue;
        const live = drivenValue(base, spec.min, spec.max, drive, bands);
        const mark = ((live - spec.min) / (spec.max - spec.min)).toFixed(3);
        if (marks.get(name) !== mark) {
          marks.set(name, mark);
          slider.style.setProperty('--live', mark);
        }
      }
    },
    showMask: (view) => {
      maskSection.element.hidden = view === null;
      if (view) {
        maskGroup.show(view);
      }
    },
    showKeyValues: (values) => {
      for (const [name, value] of values) {
        const slider = sliders.get(name);
        if (slider) {
          showSliderValue(slider, value);
        }
      }
    },
    render: (layerId, specs, bindings, presets, nextDrives, nextKeys) => {
      // The amounts are always taken, since the marks are drawn from them.
      drives = nextDrives;
      keys = nextKeys;
      const structure = JSON.stringify([...nextDrives].map(([name, drive]) => [name, drive.band]));
      const keyStructure = JSON.stringify(nextKeys && [[...nextKeys.counts], nextKeys.playable]);
      const visible = specs.filter((spec) => !spec.hidden);
      const next = layerId + JSON.stringify(visible);
      if (next === shown) {
        // The same controls. Only the Audio group may have changed, and it is
        // not rebuilt for a change of amount, which is dragged inside it.
        if (structure !== shownDrives) {
          shownDrives = structure;
          showDrives();
        }
        if (keyStructure !== shownKeys) {
          shownKeys = keyStructure;
          showKeys();
        }
        return;
      }
      shown = next;
      shownDrives = structure;
      shownKeys = keyStructure;
      marks.clear();
      sliders = new Map();
      driveList = null;
      keyList = null;

      if (visible.length === 0) {
        container.replaceChildren(
          el('div', { class: 'controls' }, [
            emptyState('This effect has no controls.'),
            maskSection.element,
          ]),
        );
        return;
      }

      values = new Map(bindings.map((binding) => [binding.name, binding]));
      drivable = visible.filter((spec): spec is FloatSpec => spec.type === 'float');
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
        const built = createControls(spec, values.get(spec.name), onChange);
        const [slider] = built;
        if (spec.type === 'float' && slider) {
          sliders.set(spec.name, slider);
        }
        controls.push(...built);
        groups.set(spec.group, controls);
      }

      // Only sliders can follow the sound, so an effect with none has no
      // Audio group.
      const audio =
        drivable.length > 0
          ? createSection({
              title: 'Audio',
              collapsed: audioCollapsed,
              onToggle: (isCollapsed) => {
                audioCollapsed = isCollapsed;
              },
            })
          : null;
      audio?.body.classList.add('controls__group');
      driveList = audio?.body ?? null;
      showDrives();

      // The timeline moves sliders too. The scratch is not on the timeline,
      // so it has no Keys group.
      const keyGroup =
        drivable.length > 0 && keys
          ? createSection({
              title: 'Keys',
              collapsed: keysCollapsed,
              onToggle: (isCollapsed) => {
                keysCollapsed = isCollapsed;
              },
            })
          : null;
      keyGroup?.body.classList.add('controls__group');
      keyList = keyGroup?.body ?? null;
      showKeys();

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
          maskSection.element,
          ...(audio ? [audio.element] : []),
          ...(keyGroup ? [keyGroup.element] : []),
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
