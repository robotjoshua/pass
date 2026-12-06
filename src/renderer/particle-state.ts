/** Bytes in one point's state: a vec4 of 32-bit floats. */
const STATE_BYTES = 16;

/**
 * The state of every point of a particle effect that simulates: one vec4
 * each, in a buffer on the GPU. A step runs the vertex shader once per point
 * with that point's state as `aState`, and transform feedback writes what the
 * shader puts in `vState` into a second buffer, with nothing drawn. The two
 * buffers then swap, so the points move by integrating their own state
 * rather than by a formula of the time, which is what a chaotic system
 * needs. Nothing goes back through the CPU.
 */
export class ParticleState {
  private readonly buffers: [WebGLBuffer, WebGLBuffer];
  /** One vertex array per buffer, reading it as attribute 0. */
  private readonly arrays: [WebGLVertexArrayObject, WebGLVertexArrayObject];
  private readonly feedback: WebGLTransformFeedback;
  /** Which buffer holds the latest state. */
  private latest: 0 | 1 = 0;
  /** How many steps have run since the state was cleared, read as `uStep`. */
  steps = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    readonly count: number,
  ) {
    const make = (): [WebGLBuffer, WebGLVertexArrayObject] => {
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, count * STATE_BYTES, gl.DYNAMIC_COPY);
      const array = gl.createVertexArray();
      gl.bindVertexArray(array);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      return [buffer, array];
    };
    const [firstBuffer, firstArray] = make();
    const [secondBuffer, secondArray] = make();
    this.buffers = [firstBuffer, secondBuffer];
    this.arrays = [firstArray, secondArray];
    this.feedback = gl.createTransformFeedback();
  }

  /** What the two buffers take on the GPU, in bytes. */
  get bytes(): number {
    return 2 * this.count * STATE_BYTES;
  }

  /**
   * Run one step with the program already in use: read the latest state and
   * capture the next. The rasteriser is switched off, so no pixel is touched.
   */
  step(): void {
    const { gl } = this;
    const next = this.latest === 0 ? 1 : 0;
    gl.bindVertexArray(this.arrays[this.latest]);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, this.feedback);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, this.buffers[next]);
    gl.enable(gl.RASTERIZER_DISCARD);
    gl.beginTransformFeedback(gl.POINTS);
    gl.drawArrays(gl.POINTS, 0, this.count);
    gl.endTransformFeedback();
    gl.disable(gl.RASTERIZER_DISCARD);
    // A buffer still bound for capture cannot be read as a vertex input, so
    // it is let go before the next step reads it.
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
    this.latest = next;
    this.steps += 1;
  }

  /** Bind the latest state, so a draw of the points reads it as `aState`. */
  bindLatest(): void {
    this.gl.bindVertexArray(this.arrays[this.latest]);
  }

  /** Start again: the next step is step 0, which sets every point's starting state. */
  restart(): void {
    this.steps = 0;
  }

  dispose(): void {
    const { gl } = this;
    for (const buffer of this.buffers) {
      gl.deleteBuffer(buffer);
    }
    for (const array of this.arrays) {
      gl.deleteVertexArray(array);
    }
    gl.deleteTransformFeedback(this.feedback);
  }
}
