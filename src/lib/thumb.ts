// Our own uploads, straight from the store: .../image/upload/v123/<path>.
const ORIGINAL = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(v\d+\/.+)$/;

/**
 * A small copy of an uploaded picture, for plain <img> tags and `unoptimized`
 * ones. Originals run to 2 MB, and a few of them in a row hold up everything
 * else on the page, the next page included. `width` is in CSS pixels; twice
 * that is asked for so it stays sharp on phones. Anything that isn't an
 * original upload, and SVGs, come back untouched.
 */
export function thumb(url: string, width: number): string {
  const parts = ORIGINAL.exec(url);
  if (!parts || /\.svg$/i.test(url)) return url;
  return `${parts[1]}c_limit,f_auto,q_auto,w_${width * 2}/${parts[2]}`;
}
