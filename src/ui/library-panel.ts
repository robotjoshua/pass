import { Plus } from 'lucide';
import type { Category, Tier } from '../presets/effect-meta';
import { CATEGORIES, TIERS } from '../presets/effect-meta';
import type { Effect } from '../shaders/effects';
import { el, icon } from './dom';
import { createEffectPreview } from './effect-preview';

export interface LibraryPanelOptions {
  readonly effects: readonly Effect[];
  /** An effect was chosen to be added to the stack. */
  readonly onAdd: (effect: Effect) => void;
}

/** What each tier is called in the key and read out with each row. */
const TIER_LABELS: Readonly<Record<Tier, string>> = {
  essential: 'Essential',
  common: 'Common',
  specialist: 'Specialist',
};

/** A dot in a tier's colour. The colour comes from `data-tier` in the CSS. */
function tierDot(tier: Tier): HTMLElement {
  return el('span', { class: 'tier-dot', attrs: { 'data-tier': tier, 'aria-hidden': 'true' } });
}

/** The effects of one category, in the order the library lists them. */
export interface EffectGroup {
  readonly category: Category;
  readonly effects: readonly Effect[];
}

/**
 * Sort effects the way the library lists them: by category, then essential
 * first, then by name. Categories with no effects are left out. The graph's
 * add menu lists them the same way.
 */
export function groupEffects(effects: readonly Effect[]): EffectGroup[] {
  return CATEGORIES.flatMap((category) => {
    // The effects arrive sorted by name, and the sort is stable, so each
    // tier keeps that order within it.
    const inCategory = effects
      .filter((effect) => effect.category === category)
      .sort((a, b) => TIERS.indexOf(a.tier) - TIERS.indexOf(b.tier));
    return inCategory.length > 0 ? [{ category, effects: inCategory }] : [];
  });
}

/**
 * The effect library: every effect PASS ships with, under its category, the
 * essential ones first. A dot in the gutter of each row shows its tier, and a
 * key at the top says what the dots mean. Resting on a row shows a still of
 * the effect beside it, and clicking the row adds the effect to the stack
 * after the selected layer.
 */
export function createLibraryPanel(container: HTMLElement, options: LibraryPanelOptions): void {
  const key = el(
    'div',
    { class: 'library__key', attrs: { 'aria-hidden': 'true' } },
    TIERS.map((tier) =>
      el('span', { class: 'library__key-item' }, [tierDot(tier), TIER_LABELS[tier]]),
    ),
  );

  const preview = createEffectPreview();

  const groups = groupEffects(options.effects).map(({ category, effects }) => {
    const heading = el('h3', { class: 'label library__category', text: category });
    const rows = effects.map((effect) => {
      const add = icon(Plus, 'small');
      add.classList.add('row__chevron', 'library__add');
      const row = el(
        'button',
        {
          class: 'row library__row',
          attrs: {
            type: 'button',
            'aria-label': `Add ${effect.name}, ${TIER_LABELS[effect.tier].toLowerCase()}`,
          },
        },
        [tierDot(effect.tier), el('span', { class: 'row__name', text: effect.name }), add],
      );
      row.addEventListener('click', () => {
        options.onAdd(effect);
      });
      preview.attach(row, effect);
      return row;
    });
    return el('div', { class: 'library__group' }, [heading, ...rows]);
  });

  container.append(el('div', { class: 'library' }, [key, ...groups]));
}
