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
  /**
   * Show a document. Each key has its own text, cursor, undo history and
   * error markers, which are kept while another document is shown. `source`
   * is used the first time a key is opened.
   */
  open(key: string, source: string): void;
  /** Forget a document that will not be shown again. */
  close(key: string): void;
  /** Mark the lines that failed to compile. Pass an empty list to clear them. */
  setErrors(errors: readonly ShaderError[]): void;
  /**
   * Replace the whole of the open document as one edit, which fires
   * `onChange` and can be undone like typing.
   */
  replaceDocument(source: string): void;
  /** Put the cursor on a line, scroll it into view and focus the editor. */
  goToLine(line: number): void;
  /** Re-measure after the editor has been moved or resized. */
  refresh(): void;
}

/**
 * The editable shader source. `onChange` fires on every edit of the document
 * that is open; the caller decides how often to compile.
 */
export function createSourceEditor(onChange: (source: string) => void): SourceEditor {
  const element = document.createElement('div');
  element.className = 'code-editor';

  const createState = (source: string): EditorState =>
    EditorState.create({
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
    });

  const view = new EditorView({ parent: element, state: createState('') });
  /** The documents that are open but not showing, by key. */
  const parked = new Map<string, EditorState>();
  let currentKey: string | null = null;

  return {
    element,
    open: (key, source) => {
      if (key === currentKey) {
        return;
      }
      if (currentKey !== null) {
        parked.set(currentKey, view.state);
      }
      currentKey = key;
      // Swapping the whole state is not an edit, so `onChange` does not fire.
      view.setState(parked.get(key) ?? createState(source));
      parked.delete(key);
    },
    close: (key) => {
      parked.delete(key);
      if (key === currentKey) {
        currentKey = null;
      }
    },
    setErrors: (errors) => {
      showErrors(view, errors);
    },
    replaceDocument: (source) => {
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: source },
        userEvent: 'input.replace',
      });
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
