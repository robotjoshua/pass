import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { shader } from '@codemirror/legacy-modes/mode/clike';
import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { tags } from '@lezer/highlight';

/**
 * The look of every code view in PASS. All values are design tokens, so the
 * editor follows the rest of the interface.
 */
const theme = EditorView.theme(
  {
    '&': {
      height: '100%',
      backgroundColor: 'transparent',
      color: 'var(--color-text-soft)',
      fontSize: 'var(--text-sm)',
    },
    '&.cm-focused': {
      outline: 'none',
    },
    '.cm-scroller': {
      fontFamily: 'var(--font-mono)',
      lineHeight: '1.6',
    },
    '.cm-content': {
      padding: 'var(--space-2) 0',
      caretColor: 'var(--color-text)',
    },
    '.cm-line': {
      padding: '0 var(--space-3) 0 var(--space-1)',
    },
    '.cm-cursor': {
      borderLeftColor: 'var(--color-text)',
    },
    '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground':
      {
        backgroundColor: 'var(--color-selection)',
      },
    '.cm-gutters': {
      backgroundColor: 'transparent',
      border: 'none',
      color: 'var(--color-text-faint)',
    },
    '.cm-lineNumbers .cm-gutterElement': {
      minWidth: 'var(--space-6)',
      padding: '0 var(--space-2) 0 0',
    },
    '.cm-activeLine': {
      backgroundColor: 'var(--color-hover)',
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'transparent',
      color: 'var(--color-text-muted)',
    },
    '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': {
      backgroundColor: 'transparent',
      outline: '1px solid var(--color-text-faint)',
    },

    // Compile errors: a dot in the gutter and a tinted line. No red; the
    // marker's position and the list under the editor carry the meaning.
    '.cm-error-gutter': {
      width: 'var(--space-3)',
    },
    '.cm-error-gutter .cm-gutterElement': {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
    },
    '.cm-error-marker': {
      width: 'calc(var(--space-1) * 1.5)',
      height: 'calc(var(--space-1) * 1.5)',
      borderRadius: '50%',
      backgroundColor: 'var(--color-text)',
    },
    '.cm-error-line': {
      backgroundColor: 'var(--color-active)',
    },

    // Lines PASS added in front of the author's source, in the Compiled view.
    '.cm-injected-line': {
      backgroundColor: 'var(--color-hover)',
    },
  },
  { dark: true },
);

/**
 * Syntax colours. Greys carry almost everything: comments recede, keywords
 * and types stand forward. Numbers alone take the accent, in medium weight,
 * because they are the values an author tunes. The accent is a neutral only
 * a step brighter than the keywords, so the weight is what sets them apart.
 */
const highlighting = HighlightStyle.define([
  { tag: [tags.comment, tags.meta], color: 'var(--color-text-muted)' },
  { tag: [tags.keyword, tags.typeName, tags.atom], color: 'var(--color-text)' },
  {
    tag: tags.number,
    color: 'var(--color-accent)',
    fontWeight: 'var(--weight-medium)',
  },
]);

/** GLSL highlighting and the PASS editor look, shared by every code view. */
export function glslAppearance(): Extension {
  return [StreamLanguage.define(shader), syntaxHighlighting(highlighting), theme];
}
