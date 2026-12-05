import { GalleryHorizontalEnd, PanelLeft, PanelRight, Workflow } from 'lucide';
import { el, iconButton } from './dom';
import type { FoldMemory } from './fold-button';
import type { Layout, PreviewView, RightTab } from './layout-store';
import type { PipelineStep } from './pipeline-step';
import { PANEL_LIMITS, loadLayout, saveLayout } from './layout-store';
import { createResizer } from './panel-resizer';
import type { Section, SectionSizing } from './section';
import { createSection } from './section';
import type { Tabs } from './tabs';
import { createTabs } from './tabs';

export interface Shell {
  /** The preview canvas the renderer draws into. */
  readonly canvas: HTMLCanvasElement;
  /** The area around the canvas, used as a drop target. */
  readonly stage: HTMLElement;
  /** The strip under the preview. */
  readonly previewBar: HTMLElement;
  /** The dock between the preview and that strip, which holds the graph view. */
  readonly graph: HTMLElement;
  /** The timeline strip, between the graph view and the strip under the preview. */
  readonly timeline: HTMLElement;
  /** The left side of the top bar, after the wordmark, where the stack's name goes. */
  readonly start: HTMLElement;
  /** The right side of the top bar, where global actions go. */
  readonly actions: HTMLElement;
  /** The right panel's tabs. */
  readonly tabs: Tabs<RightTab>;
  /** Whether the editor was over the preview when PASS was last used. */
  readonly overlay: boolean;
  /** Remember whether the editor is over the preview. */
  readonly setOverlay: (overlay: boolean) => void;
  /** What the preview showed when PASS was last used. */
  readonly view: PreviewView;
  /** Remember what the preview shows. */
  readonly setView: (view: PreviewView) => void;
  /**
   * Add a collapsible section to the left panel. A `sized` section gets a
   * handle on its top edge for dragging it taller or shorter. A section that
   * holds one step of the pipeline is marked with it.
   */
  addSection(id: string, title: string, sizing?: SectionSizing, step?: PipelineStep): Section;
  /** Which folds inside the panels are shut, remembered with the layout. */
  readonly folds: FoldMemory;
  readonly toggleLeft: () => void;
  readonly toggleRight: () => void;
  readonly toggleGraph: () => void;
  readonly toggleTimeline: () => void;
  /** Whether the graph view is open. */
  readonly graphOpen: () => boolean;
  /** Whether the timeline strip is open. */
  readonly timelineOpen: () => boolean;
  /** Be told when the timeline strip opens or closes. */
  readonly watchTimeline: (listener: (open: boolean) => void) => void;
}

/**
 * Build the application frame: the top bar, the two side panels, and the
 * preview between them with the graph view docked beneath it. The shell owns
 * the layout (panel sizes, which panels and sections are open, the active
 * tab) and remembers it between visits.
 */
