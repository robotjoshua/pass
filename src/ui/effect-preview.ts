import type { Effect } from '../shaders/effects';
import { parseShaderHeader } from '../shaders/shader-header';
import { el } from './dom';

/** How long the pointer must rest on a row before its preview appears, as for a tooltip. */
const SHOW_DELAY_MS = 400;

/** Space between a row and its preview, and between a preview and the window edge. */
const GAP = 8;

export interface EffectPreview {
  /** Show the preview of an effect while the pointer rests on a row or the keyboard is on it. */
  attach(row: HTMLElement, effect: Effect): void;
}

/**
 * A card that shows what an effect looks like before it is added: its still
 * from the docs, its name, what it does and the looks it ships with. One
 * card is shared by every row. It takes no clicks and never holds the
 * pointer, so the row beneath stays the thing in use.
 */
export function createEffectPreview(): EffectPreview {
  const picture = el('img', {
    class: 'effect-preview__picture',
    // The name beside it says what the picture is of.
    attrs: { alt: '', decoding: 'async' },
  });
  const name = el('div', { class: 'effect-preview__name' });
  const what = el('p', { class: 'effect-preview__what' });
  const presets = el('p', { class: 'effect-preview__presets' });
  const card = el('div', { class: 'effect-preview', attrs: { role: 'tooltip' } }, [
    picture,
    name,
    what,
    presets,
  ]);
  document.body.append(card);

  let timer = 0;

  const hide = (): void => {
    window.clearTimeout(timer);
    card.classList.remove('is-visible');
  };

  const show = (row: HTMLElement, effect: Effect): void => {
    picture.hidden = effect.picture === null;
    if (effect.picture !== null) {
      picture.src = effect.picture;
    }
    name.textContent = effect.name;
    what.textContent = parseShaderHeader(effect.source).what;
    presets.textContent = effect.presets.map((preset) => preset.name).join(' · ');
    presets.hidden = effect.presets.length === 0;

    // Sit beside the row, on whichever side has room, level with its middle
    // and kept inside the window.
    const anchor = row.getBoundingClientRect();
    const width = card.offsetWidth;
    const height = card.offsetHeight;
    const right = anchor.right + GAP;
    const left = right + width + GAP > window.innerWidth ? anchor.left - GAP - width : right;
    const centred = anchor.top + anchor.height / 2 - height / 2;
    const top = Math.min(Math.max(GAP, centred), window.innerHeight - height - GAP);

    card.style.left = `${Math.round(left)}px`;
    card.style.top = `${Math.round(top)}px`;
    card.classList.add('is-visible');
  };

  const schedule = (row: HTMLElement, effect: Effect): void => {
    hide();
    timer = window.setTimeout(() => {
      show(row, effect);
    }, SHOW_DELAY_MS);
  };

  // A list that scrolls under a still pointer moves the row away from its
  // card, and a key or a press means the row has been found.
  document.addEventListener('scroll', hide, { capture: true, passive: true });
  document.addEventListener('pointerdown', hide);
  document.addEventListener('keydown', hide);

  return {
    attach: (row, effect) => {
      row.addEventListener('pointerenter', () => {
        schedule(row, effect);
      });
      row.addEventListener('pointerleave', hide);
      row.addEventListener('focus', () => {
        // Only keyboard focus shows the preview; a click focuses too, but
        // by then the effect is already in the stack.
        if (row.matches(':focus-visible')) {
          schedule(row, effect);
        }
      });
      row.addEventListener('blur', hide);
    },
  };
}
