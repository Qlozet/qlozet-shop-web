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
//
//  The picture also travels: it grows from the card into the product page's
//  main picture, and on Back it shrinks into its card again. The page marks
//  that picture with data-hero; the shell calls landPicture() after each
//  page change.
// ═══════════════════════════════════════════════════════════════

const PRODUCT_PATH = /^\/(?:p|products)\/([^/]+)$/;
const STORE_PATH = /^\/(?:s|vendor)\/([^/]+)$/;

let last: { path: string; image: string } | null = null;

/** Where a picture sits on screen, and how round its corners are. */
type Box = { top: number; left: number; width: number; height: number; radius: string };

/** A picture on its way: to a product page, or back into its card. */
let trip: { kind: 'open' | 'back'; path: string; image: string; from: Box } | null = null;
let here = '';

function boxOf(el: Element): Box {
  const r = el.getBoundingClientRect();
  return { top: r.top, left: r.left, width: r.width, height: r.height, radius: getComputedStyle(el).borderRadius };
}

const shown = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};

const onScreen = (b: Box) =>
  b.top < window.innerHeight && b.top + b.height > 0 && b.width > 0;

const stillMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The part of a card that shows its picture (the picture may be zoomed inside it). */
function pictureFrame(img: HTMLImageElement, link: Element): Element {
  const frame = img.closest('.overflow-hidden');
  return frame && link.contains(frame) ? frame : img;
}

const EASE = 'cubic-bezier(0.2, 0, 0, 1)';

/**
 * Moves a copy of the picture from one box to another, above the page, then
 * fades it out over the real one. `hide` stays invisible until it lands.
 */
function fly(image: string, from: Box, to: Box, hide: (on: boolean) => void, ms: number) {
  const ghost = document.createElement('div');
  ghost.setAttribute('aria-hidden', 'true');
  Object.assign(ghost.style, {
    position: 'fixed',
    zIndex: '45',
    pointerEvents: 'none',
    background: `#F5F5F5 url("${image}") center / cover no-repeat`,
    top: '0',
    left: '0',
    width: `${from.width}px`,
    height: `${from.height}px`,
    borderRadius: from.radius,
  });
  const at = (b: Box) => ({
    transform: `translate(${b.left}px, ${b.top}px)`,
    width: `${b.width}px`,
    height: `${b.height}px`,
    borderRadius: b.radius,
  });
  document.body.appendChild(ghost);
  hide(true);
  const move = ghost.animate([at(from), at(to)], { duration: ms, easing: EASE, fill: 'forwards' });
  const done = () => {
    hide(false);
    ghost
      .animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, fill: 'forwards' })
      .finished.catch(() => {})
      .finally(() => ghost.remove());
  };
  move.finished.then(done, done);
}

function hideHeroes(on: boolean) {
  document.body.classList.toggle('hero-landing', on);
}

/** Fade the new page in behind the picture, so the picture leads. */
function fadeInPage() {
  const page = [...document.querySelectorAll('[data-page]')].find(shown);
  page?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, delay: 60, easing: 'ease-out', fill: 'backwards' });
}

/** Back from a product page: remember where its picture was, to shrink it home. */
function onBack() {
  if (!PRODUCT_PATH.test(here) || stillMotion()) return;
  const hero = [...document.querySelectorAll('[data-hero]')].find(shown);
  const img = hero?.querySelector('img');
  if (!hero || !img?.complete || !img.currentSrc) return;
  const from = boxOf(hero);
  if (onScreen(from)) trip = { kind: 'back', path: here, image: img.currentSrc, from };
}

/**
 * Called by the shell once a page is on screen (and scrolled into place).
 * Finishes the trip a pressed card or Back started, if it was to this page.
 */
export function landPicture(pathname: string): void {
  here = pathname;
  const t = trip;
  trip = null;
  if (!t) return;
  requestAnimationFrame(() => {
    if (t.kind === 'open') {
      if (t.path !== pathname) return;
      const hero = [...document.querySelectorAll('[data-hero]')].find(shown);
      if (!hero) return;
      fadeInPage();
      fly(t.image, t.from, boxOf(hero), hideHeroes, 440);
      return;
    }
    // Back: into the card that opened it, if that card is in view.
    const link = [...document.querySelectorAll(`a[href="${CSS.escape(t.path)}"]`)].find(shown);
    const img = link?.querySelector('img');
    if (!link || !img) return;
    const frame = pictureFrame(img, link) as HTMLElement;
    const to = boxOf(frame);
    if (!onScreen(to)) return;
    fly(t.image, t.from, to, (on) => { frame.style.visibility = on ? 'hidden' : ''; }, 380);
  });
}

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
  trip =
    image && !stillMotion()
      ? { kind: 'open', path: link.pathname, image: image.currentSrc, from: boxOf(pictureFrame(image, link)) }
      : null;

  if (!new URLSearchParams(link.search).has('preview')) {
    startLoading(`/products/${decodeURIComponent(key)}`);
  }
}

/** Start listening. mousedown, because a touch that scrolls never sends one. */
export function watchCardPresses(): () => void {
  document.addEventListener('mousedown', onPress, true);
  window.addEventListener('popstate', onBack);
  return () => {
    document.removeEventListener('mousedown', onPress, true);
    window.removeEventListener('popstate', onBack);
  };
}
