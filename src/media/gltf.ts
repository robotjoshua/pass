import type { FindFile } from './gltf-buffers';
import {
  fileName,
  indexOf,
  listOf,
  numberOf,
  numbersOf,
  openGltf,
  readBuffers,
  readUri,
  recordOf,
  refuseUnreadable,
  sliceOf,
} from './gltf-buffers';
import { readAnimations } from './gltf-animation';
import { readPrimitive } from './gltf-mesh';
import { readSkins } from './gltf-skin';
import { identity } from './matrix';
import type {
  Model,
  ModelGeometry,
  ModelInstance,
  ModelMaterial,
  ModelNode,
  ModelSkin,
  ModelTexture,
  TextureWrap,
} from './model';
import { createPose, POSE_SIZE } from './model-animation';
import { frameModel } from './model-bounds';
import type { NodeTargets } from './model-shapes';
import { groupShapes } from './model-shapes';

/** The sampler settings PASS reads, as glTF numbers them. */
const FILTER_NEAREST = 9728;
const WRAP_CLAMP = 33071;
const WRAP_MIRROR = 33648;

/**
 * What a mesh with no material is drawn with: plain light grey, neither
 * metal nor shiny. glTF's own default is a rough white metal, which reads as
 * a mistake when a file simply left its materials out.
 */
const PLAIN_MATERIAL: ModelMaterial = {
  color: [0.8, 0.8, 0.8, 1],
  texture: null,
  metallic: 0,
  roughness: 0.5,
  surfaceTexture: null,
  normalTexture: null,
  normalScale: 1,
  occlusionTexture: null,
  occlusionStrength: 1,
  emissive: [0, 0, 0],
  emissiveTexture: null,
  alpha: 'opaque',
  cutoff: 0.5,
  doubleSided: false,
};

type Json = Readonly<Record<string, unknown>>;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function wrapOf(value: unknown): TextureWrap {
  if (value === WRAP_CLAMP) {
    return 'clamp';
  }
  return value === WRAP_MIRROR ? 'mirror' : 'repeat';
}

const floats = (length: number): Float32Array => new Float32Array(length);

/**
 * Read a glTF 2.0 model from a `.glb` or `.gltf` file. `find` looks up the
 * other files a `.gltf` refers to, by name. The result is plain data: every
 * mesh as arrays of numbers, each placed in the scene by a matrix.
 *
 * Geometry, the node tree, the materials with their pictures, skins, morph
 * targets and the animations that drive any of them are read. Cameras and
 * lights are passed over.
 */
