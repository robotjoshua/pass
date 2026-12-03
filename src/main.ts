import { Keyboard } from 'lucide';
import { createControlsPanel } from './controls/controls-panel';
import { parseUniforms } from './controls/uniform-parser';
import type { UniformSpec } from './controls/uniform-spec';
import { isDefault, resolveBindings } from './controls/uniform-values';
import { debounce } from './editor/debounce';
import type { ShaderError } from './editor/shader-errors';
import { parseShaderErrors } from './editor/shader-errors';
import { watchFileDrops } from './media/drop-target';
import { loadImageFromUrl, loadMediaFromFile, loadWebcam } from './media/load-media';
import { MediaInputs } from './media/media-inputs';
import { watchPointer } from './media/pointer';
import { SAMPLES } from './media/samples';
import type { FrameInputs } from './renderer/frame-inputs';
import { countPreludeLines } from './renderer/prelude';
import { startRenderLoop } from './renderer/render-loop';
import { Renderer } from './renderer/renderer';
import { EFFECTS, STARTER } from './shaders/effects';
import type { ShaderHeader } from './shaders/shader-header';
import { parseShaderHeader } from './shaders/shader-header';
import type { Layer } from './stack/layer';
import { createStack } from './stack/stack';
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

/** What the last compile of a layer produced. */
interface LayerCompile {
  /** The exact text sent to the GPU. */
  readonly compiled: string;
  readonly errors: readonly ShaderError[];
  /** The controls and description of the last version that compiled. */
  readonly specs: readonly UniformSpec[];
  readonly header: ShaderHeader;
}

/**
 * Application entry point: builds the interface, starts the renderer and
 * connects the two through the stack.
 *
 * Changes flow one way. The interface asks the stack to change, the stack
 * reports what changed, and the listener below brings the renderer and the
 * panels up to date.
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

  const stack = createStack();
  const compiles = new Map<string, LayerCompile>();
  /** Layers whose source has been edited since they were last compiled. */
  const edited = new Set<string>();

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
  const stackPanel = createStackPanel(shell.addSection('stack', 'Stack').body, {
    effects: EFFECTS,
    onAdd: (effect) => {
      stack.add(effect.source);
    },
    onSelect: stack.select,
    onBypass: stack.setBypass,
    onOpacity: stack.setOpacity,
    onBlend: stack.setBlend,
    onMove: stack.move,
    onDuplicate: stack.duplicate,
    onRemove: stack.remove,
  });
  shell.addSection('library', 'Library').body.append(emptyState('No effects yet.'));

  // Right panel
  const controlsPanel = createControlsPanel(shell.tabs.panel('controls'), (spec, binding) => {
    const layer = stack.selected;
    if (!layer) {
      return;
    }
    // Only values moved away from their defaults are stored. Everything else
    // follows the `default=` written in the shader.
    stack.setValue(layer.id, spec.name, isDefault(spec, binding) ? null : binding);
    renderer.setUniform(layer.id, binding);
  });
  const codePanel = createCodePanel({
    container: shell.tabs.panel('code'),
    stage: shell.stage,
    blendSource: Renderer.blendSource,
    overlay: shell.overlay,
    onChange: (source) => {
      const layer = stack.selected;
      if (layer) {
        stack.setSource(layer.id, source);
      }
    },
    onOverlayChange: shell.setOverlay,
  });

  /**
   * Send a layer's shader to the renderer and record the outcome. If it fails
   * to compile, the renderer keeps drawing the last version that worked, and
   * the layer keeps that version's controls and description.
   */
  const compileLayer = (layer: Layer): void => {
    const result = renderer.compileLayer(layer.id, layer.source);
    const previous = compiles.get(layer.id);
    let specs = previous?.specs ?? [];
    let header = previous?.header ?? parseShaderHeader(layer.source);
    if (result.ok) {
      // The controls are read from the uniforms the shader declares, and the
      // name and description from its header comment, so all of them follow
      // the code as it is edited.
      specs = parseUniforms(layer.source);
      header = parseShaderHeader(layer.source);
      renderer.setUniforms(layer.id, resolveBindings(specs, layer.values));
    }
    compiles.set(layer.id, {
      compiled: result.compiled,
      errors: result.ok ? [] : parseShaderErrors(result.log),
      specs,
      header,
    });
  };

  const showStack = (): void => {
    stackPanel.setLayers(
      stack.layers.map(({ id, bypass, opacity, blend }) => ({
        id,
        name: compiles.get(id)?.header.name ?? '',
        bypass,
        opacity,
        blend,
      })),
      stack.selected?.id ?? null,
    );
  };

  /** Fill the right panel from the selected layer and its last compile. */
  const showSelected = (): void => {
    const layer = stack.selected;
    const compile = layer ? compiles.get(layer.id) : undefined;
    codePanel.showLayer(layer);
    if (!layer || !compile) {
      controlsPanel.clear();
      shell.tabs.panel('info').replaceChildren(emptyState('Add an effect to the stack.'));
      return;
    }
    codePanel.setCompiled(compile.compiled, countPreludeLines('high'));
    codePanel.setErrors(compile.errors);
    controlsPanel.render(layer.id, compile.specs, resolveBindings(compile.specs, layer.values));
    renderInfoPanel(shell.tabs.panel('info'), compile.header);
  };

  const compileEdited = debounce(() => {
    for (const layer of stack.layers) {
      if (edited.has(layer.id)) {
        compileLayer(layer);
      }
    }
    edited.clear();
    showStack();
    showSelected();
  }, COMPILE_DELAY_MS);

  stack.subscribe((change) => {
    switch (change.kind) {
      case 'layers':
        for (const layer of stack.layers) {
          if (!compiles.has(layer.id)) {
            compileLayer(layer);
          }
        }
        for (const id of compiles.keys()) {
          if (!stack.layers.some((layer) => layer.id === id)) {
            compiles.delete(id);
            codePanel.forgetLayer(id);
          }
        }
        renderer.setStack(stack.layers);
        showStack();
        showSelected();
        break;
      case 'selection':
        showStack();
        showSelected();
        break;
      case 'settings':
        renderer.setStack(stack.layers);
        showStack();
        break;
      case 'source':
        edited.add(change.id);
        compileEdited();
        break;
    }
  });
  stack.add(STARTER.source);

  // Shortcuts
  const showTab =
    (tab: RightTab): (() => void) =>
    () => {
      shell.tabs.select(tab);
    };
  /** Run an action on the selected layer, if there is one. */
  const onSelected =
    (action: (layer: Layer) => void): (() => void) =>
    () => {
      const layer = stack.selected;
      if (layer) {
        action(layer);
      }
    };
  const removeSelected = onSelected((layer) => {
    stack.remove(layer.id);
  });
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
    {
      key: 'h',
      group: 'Selected layer',
      description: 'Bypass',
      run: onSelected((layer) => {
        stack.setBypass(layer.id, !layer.bypass);
      }),
    },
    {
      key: 'd',
      shift: true,
      group: 'Selected layer',
      description: 'Duplicate',
      run: onSelected((layer) => {
        stack.duplicate(layer.id);
      }),
    },
    { key: 'x', group: 'Selected layer', description: 'Delete', run: removeSelected },
    { key: 'Delete', group: 'Selected layer', description: 'Delete', run: removeSelected },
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
