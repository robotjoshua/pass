export interface Shortcut {
  /** The `KeyboardEvent.key` value that triggers it, such as `[` or `?`. */
  readonly key: string;
  /**
   * Whether Ctrl (Cmd on a Mac) must be held. Shortcuts with a modifier also
   * work while typing in the editor; plain keys do not.
   */
  readonly modifier?: boolean;
  /** Whether Shift must be held, as in Shift+D. Give the key in lower case. */
  readonly shift?: boolean;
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
  const keys: string[] = [];
  if (shortcut.modifier === true) {
    keys.push(formatModifier());
  }
  if (shortcut.shift === true) {
    keys.push('Shift');
  }
  // Letters are shown as they are printed on the key, and the space bar by name.
  keys.push(
    shortcut.key === ' '
      ? 'Space'
      : shortcut.key.length === 1
        ? shortcut.key.toUpperCase()
        : shortcut.key,
  );
  return keys;
}

/**
 * Listen for keyboard shortcuts. Plain keys are ignored while the user is
 * typing, so they never steal ordinary keystrokes, and nothing fires while a
 * dialog is open. A key a control has already used, such as Home on a slider,
 * is left to it.
 */
export function installShortcuts(shortcuts: readonly Shortcut[]): void {
  window.addEventListener('keydown', (event) => {
    if (
      event.defaultPrevented ||
      event.altKey ||
      event.repeat ||
      document.querySelector('dialog[open]')
    ) {
      return;
    }
    const modifier = event.ctrlKey || event.metaKey;
    // Letters match whatever their case, so Caps Lock does not disable them.
    // A key such as `?` already needs Shift to type, so Shift only decides
    // between shortcuts when one of them asks for it.
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const candidates = shortcuts.filter(
      (candidate) => candidate.key === key && (candidate.modifier === true) === modifier,
    );
    const shortcut =
      candidates.find((candidate) => (candidate.shift === true) === event.shiftKey) ??
      candidates.find((candidate) => candidate.shift !== true);
    if (!shortcut || (!modifier && isTyping(event.target))) {
      return;
    }
    // Space also presses the focused button or switch, which must not do two
    // things at once.
    if (
      key === ' ' &&
      event.target instanceof HTMLElement &&
      event.target.closest('button, [role]')
    ) {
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
