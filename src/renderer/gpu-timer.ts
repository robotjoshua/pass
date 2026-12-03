/** The part of the timer extension PASS uses, which TypeScript does not describe. */
interface TimerExtension {
  readonly TIME_ELAPSED_EXT: number;
  readonly GPU_DISJOINT_EXT: number;
}

const NANOSECONDS_PER_MILLISECOND = 1e6;

function isTimerExtension(value: unknown): value is TimerExtension {
  return (
    typeof value === 'object' &&
    value !== null &&
    'TIME_ELAPSED_EXT' in value &&
    typeof value.TIME_ELAPSED_EXT === 'number' &&
    'GPU_DISJOINT_EXT' in value &&
    typeof value.GPU_DISJOINT_EXT === 'number'
  );
}

/**
 * Measures how long the GPU itself spends on a stretch of drawing.
 *
 * Draw calls return at once: the browser only queues the work, and the GPU
 * does it later. Timing them with a clock in JavaScript would measure the
 * queueing. A timer query asks the GPU to time the work where it happens, and
 * the answer arrives a few frames afterwards.
 *
 * Only one such query can run at a time, so the timer measures one stretch,
 * waits for its answer, and is then free to measure another.
 */
export class GpuTimer {
  /** Where the measurement in flight will be written, or null when the timer is free. */
  private into: Float32Array | null = null;
  private at = 0;

  /** Create a timer, or return null where the browser cannot time the GPU. */
  static create(gl: WebGL2RenderingContext): GpuTimer | null {
    const extension: unknown = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    const query = isTimerExtension(extension) ? gl.createQuery() : null;
    return isTimerExtension(extension) && query ? new GpuTimer(gl, extension, query) : null;
  }

  private constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly extension: TimerExtension,
    private readonly query: WebGLQuery,
  ) {}

  /** Whether the timer has no measurement in flight and can start one. */
  get free(): boolean {
    return this.into === null;
  }

  /**
   * Start timing. Everything drawn until `end` is measured, and the result,
   * in milliseconds, is later written to `into[at]`.
   */
  begin(into: Float32Array, at: number): void {
    this.into = into;
    this.at = at;
    this.gl.beginQuery(this.extension.TIME_ELAPSED_EXT, this.query);
  }

  /** Stop timing. */
  end(): void {
    this.gl.endQuery(this.extension.TIME_ELAPSED_EXT);
  }

  /**
   * Pick up the measurement in flight if the GPU has finished it. Asking is
   * cheap and never waits for the GPU; call it once a frame.
   */
  collect(): void {
    const { gl, into } = this;
    if (!into || gl.getQueryParameter(this.query, gl.QUERY_RESULT_AVAILABLE) !== true) {
      return;
    }
    this.into = null;
    const nanoseconds: unknown = gl.getQueryParameter(this.query, gl.QUERY_RESULT);
    // "Disjoint" means something interrupted the GPU's clock, such as the
    // laptop changing power state, and the measurement cannot be trusted.
    const disjoint: unknown = gl.getParameter(this.extension.GPU_DISJOINT_EXT);
    if (typeof nanoseconds === 'number' && disjoint !== true) {
      into[this.at] = nanoseconds / NANOSECONDS_PER_MILLISECOND;
    }
  }

  dispose(): void {
    this.gl.deleteQuery(this.query);
    this.into = null;
  }
}
