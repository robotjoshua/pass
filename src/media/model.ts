import type { Matrix4 } from './matrix';

/** A picture a material is painted with, and how it repeats past its edges. */
export interface ModelTexture {
  readonly image: ImageBitmap;
  readonly wrapS: TextureWrap;
  readonly wrapT: TextureWrap;
  /** True when the file asks for hard pixels where the picture is enlarged. */
  readonly nearest: boolean;
  /**
   * True for a picture of colours, which is stored as screen values. False
   * for one that holds plain numbers, such as a normal map.
   */
  readonly color: boolean;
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
  /**
   * A picture whose green is multiplied into `roughness` and whose blue into
   * `metallic`, or null.
   */
  readonly surfaceTexture: ModelTexture | null;
  /** A normal map, which tilts the surface from pixel to pixel, or null. */
  readonly normalTexture: ModelTexture | null;
  /** How strongly the normal map tilts. 1 is as the file was made. */
  readonly normalScale: number;
  /** A picture whose red darkens the creases light cannot reach, or null. */
  readonly occlusionTexture: ModelTexture | null;
  /** How much of that darkening is applied, 0 to 1. */
  readonly occlusionStrength: number;
  /** Light the surface gives off by itself. */
  readonly emissive: readonly [number, number, number];
  /** A picture multiplied into `emissive`, or null. */
  readonly emissiveTexture: ModelTexture | null;
  readonly alpha: AlphaMode;
  /** With `mask`, the alpha below which nothing is drawn. */
  readonly cutoff: number;
  /** True when the back of each triangle is drawn too. */
  readonly doubleSided: boolean;
}

/**
 * A mesh's morph targets: other shapes it can be pulled toward, such as a
 * smile on a face. Each target is stored as how far it moves every corner,
 * and a weight for each says how much of it is mixed in.
 */
export interface ModelMorphs {
  /** How many targets there are. */
  readonly count: number;
  /** For each target in turn, how far it moves each corner: x, y, z. */
  readonly positions: Float32Array;
  /** The same for each corner's normal, or null when no target turns them. */
  readonly normals: Float32Array | null;
  /** For each target, how far it moves the corner it moves most. */
  readonly reaches: Float32Array;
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
  /**
   * For each corner, the four joints of a skin that move it, as places in
   * the skin's list, or null for a mesh that no skin bends.
   */
  readonly joints: Float32Array | null;
  /** How much each of those four joints counts. Each corner's four add up to 1. */
  readonly jointWeights: Float32Array | null;
  /** The joint that moves most of the mesh, which its middle follows, or -1. */
  readonly anchor: number;
  /** Its morph targets, or null with none. */
  readonly morphs: ModelMorphs | null;
  /** The middle of the box the mesh fills, in its own space: x, y, z. */
  readonly middle: Float32Array;
  /** How far the farthest corner of the mesh is from that middle. */
  readonly reach: number;
  /** The material it is drawn with, as a place in the model's list. */
  readonly material: number;
}

/**
 * One use of a mesh in the scene. The same mesh can be placed many times.
 * Where it is placed is kept up to date as an animation moves the model.
 */
export interface ModelInstance {
  /** The mesh, as a place in the model's list. */
  readonly geometry: number;
  /** The node it hangs from, as a place in the model's list. */
  readonly node: number;
  /** Where the scene puts it. */
  readonly matrix: Matrix4;
  /** The 3 × 3 matrix that turns its normals to match. */
  readonly normalMatrix: Float32Array;
  /** True when the matrix mirrors the mesh, which turns its triangles over. */
  mirrored: boolean;
  /** The middle of it in the scene, x, y, z. */
  readonly center: Float32Array;
  /**
   * The skin that bends it, as a place in the model's list, or -1. A skinned
   * mesh is placed by its joints, and its own matrix is not used.
   */
  readonly skin: number;
  /**
   * How much of each morph target is mixed in at this moment, or null for a
   * mesh with none. Meshes that hang from one node share the same weights.
   */
  readonly morphWeights: Float32Array | null;
}

