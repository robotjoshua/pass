import type { Extension } from '@codemirror/state';
import { EditorState } from '@codemirror/state';
import { Decoration, EditorView, lineNumbers } from '@codemirror/view';
import { glslAppearance } from './editor-theme';

export interface CompiledView {
  readonly element: HTMLElement;
  /**
   * Show the text that was sent to the GPU. `addedLines`, counted from 1, are
   * shaded to show they were added by PASS.
   */
  setCompiled(compiled: string, addedLines: readonly number[]): void;
}

const injectedLine = Decoration.line({ class: 'cm-injected-line' });

/** Shade the given lines of the document. */
function shadeInjectedLines(lines: readonly number[]): Extension {
  return EditorView.decorations.compute([], (state) =>
    Decoration.set(
      lines
        .filter((line) => line >= 1 && line <= state.doc.lines)
        .map((line) => injectedLine.range(state.doc.line(line).from)),
      true,
    ),
  );
}

/**
 * A read-only view of exactly what PASS sends to the GPU: the prelude, the
 * author's source and any included helpers, with nothing else added or changed.
 */
export function createCompiledView(): CompiledView {
  const element = document.createElement('div');
  element.className = 'code-editor';
  const view = new EditorView({ parent: element });

  return {
    element,
    setCompiled: (compiled, addedLines) => {
      view.setState(
        EditorState.create({
          doc: compiled,
          extensions: [
            lineNumbers(),
            EditorView.lineWrapping,
            EditorState.readOnly.of(true),
            EditorView.editable.of(false),
            glslAppearance(),
            EditorView.contentAttributes.of({ 'aria-label': 'Compiled shader' }),
            shadeInjectedLines(addedLines),
          ],
        }),
      );
    },
  };
}
