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

/** Create the layer wires are drawn on. It sits under the nodes. */
export function createWireLayer(): SVGSVGElement {
  const layer = document.createElementNS(SVG_NAMESPACE, 'svg');
  layer.setAttribute('class', 'graph__wires');
  layer.setAttribute('aria-hidden', 'true');
  return layer;
}

/**
 * Draw a wire from an output on the left to an input on the right. It is one
 * cubic Bezier curve: it leaves the output heading right, arrives at the
 * input heading right, and the curve joins the two smoothly in between. A
 * wire in place takes the colour of its source's `step`; the one being
 * dragged has none and is drawn loose.
 */
export function createWire(from: Point, to: Point, step: PipelineStep | 'loose'): SVGPathElement {
  // How far each end runs level before it turns toward the other.
  const reach = Math.max(SHORTEST_REACH, Math.abs(to.x - from.x) / 2);
  const path = document.createElementNS(SVG_NAMESPACE, 'path');
  path.setAttribute('class', step === 'loose' ? 'wire wire--loose' : 'wire');
  if (step !== 'loose') {
    markStep(path, step);
  }
  path.setAttribute(
    'd',
    `M ${from.x} ${from.y} C ${from.x + reach} ${from.y}, ${to.x - reach} ${to.y}, ${to.x} ${to.y}`,
  );
  return path;
}
