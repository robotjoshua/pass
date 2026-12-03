import type { Extension, Text } from '@codemirror/state';
import { RangeSet, StateEffect, StateField } from '@codemirror/state';
import type { DecorationSet } from '@codemirror/view';
import { Decoration, EditorView, GutterMarker, gutter } from '@codemirror/view';
import type { ShaderError } from './shader-errors';

/** Replaces the set of errors shown in an editor. */
const setErrors = StateEffect.define<readonly ShaderError[]>();

/** The dot drawn in the gutter beside a line that has an error. */
class ErrorMarker extends GutterMarker {
  constructor(private readonly message: string) {
    super();
  }

  override eq(other: ErrorMarker): boolean {
    return other.message === this.message;
  }

  override toDOM(): HTMLElement {
    const dot = document.createElement('span');
    dot.className = 'cm-error-marker';
    dot.title = this.message;
    return dot;
  }
}

interface ErrorState {
  /** Highlights the full width of each line that has an error. */
  readonly lines: DecorationSet;
  /** The gutter dots, one per line that has an error. */
  readonly markers: RangeSet<GutterMarker>;
}

const NO_ERRORS: ErrorState = { lines: Decoration.none, markers: RangeSet.of<GutterMarker>([]) };

const errorLine = Decoration.line({ class: 'cm-error-line' });

function buildErrorState(doc: Text, errors: readonly ShaderError[]): ErrorState {
  // Several errors can land on one line; they share a single marker.
  const messagesByLine = new Map<number, string[]>();
  for (const { line, message } of errors) {
    if (line === null || line < 1 || line > doc.lines) {
      continue;
    }
    const messages = messagesByLine.get(line) ?? [];
    messages.push(message);
    messagesByLine.set(line, messages);
  }
  if (messagesByLine.size === 0) {
    return NO_ERRORS;
  }

  const positions = [...messagesByLine].map(
    ([line, messages]) => [doc.line(line).from, messages.join('\n')] as const,
  );
  return {
    lines: Decoration.set(
      positions.map(([from]) => errorLine.range(from)),
      true,
    ),
    markers: RangeSet.of(
      positions.map(([from, message]) => new ErrorMarker(message).range(from)),
      true,
    ),
  };
}

const errorField = StateField.define<ErrorState>({
  create: () => NO_ERRORS,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setErrors)) {
        return buildErrorState(transaction.state.doc, effect.value);
      }
    }
    // While the user keeps typing, markers follow their lines until the next
    // compile replaces them.
    return transaction.docChanged
      ? {
          lines: value.lines.map(transaction.changes),
          markers: value.markers.map(transaction.changes),
        }
      : value;
  },
  provide: (field) => [
    EditorView.decorations.from(field, (value) => value.lines),
    gutter({
      class: 'cm-error-gutter',
      markers: (view) => view.state.field(field).markers,
    }),
  ],
});

/** Editor extension that can mark lines with compile errors. */
export function errorMarkers(): Extension {
  return errorField;
}

/** Show these errors in the editor, replacing any shown before. */
export function showErrors(view: EditorView, errors: readonly ShaderError[]): void {
  view.dispatch({ effects: setErrors.of(errors) });
}
