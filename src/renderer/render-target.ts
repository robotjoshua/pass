import { createTexture } from './texture';

/**
 * How a render target stores each pixel. `byte` is 8 bits a channel: 256
 * steps from 0 to 1, with anything outside clipped. `half` is a 16-bit float
 * a channel, which keeps values below 0 and above 1, such as light brighter
 * than white or a pixel position. Its steps are eight times finer near white
 * and finer still toward black, because a float's steps shrink with the
 * value it holds. Drawing into it needs `EXT_color_buffer_float` or
 * `EXT_color_buffer_half_float`; see `chainFormat`.
 */
export type RenderTargetFormat = 'byte' | 'half';

/**
 * Choose how the pictures passed from one pass to the next are stored: in
 * half floats where the browser can draw into them, which is nearly
 * everywhere, and in bytes elsewhere. A WebGL2 context can read half-float
 * textures, and filter them, without any extension, but drawing into one
 * needs either of the two named here, and asking for one switches it on.
 * Call it again after a lost context, which takes extensions with it.
 */
export function chainFormat(gl: WebGL2RenderingContext): RenderTargetFormat {
  const drawable =
    gl.getExtension('EXT_color_buffer_float') !== null ||
    gl.getExtension('EXT_color_buffer_half_float') !== null;
  return drawable ? 'half' : 'byte';
}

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
    private readonly format: RenderTargetFormat,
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
    if (this.format === 'half') {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    this.currentWidth = width;
    this.currentHeight = height;
  }

  dispose(): void {
    this.gl.deleteFramebuffer(this.framebuffer);
    this.gl.deleteTexture(this.texture);
  }
}
