/**
 * The runtime PASS's own exports carry: `src/export/runtime-*.js`, joined
 * into one module when the package is built (see `player/vite.config.ts`).
 * The types are written out here because an ambient module cannot import
 * them; they match `types.ts`.
 */
declare module 'virtual:pass-runtime' {
  type RuntimeValue = number | boolean | readonly number[];
  type RuntimeInput = 'a' | 'b' | 'depth';
  type RuntimePicture = HTMLImageElement | HTMLVideoElement;

  /** What `createPassPlayer` returns: a stack drawn one frame at a time by its caller. */
  export interface RuntimePlayer {
    /** Draw one frame. `seconds` is the time the effects animate by. */
    render(seconds: number): void;
    /** Set the size of the frame in real pixels. */
    resize(width: number, height: number): void;
    set(key: string, value: RuntimeValue): void;
    setInput(name: RuntimeInput, element: RuntimePicture): void;
    setProgress(value: number): void;
    setShot(index: number, element: RuntimePicture): void;
    play(): void;
    pause(): void;
    seek(seconds: number): void;
    readonly time: number;
    readonly duration: number;
    setAudio(source: HTMLMediaElement | MediaStream | AnalyserNode | null): void;
    dispose(): void;
  }

  /** Play a planned stack on a canvas with plain WebGL2. Throws without WebGL2. */
  export function createPassPlayer(canvas: HTMLCanvasElement, stack: unknown): RuntimePlayer;

  /** Read a control's value from attribute text, or return null if it is not one. */
  export function parseValue(type: string, text: string): RuntimeValue | null;
}
