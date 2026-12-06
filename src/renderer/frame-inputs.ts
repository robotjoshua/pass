/** Values that change from frame to frame and are passed to every effect. */
export interface FrameInputs {
  /** Seconds since the render loop started. */
  time: number;
  /** Pointer position, 0–1 from the left edge. */
  mouseX: number;
  /** Pointer position, 0–1 from the bottom edge. */
  mouseY: number;
  /** Transition progress, 0–1. */
  progress: number;
  /**
   * The sound input measured into its four bands, 0–1 each, in the order
   * level, bass, mid, treble, for `uSound`. All 0 with no sound.
   */
  readonly sound: Float32Array;
}

/** What the first frame is taken to have lasted: one frame at 60 a second. */
const FIRST_FRAME = 1 / 60;

/**
 * The longest a frame is taken to have lasted, in seconds. A tab that was
 * hidden for a minute comes back as one very long frame, and an effect that
 * moves by the time that passed would jump.
 */
const LONGEST_FRAME = 0.1;

/**
 * How long a frame lasted, in seconds, which effects read as `uDelta`: the
 * time since the frame before it, or `previous` null for the first frame.
 * A frame drawn twice for the same moment lasted no time at all. The export
 * runtimes work this out the same way, so an export moves as the preview
 * does.
 */
export function frameDelta(time: number, previous: number | null): number {
  return previous === null ? FIRST_FRAME : Math.min(Math.max(time - previous, 0), LONGEST_FRAME);
}

/**
 * The fixed step a simulation advances by, in seconds: a sixtieth of a
 * second, whatever the display's frame rate. A simulation that stepped by
 * each frame's own length would behave differently at 30, 60 and 144 frames
 * a second, and a long frame would make it unstable. Stepping by a fixed
 * amount, as many times as the time that passed holds, keeps it the same.
 */
export const TICK = 1 / 60;

/**
 * The most ticks one frame runs. A slow frame would otherwise ask for more
 * steps, which make it slower still; past this the simulation slows down
 * instead of spiralling.
 */
const MOST_TICKS = 4;

/** What a frame tells the passes about time, besides `FrameInputs`. */
export interface FrameClock {
  /** Counts frames from 0, so a pass drawn twice in one frame steps once. */
  readonly serial: number;
  /** How long the frame lasted, in seconds: `uDelta`. */
  readonly delta: number;
  /** How many fixed ticks simulations advance by in this frame. */
  readonly ticks: number;
}

/**
 * Turn a frame's length into whole ticks. `carried` is the time left over
 * from earlier frames, less than one tick; the result says how many ticks to
 * run and what is left over now. The export runtimes do the same sum.
 */
export function frameTicks(carried: number, delta: number): { ticks: number; carried: number } {
  const total = carried + delta;
  // A step of exactly one tick can land a hair under it in floating point.
  const whole = Math.floor(total / TICK + 1e-4);
  const ticks = Math.min(MOST_TICKS, whole);
  return { ticks, carried: ticks === whole ? Math.max(0, total - whole * TICK) : 0 };
}
