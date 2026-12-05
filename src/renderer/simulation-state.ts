import type { RenderTargetFormat } from './render-target';
import { createTexture } from './texture';

/**
 * One copy of a simulation's state: one texture, or two drawn together by
 * one draw, each a colour attachment of the same framebuffer.
 */
interface StateCopy {
  readonly framebuffer: WebGLFramebuffer;
  readonly textures: readonly WebGLTexture[];
}

/** The colour attachments a state with this many textures draws into. */
function attachments(gl: WebGL2RenderingContext, count: number): GLenum[] {
  return Array.from({ length: count }, (_, index) => gl.COLOR_ATTACHMENT0 + index);
}

/**
 * The state a simulation keeps from one step to the next: velocities,
 * concentrations, agents, whatever its shader stores. A step cannot read the
 * texture it draws into, so there are two copies; each step reads one and
 * draws the other, and then they swap, the same ping-pong as a feedback
 * effect's. Unlike a feedback picture, the state outlives a change of frame
 * size: it is resampled into the new size, so dragging a panel does not
 * restart a simulation that took a minute to grow.
 */
export class SimulationState {
  private read: StateCopy;
  private write: StateCopy;
  private currentWidth: number;
  private currentHeight: number;
  /**
   * How many steps have been drawn since the state was cleared. The shader
   * reads it as `uStep`, and draws its starting state at step 0.
   */
  steps = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    width: number,
    height: number,
    private readonly layers: number,
    private readonly format: RenderTargetFormat,
  ) {
    this.currentWidth = width;
    this.currentHeight = height;
    this.read = this.createCopy(width, height);
    this.write = this.createCopy(width, height);
  }

  get width(): number {
    return this.currentWidth;
  }

  get height(): number {
    return this.currentHeight;
  }

  /** How many textures each copy holds: 1, or 2 for a shader that reads `uState2`. */
  get textureCount(): number {
    return this.layers;
  }

  /** The textures the last step drew, which the next step and the picture read. */
  get textures(): readonly WebGLTexture[] {
    return this.read.textures;
  }

  /** The framebuffer the next step draws into. */
  get target(): WebGLFramebuffer {
    return this.write.framebuffer;
  }

  /** What the two copies take on the GPU, in bytes. */
  get bytes(): number {
    const texel = this.format === 'half' ? 8 : 4;
    return 2 * this.layers * this.currentWidth * this.currentHeight * texel;
  }

  /** Make the copy just drawn the one the next step reads. */
  swap(): void {
    const drawn = this.write;
    this.write = this.read;
    this.read = drawn;
    this.steps += 1;
  }

  /** Start again: the next step is step 0, which draws the starting state. */
  restart(): void {
    this.steps = 0;
  }

  /**
   * Change the state's size, keeping what it holds. The current state is
   * stretched into a new texture with a smoothing blit, which is close enough
   * for fields such as concentrations and trails, and a simulation of cells
   * settles again within a few steps.
   */
  resize(width: number, height: number): void {
    if (width === this.currentWidth && height === this.currentHeight) {
      return;
    }
    const { gl } = this;
    const resized = this.createCopy(width, height);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.read.framebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, resized.framebuffer);
    for (let index = 0; index < this.layers; index += 1) {
      // A blit copies from one read buffer into the draw buffers that are
      // on, so each texture is copied by itself with only its own one on.
      gl.readBuffer(gl.COLOR_ATTACHMENT0 + index);
      gl.drawBuffers(
        attachments(gl, this.layers).map((attachment, at) => (at === index ? attachment : gl.NONE)),
      );
      gl.blitFramebuffer(
        0,
        0,
        this.currentWidth,
        this.currentHeight,
        0,
        0,
        width,
        height,
        gl.COLOR_BUFFER_BIT,
        gl.LINEAR,
      );
    }
    gl.drawBuffers(attachments(gl, this.layers));
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    this.deleteCopy(this.read);
    this.deleteCopy(this.write);
    this.read = resized;
    this.write = this.createCopy(width, height);
    this.currentWidth = width;
    this.currentHeight = height;
  }

  dispose(): void {
    this.deleteCopy(this.read);
    this.deleteCopy(this.write);
  }

  private createCopy(width: number, height: number): StateCopy {
    const { gl } = this;
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    const textures = attachments(gl, this.layers).map((attachment) => {
      const texture = createTexture(gl);
      if (this.format === 'half') {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
      } else {
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA8,
          width,
          height,
          0,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          null,
        );
      }
      gl.framebufferTexture2D(gl.FRAMEBUFFER, attachment, gl.TEXTURE_2D, texture, 0);
      return texture;
    });
    // Which attachments a draw writes is part of the framebuffer, so it is
    // set once here and every step's draw writes all of them.
    gl.drawBuffers(attachments(gl, this.layers));
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (status !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) {
      throw new Error(`A simulation's state is incomplete (status ${status}).`);
    }
    return { framebuffer, textures };
  }

  private deleteCopy(copy: StateCopy): void {
    this.gl.deleteFramebuffer(copy.framebuffer);
    for (const texture of copy.textures) {
      this.gl.deleteTexture(texture);
    }
  }
}
