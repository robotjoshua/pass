import { CircleAlert, PictureInPicture2 } from 'lucide';
import { createCompiledView } from '../editor/compiled-view';
import type { ShaderError } from '../editor/shader-errors';
import { createSourceEditor } from '../editor/source-editor';
import { el, emptyState, icon, iconButton } from './dom';
import { createSegmented } from './segmented';
import { formatModifier } from './shortcuts';

export interface CodePanelOptions {
  /** The Code tab's content area. */
  readonly container: HTMLElement;
  /** The preview stage, where the editor goes in overlay mode. */
  readonly stage: HTMLElement;
  readonly source: string;
  /** Whether the editor starts over the preview. */
  readonly overlay: boolean;
  readonly onChange: (source: string) => void;
  readonly onOverlayChange: (overlay: boolean) => void;
}

export interface CodePanel {
  /** Show the exact text sent to the GPU; the first lines are PASS's prelude. */
  setCompiled(compiled: string, injectedLines: number): void;
  /** Show compile errors, or clear them with an empty list. */
  setErrors(errors: readonly ShaderError[]): void;
  /** Move the editor between the Code tab and the preview. */
  readonly toggleOverlay: () => void;
}

type CodeView = 'source' | 'compiled';

/**
 * The Code tab: the editable source, the read-only Compiled view, and the
 * list of compile errors. In overlay mode the editor and its errors sit over
 * the preview instead.
 */
export function createCodePanel(options: CodePanelOptions): CodePanel {
  let overlay = options.overlay;
  let view: CodeView = 'source';

  // The editor and its error list travel together between the tab and the
  // preview, so errors are always next to the code they refer to.
  const editor = createSourceEditor(options.source, options.onChange);
  const errorList = el('div', { class: 'error-list', attrs: { role: 'status' } });
  errorList.hidden = true;
  const workspace = el('div', { class: 'code__workspace' }, [editor.element, errorList]);

  const compiled = createCompiledView();
  const compiledPane = el('div', { class: 'code__workspace' }, [
    el('p', {
      class: 'code__note',
      text: 'Shaded lines are added by PASS. The rest is your source, unchanged.',
    }),
    compiled.element,
  ]);

  const overlayNote = emptyState('The editor is over the preview.');
  const overlayHost = el('div', { class: 'preview__overlay' });
  options.stage.append(overlayHost);

  const overlayButton = iconButton({
    icon: PictureInPicture2,
    label: 'Toggle overlay mode',
    shortcut: `${formatModifier()}+.`,
    onClick: () => {
      toggleOverlay();
    },
  });

  const body = el('div', { class: 'code__body' });
  options.container.append(
    el('div', { class: 'code' }, [
      el('div', { class: 'code__header' }, [
        createSegmented<CodeView>({
          label: 'Code view',
          items: [
            { id: 'source', label: 'Source' },
            { id: 'compiled', label: 'Compiled' },
          ],
          value: view,
          onChange: (next) => {
            view = next;
            arrange();
          },
        }),
        overlayButton,
      ]),
      body,
    ]),
  );

  /** Put each piece where the current view and overlay state say it belongs. */
  function arrange(): void {
    overlayHost.hidden = !overlay;
    overlayButton.setAttribute('aria-pressed', String(overlay));
    if (overlay) {
      overlayHost.replaceChildren(workspace);
    }
    if (view === 'compiled') {
      body.replaceChildren(compiledPane);
    } else {
      body.replaceChildren(overlay ? overlayNote : workspace);
    }
    editor.refresh();
  }

  function toggleOverlay(): void {
    overlay = !overlay;
    arrange();
    options.onOverlayChange(overlay);
  }

  arrange();

  return {
    setCompiled: (text, injectedLines) => {
      compiled.setCompiled(text, injectedLines);
    },
    setErrors: (errors) => {
      editor.setErrors(errors);
      errorList.hidden = errors.length === 0;
      if (errors.length === 0) {
        errorList.replaceChildren();
        return;
      }

      const count = errors.length === 1 ? '1 error' : `${errors.length} errors`;
      errorList.replaceChildren(
        el('p', { class: 'error-list__summary' }, [
          icon(CircleAlert),
          el('span', { text: `${count}. The last version that compiled is still running.` }),
        ]),
        ...errors.map(({ line, message }) => {
          const row = el('button', { class: 'error', attrs: { type: 'button' } }, [
            el('span', { class: 'error__line', text: line === null ? '' : String(line) }),
            el('span', { class: 'error__message', text: message }),
          ]);
          if (line !== null) {
            row.addEventListener('click', () => {
              editor.goToLine(line);
            });
          }
          return row;
        }),
      );
    },
    toggleOverlay,
  };
}
