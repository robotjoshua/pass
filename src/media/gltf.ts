import type { FindFile } from './gltf-buffers';
import {
  fileName,
  indexOf,
  listOf,
  numberOf,
  numbersOf,
  openGltf,
  readAccessor,
  readBuffers,
  readUri,
  recordOf,
  sliceOf,
} from './gltf-buffers';
import type { Matrix4 } from './matrix';
import { composeTransform, identity, multiply, normalMatrix, transformPoint } from './matrix';
import type {
  Model,
  ModelGeometry,
  ModelInstance,
  ModelMaterial,
  ModelTexture,
  TextureWrap,
} from './model';

/**
 * Extensions that change how the data itself is stored. Reading any of them
 * takes a decoder library, so a file that needs one is turned away by name.
 */
const UNREADABLE: Readonly<Record<string, string>> = {
  KHR_draco_mesh_compression: 'Draco compression',
  EXT_meshopt_compression: 'meshopt compression',
  KHR_texture_basisu: 'Basis textures',
};

/**
 * The ways a primitive can list its triangles, as glTF numbers them: 4 is
 * separate triangles, 5 is a strip and 6 is a fan.
 */
const TRIANGLES = 4;
const TRIANGLE_FAN = 6;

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
  emissive: [0, 0, 0],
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
const wholeNumbers = (length: number): Uint32Array => new Uint32Array(length);

/**
 * Read a glTF 2.0 model from a `.glb` or `.gltf` file. `find` looks up the
 * other files a `.gltf` refers to, by name. The result is plain data: every
 * mesh as arrays of numbers, each placed in the scene by a matrix.
 *
 * Geometry, the node tree, base colour, vertex colours and the metallic,
 * roughness and emissive factors are read. Animation, skins, morph targets,
 * cameras and lights are passed over, so a model is shown in its rest pose.
 */
