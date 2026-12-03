import { Keyboard } from 'lucide';
import { createControlsPanel } from './controls/controls-panel';
import { parseUniforms } from './controls/uniform-parser';
import { isDefault, resolveBindings } from './controls/uniform-values';
import { debounce } from './editor/debounce';
import { parseShaderErrors } from './editor/shader-errors';
import { watchFileDrops } from './media/drop-target';
import { loadImageFromUrl, loadMediaFromFile, loadWebcam } from './media/load-media';
import { MediaInputs } from './media/media-inputs';
import { watchPointer } from './media/pointer';
import { SAMPLES } from './media/samples';
import { countPreludeLines } from './renderer/prelude';
import { startRenderLoop } from './renderer/render-loop';
import type { FrameInputs } from './renderer/renderer';
import { Renderer } from './renderer/renderer';
import type { UniformBinding } from './renderer/uniforms';
import { parseShaderHeader } from './shaders/shader-header';
import starterSource from './shaders/starter.frag?raw';
import { createShell } from './ui/app-shell';
import { createCodePanel } from './ui/code-panel';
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

/** How long typing must pause before the shader is recompiled. */
const COMPILE_DELAY_MS = 300;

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
  const stackPanel = createStackPanel(shell.addSection('stack', 'Stack').body);
  shell.addSection('library', 'Library').body.append(emptyState('No effects yet.'));

  // Right panel
  // Only the values the user has moved away from their defaults are kept
  // here. Everything else follows the `default=` written in the shader.
  const userValues = new Map<string, UniformBinding>();
  const controlsPanel = createControlsPanel(shell.tabs.panel('controls'), (spec, binding) => {
    if (isDefault(spec, binding)) {
      userValues.delete(spec.name);
    } else {
      userValues.set(spec.name, binding);
    }
    renderer.setUniform(binding);
  });

  /**
   * Send a shader to the renderer and show the outcome everywhere it matters.
   * If it fails to compile, the renderer keeps drawing the last version that
   * worked and the errors are marked in the editor.
   */
  const compile = (source: string): void => {
    const result = renderer.setShader(source);
    codePanel.setCompiled(result.compiled, countPreludeLines('high'));
    codePanel.setErrors(result.ok ? [] : parseShaderErrors(result.log));
    if (result.ok) {
      // The controls are read from the uniforms the shader declares, so they
      // follow the code too: add a uniform and its control appears.
      const specs = parseUniforms(source);
      const bindings = resolveBindings(specs, userValues);
      renderer.setUniforms(bindings);
      controlsPanel.render(specs, bindings);

      // The name and description live in the shader's header comment, so they
      // follow the code as it is edited.
      const header = parseShaderHeader(source);
      stackPanel.setLayers([header.name], 0);
      renderInfoPanel(shell.tabs.panel('info'), header);
    }
  };
  const codePanel = createCodePanel({
    container: shell.tabs.panel('code'),
    stage: shell.stage,
    source: starterSource,
    overlay: shell.overlay,
    onChange: debounce(compile, COMPILE_DELAY_MS),
    onOverlayChange: shell.setOverlay,
  });
  compile(starterSource);

  // Shortcuts
  const showTab =
    (tab: RightTab): (() => void) =>
    () => {
      shell.tabs.select(tab);
    };
  const shortcuts: Shortcut[] = [
    { key: '[', group: 'Layout', description: 'Toggle left panel', run: shell.toggleLeft },
    { key: ']', group: 'Layout', description: 'Toggle right panel', run: shell.toggleRight },
    {
      key: '.',
      modifier: true,
      group: 'Layout',
      description: 'Toggle overlay mode',
      run: codePanel.toggleOverlay,
    },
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

  // Watch the stage, not the canvas, so the pointer still drives the effect
  // when the editor is laid over the preview.
  watchPointer(shell.stage, (x, y) => {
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
