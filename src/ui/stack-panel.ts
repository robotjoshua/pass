import { Contrast, Eye, EyeOff, GripVertical } from 'lucide';
import type { MaskView } from '../controls/mask-group';
import { createScrubber } from '../controls/scrubber';
import type { BlendMode, MaskSettings, Source } from '../stack/layer';
import { BLEND_MODES } from '../stack/layer';
import { el, emptyState, icon, iconButton } from './dom';
import type { MenuItem } from './menu';
import { openMenu } from './menu';

/** What one row of the stack list shows. */
export interface StackRow {
  readonly id: string;
  readonly name: string;
  readonly bypass: boolean;
  readonly opacity: number;
  readonly blend: BlendMode;
  /** What the layer's mask is wired to and how it is read. */
  readonly mask: MaskView;
}

export interface StackPanelOptions {
  readonly onSelect: (id: string) => void;
  readonly onBypass: (id: string, bypass: boolean) => void;
  readonly onOpacity: (id: string, opacity: number) => void;
  readonly onBlend: (id: string, blend: BlendMode) => void;
  /** Move a layer to a gap: 0 is above the first row, the row count is below the last. */
  readonly onMove: (id: string, gap: number) => void;
  readonly onDuplicate: (id: string) => void;
  /** Copy a layer's shader into the scratch, to work on it away from the stack. */
  readonly onOpenInScratch: (id: string) => void;
  readonly onRemove: (id: string) => void;
  /** Wire a layer's mask to a picture, or with null take the wire away. */
  readonly onMaskSource: (id: string, source: Source | null) => void;
  readonly onMaskSettings: (id: string, settings: MaskSettings) => void;
  /** Show a layer's mask in the preview in place of the result, or stop. */
  readonly onMaskView: (id: string, viewing: boolean) => void;
}

export interface StackPanel {
  /** Show the layers in the order they run, and mark the selected one. */
  setLayers(rows: readonly StackRow[], selectedId: string | null): void;
}

/** The parts of a row that change after it is built. */
interface RowView {
  readonly element: HTMLElement;
  update(row: StackRow, selected: boolean): void;
}

/**
 * The list of effect layers, first to run at the top. Each row has a drag
 * handle, a bypass switch, the effect's name, its blend mode and its opacity,
 * and a masked layer a mark after its name that opens its mask menu.
 */
