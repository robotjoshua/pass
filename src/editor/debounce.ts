/**
 * Wrap a function so it runs only after calls have stopped for `delayMs`.
 * Typing fires a change on every keystroke; this waits for a pause instead.
 */
export function debounce<Arguments extends unknown[]>(
  callback: (...args: Arguments) => void,
  delayMs: number,
): (...args: Arguments) => void {
  let timer = 0;
  return (...args) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      callback(...args);
    }, delayMs);
  };
}
