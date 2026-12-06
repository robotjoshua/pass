/**
 * The last frames of a pass's Image input, for an effect that reads the past
 * (`@history N`). They live in one texture array, a stack of same-sized
 * textures that a shader picks from by layer number, used as a ring: each
 * frame overwrites the oldest layer and `head` moves on to it. Frames are
 * kept at a reduced size in 8 bits a channel, because a picture from the past
 * is seen through an effect, never on its own, and a ring of full-size half
 * floats would cost eight times as much.
 */
export class FrameHistory {
  private readonly texture: WebGLTexture;
  /** Reads the frame being kept: the Image input's texture is attached to it each time. */
  private readonly source: WebGLFramebuffer;
  /** Draws into one layer of the array: the layer is attached to it each time. */
  private readonly layer: WebGLFramebuffer;
  private currentWidth = 0;
  private currentHeight = 0;
  /** The layer that holds the newest frame. */
  head = 0;
  /** How many layers hold a frame, up to `length`: 0 after a restart. */
  frames = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    width: number,
    height: number,
    readonly length: number,
  ) {
    this.texture = gl.createTexture();
    this.source = gl.createFramebuffer();
    this.layer = gl.createFramebuffer();
    this.resize(width, height);
  }

  /** The texture array, for `uHistory`. */
  get array(): WebGLTexture {
    return this.texture;
  }

  /** What the ring takes on the GPU, in bytes. */
  get bytes(): number {
    return this.currentWidth * this.currentHeight * this.length * 4;
  }

  /**
   * Keep a frame: copy `picture`, which is `width` by `height`, into the
   * oldest layer, shrinking it with a smoothing blit on the way.
   */
  record(picture: WebGLTexture, width: number, height: number): void {
    const { gl } = this;
    this.head = (this.head + 1) % this.length;
    this.frames = Math.min(this.length, this.frames + 1);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.source);
    gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, picture, 0);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.layer);
    gl.framebufferTextureLayer(
      gl.DRAW_FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      this.texture,
      0,
      this.head,
    );
    gl.blitFramebuffer(
      0,
      0,
      width,
      height,
      0,
      0,
      this.currentWidth,
      this.currentHeight,
      gl.COLOR_BUFFER_BIT,
      gl.LINEAR,
    );
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  }

  /** Forget every kept frame; the next one recorded is the first. */
  restart(): void {
    this.frames = 0;
  }

  /** Reallocate the array at a new size. The kept frames are forgotten. */
  resize(width: number, height: number): void {
    if (width === this.currentWidth && height === this.currentHeight) {
      return;
    }
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texture);
    gl.texImage3D(
      gl.TEXTURE_2D_ARRAY,
      0,
      gl.RGBA8,
      width,
      height,
      this.length,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null,
    );
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    this.currentWidth = width;
    this.currentHeight = height;
    this.frames = 0;
  }

  dispose(): void {
    this.gl.deleteTexture(this.texture);
    this.gl.deleteFramebuffer(this.source);
    this.gl.deleteFramebuffer(this.layer);
  }
}
