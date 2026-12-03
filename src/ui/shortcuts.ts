export interface Shortcut {
  /** The `KeyboardEvent.key` value that triggers it, such as `[` or `?`. */
  readonly key: string;
  /** What it does, as shown in the shortcut sheet. */
  readonly description: string;
  /** Heading it is listed under in the shortcut sheet. */
  readonly group: string;
  readonly run: () => void;
}

/**
 * Listen for single-key shortcuts. They are ignored while the user is typing
 * in a field or a dialog is open, so they never steal ordinary keystrokes.
 */
export function installShortcuts(shortcuts: readonly Shortcut[]): void {
  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) {
      return;
    }
    if (isTyping(event.target) || document.querySelector('dialog[open]')) {
      return;
    }
    const shortcut = shortcuts.find((candidate) => candidate.key === event.key);
    if (shortcut) {
      event.preventDefault();
      shortcut.run();
    }
  });
}

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.closest('input, textarea, select') !== null)
  );
}
