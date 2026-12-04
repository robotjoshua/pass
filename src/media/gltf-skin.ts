import { indexOf, listOf, readAccessor, recordOf } from './gltf-buffers';
import { identity } from './matrix';
import type { ModelSkin } from './model';

type Json = Readonly<Record<string, unknown>>;

const floats = (length: number): Float32Array => new Float32Array(length);

/**
 * Read a file's skins. A skin names the nodes that act as its joints and,
 * for each, the matrix that undoes the pose the joint had when the mesh was
 * tied to it. Moving a joint away from that pose is what bends the mesh.
 *
 * `nodeOf` gives a node's place in the model for its number in the file. A
 * skin with a joint that is not in the scene cannot be posed. It comes back
 * as null, and the mesh that asked for it is drawn unbent.
 */
export function readSkins(
  name: string,
  json: Json,
  buffers: readonly ArrayBuffer[],
  nodeOf: ReadonlyMap<number, number>,
): (ModelSkin | null)[] {
  const still = identity();
  return listOf(json.skins).map((entry) => {
    const skin = recordOf(entry);
    const joints = listOf(skin.joints).map((joint) => nodeOf.get(indexOf(joint) ?? -1) ?? -1);
    if (joints.length === 0 || joints.includes(-1)) {
      return null;
    }
    const inverseBind = floats(joints.length * 16);
    const accessor = indexOf(skin.inverseBindMatrices);
    const given = accessor === null ? null : readAccessor(name, json, buffers, accessor, floats);
    if (given?.size === 16 && given.count >= joints.length) {
      inverseBind.set(given.values.subarray(0, inverseBind.length));
    } else {
      // With none given, the mesh was tied to joints that had not been moved.
      for (let joint = 0; joint < joints.length; joint += 1) {
        inverseBind.set(still, joint * 16);
      }
    }
    return { joints, inverseBind, matrices: floats(inverseBind.length) };
  });
}
