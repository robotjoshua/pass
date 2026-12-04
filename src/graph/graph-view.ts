import type { Point } from '../stack/layer';
import { el } from '../ui/dom';
import type { PipelineStep } from '../ui/pipeline-step';
import { arrangeNodes } from './graph-layout';
import type { Graph, GraphWire, InputRef, OutputRef } from './graph-model';
import { createNodeView, inputKey, outputKey } from './node-view';
import { createWire, createWireLayer } from './wires';

export interface GraphViewOptions {
  /** A layer's node was pressed. */
  readonly onSelect: (id: string) => void;
  /** Nodes were put somewhere new. The positions are by node id. */
  readonly onMove: (positions: ReadonlyMap<string, Point>) => void;
  /**
   * A wire was plugged into an input, or pulled out of it when `from` is
   * null. Returns false if the wire was refused.
   */
  readonly onConnect: (to: InputRef, from: OutputRef | null) => boolean;
}

export interface GraphView {
  /** Show a graph. The view draws what it is given and keeps no copy of the stack. */
  setGraph(graph: Graph): void;
}

/** What the pointer is doing between a press and its release. */
type Drag =
  | {
      readonly kind: 'pan';
      readonly startX: number;
      readonly startY: number;
      readonly panX: number;
      readonly panY: number;
    }
  | {
      readonly kind: 'node';
      readonly id: string;
      readonly startX: number;
      readonly startY: number;
      /** Where the node was when it was pressed. */
      readonly origin: Point;
      /** Whether the pointer has gone far enough to count as a drag. */
      moved: boolean;
    }
  | {
      readonly kind: 'wire';
      /**
       * The end of the wire that is already plugged in. Exactly one of `from`
       * and `to` is set, and the other end follows the pointer.
       */
      readonly from: OutputRef | null;
      readonly to: InputRef | null;
      /** The wire that was pulled off an input to start this drag, if any. */
      readonly lifted: GraphWire | null;
      /** Where the loose end is, in the graph's own coordinates. */
      pointer: Point;
      /** The socket row the loose end would plug into if released now. */
      target: HTMLElement | null;
    };

/** How far the pointer must travel, in CSS pixels, before a press becomes a drag. */
const DRAG_SLOP = 3;

/** Read a size token, such as `--space-2`, as a number of CSS pixels. */
function tokenPixels(element: Element, name: string): number {
  return Number.parseFloat(getComputedStyle(element).getPropertyValue(name)) || 0;
}

/**
 * The graph view: the stack drawn as nodes joined by wires. Drag a node by
 * its title to move it, drag from one socket to another to wire them, pull a
 * wire off an input to remove it, and drag the background to pan.
 *
 * Until the graph is edited here, the view lays the nodes out itself, so a
 * stack built from the list always reads as a tidy chain. The first move or
 * wire made in the view pins every node where it is, and from then on nodes
 * only go where they are put.
 */
