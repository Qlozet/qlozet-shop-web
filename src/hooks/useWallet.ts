'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { api } from '@/lib/api';
import { useApp } from '@/context/AppContext';
import { openPaystackModal } from '@/lib/paystack';

/** How a top-up ended. 'redirected': the page left for Flutterwave and
 *  comes back to /payment/verify. 'pending': paid, but the provider hasn't
 *  confirmed yet; the webhook credits it when it does. */
export type TopUpOutcome = 'success' | 'cancelled' | 'failed' | 'pending' | 'redirected';

/** Marks a top-up for /payment/verify, so it says "wallet" and links back. */
export const PENDING_TOPUP_KEY = 'pending_wallet_topup';

/** Marks a card token purchase for /payment/verify (Flutterwave round trip). */
export const PENDING_TOKENS_KEY = 'pending_token_purchase';

/** How a card token purchase ended, and how many tokens it gave. */
export interface CardTokenOutcome {
  status: TopUpOutcome;
  reference?: string;
  tokensAdded?: number;
}

/**
 * Check a card token purchase (GET /token/checkout/:reference). The server
 * confirms the charge with the provider and gives the tokens once. Polls a
 * few times because the provider can lag a moment.
 */
export async function confirmTokenCheckout(
  reference: string,
  maxAttempts = 10,
): Promise<{ status: 'success' | 'failed' | 'pending'; tokensAdded: number }> {
  for (let i = 0; i < maxAttempts; i++) {
    try {
      const res = await api.get(`/token/checkout/${encodeURIComponent(reference)}`);
      const data = res?.data?.data ?? res?.data;
      if (data?.status === 'success') {
        await fetchAll(true);
        return { status: 'success', tokensAdded: Number(data.tokens_added) || 0 };
      }
      if (data?.status === 'failed' || data?.status === 'reversed') {
        return { status: 'failed', tokensAdded: 0 };
      }
    } catch (err) {
      // Not this shopper's purchase: stop rather than spin.
      if ((err as { response?: { status?: number } })?.response?.status === 404) return { status: 'failed', tokensAdded: 0 };
    }
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  return { status: 'pending', tokensAdded: 0 };
}

// ─── Backend types ────────────────────────────────────────────
export interface WalletTransaction {
  _id: string;
  reference: string;
  amount: number;
  type: 'fund' | 'credit' | 'debit' | 'refund';
  status: 'pending' | 'success' | 'failed' | 'reversed';
  /**
   * What to call it (backend transaction-visibility.ts): a card payment still
   * going through is 'processing'; abandoned ones are left out of the list.
   */
  display_status?: string;
  description: string;
  currency: string;
  channel: string;
  payment_method: string;
  createdAt: string;
}

export interface TokenPrice {
  tokens: number;
  currency: string;
  amount: number;
}

// ─── Module-level cache (shared across all hook instances) ────
let _cache = {
  walletBalance: 0,
  tokenBalance: 0,
  transactions: [] as WalletTransaction[],
  lastFetched: 0,
};
let _fetchPromise: Promise<void> | null = null;
const CACHE_TTL = 15_000; // 15 seconds — don't re-fetch within this window
const _listeners = new Set<() => void>();

// Token price cache (5 min TTL)
let _priceCache: { key: string; data: TokenPrice; ts: number } | null = null;
const PRICE_TTL = 300_000; // 5 minutes

function notifyListeners() {
  _listeners.forEach((fn) => fn());
}

// Helper: recursively search for a key in a nested object
function findKey(obj: any, key: string, depth = 0): any {
  if (!obj || typeof obj !== 'object' || depth > 8) return undefined;
  if (obj[key] !== undefined) return obj[key];
  for (const v of Object.values(obj)) {
    const found = findKey(v, key, depth + 1);
    if (found !== undefined) return found;
  }
  return undefined;
}

// Core fetch (module-level, deduplicated)
async function _doFetch() {
  const [walletRes, tokenRes, txRes] = await Promise.allSettled([
    api.get('/wallets/balance'),
    api.get('/token/balance'),
    api.get('/transactions/customer', { params: { page: 1, size: 50 } }),
  ]);

  if (walletRes.status === 'fulfilled') {
    const balance = findKey(walletRes.value?.data, 'balance') ?? 0;
    _cache.walletBalance = typeof balance === 'number' ? balance : 0;
    console.log('[Wallet] balance:', _cache.walletBalance);
  }

  if (tokenRes.status === 'fulfilled') {
    const tokens = findKey(tokenRes.value?.data, 'tokens') ?? 0;
    _cache.tokenBalance = tokens;
    console.log('[Wallet] tokens:', _cache.tokenBalance);
  }

  if (txRes.status === 'fulfilled') {
    const raw = txRes.value?.data;
    console.log('[Wallet] transactions raw:', JSON.stringify(raw).slice(0, 500));
    const data = raw?.data || raw;
    // Handle: array, { items: [] }, { data: [] }, { data: { items: [] } }
    const items = Array.isArray(data)
      ? data
      : data?.items || (Array.isArray(data?.data) ? data.data : data?.data?.items || []);
    _cache.transactions = items;
    console.log('[Wallet] transactions parsed:', _cache.transactions.length);
  }

  _cache.lastFetched = Date.now();
  notifyListeners();
}

// Deduplicated fetch — if one is in-flight, reuse it
async function fetchAll(force = false) {
  if (!force && Date.now() - _cache.lastFetched < CACHE_TTL) return;
  if (_fetchPromise) return _fetchPromise;
  _fetchPromise = _doFetch().finally(() => { _fetchPromise = null; });
  return _fetchPromise;
}

// ─── Hook ─────────────────────────────────────────────────────
export function useWallet() {
  const { user } = useApp();
  const [, forceUpdate] = useState(0);
  const [isLoading, setIsLoading] = useState(_cache.lastFetched === 0);
  const [error, setError] = useState<string | null>(null);
  const [isFunding, setIsFunding] = useState(false);
  const [isPurchasing, setIsPurchasing] = useState(false);

  // Subscribe to cache updates
  useEffect(() => {
    const listener = () => forceUpdate((n) => n + 1);
    _listeners.add(listener);
    return () => { _listeners.delete(listener); };
  }, []);

  // Fetch on mount (deduplicated across instances)
  useEffect(() => {
    if (!user?.id) return;
    setIsLoading(_cache.lastFetched === 0);
    fetchAll().then(() => setIsLoading(false));
  }, [user?.id]);

  // ─── Refresh (force re-fetch) ───────────────────────────────
  const refresh = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    await fetchAll(true);
    setIsLoading(false);
  }, []);

  // Silent refresh (no loading skeleton)
  const silentRefresh = useCallback(async () => {
    await fetchAll(true);
  }, []);

  // ─── Get token price in NGN (cached + retry) ────────────────
  const getTokenPrice = useCallback(async (
    tokens: number,
    currency: string = 'NGN',
  ): Promise<TokenPrice | null> => {
    const cacheKey = `${tokens}_${currency}`;

    // Return cached if fresh
    if (_priceCache && _priceCache.key === cacheKey && Date.now() - _priceCache.ts < PRICE_TTL) {
      return _priceCache.data;
    }

    // Try up to 2 times with delay
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        if (attempt > 0) await new Promise(r => setTimeout(r, 2000));
        const res = await api.get('/wallets/price', { params: { tokens, currency } });
        const data = res?.data?.data || res?.data;
        if (data?.amount != null) {
          _priceCache = { key: cacheKey, data: data as TokenPrice, ts: Date.now() };
          return data as TokenPrice;
        }
      } catch (err: any) {
        console.warn(`[Wallet] getTokenPrice attempt ${attempt + 1} failed:`, err?.response?.status);
      }
    }

    // Return stale cache as fallback
    if (_priceCache && _priceCache.key === cacheKey) return _priceCache.data;
    console.error('[Wallet] getTokenPrice: all attempts failed');
    return null;
  }, []);

  // ─── Confirm a top-up ───────────────────────────────────────
  // Asks the backend to check the charge with the provider and credit the
  // wallet (POST /webhook/verify, once-only with the webhook). Never waits on
  // the webhook alone: on staging it goes to whatever URL the Paystack test
  // dashboard has, and it can lag anywhere.
  const confirmTopUp = useCallback(async (
    reference: string,
    maxAttempts = 10,
  ): Promise<'success' | 'failed' | 'pending'> => {
    for (let i = 0; i < maxAttempts; i++) {
      try {
        const res = await api.post(`/webhook/verify/${reference}`);
        const data = res?.data?.data ?? res?.data;
        if (data?.success === true || data?.status === 'success') {
          await fetchAll(true);
          return 'success';
        }
        if (data?.status === 'failed' || data?.status === 'reversed') return 'failed';
      } catch {
        // Settlement can lag a moment; try again.
      }
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
    return 'pending';
  }, []);

  // ─── Fund wallet ────────────────────────────────────────────
  // Paystack: its popup on this page, then confirm. Flutterwave (the backup
  // when Paystack is down) has no popup: the page goes there and comes back
  // to /payment/verify, which confirms and links back to the wallet.
  const fundWallet = useCallback(async (
    amount: number,
  ): Promise<{ status: TopUpOutcome; reference?: string }> => {
    setIsFunding(true);
    setError(null);
    let reference: string | undefined;
    let accessCode: string | undefined;
    let authUrl: string | undefined;
    try {
      const res = await api.post('/wallets/fund', { amount });
      reference = findKey(res?.data, 'reference');
      accessCode = findKey(res?.data, 'access_code');
      authUrl = findKey(res?.data, 'authorization_url');
      if (!reference || (!accessCode && !authUrl)) throw new Error('Could not start the payment');
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || 'Could not start the payment');
      setIsFunding(false);
      return { status: 'failed' };
    }

    if (!accessCode) {
      sessionStorage.setItem(PENDING_TOPUP_KEY, '1');
      window.location.assign(authUrl!);
      return { status: 'redirected', reference };
    }

    const ref = reference;
    const outcome = await new Promise<TopUpOutcome>((resolve) => {
      openPaystackModal({
        accessCode: accessCode!,
        onSuccess: () => {
          setIsFunding(false);
          confirmTopUp(ref).then(resolve);
        },
        onClose: () => resolve('cancelled'),
        onError: (message) => {
          setError(message || 'Payment could not be completed');
          resolve('failed');
        },
      }).then(() => setIsFunding(false));
    });
    setIsFunding(false);
    if (outcome === 'pending') {
      setError('Payment received. We’re still confirming it with the bank; your balance will update shortly.');
    } else if (outcome === 'failed') {
      setError((e) => e ?? 'The payment didn’t go through. Try again or use another card.');
    }
    return { status: outcome, reference };
  }, [confirmTopUp]);

  // ─── Buy a token pack from wallet balance ───────────────────
  // The server prices the pack and adds its bonus; we only name it.
  const purchaseTokens = useCallback(async (
    packId: string,
  ): Promise<boolean> => {
    setIsPurchasing(true);
    setError(null);
    try {
      const res = await api.post('/token/customer/purchase', { pack_id: packId });
      console.log('[Wallet] purchaseTokens response:', res?.status, JSON.stringify(res?.data));
      await fetchAll(true);
      return true;
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Failed to purchase tokens';
      console.error('[Wallet] purchaseTokens error:', msg);
      setError(msg);
      return false;
    } finally {
      setIsPurchasing(false);
    }
  }, []);

  // ─── Buy a token pack by card ───────────────────────────────
  // Used when the wallet can't pay (split mode). Paystack opens its popup
  // here; Flutterwave leaves for its page and comes back to /payment/verify.
  const buyTokensByCard = useCallback(async (
    packId: string,
  ): Promise<CardTokenOutcome> => {
    setIsPurchasing(true);
    setError(null);
    let reference: string | undefined;
    let accessCode: string | undefined;
    let authUrl: string | undefined;
    try {
      const res = await api.post('/token/customer/checkout', { pack_id: packId });
      reference = findKey(res?.data, 'reference');
      accessCode = findKey(res?.data, 'access_code');
      authUrl = findKey(res?.data, 'authorization_url');
      if (!reference || (!accessCode && !authUrl)) throw new Error('Could not start the payment');
    } catch (err) {
      const e = err as { response?: { data?: { message?: string } }; message?: string };
      setError(e?.response?.data?.message || e?.message || 'Could not start the payment');
      setIsPurchasing(false);
      return { status: 'failed' };
    }

    if (!accessCode) {
      sessionStorage.setItem(PENDING_TOKENS_KEY, '1');
      window.location.assign(authUrl!);
      return { status: 'redirected', reference };
    }

    const ref = reference;
    const result = await new Promise<CardTokenOutcome>((resolve) => {
      openPaystackModal({
        accessCode: accessCode!,
        onSuccess: () => {
          confirmTokenCheckout(ref).then((r) =>
            resolve({ status: r.status, reference: ref, tokensAdded: r.tokensAdded }),
          );
        },
        onClose: () => resolve({ status: 'cancelled', reference: ref }),
        onError: (message) => {
          setError(message || 'Payment could not be completed');
          resolve({ status: 'failed', reference: ref });
        },
      });
    });
    setIsPurchasing(false);
    if (result.status === 'pending') {
      setError('Payment received. We’re still confirming it; your tokens will appear shortly.');
    } else if (result.status === 'failed') {
      setError((e) => e ?? 'The payment didn’t go through. Try again or use another card.');
    }
    return result;
  }, []);

  return {
    walletBalance: _cache.walletBalance,
    tokenBalance: _cache.tokenBalance,
    transactions: _cache.transactions,
    isLoading,
    error,
    isFunding,
    isPurchasing,
    refresh,
    silentRefresh,
    getTokenPrice,
    fundWallet,
    confirmTopUp,
    purchaseTokens,
    buyTokensByCard,
  };
}
