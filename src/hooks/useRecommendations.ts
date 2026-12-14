'use client';

import { useState, useEffect, useCallback } from 'react';
import { api } from '@/lib/api';
import { useRemembered } from '@/lib/remembered';
import { useApp } from '@/context/AppContext';
import type {
  ApiFeedItem,
  ApiFeedResponse,
  ApiVendorFeedItem,
  ApiVendorFeedResponse,
  ApiAskResponse,
  ApiAskConversation,
  ApiProduct,
  FeedQueryParams,
} from '@/lib/api-types';

// ─── Shared hook state shape ──────────────────────────────────

interface UseAsyncState<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
}

// ═══════════════════════════════════════════════════════════════
//  PUBLIC HOOKS (no auth required)
// ═══════════════════════════════════════════════════════════════

// ─── useTrendingProducts ──────────────────────────────────────
// Fetch trending products from the recommendation engine.
//
// Usage:
//   const { items, loading } = useTrendingProducts(10);

export interface UseTrendingReturn {
  items: ApiFeedItem[];
  requestId: string | null;
  loading: boolean;
  error: string | null;
  refetch: () => void;
}

export function useTrendingProducts(limit: number = 10): UseTrendingReturn {
  const [state, setState] = useRemembered<UseAsyncState<ApiFeedResponse>>(`trending:${limit}`, {
    data: null,
    loading: true,
    error: null,
  });

  const fetchTrending = useCallback(async () => {
    setState((prev) => ({ ...prev, loading: !prev.data, error: null }));
    try {
      const res = await api.get('/recommends/trending', {
        params: { limit },
      });
      const payload: ApiFeedResponse = res.data?.data ?? res.data;
      setState({ data: payload, loading: false, error: null });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Failed to fetch trending';
      setState({ data: null, loading: false, error: message });
    }
  }, [limit]);

  useEffect(() => {
    fetchTrending();
  }, [fetchTrending]);

  return {
    items: state.data?.items ?? [],
    requestId: state.data?.requestId ?? null,
    loading: state.loading,
    error: state.error,
    refetch: fetchTrending,
  };
}

// ─── useNewArrivals ───────────────────────────────────────────
// Fetch new arrival products.
//
// Usage:
//   const { items, loading } = useNewArrivals(10, 30);

export function useNewArrivals(
  limit: number = 10,
  days: number = 30
): UseTrendingReturn {
  const [state, setState] = useRemembered<UseAsyncState<ApiFeedResponse>>(`new-arrivals:${limit}:${days}`, {
    data: null,
    loading: true,
    error: null,
  });

  const fetchNew = useCallback(async () => {
    setState((prev) => ({ ...prev, loading: !prev.data, error: null }));
    try {
      const res = await api.get('/recommends/new', {
        params: { limit, days },
      });
      const payload: ApiFeedResponse = res.data?.data ?? res.data;
      setState({ data: payload, loading: false, error: null });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Failed to fetch new arrivals';
      setState({ data: null, loading: false, error: message });
    }
  }, [limit, days]);

  useEffect(() => {
    fetchNew();
  }, [fetchNew]);

  return {
    items: state.data?.items ?? [],
    requestId: state.data?.requestId ?? null,
    loading: state.loading,
    error: state.error,
    refetch: fetchNew,
  };
}

// ═══════════════════════════════════════════════════════════════
//  AUTH-REQUIRED HOOKS (no-op when logged out)
// ═══════════════════════════════════════════════════════════════

// ─── usePersonalizedFeed ──────────────────────────────────────
// Fetch the personalized home feed for the logged-in user.
// Returns empty results when user is not authenticated.
//
// Usage:
//   const { items, loading, requestId } = usePersonalizedFeed({ limit: 20, gender: 'female' });

export interface UsePersonalizedFeedReturn {
  items: ApiFeedItem[];
  requestId: string | null;
  loading: boolean;
  error: string | null;
  refetch: () => void;
}

