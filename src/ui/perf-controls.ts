import { Gauge } from 'lucide';
import type { PerfSettings, ReadoutMode } from '../perf/perf-settings';
import { READOUT_MODES, RENDER_SCALES } from '../perf/perf-settings';
import type { Quality } from '../renderer/prelude';
import { el, iconButton } from './dom';
import { openMenu } from './menu';
import { createSegmented } from './segmented';

export interface PerfControlsOptions {
  /** The settings as they stand. Read again whenever a menu opens. */
  readonly settings: Readonly<PerfSettings>;
  /** The render scale the frame is drawn at now, which the scale button shows. */
  readonly scale: number;
  readonly onQuality: (quality: Quality) => void;
  /** A scale was chosen by hand, or `auto` to let PASS choose it. */
  readonly onScale: (scale: number | 'auto') => void;
  readonly onReadout: (mode: ReadoutMode) => void;
}

export interface PerfControls {
  readonly element: HTMLElement;
  /** Show the scale the frame is drawn at, when automatic scaling has changed it. */
  showScale(scale: number): void;
}

function formatScale(scale: number): string {
  return `${Math.round(scale * 100)}%`;
}

/**
 * The top bar's performance controls: the quality switch, the render scale
 * menu, and the button that chooses what the readout over the preview shows.
 */
export function createPerfControls(options: PerfControlsOptions): PerfControls {
  const { settings } = options;
  let shownScale = options.scale;
  /** What the scale button reads: the scale, after "Auto" while PASS is choosing it. */
  const scaleText = (): string =>
    settings.autoScale ? `Auto ${formatScale(shownScale)}` : formatScale(shownScale);

  const quality = createSegmented<Quality>({
    label: 'Quality',
    items: [
      { id: 'low', label: 'Low' },
      { id: 'medium', label: 'Medium' },
      { id: 'high', label: 'High' },
      { id: 'ultra', label: 'Ultra' },
    ],
    value: settings.quality,
    onChange: options.onQuality,
  });

  const scale = el('button', {
    class: 'menu-button menu-button--number',
    text: scaleText(),
    attrs: {
      type: 'button',
      'aria-label': 'Render scale',
      'aria-haspopup': 'menu',
      'aria-expanded': 'false',
    },
  });
  scale.addEventListener('click', () => {
    openMenu(scale, [
      {
        label: 'Auto',
        checked: settings.autoScale,
        onSelect: () => {
          options.onScale('auto');
        },
      },
      { separator: true },
      ...RENDER_SCALES.map((choice) => ({
        label: formatScale(choice),
        checked: !settings.autoScale && choice === settings.scale,
        onSelect: () => {
          options.onScale(choice);
        },
      })),
    ]);
  });

  const readout = iconButton({
    icon: Gauge,
    label: 'Performance readout',
    shortcut: 'P',
    onClick: () => {
      openMenu(
        readout,
        READOUT_MODES.map((mode) => ({
          label: mode.label,
          checked: mode.id === settings.readout,
          onSelect: () => {
            options.onReadout(mode.id);
          },
        })),
      );
    },
  });
  readout.setAttribute('aria-haspopup', 'menu');
  readout.setAttribute('aria-expanded', 'false');

  const element = el('div', { class: 'top-bar__group' }, [
    el('span', { class: 'label', text: 'Quality' }),
    quality.element,
    el('span', { class: 'label', text: 'Scale' }),
    scale,
    readout,
  ]);
  return {
    element,
    showScale: (next) => {
      shownScale = next;
      scale.textContent = scaleText();
    },
  };
}
