/**
 * Sign-up phone numbers, the same rule as the phone app (validator.dart).
 */

/**
 * The number to send with `dialCode` (like '+234'): spaces, dashes and a
 * leading 0 dropped. A number typed in full with a + is taken as it is, so
 * +2348031234567 never becomes +234+234....
 */
export function composePhone(dialCode: string, input: string): string {
  const t = input.trim();
  if (t.startsWith('+')) return `+${t.replace(/\D/g, '')}`;
  return `${dialCode}${t.replace(/\D/g, '').replace(/^0+/, '')}`;
}

/**
 * Null when the number is fine, else what to tell the shopper. Nigerian
 * numbers must be a mobile line (70x, 80x, 81x, 90x, 91x); other countries
 * just need a sensible length, and the server confirms the number is real.
 */
export function signupPhoneError(dialCode: string, input: string): string | null {
  if (!input.trim()) return 'Enter your phone number.';
  const full = composePhone(dialCode, input);
  if (full.startsWith('+234')) {
    return /^\+234[789][01]\d{8}$/.test(full)
      ? null
      : 'Enter a Nigerian mobile number, like 0803 123 4567.';
  }
  const digits = full.length - 1;
  return digits >= 8 && digits <= 15 ? null : 'Enter a valid phone number.';
}