export function usePersonalizedFeed(
  params: FeedQueryParams = {}
): UsePersonalizedFeedReturn {
  const { user } = useApp();
  const [state, setState] = useRemembered<UseAsyncState<ApiFeedResponse>>(`feed:${JSON.stringify(params)}`, {
    data: null,
    loading: false,
    error: null,
  });

  const paramsKey = JSON.stringify(params);

  const fetchFeed = useCallback(async () => {
    if (!user) {
      setState({ data: null, loading: false, error: null });
      return;
    }
    setState((prev) => ({ ...prev, loading: !prev.data, error: null }));
    try {
      const cleanParams: Record<string, string | number> = {};
      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null && value !== false) {
          cleanParams[key] = typeof value === 'boolean' ? String(value) : value;
        }
      }
      // The /feed endpoint keys personalization off userId. Newer backends read
      // it from the JWT, but older ones require it as a query param — send both.
      if (user?.id) cleanParams.userId = user.id;

      const res = await api.get('/recommends/feed', { params: cleanParams });
      const payload: ApiFeedResponse = res.data?.data ?? res.data;
      setState({ data: payload, loading: false, error: null });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Failed to fetch personalized feed';
      setState({ data: null, loading: false, error: message });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, paramsKey]);

  useEffect(() => {
    fetchFeed();
  }, [fetchFeed]);

  return {
    items: state.data?.items ?? [],
    requestId: state.data?.requestId ?? null,
    loading: state.loading,
    error: state.error,
    refetch: fetchFeed,
  };
}

// ─── useRecommendedVendors ────────────────────────────────────
// Fetch recommended vendors for the logged-in user.
//
// Usage:
//   const { vendors, loading } = useRecommendedVendors(5);

export interface UseRecommendedVendorsReturn {
  vendors: ApiVendorFeedItem[];
  requestId: string | null;
  loading: boolean;
  error: string | null;
  refetch: () => void;
}

export function useRecommendedVendors(
  limit: number = 10
): UseRecommendedVendorsReturn {
  const { user } = useApp();
  const [state, setState] = useRemembered<UseAsyncState<ApiVendorFeedResponse>>(`rec-vendors:${limit}`, {
    data: null,
    loading: false,
    error: null,
  });

  const fetchVendors = useCallback(async () => {
    if (!user) {
      setState({ data: null, loading: false, error: null });
      return;
    }
    setState((prev) => ({ ...prev, loading: !prev.data, error: null }));
    try {
      const res = await api.get('/recommends/vendors', {
        params: { limit, ...(user?.id ? { userId: user.id } : {}) },
      });
      const payload: ApiVendorFeedResponse = res.data?.data ?? res.data;
      setState({ data: payload, loading: false, error: null });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Failed to fetch recommended vendors';
      setState({ data: null, loading: false, error: message });
    }
  }, [user?.id, limit]);

  useEffect(() => {
    fetchVendors();
  }, [fetchVendors]);

  return {
    vendors: state.data?.vendors ?? [],
    requestId: state.data?.requestId ?? null,
    loading: state.loading,
    error: state.error,
    refetch: fetchVendors,
  };
}

// ─── useBoughtTogether ────────────────────────────────────────
// "Frequently bought together" recommendations for a product.
//
// Usage:
//   const { items, loading } = useBoughtTogether('64abc123...');

export function useBoughtTogether(
  itemId: string | undefined,
  limit: number = 6
): UseTrendingReturn {
  const { user } = useApp();
  const [state, setState] = useRemembered<UseAsyncState<ApiFeedResponse>>(`bought-together:${itemId ?? ''}:${limit}`, {
    data: null,
    loading: false,
    error: null,
  });

  const fetchBT = useCallback(async () => {
    if (!user || !itemId) {
      setState({ data: null, loading: false, error: null });
      return;
    }
    setState((prev) => ({ ...prev, loading: !prev.data, error: null }));
    try {
      const res = await api.get('/recommends/bought-together', {
        params: { itemId, limit },
      });
      const payload: ApiFeedResponse = res.data?.data ?? res.data;
      setState({ data: payload, loading: false, error: null });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Failed to fetch bought-together';
      setState({ data: null, loading: false, error: message });
    }
  }, [user?.id, itemId, limit]);

  useEffect(() => {
    fetchBT();
  }, [fetchBT]);

  return {
    items: state.data?.items ?? [],
    requestId: state.data?.requestId ?? null,
    loading: state.loading,
    error: state.error,
    refetch: fetchBT,
  };
}

