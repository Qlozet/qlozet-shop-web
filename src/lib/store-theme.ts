// A store's colours, from its theme colour. One rule for the store page, its
// placeholder and the colour that fills the screen when a store is opened.

export const DEFAULT_STORE_COLOR = '#8D7F72';

function darken(hex: string, amount: number): string {
  const clean = hex.replace('#', '');
  const ch = (i: number) => Math.round(parseInt(clean.substring(i, i + 2), 16) * (1 - amount));
  return `#${[0, 2, 4].map((i) => ch(i).toString(16).padStart(2, '0')).join('')}`;
}

/** A usable #rrggbb from what a store saved, or null. */
export function cleanStoreColor(raw: string | null | undefined): string | null {
  const hex = (raw ?? '').trim().replace('#', '');
  return /^[0-9a-fA-F]{6}$/.test(hex) ? `#${hex}` : null;
}

export function storeColors(theme: string | null | undefined) {
  const color = cleanStoreColor(theme) ?? DEFAULT_STORE_COLOR;
  const clean = color.replace('#', '');
  const r = parseInt(clean.substring(0, 2), 16);
  const g = parseInt(clean.substring(2, 4), 16);
  const b = parseInt(clean.substring(4, 6), 16);
  const isLight = (r * 299 + g * 587 + b * 114) / 1000 > 180;
  return {
    color,
    isLight,
    /** The page itself. */
    darkBg: isLight ? darken(color, 0.05) : darken(color, 0.7),
    /** Boxes on the page (empty pictures, placeholders). */
    midBg: isLight ? darken(color, 0.12) : darken(color, 0.5),
  };
}
