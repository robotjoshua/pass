import { RENDER_SCALES } from './perf-settings';

/**
 * The GPU time for a frame that the automatic render scale keeps under, in
 * milliseconds. A screen that draws 60 times a second allows 16.7 for a
 * frame; the rest is left for the browser to put the page together.
 */
const BUDGET_MS = 12;

/**
 * A larger scale is taken only when the frame is predicted to fit in this
 * share of the budget. The gap between this and the whole budget is what
 * stops the scale from climbing straight back to a size that was too slow.
 */
const HEADROOM = 0.7;

/**
 * How many checks to wait after a change before deciding again. The timings
 * are a median over the last few frames, and a resize leaves old frames in
 * that median for a moment.
 */
const SETTLE_CHECKS = 4;

/**
 * Where the GPU cannot be timed, the time between frames is all there is to
 * go on: above the first, in milliseconds, the preview is falling behind
 * (under 45 frames a second), and under the second it is keeping up.
 */
const SLOW_FRAME_MS = 22;
const SMOOTH_FRAME_MS = 17.5;

/**
 * Without a GPU timer nothing says how much room is left, so a larger scale
 * is simply tried after this many smooth checks in a row. Each try that
 * fails doubles the wait before the next.
 */
const FIRST_TRIAL_CHECKS = 20;

/**
 * Chooses the render scale from how long frames take, so a heavy stack
 * stays smooth on a slower machine and sharp on a faster one. It moves one
 * step at a time along `RENDER_SCALES` and waits between moves, because a
 * change of size clears what feedback effects remember.
 */
export class AutoScale {
  private settling = SETTLE_CHECKS;
  private smoothChecks = 0;
  private trialAfter = FIRST_TRIAL_CHECKS;
  private triedLarger = false;

  /** Start afresh, as when automatic scaling is switched on or the stack changes. */
  reset(): void {
    this.settling = SETTLE_CHECKS;
    this.smoothChecks = 0;
    this.trialAfter = FIRST_TRIAL_CHECKS;
    this.triedLarger = false;
  }

  /**
   * The scale to draw at next, given the scale now, the GPU's time for a
   * frame in milliseconds (null where it cannot be timed or is not known
   * yet) and the average time between frames. Meant to be called about
   * twice a second.
   */
  next(scale: number, gpuMilliseconds: number | null, frameMilliseconds: number): number {
    if (this.settling > 0) {
      this.settling -= 1;
      return scale;
    }
    const at = RENDER_SCALES.indexOf(scale);
    const smaller = RENDER_SCALES[at - 1];
    const larger = RENDER_SCALES[at + 1];
    let chosen = scale;

    if (gpuMilliseconds !== null) {
      // A frame's cost follows the number of pixels, which is the square of
      // the scale, so the cost at the next size up can be worked out.
      const atLarger = larger === undefined ? Infinity : gpuMilliseconds * (larger / scale) ** 2;
      if (gpuMilliseconds > BUDGET_MS && smaller !== undefined) {
        chosen = smaller;
      } else if (larger !== undefined && atLarger < BUDGET_MS * HEADROOM) {
        chosen = larger;
      }
    } else if (frameMilliseconds > SLOW_FRAME_MS) {
      this.smoothChecks = 0;
      if (smaller !== undefined) {
        chosen = smaller;
        // Falling behind straight after a try at a larger size means that
        // size is too much, so wait longer before trying it again.
        if (this.triedLarger) {
          this.trialAfter *= 2;
          this.triedLarger = false;
        }
      }
    } else if (frameMilliseconds > 0 && frameMilliseconds < SMOOTH_FRAME_MS) {
      this.smoothChecks += 1;
      if (this.smoothChecks >= this.trialAfter && larger !== undefined) {
        chosen = larger;
        this.triedLarger = true;
        this.smoothChecks = 0;
      }
    } else {
      this.smoothChecks = 0;
    }

    if (chosen !== scale) {
      this.settling = SETTLE_CHECKS;
    }
    return chosen;
  }
}
