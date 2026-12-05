import type { Point } from '../stack/layer';
import { el } from '../ui/dom';
import type { PipelineStep } from '../ui/pipeline-step';
import type { AddGroup } from './add-menu';
import { openAddMenu } from './add-menu';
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
  /** What the add menu offers, under its headings. */
  readonly addable: readonly AddGroup[];
  /** A node was chosen from the add menu, to go at a point in the graph. */
  readonly onAdd: (id: string, position: Point) => void;
}

export interface GraphView {
  /** Show a graph. The view draws what it is given and keeps no copy of the stack. */
  setGraph(graph: Graph): void;
  /** Fit the whole graph in view. Does nothing while the view is hidden. */
  readonly frame: () => void;
  /**
   * Open the add menu where the pointer is over the graph, or in the middle
   * of the view. Does nothing while the view is hidden.
   */
  readonly openAddMenu: () => void;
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

/**
 * How far the view zooms out and in. At the smallest a graph of a few dozen
 * nodes still fits a short dock; past the largest, text only gets blurrier.
 */
const MIN_ZOOM = 0.4;
const MAX_ZOOM = 1.5;

/** How much one pixel of wheel travel zooms by. A notch of a mouse wheel is about 100. */
const ZOOM_PER_PIXEL = 0.002;

/** A wheel that reports lines is converted at this many pixels to the line. */
const PIXELS_PER_LINE = 16;

/** Read a size token, such as `--space-2`, as a number of CSS pixels. */
function tokenPixels(element: Element, name: string): number {
  return Number.parseFloat(getComputedStyle(element).getPropertyValue(name)) || 0;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/**
 * The graph view: the stack drawn as nodes joined by wires. Drag a node by
 * its title to move it, drag from one socket to another to wire them, pull a
 * wire off an input to remove it, and drag the background to pan. The wheel
 * pans; with Ctrl, or a pinch on a trackpad, it zooms around the pointer.
 * Double-clicking the background fits the whole graph in view, and so does
 * opening it for the first time; until it is panned or zoomed, the view fits
 * it again when its size changes. Right-clicking the background opens the add
 * menu.
 *
 * Until the graph is edited here, the view lays the nodes out itself, so a
 * stack built from the list always reads as a tidy chain. The first move or
 * wire made in the view pins every node where it is, and from then on nodes
 * only go where they are put.
 */
export function createGraphView(container: HTMLElement, options: GraphViewOptions): GraphView {
  const backWires = createWireLayer('back');
  const frontWires = createWireLayer('front');
  const content = el('div', { class: 'graph__content' }, [backWires, frontWires]);
  const hint = el('p', {
    class: 'graph__hint',
    text: 'Add an effect from the library, or press Shift+A.',
  });
  const surface = el('div', { class: 'graph', attrs: { role: 'group', 'aria-label': 'Graph' } }, [
    content,
    hint,
  ]);
  container.append(surface);

  let graph: Graph = { nodes: [], wires: [] };
  /** A graph that arrived during a drag, shown once the drag ends. */
  let pending: Graph | null = null;
  /** True when the graph changed while the view was hidden and could not be measured. */
  let stale = false;
  /** Whether the view has been fitted to the graph since it was made. */
  let framed = false;
  /**
   * Whether the view is still as the last fit left it. Until the graph is
   * panned or zoomed by hand, the view fits it again when its size changes.
   */
  let following = false;
  let positions = new Map<string, Point>();
  let nodeElements = new Map<string, HTMLElement>();
  let sockets = new Map<string, HTMLElement>();
  /** Where the graph's origin is on the surface, and how large it is drawn. */
  const view = { x: 0, y: 0, scale: 1 };
  let drag: Drag | null = null;
  /** The node under the pointer, whose wires are drawn over the nodes. */
  let hovered: string | null = null;
  /** The selected layer's node, whose wires are drawn over the nodes too. */
  let selected: string | null = null;
  /** Where the pointer last was over the graph, on the page, for the add menu. */
  let lastPointer: Point | null = null;

  /**
   * Move and scale the content, and the dot grid behind it with it. A glide
   * eases into place, for a jump the eye should follow; panning and zooming
   * by hand follow the pointer at once.
   */
  const applyView = (glide: boolean): void => {
    surface.classList.toggle('is-gliding', glide);
    content.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
    // The grid's spacing doubles when zooming out would pack the dots tight.
    const spacing = tokenPixels(surface, '--size-graph-grid');
    const grid = spacing * view.scale * (view.scale < 0.6 ? 2 : 1);
    surface.style.setProperty('--grid-size', `${grid}px`);
    surface.style.setProperty('--grid-x', `${view.x}px`);
    surface.style.setProperty('--grid-y', `${view.y}px`);
  };

  const placeNode = (id: string, position: Point): void => {
    const element = nodeElements.get(id);
    if (element) {
      element.style.left = `${position.x}px`;
      element.style.top = `${position.y}px`;
    }
  };

  /** A point on the page in the graph's own coordinates, which pan and zoom with the content. */
  const toGraph = (clientX: number, clientY: number): Point => {
    const bounds = surface.getBoundingClientRect();
    return {
      x: (clientX - bounds.left - view.x) / view.scale,
      y: (clientY - bounds.top - view.y) / view.scale,
    };
  };

  /** Draw every wire again from where the sockets are now. */
  const drawWires = (): void => {
    const center = (socket: Element): Point => {
      const bounds = socket.getBoundingClientRect();
      return toGraph(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
    };
    // The node in hand, the one under the pointer and the selected one have
    // their wires drawn over the nodes, so each can be followed to its end.
    const held = drag?.kind === 'node' ? drag.id : null;
    const lit = new Set([held, hovered, selected].filter((id) => id !== null));
    const lifted = drag?.kind === 'wire' ? drag.lifted : null;
    const back: SVGPathElement[] = [];
    const front: SVGPathElement[] = [];
    for (const wire of graph.wires) {
      const from = sockets.get(outputKey(wire.from));
      const to = sockets.get(inputKey(wire.to));
      // A wire that has been pulled off its input is drawn loose instead.
      if (from && to && wire !== lifted) {
        const path = createWire(center(from), center(to), wire.step);
        if (lit.has(wire.from.node) || lit.has(wire.to.node)) {
          path.classList.add('is-lit');
          front.push(path);
        } else {
          back.push(path);
        }
      }
    }
    // A bypassed node shows each output carrying the input it passes on.
    for (const node of graph.nodes) {
      node.through.forEach((input, output) => {
        if (input === null) {
          return;
        }
        const from = sockets.get(inputKey({ node: node.id, input }));
        const to = sockets.get(outputKey({ node: node.id, output }));
        if (from && to) {
          front.push(createWire(center(from), center(to), 'through'));
        }
      });
    }
    if (drag?.kind === 'wire') {
      const fixed = sockets.get(
        drag.from ? outputKey(drag.from) : drag.to ? inputKey(drag.to) : '',
      );
      if (fixed) {
        front.push(
          drag.from
            ? createWire(center(fixed), drag.pointer, 'loose')
            : createWire(drag.pointer, center(fixed), 'loose'),
        );
      }
    }
    backWires.replaceChildren(...back);
    frontWires.replaceChildren(...front);
  };

  /**
   * Fit every node in view, no larger than its real size and no smaller than
   * the smallest zoom, with a margin all round.
   */
  const frame = (glide: boolean): void => {
    const boxes = [...positions].flatMap(([id, { x, y }]) => {
      const element = nodeElements.get(id);
      return element
        ? [{ x, y, right: x + element.offsetWidth, bottom: y + element.offsetHeight }]
        : [];
    });
    const width = surface.clientWidth;
    const height = surface.clientHeight;
    if (boxes.length === 0 || width === 0) {
      return;
    }
    const left = Math.min(...boxes.map((box) => box.x));
    const top = Math.min(...boxes.map((box) => box.y));
    const right = Math.max(...boxes.map((box) => box.right));
    const bottom = Math.max(...boxes.map((box) => box.bottom));
    const margin = tokenPixels(surface, '--space-6');
    view.scale = clamp(
      Math.min((width - margin * 2) / (right - left), (height - margin * 2) / (bottom - top)),
      MIN_ZOOM,
      1,
    );
    // A graph that fits is centred. One too big even at the smallest zoom
    // starts at its top left, where pictures enter it.
    const place = (room: number, start: number, end: number): number => {
      const size = (end - start) * view.scale;
      return Math.round(
        (size > room - margin * 2 ? margin : (room - size) / 2) - start * view.scale,
      );
    };
    view.x = place(width, left, right);
    view.y = place(height, top, bottom);
    applyView(glide);
    framed = true;
    following = true;
  };

  /** Zoom by a factor, keeping the point under the pointer where it is. */
  const zoomAt = (clientX: number, clientY: number, factor: number): void => {
    const bounds = surface.getBoundingClientRect();
    const anchor = toGraph(clientX, clientY);
    view.scale = clamp(view.scale * factor, MIN_ZOOM, MAX_ZOOM);
    view.x = clientX - bounds.left - anchor.x * view.scale;
    view.y = clientY - bounds.top - anchor.y * view.scale;
    following = false;
    applyView(false);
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
      const nodeView = createNodeView(node, wired);
      nodeElements.set(node.id, nodeView.element);
      for (const [key, socket] of nodeView.sockets) {
        sockets.set(key, socket);
      }
    }
    content.replaceChildren(backWires, ...nodeElements.values(), frontWires);
    selected = graph.nodes.find((node) => node.selected)?.id ?? null;
    if (hovered !== null && !nodeElements.has(hovered)) {
      hovered = null;
    }
    hint.hidden = graph.nodes.some((node) => node.isLayer);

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
    // The first time the graph can be seen, all of it is put in view.
    if (!framed) {
      frame(false);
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
    selected = id;
  };

  /**
   * Open the add menu at a point on the page. The chosen node goes where the
   * menu opened, and the layout is pinned first so nothing else moves.
   */
  const addAt = (at: Point): void => {
    const position = toGraph(at.x, at.y);
    openAddMenu(
      at,
      options.addable,
      (id) => {
        pinNodes();
        options.onAdd(id, { x: Math.round(position.x), y: Math.round(position.y) });
      },
      document.activeElement instanceof HTMLElement ? document.activeElement : null,
    );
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
      surface.classList.add('is-wiring');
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
      nodeElements.get(id)?.classList.add('is-held');
      if (graph.nodes.some((node) => node.id === id && node.isLayer)) {
        markSelected(id);
      }
    } else {
      drag = {
        kind: 'pan',
        startX: event.clientX,
        startY: event.clientY,
        panX: view.x,
        panY: view.y,
      };
      surface.classList.add('is-panning');
    }
    if (drag) {
      surface.setPointerCapture(event.pointerId);
    }
  });

  surface.addEventListener('pointermove', (event) => {
    lastPointer = { x: event.clientX, y: event.clientY };
    if (!drag || !surface.hasPointerCapture(event.pointerId)) {
      return;
    }
    switch (drag.kind) {
      case 'pan':
        view.x = drag.panX + event.clientX - drag.startX;
        view.y = drag.panY + event.clientY - drag.startY;
        following = false;
        applyView(false);
        break;
      case 'node': {
        const deltaX = event.clientX - drag.startX;
        const deltaY = event.clientY - drag.startY;
        // A press that barely moves is a click, and leaves the node alone.
        drag.moved ||= Math.abs(deltaX) + Math.abs(deltaY) > DRAG_SLOP;
        if (drag.moved) {
          // The pointer moves in screen pixels, which are larger or smaller
          // than the graph's own when it is zoomed.
          const position = {
            x: Math.round(drag.origin.x + deltaX / view.scale),
            y: Math.round(drag.origin.y + deltaY / view.scale),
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

  // The wires of the node under the pointer come to the front. While a drag
  // holds the pointer, the node in hand stays lit instead.
  surface.addEventListener('pointerover', (event) => {
    const id = drag
      ? hovered
      : (nodeOf(event.target instanceof Element ? event.target : null) ?? null);
    if (id !== hovered) {
      hovered = id;
      drawWires();
    }
  });
  surface.addEventListener('pointerleave', () => {
    lastPointer = null;
    if (hovered !== null && !drag) {
      hovered = null;
      drawWires();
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
    surface.classList.remove('is-panning', 'is-wiring');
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
      nodeElements.get(ended.id)?.classList.remove('is-held');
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

  // A trackpad or wheel scrolls the graph, since it has no scrollbars. With
  // Ctrl held it zooms instead, which is also what a trackpad pinch sends.
  surface.addEventListener(
    'wheel',
    (event) => {
      const lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? PIXELS_PER_LINE : 1;
      if (event.ctrlKey || event.metaKey) {
        zoomAt(event.clientX, event.clientY, Math.exp(-event.deltaY * lines * ZOOM_PER_PIXEL));
      } else {
        view.x -= event.deltaX * lines;
        view.y -= event.deltaY * lines;
        following = false;
        applyView(false);
      }
      event.preventDefault();
    },
    { passive: false },
  );

  const onBackground = (target: EventTarget | null): boolean =>
    target === surface || target === content;

  // A double-click on the background puts the whole graph in view.
  surface.addEventListener('dblclick', (event) => {
    if (onBackground(event.target)) {
      frame(true);
    }
  });

  // A right-click on the background offers a node to add there.
  surface.addEventListener('contextmenu', (event) => {
    if (onBackground(event.target)) {
      event.preventDefault();
      addAt({ x: event.clientX, y: event.clientY });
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
  // soon as it has a size again, and a view nobody has moved fits the graph
  // to its new size.
  new ResizeObserver(() => {
    if (stale) {
      render();
    } else if (following) {
      frame(false);
    }
  }).observe(surface);

  /** Bring the view up to date if it was hidden, and say whether it can be seen. */
  const shown = (): boolean => {
    if (stale) {
      render();
    }
    return surface.clientWidth > 0;
  };

  applyView(false);

  return {
    setGraph: (next) => {
      if (drag) {
        pending = next;
        return;
      }
      graph = next;
      render();
    },
    frame: () => {
      if (shown()) {
        frame(true);
      }
    },
    openAddMenu: () => {
      if (!shown()) {
        return;
      }
      const bounds = surface.getBoundingClientRect();
      addAt(
        lastPointer ?? { x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2 },
      );
    },
  };
}