/**
 * A skin: the set of nodes, its joints, that bend a mesh the way bones move
 * a body. Each corner of the mesh follows up to four of them.
 */
export interface ModelSkin {
  /** Its joints, as places in the model's list of nodes. */
  readonly joints: readonly number[];
  /**
   * For each joint, sixteen numbers: the matrix that takes a corner from
   * where the mesh was modelled into that joint's own space. It undoes the
   * pose the skeleton had when the mesh was tied to it.
   */
  readonly inverseBind: Float32Array;
  /**
   * For each joint, sixteen numbers: where the joint puts its corners in
   * the scene at this moment. Kept up to date as an animation plays.
   */
  readonly matrices: Float32Array;
}

/**
 * One node of the scene's tree. A node places whatever hangs from it,
 * meshes and other nodes alike, relative to its own parent.
 */
export interface ModelNode {
  /** Its parent, as a place in the model's list, or -1 at the top of the tree. */
  readonly parent: number;
  /**
   * Its pose when nothing is animated, as ten numbers: a move (x, y, z), a
   * turn (a quaternion, x, y, z, w) and a scale (x, y, z).
   */
  readonly rest: Float32Array;
  /** Its matrix, when the file gives one in place of a pose. Never animated. */
  readonly matrix: Matrix4 | null;
  /**
   * The morph weights of the mesh on it when nothing is animated, or null
   * when its mesh has no morph targets.
   */
  readonly morphWeights: Float32Array | null;
}

/**
 * One node's move, turn or scale over time, or the morph weights of its
 * mesh, as a list of keys.
 */
export interface ModelChannel {
  /** The node it drives, as a place in the model's list. */
  readonly node: number;
  readonly path: 'translation' | 'rotation' | 'scale' | 'weights';
  /** How many numbers make one value: 3, 4 for a turn, or one for each morph target. */
  readonly size: number;
  /** The time of each key in seconds, rising. */
  readonly times: Float32Array;
  /**
   * The value at each key. A `cubic` channel holds three values for each
   * key: the slope arriving, the value and the slope leaving.
   */
  readonly values: Float32Array;
  /** How the value is found between two keys. */
  readonly interpolation: 'linear' | 'step' | 'cubic';
}

/**
 * A shape key: one of the other shapes a model can be pulled toward, as the
 * user sees it. It is one morph target, or several with the same name on
 * different meshes, which are set together.
 */
export interface ModelShape {
  readonly name: string;
  /** The targets it sets: a node, and a place in the weights of that node's mesh. */
  readonly targets: readonly { readonly node: number; readonly index: number }[];
  /** The weight the file gives it. */
  readonly rest: number;
  /** How far it moves, at a weight of 1, the corner it moves most, in the scene. */
  readonly reach: number;
}

/** A named animation: the channels that play together. */
export interface ModelAnimation {
  readonly name: string;
  /** How long it lasts, in seconds. */
  readonly duration: number;
  readonly channels: readonly ModelChannel[];
}

/** A 3D model as plain data, read from a file and ready to be drawn. */
export interface Model {
  readonly geometries: readonly ModelGeometry[];
  readonly instances: readonly ModelInstance[];
  readonly materials: readonly ModelMaterial[];
  /** The scene's tree, with every parent before its children. */
  readonly nodes: readonly ModelNode[];
  /** The skins that bend its meshes. Empty for a model with no bones. */
  readonly skins: readonly ModelSkin[];
  /** The clips that move meshes. Empty for a model that stands still. */
  readonly animations: readonly ModelAnimation[];
  /** Its shape keys. Empty for a model with no morph targets. */
  readonly shapes: readonly ModelShape[];
  /** The middle of the whole scene, x, y, z. */
  readonly center: Float32Array;
  /**
   * The radius of a ball about the centre that holds all of it, wherever
   * its animations take it, with its shape keys as the file has them.
   */
  readonly radius: number;
  /** How many triangles a frame draws. */
  readonly triangles: number;
  /** The names of pictures the file asks for that could not be read. */
  readonly missingTextures: readonly string[];
  /** Release the pictures the model holds. */
  dispose(): void;
}
