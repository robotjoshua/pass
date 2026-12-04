import { isRecord } from '../presets/json-values';

/** A glTF file opened: its description, and the binary block a `.glb` carries. */
export interface GltfFile {
  readonly json: Readonly<Record<string, unknown>>;
  /** The binary chunk of a `.glb`, or null for a `.gltf`. */
  readonly binary: ArrayBuffer | null;
}

/** Looks up another file by the name a glTF file calls it. Null when it is not there. */
export type FindFile = (uri: string) => Blob | null;

/** The first four bytes of a `.glb`: the letters "glTF". */
const GLB_MAGIC = 0x46546c67;
/** The two kinds of chunk in a `.glb`: "JSON" and "BIN". */
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BINARY = 0x004e4942;

/** The component types of an accessor, as glTF numbers them, with their size in bytes. */
const BYTE = 5120;
const UNSIGNED_BYTE = 5121;
const SHORT = 5122;
const UNSIGNED_SHORT = 5123;
const UNSIGNED_INT = 5125;
const FLOAT = 5126;
const COMPONENT_BYTES: Readonly<Record<number, number>> = {
  [BYTE]: 1,
  [UNSIGNED_BYTE]: 1,
  [SHORT]: 2,
  [UNSIGNED_SHORT]: 2,
  [UNSIGNED_INT]: 4,
  [FLOAT]: 4,
};

/** How many numbers make one element of each accessor type. */
const TYPE_SIZES: Readonly<Record<string, number>> = {
  SCALAR: 1,
  VEC2: 2,
  VEC3: 3,
  VEC4: 4,
  MAT4: 16,
};

/**
 * Extensions that change how the data itself is stored. Reading any of them
 * takes a decoder library, so a file that needs one is turned away by name.
 */
const UNREADABLE: Readonly<Record<string, string>> = {
  KHR_draco_mesh_compression: 'Draco compression',
  EXT_meshopt_compression: 'meshopt compression',
  KHR_texture_basisu: 'Basis textures',
};

/** Turn a file away, by name, when it uses an extension PASS cannot read. */
export function refuseUnreadable(name: string, extensions: readonly unknown[]): void {
  for (const extension of extensions) {
    const what = typeof extension === 'string' ? UNREADABLE[extension] : undefined;
    if (what) {
      throw new Error(`${name} uses ${what}, which PASS does not read.`);
    }
  }
}

/** Read a property as a list, or an empty list when it is anything else. */
export function listOf(value: unknown): readonly unknown[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const list: readonly unknown[] = value;
  return list;
}

/** Read a property as an object, or an empty object when it is anything else. */
export function recordOf(value: unknown): Readonly<Record<string, unknown>> {
  return isRecord(value) ? value : {};
}

/** Read a property as a number, or `fallback` when it is not a finite one. */
export function numberOf(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Read a property as a place in a list: a whole number from 0, or null. */
export function indexOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null;
}

/** Read a property as exactly `count` numbers, or null. */
export function numbersOf(value: unknown, count: number): number[] | null {
  const list = listOf(value);
  const numbers = list.filter(
    (each): each is number => typeof each === 'number' && Number.isFinite(each),
  );
  return list.length === count && numbers.length === count ? numbers : null;
}

/**
 * Open a `.glb` or `.gltf` file. A `.glb` is a small container: a twelve-byte
 * header, then chunks that each start with their length and kind. The first
 * chunk is the same JSON a `.gltf` file holds, and the second is the binary
 * data the JSON points into.
 */
export function openGltf(name: string, data: ArrayBuffer): GltfFile {
  const view = new DataView(data);
  let text: string;
  let binary: ArrayBuffer | null = null;

  if (data.byteLength >= 12 && view.getUint32(0, true) === GLB_MAGIC) {
    let json: ArrayBuffer | null = null;
    let offset = 12;
    // Each chunk is eight bytes of header followed by its data.
    while (offset + 8 <= data.byteLength) {
      const length = view.getUint32(offset, true);
      const kind = view.getUint32(offset + 4, true);
      const start = offset + 8;
      if (start + length > data.byteLength) {
        throw new Error(`${name} is cut short and could not be read.`);
      }
      if (kind === CHUNK_JSON) {
        json ??= data.slice(start, start + length);
      } else if (kind === CHUNK_BINARY) {
        binary ??= data.slice(start, start + length);
      }
      offset = start + length;
    }
    if (!json) {
      throw new Error(`${name} is not a glTF 2.0 file.`);
    }
    text = new TextDecoder().decode(json);
  } else {
    text = new TextDecoder().decode(data);
  }

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`${name} is not a glTF 2.0 file.`);
  }
  const version = recordOf(recordOf(json).asset).version;
  if (!isRecord(json) || typeof version !== 'string' || !version.startsWith('2.')) {
    throw new Error(`${name} is not a glTF 2.0 file.`);
  }
  return { json, binary };
}

