import { isRecord } from '../presets/json-values';
import type { Quality } from '../renderer/prelude';
import { QUALITIES } from '../renderer/prelude';

/** What the readout in the corner of the preview shows. */
export type ReadoutMode = 'frame' | 'passes' | 'off';

/** The choices for the readout, in the order the shortcut steps through them. */
export const READOUT_MODES: readonly { readonly id: ReadoutMode; readonly label: string }[] = [
  { id: 'frame', label: 'Frame' },
  { id: 'passes', label: 'Frame and passes' },
  { id: 'off', label: 'Off' },
];

/**
 * The render scales on offer. The frame is drawn at this fraction of the
 * preview's real pixel size along each side, so 0.5 shades a quarter of the
 * pixels.
 */
export const RENDER_SCALES: readonly number[] = [0.25, 0.5, 0.75, 1];

/**
 * How PASS trades picture quality for speed on this machine. These belong to
 * the machine and not to the work, so they are kept apart from the stack and
 * never written into a stack file.
 */
export interface PerfSettings {
  quality: Quality;
  /** The render scale chosen by hand, which is used while `autoScale` is off. */
  scale: number;
  /** Whether PASS chooses the render scale itself, from how long frames take. */
  autoScale: boolean;
  readout: ReadoutMode;
}

const STORAGE_KEY = 'pass.perf';

/**
 * Read the saved settings. Stored data is treated as untrusted: anything
 * missing or not one of the known choices falls back to its default.
 */
export function loadPerfSettings(): PerfSettings {
  const settings: PerfSettings = { quality: 'high', scale: 1, autoScale: false, readout: 'frame' };
  let stored: unknown = null;
  try {
    stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
  } catch {
    // Unreadable settings are the same as none.
  }
  if (!isRecord(stored)) {
    return settings;
  }
  const { quality, scale, autoScale, readout } = stored;
  settings.quality = QUALITIES.find((known) => known === quality) ?? settings.quality;
  settings.scale = RENDER_SCALES.find((known) => known === scale) ?? settings.scale;
  settings.autoScale = autoScale === true;
  settings.readout = READOUT_MODES.find((mode) => mode.id === readout)?.id ?? settings.readout;
  return settings;
}

export function savePerfSettings(settings: PerfSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Storage can be full or blocked. The settings still hold for this visit.
  }
}
