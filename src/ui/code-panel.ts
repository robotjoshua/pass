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
  /** The shader that draws each particle, exactly as PASS sends it to the GPU. */
  readonly pointSource: string;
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
  /**
   * Replace the code of the layer being shown, as one edit the author can
   * undo. It reaches the stack through `onChange`, as typing does.
   */
  replaceSource(source: string): void;
  /** Drop what is remembered about a layer that has been deleted. */
  forgetLayer(id: string): void;
  /** Show the exact text sent to the GPU, and which of its lines PASS added. */
  setCompiled(compiled: string, addedLines: readonly number[]): void;
  /** Show compile errors, or clear them with an empty list. */
  setErrors(errors: readonly ShaderError[]): void;
  /** Move the editor between the Code tab and the preview. */
  readonly toggleOverlay: () => void;
}

type CodeView = 'source' | 'compiled' | 'blend' | 'point';

/**
 * The Code tab: the selected layer's editable source, the read-only Compiled
 * view, PASS's own blend and point shaders, and the list of compile errors.
 * In overlay mode the editor and its errors sit over the preview instead.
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

  /** A read-only pane for one of PASS's own shaders, with a line on when it runs. */
  const internalPane = (source: string, note: string): HTMLElement => {
    const shader = createCompiledView();
    // Nothing in it is the author's, so no line is singled out as added.
    shader.setCompiled(source, []);
    return el('div', { class: 'code__workspace' }, [
      el('p', { class: 'code__note', text: note }),
      shader.element,
    ]);
  };
  const blendPane = internalPane(
    options.blendSource,
    'PASS runs this after an effect when the layer has an opacity below 100% or a blend mode other than Normal.',
  );
  const pointPane = internalPane(
    options.pointSource,
    'PASS runs this for every particle. A particle effect is a vertex shader that places the points.',
  );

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
            { id: 'point', label: 'Point' },
          ],
          value: view,
          onChange: (next) => {
            view = next;
            arrange();
          },
        }).element,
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
    } else if (view === 'point') {
      body.replaceChildren(pointPane);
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
    replaceSource: (source) => {
      editor.replaceDocument(source);
    },
    forgetLayer: (id) => {
      editor.close(id);
    },
    setCompiled: (text, addedLines) => {
      compiled.setCompiled(text, addedLines);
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
