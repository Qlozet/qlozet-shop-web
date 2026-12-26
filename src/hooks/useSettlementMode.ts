'use client';

// How stores are paid (GET /config/public settlement_mode). In 'split' mode
// shoppers pay by card: token packs are bought by card and the wallet can't
// be topped up. Money already in a wallet can still be spent.

import { useEffect, useState } from 'react';
import { fetchPublicConfig } from '@/lib/public-config';

let known: 'wallet' | 'split' | null = null;

export function useSettlementMode(): 'wallet' | 'split' {
  const [mode, setMode] = useState<'wallet' | 'split'>(known ?? 'wallet');
  useEffect(() => {
    if (known) return;
    let cancelled = false;
    fetchPublicConfig().then((cfg) => {
      known = cfg.settlement_mode;
      if (!cancelled) setMode(cfg.settlement_mode);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return mode;
}

/** True when the wallet can't be topped up and tokens are bought by card. */
export function useCardOnly(): boolean {
  return useSettlementMode() === 'split';
}
