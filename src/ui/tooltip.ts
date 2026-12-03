import { el } from './dom';

/** How long the pointer must rest on a control before its tooltip appears. */
const SHOW_DELAY_MS = 400;

/** Space between a control and its tooltip, and between a tooltip and the window edge. */
const GAP = 8;

/**
 * Show a tooltip for any element that has a `data-tooltip` attribute, with an
 * optional `data-shortcut`. One tooltip element is shared by the whole app.
 */
export function installTooltips(): void {
  const text = el('span');
  const shortcut = el('span', { class: 'tooltip__shortcut' });
  const tooltip = el('div', { class: 'tooltip', attrs: { role: 'tooltip' } }, [text, shortcut]);
  document.body.append(tooltip);

  let timer = 0;
  let current: HTMLElement | null = null;

  const hide = (): void => {
    window.clearTimeout(timer);
    current = null;
    tooltip.classList.remove('is-visible');
  };

  const show = (target: HTMLElement): void => {
    text.textContent = target.dataset.tooltip ?? '';
    shortcut.textContent = target.dataset.shortcut ?? '';
    shortcut.hidden = target.dataset.shortcut === undefined;

    // Centre the tooltip under the control, flipping above it or sliding
    // sideways when it would leave the window.
    const anchor = target.getBoundingClientRect();
    const width = tooltip.offsetWidth;
    const height = tooltip.offsetHeight;
    const centred = anchor.left + anchor.width / 2 - width / 2;
    const left = Math.min(Math.max(GAP, centred), window.innerWidth - width - GAP);
    const below = anchor.bottom + GAP;
    const top = below + height > window.innerHeight ? anchor.top - GAP - height : below;

    tooltip.style.left = `${Math.round(left)}px`;
    tooltip.style.top = `${Math.round(top)}px`;
    tooltip.classList.add('is-visible');
  };

  const schedule = (target: HTMLElement | null): void => {
    if (target === current) {
      return;
    }
    hide();
    if (!target) {
      return;
    }
    current = target;
    timer = window.setTimeout(() => {
      show(target);
    }, SHOW_DELAY_MS);
  };

  const findTarget = (event: Event): HTMLElement | null =>
    event.target instanceof Element ? event.target.closest<HTMLElement>('[data-tooltip]') : null;

  document.addEventListener('pointerover', (event) => {
    schedule(findTarget(event));
  });
  document.addEventListener('focusin', (event) => {
    // Only keyboard focus shows a tooltip; a click focuses too, but the user
    // has already found the control.
    const target = findTarget(event);
    schedule(target?.matches(':focus-visible') === true ? target : null);
  });
  document.addEventListener('focusout', hide);
  document.addEventListener('pointerdown', hide);
  document.addEventListener('keydown', hide);
}
