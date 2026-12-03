/**
 * Call `onFrame` once per display refresh with the time in seconds since the
 * loop started, and the browser's own time for the frame in milliseconds,
 * which is what frame timing is measured against. Returns a function that
 * stops the loop.
 */
export function startRenderLoop(onFrame: (seconds: number, now: number) => void): () => void {
  let handle = 0;
  let startedAt: number | null = null;

  const tick = (now: number): void => {
    startedAt ??= now;
    onFrame((now - startedAt) / 1000, now);
    handle = requestAnimationFrame(tick);
  };
  handle = requestAnimationFrame(tick);

  return () => {
    cancelAnimationFrame(handle);
  };
}
