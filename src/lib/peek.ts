'use client';

import { api } from '@/lib/api';
import { storeLook } from '@/lib/store-link';
import { storeColors } from '@/lib/store-theme';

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
//  Things also travel between pages:
//  - a product's picture grows from its card into the page's main picture
//    (marked data-hero), and on Back shrinks into its card again;
//  - a store's page opens out of the card that was pressed, in the store's
//    colour, and its logo moves to its place on the cover (marked
//    data-store-logo-spot, "placeholder" until the store has loaded and
//    "real" after). On Back the logo goes home to its card.
//  The shell calls landPicture() after each page change; the store page
//  calls storeLogoReady() once its real cover is on screen.
// ═══════════════════════════════════════════════════════════════

const PRODUCT_PATH = /^\/(?:p|products)\/([^/]+)$/;
const STORE_PATH = /^\/(?:s|vendor)\/([^/]+)$/;

let last: { path: string; image: string } | null = null;

/** Where the pressed card's picture was, so Back can find that same card again. */
let pressedAt: { path: string; box: Box } | null = null;

/** The picture of the product just pressed, if `path` is where it leads. */
export function peekImage(path: string): string | null {
  return last?.path === path ? last.image : null;
}

/** The colour (and logo) of the store just pressed, if `path` is where it leads. */
export function peekStore(path: string): { color: string | null; logo: string | null } | null {
  if (opened?.path !== path || opened.kind !== 'store') return null;
  return { color: opened.color, logo: opened.logo };
}

/** Where something sits on screen, and how it is drawn there. */
type Box = { top: number; left: number; width: number; height: number; radius: string; fill: string };

type Fit = 'cover' | 'contain';

type Trip = {
  kind: 'product' | 'store';
  path: string;
  /** The picture to move: a product photo, or a store's logo. */
  image: string | null;
  /** That picture's box on the card. */
  from: Box | null;
  /** The whole card, for a store page to open out of. */
  card: Box | null;
  color: string | null;
  logo: string | null;
};

/** What was last pressed. Kept after landing: the store placeholder reads it. */
let opened: Trip | null = null;
/** A trip waiting for its page to be on screen. */
let trip: Trip | null = null;
/** On Back: a picture to send home into its card. */
let homeward: { path: string; image: string; from: Box; fit: Fit } | null = null;
let here = '';

const CLEAR = 'rgba(0, 0, 0, 0)';

function boxOf(el: Element): Box {
  const r = el.getBoundingClientRect();
  const css = getComputedStyle(el);
  return {
    top: r.top,
    left: r.left,
    width: r.width,
    height: r.height,
    radius: css.borderRadius,
    fill: css.backgroundColor,
  };
}

const shown = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};

// Rows scroll sideways too, so a card off to the left or right is not on screen.
const onScreen = (b: Box) =>
  b.top < window.innerHeight && b.top + b.height > 0 &&
  b.left < window.innerWidth && b.left + b.width > 0 && b.width > 0;

/** At least this share of the box is in view (a card just peeking in is not a home). */
const inView = (b: Box, share: number) => {
  const w = Math.min(b.left + b.width, window.innerWidth) - Math.max(b.left, 0);
  const h = Math.min(b.top + b.height, window.innerHeight) - Math.max(b.top, 0);
  return w > 0 && h > 0 && w * h >= share * b.width * b.height;
};

const stillMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The box that shows a card's picture (the picture may be zoomed inside it). */
function pictureFrame(img: HTMLImageElement, link: Element): Element {
  const frame = img.closest('.overflow-hidden');
  if (!frame || !link.contains(frame)) return img;
  const a = frame.getBoundingClientRect();
  const b = img.getBoundingClientRect();
  // A clipping box much bigger than the picture is the card itself.
  return a.width * a.height > 2.5 * b.width * b.height ? img : frame;
}

const fileOf = (url: string) => decodeURIComponent(url).split('?')[0].split('/').pop() ?? '';

