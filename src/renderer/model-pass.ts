import type { ModelInput } from '../media/media-input';
import type {
  Model,
  ModelGeometry,
  ModelMaterial,
  ModelMorphs,
  ModelSkin,
  ModelTexture,
  TextureWrap,
} from '../media/model';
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
const JOINTS = 4;
const JOINT_WEIGHTS = 5;

/**
 * The most morph targets mixed into a mesh in one draw. `model.vert` names
 * the same number. A mesh can have more; the strongest are the ones sent.
 */
const MORPH_LIMIT = 32;

/** How many pixels wide a morph picture is made, where the GPU allows it. */
const MORPH_WIDTH = 2048;

/** A mesh's morph targets on the GPU, as a picture the vertex shader reads. */
interface GpuMorphs {
  readonly texture: WebGLTexture;
  /** How many corners the mesh has: the pixels one target takes. */
  readonly corners: number;
  /** How many targets the picture holds. */
  readonly targets: number;
  /** True when the picture holds the targets' normals after their positions. */
  readonly normals: boolean;
}

/** One mesh on the GPU. */
interface GpuMesh {
  /** Remembers which buffer feeds which attribute, so a draw binds one thing. */
  readonly vertexArray: WebGLVertexArrayObject;
  readonly buffers: readonly WebGLBuffer[];
  /** How many indices it draws: three for each triangle. */
  readonly count: number;
  readonly morphs: GpuMorphs | null;
}

const ALPHA_MODES = { opaque: 0, mask: 1, blend: 2 } as const;

/**
 * The pictures a material can have, each with the sampler that reads it. A
 * picture's place in the list is the texture unit it is bound to.
 */
const PICTURES: readonly {
  readonly uniform: string;
  readonly of: (material: ModelMaterial) => ModelTexture | null;
}[] = [
  { uniform: 'uBaseTexture', of: (material) => material.texture },
  { uniform: 'uSurfaceTexture', of: (material) => material.surfaceTexture },
  { uniform: 'uNormalTexture', of: (material) => material.normalTexture },
  { uniform: 'uOcclusionTexture', of: (material) => material.occlusionTexture },
  { uniform: 'uEmissiveTexture', of: (material) => material.emissiveTexture },
];

/** The texture units after the pictures: a skin's joints and a mesh's morph targets. */
const JOINT_UNIT = PICTURES.length;
const MORPH_UNIT = PICTURES.length + 1;

/**
 * Draws a 3D model into a render target. Unlike every other pass in PASS,
 * which covers the frame with one triangle, this one draws real geometry: it
 * keeps each mesh in buffers on the GPU, uses a depth buffer so that near
 * surfaces hide far ones, and takes several samples per pixel so that edges
 * come out smooth. The finished picture is then copied into the target,
 * which is an ordinary texture the effects can read.
 *
 * The same draw writes a second picture, how far each surface is from the
 * camera as a grey, which can be copied out as the model's depth map.
 *
 * A mesh that bends or changes shape is not rebuilt here. Its corners stay
 * on the GPU as they were modelled, and the vertex shader moves them each
 * frame from two pictures of numbers: one holding the matrices of a skin's
 * joints, sent again whenever the pose changes, and one holding a mesh's
 * morph targets, sent once.
 */
export class ModelPass {
  private readonly program: WebGLProgram;
  private readonly uniforms: Readonly<Record<string, WebGLUniformLocation | null>>;
  /** A single white pixel, read by materials that have no picture. */
  private readonly white: WebGLTexture;
  /**
   * Where the model is drawn, with several samples a pixel: its colour, its
   * distance from the camera as a grey, and the depth buffer that sorts near
   * from far while drawing.
   */
  private readonly framebuffer: WebGLFramebuffer;
  private readonly color: WebGLRenderbuffer;
  private readonly distance: WebGLRenderbuffer;
  private readonly depth: WebGLRenderbuffer;
  /** Which of the two pictures a draw writes: both, or the colour alone. */
  private readonly bothPictures: number[];
  private readonly colorOnly: number[];
  /** What each picture is cleared to: the background, and "as far as it goes". */
  private readonly background = new Float32Array([0, 0, 0, 1]);
  private readonly farthest = new Float32Array([1, 1, 1, 1]);
  private readonly samples: number;
  private width = 0;
  private height = 0;