// ─── useCompleteTheLook ───────────────────────────────────────
// "Complete the look" outfit suggestions based on selected items.
//
// Usage:
//   const { items, loading } = useCompleteTheLook(['prod_1', 'prod_2']);

export function useCompleteTheLook(
  itemIds: string[],
  limit: number = 6
): UseTrendingReturn {
  const { user } = useApp();
  const [state, setState] = useRemembered<UseAsyncState<ApiFeedResponse>>(`complete-look:${JSON.stringify(itemIds)}:${limit}`, {
    data: null,
    loading: false,
    error: null,
  });

  const idsKey = JSON.stringify(itemIds);

  const fetchCTL = useCallback(async () => {
    if (!user || itemIds.length === 0) {
      setState({ data: null, loading: false, error: null });
      return;
    }
    setState((prev) => ({ ...prev, loading: !prev.data, error: null }));
    try {
      const res = await api.get('/recommends/complete-look', {
        params: { itemIds: itemIds.join(','), limit },
      });
      const payload: ApiFeedResponse = res.data?.data ?? res.data;
      setState({ data: payload, loading: false, error: null });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Failed to fetch complete-look';
      setState({ data: null, loading: false, error: message });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, idsKey, limit]);

  useEffect(() => {
    fetchCTL();
  }, [fetchCTL]);

  return {
    items: state.data?.items ?? [],
    requestId: state.data?.requestId ?? null,
    loading: state.loading,
    error: state.error,
    refetch: fetchCTL,
  };
}

// ─── useAskFashion ────────────────────────────────────────────
// AI fashion assistant — returns a mutation function (not auto-fetching).
// Maintains conversation history for multi-turn chat.
//
// The thread is also remembered server-side: the first answer comes back
// with a `conversation_id`, every later question carries it, and the
// history sheet on the search page can `resume()` any saved thread.
//
// Usage:
//   const { ask, response, loading, error, history } = useAskFashion();
//   const result = await ask('Show me red dresses for a wedding under 50k');

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface UseAskFashionReturn {
  /** Call this to send a query to the AI assistant */
  ask: (query: string, filters?: Record<string, unknown>) => Promise<ApiAskResponse | null>;
  response: ApiAskResponse | null;
  loading: boolean;
  error: string | null;
  /** Full conversation history */
  history: ChatMessage[];
  /** Reset state and conversation history — the next ask starts a new saved thread */
  reset: () => void;
  /** The saved thread the next ask continues; null until the first answer */
  conversationId: string | null;
  /** Load a saved conversation into the thread, latest reply's products included */
  resume: (conversation: ApiAskConversation) => void;
}

export function useAskFashion(): UseAskFashionReturn {
  const { user } = useApp();
  const [state, setState] = useState<UseAsyncState<ApiAskResponse>>({
    data: null,
    loading: false,
    error: null,
  });
  const [history, setHistory] = useState<ChatMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);

  const ask = useCallback(
    async (
      query: string,
      filters?: Record<string, unknown>
    ): Promise<ApiAskResponse | null> => {
      if (!user) {
        setState({
          data: null,
          loading: false,
          error: 'You must be logged in to use AI search',
        });
        return null;
      }
      setState((prev) => ({ ...prev, loading: true, error: null }));

      // Show the user's message immediately (optimistic), before the request —
      // otherwise it only appears once the AI reply lands. `history` sent to the
      // backend is the closure value (prior turns), so context stays correct.
      setHistory((prev) => [...prev, { role: 'user' as const, content: query }]);

      try {
        const res = await api.post('/recommendations/ask', {
          query,
          history, // Send conversation history for context (prior turns)
          // Name the saved thread so the server appends to it (and uses its
          // stored turns as context — a resumed thread has no client copy).
          ...(conversationId ? { conversation_id: conversationId } : {}),
          ...(filters ? { filters } : {}),
        });
        const payload: ApiAskResponse = res.data?.data ?? res.data;
        if (payload.conversation_id) setConversationId(payload.conversation_id);

        // Append only the assistant reply — the user turn is already shown.
        if (payload.reply) {
          setHistory((prev) => [
            ...prev,
            { role: 'assistant' as const, content: payload.reply },
          ]);
        }

        setState({ data: payload, loading: false, error: null });
        return payload;
      } catch (err: unknown) {
        // The server says why (the day's questions are used up, not enough
        // tokens). Axios's own message is only "Request failed with status…".
        const said = (err as { response?: { data?: { message?: unknown } } })
          ?.response?.data?.message;
        const message =
          typeof said === 'string' && said
            ? said
            : "The stylist couldn't answer. Please try again.";
        setState({ data: null, loading: false, error: message });
        return null;
      }
    },
    [user?.id, history, conversationId]
  );

  const reset = useCallback(() => {
    setState({ data: null, loading: false, error: null });
    setHistory([]);
    setConversationId(null);
  }, []);

  const resume = useCallback((conversation: ApiAskConversation) => {
    const turns = conversation.messages ?? [];
    setHistory(turns.map((m) => ({ role: m.role, content: m.content })));
    setConversationId(conversation._id);
    // The products grid under the thread shows the latest reply's picks, the
    // same way it does after a live answer.
    const lastReply = [...turns].reverse().find((m) => m.role === 'assistant');
    setState({
      data: lastReply
        ? {
            reply: lastReply.content,
            products: lastReply.products ?? [],
            stores: lastReply.stores ?? [],
            tokensUsed: 0,
            conversation_id: conversation._id,
          }
        : null,
      loading: false,
      error: null,
    });
  }, []);

  return {
    ask,
    response: state.data,
    loading: state.loading,
    error: state.error,
    history,
    reset,
    conversationId,
    resume,
  };
}

