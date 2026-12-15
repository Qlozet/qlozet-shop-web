'use client';

// ═══════════════════════════════════════════════════════════════
//  PICTURES FADE IN
//  A picture that has to load fades in when it arrives, instead of popping
//  into place. One watcher for the whole shop (started by the shell), so no
//  page or card needs anything.
//
//  Only pictures that were still loading when they were put on the page:
//  one the browser already had shows at once, and fading it in would make
//  it flicker. Pictures there before the app started aren't touched either,
//  so the first page shows as soon as it can.
// ═══════════════════════════════════════════════════════════════

const loading = new WeakSet<HTMLImageElement>();

function note(img: HTMLImageElement) {
  if (!img.complete) loading.add(img);
}

function noteAll(node: Node) {
  if (node instanceof HTMLImageElement) note(node);
  else if (node instanceof Element) node.querySelectorAll('img').forEach(note);
}

function onLoad(e: Event) {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !loading.has(img)) return;
  loading.delete(img);
  img.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: 'ease-out' });
}

export function watchPictures(): () => void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return () => {};
  // Runs before the browser paints, so a picture is noted before it shows.
  const seen = new MutationObserver((changes) => {
    for (const change of changes) {
      if (change.type === 'attributes') noteAll(change.target);
      else change.addedNodes.forEach(noteAll);
    }
  });
  seen.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  // Load doesn't bubble, so listen on the way down.
  document.addEventListener('load', onLoad, true);
  return () => {
    seen.disconnect();
    document.removeEventListener('load', onLoad, true);
  };
}
