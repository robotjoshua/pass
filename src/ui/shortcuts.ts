export interface Shortcut {
  /** The `KeyboardEvent.key` value that triggers it, such as `[` or `?`. */
  readonly key: string;
  /**
   * Whether Ctrl (Cmd on a Mac) must be held. Shortcuts with a modifier also
   * work while typing in the editor; plain keys do not.
   */
  readonly modifier?: boolean;
  /** What it does, as shown in the shortcut sheet. */
  readonly description: string;
  /** Heading it is listed under in the shortcut sheet. */
  readonly group: string;
  readonly run: () => void;
}

/** The name of the platform's main modifier key. */
export function formatModifier(): string {
  return /Mac|iPhone|iPad/.test(navigator.userAgent) ? 'Cmd' : 'Ctrl';
}

/** The keys of a shortcut in the order they are pressed, for display. */
export function shortcutKeys(shortcut: Shortcut): string[] {
  return shortcut.modifier === true ? [formatModifier(), shortcut.key] : [shortcut.key];
}

/**
 * Listen for keyboard shortcuts. Plain keys are ignored while the user is
 * typing, so they never steal ordinary keystrokes, and nothing fires while a
 * dialog is open.
 */
export function installShortcuts(shortcuts: readonly Shortcut[]): void {
  window.addEventListener('keydown', (event) => {
    if (event.altKey || event.repeat || document.querySelector('dialog[open]')) {
      return;
    }
    const modifier = event.ctrlKey || event.metaKey;
    const shortcut = shortcuts.find(
      (candidate) => candidate.key === event.key && (candidate.modifier === true) === modifier,
    );
    if (!shortcut || (!modifier && isTyping(event.target))) {
      return;
    }
    event.preventDefault();
    shortcut.run();
  });
}

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.closest('input, textarea, select') !== null)
  );
}
