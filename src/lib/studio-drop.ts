// Photos dropped or pasted into the design studio.
//
// A file dropped on a page the page doesn't handle makes the browser open the
// file itself, leaving the studio (and an unsaved design). The studio takes
// the drop instead: photos become references and the first one is read for
// its styles, exactly like the upload button. These are the parts that don't
// need a browser.

export const MAX_REFERENCES = 3;

/** True while a drag carries something the studio can take: files or a link. */
export function isPhotoDrag(types: readonly string[] | null | undefined): boolean {
  if (!types) return false;
  return types.includes('Files') || types.includes('text/uri-list');
}

/** The image files among what was dropped or pasted, in order. */
export function imageFilesFrom(files: ArrayLike<File> | null | undefined): File[] {
  if (!files) return [];
  return Array.from(files).filter((f) => f.type.startsWith('image/'));
}

/**
 * Which photos fit next to the references already added (3 at most).
 * `skipped` counts the photos that didn't fit, for the message.
 */
export function planReferenceAdds<T>(
  photos: T[],
  existing: number,
  max = MAX_REFERENCES,
): { take: T[]; skipped: number } {
  const room = Math.max(0, max - existing);
  const take = photos.slice(0, room);
  return { take, skipped: photos.length - take.length };
}

/**
 * An image dragged from another web page arrives as its address, not a file.
 * Prefer the <img> in the dragged HTML (a dragged linked image's uri-list is
 * the link, not the picture), then the first address in the uri-list.
 */
export function droppedImageUrl(getData: (type: string) => string): string | null {
  const html = safe(getData, 'text/html');
  const src = html.match(/<img[^>]+src=["']([^"']+)["']/i)?.[1];
  if (src && usable(src)) return decodeEntities(src);
  const uri = safe(getData, 'text/uri-list')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith('#'));
  return uri && usable(uri) ? uri : null;
}

const usable = (u: string) => /^https?:\/\//i.test(u) || /^data:image\//i.test(u);

const safe = (getData: (type: string) => string, type: string) => {
  try {
    return getData(type) || '';
  } catch {
    return '';
  }
};

const decodeEntities = (s: string) => s.replace(/&amp;/g, '&');
