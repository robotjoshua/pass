/** How many frames the average covers: about a second at 60 frames a second. */
const WINDOW = 60;

/**
 * A gap longer than this is not a slow frame. The browser stops calling the
 * render loop while the tab is hidden, and the first frame back would
 * otherwise read as one very long one.
 */
const LONGEST_FRAME_MS = 1000;

/**
 * Measures how often frames are drawn. It keeps the time between each of the
 * last few frames in a ring, a fixed block of memory where the newest value
 * replaces the oldest, so recording a frame allocates nothing.
 */
export class FrameTimer {
  private readonly intervals = new Float32Array(WINDOW);
  /** The sum of `intervals`, kept up to date so the average needs no loop. */
  private total = 0;
  private count = 0;
  private next = 0;
  private last: number | null = null;

  /** Record a frame. `now` is the time the frame started, in milliseconds. */
  tick(now: number): void {
    const interval = this.last === null ? 0 : now - this.last;
    this.last = now;
    if (interval <= 0 || interval > LONGEST_FRAME_MS) {
      return;
    }
    this.total += interval - (this.intervals[this.next] ?? 0);
    this.intervals[this.next] = interval;
    this.next = (this.next + 1) % WINDOW;
    this.count = Math.min(this.count + 1, WINDOW);
  }

  /** The average time from one frame to the next in milliseconds, or 0 before two frames. */
  get frameTime(): number {
    return this.count === 0 ? 0 : this.total / this.count;
  }

  /** Frames drawn each second, or 0 before two frames. */
  get framesPerSecond(): number {
    return this.count === 0 ? 0 : 1000 / this.frameTime;
  }
}
