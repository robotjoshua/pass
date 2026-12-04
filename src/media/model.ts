import type { Matrix4 } from './matrix';

/** A picture a material is painted with, and how it repeats past its edges. */
export interface ModelTexture {
  readonly image: ImageBitmap;
  readonly wrapS: TextureWrap;
  readonly wrapT: TextureWrap;
  /** True when the file asks for hard pixels where the picture is enlarged. */
  readonly nearest: boolean;
}

/** What a texture shows beyond its edge: itself again, its mirror image, or its last pixel. */
export type TextureWrap = 'repeat' | 'mirror' | 'clamp';

/** How a material's alpha is used: ignored, as a cut-out, or as see-through. */
export type AlphaMode = 'opaque' | 'mask' | 'blend';

/** What a surface is made of, in glTF's metallic-roughness terms. */
export interface ModelMaterial {
  /** Red, green, blue and alpha, as amounts of light, not screen values. */
  readonly color: readonly [number, number, number, number];
  /** A picture multiplied into the colour, or null. */
  readonly texture: ModelTexture | null;
  /** 0 for paint, plastic or stone, 1 for bare metal. */
  readonly metallic: number;
  /** 0 for a mirror finish, 1 for chalk. */
  readonly roughness: number;
  /** Light the surface gives off by itself. */
  readonly emissive: readonly [number, number, number];
  readonly alpha: AlphaMode;
  /** With `mask`, the alpha below which nothing is drawn. */
  readonly cutoff: number;
  /** True when the back of each triangle is drawn too. */
  readonly doubleSided: boolean;
}

/** One mesh: its corners, and the triangles that join them. */
export interface ModelGeometry {
  /** x, y, z for each corner. */
  readonly positions: Float32Array;
  /** The direction the surface faces at each corner, x, y, z, one unit long. */
  readonly normals: Float32Array;
  /** Where each corner sits on the material's picture, or null with none. */
  readonly uvs: Float32Array | null;
  /** A colour for each corner, r, g, b, a, or null with none. */
  readonly colors: Float32Array | null;
  /** Three corner numbers for each triangle. */
  readonly indices: Uint32Array;
  /** The material it is drawn with, as a place in the model's list. */
  readonly material: number;
}

/** One use of a mesh in the scene. The same mesh can be placed many times. */
export interface ModelInstance {
  /** The mesh, as a place in the model's list. */
  readonly geometry: number;
  /** Where the scene puts it. */
  readonly matrix: Matrix4;
  /** The 3 × 3 matrix that turns its normals to match. */
  readonly normalMatrix: Float32Array;
  /** True when the matrix mirrors the mesh, which turns its triangles over. */
  readonly mirrored: boolean;
  /** The middle of it in the scene, x, y, z. */
  readonly center: Float32Array;
}

/** A 3D model as plain data, read from a file and ready to be drawn. */
export interface Model {
  readonly geometries: readonly ModelGeometry[];
  readonly instances: readonly ModelInstance[];
  readonly materials: readonly ModelMaterial[];
  /** The middle of the whole scene, x, y, z. */
  readonly center: Float32Array;
  /** The radius of a ball about the centre that holds all of it. */
  readonly radius: number;
  /** How many triangles a frame draws. */
  readonly triangles: number;
  /** The names of pictures the file asks for that could not be read. */
  readonly missingTextures: readonly string[];
  /** Release the pictures the model holds. */
  dispose(): void;
}