export async function readGltf(name: string, data: ArrayBuffer, find: FindFile): Promise<Model> {
  const file = openGltf(name, data);
  const { json } = file;
  refuseUnreadable(name, listOf(json.extensionsRequired));
  const buffers = await readBuffers(name, file, find);

  // Pictures are decoded once each, however many materials share them.
  const missingTextures: string[] = [];
  const images = new Map<number, Promise<ImageBitmap | null>>();
  const readImage = (index: number): Promise<ImageBitmap | null> => {
    let pending = images.get(index);
    if (!pending) {
      pending = decodeImage(name, json, buffers, index, find, missingTextures);
      images.set(index, pending);
    }
    return pending;
  };
  const closeImages = async (): Promise<void> => {
    for (const image of await Promise.all(images.values())) {
      image?.close();
    }
  };

  // A texture used by several materials, or for two jobs in one material, is
  // one object, so the renderer uploads it once. The same picture read as
  // colours and as numbers counts as two, because it is stored differently.
  const textures = new Map<string, Promise<ModelTexture | null>>();
  const readShared: TextureReader = (info, color) => {
    const key = `${String(indexOf(info.index))}:${String(numberOf(info.texCoord, 0))}:${String(color)}`;
    let pending = textures.get(key);
    if (!pending) {
      pending = readTexture(json, info, color, readImage);
      textures.set(key, pending);
    }
    return pending;
  };

  try {
    const materials = await Promise.all(
      listOf(json.materials).map((material) => readMaterial(recordOf(material), readShared)),
    );
    // One more, for meshes that name no material.
    const plain = materials.push(PLAIN_MATERIAL) - 1;

    // A mesh used by several nodes is read once and placed several times.
    const geometries: ModelGeometry[] = [];
    const meshes = new Map<number, readonly number[]>();
    const geometriesOf = (meshIndex: number): readonly number[] => {
      let found = meshes.get(meshIndex);
      if (!found) {
        const mesh = recordOf(listOf(json.meshes)[meshIndex]);
        found = listOf(mesh.primitives).flatMap((primitive) => {
          const geometry = readPrimitive(name, json, buffers, recordOf(primitive), plain);
          return geometry ? [geometries.push(geometry) - 1] : [];
        });
        meshes.set(meshIndex, found);
      }
      return found;
    };

    // Walk the scene from its roots and keep its tree, with every parent
    // before its children. A mesh hangs from a node, and the node's place in
    // the tree is what puts the mesh in the scene.
    const nodes = listOf(json.nodes);
    const tree: ModelNode[] = [];
    // Each mesh a node places, with the skin the file asks for by number.
    const hung: { geometry: number; node: number; skin: number; weights: Float32Array | null }[] =
      [];
    // The morph targets on each node that has some, with the names they go by.
    const targeted: NodeTargets[] = [];
    const placed = new Map<number, number>();
    const visit = (index: number, parent: number): void => {
      // A node belongs to one parent. A damaged file that says otherwise
      // must not be walked in circles.
      if (placed.has(index) || index >= nodes.length) {
        return;
      }
      const node = recordOf(nodes[index]);
      const given = numbersOf(node.matrix, 16);
      const rest = floats(POSE_SIZE);
      rest.set(numbersOf(node.translation, 3) ?? [0, 0, 0], 0);
      rest.set(numbersOf(node.rotation, 4) ?? [0, 0, 0, 1], 3);
      rest.set(numbersOf(node.scale, 3) ?? [1, 1, 1], 7);
      const meshIndex = indexOf(node.mesh);
      const parts = meshIndex === null ? [] : geometriesOf(meshIndex);
      // The morph weights the mesh starts from: the node's own, or else the
      // mesh's, or else none of any target.
      const targets = Math.max(0, ...parts.map((part) => geometries[part]?.morphs?.count ?? 0));
      const morphWeights = targets > 0 ? floats(targets) : null;
      const mesh = recordOf(listOf(json.meshes)[meshIndex ?? -1]);
      const own = listOf(node.weights);
      const start = own.length > 0 ? own : listOf(mesh.weights);
      morphWeights?.set(start.slice(0, targets).map((weight) => numberOf(weight, 0)));
      const place =
        tree.push({ parent, rest, matrix: given ? new Float32Array(given) : null, morphWeights }) -
        1;
      placed.set(index, place);
      if (morphWeights) {
        // glTF has no field for a target's name. Blender and most other
        // programs write the names here, and readers have agreed to look.
        const names = listOf(recordOf(mesh.extras).targetNames);
        targeted.push({
          node: place,
          names: Array.from(morphWeights, (_, target) => {
            const given = names[target];
            return typeof given === 'string' && given.trim() !== '' ? given.trim() : null;
          }),
          rest: morphWeights,
        });
      }

      // Meshes on one node share one set of weights, which the pose fills in.
      const weights = morphWeights && floats(targets);
      for (const geometry of parts) {
        hung.push({ geometry, node: place, skin: indexOf(node.skin) ?? -1, weights });
      }
      for (const child of listOf(node.children)) {
        const childIndex = indexOf(child);
        if (childIndex !== null) {
          visit(childIndex, place);
        }
      }
    };
    for (const root of rootsOf(json)) {
      visit(root, -1);
    }

    // Keep the skins that bend a mesh. A mesh is skinned when it says which
    // joints move each corner and its node names a skin that can be posed.
    const read = readSkins(name, json, buffers, placed);
    const skins: ModelSkin[] = [];
    const skinPlaces = new Map<number, number>();
    const highest = new Map<number, number>();
    const instances = hung.map((each): ModelInstance => {
      const geometry = geometries[each.geometry];
      const skin = read[each.skin];
      let place = -1;
      if (skin && geometry?.joints) {
        let top = highest.get(each.geometry);
        if (top === undefined) {
          top = geometry.joints.reduce((most, joint) => Math.max(most, joint), 0);
          highest.set(each.geometry, top);
        }
        if (top >= skin.joints.length) {
          throw new Error(`${name} is damaged: a corner is tied to a joint that is not there.`);
        }
        place = skinPlaces.get(each.skin) ?? skins.push(skin) - 1;
        skinPlaces.set(each.skin, place);
      }
      return {
        geometry: each.geometry,
        node: each.node,
        matrix: identity(),
        normalMatrix: floats(9),
        mirrored: false,
        center: floats(3),
        skin: place,
        morphWeights: geometry?.morphs ? each.weights : null,
      };
    });

    // The nodes whose movement can be seen: those with a mesh on them or
    // below them, and the joints of the skins, with everything above each.
    const seen = new Set<number>();
    const see = (from: number): void => {
      for (let node = from; node >= 0 && !seen.has(node); node = tree[node]?.parent ?? -1) {
        seen.add(node);
      }
    };
    instances.forEach((instance) => {
      see(instance.node);
    });
    skins.forEach((skin) => {
      skin.joints.forEach(see);
    });
    const animations = readAnimations(name, json, buffers, placed, seen, tree);

    // Find the ball the camera frames, which leaves every mesh in its rest pose.
    const shape = { geometries, instances, skins, animations };
    const { center, radius, stretches } = frameModel(
      shape,
      createPose({ ...shape, nodes: tree, shapes: [] }),
    );
    if (instances.length === 0 || !Number.isFinite(radius) || radius === 0) {
      throw new Error(`${name} has no meshes to draw.`);
    }
    // A target reaches as far as it moves its mesh, enlarged as the scene
    // enlarges that mesh, on whichever of the node's meshes it reaches farthest.
    const shapes = groupShapes(targeted, (node, target) =>
      instances.reduce((most, instance, index) => {
        const reach = geometries[instance.geometry]?.morphs?.reaches[target] ?? 0;
        return instance.node === node ? Math.max(most, reach * (stretches[index] ?? 0)) : most;
      }, 0),
    );

    return {
      geometries,
      instances,
      materials,
      nodes: tree,
      skins,
      animations,
      shapes,
      center,
      radius,
      triangles: instances.reduce(
        (total, instance) => total + (geometries[instance.geometry]?.indices.length ?? 0) / 3,
        0,
      ),
      missingTextures,
      dispose: () => {
        void closeImages();
      },
    };
  } catch (error) {
    await closeImages();
    throw error;
  }
}

