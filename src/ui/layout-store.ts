/** The tabs of the right panel. */
export type RightTab = 'controls' | 'code' | 'info' | 'claude';

/** What the preview shows: the stack, or the scratch shader written apart from it. */
export type PreviewView = 'stack' | 'scratch';

/** Everything about the arrangement of the interface that is remembered. */
export interface Layout {
  leftWidth: number;
  rightWidth: number;
  leftOpen: boolean;
  rightOpen: boolean;
  tab: RightTab;
  /** Whether the editor sits over the preview. */
  overlay: boolean;
  view: PreviewView;
  /** The height of the library, the section at the bottom of the left panel. */
  libraryHeight: number;
  /** Whether the graph view is shown under the preview. */
  graphOpen: boolean;
  graphHeight: number;
  /** Whether the timeline strip is shown under the preview. */
  timelineOpen: boolean;
  /** Ids of the sections the user has folded away. */
  collapsed: string[];
}

/**
 * Size limits and starting sizes, in CSS pixels: the widths of the side
 * panels and the heights of the library and the graph view.
 */
export const PANEL_LIMITS = {
  left: { min: 200, max: 400, initial: 272 },
  right: { min: 280, max: 560, initial: 320 },
  library: { min: 112, max: 720, initial: 296 },
  graph: { min: 160, max: 640, initial: 264 },
} as const;

const STORAGE_KEY = 'pass.layout';
// The Claude tab exists only where Claude does, so a saved choice of it
// falls back to the default anywhere else.
const TABS: readonly RightTab[] = __PASS_ASSIST__
  ? ['controls', 'code', 'info', 'claude']
  : ['controls', 'code', 'info'];

function defaultLayout(): Layout {
  return {
    leftWidth: PANEL_LIMITS.left.initial,
    rightWidth: PANEL_LIMITS.right.initial,
    leftOpen: true,
    rightOpen: true,
    tab: 'controls',
    overlay: false,
    view: 'stack',
    libraryHeight: PANEL_LIMITS.library.initial,
    graphOpen: false,
    graphHeight: PANEL_LIMITS.graph.initial,
    timelineOpen: false,
    collapsed: [],
  };
}

/**
 * Read the saved layout. Stored data is treated as untrusted: anything
 * missing, malformed or out of range falls back to the default for that field.
 */
export function loadLayout(): Layout {
  const layout = defaultLayout();
  const stored = readStored();
  if (!isRecord(stored)) {
    return layout;
  }

  const {
    leftWidth,
    rightWidth,
    leftOpen,
    rightOpen,
    tab,
    overlay,
    view,
    libraryHeight,
    graphOpen,
    graphHeight,
    timelineOpen,
    collapsed,
  } = stored;
  if (typeof leftWidth === 'number') {
    layout.leftWidth = clamp(leftWidth, PANEL_LIMITS.left.min, PANEL_LIMITS.left.max);
  }
  if (typeof rightWidth === 'number') {
    layout.rightWidth = clamp(rightWidth, PANEL_LIMITS.right.min, PANEL_LIMITS.right.max);
  }
  if (typeof leftOpen === 'boolean') {
    layout.leftOpen = leftOpen;
  }
  if (typeof rightOpen === 'boolean') {
    layout.rightOpen = rightOpen;
  }
  const knownTab = TABS.find((candidate) => candidate === tab);
  if (knownTab) {
    layout.tab = knownTab;
  }
  if (typeof overlay === 'boolean') {
    layout.overlay = overlay;
  }
  if (view === 'stack' || view === 'scratch') {
    layout.view = view;
  }
  if (typeof libraryHeight === 'number') {
    layout.libraryHeight = clamp(libraryHeight, PANEL_LIMITS.library.min, PANEL_LIMITS.library.max);
  }
  if (typeof graphOpen === 'boolean') {
    layout.graphOpen = graphOpen;
  }
  if (typeof graphHeight === 'number') {
    layout.graphHeight = clamp(graphHeight, PANEL_LIMITS.graph.min, PANEL_LIMITS.graph.max);
  }
  if (typeof timelineOpen === 'boolean') {
    layout.timelineOpen = timelineOpen;
  }
  if (Array.isArray(collapsed)) {
    layout.collapsed = collapsed.filter((id): id is string => typeof id === 'string');
  }
  return layout;
}

export function saveLayout(layout: Layout): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // Storage can be full or blocked. The layout still works for this visit;
    // it just will not be remembered.
  }
}

function readStored(): unknown {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clamp(value: number, min: number, max: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;
}
