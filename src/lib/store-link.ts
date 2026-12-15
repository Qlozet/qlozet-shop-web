/**
 * Links to a store's page. The address to share is /s/<slug>; a store the
 * backend hasn't given one yet falls back to /vendor/<id>, which forwards to
 * /s/ once the store has an address.
 */

export function storePath(slug: string): string {
  return `/s/${encodeURIComponent(slug)}`;
}

type Linkable = {
  slug?: string | null;
  _id?: string;
  id?: string;
  theme_color?: string | null;
  business_logo_url?: string | null;
};

/**
 * How each store linked to on screen looks: its colour and logo, noted as its
 * link is drawn. Opening a store fills the screen with its colour at once
 * and moves its logo into place (lib/peek.ts), before its page has loaded.
 */
const looks = new Map<string, { color?: string; logo?: string }>();

/** The colour and logo of a store some link on screen leads to. */
export function storeLook(path: string): { color?: string; logo?: string } | undefined {
  return looks.get(path);
}

export function storeHref(store: Linkable | null | undefined, fallbackId?: string): string {
  const id = store?._id ?? store?.id ?? fallbackId ?? '';
  const href = store?.slug ? storePath(store.slug) : `/vendor/${id}`;
  if (typeof window !== 'undefined' && (store?.theme_color || store?.business_logo_url)) {
    if (looks.size > 300) looks.clear();
    looks.set(href, { color: store.theme_color ?? undefined, logo: store.business_logo_url ?? undefined });
  }
  return href;
}

/** Whether a stored link points at a store page (either form). */
export function isStoreHref(href: string): boolean {
  return href.startsWith('/s/') || href.startsWith('/vendor/');
}