/**
 * Fetch what a URI in a glTF file points at. A `data:` URI carries the bytes
 * inside itself. Any other is the name of a file that was chosen together
 * with the `.gltf`. Returns null when that file is not among them.
 */
export async function readUri(uri: string, find: FindFile): Promise<Blob | null> {
  if (uri.startsWith('data:')) {
    const response = await fetch(uri);
    return response.blob();
  }
  return find(uri);
}

/**
 * Load every buffer a file refers to. A buffer is a block of raw bytes that
 * holds the numbers of the meshes: positions, normals, triangles.
 */
export async function readBuffers(
  name: string,
  file: GltfFile,
  find: FindFile,
): Promise<ArrayBuffer[]> {
  const buffers: ArrayBuffer[] = [];
  for (const [index, entry] of listOf(file.json.buffers).entries()) {
    const { uri } = recordOf(entry);
    if (typeof uri !== 'string') {
      // A buffer with no address is the binary chunk of the `.glb` itself.
      if (index !== 0 || !file.binary) {
        throw new Error(`${name} is damaged: a buffer has no data.`);
      }
      buffers.push(file.binary);
      continue;
    }
    const blob = await readUri(uri, find);
    if (!blob) {
      throw new Error(`${name} needs ${fileName(uri)}. Choose it together with the .gltf file.`);
    }
    buffers.push(await blob.arrayBuffer());
  }
  return buffers;
}

