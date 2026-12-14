'use client';

import { api } from '@/lib/api';

// ═══════════════════════════════════════════════════════════════
//  PEEK
//  When a product card is pressed, the picture it was showing is already in
//  the browser. Keep hold of it and start fetching the product at once, so
//  the product page opens on that picture instead of a grey box. A store
//  gets the same head start on its data.
//
//  Works for any link to a product or a store: the shell listens once for
//  the whole app, cards need nothing extra.
// ═══════════════════════════════════════════════════════════════

const PRODUCT_PATH = /^\/(?:p|products)\/([^/]+)$/;
const STORE_PATH = /^\/(?:s|vendor)\/([^/]+)$/;

let last: { path: string; image: string } | null = null;

/** The picture of the product just pressed, if `path` is where it leads. */
export function peekImage(path: string): string | null {
  return last?.path === path ? last.image : null;
}

function onPress(e: MouseEvent) {
  if (e.button !== 0 || !(e.target instanceof Element)) return;
  // The heart on a card sits inside its link but doesn't open the product.
  if (e.target.closest('button')) return;
  const link = e.target.closest('a');
  if (!link || link.origin !== window.location.origin) return;

  // The page's own hook asks for exactly the same a moment later and shares
  // this answer (see the deduplication in api.ts).
  const startLoading = (url: string) => void api.get(url).catch(() => {});

  const store = STORE_PATH.exec(link.pathname)?.[1];
  if (store) startLoading(`/business/public/${decodeURIComponent(store).toLowerCase()}`);

  const key = PRODUCT_PATH.exec(link.pathname)?.[1];
  if (!key) return;

  // Slideshow cards stack their pictures; take the one being shown.
  const image = [...link.querySelectorAll('img')].find(
    (img) =>
      img.complete &&
      img.naturalWidth > 0 &&
      (img.checkVisibility?.({ opacityProperty: true }) ?? true),
  );
  last = image ? { path: link.pathname, image: image.currentSrc } : null;

  if (!new URLSearchParams(link.search).has('preview')) {
    startLoading(`/products/${decodeURIComponent(key)}`);
  }
}

/** Start listening. mousedown, because a touch that scrolls never sends one. */
export function watchCardPresses(): () => void {
  document.addEventListener('mousedown', onPress, true);
  return () => document.removeEventListener('mousedown', onPress, true);
}
