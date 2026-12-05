import type { Point } from '../stack/layer';
import type { PipelineStep } from '../ui/pipeline-step';
import { markStep } from '../ui/pipeline-step';

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

/**
 * The shortest a wire's level run out of a socket may be, in CSS pixels. It
 * keeps a wire between two sockets that are close together, or one that runs
 * backward, leaving and arriving level instead of folding into a sharp kink.
 */
const SHORTEST_REACH = 32;

/**
 * What a line in the graph is: a wire in place, which takes the step of its
 * source; the wire being dragged, which is `loose`; or the line drawn across
 * a bypassed node, which shows the picture going straight `through` it.
 */
export type WireKind = PipelineStep | 'loose' | 'through';

/**
 * Create a layer wires are drawn on. The back layer sits under the nodes; the
 * front layer sits over them and holds the wires of the node in hand, so a
 * wire that runs behind other nodes can still be followed to its end.
 */
export function createWireLayer(place: 'back' | 'front'): SVGSVGElement {
  const layer = document.createElementNS(SVG_NAMESPACE, 'svg');
  layer.setAttribute('class', `graph__wires graph__wires--${place}`);
  layer.setAttribute('aria-hidden', 'true');
  return layer;
}

/**
 * Draw a wire from an output on the left to an input on the right. It is one
 * cubic Bezier curve: it leaves the output heading right, arrives at the
 * input heading right, and the curve joins the two smoothly in between. A
 * wire in place takes the colour of its source's step; the other kinds are
 * grey.
 */
export function createWire(from: Point, to: Point, kind: WireKind): SVGPathElement {
  // How far each end runs level before it turns toward the other.
  const reach = Math.max(SHORTEST_REACH, Math.abs(to.x - from.x) / 2);
  const path = document.createElementNS(SVG_NAMESPACE, 'path');
  if (kind === 'loose' || kind === 'through') {
    path.setAttribute('class', `wire wire--${kind}`);
  } else {
    path.setAttribute('class', 'wire');
    markStep(path, kind);
  }
  path.setAttribute(
    'd',
    `M ${from.x} ${from.y} C ${from.x + reach} ${from.y}, ${to.x - reach} ${to.y}, ${to.x} ${to.y}`,
  );
  return path;
}
