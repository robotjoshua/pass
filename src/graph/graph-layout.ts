import type { Point } from '../stack/layer';

/** What placing a node needs to know about it. */
export interface Placeable {
  readonly id: string;
  /** Where the user put the node, or null to have it placed. */
  readonly position: Point | null;
  /** The node a node with no position goes to the right of, if any. */
  readonly after: string | null;
  readonly width: number;
  readonly height: number;
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Whether two boxes overlap, or sit closer together than the gap. */
function crowds(a: Box, b: Box, gap: number): boolean {
  return (
    a.x < b.x + b.width + gap &&
    b.x < a.x + a.width + gap &&
    a.y < b.y + b.height + gap &&
    b.y < a.y + a.height + gap
  );
}

/**
 * Decide where every node goes. A node the user has moved stays where it was
 * put. Each of the others goes to the right of the node it reads from, level
 * with it, so a chain runs left to right in the order pictures flow; a node
 * that reads from nothing starts a row at the left. Each one is then moved
 * down past anything already in its way.
 *
 * Nodes must be given in an order where each comes after the one it reads
 * from, which the order the stack runs in already is.
 */
export function arrangeNodes(nodes: readonly Placeable[], gap: number): Map<string, Point> {
  const boxes = new Map<string, Box>();
  for (const node of nodes) {
    if (node.position) {
      boxes.set(node.id, { ...node.position, width: node.width, height: node.height });
    }
  }

  for (const node of nodes) {
    if (node.position) {
      continue;
    }
    const anchor = boxes.get(node.after ?? '');
    // Columns are twice the gap apart, which leaves room for wires to curve.
    const x = anchor ? anchor.x + anchor.width + gap * 2 : 0;
    let y = anchor?.y ?? 0;
    for (;;) {
      const box: Box = { x, y, width: node.width, height: node.height };
      const blocker = [...boxes.values()].find((other) => crowds(box, other, gap));
      if (!blocker) {
        boxes.set(node.id, box);
        break;
      }
      // Try again just below whatever is in the way.
      y = blocker.y + blocker.height + gap;
    }
  }
  return new Map([...boxes].map(([id, { x, y }]) => [id, { x, y }]));
}
