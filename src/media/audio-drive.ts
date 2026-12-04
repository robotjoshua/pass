import type { AudioBand, BandValues } from './audio-bands';

/**
 * A control that follows the sound. Its value is the one the user set, plus
 * the band's loudness times `amount` of the control's range.
 */
export interface Drive {
  readonly band: AudioBand;
  /** How far the control moves at full loudness, as a share of its range, -1 to 1. */
  readonly amount: number;
}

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
