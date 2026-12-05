import { X } from 'lucide';
import { el, iconButton } from './dom';

/** A dialog with PASS's header: a title and a close button. */
export interface DialogFrame {
  readonly dialog: HTMLDialogElement;
  readonly body: HTMLElement;
}

let nextId = 0;

/**
 * Build a modal dialog with a title and a close button, added to the page
 * and removed again once it closes. A click on the dimmed area around it
 * closes it, as Escape does.
 */
export function createDialogFrame(title: string, wide = false): DialogFrame {
  nextId += 1;
  const id = `dialog-title-${String(nextId)}`;
  const dialog = el('dialog', {
    class: wide ? 'dialog dialog--wide' : 'dialog',
    attrs: { 'aria-labelledby': id },
  });
  const body = el('div', { class: 'dialog__body' });
  dialog.append(
    el('header', { class: 'dialog__header' }, [
      el('h2', { class: 'dialog__title', text: title, attrs: { id } }),
      iconButton({
        icon: X,
        label: 'Close',
        onClick: () => {
          dialog.close();
        },
      }),
    ]),
    body,
  );
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) {
      dialog.close();
    }
  });
  dialog.addEventListener('close', () => {
    dialog.remove();
  });
  document.body.append(dialog);
  return { dialog, body };
}

/** A text button for a dialog: bordered, or filled with the accent for its one main action. */
export function dialogButton(
  label: string,
  kind: 'secondary' | 'primary',
  onClick: () => void,
): HTMLButtonElement {
  const button = el('button', {
    class: kind === 'primary' ? 'button button--primary' : 'button',
    text: label,
    attrs: { type: 'button' },
  });
  button.addEventListener('click', onClick);
  return button;
}

export interface NameRequest {
  readonly title: string;
  /** The word on the button that accepts the name, such as "Save". */
  readonly action: string;
  readonly initial: string;
  /** Why a name cannot be used, or null if it can. */
  readonly problem: (name: string) => string | null;
}

/**
 * Ask for a stack's name. Resolves with the name, or null if the dialog is
 * closed without one. The button stays disabled, and the reason shows under
 * the field, while the name cannot be used.
 */
export function askName(request: NameRequest): Promise<string | null> {
  const { dialog, body } = createDialogFrame(request.title);
  const field = el('input', {
    class: 'text-field text-field--line',
    attrs: { type: 'text', 'aria-label': 'Name', spellcheck: 'false', autocomplete: 'off' },
  });
  field.value = request.initial;
  const problem = el('p', { class: 'dialog__note', attrs: { 'aria-live': 'polite' } });
  let result: string | null = null;
  const accept = (): void => {
    if (request.problem(field.value) === null) {
      result = field.value;
      dialog.close();
    }
  };
  const acceptButton = dialogButton(request.action, 'primary', accept);
  const check = (): void => {
    const reason = request.problem(field.value);
    // An empty field needs no explaining; the disabled button says enough.
    problem.textContent = field.value === '' ? '' : (reason ?? '');
    acceptButton.disabled = reason !== null;
  };
  field.addEventListener('input', check);
  field.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      accept();
    }
  });
  body.append(
    field,
    problem,
    el('div', { class: 'dialog__actions' }, [
      dialogButton('Cancel', 'secondary', () => {
        dialog.close();
      }),
      acceptButton,
    ]),
  );
  check();
  dialog.showModal();
  field.select();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => {
      resolve(result);
    });
  });
}

/** What to do with changes that are not saved. */
export type UnsavedChoice = 'save' | 'discard' | 'cancel';

/**
 * Ask what to do with a stack's unsaved changes before something replaces
 * it. Closing the dialog is the same as Cancel.
 */
export function askUnsaved(name: string, replacing: string): Promise<UnsavedChoice> {
  const { dialog, body } = createDialogFrame('Unsaved changes');
  let choice: UnsavedChoice = 'cancel';
  const choose = (next: UnsavedChoice) => (): void => {
    choice = next;
    dialog.close();
  };
  body.append(
    el('p', { text: `${name} has changes that are not saved. Save them before ${replacing}?` }),
    el('div', { class: 'dialog__actions' }, [
      dialogButton('Don’t save', 'secondary', choose('discard')),
      el('span', { class: 'dialog__spacer' }),
      dialogButton('Cancel', 'secondary', choose('cancel')),
      dialogButton('Save', 'primary', choose('save')),
    ]),
  );
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => {
      resolve(choice);
    });
  });
}
