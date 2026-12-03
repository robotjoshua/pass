/**
 * Report the pointer position over an element in shader coordinates: 0–1 on
 * both axes with the origin at the bottom left, matching `vUv`. Returns a
 * function that removes the listener again.
 */
export function watchPointer(
  target: HTMLElement,
  onMove: (x: number, y: number) => void,
): () => void {
  const controller = new AbortController();

  target.addEventListener(
    'pointermove',
    (event) => {
      const bounds = target.getBoundingClientRect();
      const x = (event.clientX - bounds.left) / bounds.width;
      // The DOM measures y downward from the top; shaders measure it upward.
      const y = 1 - (event.clientY - bounds.top) / bounds.height;
      onMove(clamp01(x), clamp01(y));
    },
    { signal: controller.signal },
  );

  return () => {
    controller.abort();
  };
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
