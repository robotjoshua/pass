import type { ModelInput } from '../media/media-input';
import type { Model, ModelGeometry, ModelTexture, TextureWrap } from '../media/model';
import modelFragmentSource from './model.frag?raw';
import modelVertexSource from './model.vert?raw';
import type { RenderTarget } from './render-target';
import { compileShader, linkProgram } from './shader-program';

/**
 * How many samples each pixel takes while a model is drawn. Four is what
 * every WebGL2 device offers, and enough to turn stair-stepped edges smooth.
 */
const SAMPLES = 4;

/** How far textures seen at a slant are sharpened, where the GPU can. */
const ANISOTROPY = 8;

/** Where each vertex attribute is bound. `model.vert` names the same numbers. */
const POSITION = 0;
const NORMAL = 1;
const UV = 2;
const COLOR = 3;

/** One mesh on the GPU. */
interface GpuMesh {
  /** Remembers which buffer feeds which attribute, so a draw binds one thing. */
  readonly vertexArray: WebGLVertexArrayObject;
  readonly buffers: readonly WebGLBuffer[];
  /** How many indices it draws: three for each triangle. */
  readonly count: number;
}

const ALPHA_MODES = { opaque: 0, mask: 1, blend: 2 } as const;

/**
 * Draws a 3D model into a render target. Unlike every other pass in PASS,
 * which covers the frame with one triangle, this one draws real geometry: it
 * keeps each mesh in buffers on the GPU, uses a depth buffer so that near
 * surfaces hide far ones, and takes several samples per pixel so that edges
 * come out smooth. The finished picture is then copied into the target,
 * which is an ordinary texture the effects can read.
 */
export class ModelPass {
  private readonly program: WebGLProgram;
  private readonly uniforms: Readonly<Record<string, WebGLUniformLocation | null>>;
  /** A single white pixel, read by materials that have no picture. */
  private readonly white: WebGLTexture;
  /** Where the model is drawn: colour and depth with several samples a pixel. */
  private readonly framebuffer: WebGLFramebuffer;
  private readonly color: WebGLRenderbuffer;
  private readonly depth: WebGLRenderbuffer;
  private readonly samples: number;
  private width = 0;
  private height = 0;

  private model: Model | null = null;
  private meshes: GpuMesh[] = [];
  private readonly textures = new Map<ModelTexture, WebGLTexture>();
  /** The instances drawn first, in any order, and those drawn after, far to near. */
  private solid: number[] = [];
  private blended: number[] = [];
  /** How far each instance is from the camera, for sorting the blended ones. */
  private distances = new Float32Array(0);
  private readonly farthestFirst = (a: number, b: number): number =>
    (this.distances[b] ?? 0) - (this.distances[a] ?? 0);

  constructor(private readonly gl: WebGL2RenderingContext) {
    const vertex = compileShader(gl, gl.VERTEX_SHADER, modelVertexSource);
    if (!vertex.ok) {
      throw new Error(`The model vertex shader failed to compile: ${vertex.log}`);
    }
    const linked = linkProgram(gl, gl.FRAGMENT_SHADER, modelFragmentSource, vertex.shader);
    // The program keeps its own copy of the compiled code.
    gl.deleteShader(vertex.shader);
    if (!linked.ok) {
      throw new Error(`The model shader failed to compile: ${linked.log}`);
    }
    this.program = linked.program;
    // Locations are looked up once here, never while drawing a frame.
    this.uniforms = Object.fromEntries(
      [
        'uModel',
        'uViewProjection',
        'uNormalMatrix',
        'uBaseTexture',
        'uBaseColor',
        'uMetallic',
        'uRoughness',
        'uEmissive',
        'uAlphaMode',
        'uAlphaCutoff',
        'uEye',
        'uLight',
      ].map((name) => [name, gl.getUniformLocation(linked.program, name)]),
    );

    this.white = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.white);
    const pixel = new Uint8Array([255, 255, 255, 255]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);

