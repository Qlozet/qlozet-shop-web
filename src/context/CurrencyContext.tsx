'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { api } from '@/lib/api';
import { useApp } from '@/context/AppContext';
import { guessCurrency, isDisplayCurrency, type DisplayCurrency } from '@/lib/display-currency';

// ─── Display currency (multi-currency plan, Phase 2) ─────────────
// Customers can browse prices in their own currency. This is DISPLAY-side
// only: catalogue prices are ₦ (vendor settlement currency), converted with a
// live mid-market rate for rendering. Checkout still charges ₦ via Paystack —
// charging in the selected currency arrives with Stripe (Phase 3), which is
// why fmt() is centralised here: the charge switch later is a context change,
// not another sweep of the UI.

export type { DisplayCurrency };

const SUPPORTED: { code: DisplayCurrency; label: string; symbol: string }[] = [
  { code: 'NGN', label: 'Nigeria · ₦ NGN', symbol: '₦' },
  { code: 'USD', label: 'International · $ USD', symbol: '$' },
];

const STORAGE_KEY = 'qlozet_display_currency';

interface CurrencyContextValue {
  currency: DisplayCurrency;
  setCurrency: (c: DisplayCurrency) => void;
  supported: typeof SUPPORTED;
  /** NGN → selected-currency mid-market rate (1 when NGN). */
  rate: number | null;
  /** Format an ₦ amount in the selected display currency. */
  fmt: (amountNgn: number) => string;
  /** True when prices are shown in a currency other than the charge currency. */
  isConverted: boolean;
}

const CurrencyContext = createContext<CurrencyContextValue>({
  currency: 'NGN',
  setCurrency: () => {},
  supported: SUPPORTED,
  rate: 1,
  fmt: (n) => `₦${Math.round(n).toLocaleString()}`,
  isConverted: false,
});

export function CurrencyProvider({ children }: { children: React.ReactNode }) {
  const { user } = useApp();
  const [currency, setCurrencyState] = useState<DisplayCurrency>('NGN');
  const [rate, setRate] = useState<number | null>(1);
  // The shopper picked it (here, in the app, or saved on their account),
  // rather than our guess from their country.
  const [chosen, setChosen] = useState(false);

  // Restore the choice saved in this browser; with none, guess from the
  // visitor's country (Vercel's, via /geo). The guess is not saved.
  useEffect(() => {
    let cancelled = false;
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    if (isDisplayCurrency(saved)) {
      setCurrencyState(saved);
      setChosen(true);
      return;
    }
    fetch('/geo')
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        if (!cancelled && body) setCurrencyState(guessCurrency(body.country));
      })
      .catch(() => {
        /* stays naira */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // The account's choice (made here or in the app) wins once signed in; a
  // choice made in this browser while signed out goes up when it has none.
  const accountChoice = user?.displayCurrency ?? null;
  const userId = user?.id ?? null;
  useEffect(() => {
    if (!userId) return;
    if (isDisplayCurrency(accountChoice)) {
      setCurrencyState(accountChoice);
      setChosen(true);
      try {
        localStorage.setItem(STORAGE_KEY, accountChoice);
      } catch {
        /* ignore */
      }
    } else if (chosen) {
      api.patch('/users/me/profile', { display_currency: currency }).catch(() => {});
    }
    // Only when the signed-in account (or its saved choice) changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, accountChoice]);

  // Fetch the NGN→X rate whenever a non-NGN currency is active.
  useEffect(() => {
    let cancelled = false;
    if (currency === 'NGN') {
      setRate(1);
      return;
    }
    setRate(null); // unknown while loading — fmt falls back to ₦
    api
      .get('/currency/rates', {
        params: { base: 'NGN', symbols: currency },
      })
      .then((res) => {
        const body = res.data?.data ?? res.data;
        const r = body?.rates?.[currency];
        // Sanity-guard: a cross-currency rate of exactly 1 (or an NGN→X rate
        // that isn't a small fraction) is a broken upstream fallback, not a
        // real rate — showing "$20,000" for ₦20,000 is worse than showing ₦.
        const plausible =
          typeof r === 'number' && r > 0 && r !== 1 && r < 0.5;
        if (!cancelled && plausible) setRate(r);
      })
      .catch(() => {
        /* keep null — prices fall back to ₦ rather than showing wrong numbers */
      });
    return () => {
      cancelled = true;
    };
  }, [currency]);

  const setCurrency = useCallback(
    (c: DisplayCurrency) => {
      setCurrencyState(c);
      setChosen(true);
      try {
        localStorage.setItem(STORAGE_KEY, c);
      } catch {
        /* ignore */
      }
      // Saved on the account too, so the app shows the same.
      if (userId) api.patch('/users/me/profile', { display_currency: c }).catch(() => {});
    },
    [userId],
  );

  const fmt = useCallback(
    (amountNgn: number) => {
      if (currency === 'NGN' || rate === null) {
        return `₦${Math.round(amountNgn).toLocaleString()}`;
      }
      const symbol = SUPPORTED.find((s) => s.code === currency)?.symbol ?? '';
      const converted = amountNgn * rate;
      return `${symbol}${converted.toLocaleString(undefined, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })}`;
    },
    [currency, rate]
  );

  const value = useMemo(
    () => ({
      currency,
      setCurrency,
      supported: SUPPORTED,
      rate,
      fmt,
      isConverted: currency !== 'NGN' && rate !== null,
    }),
    [currency, setCurrency, rate, fmt]
  );

  return (
    <CurrencyContext.Provider value={value}>
      {children}
    </CurrencyContext.Provider>
  );
}

export const useCurrency = () => useContext(CurrencyContext);