export function createGraphView(container: HTMLElement, options: GraphViewOptions): GraphView {
  const wireLayer = createWireLayer();
  const content = el('div', { class: 'graph__content' }, [wireLayer]);
  const surface = el('div', { class: 'graph', attrs: { role: 'group', 'aria-label': 'Graph' } }, [
    content,
  ]);
  container.append(surface);

  let graph: Graph = { nodes: [], wires: [] };
  /** A graph that arrived during a drag, shown once the drag ends. */
  let pending: Graph | null = null;
  /** True when the graph changed while the view was hidden and could not be measured. */
  let stale = false;
  let positions = new Map<string, Point>();
  let nodeElements = new Map<string, HTMLElement>();
  let sockets = new Map<string, HTMLElement>();
  const pan = { x: 0, y: 0 };
  let drag: Drag | null = null;

  const applyPan = (): void => {
    content.style.transform = `translate(${pan.x}px, ${pan.y}px)`;
  };

  const placeNode = (id: string, position: Point): void => {
    const element = nodeElements.get(id);
    if (element) {
      element.style.left = `${position.x}px`;
      element.style.top = `${position.y}px`;
    }
  };

  /** A point on the page in the graph's own coordinates, which pan with the content. */
  const toGraph = (clientX: number, clientY: number): Point => {
    const origin = content.getBoundingClientRect();
    return { x: clientX - origin.left, y: clientY - origin.top };
  };

  /** Draw every wire again from where the sockets are now. */
  const drawWires = (): void => {
    const center = (socket: Element): Point => {
      const bounds = socket.getBoundingClientRect();
      return toGraph(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
    };
    const lifted = drag?.kind === 'wire' ? drag.lifted : null;
    const paths: SVGPathElement[] = [];
    for (const wire of graph.wires) {
      const from = sockets.get(outputKey(wire.from));
      const to = sockets.get(inputKey(wire.to));
      // A wire that has been pulled off its input is drawn loose instead.
      if (from && to && wire !== lifted) {
        paths.push(createWire(center(from), center(to), wire.step));
      }
    }
    if (drag?.kind === 'wire') {
      const fixed = sockets.get(
        drag.from ? outputKey(drag.from) : drag.to ? inputKey(drag.to) : '',
      );
      if (fixed) {
        paths.push(
          drag.from
            ? createWire(center(fixed), drag.pointer, 'loose')
            : createWire(drag.pointer, center(fixed), 'loose'),
        );
      }
    }
    wireLayer.replaceChildren(...paths);
  };

  /** Build the nodes afresh, place them and draw the wires. */
  const render = (): void => {
    // A hidden view has no sizes to measure, so it waits until it is shown.
    if (surface.clientWidth === 0) {
      stale = true;
      return;
    }
    stale = false;
    const focused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement.closest<HTMLElement>('.node')?.dataset.node
        : undefined;

    const wired = new Map(
      graph.wires.flatMap((wire): [string, PipelineStep][] => [
        [outputKey(wire.from), wire.step],
        [inputKey(wire.to), wire.step],
      ]),
    );
    nodeElements = new Map();
    sockets = new Map();
    for (const node of graph.nodes) {
      const view = createNodeView(node, wired);
      nodeElements.set(node.id, view.element);
      for (const [key, socket] of view.sockets) {
        sockets.set(key, socket);
      }
    }
    content.replaceChildren(wireLayer, ...nodeElements.values());

    // Nodes are measured after they are in the page, so the layout follows
    // the stylesheet and no size is written down twice.
    positions = arrangeNodes(
      graph.nodes.map(({ id, position, after }) => {
        const element = nodeElements.get(id);
        return {
          id,
          position,
          after,
          width: element?.offsetWidth ?? 0,
          height: element?.offsetHeight ?? 0,
        };
      }),
      tokenPixels(surface, '--space-6'),
    );
    for (const [id, position] of positions) {
      placeNode(id, position);
    }
    drawWires();

    if (focused !== undefined) {
      nodeElements.get(focused)?.querySelector('button')?.focus();
    }
  };

  /** The socket row under the pointer that the dragged wire could plug into. */
  const targetRow = (event: PointerEvent, wantsInput: boolean): HTMLElement | null => {
    const row =
      document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('.node__row') ??
      null;
    const fits = wantsInput ? row?.dataset.input : row?.dataset.output;
    return row && fits !== undefined && surface.contains(row) ? row : null;
  };

  const nodeOf = (element: Element | null): string | undefined =>
    element?.closest<HTMLElement>('.node')?.dataset.node;

  /**
   * Report where nodes are: the one that was moved, if any, and every node
   * that was still where the view had laid it out, which pins them all.
   */
  const pinNodes = (movedId?: string, movedTo?: Point): void => {
    const pinned = new Map<string, Point>();
    for (const node of graph.nodes) {
      const position = positions.get(node.id);
      if (!node.position && position) {
        pinned.set(node.id, position);
      }
    }
    if (movedId !== undefined && movedTo) {
      pinned.set(movedId, movedTo);
    }
    if (pinned.size > 0) {
      options.onMove(pinned);
    }
  };

  /** Show which node is selected ahead of the stack confirming it. */
  const markSelected = (id: string): void => {
    for (const [nodeId, element] of nodeElements) {
      element.classList.toggle('is-selected', nodeId === id);
    }
  };

  surface.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !(event.target instanceof Element)) {
      return;
    }
    const row = event.target.closest<HTMLElement>('.node__row');
    const id = nodeOf(event.target);
    const pointer = toGraph(event.clientX, event.clientY);

    if (row && id !== undefined) {
      const { input, output } = row.dataset;
      if (output !== undefined) {
        drag = {
          kind: 'wire',
          from: { node: id, output: Number(output) },
          to: null,
          lifted: null,
          pointer,
          target: null,
        };
      } else if (input !== undefined) {
        // Pulling on an input that has a wire lifts that wire off it, still
        // plugged in at its other end. An empty input starts a new wire.
        const lifted =
          graph.wires.find((wire) => wire.to.node === id && wire.to.input === input) ?? null;
        drag = lifted
          ? { kind: 'wire', from: lifted.from, to: null, lifted, pointer, target: null }
          : {
              kind: 'wire',
              from: null,
              to: { node: id, input },
              lifted: null,
              pointer,
              target: null,
            };
      }
    } else if (id !== undefined) {
      const origin = positions.get(id) ?? { x: 0, y: 0 };
      drag = {
        kind: 'node',
        id,
        startX: event.clientX,
        startY: event.clientY,
        origin,
        moved: false,
      };
      if (graph.nodes.some((node) => node.id === id && node.isLayer)) {
        markSelected(id);
      }
    } else {
      drag = {
        kind: 'pan',
        startX: event.clientX,
        startY: event.clientY,
        panX: pan.x,
        panY: pan.y,
      };
      surface.classList.add('is-panning');
    }
    if (drag) {
      surface.setPointerCapture(event.pointerId);
    }
  });

  surface.addEventListener('pointermove', (event) => {
    if (!drag || !surface.hasPointerCapture(event.pointerId)) {
      return;
    }
    switch (drag.kind) {
      case 'pan':
        pan.x = drag.panX + event.clientX - drag.startX;
        pan.y = drag.panY + event.clientY - drag.startY;
        applyPan();
        break;
      case 'node': {
        const deltaX = event.clientX - drag.startX;
        const deltaY = event.clientY - drag.startY;
        // A press that barely moves is a click, and leaves the node alone.
        drag.moved ||= Math.abs(deltaX) + Math.abs(deltaY) > DRAG_SLOP;
        if (drag.moved) {
          const position = {
            x: Math.round(drag.origin.x + deltaX),
            y: Math.round(drag.origin.y + deltaY),
          };
          positions.set(drag.id, position);
          placeNode(drag.id, position);
          drawWires();
        }
        break;
      }
      case 'wire': {
        drag.pointer = toGraph(event.clientX, event.clientY);
        const target = targetRow(event, drag.from !== null);
        if (target !== drag.target) {
          drag.target?.classList.remove('is-target');
          target?.classList.add('is-target');
          drag.target = target;
        }
        drawWires();
        break;
      }
    }
  });

  /** Plug the dragged wire into whatever it was released over. */
  const dropWire = (wire: Extract<Drag, { kind: 'wire' }>): void => {
    const { target } = wire;
    const node = nodeOf(target);
    const previous = wire.lifted?.to ?? null;

    if (wire.from) {
      const input = target?.dataset.input;
      const to: InputRef | null =
        node !== undefined && input !== undefined ? { node, input } : null;
      if (to && previous && inputKey(to) === inputKey(previous)) {
        // Put back where it came from: nothing changes.
        return;
      }
      if (!to && !previous) {
        // A new wire dropped on nothing is simply let go.
        return;
      }
      pinNodes();
      // A lifted wire leaves its old input when it lands on a new one, or
      // when it is dropped on nothing. If the new input refuses it, it stays.
      if (!to || options.onConnect(to, wire.from)) {
        if (previous) {
          options.onConnect(previous, null);
        }
      }
    } else if (wire.to && node !== undefined && target?.dataset.output !== undefined) {
      pinNodes();
      options.onConnect(wire.to, { node, output: Number(target.dataset.output) });
    }
  };

  const finish = (event: PointerEvent): void => {
    const ended = drag;
    if (!ended || !surface.hasPointerCapture(event.pointerId)) {
      return;
    }
    surface.releasePointerCapture(event.pointerId);
    surface.classList.remove('is-panning');
    // The drag is over before anything is reported, so the graphs that come
    // back in answer are drawn straight away.
    drag = null;
    if (pending) {
      graph = pending;
      pending = null;
    }

    if (ended.kind === 'pan') {
      return;
    }
    if (ended.kind === 'node') {
      if (ended.moved) {
        pinNodes(ended.id, positions.get(ended.id));
      }
      if (graph.nodes.some((node) => node.id === ended.id && node.isLayer)) {
        options.onSelect(ended.id);
      }
    } else {
      ended.target?.classList.remove('is-target');
      if (event.type === 'pointerup') {
        dropWire(ended);
      }
    }
    render();
  };
  surface.addEventListener('pointerup', finish);
  surface.addEventListener('pointercancel', finish);

  // A trackpad or wheel scrolls the graph, since it has no scrollbars.
  surface.addEventListener(
    'wheel',
    (event) => {
      pan.x -= event.deltaX;
      pan.y -= event.deltaY;
      applyPan();
      event.preventDefault();
    },
    { passive: false },
  );

  // A double-click on the background returns to where the graph starts.
  surface.addEventListener('dblclick', (event) => {
    if (event.target === surface || event.target === content) {
      pan.x = 0;
      pan.y = 0;
      applyPan();
    }
  });

  surface.addEventListener('keydown', (event) => {
    const id = nodeOf(event.target instanceof Element ? event.target : null);
    const position = id === undefined ? undefined : positions.get(id);
    if (id === undefined || !position) {
      return;
    }
    // The arrow keys move the focused node one grid step at a time.
    const step = tokenPixels(surface, '--space-2');
    switch (event.key) {
      case 'ArrowLeft':
        pinNodes(id, { x: position.x - step, y: position.y });
        break;
      case 'ArrowRight':
        pinNodes(id, { x: position.x + step, y: position.y });
        break;
      case 'ArrowUp':
        pinNodes(id, { x: position.x, y: position.y - step });
        break;
      case 'ArrowDown':
        pinNodes(id, { x: position.x, y: position.y + step });
        break;
      case 'Enter':
      case ' ':
        if (graph.nodes.some((node) => node.id === id && node.isLayer)) {
          options.onSelect(id);
        }
        break;
      default:
        return;
    }
    event.preventDefault();
  });

  // The view may be told about a graph while it is hidden. It catches up as
  // soon as it has a size again.
  new ResizeObserver(() => {
    if (stale) {
      render();
    }
  }).observe(surface);

  return {
    setGraph: (next) => {
      if (drag) {
        pending = next;
        return;
      }
      graph = next;
      render();
    },
  };
}
