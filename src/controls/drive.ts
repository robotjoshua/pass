import type { BandValues } from '../media/audio-bands';
import type { Drive } from '../stack/layer';

/** What a control follows when it is first driven: the bass, by half its range. */
export const DEFAULT_DRIVE: Drive = { band: 'bass', amount: 0.5 };

/**
 * The value of a driven control for this frame: the value the user set, moved
 * by the band's loudness times the drive's share of the control's range, and
 * held inside that range.
 */
export function drivenValue(
  base: number,
  min: number,
  max: number,
  drive: Drive,
  bands: Readonly<BandValues>,
): number {
  const moved = base + drive.amount * bands[drive.band] * (max - min);
  return Math.min(max, Math.max(min, moved));
}
