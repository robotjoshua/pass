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
  /** The blend pass's shader, exactly as PASS sends it to the GPU. */
  readonly blendSource: string;
  /** Whether the editor starts over the preview. */
  readonly overlay: boolean;
  /** The source of the layer being shown was edited. */
  readonly onChange: (source: string) => void;
  readonly onOverlayChange: (overlay: boolean) => void;
}

export interface CodePanel {
  /**
   * Show a layer's code, or pass null when the stack is empty. Each layer
   * keeps its own cursor and undo history while another is shown.
   */
  showLayer(layer: { readonly id: string; readonly source: string } | null): void;
  /** Drop what is remembered about a layer that has been deleted. */
  forgetLayer(id: string): void;
  /** Show the exact text sent to the GPU; the first lines are PASS's prelude. */
  setCompiled(compiled: string, injectedLines: number): void;
  /** Show compile errors, or clear them with an empty list. */
  setErrors(errors: readonly ShaderError[]): void;
  /** Move the editor between the Code tab and the preview. */
  readonly toggleOverlay: () => void;
}

type CodeView = 'source' | 'compiled' | 'blend';

/**
 * The Code tab: the selected layer's editable source, the read-only Compiled
 * view, the blend pass, and the list of compile errors. In overlay mode the
 * editor and its errors sit over the preview instead.
 */
export function createCodePanel(options: CodePanelOptions): CodePanel {
  let overlay = options.overlay;
  let view: CodeView = 'source';
  let hasLayer = false;

  // The editor and its error list travel together between the tab and the
  // preview, so errors are always next to the code they refer to.
  const editor = createSourceEditor(options.onChange);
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

  // The blend pass is PASS's own shader from first line to last, so every
  // line is shaded as added by PASS.
  const blend = createCompiledView();
  blend.setCompiled(options.blendSource, options.blendSource.split('\n').length);
  const blendPane = el('div', { class: 'code__workspace' }, [
    el('p', {
      class: 'code__note',
      text: 'This pass lays a layer over the picture beneath it. It runs after the effect when opacity is below 100% or the blend mode is not Normal.',
    }),
    blend.element,
  ]);

  const emptyNote = emptyState('Add an effect to the stack.');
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
            { id: 'blend', label: 'Blend' },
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

  /** Put each piece where the current view, layer and overlay state say it belongs. */
  function arrange(): void {
    const floating = overlay && hasLayer;
    overlayHost.hidden = !floating;
    overlayButton.setAttribute('aria-pressed', String(overlay));
    if (floating) {
      overlayHost.replaceChildren(workspace);
    }

    if (view === 'blend') {
      body.replaceChildren(blendPane);
    } else if (!hasLayer) {
      body.replaceChildren(emptyNote);
    } else if (view === 'compiled') {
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
    showLayer: (layer) => {
      if (layer) {
        editor.open(layer.id, layer.source);
      }
      if (hasLayer !== (layer !== null)) {
        hasLayer = layer !== null;
        arrange();
      }
    },
    forgetLayer: (id) => {
      editor.close(id);
    },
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
