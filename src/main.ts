import { Keyboard } from 'lucide';
import { watchFileDrops } from './media/drop-target';
import { loadImageFromUrl, loadMediaFromFile, loadWebcam } from './media/load-media';
import { MediaInputs } from './media/media-inputs';
import { watchPointer } from './media/pointer';
import { SAMPLES } from './media/samples';
import { startRenderLoop } from './renderer/render-loop';
import type { FrameInputs } from './renderer/renderer';
import { Renderer } from './renderer/renderer';
import { parseShaderHeader } from './shaders/shader-header';
import starterSource from './shaders/starter.frag?raw';
import { createShell } from './ui/app-shell';
import { renderCodePanel } from './ui/code-panel';
import { emptyState, iconButton } from './ui/dom';
import { renderInfoPanel } from './ui/info-panel';
import { createInputPanel } from './ui/input-panel';
import type { RightTab } from './ui/layout-store';
import { createPreviewBar } from './ui/preview-bar';
import { createShortcutSheet } from './ui/shortcut-sheet';
import type { Shortcut } from './ui/shortcuts';
import { installShortcuts } from './ui/shortcuts';
import { createStackPanel } from './ui/stack-panel';
import { installTooltips } from './ui/tooltip';

/**
 * Application entry point: builds the interface, starts the renderer and
 * connects the two.
 */
function start(): void {
  const root = document.querySelector('#app');
  if (!(root instanceof HTMLElement)) {
    throw new Error('Missing required element: #app');
  }

  const shell = createShell(root);
  installTooltips();

  // One object reused every frame, so the render loop allocates nothing.
  const frame: FrameInputs = { time: 0, mouseX: 0.5, mouseY: 0.5, progress: 0 };
  const previewBar = createPreviewBar(shell.previewBar, (progress) => {
    frame.progress = progress;
  });

  const renderer = Renderer.create(shell.canvas);
  if (!renderer) {
    previewBar.setStatus('WebGL2 is not available in this browser.');
    return;
  }

  // Effect
  const shader = renderer.setShader(starterSource);
  if (!shader.ok) {
    previewBar.setStatus(shader.log);
  }
  const header = parseShaderHeader(starterSource);

  // Left panel
  const inputs = new MediaInputs(
    (slot, input) => {
      renderer.setInput(slot, input);
      inputPanel.setInput(slot, input);
      previewBar.setStatus('');
    },
    (message) => {
      previewBar.setStatus(message);
    },
  );
  const inputPanel = createInputPanel(shell.addSection('input', 'Input').body, {
    samples: SAMPLES,
    onPickSample: (slot, sample) => {
      void inputs.load(slot, loadImageFromUrl(sample.url, sample.label));
    },
    onPickFile: (slot, file) => {
      void inputs.load(slot, loadMediaFromFile(file));
    },
    onPickWebcam: (slot) => {
      void inputs.load(slot, loadWebcam());
    },
  });
  createStackPanel(shell.addSection('stack', 'Stack').body).setLayers([header.name], 0);
  shell.addSection('library', 'Library').body.append(emptyState('No effects yet.'));

  // Right panel
  shell.tabs.panel('controls').append(emptyState('This effect has no controls.'));
  renderCodePanel(shell.tabs.panel('code'), starterSource);
  renderInfoPanel(shell.tabs.panel('info'), header);

  // Shortcuts
  const shortcuts: Shortcut[] = [
    { key: '[', group: 'Layout', description: 'Toggle left panel', run: shell.toggleLeft },
    { key: ']', group: 'Layout', description: 'Toggle right panel', run: shell.toggleRight },
    { key: '1', group: 'Selected layer', description: 'Show controls', run: showTab('controls') },
    { key: '2', group: 'Selected layer', description: 'Show code', run: showTab('code') },
    { key: '3', group: 'Selected layer', description: 'Show info', run: showTab('info') },
  ];
  const sheet = createShortcutSheet(shortcuts);
  // Added after the sheet exists, because this shortcut opens the sheet itself.
  shortcuts.push({ key: '?', group: 'Help', description: 'Keyboard shortcuts', run: sheet.open });
  installShortcuts(shortcuts);
  shell.actions.prepend(
    iconButton({ icon: Keyboard, label: 'Keyboard shortcuts', shortcut: '?', onClick: sheet.open }),
  );

  function showTab(tab: RightTab): () => void {
    return () => {
      shell.tabs.select(tab);
    };
  }

  // Preview
  const [sampleA, sampleB] = SAMPLES;
  if (sampleA && sampleB) {
    void inputs.load('a', loadImageFromUrl(sampleA.url, sampleA.label));
    void inputs.load('b', loadImageFromUrl(sampleB.url, sampleB.label));
  }

  new ResizeObserver(() => {
    // The canvas has a size on the page (CSS pixels) and a size in memory
    // (real pixels). Matching the second to the first times the display's
    // pixel ratio keeps the picture sharp on high-density screens.
    const scale = window.devicePixelRatio;
    const width = Math.max(1, Math.round(shell.canvas.clientWidth * scale));
    const height = Math.max(1, Math.round(shell.canvas.clientHeight * scale));
    renderer.resize(width, height);
    previewBar.setSize(width, height);
  }).observe(shell.canvas);

  watchPointer(shell.canvas, (x, y) => {
    frame.mouseX = x;
    frame.mouseY = y;
  });

  watchFileDrops(shell.stage, (file) => {
    void inputs.load('a', loadMediaFromFile(file));
  });

  startRenderLoop((seconds) => {
    frame.time = seconds;
    renderer.render(frame);
  });
}

start();
