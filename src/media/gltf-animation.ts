import { indexOf, listOf, readAccessor, recordOf } from './gltf-buffers';
import type { ModelAnimation, ModelChannel } from './model';
import { PART_SIZES } from './model-animation';

type Json = Readonly<Record<string, unknown>>;

const PATHS = ['translation', 'rotation', 'scale'] as const;

const floats = (length: number): Float32Array => new Float32Array(length);

/**
 * Read a file's animation clips. A clip is a set of channels, and each
 * channel moves, turns or scales one node through a list of keys.
 *
 * `nodeOf` gives a node's place in the model for its number in the file.
 * `seen` holds the nodes with a mesh on them or below them. A channel on any
 * other node would move nothing that is drawn, which is the case for the
 * bones of a rigged character, so it is left out, and so is a clip that has
 * no channels left. Channels that drive morph targets are left out too.
 */
export function readAnimations(
  name: string,
  json: Json,
  buffers: readonly ArrayBuffer[],
  nodeOf: ReadonlyMap<number, number>,
  seen: ReadonlySet<number>,
): ModelAnimation[] {
  // Channels often share their key times, so each accessor is read once.
  const read = new Map<number, ReturnType<typeof readAccessor<Float32Array>>>();
  const accessor = (index: number): ReturnType<typeof readAccessor<Float32Array>> => {
    let data = read.get(index);
    if (!data) {
      data = readAccessor(name, json, buffers, index, floats);
      read.set(index, data);
    }
    return data;
  };

  return listOf(json.animations).flatMap((entry, clipIndex) => {
    const animation = recordOf(entry);
    const samplers = listOf(animation.samplers);
    const channels = listOf(animation.channels).flatMap((each): ModelChannel[] => {
      const channel = recordOf(each);
      const target = recordOf(channel.target);
      const node = nodeOf.get(indexOf(target.node) ?? -1);
      const path = PATHS.find((known) => known === target.path);
      const sampler = recordOf(samplers[indexOf(channel.sampler) ?? -1]);
      const input = indexOf(sampler.input);
      const output = indexOf(sampler.output);
      if (node === undefined || !seen.has(node) || !path || input === null || output === null) {
        return [];
      }
      let interpolation: ModelChannel['interpolation'] = 'linear';
      if (sampler.interpolation === 'STEP') {
        interpolation = 'step';
      } else if (sampler.interpolation === 'CUBICSPLINE') {
        interpolation = 'cubic';
      }
      const times = accessor(input);
      const values = accessor(output);
      // A curved channel stores three values for each key.
      const perKey = interpolation === 'cubic' ? 3 : 1;
      if (
        times.count === 0 ||
        times.size !== 1 ||
        values.size !== PART_SIZES[path] ||
        values.count !== times.count * perKey
      ) {
        return [];
      }
      return [{ node, path, times: times.values, values: values.values, interpolation }];
    });
    if (channels.length === 0) {
      return [];
    }
    const label = typeof animation.name === 'string' ? animation.name.trim() : '';
    return [
      {
        name: label || `Animation ${String(clipIndex + 1)}`,
        // A clip lasts until its last key.
        duration: Math.max(
          ...channels.map((channel) => channel.times[channel.times.length - 1] ?? 0),
        ),
        channels,
      },
    ];
  });
}