/**
 * The nodes a scene starts from. A file names them; one that does not is
 * drawn from every node that is not another node's child.
 */
function rootsOf(json: Json): number[] {
  const scene = recordOf(listOf(json.scenes)[indexOf(json.scene) ?? 0]);
  const named = listOf(scene.nodes).flatMap((node) => indexOf(node) ?? []);
  if (named.length > 0) {
    return named;
  }
  const nodes = listOf(json.nodes);
  const children = new Set(nodes.flatMap((node) => listOf(recordOf(node).children)));
  return nodes.flatMap((_, index) => (children.has(index) ? [] : [index]));
}

/** Reads the picture a material points at, as colours or as plain numbers. */
type TextureReader = (info: Json, color: boolean) => Promise<ModelTexture | null>;

/** Read one material. Everything it leaves out takes glTF's default. */
async function readMaterial(material: Json, readTexture: TextureReader): Promise<ModelMaterial> {
  const surface = recordOf(material.pbrMetallicRoughness);
  const [red = 1, green = 1, blue = 1, alpha = 1] = numbersOf(surface.baseColorFactor, 4) ?? [];
  const [glowRed = 0, glowGreen = 0, glowBlue = 0] = numbersOf(material.emissiveFactor, 3) ?? [];
  // glTF caps what a surface gives off at 1. An extension lifts the cap with
  // a single multiplier, which Blender writes for any strength other than 1.
  const glow = Math.max(
    0,
    numberOf(
      recordOf(recordOf(material.extensions).KHR_materials_emissive_strength).emissiveStrength,
      1,
    ),
  );
  const normal = recordOf(material.normalTexture);
  const occlusion = recordOf(material.occlusionTexture);
  let mode: ModelMaterial['alpha'] = 'opaque';
  if (material.alphaMode === 'MASK') {
    mode = 'mask';
  } else if (material.alphaMode === 'BLEND') {
    mode = 'blend';
  }
  return {
    color: [red, green, blue, alpha],
    texture: await readTexture(recordOf(surface.baseColorTexture), true),
    metallic: clamp01(numberOf(surface.metallicFactor, 1)),
    roughness: clamp01(numberOf(surface.roughnessFactor, 1)),
    surfaceTexture: await readTexture(recordOf(surface.metallicRoughnessTexture), false),
    normalTexture: await readTexture(normal, false),
    normalScale: numberOf(normal.scale, 1),
    occlusionTexture: await readTexture(occlusion, false),
    occlusionStrength: clamp01(numberOf(occlusion.strength, 1)),
    emissive: [glowRed * glow, glowGreen * glow, glowBlue * glow],
    emissiveTexture: await readTexture(recordOf(material.emissiveTexture), true),
    alpha: mode,
    cutoff: numberOf(material.alphaCutoff, 0.5),
    doubleSided: material.doubleSided === true,
  };
}