    this.framebuffer = gl.createFramebuffer();
    this.color = gl.createRenderbuffer();
    this.depth = gl.createRenderbuffer();
    const most: unknown = gl.getParameter(gl.MAX_SAMPLES);
    this.samples = Math.min(SAMPLES, typeof most === 'number' ? most : SAMPLES);
  }

  /**
   * Copy a model's meshes and pictures to the GPU, replacing the model that
   * was there. Pass null to hold none.
   */
  setModel(model: Model | null): void {
    if (model === this.model) {
      return;
    }
    this.release();
    this.model = model;
    if (!model) {
      return;
    }
    this.meshes = model.geometries.map((geometry) => this.createMesh(geometry));
    for (const { texture } of model.materials) {
      if (texture && !this.textures.has(texture)) {
        this.textures.set(texture, this.createTexture(texture));
      }
    }
    // See-through surfaces are drawn after the solid ones, so what is behind
    // them is already in the frame to be seen through them.
    const isBlended = (index: number): boolean => {
      const geometry = model.geometries[model.instances[index]?.geometry ?? -1];
      return model.materials[geometry?.material ?? -1]?.alpha === 'blend';
    };
    const all = model.instances.map((_, index) => index);
    this.solid = all.filter((index) => !isBlended(index));
    this.blended = all.filter(isBlended);
    this.distances = new Float32Array(model.instances.length);
  }

  /** Draw the model into `target` as the input's camera sees it. */
  draw(target: RenderTarget, input: ModelInput): void {
    const { gl, model, uniforms } = this;
    if (!model) {
      return;
    }
    const { width, height } = target;
    if (width !== this.width || height !== this.height) {
      this.allocate(width, height);
    }
    const { view, settings } = input;
    const [red, green, blue] = settings.background;

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.viewport(0, 0, width, height);
    // Start from the background colour, with every pixel's depth at "as far
    // as it goes", so the first surface drawn anywhere is the nearest so far.
    gl.depthMask(true);
    gl.clearColor(red, green, blue, 1);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    // The depth test: a pixel is drawn only where the new surface is nearer
    // than what the depth buffer holds, so meshes can be drawn in any order.
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.cullFace(gl.BACK);

    gl.useProgram(this.program);
    gl.uniformMatrix4fv(uniforms.uViewProjection ?? null, false, view.viewProjection);
    gl.uniform3fv(uniforms.uEye ?? null, view.eye);
    gl.uniform3fv(uniforms.uLight ?? null, view.light);
    gl.uniform1i(uniforms.uBaseTexture ?? null, 0);
    gl.activeTexture(gl.TEXTURE0);
    // What a mesh without UVs or corner colours reads in their place.
    gl.vertexAttrib2f(UV, 0, 0);
    gl.vertexAttrib4f(COLOR, 1, 1, 1, 1);

    for (const index of this.solid) {
      this.drawInstance(model, index);
    }

    if (this.blended.length > 0) {
      for (const index of this.blended) {
        const center = model.instances[index]?.center;
        this.distances[index] = Math.hypot(
          (center?.[0] ?? 0) - (view.eye[0] ?? 0),
          (center?.[1] ?? 0) - (view.eye[1] ?? 0),
          (center?.[2] ?? 0) - (view.eye[2] ?? 0),
        );
      }
      this.blended.sort(this.farthestFirst);
      // A see-through surface is tested against the depth buffer but does
      // not write to it, or it would hide another see-through one behind it.
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      // Mix the colour by the surface's alpha, and leave the frame's own
      // alpha at 1 so the picture stays solid.
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      for (const index of this.blended) {
        this.drawInstance(model, index);
      }
      gl.disable(gl.BLEND);
      gl.depthMask(true);
    }

    // Every other pass assumes these are off, so they are put back.
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.frontFace(gl.CCW);
    gl.bindVertexArray(null);

    // Resolve: average each pixel's samples into the target texture, which
    // has one sample a pixel. This is where the smooth edges are made.
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.framebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, target.framebuffer);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  }

  dispose(): void {
    const { gl } = this;
    this.release();
    gl.deleteProgram(this.program);
    gl.deleteTexture(this.white);
    gl.deleteFramebuffer(this.framebuffer);
    gl.deleteRenderbuffer(this.color);
    gl.deleteRenderbuffer(this.depth);
  }

  /** Draw one placed mesh with its material. The program is already in use. */
  private drawInstance(model: Model, index: number): void {
    const { gl, uniforms } = this;
    const instance = model.instances[index];
    const mesh = instance && this.meshes[instance.geometry];
    const material = model.materials[model.geometries[instance?.geometry ?? -1]?.material ?? -1];
    if (!instance || !mesh || !material) {
      return;
    }
    gl.uniformMatrix4fv(uniforms.uModel ?? null, false, instance.matrix);
    gl.uniformMatrix3fv(uniforms.uNormalMatrix ?? null, false, instance.normalMatrix);
    gl.uniform4fv(uniforms.uBaseColor ?? null, material.color);
    gl.uniform1f(uniforms.uMetallic ?? null, material.metallic);
    gl.uniform1f(uniforms.uRoughness ?? null, material.roughness);
    gl.uniform3fv(uniforms.uEmissive ?? null, material.emissive);
    gl.uniform1i(uniforms.uAlphaMode ?? null, ALPHA_MODES[material.alpha]);
    gl.uniform1f(uniforms.uAlphaCutoff ?? null, material.cutoff);
    const texture = material.texture && this.textures.get(material.texture);
    gl.bindTexture(gl.TEXTURE_2D, texture ?? this.white);

    // Triangles facing away from the camera are skipped, which halves the
    // work on a closed mesh. Which way a triangle faces is told from the
    // order of its corners on screen, and a mirrored mesh has them reversed.
    if (material.doubleSided) {
      gl.disable(gl.CULL_FACE);
    } else {
      gl.enable(gl.CULL_FACE);
    }
    gl.frontFace(instance.mirrored ? gl.CW : gl.CCW);

    gl.bindVertexArray(mesh.vertexArray);
    gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, 0);
  }

  /** Size the multisampled colour and depth buffers to the frame. */
  private allocate(width: number, height: number): void {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.color);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, gl.RGBA8, width, height);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, this.color);
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.depth);
    gl.renderbufferStorageMultisample(
      gl.RENDERBUFFER,
      this.samples,
      gl.DEPTH_COMPONENT24,
      width,
      height,
    );
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.depth);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) {
      throw new Error(`The model's render target is incomplete (status ${status}).`);
    }
    this.width = width;
    this.height = height;
  }

  /** Put one mesh's numbers in buffers on the GPU and describe their layout. */
  private createMesh(geometry: ModelGeometry): GpuMesh {
    const { gl } = this;
    const vertexArray = gl.createVertexArray();
    gl.bindVertexArray(vertexArray);
    const buffers: WebGLBuffer[] = [];
    const attribute = (location: number, values: Float32Array | null, size: number): void => {
      if (!values) {
        return;
      }
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, values, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0);
      buffers.push(buffer);
    };
    attribute(POSITION, geometry.positions, 3);
    attribute(NORMAL, geometry.normals, 3);
    attribute(UV, geometry.uvs, 2);
    attribute(COLOR, geometry.colors, 4);

    const indices = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geometry.indices, gl.STATIC_DRAW);
    buffers.push(indices);
    gl.bindVertexArray(null);
    return { vertexArray, buffers, count: geometry.indices.length };
  }

  /** Upload one of a model's pictures, with smaller copies for when it is far away. */
  private createTexture(source: ModelTexture): WebGLTexture {
    const { gl } = this;
    const wrap = (mode: TextureWrap): number => {
      if (mode === 'clamp') {
        return gl.CLAMP_TO_EDGE;
      }
      return mode === 'mirror' ? gl.MIRRORED_REPEAT : gl.REPEAT;
    };
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    // The picture holds screen values. Storing it as sRGB makes WebGL turn
    // each read into an amount of light, which is what lighting sums need.
    // glTF counts a picture's rows from the top, as the browser stores them,
    // so nothing is flipped.
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, source.image);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, source.nearest ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap(source.wrapS));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap(source.wrapT));
    // Keeps a picture sharp on a surface seen at a slant, such as a floor.
    const anisotropic = gl.getExtension('EXT_texture_filter_anisotropic');
    if (anisotropic) {
      const most: unknown = gl.getParameter(anisotropic.MAX_TEXTURE_MAX_ANISOTROPY_EXT);
      gl.texParameterf(
        gl.TEXTURE_2D,
        anisotropic.TEXTURE_MAX_ANISOTROPY_EXT,
        Math.min(ANISOTROPY, typeof most === 'number' ? most : 1),
      );
    }
    return texture;
  }

  /** Delete the current model's buffers and textures. */
  private release(): void {
    const { gl } = this;
    for (const mesh of this.meshes) {
      gl.deleteVertexArray(mesh.vertexArray);
      for (const buffer of mesh.buffers) {
        gl.deleteBuffer(buffer);
      }
    }
    for (const texture of this.textures.values()) {
      gl.deleteTexture(texture);
    }
    this.meshes = [];
    this.textures.clear();
    this.solid = [];
    this.blended = [];
    this.model = null;
  }
}