/** The store's logo inside a link to it, if the link shows one. */
function logoIn(link: Element, logo: string | null | undefined): HTMLImageElement | null {
  if (!logo) return null;
  const name = fileOf(logo);
  return (
    [...link.querySelectorAll('img')].find(
      (img) =>
        img.complete &&
        img.naturalWidth > 0 &&
        shown(img) &&
        decodeURIComponent(img.currentSrc).includes(name),
    ) ?? null
  );
}

const visibleIn = (selector: string) => [...document.querySelectorAll(selector)].find(shown);

// ─── The moving copy ──────────────────────────────────────────

const EASE = 'cubic-bezier(0.2, 0, 0, 1)';

type Ghost = { el: HTMLDivElement; move: Animation | null };

const frameAt = (b: Box) => ({
  transform: `translate(${b.left}px, ${b.top}px)`,
  width: `${b.width}px`,
  height: `${b.height}px`,
  borderRadius: b.radius,
  backgroundColor: b.fill,
});

function place(g: Ghost, b: Box) {
  Object.assign(g.el.style, frameAt(b));
}

function makeGhost(image: string, from: Box, fit: Fit): Ghost {
  const el = document.createElement('div');
  el.setAttribute('aria-hidden', 'true');
  Object.assign(el.style, {
    position: 'fixed',
    zIndex: '45',
    pointerEvents: 'none',
    top: '0',
    left: '0',
    backgroundImage: `url("${image}")`,
    backgroundPosition: 'center',
    backgroundSize: fit,
    backgroundRepeat: 'no-repeat',
  });
  document.body.appendChild(el);
  const g: Ghost = { el, move: null };
  place(g, from);
  return g;
}

/** Moves the copy from wherever it is now to `to`. False if sent elsewhere first. */
function glide(g: Ghost, to: Box, ms: number): Promise<boolean> {
  const now = { ...boxOf(g.el), fill: getComputedStyle(g.el).backgroundColor };
  g.move?.cancel();
  place(g, now);
  const move = g.el.animate([frameAt(now), frameAt(to)], { duration: ms, easing: EASE, fill: 'forwards' });
  g.move = move;
  return move.finished.then(
    () => {
      if (g.move !== move) return false;
      place(g, to);
      return true;
    },
    () => false,
  );
}

/** Fades the copy out over the real thing, now showing under it. */
function vanish(g: Ghost) {
  g.move = null;
  g.el
    .animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' })
    .finished.catch(() => {})
    .finally(() => g.el.remove());
}

/** Moves a copy from one box to another, keeping `hide` invisible until it lands. */
function fly(image: string, from: Box, to: Box, fit: Fit, hide: (on: boolean) => void, ms: number) {
  const g = makeGhost(image, from, fit);
  hide(true);
  void glide(g, to, ms).then(() => {
    hide(false);
    vanish(g);
  });
}

/** Fade the new page in behind a flying picture, so the picture leads. */
function fadeInPage() {
  visibleIn('[data-page]')?.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: 320,
    delay: 60,
    easing: 'ease-out',
    fill: 'backwards',
  });
}

/** Open the new page out of the card that was pressed. */
function openOutOf(card: Box) {
  const page = visibleIn('[data-page]');
  if (!page) return;
  const r = page.getBoundingClientRect();
  const from = [
    Math.max(0, card.top - r.top),
    Math.max(0, r.right - (card.left + card.width)),
    Math.max(0, r.bottom - (card.top + card.height)),
    Math.max(0, card.left - r.left),
  ];
  const radius = card.radius === '0px' ? '16px' : card.radius;
  page.animate(
    [
      { clipPath: `inset(${from.map((n) => `${n}px`).join(' ')} round ${radius})` },
      { clipPath: 'inset(0px 0px 0px 0px round 0px)' },
    ],
    { duration: 460, easing: EASE },
  );
}

// ─── The page being left ──────────────────────────────────────

// The router swaps the old page out the moment the address changes, which
// cut straight to a blank page under the flying picture. Instead a still
// copy of the old page stays on top and dissolves as the new page comes in.
// Under the bars (z-40/50), so they never blink; under the picture (45).
let leaving: {
  el: HTMLDivElement;
  /** The copy's version of the pressed picture, hidden once the real one flies. */
  picture: HTMLElement | null;
  giveUp: ReturnType<typeof setTimeout>;
} | null = null;