/**
 * Read the picture a material points at, with how it repeats. A material can
 * choose between several sets of UVs; PASS reads the first set, so a picture
 * laid out on another is left off.
 */
async function readTexture(
  json: Json,
  info: Json,
  color: boolean,
  readImage: (index: number) => Promise<ImageBitmap | null>,
): Promise<ModelTexture | null> {
  const textureIndex = indexOf(info.index);
  if (textureIndex === null || numberOf(info.texCoord, 0) !== 0) {
    return null;
  }
  const texture = recordOf(listOf(json.textures)[textureIndex]);
  // WebP and AVIF pictures sit under an extension; the browser reads both.
  const extensions = recordOf(texture.extensions);
  const source =
    indexOf(texture.source) ??
    indexOf(recordOf(extensions.EXT_texture_webp).source) ??
    indexOf(recordOf(extensions.EXT_texture_avif).source);
  const image = source === null ? null : await readImage(source);
  if (!image) {
    return null;
  }
  const sampler = recordOf(listOf(json.samplers)[indexOf(texture.sampler) ?? -1]);
  return {
    image,
    wrapS: wrapOf(sampler.wrapS),
    wrapT: wrapOf(sampler.wrapT),
    nearest: sampler.magFilter === FILTER_NEAREST,
    color,
  };
}

/**
 * Decode one picture: bytes inside the file, or a file beside it. One that
 * cannot be found or read is noted in `missing` and the model goes without.
 */
async function decodeImage(
  name: string,
  json: Json,
  buffers: readonly ArrayBuffer[],
  index: number,
  find: FindFile,
  missing: string[],
): Promise<ImageBitmap | null> {
  const image = recordOf(listOf(json.images)[index]);
  let label = `picture ${String(index + 1)}`;
  let blob: Blob | null = null;
  const viewIndex = indexOf(image.bufferView);
  if (typeof image.uri === 'string') {
    if (!image.uri.startsWith('data:')) {
      label = fileName(image.uri);
    }
    blob = await readUri(image.uri, find);
  } else if (viewIndex !== null) {
    const slice = sliceOf(name, json, buffers, viewIndex);
    blob = new Blob([new Uint8Array(slice.buffer, slice.offset, slice.length)], {
      type: typeof image.mimeType === 'string' ? image.mimeType : '',
    });
  }
  try {
    if (blob) {
      // The pixels are wanted exactly as stored: alpha kept apart from
      // colour, and no conversion to the screen's colour profile.
      return await createImageBitmap(blob, {
        premultiplyAlpha: 'none',
        colorSpaceConversion: 'none',
      });
    }
  } catch {
    // Falls through to be noted as missing.
  }
  missing.push(label);
  return null;
}
