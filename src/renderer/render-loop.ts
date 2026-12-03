/**
 * Call `onFrame` once per display refresh with the time in seconds since the
 * loop started. Returns a function that stops the loop.
 */
export function startRenderLoop(onFrame: (seconds: number) => void): () => void {
  let handle = 0;
  let startedAt: number | null = null;

  const tick = (now: number): void => {
    startedAt ??= now;
    onFrame((now - startedAt) / 1000);
    handle = requestAnimationFrame(tick);
  };
  handle = requestAnimationFrame(tick);

  return () => {
    cancelAnimationFrame(handle);
  };
}
