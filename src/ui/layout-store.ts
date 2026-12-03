/** The tabs of the right panel. */
export type RightTab = 'controls' | 'code' | 'info';

/** Everything about the arrangement of the interface that is remembered. */
export interface Layout {
  leftWidth: number;
  rightWidth: number;
  leftOpen: boolean;
  rightOpen: boolean;
  tab: RightTab;
  /** Whether the editor sits over the preview. */
  overlay: boolean;
  /** Ids of the sections the user has folded away. */
  collapsed: string[];
}

/** Width limits and starting widths of the side panels, in CSS pixels. */
export const PANEL_LIMITS = {
  left: { min: 200, max: 400, initial: 240 },
  right: { min: 280, max: 560, initial: 320 },
} as const;

const STORAGE_KEY = 'pass.layout';
const TABS: readonly RightTab[] = ['controls', 'code', 'info'];

function defaultLayout(): Layout {
  return {
    leftWidth: PANEL_LIMITS.left.initial,
    rightWidth: PANEL_LIMITS.right.initial,
    leftOpen: true,
    rightOpen: true,
    tab: 'controls',
    overlay: false,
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

  const { leftWidth, rightWidth, leftOpen, rightOpen, tab, overlay, collapsed } = stored;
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
