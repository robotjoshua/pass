import type { FixedNode, Layer, Point, Source, StackDocument } from '../stack/layer';
import type { InputSocket, Sockets } from '../stack/sockets';
import { passedInput } from '../stack/sockets';
import type { Target } from '../stack/stack';
import type { PipelineStep } from '../ui/pipeline-step';

/** One end of a wire where a picture leaves a node. */
export interface OutputRef {
  readonly node: string;
  /** Which of the node's outputs, counting from 0. */
  readonly output: number;
}

/** One end of a wire where a picture enters a node. */
export interface InputRef {
  readonly node: string;
  /** The name of the input, which for a layer is its sampler uniform. */
  readonly input: string;
}

export interface GraphWire {
  readonly from: OutputRef;
  readonly to: InputRef;
  /** The step of the node the wire leaves: Load from an input, Effects from a layer. */
  readonly step: PipelineStep;
}

/** A node as the graph view draws it. */
export interface GraphNode {
  /** A layer's id, or `a`, `b` or `output` for the three nodes every graph has. */
  readonly id: string;
  /** Only a layer can be selected, bypassed or removed. */
  readonly isLayer: boolean;
  readonly title: string;
  readonly inputs: readonly InputSocket[];
  /** The names of the outputs, in order. */
  readonly outputs: readonly string[];
  /** Where the user put the node, or null if it has never been moved. */
  readonly position: Point | null;
  /**
   * The node this one mainly reads from, or null if nothing feeds it. A node
   * that has not been moved is placed to the right of that node.
   */
  readonly after: string | null;
  readonly selected: boolean;
  readonly bypassed: boolean;
  /**
   * For a bypassed layer, the input each output carries instead of the
   * effect's picture, in output order, or null for a field output that
   * carries nothing. Empty for every other node.
   */
  readonly through: readonly (string | null)[];
  /** The step of the render pipeline the node stands for, which colours its marker and wires. */
  readonly step: PipelineStep;
}

export interface Graph {
  readonly nodes: readonly GraphNode[];
  readonly wires: readonly GraphWire[];
}

/** What the graph shows of a layer that the stack itself does not hold. */
export interface LayerFace {
  /** The effect's display name. */
  readonly name: string;
  readonly sockets: Sockets;
}

/** The name of the output node's one input. */
export const OUTPUT_INPUT = 'image';

const MEDIA_NODES: readonly { readonly id: FixedNode; readonly title: string }[] = [
  { id: 'a', title: 'Input A' },
  { id: 'b', title: 'Input B' },
  { id: 'depth', title: 'Depth' },
];

const OUTPUT_NODE: FixedNode = 'output';

/** The socket a source stands for in the graph. */
function refOf(source: Source): OutputRef {
  return source.kind === 'media'
    ? { node: source.slot, output: 0 }
    : { node: source.id, output: source.output };
}

/** The source an output socket stands for in the stack. */
export function sourceOf(ref: OutputRef): Source {
  return ref.node === 'a' || ref.node === 'b' || ref.node === 'depth'
    ? { kind: 'media', slot: ref.node }
    : { kind: 'layer', id: ref.node, output: ref.output };
}

/** The place in the stack an input socket stands for. */
export function targetOf(ref: InputRef): Target {
  return ref.node === OUTPUT_NODE
    ? { kind: 'output' }
    : { kind: 'layer', id: ref.node, input: ref.input };
}

/**
 * Describe a stack as nodes and wires. This is a picture of the stack and
 * nothing more: the graph view never keeps a second copy of the document.
 */
export function buildGraph(
  stack: StackDocument,
  selectedId: string | null,
  faceOf: (layer: Layer) => LayerFace,
): Graph {
  const nodes: GraphNode[] = MEDIA_NODES.map(({ id, title }) => ({
    id,
    isLayer: false,
    title,
    inputs: [],
    outputs: ['Image'],
    position: stack.fixed[id],
    after: null,
    selected: false,
    bypassed: false,
    through: [],
    step: 'load',
  }));
  const wires: GraphWire[] = [];
  const outputCounts = new Map<string, number>(MEDIA_NODES.map(({ id }) => [id, 1]));

  /** Add a wire, unless either of its sockets is no longer there. */
  const addWire = (source: Source, to: InputRef): void => {
    const from = refOf(source);
    if (from.output < (outputCounts.get(from.node) ?? 0)) {
      wires.push({ from, to, step: source.kind === 'media' ? 'load' : 'effects' });
    }
  };

  for (const layer of stack.layers) {
    const { name, sockets } = faceOf(layer);
    // The first input with a wire is the main input, when that one is wired.
    let after: string | null = null;
    for (const input of sockets.inputs) {
      const source = layer.inputs.get(input.name);
      if (source) {
        addWire(source, { node: layer.id, input: input.name });
        after ??= refOf(source).node;
      }
    }
    outputCounts.set(layer.id, sockets.outputs.length);
    nodes.push({
      id: layer.id,
      isLayer: true,
      title: name,
      inputs: sockets.inputs,
      outputs: sockets.outputs,
      position: layer.position,
      after,
      selected: layer.id === selectedId,
      bypassed: layer.bypass,
      through: layer.bypass ? sockets.outputs.map((_, output) => passedInput(sockets, output)) : [],
      step: 'effects',
    });
  }

  if (stack.output) {
    addWire(stack.output, { node: OUTPUT_NODE, input: OUTPUT_INPUT });
  }
  nodes.push({
    id: OUTPUT_NODE,
    isLayer: false,
    title: 'Output',
    inputs: [{ name: OUTPUT_INPUT, label: 'Image', field: null, required: false }],
    outputs: [],
    position: stack.fixed.output,
    // With nothing wired to it, the output waits beside the last layer, or
    // beside input A when there are no layers, so it never sits in the
    // column of inputs.
    after: stack.output ? refOf(stack.output).node : (stack.layers.at(-1)?.id ?? 'a'),
    selected: false,
    bypassed: false,
    through: [],
    step: 'output',
  });

  return { nodes, wires };
}
