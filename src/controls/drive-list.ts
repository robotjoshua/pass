import { ChevronDown, Plus, X } from 'lucide';
import { AUDIO_BANDS } from '../media/audio-bands';
import type { Drive } from '../media/audio-drive';
import { DEFAULT_DRIVE } from '../media/audio-drive';
import { el, icon, iconButton } from '../ui/dom';
import { openMenu } from '../ui/menu';
import { createScrubber } from './scrubber';

/** A control that can follow the sound: one of the effect's sliders. */
export interface DrivableControl {
  /** The uniform the control sets. */
  readonly name: string;
  readonly label: string;
}

export interface DriveListOptions {
  /** The effect's sliders, in the order the panel shows them. */
  readonly controls: readonly DrivableControl[];
  /** The controls that follow the sound now, by uniform name. */
  readonly drives: ReadonlyMap<string, Drive>;
  /** A control was given a drive, its drive changed, or with null it was let go. */
  readonly onDrive: (name: string, drive: Drive | null) => void;
  /** What the row that adds a drive says. "Drive a control" when left out. */
  readonly addLabel?: string;
}

/** The amount as it is shown: always signed, so its direction is plain. */
function formatAmount(amount: number): string {
  return `${amount < 0 ? '−' : '+'}${Math.abs(amount).toFixed(2)}`;
}

/**
 * The rows of the Audio group: one for each control that follows the sound,
 * with the band it follows and how far it moves, and a row that adds another.
 */
export function createDriveList(options: DriveListOptions): HTMLElement[] {
  const rows = options.controls.flatMap((control) => {
    const drive = options.drives.get(control.name);
    return drive ? [createRow(control, drive, options.onDrive)] : [];
  });

  const free = options.controls.filter((control) => !options.drives.has(control.name));
  if (free.length > 0) {
    const add = el(
      'button',
      {
        class: 'control drive-add',
        attrs: { type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false' },
      },
      [
        el('span', { class: 'control__label', text: options.addLabel ?? 'Drive a control' }),
        icon(Plus, 'small'),
      ],
    );
    add.addEventListener('click', () => {
      openMenu(
        add,
        free.map((control) => ({
          label: control.label,
          onSelect: () => {
            options.onDrive(control.name, DEFAULT_DRIVE);
          },
        })),
      );
    });
    rows.push(add);
  }
  return rows;
}

function createRow(
  control: DrivableControl,
  drive: Drive,
  onDrive: DriveListOptions['onDrive'],
): HTMLElement {
  // The row keeps its own copy, so the amount can be dragged without the
  // row being built again under the pointer.
  let current = drive;

  const bandName = el('span');
  const band = el(
    'button',
    {
      class: 'menu-button drive__band',
      attrs: { type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false' },
    },
    [bandName, icon(ChevronDown, 'small')],
  );
  const showBand = (): void => {
    const label = AUDIO_BANDS.find((each) => each.id === current.band)?.label ?? '';
    bandName.textContent = label;
    band.setAttribute('aria-label', `${control.label} follows: ${label}`);
  };
  showBand();
  band.addEventListener('click', () => {
    openMenu(
      band,
      AUDIO_BANDS.map((each) => ({
        label: each.label,
        checked: each.id === current.band,
        onSelect: () => {
          current = { ...current, band: each.id };
          showBand();
          onDrive(control.name, current);
        },
      })),
    );
  });

  const amount = createScrubber({
    label: `${control.label} amount`,
    min: -1,
    max: 1,
    step: 0.01,
    value: current.amount,
    defaultValue: DEFAULT_DRIVE.amount,
    format: formatAmount,
    onInput: (value) => {
      current = { ...current, amount: value };
      onDrive(control.name, current);
    },
  });

  return el('div', { class: 'control drive' }, [
    el('span', { class: 'control__label', text: control.label }),
    band,
    amount,
    iconButton({
      icon: X,
      label: `Stop driving ${control.label}`,
      onClick: () => {
        onDrive(control.name, null);
      },
    }),
  ]);
}
