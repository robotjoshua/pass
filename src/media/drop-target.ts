/** Where on the target a file was dropped, as 0–1 from the left and top edges. */
export interface DropPosition {
  readonly x: number;
  readonly y: number;
}

/**
 * Let the user drop one or more files onto an element. Returns a function
 * that removes the listeners again.
 */
export function watchFileDrops(
  target: HTMLElement,
  onDrop: (files: readonly File[], position: DropPosition) => void,
): () => void {
  const controller = new AbortController();
  const { signal } = controller;

  // The browser only delivers a drop if dragover was cancelled first.
  target.addEventListener(
    'dragover',
    (event) => {
      event.preventDefault();
    },
    { signal },
  );

  target.addEventListener(
    'drop',
    (event) => {
      event.preventDefault();
      const files = [...(event.dataTransfer?.files ?? [])];
      if (files.length === 0) {
        return;
      }
      const bounds = target.getBoundingClientRect();
      onDrop(files, {
        x: (event.clientX - bounds.left) / bounds.width,
        y: (event.clientY - bounds.top) / bounds.height,
      });
    },
    { signal },
  );

  return () => {
    controller.abort();
  };
}