function scrollerOf(el: Element): HTMLElement | null {
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

function dropOldPage() {
  if (!leaving) return;
  clearTimeout(leaving.giveUp);
  leaving.el.remove();
  leaving = null;
}

/** Keep a still copy of the page on top, without the picture that is about to fly. */
function holdOldPage(picture: Element | null) {
  dropOldPage();
  const page = visibleIn('[data-page]');
  if (!page) return;
  const scroller = scrollerOf(page);
  const clip = scroller?.getBoundingClientRect() ?? new DOMRect(0, 0, window.innerWidth, window.innerHeight);
  const top = Math.max(clip.top, 0);
  const left = Math.max(clip.left, 0);
  const css = scroller ? getComputedStyle(scroller) : null;
  const fill = css && css.backgroundColor !== CLEAR ? css.backgroundColor : getComputedStyle(document.body).backgroundColor;

  picture?.setAttribute('data-flying', '');
  const copy = page.cloneNode(true) as HTMLElement;
  picture?.removeAttribute('data-flying');
  const flying = copy.querySelector<HTMLElement>('[data-flying]');
  flying?.removeAttribute('data-flying');
  // The pictures are already in the browser: show them at once, no lazy wait.
  for (const img of copy.querySelectorAll('img')) {
    img.loading = 'eager';
    img.decoding = 'sync';
  }
  // Only the real page answers to these.
  for (const el of [copy, ...copy.querySelectorAll('[data-page], [data-hero], [data-store-logo-spot], [id]')]) {
    el.removeAttribute('data-page');
    el.removeAttribute('data-hero');
    el.removeAttribute('data-store-logo-spot');
    el.removeAttribute('id');
  }
  const r = page.getBoundingClientRect();
  Object.assign(copy.style, {
    position: 'absolute',
    margin: '0',
    top: `${r.top - top}px`,
    left: `${r.left - left}px`,
    width: `${r.width}px`,
  });

  const el = document.createElement('div');
  el.setAttribute('aria-hidden', 'true');
  el.setAttribute('data-still', ''); // pictures in here never fade in (picture-fade.ts)
  Object.assign(el.style, {
    position: 'fixed',
    zIndex: '39',
    pointerEvents: 'none',
    overflow: 'hidden',
    top: `${top}px`,
    left: `${left}px`,
    width: `${Math.min(clip.right, window.innerWidth) - left}px`,
    height: `${Math.min(clip.bottom, window.innerHeight) - top}px`,
    borderRadius: css?.borderRadius ?? '0',
    background: fill,
  });
  el.appendChild(copy);
  document.body.appendChild(el);
  // If the new page never comes, don't leave the old one standing.
  const giveUp = setTimeout(dropOldPage, 4000);
  leaving = { el, picture: flying, giveUp };
}

/** The new page is in: let the old one dissolve into it. */
function fadeOldPage() {
  const t = leaving;
  if (!t) return;
  leaving = null;
  clearTimeout(t.giveUp);
  // The real picture is on its way now; don't show it twice.
  if (t.picture) t.picture.style.visibility = 'hidden';
  t.el
    .animate([{ opacity: 1 }, { opacity: 0 }], { duration: 280, easing: 'ease-out', fill: 'forwards' })
    .finished.catch(() => {})
    .finally(() => t.el.remove());
}

// ─── A store's logo, which may have to wait for the store ─────

let logoTrip: { ghost: Ghost; path: string; giveUp: ReturnType<typeof setTimeout> } | null = null;

function setLogoHidden(on: boolean) {
  document.body.classList.toggle('logo-landing', on);
}

function endLogoTrip() {
  const t = logoTrip;
  if (!t) return;
  logoTrip = null;
  clearTimeout(t.giveUp);
  setLogoHidden(false);
  vanish(t.ghost);
}

/** Moves the waiting logo to the cover's real logo, once that is on screen. */
function logoToRealSpot(ms: number) {
  const t = logoTrip;
  if (!t || t.path !== here) return;
  const spot = visibleIn('[data-store-logo-spot="real"]');
  if (!spot) return;
  void glide(t.ghost, { ...boxOf(spot), fill: CLEAR }, ms).then((landed) => {
    if (landed && logoTrip === t) endLogoTrip();
  });
}

/** The store page calls this once its real cover is on screen. */
export function storeLogoReady(): void {
  requestAnimationFrame(() => logoToRealSpot(360));
}

// ─── Landing ──────────────────────────────────────────────────

/**
 * Called by the shell once a page is on screen (and scrolled into place).
 * Finishes the trip a pressed card or Back started, if it was to this page.
 */
export function landPicture(pathname: string): void {
  const before = here;
  here = pathname;
  if (logoTrip && logoTrip.path !== pathname) endLogoTrip();
  const t = trip;
  const back = homeward;
  trip = null;
  homeward = null;

  requestAnimationFrame(() => {
    if (t && t.path === pathname) {
      if (t.kind === 'product') landProduct(t);
      else landStore(t);
      fadeOldPage();
      return;
    }
    dropOldPage();
    // (A card scrolled out of view gets the fade instead.)
    if (back && goHome(back)) return;
    // Any other page change: a short, soft fade. Not on the first page, and
    // not when only the address of the open page changed (a product or store
    // moving to its current address).
    if (before && !samePage(before, pathname)) softFade();
  });
}

const samePage = (a: string, b: string) =>
  (PRODUCT_PATH.test(a) && PRODUCT_PATH.test(b)) || (STORE_PATH.test(a) && STORE_PATH.test(b));

/** The new page fades in with a tiny lift: quick enough never to feel like waiting. */
function softFade() {
  if (stillMotion()) return;
  visibleIn('[data-page]')?.animate(
    [
      { opacity: 0, transform: 'translateY(6px)' },
      { opacity: 1, transform: 'none' },
    ],
    { duration: 220, easing: EASE },
  );
}

function landProduct(t: Trip) {
  const hero = visibleIn('[data-hero]');
  if (!hero || !t.image || !t.from) return;
  // Under a dissolving copy of the old page the new one is already showing.
  if (!leaving) fadeInPage();
  const hide = (on: boolean) => document.body.classList.toggle('hero-landing', on);
  fly(t.image, t.from, boxOf(hero), 'cover', hide, 440);
}

function landStore(t: Trip) {
  if (t.card) openOutOf(t.card);
  if (!t.image || !t.from) return;
  const spot = visibleIn('[data-store-logo-spot]');
  if (!spot) return;
  // Just the logo moves, not the circle or tile it sits on in the card.
  const ghost = makeGhost(t.image, { ...t.from, fill: CLEAR }, 'contain');
  setLogoHidden(true);
  // If the store never arrives, don't leave its logo hanging.
  const mine = { ghost, path: t.path, giveUp: setTimeout(endLogoTrip, 5000) };
  logoTrip = mine;
  const real = spot.getAttribute('data-store-logo-spot') === 'real';
  void glide(ghost, { ...boxOf(spot), fill: CLEAR }, 460).then((landed) => {
    if (!landed || logoTrip !== mine) return;
    // On the placeholder: carry on to the real cover if it is there by now.
    if (real) endLogoTrip();
    else logoToRealSpot(300);
  });
}

/** Back: send the picture home into the card that opened it, if in view. */
function goHome(back: { path: string; image: string; from: Box; fit: Fit }): boolean {
  // The same product can be on the page more than once (the banner, a store
  // tile, a row card): go to the copy in view nearest where the pressed card
  // was, not just the first.
  const near = pressedAt?.path === back.path ? pressedAt.box : null;
  const away = (b: Box) => (near ? Math.abs(b.top - near.top) + Math.abs(b.left - near.left) : 0);
  const home = [...document.querySelectorAll(`a[href="${CSS.escape(back.path)}"]`)]
    .filter(shown)
    .flatMap((link) => {
      const img =
        back.fit === 'contain' ? logoIn(link, storeLook(back.path)?.logo) : link.querySelector('img');
      if (!img) return [];
      const frame = pictureFrame(img, link) as HTMLElement;
      const box = boxOf(frame);
      return inView(box, 0.4) ? [{ img, frame, gap: away(box) }] : [];
    })
    .sort((a, b) => a.gap - b.gap)[0];
  if (!home) return false;
  const { img, frame } = home;
  const to = boxOf(frame);
  const hide = (on: boolean) => {
    frame.style.visibility = on ? 'hidden' : '';
  };
  // A logo goes home as the card draws it: the cover's version is made for
  // the store's colour and can vanish on a light list.
  const image = back.fit === 'contain' ? img.currentSrc : back.image;
  fly(image, back.from, back.fit === 'contain' ? { ...to, fill: CLEAR } : to, back.fit, hide, 380);
  return true;
}

/** Back from a product or store page: remember its picture, to send it home. */
function onBack() {
  endLogoTrip();
  if (stillMotion()) return;
  const isProduct = PRODUCT_PATH.test(here);
  if (!isProduct && !STORE_PATH.test(here)) return;
  const spot = visibleIn(isProduct ? '[data-hero]' : '[data-store-logo-spot="real"]');
  const img = spot?.querySelector('img');
  if (!spot || !img?.complete || !img.currentSrc) return;
  const box = boxOf(spot);
  const from = isProduct ? box : { ...box, fill: CLEAR };
  if (onScreen(from)) {
    homeward = { path: here, image: img.currentSrc, from, fit: isProduct ? 'cover' : 'contain' };
  }
}

// ─── Presses ──────────────────────────────────────────────────

function onPress(e: MouseEvent) {
  if (e.button !== 0 || !(e.target instanceof Element)) return;
  // The heart on a card sits inside its link but doesn't open the product.
  if (e.target.closest('button')) return;
  const link = e.target.closest('a');
  if (!link || link.origin !== window.location.origin) return;
  const moving = !stillMotion();

  // The page's own hook asks for exactly the same a moment later and shares
  // this answer (see the deduplication in api.ts).
  const startLoading = (url: string) => void api.get(url).catch(() => {});

  const store = STORE_PATH.exec(link.pathname)?.[1];
  if (store) {
    startLoading(`/business/public/${decodeURIComponent(store).toLowerCase()}`);
    const look = storeLook(link.pathname);
    const logo = logoIn(link, look?.logo);
    opened = {
      kind: 'store',
      path: link.pathname,
      image: logo?.currentSrc ?? null,
      from: logo ? boxOf(pictureFrame(logo, link)) : null,
      card: boxOf(link),
      color: look?.color ? storeColors(look.color).color : null,
      logo: look?.logo ?? null,
    };
    trip = moving ? opened : null;
    pressedAt = opened.from ? { path: link.pathname, box: opened.from } : null;
    return;
  }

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
  opened = image
    ? {
        kind: 'product',
        path: link.pathname,
        image: image.currentSrc,
        from: boxOf(pictureFrame(image, link)),
        card: null,
        color: null,
        logo: null,
      }
    : null;
  trip = moving ? opened : null;
  pressedAt = opened?.from ? { path: link.pathname, box: opened.from } : null;

  if (!new URLSearchParams(link.search).has('preview')) {
    startLoading(`/products/${decodeURIComponent(key)}`);
  }
}

/** The press became a click that opens the product here: hold the old page. */
function onClick(e: MouseEvent) {
  if (!trip || trip.kind !== 'product' || e.button !== 0) return;
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !(e.target instanceof Element)) return;
  const link = e.target.closest('a');
  if (!link || link.pathname !== trip.path || link.target === '_blank') return;
  const image = [...link.querySelectorAll('img')].find((img) => img.currentSrc === trip?.image);
  holdOldPage(image ? pictureFrame(image, link) : null);
}

/** Start listening. mousedown, because a touch that scrolls never sends one. */
export function watchCardPresses(): () => void {
  document.addEventListener('mousedown', onPress, true);
  document.addEventListener('click', onClick, true);
  window.addEventListener('popstate', onBack);
  return () => {
    document.removeEventListener('mousedown', onPress, true);
    document.removeEventListener('click', onClick, true);
    window.removeEventListener('popstate', onBack);
  };
}
