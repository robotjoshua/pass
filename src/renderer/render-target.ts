import { createTexture } from './texture';

/**
 * A texture that can be drawn into. Rendering normally goes to the screen; a
 * framebuffer redirects it into a texture instead, so a later pass can read
 * the result. This is the building block of every multi-pass effect.
 */
export class RenderTarget {
  readonly texture: WebGLTexture;
  readonly framebuffer: WebGLFramebuffer;
  private currentWidth = 0;
  private currentHeight = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    width: number,
    height: number,
  ) {
    this.texture = createTexture(gl);
    this.framebuffer = gl.createFramebuffer();
    this.resize(width, height);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texture, 0);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    if (status !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) {
      throw new Error(`Render target is incomplete (status ${status}).`);
    }
  }

  get width(): number {
    return this.currentWidth;
  }

  get height(): number {
    return this.currentHeight;
  }

  /** Reallocate the texture at a new size. Its previous contents are lost. */
  resize(width: number, height: number): void {
    if (width === this.currentWidth && height === this.currentHeight) {
      return;
    }
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    this.currentWidth = width;
    this.currentHeight = height;
  }

  dispose(): void {
    this.gl.deleteFramebuffer(this.framebuffer);
    this.gl.deleteTexture(this.texture);
  }
}