export function createStackPanel(container: HTMLElement, options: StackPanelOptions): StackPanel {
  const views = new Map<string, RowView>();
  /** The ids of the rows in the order they are on the page. */
  let order: string[] = [];

  // Shows where a dragged row will land.
  const indicator = el('div', { class: 'stack__indicator' });
  indicator.hidden = true;
  const list = el('div', {
    class: 'stack',
    attrs: { role: 'listbox', 'aria-label': 'Effect stack' },
  });

  const empty = emptyState('Add an effect from the library.');

  container.append(list, empty);

  function createRow(initial: StackRow): RowView {
    const { id } = initial;
    let current = initial;

    const handle = el('span', { class: 'row__handle' }, [icon(GripVertical, 'small')]);
    const bypass = iconButton({
      icon: Eye,
      label: 'Bypass layer',
      shortcut: 'H',
      onClick: () => {
        options.onBypass(id, !current.bypass);
      },
    });
    const name = el('span', { class: 'row__name' });
    /** The items that choose and set the layer's mask, in both of its menus. */
    const maskItems = (): MenuItem[] => {
      const { mask } = current;
      const separator: MenuItem = { separator: true };
      return [
        ...mask.choices.map((choice, index) => ({
          label: index === 0 ? 'No mask' : `Mask by ${choice.label}`,
          checked: index === mask.current,
          onSelect: () => {
            options.onMaskSource(id, choice.source);
          },
        })),
        ...(mask.current === 0
          ? []
          : [
              separator,
              {
                label: 'Invert mask',
                checked: mask.settings.invert,
                onSelect: () => {
                  options.onMaskSettings(id, { ...mask.settings, invert: !mask.settings.invert });
                },
              },
              {
                label: 'View mask',
                checked: mask.viewing,
                onSelect: () => {
                  options.onMaskView(id, !mask.viewing);
                },
              },
            ]),
      ];
    };
    const masked = iconButton({
      icon: Contrast,
      label: 'Mask',
      onClick: () => {
        openMenu(masked, maskItems());
      },
    });
    masked.classList.add('row__mask');
    masked.setAttribute('aria-haspopup', 'menu');
    const blend = el('button', {
      class: 'menu-button row__blend',
      attrs: { type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false' },
    });
    blend.addEventListener('click', () => {
      openMenu(
        blend,
        BLEND_MODES.map((mode) => ({
          label: mode.label,
          checked: mode.id === current.blend,
          onSelect: () => {
            options.onBlend(id, mode.id);
          },
        })),
      );
    });
    const opacity = createScrubber({
      label: 'Opacity',
      min: 0,
      max: 1,
      step: 0.01,
      value: initial.opacity,
      defaultValue: 1,
      format: (value) => `${Math.round(value * 100)}%`,
      onInput: (value) => {
        options.onOpacity(id, value);
      },
    });

    const element = el(
      'div',
      { class: 'row row--layer', attrs: { role: 'option', tabindex: '0' } },
      [handle, bypass, name, masked, blend, opacity],
    );

    // Pressing anywhere on a row selects it, including on its controls, so the
    // right panel always shows the layer being worked on.
    element.addEventListener('pointerdown', () => {
      options.onSelect(id);
    });
    element.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && event.target === element) {
        options.onSelect(id);
      }
    });
    element.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      openMenu(element, [
        {
          label: 'Duplicate',
          onSelect: () => {
            options.onDuplicate(id);
          },
        },
        {
          label: 'Open in scratch',
          onSelect: () => {
            options.onOpenInScratch(id);
          },
        },
        {
          label: 'Delete',
          onSelect: () => {
            options.onRemove(id);
          },
        },
        { separator: true },
        ...maskItems(),
      ]);
    });

    watchReorder(handle, element, id);

    return {
      element,
      update: (row, selected) => {
        // Swapping the icon only when the state flips keeps the button's
        // tooltip and focus undisturbed.
        if (row.bypass !== current.bypass || bypass.childElementCount === 0) {
          bypass.replaceChildren(icon(row.bypass ? EyeOff : Eye));
        }
        current = row;
        element.classList.toggle('is-selected', selected);
        element.classList.toggle('is-bypassed', row.bypass);
        element.setAttribute('aria-selected', String(selected));
        bypass.setAttribute('aria-pressed', String(row.bypass));
        name.textContent = row.name;
        blend.textContent = BLEND_MODES.find((mode) => mode.id === row.blend)?.label ?? '';
        blend.setAttribute('aria-label', `Blend mode: ${blend.textContent}`);
        // Only a masked layer shows the mark, so a plain stack stays as quiet
        // as before. Its tooltip names the mask.
        const maskName = row.mask.choices[row.mask.current]?.label ?? '';
        masked.hidden = row.mask.current === 0;
        masked.setAttribute('aria-label', `Mask: ${maskName}`);
        masked.dataset.tooltip = `Masked by ${maskName}`;
      },
    };
  }

  /** Let a row be dragged by its handle to a new place in the list. */
  function watchReorder(handle: HTMLElement, row: HTMLElement, id: string): void {
    let gap: number | null = null;

    handle.addEventListener('pointerdown', (event) => {
      if (event.button === 0) {
        handle.setPointerCapture(event.pointerId);
      }
    });

    handle.addEventListener('pointermove', (event) => {
      if (!handle.hasPointerCapture(event.pointerId)) {
        return;
      }
      // Rows share one height, so the pointer's distance down the list says
      // which gap between rows it is nearest to.
      const rowHeight = row.offsetHeight;
      const offset = event.clientY - list.getBoundingClientRect().top;
      gap = Math.min(order.length, Math.max(0, Math.round(offset / rowHeight)));
      row.classList.add('is-dragging');
      indicator.hidden = false;
      indicator.style.transform = `translateY(${gap * rowHeight}px)`;
    });

    const finish = (event: PointerEvent, commit: boolean): void => {
      if (handle.hasPointerCapture(event.pointerId)) {
        handle.releasePointerCapture(event.pointerId);
      }
      row.classList.remove('is-dragging');
      indicator.hidden = true;
      if (commit && gap !== null) {
        options.onMove(id, gap);
      }
      gap = null;
    };
    handle.addEventListener('pointerup', (event) => {
      finish(event, true);
    });
    handle.addEventListener('pointercancel', (event) => {
      finish(event, false);
    });
  }

  return {
    setLayers: (rows, selectedId) => {
      for (const row of rows) {
        let view = views.get(row.id);
        if (!view) {
          view = createRow(row);
          views.set(row.id, view);
        }
        view.update(row, row.id === selectedId);
      }
      for (const id of views.keys()) {
        if (!rows.some((row) => row.id === id)) {
          views.delete(id);
        }
      }

      // The page is only touched when rows were added, removed or reordered.
      // Rebuilding it on every change would interrupt a drag in progress.
      empty.hidden = rows.length > 0;
      const next = rows.map((row) => row.id);
      if (next.length !== order.length || next.some((id, index) => id !== order[index])) {
        order = next;
        const elements = rows.flatMap((row) => views.get(row.id)?.element ?? []);
        list.replaceChildren(...elements, indicator);
      }
    },
  };
}
