// Influencer referral links. The landing site (www.qlozet.app/waitlist?ref=amaka)
// leaves the code in a cookie on .qlozet.app for 30 days; a link straight to
// this site (?ref=amaka) is kept the same way. Sign-up sends it so the account
// counts for that link (backend waitlist/waitlist-ref.ts has the same rule).

const KEY = 'qlozet_ref';
const DAYS = 30;
const PATTERN = /^[a-z0-9][a-z0-9_-]{1,39}$/;

function clean(raw: string | null | undefined): string | null {
  const code = (raw ?? '').trim().toLowerCase();
  return PATTERN.test(code) ? code : null;
}

/** Keep ?ref= from the address bar, if there is one. Newest link wins. */
export function captureRef(): void {
  if (typeof window === 'undefined') return;
  const code = clean(new URLSearchParams(window.location.search).get('ref'));
  if (!code) return;
  const host = window.location.hostname;
  const domain = host === 'qlozet.app' || host.endsWith('.qlozet.app') ? '; domain=.qlozet.app' : '';
  document.cookie = `${KEY}=${encodeURIComponent(code)}; max-age=${DAYS * 86_400}; path=/; SameSite=Lax${domain}`;
}

/** The code to send with a sign-up, or undefined. */
export function currentRef(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  const here = clean(new URLSearchParams(window.location.search).get('ref'));
  if (here) return here;
  const match = document.cookie.split('; ').find((c) => c.startsWith(`${KEY}=`));
  if (!match) return undefined;
  try {
    return clean(decodeURIComponent(match.slice(KEY.length + 1))) ?? undefined;
  } catch {
    return undefined;
  }
}