  private model: Model | null = null;
  private meshes: GpuMesh[] = [];
  private readonly textures = new Map<ModelTexture, WebGLTexture>();
  /** A picture of joint matrices for each of the model's skins. */
  private jointTextures: WebGLTexture[] = [];
  /** The morph targets chosen for the draw in hand, and how much of each. */
  private readonly morphTargets = new Int32Array(MORPH_LIMIT);
  private readonly morphWeights = new Float32Array(MORPH_LIMIT);
  private readonly maxTextureSize: number;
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
        ...PICTURES.map((picture) => picture.uniform),
        'uNormalMapped',
        'uNormalScale',
        'uOcclusionStrength',
        'uBaseColor',
        'uMetallic',
        'uRoughness',
        'uEmissive',
        'uAlphaMode',
        'uAlphaCutoff',
        'uEye',
        'uLight',
        'uRange',
        'uSkinned',
        'uJointTexture',
        'uMorphCount',
        'uMorphTargets',
        'uMorphWeights',
        'uMorphTexture',
        'uMorphCorners',
        'uMorphTotal',
        'uMorphNormals',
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
    this.distance = gl.createRenderbuffer();
    this.depth = gl.createRenderbuffer();
    this.bothPictures = [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1];
    this.colorOnly = [gl.COLOR_ATTACHMENT0, gl.NONE];
    const most: unknown = gl.getParameter(gl.MAX_SAMPLES);
    this.samples = Math.min(SAMPLES, typeof most === 'number' ? most : SAMPLES);
    const largest: unknown = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.maxTextureSize = typeof largest === 'number' ? largest : MORPH_WIDTH;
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
    this.jointTextures = model.skins.map((skin) => this.createJointTexture(skin));
    for (const material of model.materials) {
      for (const picture of PICTURES) {
        const texture = picture.of(material);
        if (texture && !this.textures.has(texture)) {
          this.textures.set(texture, this.createTexture(texture));
        }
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

  /**
   * Draw the model into `target` as the input's camera sees it. Given a
   * second target, its depth map is copied there too.
   */
  draw(target: RenderTarget, input: ModelInput, depthTarget: RenderTarget | null): void {
    const { gl, model, uniforms } = this;
    if (!model) {
      return;
    }
    const { width, height } = target;
    if (width !== this.width || height !== this.height) {
      this.allocate(width, height);
    }
    const { view, settings } = input;
    this.background.set(settings.background);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.viewport(0, 0, width, height);
    gl.drawBuffers(this.bothPictures);
    // Start from the background colour, with every pixel's distance and depth
    // at "as far as it goes", so the first surface drawn anywhere is the
    // nearest so far. The two pictures are cleared one by one because they
    // start from different values.
    gl.depthMask(true);
    gl.clearBufferfv(gl.COLOR, 0, this.background);
    gl.clearBufferfv(gl.COLOR, 1, this.farthest);
    gl.clearDepth(1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    // The depth test: a pixel is drawn only where the new surface is nearer
    // than what the depth buffer holds, so meshes can be drawn in any order.
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.cullFace(gl.BACK);

    gl.useProgram(this.program);
    gl.uniformMatrix4fv(uniforms.uViewProjection ?? null, false, view.viewProjection);
    gl.uniform3fv(uniforms.uEye ?? null, view.eye);
    gl.uniform3fv(uniforms.uLight ?? null, view.light);
    gl.uniform2fv(uniforms.uRange ?? null, view.range);
    // Each of a material's pictures is read from its own texture unit.
    for (let unit = 0; unit < PICTURES.length; unit += 1) {
      gl.uniform1i(uniforms[PICTURES[unit]?.uniform ?? ''] ?? null, unit);
    }
    gl.uniform1i(uniforms.uJointTexture ?? null, JOINT_UNIT);
    gl.uniform1i(uniforms.uMorphTexture ?? null, MORPH_UNIT);
    // What a mesh without UVs or corner colours reads in their place.
    gl.vertexAttrib2f(UV, 0, 0);
    gl.vertexAttrib4f(COLOR, 1, 1, 1, 1);

    // Send each skin's joints as they stand at this moment. The matrices
    // were worked out before the frame; this only copies them across.
    gl.activeTexture(gl.TEXTURE0 + JOINT_UNIT);
    for (const [index, skin] of model.skins.entries()) {
      gl.bindTexture(gl.TEXTURE_2D, this.jointTextures[index] ?? null);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        4,
        skin.joints.length,
        gl.RGBA,
        gl.FLOAT,
        skin.matrices,
      );
    }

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
      // It leaves the distance picture alone for the same reason: what is
      // seen through it is what the depth map should measure.
      gl.depthMask(false);
      gl.drawBuffers(this.colorOnly);
      gl.enable(gl.BLEND);
      // Mix the colour by the surface's alpha, and leave the frame's own
      // alpha at 1 so the picture stays solid.
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      for (const index of this.blended) {
        this.drawInstance(model, index);
      }
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.drawBuffers(this.bothPictures);
    }

    // Every other pass assumes these are off, so they are put back.
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.frontFace(gl.CCW);
    gl.bindVertexArray(null);

    // Resolve: average each pixel's samples into the target texture, which
    // has one sample a pixel. This is where the smooth edges are made.
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.framebuffer);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, target.framebuffer);
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    // The same for the distance picture, when something reads it. Averaging
    // gives the model's outline a soft step from its depth to the far value,
    // which is what keeps fog and blur from showing a hard edge there.
    if (depthTarget) {
      gl.readBuffer(gl.COLOR_ATTACHMENT1);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, depthTarget.framebuffer);
      gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
  }

  dispose(): void {
    const { gl } = this;
    this.release();
    gl.deleteProgram(this.program);
    gl.deleteTexture(this.white);
    gl.deleteFramebuffer(this.framebuffer);
    gl.deleteRenderbuffer(this.color);
    gl.deleteRenderbuffer(this.distance);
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
    gl.uniform1i(uniforms.uNormalMapped ?? null, material.normalTexture ? 1 : 0);
    gl.uniform1f(uniforms.uNormalScale ?? null, material.normalScale);
    gl.uniform1f(uniforms.uOcclusionStrength ?? null, material.occlusionStrength);
    // A picture the material does not have reads as white, which leaves the
    // number it would be multiplied into as it is.
    for (let unit = 0; unit < PICTURES.length; unit += 1) {
      const picture = PICTURES[unit]?.of(material);
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, (picture && this.textures.get(picture)) ?? this.white);
    }

    // The joints that bend it, when it has a skin. The white pixel stands
    // in otherwise, so the unit always holds a texture the shader may read.
    const joints = this.jointTextures[instance.skin];
    gl.uniform1i(uniforms.uSkinned ?? null, joints ? 1 : 0);
    gl.activeTexture(gl.TEXTURE0 + JOINT_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, joints ?? this.white);

    // The morph targets in use at this moment, when it has any.
    const { morphs } = mesh;
    const mixed =
      morphs && instance.morphWeights ? this.pickMorphs(instance.morphWeights, morphs.targets) : 0;
    gl.uniform1i(uniforms.uMorphCount ?? null, mixed);
    gl.activeTexture(gl.TEXTURE0 + MORPH_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, morphs?.texture ?? this.white);
    if (morphs && mixed > 0) {
      gl.uniform1iv(uniforms.uMorphTargets ?? null, this.morphTargets);
      gl.uniform1fv(uniforms.uMorphWeights ?? null, this.morphWeights);
      gl.uniform1i(uniforms.uMorphCorners ?? null, morphs.corners);
      gl.uniform1i(uniforms.uMorphTotal ?? null, morphs.targets);
      gl.uniform1i(uniforms.uMorphNormals ?? null, morphs.normals ? 1 : 0);
    }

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

  /**
   * Choose the morph targets to mix in for one draw: every one with a weight
   * that is not zero, or the strongest of them when there are more than the
   * shader takes. Returns how many were chosen.
   */
  private pickMorphs(weights: Float32Array, targets: number): number {
    let mixed = 0;
    for (let target = 0; target < Math.min(weights.length, targets); target += 1) {
      const weight = weights[target] ?? 0;
      if (weight === 0) {
        continue;
      }
      let slot = mixed;
      if (mixed < MORPH_LIMIT) {
        mixed += 1;
      } else {
        // The list is full: this one takes the place of the weakest in it,
        // if it is stronger.
        slot = 0;
        for (let other = 1; other < MORPH_LIMIT; other += 1) {
          if (Math.abs(this.morphWeights[other] ?? 0) < Math.abs(this.morphWeights[slot] ?? 0)) {
            slot = other;
          }
        }
        if (Math.abs(this.morphWeights[slot] ?? 0) >= Math.abs(weight)) {
          continue;
        }
      }
      this.morphTargets[slot] = target;
      this.morphWeights[slot] = weight;
    }
    return mixed;
  }

  /** Size the multisampled colour and depth buffers to the frame. */
  private allocate(width: number, height: number): void {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.color);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, gl.RGBA8, width, height);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, this.color);
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.distance);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, gl.RGBA8, width, height);
    gl.framebufferRenderbuffer(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT1,
      gl.RENDERBUFFER,
      this.distance,
    );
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
    attribute(JOINTS, geometry.joints, 4);
    attribute(JOINT_WEIGHTS, geometry.jointWeights, 4);

    const indices = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geometry.indices, gl.STATIC_DRAW);
    buffers.push(indices);
    gl.bindVertexArray(null);
    const corners = geometry.positions.length / 3;
    const morphs = geometry.morphs && this.createMorphs(geometry.morphs, corners);
    return { vertexArray, buffers, count: geometry.indices.length, morphs };
  }

  /**
   * Put a mesh's morph targets in a texture of numbers: one pixel for each
   * corner of each target, holding how far that target moves that corner,
   * then the same again for the normals. The pixels run on from row to row.
   * Returns null when they will not fit in one texture, and the mesh is
   * then drawn in its own shape.
   */
  private createMorphs(morphs: ModelMorphs, corners: number): GpuMorphs | null {
    const { gl } = this;
    const pixels = morphs.count * corners * (morphs.normals ? 2 : 1);
    const width = Math.min(MORPH_WIDTH, this.maxTextureSize);
    const height = Math.ceil(pixels / width);
    if (pixels === 0 || height > this.maxTextureSize) {
      return null;
    }
    // The rows have to be whole, so the last one is padded with zeros.
    const data = new Float32Array(width * height * 3);
    data.set(morphs.positions);
    if (morphs.normals) {
      data.set(morphs.normals, morphs.positions.length);
    }
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    // Three 32-bit floats a pixel, stored exactly. A texture like this can
    // be read one pixel at a time but not blended, which is all it needs.
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB32F, width, height, 0, gl.RGB, gl.FLOAT, data);
    this.readExactly();
    return { texture, corners, targets: morphs.count, normals: morphs.normals !== null };
  }

  /**
   * Make the texture that holds a skin's joint matrices: four pixels across
   * for the four columns of a matrix, and a row for each joint.
   */
  private createJointTexture(skin: ModelSkin): WebGLTexture {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA32F,
      4,
      skin.joints.length,
      0,
      gl.RGBA,
      gl.FLOAT,
      skin.matrices,
    );
    this.readExactly();
    return texture;
  }

  /** Set the bound texture to give back single pixels, unblended and unrepeated. */
  private readExactly(): void {
    const { gl } = this;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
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
    // A picture of colours holds screen values. Storing it as sRGB makes
    // WebGL turn each read into an amount of light, which is what lighting
    // sums need. A picture of numbers, such as a normal map, is stored and
    // read back exactly as it is. glTF counts a picture's rows from the top,
    // as the browser stores them, so nothing is flipped.
    const format = source.color ? gl.SRGB8_ALPHA8 : gl.RGBA8;
    gl.texImage2D(gl.TEXTURE_2D, 0, format, gl.RGBA, gl.UNSIGNED_BYTE, source.image);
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
      gl.deleteTexture(mesh.morphs?.texture ?? null);
    }
    for (const texture of this.jointTextures) {
      gl.deleteTexture(texture);
    }
    this.jointTextures = [];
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
