'use client';

// The shopper's refunds (GET /wallets/refunds), newest first, with where
// each one went: back to the card, into the wallet, or a bank transfer the
// Qlozet team still has to send.

import { useEffect } from 'react';
import { api } from '@/lib/api';
import { useApp } from '@/context/AppContext';
import { useRemembered } from '@/lib/remembered';

export interface CustomerRefund {
  reference: string;
  order_reference: string | null;
  amount: number;
  currency: string;
  destination: 'card' | 'wallet' | 'bank_transfer';
  /** 'refunded', or 'waiting_for_transfer' while a bank transfer is owed. */
  status: string;
  /** Card refunds in another currency: what came back, in minor units. */
  card_amount: { currency?: string; minor?: number } | null;
  reason: string | null;
  description: string | null;
  created_at: string;
}

export function useCustomerRefunds() {
  const { user } = useApp();
  const [refunds, setRefunds] = useRemembered<CustomerRefund[]>('customer-refunds:list', []);
  const [loaded, setLoaded] = useRemembered('customer-refunds:loaded', false);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    api
      .get('/wallets/refunds', { params: { page: 1, size: 20 } })
      .then((res) => {
        const body = res.data?.data ?? res.data;
        if (!cancelled) setRefunds(Array.isArray(body?.items) ? body.items : []);
      })
      .catch(() => {
        // Older backends have no refunds list: show nothing.
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id, setRefunds, setLoaded]);

  return { refunds, loaded };
}
