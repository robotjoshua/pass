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