export function createShell(root: HTMLElement): Shell {
  const layout: Layout = loadLayout();

  const canvas = el('canvas', {
    class: 'preview__canvas',
    attrs: { 'aria-label': 'Effect preview' },
  });
  const stage = el('div', { class: 'preview__stage' }, [canvas]);
  const previewBar = el('footer', { class: 'preview__bar' });
  const graph = el('div', { class: 'graph-dock__body' });
  const graphDock = el('div', { class: 'graph-dock' }, [graph]);
  const timeline = el('section', { class: 'timeline', attrs: { 'aria-label': 'Timeline' } });
  const timelineListeners: ((open: boolean) => void)[] = [];

  const leftBody = el('div', { class: 'panel__body' });
  const leftPanel = el('aside', { class: 'panel panel--left', attrs: { 'aria-label': 'Stack' } });
  const rightPanel = el('aside', {
    class: 'panel panel--right',
    attrs: { 'aria-label': 'Selected layer' },
  });

  const tabs = createTabs<RightTab>(
    [
      { id: 'controls', label: 'Controls' },
      { id: 'code', label: 'Code' },
      { id: 'info', label: 'Info' },
      ...(__PASS_ASSIST__ ? [{ id: 'claude' as const, label: 'Claude' }] : []),
    ],
    layout.tab,
    (tab) => {
      layout.tab = tab;
      saveLayout(layout);
    },
  );

  const toggleLeft = (): void => {
    layout.leftOpen = !layout.leftOpen;
    apply();
    saveLayout(layout);
  };
  const toggleRight = (): void => {
    layout.rightOpen = !layout.rightOpen;
    apply();
    saveLayout(layout);
  };

  const toggleGraph = (): void => {
    layout.graphOpen = !layout.graphOpen;
    apply();
    saveLayout(layout);
  };

  const toggleTimeline = (): void => {
    layout.timelineOpen = !layout.timelineOpen;
    apply();
    saveLayout(layout);
    for (const listener of timelineListeners) {
      listener(layout.timelineOpen);
    }
  };

  const leftToggle = iconButton({
    icon: PanelLeft,
    label: 'Toggle left panel',
    shortcut: '[',
    onClick: toggleLeft,
  });
  const rightToggle = iconButton({
    icon: PanelRight,
    label: 'Toggle right panel',
    shortcut: ']',
    onClick: toggleRight,
  });
  const graphToggle = iconButton({
    icon: Workflow,
    label: 'Toggle graph',
    shortcut: 'N',
    onClick: toggleGraph,
  });
  const timelineToggle = iconButton({
    icon: GalleryHorizontalEnd,
    label: 'Toggle timeline',
    shortcut: 'T',
    onClick: toggleTimeline,
  });
  const actions = el('div', { class: 'top-bar__actions' }, [
    leftToggle,
    graphToggle,
    timelineToggle,
    rightToggle,
  ]);

  const start = el('div', { class: 'top-bar__start' }, [
    el('span', { class: 'wordmark', text: 'PASS' }),
  ]);

  // Sections and the folds inside them share one list of what is shut.
  const folds: FoldMemory = {
    isFolded: (id) => layout.collapsed.includes(id),
    setFolded: (id, folded) => {
      layout.collapsed = layout.collapsed.filter((other) => other !== id);
      if (folded) {
        layout.collapsed.push(id);
      }
      saveLayout(layout);
    },
  };

  /** Push the layout into the DOM. A closed panel gives its column to the preview. */
  function apply(): void {
    root.style.setProperty('--left-width', layout.leftOpen ? `${layout.leftWidth}px` : '0px');
    root.style.setProperty('--right-width', layout.rightOpen ? `${layout.rightWidth}px` : '0px');
    root.style.setProperty('--library-height', `${layout.libraryHeight}px`);
    root.style.setProperty('--graph-height', `${layout.graphHeight}px`);
    leftPanel.hidden = !layout.leftOpen;
    rightPanel.hidden = !layout.rightOpen;
    graphDock.hidden = !layout.graphOpen;
    timeline.hidden = !layout.timelineOpen;
    graphToggle.setAttribute('aria-pressed', String(layout.graphOpen));
    timelineToggle.setAttribute('aria-pressed', String(layout.timelineOpen));
    leftToggle.setAttribute('aria-pressed', String(layout.leftOpen));
    rightToggle.setAttribute('aria-pressed', String(layout.rightOpen));
  }

  leftPanel.append(
    leftBody,
    createResizer({
      grows: 'right',
      label: 'Resize left panel',
      ...PANEL_LIMITS.left,
      getSize: () => layout.leftWidth,
      onResize: (width) => {
        layout.leftWidth = width;
        apply();
      },
      onCommit: () => {
        saveLayout(layout);
      },
    }),
  );
  rightPanel.append(
    tabs.list,
    ...tabs.panels,
    createResizer({
      grows: 'left',
      label: 'Resize right panel',
      ...PANEL_LIMITS.right,
      getSize: () => layout.rightWidth,
      onResize: (width) => {
        layout.rightWidth = width;
        apply();
      },
      onCommit: () => {
        saveLayout(layout);
      },
    }),
  );

  // The handle goes in after the body, so it stays on top of the graph.
  graphDock.append(
    createResizer({
      grows: 'up',
      label: 'Resize graph',
      ...PANEL_LIMITS.graph,
      getSize: () => layout.graphHeight,
      onResize: (height) => {
        layout.graphHeight = height;
        apply();
      },
      onCommit: () => {
        saveLayout(layout);
      },
    }),
  );

  root.classList.add('app');
  root.replaceChildren(
    el('header', { class: 'top-bar' }, [start, actions]),
    leftPanel,
    el('main', { class: 'preview' }, [stage, graphDock, timeline, previewBar]),
    rightPanel,
  );
  apply();

  return {
    canvas,
    stage,
    previewBar,
    graph,
    timeline,
    start,
    actions,
    tabs,
    toggleLeft,
    toggleRight,
    toggleGraph,
    toggleTimeline,
    graphOpen: () => layout.graphOpen,
    timelineOpen: () => layout.timelineOpen,
    watchTimeline: (listener) => {
      timelineListeners.push(listener);
    },
    folds,
    overlay: layout.overlay,
    setOverlay: (overlay) => {
      layout.overlay = overlay;
      saveLayout(layout);
    },
    view: layout.view,
    setView: (view) => {
      layout.view = view;
      saveLayout(layout);
    },
    addSection: (id, title, sizing = 'content', step) => {
      const section = createSection({
        title,
        step,
        collapsed: folds.isFolded(id),
        onToggle: (collapsed) => {
          folds.setFolded(id, collapsed);
        },
      });
      section.element.classList.add(`section--${sizing}`);
      if (sizing === 'sized') {
        section.element.prepend(
          createResizer({
            grows: 'up',
            label: `Resize ${title.toLowerCase()}`,
            ...PANEL_LIMITS.library,
            getSize: () => layout.libraryHeight,
            onResize: (height) => {
              layout.libraryHeight = height;
              apply();
            },
            onCommit: () => {
              saveLayout(layout);
            },
          }),
        );
      }
      leftBody.append(section.element);
      return section;
    },
  };
}