// ─── useFitsMe ────────────────────────────────────────────────
// Products whose size guide fits the signed-in shopper's measurements, best
// fit first, each with the size it fits in ("Fits your measurements").

export interface FitPick {
  product: ApiProduct;
  /** The size label from the vendor's size guide, when it names one. */
  bestSize?: string;
}

export function useFitsMe(limit = 24) {
  const { user } = useApp();
  const [state, setState] = useRemembered<UseAsyncState<FitPick[]>>(`fits-me:${limit}`, {
    data: null,
    loading: false,
    error: null,
  });

  const fetchFits = useCallback(async () => {
    if (!user) {
      setState({ data: null, loading: false, error: null });
      return;
    }
    setState((prev) => ({ ...prev, loading: !prev.data, error: null }));
    try {
      const res = await api.get('/recommends/fits-me', { params: { limit } });
      const payload = res.data?.data ?? res.data;
      const items: unknown[] = Array.isArray(payload?.items) ? payload.items : [];
      const picks: FitPick[] = [];
      for (const raw of items) {
        const it = raw as { product?: ApiProduct; fit?: { bestSize?: string } };
        if (!it?.product) continue;
        const size = it.fit?.bestSize;
        picks.push({ product: it.product, bestSize: size && size !== 'Unknown' ? size : undefined });
      }
      setState({ data: picks, loading: false, error: null });
    } catch (err: unknown) {
      // Older backends have no /fits-me: the row just stays hidden.
      const message = err instanceof Error ? err.message : 'Failed to fetch fits';
      setState({ data: [], loading: false, error: message });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, limit]);

  useEffect(() => {
    fetchFits();
  }, [fetchFits]);

  return { picks: state.data ?? [], loading: state.loading, error: state.error, refetch: fetchFits };
}
