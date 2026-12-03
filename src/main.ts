import './styles/base.css';
import { watchFileDrops } from './media/drop-target';
import { loadImageFromUrl, loadMediaFromFile, loadWebcam } from './media/load-media';
import type { MediaInput } from './media/media-input';
import { watchPointer } from './media/pointer';
import { startRenderLoop } from './renderer/render-loop';
import type { FrameInputs, InputSlot } from './renderer/renderer';
import { Renderer } from './renderer/renderer';
import starterSource from './shaders/starter.frag?raw';

/**
 * Application entry point.
 *
 * Until the interface shell exists, the preview is driven directly: drop a
 * file on the left half for input A or the right half for input B, scroll to
 * change progress, and press C to switch input A to the webcam and back.
 */

const SAMPLE_A = { url: '/samples/chart.svg', label: 'Chart' };
const SAMPLE_B = { url: '/samples/shapes.svg', label: 'Shapes' };

/** How much one notch of the mouse wheel changes progress. */
const PROGRESS_PER_WHEEL_PIXEL = 0.001;

function requireElement<T extends Element>(selector: string, type: new () => T): T {
  const element = document.querySelector(selector);
  if (!(element instanceof type)) {
    throw new Error(`Missing required element: ${selector}`);
  }
  return element;
}

function start(): void {
  const canvas = requireElement('#preview', HTMLCanvasElement);
  const status = requireElement('#status', HTMLParagraphElement);

  const renderer = Renderer.create(canvas);
  if (!renderer) {
    status.textContent = 'WebGL2 is not available in this browser.';
    return;
  }

  const shader = renderer.setShader(starterSource);
  if (!shader.ok) {
    status.textContent = shader.log;
    return;
  }

  // One object reused every frame, so the render loop allocates nothing.
  const frame: FrameInputs = { time: 0, mouseX: 0.5, mouseY: 0.5, progress: 0 };
  const inputs: Record<InputSlot, MediaInput | null> = { a: null, b: null };

  const showStatus = (): void => {
    status.textContent = [
      `A ${inputs.a?.label ?? 'none'}`,
      `B ${inputs.b?.label ?? 'none'}`,
      `Progress ${frame.progress.toFixed(2)}`,
      `${canvas.width} × ${canvas.height}`,
    ].join(' · ');
  };

  const loadInto = async (slot: InputSlot, pending: Promise<MediaInput>): Promise<void> => {
    try {
      const input = await pending;
      inputs[slot]?.dispose();
      inputs[slot] = input;
      renderer.setInput(slot, input);
      showStatus();
    } catch (error) {
      status.textContent =
        error instanceof Error ? error.message : 'The media could not be loaded.';
    }
  };

  void loadInto('a', loadImageFromUrl(SAMPLE_A.url, SAMPLE_A.label));
  void loadInto('b', loadImageFromUrl(SAMPLE_B.url, SAMPLE_B.label));

  new ResizeObserver(() => {
    // The canvas has a size on the page (CSS pixels) and a size in memory
    // (real pixels). Matching the second to the first times the display's
    // pixel ratio keeps the picture sharp on high-density screens.
    const scale = window.devicePixelRatio;
    renderer.resize(
      Math.max(1, Math.round(canvas.clientWidth * scale)),
      Math.max(1, Math.round(canvas.clientHeight * scale)),
    );
    showStatus();
  }).observe(canvas);

  watchPointer(canvas, (x, y) => {
    frame.mouseX = x;
    frame.mouseY = y;
  });

  watchFileDrops(canvas, (file, position) => {
    void loadInto(position.x < 0.5 ? 'a' : 'b', loadMediaFromFile(file));
  });

  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const next = frame.progress + event.deltaY * PROGRESS_PER_WHEEL_PIXEL;
      frame.progress = Math.min(1, Math.max(0, next));
      showStatus();
    },
    { passive: false },
  );

  window.addEventListener('keydown', (event) => {
    if (event.key.toLowerCase() !== 'c' || event.repeat) {
      return;
    }
    const pending =
      inputs.a?.kind === 'webcam' ? loadImageFromUrl(SAMPLE_A.url, SAMPLE_A.label) : loadWebcam();
    void loadInto('a', pending);
  });

  startRenderLoop((seconds) => {
    frame.time = seconds;
    renderer.render(frame);
  });
}

start();
