import { Diamond, Plus, X } from 'lucide';
import { el, icon, iconButton } from '../ui/dom';
import { openMenu } from '../ui/menu';
import type { DrivableControl } from './drive-list';

export interface KeyListOptions {
  /** The effect's sliders, in the order the panel shows them. */
  readonly controls: readonly DrivableControl[];
  /** How many keys each animated slider has, by uniform name. */
  readonly keys: ReadonlyMap<string, number>;
  /** Whether a timeline plays, which is what keys need to move anything. */
  readonly playable: boolean;
  /** Start animating a slider, or set one of its keys, at the playhead, to its value there. */
  readonly onSetKey: (name: string) => void;
  /** Stop animating a slider: its keys go and it keeps the value set in the stack. */
  readonly onStopAnimating: (name: string) => void;
}

/**
 * The rows of the Keys group: one for each slider the timeline moves, with
 * how many keys it has, a button that sets a key at the playhead and one
 * that lets it go, then a row that animates another.
 */
export function createKeyList(options: KeyListOptions): HTMLElement[] {
  const rows: HTMLElement[] = options.controls.flatMap((control) => {
    const count = options.keys.get(control.name);
    return count === undefined ? [] : [createRow(control, count, options)];
  });

  const free = options.controls.filter((control) => !options.keys.has(control.name));
  if (free.length > 0) {
    const add = el(
      'button',
      {
        class: 'control drive-add',
        attrs: { type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false' },
      },
      [el('span', { class: 'control__label', text: 'Animate a control' }), icon(Plus, 'small')],
    );
    add.disabled = !options.playable;
    add.addEventListener('click', () => {
      openMenu(
        add,
        free.map((control) => ({
          label: control.label,
          onSelect: () => {
            options.onSetKey(control.name);
          },
        })),
      );
    });
    rows.push(add);
  }
  // Keys move sliders only on a playing timeline, so say what is missing,
  // and once there are keys, how to add more.
  if (!options.playable) {
    rows.push(hint('Keys play on the timeline. Add a shot to it first.'));
  } else if (options.keys.size > 0) {
    rows.push(hint('Moving an animated slider sets a key at the playhead.'));
  }
  return rows;
}

/** A line of quiet text under the rows, on the labels' edge. */
function hint(text: string): HTMLElement {
  return el('p', { class: 'group-hint', text });
}

function createRow(control: DrivableControl, count: number, options: KeyListOptions): HTMLElement {
  const setKey = iconButton({
    icon: Diamond,
    label: `Set a key for ${control.label} at the playhead`,
    onClick: () => {
      options.onSetKey(control.name);
    },
  });
  setKey.disabled = !options.playable;
  return el('div', { class: 'control drive' }, [
    el('span', { class: 'control__label', text: control.label }),
    el('span', { class: 'key-count', text: count === 1 ? '1 key' : `${count} keys` }),
    setKey,
    iconButton({
      icon: X,
      label: `Stop animating ${control.label}`,
      onClick: () => {
        options.onStopAnimating(control.name);
      },
    }),
  ]);
}
