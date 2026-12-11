// Which currency to show prices in, before and after the shopper chooses.
// Same rule as the app (lib/core/currency/display_currency.dart): their
// choice wins (saved on the account so web and app agree); with none, a guess
// (here the visitor's country, in the app the phone's region): Nigeria, or
// unknown, is naira; anywhere else dollars. Display only.

export type DisplayCurrency = 'NGN' | 'USD';

export const DISPLAY_CURRENCIES: DisplayCurrency[] = ['NGN', 'USD'];

export const isDisplayCurrency = (c: unknown): c is DisplayCurrency =>
  typeof c === 'string' && (DISPLAY_CURRENCIES as string[]).includes(c);

/** The guess with no choice, from a two-letter country code. */
export function guessCurrency(country: string | null | undefined): DisplayCurrency {
  const c = (country ?? '').toUpperCase();
  return !c || c === 'NG' ? 'NGN' : 'USD';
}
