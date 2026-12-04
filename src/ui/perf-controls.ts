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
  readonly onQuality: (quality: Quality) => void;
  readonly onScale: (scale: number) => void;
  readonly onReadout: (mode: ReadoutMode) => void;
}

function formatScale(scale: number): string {
  return `${Math.round(scale * 100)}%`;
}

/**
 * The top bar's performance controls: the quality switch, the render scale
 * menu, and the button that chooses what the readout over the preview shows.
 */
export function createPerfControls(options: PerfControlsOptions): HTMLElement {
  const { settings } = options;

  const quality = createSegmented<Quality>({
    label: 'Quality',
    items: [
      { id: 'high', label: 'High' },
      { id: 'low', label: 'Low' },
    ],
    value: settings.quality,
    onChange: options.onQuality,
  });

  const scale = el('button', {
    class: 'menu-button menu-button--number',
    text: formatScale(settings.scale),
    attrs: {
      type: 'button',
      'aria-label': 'Render scale',
      'aria-haspopup': 'menu',
      'aria-expanded': 'false',
    },
  });
  scale.addEventListener('click', () => {
    openMenu(
      scale,
      RENDER_SCALES.map((choice) => ({
        label: formatScale(choice),
        checked: choice === settings.scale,
        onSelect: () => {
          scale.textContent = formatScale(choice);
          options.onScale(choice);
        },
      })),
    );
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

  return el('div', { class: 'top-bar__group' }, [
    el('span', { class: 'label', text: 'Quality' }),
    quality.element,
    el('span', { class: 'label', text: 'Scale' }),
    scale,
    readout,
  ]);
}
