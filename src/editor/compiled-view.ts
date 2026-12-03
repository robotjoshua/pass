import type { Extension } from '@codemirror/state';
import { EditorState } from '@codemirror/state';
import { Decoration, EditorView, lineNumbers } from '@codemirror/view';
import { glslAppearance } from './editor-theme';

export interface CompiledView {
  readonly element: HTMLElement;
  /**
   * Show the text that was sent to the GPU. The first `injectedLines` lines
   * are shaded to show they were added by PASS.
   */
  setCompiled(compiled: string, injectedLines: number): void;
}

const injectedLine = Decoration.line({ class: 'cm-injected-line' });

/** Shade the first `count` lines of the document. */
function shadeInjectedLines(count: number): Extension {
  return EditorView.decorations.compute([], (state) => {
    const lines = Math.min(count, state.doc.lines);
    return Decoration.set(
      Array.from({ length: lines }, (_, index) =>
        injectedLine.range(state.doc.line(index + 1).from),
      ),
    );
  });
}

/**
 * A read-only view of exactly what PASS sends to the GPU: the prelude followed
 * by the author's source, with nothing else added or changed.
 */
export function createCompiledView(): CompiledView {
  const element = document.createElement('div');
  element.className = 'code-editor';
  const view = new EditorView({ parent: element });

  return {
    element,
    setCompiled: (compiled, injectedLines) => {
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
            shadeInjectedLines(injectedLines),
          ],
        }),
      );
    },
  };
}
