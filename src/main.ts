import './styles/base.css';

/**
 * Application entry point.
 *
 * Stage 1 only proves the toolchain: it opens a WebGL2 context on the preview
 * canvas, clears it to the app background, and reports which GPU is in use.
 * The renderer in `src/renderer/` takes over from here.
 */

/** Near-black app background (#0B0B0C) as normalised RGB. */
const BACKGROUND: readonly [number, number, number] = [11 / 255, 11 / 255, 12 / 255];

function requireElement<T extends Element>(selector: string, type: new () => T): T {
  const element = document.querySelector(selector);
  if (!(element instanceof type)) {
    throw new Error(`Missing required element: ${selector}`);
  }
  return element;
}

/** Match the canvas backing store to its CSS size at the device pixel ratio. */
function resizeToDisplaySize(canvas: HTMLCanvasElement): void {
  const scale = window.devicePixelRatio;
  canvas.width = Math.max(1, Math.round(canvas.clientWidth * scale));
  canvas.height = Math.max(1, Math.round(canvas.clientHeight * scale));
}

function describeRenderer(gl: WebGL2RenderingContext): string {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer: unknown = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  return typeof renderer === 'string' ? renderer : 'Unknown renderer';
}

function start(): void {
  const canvas = requireElement('#preview', HTMLCanvasElement);
  const status = requireElement('#status', HTMLParagraphElement);

  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false });
  if (!gl) {
    status.textContent = 'WebGL2 is not available in this browser.';
    return;
  }

  const draw = (): void => {
    resizeToDisplaySize(canvas);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(...BACKGROUND, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    status.textContent = `WebGL2 ready · ${canvas.width} × ${canvas.height} · ${describeRenderer(gl)}`;
  };

  new ResizeObserver(draw).observe(canvas);
}

start();
