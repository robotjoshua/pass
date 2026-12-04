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