export async function readGltf(name: string, data: ArrayBuffer, find: FindFile): Promise<Model> {
  const file = openGltf(name, data);
  const { json } = file;
  for (const extension of listOf(json.extensionsRequired)) {
    const what = typeof extension === 'string' ? UNREADABLE[extension] : undefined;
    if (what) {
      throw new Error(`${name} uses ${what}, which PASS does not read.`);
    }
  }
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

  try {
    const materials = await Promise.all(
      listOf(json.materials).map((material) => readMaterial(json, recordOf(material), readImage)),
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

    // Walk the scene from its roots, multiplying each node's matrix onto its
    // parent's, so every mesh ends up with the matrix that places it.
    const nodes = listOf(json.nodes);
    const instances: ModelInstance[] = [];
    const bounds = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    const visited = new Set<number>();
    const visit = (index: number, parent: Matrix4): void => {
      // A node belongs to one parent. A damaged file that says otherwise
      // must not be walked in circles.
      if (visited.has(index) || index >= nodes.length) {
        return;
      }
      visited.add(index);
      const node = recordOf(nodes[index]);
      const local = identity();
      const given = numbersOf(node.matrix, 16);
      if (given) {
        local.set(given);
      } else {
        composeTransform(
          local,
          numbersOf(node.translation, 3) ?? [0, 0, 0],
          numbersOf(node.rotation, 4) ?? [0, 0, 0, 1],
          numbersOf(node.scale, 3) ?? [1, 1, 1],
        );
      }
      const world = identity();
      multiply(world, parent, local);

      const meshIndex = indexOf(node.mesh);
      for (const geometry of meshIndex === null ? [] : geometriesOf(meshIndex)) {
        const positions = geometries[geometry]?.positions ?? floats(0);
        instances.push(placeGeometry(geometry, positions, world, bounds));
      }
      for (const child of listOf(node.children)) {
        const childIndex = indexOf(child);
        if (childIndex !== null) {
          visit(childIndex, world);
        }
      }
    };
    for (const root of rootsOf(json)) {
      visit(root, identity());
    }

    const [minX = 0, minY = 0, minZ = 0] = bounds.min;
    const [maxX = 0, maxY = 0, maxZ = 0] = bounds.max;
    const center = new Float32Array([(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2]);
    // The ball the camera frames reaches from the middle of that box to the
    // farthest corner of any mesh. The box's own corners would do, but they
    // stick out past a rounded model and would leave it small in the frame.
    let radius = 0;
    const point = floats(3);
    for (const instance of instances) {
      const positions = geometries[instance.geometry]?.positions ?? floats(0);
      for (let at = 0; at + 2 < positions.length; at += 3) {
        transformPoint(
          point,
          instance.matrix,
          positions[at] ?? 0,
          positions[at + 1] ?? 0,
          positions[at + 2] ?? 0,
        );
        radius = Math.max(
          radius,
          Math.hypot(
            (point[0] ?? 0) - (center[0] ?? 0),
            (point[1] ?? 0) - (center[1] ?? 0),
            (point[2] ?? 0) - (center[2] ?? 0),
          ),
        );
      }
    }
    if (instances.length === 0 || !Number.isFinite(radius) || radius === 0) {
      throw new Error(`${name} has no meshes to draw.`);
    }

    return {
      geometries,
      instances,
      materials,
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

/**
 * Place a mesh in the scene. Its corners are run through the matrix once
 * here, to find the box it fills, which grows the scene's own box.
 */
function placeGeometry(
  geometry: number,
  positions: Float32Array,
  matrix: Matrix4,
  bounds: { readonly min: number[]; readonly max: number[] },
): ModelInstance {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const point = floats(3);
  for (let at = 0; at + 2 < positions.length; at += 3) {
    transformPoint(
      point,
      matrix,
      positions[at] ?? 0,
      positions[at + 1] ?? 0,
      positions[at + 2] ?? 0,
    );
    for (let axis = 0; axis < 3; axis += 1) {
      const value = point[axis] ?? 0;
      min[axis] = Math.min(min[axis] ?? value, value);
      max[axis] = Math.max(max[axis] ?? value, value);
    }
  }
  const center = floats(3);
  for (let axis = 0; axis < 3; axis += 1) {
    const low = min[axis] ?? 0;
    const high = max[axis] ?? 0;
    center[axis] = (low + high) / 2;
    bounds.min[axis] = Math.min(bounds.min[axis] ?? low, low);
    bounds.max[axis] = Math.max(bounds.max[axis] ?? high, high);
  }
  const normals = floats(9);
  const mirrored = normalMatrix(normals, matrix);
  return { geometry, matrix, normalMatrix: normals, mirrored, center };
}

/** Read one material. Everything it leaves out takes glTF's default. */
async function readMaterial(
  json: Json,
  material: Json,
  readImage: (index: number) => Promise<ImageBitmap | null>,
): Promise<ModelMaterial> {
  const surface = recordOf(material.pbrMetallicRoughness);
  const [red = 1, green = 1, blue = 1, alpha = 1] = numbersOf(surface.baseColorFactor, 4) ?? [];
  const [glowRed = 0, glowGreen = 0, glowBlue = 0] = numbersOf(material.emissiveFactor, 3) ?? [];
  let mode: ModelMaterial['alpha'] = 'opaque';
  if (material.alphaMode === 'MASK') {
    mode = 'mask';
  } else if (material.alphaMode === 'BLEND') {
    mode = 'blend';
  }
  return {
    color: [red, green, blue, alpha],
    texture: await readTexture(json, recordOf(surface.baseColorTexture), readImage),
    metallic: clamp01(numberOf(surface.metallicFactor, 1)),
    roughness: clamp01(numberOf(surface.roughnessFactor, 1)),
    emissive: [glowRed, glowGreen, glowBlue],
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

/**
 * Read one primitive, a mesh drawn with one material, as a list of separate
 * triangles. Returns null for points and lines, which PASS does not draw.
 */
function readPrimitive(
  name: string,
  json: Json,
  buffers: readonly ArrayBuffer[],
  primitive: Json,
  plainMaterial: number,
): ModelGeometry | null {
  for (const extension of Object.keys(recordOf(primitive.extensions))) {
    const what = UNREADABLE[extension];
    if (what) {
      throw new Error(`${name} uses ${what}, which PASS does not read.`);
    }
  }
  const mode = numberOf(primitive.mode, TRIANGLES);
  const attributes = recordOf(primitive.attributes);
  const positionIndex = indexOf(attributes.POSITION);
  if (positionIndex === null || mode < TRIANGLES || mode > TRIANGLE_FAN) {
    return null;
  }
  const read = (attribute: string, sizes: readonly number[]): Float32Array | null => {
    const accessor = indexOf(attributes[attribute]);
    if (accessor === null) {
      return null;
    }
    const data = readAccessor(name, json, buffers, accessor, floats);
    return sizes.includes(data.size) ? data.values : null;
  };
  const positions = read('POSITION', [3]);
  if (!positions) {
    return null;
  }
  const count = positions.length / 3;
  // An attribute of the wrong length cannot belong to these corners.
  const sized = (values: Float32Array | null, size: number): Float32Array | null =>
    values?.length === count * size ? values : null;
  const normals = sized(read('NORMAL', [3]), 3);
  const uvs = sized(read('TEXCOORD_0', [2]), 2);
  const colors = readColors(read('COLOR_0', [3, 4]), count);

  // With no index list, the corners are used in the order they are stored.
  const indexAccessor = indexOf(primitive.indices);
  const listed =
    indexAccessor === null
      ? wholeNumbers(count).map((_, index) => index)
      : readAccessor(name, json, buffers, indexAccessor, wholeNumbers).values;
  if (listed.some((index) => index >= count)) {
    throw new Error(`${name} is damaged: a triangle points at a corner that is not there.`);
  }
  const indices = separateTriangles(listed, mode);
  const materialIndex = indexOf(primitive.material);
  const material =
    materialIndex !== null && materialIndex < plainMaterial ? materialIndex : plainMaterial;

  if (normals) {
    return { positions, normals, uvs, colors, indices, material };
  }
  return { ...flatShade(positions, uvs, colors, indices), material };
}

/** Give every corner four colour numbers. A file may store three, with no alpha. */
function readColors(values: Float32Array | null, count: number): Float32Array | null {
  if (values?.length === count * 4) {
    return values;
  }
  if (values?.length !== count * 3) {
    return null;
  }
  const colors = floats(count * 4);
  for (let corner = 0; corner < count; corner += 1) {
    colors[corner * 4] = values[corner * 3] ?? 0;
    colors[corner * 4 + 1] = values[corner * 3 + 1] ?? 0;
    colors[corner * 4 + 2] = values[corner * 3 + 2] ?? 0;
    colors[corner * 4 + 3] = 1;
  }
  return colors;
}

/**
 * Turn a strip or a fan into separate triangles. A strip reuses the last two
 * corners for each new triangle, and a fan reuses the first and the last, so
 * both store one corner per triangle after the first. Every second triangle
 * of a strip lists its corners the other way round, which is put right here
 * so that all of them face the same way.
 */
function separateTriangles(listed: Uint32Array, mode: number): Uint32Array {
  if (mode === TRIANGLES) {
    return listed.subarray(0, listed.length - (listed.length % 3));
  }
  const triangles = Math.max(0, listed.length - 2);
  const indices = wholeNumbers(triangles * 3);
  for (let triangle = 0; triangle < triangles; triangle += 1) {
    const odd = triangle % 2 === 1;
    const first = mode === TRIANGLE_FAN ? 0 : triangle + (odd ? 1 : 0);
    const second = mode === TRIANGLE_FAN ? triangle + 1 : triangle + (odd ? 0 : 1);
    indices[triangle * 3] = listed[first] ?? 0;
    indices[triangle * 3 + 1] = listed[second] ?? 0;
    indices[triangle * 3 + 2] = listed[triangle + 2] ?? 0;
  }
  return indices;
}

/**
 * Work out normals for a mesh that has none. Each triangle gets corners of
 * its own, all facing the way the triangle does, which gives the faceted
 * look glTF asks for in this case.
 */
function flatShade(
  positions: Float32Array,
  uvs: Float32Array | null,
  colors: Float32Array | null,
  indices: Uint32Array,
): Omit<ModelGeometry, 'material'> {
  const corners = indices.length;
  const flat = {
    positions: floats(corners * 3),
    normals: floats(corners * 3),
    uvs: uvs && floats(corners * 2),
    colors: colors && floats(corners * 4),
    indices: wholeNumbers(corners).map((_, index) => index),
  };
  const copy = (
    from: Float32Array | null,
    to: Float32Array | null,
    size: number,
    corner: number,
  ): void => {
    const source = (indices[corner] ?? 0) * size;
    for (let part = 0; part < size; part += 1) {
      if (from && to) {
        to[corner * size + part] = from[source + part] ?? 0;
      }
    }
  };
  for (let corner = 0; corner < corners; corner += 1) {
    copy(positions, flat.positions, 3, corner);
    copy(uvs, flat.uvs, 2, corner);
    copy(colors, flat.colors, 4, corner);
  }
  const p = flat.positions;
  for (let at = 0; at + 8 < p.length; at += 9) {
    // Two edges of the triangle. The direction at a right angle to both is
    // the way it faces.
    const ux = (p[at + 3] ?? 0) - (p[at] ?? 0);
    const uy = (p[at + 4] ?? 0) - (p[at + 1] ?? 0);
    const uz = (p[at + 5] ?? 0) - (p[at + 2] ?? 0);
    const vx = (p[at + 6] ?? 0) - (p[at] ?? 0);
    const vy = (p[at + 7] ?? 0) - (p[at + 1] ?? 0);
    const vz = (p[at + 8] ?? 0) - (p[at + 2] ?? 0);
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz) || 1;
    for (let corner = 0; corner < 3; corner += 1) {
      flat.normals[at + corner * 3] = nx / length;
      flat.normals[at + corner * 3 + 1] = ny / length;
      flat.normals[at + corner * 3 + 2] = nz / length;
    }
  }
  return flat;
}
