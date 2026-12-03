import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { bracketMatching, indentOnInput, indentUnit } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import {
  EditorView,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import { glslAppearance } from './editor-theme';
import { errorMarkers, showErrors } from './error-markers';
import type { ShaderError } from './shader-errors';

export interface SourceEditor {
  /** The editor's root element. Move it freely; call `refresh` afterwards. */
  readonly element: HTMLElement;
  /** Mark the lines that failed to compile. Pass an empty list to clear them. */
  setErrors(errors: readonly ShaderError[]): void;
  /** Put the cursor on a line, scroll it into view and focus the editor. */
  goToLine(line: number): void;
  /** Re-measure after the editor has been moved or resized. */
  refresh(): void;
}

/**
 * The editable shader source. `onChange` fires on every edit; the caller
 * decides how often to compile.
 */
export function createSourceEditor(
  source: string,
  onChange: (source: string) => void,
): SourceEditor {
  const element = document.createElement('div');
  element.className = 'code-editor';

  const view = new EditorView({
    parent: element,
    state: EditorState.create({
      doc: source,
      extensions: [
        errorMarkers(),
        lineNumbers(),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        drawSelection(),
        history(),
        bracketMatching(),
        indentOnInput(),
        indentUnit.of('  '),
        // Shaders in PASS are commented line by line, and those comments are
        // meant to be read, so long lines wrap instead of scrolling sideways.
        EditorView.lineWrapping,
        keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
        glslAppearance(),
        EditorView.contentAttributes.of({ 'aria-label': 'Shader source' }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChange(update.state.doc.toString());
          }
        }),
      ],
    }),
  });

  return {
    element,
    setErrors: (errors) => {
      showErrors(view, errors);
    },
    goToLine: (line) => {
      const { doc } = view.state;
      const position = doc.line(Math.min(doc.lines, Math.max(1, line))).from;
      view.dispatch({ selection: { anchor: position }, scrollIntoView: true });
      view.focus();
    },
    refresh: () => {
      view.requestMeasure();
    },
  };
}