/** The last part of a URI, decoded, which is the name a file was saved under. */
export function fileName(uri: string): string {
  const last = uri.split(/[\\/]/).pop() ?? uri;
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

/** A stretch of a buffer, as a file describes it in a buffer view. */
export interface BufferSlice {
  readonly buffer: ArrayBuffer;
  readonly offset: number;
  readonly length: number;
  /** The distance between the starts of two elements, or 0 when they are packed. */
  readonly stride: number;
}

/** Find the bytes a buffer view covers. Throws when it reaches outside its buffer. */
export function sliceOf(
  name: string,
  json: Readonly<Record<string, unknown>>,
  buffers: readonly ArrayBuffer[],
  viewIndex: number,
): BufferSlice {
  const view = recordOf(listOf(json.bufferViews)[viewIndex]);
  const buffer = buffers[indexOf(view.buffer) ?? -1];
  const offset = numberOf(view.byteOffset, 0);
  const length = numberOf(view.byteLength, 0);
  if (!buffer || offset < 0 || length < 0 || offset + length > buffer.byteLength) {
    throw new Error(`${name} is damaged: its data runs past the end of the file.`);
  }
  return { buffer, offset, length, stride: numberOf(view.byteStride, 0) };
}

/** The numbers of one accessor, already converted. */
export interface AccessorData<T extends Float32Array | Uint32Array> {
  readonly values: T;
  /** How many numbers make one element: 3 for a position, 2 for a UV. */
  readonly size: number;
  /** How many elements there are. */
  readonly count: number;
}

/** Where a run of elements is in a file, and how its numbers are stored. */
interface ElementRun {
  /** The buffer view the elements are in. */
  readonly view: number;
  /** How far into that view the first one starts, in bytes. */
  readonly start: number;
  readonly componentType: number;
  /** How many numbers make one element. */
  readonly size: number;
  readonly count: number;
  readonly normalized: boolean;
}

/**
 * Copy a run of elements out of a file into `out`, converting each number.
 * They go in one after another from the start, or, when `places` is given,
 * each to the place in `out` that `places` names for it.
 */
function copyElements(
  name: string,
  json: Readonly<Record<string, unknown>>,
  buffers: readonly ArrayBuffer[],
  run: ElementRun,
  out: Float32Array | Uint32Array,
  places: Uint32Array | null,
): void {
  const { componentType, size, count, start } = run;
  const bytes = COMPONENT_BYTES[componentType] ?? 0;
  const slice = sliceOf(name, json, buffers, run.view);
  const stride = slice.stride || bytes * size;
  if (
    bytes === 0 ||
    start < 0 ||
    (count > 0 && start + stride * (count - 1) + bytes * size > slice.length)
  ) {
    throw new Error(`${name} is damaged: its data runs past the end of the file.`);
  }

  // A DataView reads any number type at any byte offset, in the byte order
  // glTF always uses, whatever the machine's own.
  const view = new DataView(slice.buffer, slice.offset + start);
  const scale = run.normalized ? normalizer(componentType) : 0;
  for (let element = 0; element < count; element += 1) {
    const place = places ? (places[element] ?? 0) : element;
    for (let part = 0; part < size; part += 1) {
      const raw = readComponent(view, element * stride + part * bytes, componentType);
      out[place * size + part] = scale === 0 ? raw : Math.max(raw / scale, -1);
    }
  }
}

/**
 * Read an accessor: a typed view of a buffer, such as "1,024 positions of
 * three floats each, starting at byte 480". Whatever number type the file
 * stores, the result is written into `create(length)`, floats for vertex
 * data and whole numbers for triangle indices. Small whole-number types that
 * are marked `normalized` stand for fractions and are scaled to -1…1 or 0…1.
 *
 * An accessor may also be sparse: a short list of the elements that differ
 * from the rest, and what each of those is. Blender stores a shape key that
 * moves only part of a mesh this way, since most of its offsets are zero.
 */
export function readAccessor<T extends Float32Array | Uint32Array>(
  name: string,
  json: Readonly<Record<string, unknown>>,
  buffers: readonly ArrayBuffer[],
  accessorIndex: number,
  create: (length: number) => T,
): AccessorData<T> {
  const accessor = recordOf(listOf(json.accessors)[accessorIndex]);
  const componentType = numberOf(accessor.componentType, 0);
  const bytes = COMPONENT_BYTES[componentType];
  const size = typeof accessor.type === 'string' ? TYPE_SIZES[accessor.type] : undefined;
  const count = indexOf(accessor.count);
  if (bytes === undefined || size === undefined || count === null) {
    throw new Error(`${name} is damaged: an accessor is not described properly.`);
  }
  const normalized = accessor.normalized === true;

  // An accessor with no data of its own stands for zeros, which `values`
  // already holds.
  const values = create(count * size);
  const viewIndex = indexOf(accessor.bufferView);
  if (viewIndex !== null) {
    const start = numberOf(accessor.byteOffset, 0);
    const run = { view: viewIndex, start, componentType, size, count, normalized };
    copyElements(name, json, buffers, run, values, null);
  }
  if (accessor.sparse === undefined) {
    return { values, size, count };
  }

  // The sparse part: which elements differ, then what each of them is,
  // written over what is there.
  const sparse = recordOf(accessor.sparse);
  const which = recordOf(sparse.indices);
  const what = recordOf(sparse.values);
  const changed = indexOf(sparse.count);
  const whichView = indexOf(which.bufferView);
  const whatView = indexOf(what.bufferView);
  if (changed === null || whichView === null || whatView === null) {
    throw new Error(`${name} is damaged: an accessor is not described properly.`);
  }
  const places = new Uint32Array(changed);
  const placesRun = {
    view: whichView,
    start: numberOf(which.byteOffset, 0),
    componentType: numberOf(which.componentType, 0),
    size: 1,
    count: changed,
    normalized: false,
  };
  copyElements(name, json, buffers, placesRun, places, null);
  if (places.some((place) => place >= count)) {
    throw new Error(`${name} is damaged: an accessor is not described properly.`);
  }
  const changes = {
    view: whatView,
    start: numberOf(what.byteOffset, 0),
    componentType,
    size,
    count: changed,
    normalized,
  };
  copyElements(name, json, buffers, changes, values, places);
  return { values, size, count };
}

/** What a normalized whole number is divided by to become a fraction, or 0 for none. */
function normalizer(componentType: number): number {
  switch (componentType) {
    case BYTE:
      return 127;
    case UNSIGNED_BYTE:
      return 255;
    case SHORT:
      return 32767;
    case UNSIGNED_SHORT:
      return 65535;
    default:
      return 0;
  }
}

function readComponent(view: DataView, offset: number, componentType: number): number {
  switch (componentType) {
    case BYTE:
      return view.getInt8(offset);
    case UNSIGNED_BYTE:
      return view.getUint8(offset);
    case SHORT:
      return view.getInt16(offset, true);
    case UNSIGNED_SHORT:
      return view.getUint16(offset, true);
    case UNSIGNED_INT:
      return view.getUint32(offset, true);
    default:
      return view.getFloat32(offset, true);
  }
}
