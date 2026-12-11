// The visitor's country, as Vercel sees it from their connection, so prices
// can start in their currency before they choose (CurrencyContext). Nothing
// is stored; a VPN can fool it, and the shopper can always switch.
export const dynamic = 'force-dynamic';

export function GET(request: Request) {
  const country = request.headers.get('x-vercel-ip-country');
  return Response.json(
    { country: country && /^[A-Z]{2}$/i.test(country) ? country.toUpperCase() : null },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
