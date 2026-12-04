'use client';

import { productHref } from '@/lib/product-link';
import React, { useState, useEffect, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useApp } from '@/context/AppContext';
import { ProductCard } from '@/components/ProductCard';
import { StylistStores } from '@/components/StylistStores';
import { useProducts } from '@/hooks/useProducts';
import { useVendors } from '@/hooks/useVendors';
import { getProductName, getProductImage, getProductPrice,
  getPriceUnit, getProductOriginalPrice, getProductTag, hasDiscount } from '@/lib/api-types';
import type { ApiProduct } from '@/lib/api-types';
import { useTrackEvent } from '@/hooks/useTrackEvent';
import { useAskFashion, useTrendingProducts } from '@/hooks/useRecommendations';
import { useAskConversations } from '@/hooks/useAskConversations';
import { AskHistorySheet } from '@/components/AskHistorySheet';
import { Markdown } from '@/components/Markdown';
import {
  Search,
  SearchX,
  List,
  Clock,
  PenLine,
  ChevronRight,
  Star,
  Wand2,
} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
// ─── Helpers ──────────────────────────────────────────────────
function darkenHex(hex: string, amount: number = 0.65): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.substring(0, 2), 16);
  const g = parseInt(clean.substring(2, 4), 16);
  const b = parseInt(clean.substring(4, 6), 16);
  const dr = Math.round(r * (1 - amount));
  const dg = Math.round(g * (1 - amount));
  const db = Math.round(b * (1 - amount));
  return `#${dr.toString(16).padStart(2, '0')}${dg.toString(16).padStart(2, '0')}${db.toString(16).padStart(2, '0')}`;
}

// ─── Vendor data — use live vendors ───────────────────────────

function SearchContent() {
  const searchParams = useSearchParams();
  const urlQuery = searchParams.get('q') || '';

  // The live search term.
  //
  // It used to read straight off the URL. Submitting a search while already
  // on this page dispatches an event, the page pushes /search?q=<new>, and
  // the term was expected to come back round through useSearchParams — but it
  // did not, so every search after the first one refetched the first term.
  // The request in the network tab still said ?search=dress however many
  // times you searched for something else.
  //
  // Holding it in state removes that round trip from the path that matters.
  // The URL is still updated, so the page stays shareable and back/forward
  // still work; it is just no longer the thing the results depend on.
  const [query, setQuery] = useState(urlQuery);

  // Keep up with the URL changing underneath us — arriving from another page,
  // or the back button. Adjusting state during render rather than in an
  // effect is React's own recipe for this, and avoids a wasted pass.
  //
  // The comparison is against the last URL we SAW, not against `query`.
  // Comparing with `query` would mean a URL that has not caught up yet looks
  // like a fresh change and snaps the term back to the previous search — the
  // very bug being fixed. So nothing but this block may set lastUrlQuery.
  const [lastUrlQuery, setLastUrlQuery] = useState(urlQuery);
  if (urlQuery !== lastUrlQuery) {
    setLastUrlQuery(urlQuery);
    setQuery(urlQuery);
  }
  const { wishlist, toggleWishlist, gender, user } = useApp();
  const trackEvent = useTrackEvent();
  const {
    ask, response: aiResponse, loading: aiLoading, error: aiError, reset: resetAI,
    history: chatHistory, conversationId, resume: resumeConversation,
  } = useAskFashion();

  // The clock button: saved stylist conversations. The list is fetched each
  // time the sheet opens, so a thread saved a moment ago is already in it.
  const [historyOpen, setHistoryOpen] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const {
    conversations, loading: historyLoading, error: historyError,
    load: loadConversation, remove: removeConversation, removeAll: removeAllConversations,
  } = useAskConversations(historyOpen && !!user);

  // Toggle: 'search' for product results, 'ai' for AI response
  const [viewMode, setViewMode] = useState<'search' | 'ai'>('search');
  const [showSteps, setShowSteps] = useState(false);

  // Which query the AI thread is actually about.
  //
  // The gate used to be `chatHistory.length === 0`, so the first question
  // ever asked was the only one: after that the history was never empty, and
  // switching to AI mode on a NEW search showed the previous answer and never
  // asked about what you had just typed.
  //
  // Still only on switching to AI mode, not on every search — /ask is an LLM
  // call, and firing it for every search anyone runs would be real money.
  const [askedFor, setAskedFor] = useState<string | null>(null);
  const askIsStale = Boolean(query) && askedFor !== query;

  const askAbout = (q: string) => {
    // Clear the previous thread first: it was about a different question, and
    // leaving it above the new answer reads as one conversation.
    if (askedFor !== null) resetAI();
    setAskedFor(q);
    ask(q);
  };

  const handleSetViewMode = (mode: 'search' | 'ai') => {
    setViewMode(mode);
    if (mode === 'ai' && query && askedFor !== query) {
      askAbout(query);
    }
  };

  // Pick a saved thread back up: it becomes the thread on the page, in AI
  // mode, and the next question continues it. Recorded as the question the
  // thread is "about" so the stale-thread banner does not fire on it - the
  // reader chose this thread knowingly - and no LLM call is made.
  const openConversation = async (id: string) => {
    setOpeningId(id);
    const conversation = await loadConversation(id);
    setOpeningId(null);
    if (!conversation) return;
    resumeConversation(conversation);
    setAskedFor(query || conversation.title);
    setViewMode('ai');
    setHistoryOpen(false);
  };

  const startNewConversation = () => {
    resetAI();
    setAskedFor(null);
    setViewMode('ai');
    setHistoryOpen(false);
  };

  const deleteConversation = (id: string) => {
    void removeConversation(id);
    // Deleting the thread that is open on the page: the next question must
    // start a new one rather than append to a thread that no longer exists.
    if (id === conversationId) {
      resetAI();
      setAskedFor(null);
    }
  };

  const clearConversations = () => {
    void removeAllConversations();
    resetAI();
    setAskedFor(null);
  };


  const { products: allProducts, loading: productsLoading } = useProducts({ search: query || undefined, size: 50 });
  // Vendors reflect the same search as the items: matched by their own fields
  // or by having products that match the query.
  const { vendors: allVendors, loading: vendorsLoading } = useVendors({ limit: 6, search: query || undefined });

  // Track the search once its results have settled, with how many came back.
  // The count is what lets the platform see demand nobody is supplying: a
  // term searched often that returns nothing. One event per query.
  const trackedQueryRef = React.useRef<string | null>(null);
  useEffect(() => {
    if (!query || productsLoading || vendorsLoading) return;
    if (trackedQueryRef.current === query) return;
    trackedQueryRef.current = query;
    trackEvent({
      eventType: 'search',
      metadata: { query, results: allProducts.length, vendors: allVendors.length },
      context: { surface: 'search_page' },
    });
  }, [query, productsLoading, vendorsLoading]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Fallback pool for zero-result searches ──────────────────
  // When the exact query returns nothing we never leave the user on a blank
  // screen: show a clearly-labelled "you might also like" set from trending,
  // with an unfiltered product listing as a guaranteed backup.
  const audience = gender === 'male' ? 'men' : 'women';
  const { products: browsePool } = useProducts({ size: 20, audience });
  const { items: trendingItems } = useTrendingProducts(12);
  const trendingProducts = trendingItems
    .map((i) => i.product)
    .filter((p): p is ApiProduct => !!p);
  const fallbackProducts: ApiProduct[] = (trendingProducts.length > 0 ? trendingProducts : browsePool).slice(0, 12);

  // Map vendors for display
  const DEMO_VENDORS = allVendors.slice(0, 6).map((v) => ({
    id: v._id,
    name: v.business_name,
    rating: v.average_rating ?? 0,
    reviews: v.total_ratings ?? 0,
    image: v.cover_image_url || '/image/bespoke-agbada-orange.webp',
    logoImage: v.business_logo_url,
    logoInitials: v.business_name.slice(0, 2).toUpperCase(),
    themeColor: v.theme_color || '#2C1810',
  }));

  const filteredProducts = allProducts;

  // ═══════════════════════════════════════════════════════════
  //  SEARCH RESULTS VIEW
  // ═══════════════════════════════════════════════════════════
  const renderProductGrid = (products: ApiProduct[]) => (
    <div className="grid grid-cols-2 lg:grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3 lg:gap-5">
      {products.map((product) => (
        <ProductCard
          key={product._id}
          id={product._id}
          href={productHref(product)}
          imageUrl={getProductImage(product)}
          title={getProductName(product)}
          brand={typeof product.business === 'object' ? product.business?.business_name ?? '' : ''}
          price={getProductPrice(product)}
          priceUnit={getPriceUnit(product)}
          originalPrice={hasDiscount(product) ? getProductOriginalPrice(product) : undefined}
          tag={getProductTag(product)}
          isFavorite={wishlist.includes(product._id)}
          onFavoriteToggle={(id) => toggleWishlist(id as string)}
        />
      ))}
    </div>
  );

  const renderSearchResults = () => (
    <div className="animate-fade-in flex flex-col" style={{ gap: '32px' }}>
      {/* Vendor Results — only shown when the search matches vendors */}
      {(vendorsLoading || DEMO_VENDORS.length > 0) && (
      <div>
        <h2 style={{ fontSize: '14px', fontWeight: 800, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '16px' }}>
          Vendors Results
        </h2>
        <div className="flex overflow-x-auto hide-scrollbar" style={{ gap: '16px', paddingBottom: '4px' }}>
          {DEMO_VENDORS.map((vendor) => {
            const tcClean2 = vendor.themeColor.replace('#', '');
            const tcR2 = parseInt(tcClean2.substring(0, 2), 16);
            const tcG2 = parseInt(tcClean2.substring(2, 4), 16);
            const tcB2 = parseInt(tcClean2.substring(4, 6), 16);
            const brightness2 = (tcR2 * 299 + tcG2 * 587 + tcB2 * 114) / 1000;
            const isLightTheme2 = brightness2 > 180;

            const bgThemeColor = isLightTheme2 ? darkenHex(vendor.themeColor, 0.05) : darkenHex(vendor.themeColor, 0.70);
            const textColor = isLightTheme2 ? '#1a1a1a' : '#ffffff';
            const secondaryColor = isLightTheme2 ? 'rgba(26,26,26,0.85)' : 'rgba(255,255,255,0.85)';
            const tertiaryColor = isLightTheme2 ? 'rgba(26,26,26,0.6)' : 'rgba(255,255,255,0.6)';

            return (
              <Link
                key={vendor.id}
                href={`/vendor/${vendor.id}`}
                className="flex flex-col flex-shrink-0 transition-transform hover:-translate-y-1"
                style={{
                  width: '170px',
                  textDecoration: 'none',
                  borderRadius: '20px',
                  boxShadow: '0 4px 18px rgba(0,0,0,0.06)',
                  overflow: 'hidden',
                  background: 'transparent',
                }}
              >
                {/* Vendor image wrapper */}
                <div className="relative w-full overflow-visible bg-[var(--bg-surface-elevated)]" style={{ height: '110px' }}>
                  <Image
                    src={vendor.image}
                    alt={vendor.name}
                    fill
                    style={{
                      objectFit: 'cover',
                      borderTopLeftRadius: '20px',
                      borderTopRightRadius: '20px',
                    }}
                    sizes="170px"
                  />
                  
                  {/* Logo overlay */}
                  <div
                    className="absolute flex items-center justify-center overflow-hidden"
                    style={{ width: '44px', height: '44px', borderRadius: '50%', background: 'var(--bg-base)', border: '3px solid var(--bg-base)', boxShadow: '0 4px 12px rgba(0,0,0,0.12)', bottom: '-22px', left: '50%', transform: 'translateX(-50%)', zIndex: 10 }}
                  >
                    {vendor.logoImage ? (
                      <div className="relative w-full h-full">
                        <Image src={vendor.logoImage} alt={vendor.name} fill style={{ objectFit: 'cover' }} sizes="44px" />
                      </div>
                    ) : (
                      <span style={{ fontSize: '11px', fontWeight: 900, color: vendor.themeColor, fontFamily: 'Outfit, sans-serif' }}>
                        {vendor.logoInitials}
                      </span>
                    )}
                  </div>
                </div>

                {/* Vendor info bottom container (with the theme color) */}
                <div
                  className="text-center flex flex-col items-center"
                  style={{
                    background: bgThemeColor,
                    padding: '28px 12px 14px',
                    borderBottomLeftRadius: '20px',
                    borderBottomRightRadius: '20px',
                    gap: '4px',
                  }}
                >
                  <p
                    style={{
                      fontSize: '11px',
                      fontWeight: 800,
                      color: textColor,
                      textTransform: 'uppercase',
                      letterSpacing: '0.05em',
                      fontFamily: 'Outfit, sans-serif',
                      margin: 0,
                    }}
                  >
                    {vendor.name}
                  </p>
                  <div className="flex items-center justify-center" style={{ gap: '4px' }}>
                    <span
                      style={{
                        fontSize: '11px',
                        fontWeight: 700,
                        color: secondaryColor,
                        fontFamily: 'Outfit, sans-serif',
                      }}
                    >
                      {vendor.rating}
                    </span>
                    <Star size={10} color="#D4AF37" fill="#D4AF37" />
                    <span
                      style={{
                        fontSize: '10px',
                        fontWeight: 500,
                        color: tertiaryColor,
                        fontFamily: 'Outfit, sans-serif',
                      }}
                    >
                      ({vendor.reviews})
                    </span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      </div>
      )}

      {/* Item Results */}
      <div>
        <h2 style={{ fontSize: '14px', fontWeight: 800, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '16px' }}>
          Item Results
        </h2>

        {productsLoading ? (
          /* Loading skeleton */
          <div className="grid grid-cols-2 lg:grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-3 lg:gap-5">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="flex flex-col animate-pulse" style={{ gap: '10px' }}>
                <div style={{ aspectRatio: '214/264', borderRadius: '16px', background: 'var(--bg-surface-elevated)' }} />
                <div style={{ height: '11px', width: '60%', borderRadius: '6px', background: 'var(--bg-surface-elevated)' }} />
                <div style={{ height: '13px', width: '80%', borderRadius: '6px', background: 'var(--bg-surface-elevated)' }} />
              </div>
            ))}
          </div>
        ) : filteredProducts.length > 0 ? (
          renderProductGrid(filteredProducts)
        ) : (
          /* No exact matches — never leave a blank screen */
          <div className="flex flex-col" style={{ gap: '28px' }}>
            <div
              className="flex flex-col items-center text-center"
              style={{ padding: '28px 24px', gap: '12px', borderRadius: '20px', background: 'var(--bg-surface-elevated)', border: '1px solid var(--border-glass)' }}
            >
              <SearchX size={28} color="var(--brand-brown)" strokeWidth={1.5} />
              <div className="flex flex-col" style={{ gap: '4px' }}>
                <p style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-primary)' }}>
                  No exact matches for &ldquo;{query}&rdquo;
                </p>
                <p style={{ fontSize: '12.5px', color: 'var(--text-muted)', lineHeight: 1.6, maxWidth: '360px' }}>
                  We couldn&apos;t find items matching that exactly. Try our AI stylist for a smarter search, or explore the picks below.
                </p>
              </div>
              <button
                onClick={() => handleSetViewMode('ai')}
                className="inline-flex items-center transition-all hover:opacity-90 active:scale-[0.98]"
                style={{ marginTop: '4px', padding: '11px 22px', borderRadius: '100px', background: 'var(--brand-fill)', color: 'var(--brand-fill-text)', fontSize: '12px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', border: 'none', cursor: 'pointer', gap: '8px' }}
              >
                <Wand2 size={14} />
                Ask the stylist
              </button>
            </div>

            {/* Labelled fallback — clearly separated from real matches */}
            {fallbackProducts.length > 0 && (
              <div>
                <h3 style={{ fontSize: '13px', fontWeight: 800, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '14px' }}>
                  You might also like
                </h3>
                {renderProductGrid(fallbackProducts)}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  // ═════════════════════════════════════════════════════════
  //  AI / ASK RESPONSE VIEW (Chat Thread)
  // ═════════════════════════════════════════════════════════
  const chatEndRef = React.useRef<HTMLDivElement>(null);

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatHistory.length, aiLoading]);

  // Listen for search submissions from the bottom bar (CustomerShell)
  useEffect(() => {
    const handleShellSearch = (e: Event) => {
      const query = (e as CustomEvent).detail as string;
      if (!query) return;
      if (viewMode === 'ai') {
        // AI mode: send to Ask. Record the question too, or the stale-thread
        // banner fires on the answer that is about to arrive.
        setQuery(query);
        setAskedFor(query);
        ask(query);
        window.history.pushState(null, '', `/search?q=${encodeURIComponent(query)}`);
      } else {
        // Drive the results from state, and keep the URL in step so the
        // search is still shareable.
        //
        // NOT router.push. Measured on production: a router.push that changes
        // only the search params of the route already open never commits -
        // no pushState, URL unchanged - and the next navigation makes Next
        // fall back to a hard document reload, landing back on the previous
        // term and wiping the correct results. That reload was the "every
        // search refreshes the page" report. The native History API is what
        // Next documents for exactly this case: it updates the URL in place,
        // useSearchParams follows it, nothing is fetched and nothing
        // transitions.
        setQuery(query);
        window.history.pushState(null, '', `/search?q=${encodeURIComponent(query)}`);
      }
    };
    window.addEventListener('shell-search', handleShellSearch);
    return () => window.removeEventListener('shell-search', handleShellSearch);
  }, [viewMode, ask]);

  const renderAIResponse = () => {
    const aiProducts = aiResponse?.products ?? [];
    const hasHistory = chatHistory.length > 0;

    return (
      <div className="flex flex-col h-full" style={{ minHeight: '60vh' }}>
        {/* Chat messages area */}
        <div className="flex-1 overflow-y-auto" style={{ paddingBottom: '16px' }}>
          {/* The thread below answers an earlier search. Say so and offer to
              ask again, rather than presenting it as the answer to this one —
              and rather than firing an LLM call nobody asked for. */}
          {askIsStale && hasHistory && !aiLoading && (
            <div
              className="animate-fade-in mx-auto flex flex-wrap items-center"
              style={{
                gap: '10px', maxWidth: '800px', marginBottom: '16px',
                padding: '12px 14px', borderRadius: '12px',
                border: '1px solid var(--border-glass)',
                background: 'var(--bg-surface-elevated)',
              }}
            >
              <p style={{ fontSize: '13px', color: 'var(--text-muted)', margin: 0, flex: 1, minWidth: '180px' }}>
                This answer is about an earlier search.
              </p>
              <button
                onClick={() => askAbout(query)}
                style={{
                  fontSize: '13px', fontWeight: 700, color: '#D4AF37',
                  background: 'none', border: 'none', cursor: 'pointer',
                  textDecoration: 'underline', padding: 0,
                }}
              >
                Ask about &ldquo;{query}&rdquo;
              </button>
            </div>
          )}

          {/* Empty state */}
          {!hasHistory && !aiLoading && (
            <div className="flex flex-col items-center justify-center" style={{ gap: '12px', padding: '60px 20px' }}>
              <PenLine size={24} color="#D4AF37" />
              <p style={{ fontSize: '14px', color: 'var(--text-muted)', textAlign: 'center' }}>
                Ask me anything about fashion!<br />
                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>e.g. &quot;Show me agbada styles under 100k&quot;</span>
              </p>
            </div>
          )}

          {/* Conversation thread */}
          {hasHistory && (
            <div className="flex flex-col mx-auto w-full" style={{ gap: '20px', maxWidth: '800px' }}>
              {chatHistory.map((msg, idx) => (
                <div
                  key={idx}
                  className="animate-fade-in"
                  style={{
                    alignSelf: msg.role === 'user' ? 'flex-end' : 'flex-start',
                    maxWidth: msg.role === 'user' ? '85%' : '95%',
                  }}
                >
                  {msg.role === 'user' ? (
                    /* User message bubble */
                    <div style={{
                      background: 'var(--brand-fill)',
                      color: 'var(--brand-fill-text)',
                      padding: '12px 18px',
                      borderRadius: '20px 20px 4px 20px',
                      fontSize: '14px',
                      lineHeight: 1.6,
                    }}>
                      {msg.content}
                    </div>
                  ) : (
                    /* Assistant message */
                    <div style={{
                      background: 'var(--bg-surface-elevated)',
                      padding: '14px 18px',
                      borderRadius: '20px 20px 20px 4px',
                      fontSize: '14px',
                      lineHeight: 1.75,
                      color: 'var(--text-secondary)',
                      border: '1px solid var(--border-glass)',
                    }}>
                      <Markdown content={msg.content} />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Loading indicator */}
          {aiLoading && (
            <div className="animate-fade-in flex items-center" style={{ gap: '8px', padding: '16px 0', maxWidth: '800px', margin: '0 auto' }}>
              <div className="w-2 h-2 rounded-full bg-[#D4AF37] animate-bounce" style={{ animationDelay: '0ms' }} />
              <div className="w-2 h-2 rounded-full bg-[#D4AF37] animate-bounce" style={{ animationDelay: '150ms' }} />
              <div className="w-2 h-2 rounded-full bg-[#D4AF37] animate-bounce" style={{ animationDelay: '300ms' }} />
              <span style={{ fontSize: '13px', color: 'var(--text-muted)', marginLeft: '4px' }}>Thinking...</span>
            </div>
          )}

          {/* Error */}
          {aiError && (
            <div className="animate-fade-in flex items-center" style={{ gap: '8px', padding: '12px 0', maxWidth: '800px', margin: '0 auto' }}>
              <p style={{ fontSize: '14px', color: '#CC3333' }}>{aiError}</p>
              <button
                onClick={() => { resetAI(); setAskedFor(null); }}
                style={{ fontSize: '13px', color: '#D4AF37', fontWeight: 600, background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline' }}
              >
                Retry
              </button>
            </div>
          )}

          {/* Products from latest response */}
          {aiProducts.length > 0 && !aiLoading && (
            <div className="animate-fade-in mx-auto w-full" style={{ maxWidth: '800px', marginTop: '16px' }}>
              <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '12px' }}>
                Recommended for you
              </h3>
              <div className="flex overflow-x-auto hide-scrollbar" style={{ gap: '14px', paddingBottom: '4px' }}>
                {aiProducts.map((item: any) => {
                  const product = item.product || item;
                  const productId = product._id || item.itemId;
                  return (
                    <div key={productId} style={{ minWidth: '160px', maxWidth: '180px', flexShrink: 0 }}>
                      <ProductCard
                        id={productId}
                        imageUrl={getProductImage(product)}
                        title={getProductName(product)}
                        brand={typeof product.business === 'object' ? product.business?.business_name ?? '' : ''}
                        price={getProductPrice(product)}
                        priceUnit={getPriceUnit(product)}
                        originalPrice={hasDiscount(product) ? getProductOriginalPrice(product) : undefined}
                        tag={getProductTag(product)}
                        isFavorite={wishlist.includes(productId)}
                        onFavoriteToggle={(id) => toggleWishlist(id as string)}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {!aiLoading && <StylistStores stores={aiResponse?.stores} />}

          <div ref={chatEndRef} />
        </div>
      </div>
    );
  };

  // ═══════════════════════════════════════════════════════════
  //  RENDER
  // ═══════════════════════════════════════════════════════════
  return (
    <div className="flex flex-col min-h-[80vh] py-4 lg:py-6 animate-fade-in">
      {/* ─── Top Bar ─────────────────────────────────────────── */}
      <div className="flex items-center justify-between" style={{ marginBottom: '28px' }}>
        {/* History icon — saved stylist conversations */}
        <button
          onClick={() => setHistoryOpen(true)}
          aria-label="Your conversations"
          className="flex items-center justify-center transition-all hover:bg-[var(--bg-surface-elevated)] active:scale-90"
          style={{ width: '42px', height: '42px', borderRadius: '50%', border: '1px solid var(--border-glass)', background: 'var(--bg-base)', cursor: 'pointer' }}
        >
          <Clock size={18} color="var(--text-primary)" />
        </button>

        {/* Toggle: Search / AI */}
        <div className="flex items-center" style={{ gap: '0', borderRadius: '12px', border: '1px solid var(--border-glass)', overflow: 'hidden', background: 'var(--bg-base)' }}>
          <button
            onClick={() => handleSetViewMode('search')}
            className="flex items-center justify-center transition-all"
            style={{
              width: '44px',
              height: '38px',
              background: viewMode === 'search' ? 'var(--brand-fill)' : 'transparent',
              border: 'none',
              cursor: 'pointer',
            }}
          >
            <Search size={16} color={viewMode === 'search' ? 'var(--brand-fill-text)' : 'var(--text-muted)'} />
          </button>
          <button
            onClick={() => handleSetViewMode('ai')}
            className="flex items-center justify-center transition-all"
            style={{
              width: '44px',
              height: '38px',
              background: viewMode === 'ai' ? 'var(--brand-fill)' : 'transparent',
              border: 'none',
              cursor: 'pointer',
            }}
          >
            <List size={16} color={viewMode === 'ai' ? 'var(--brand-fill-text)' : 'var(--text-muted)'} />
          </button>
        </div>

        {/* Compose icon — new conversation */}
        <button
          onClick={() => { resetAI(); setAskedFor(null); }}
          className="flex items-center justify-center transition-all hover:bg-[var(--bg-surface-elevated)] active:scale-90"
          style={{ width: '42px', height: '42px', borderRadius: '50%', border: '1px solid var(--border-glass)', background: 'var(--bg-base)', cursor: 'pointer' }}
        >
          <PenLine size={18} color="var(--text-primary)" />
        </button>
      </div>

      <AskHistorySheet
        isOpen={historyOpen}
        onClose={() => setHistoryOpen(false)}
        conversations={conversations}
        loading={historyLoading}
        error={historyError}
        activeId={conversationId}
        openingId={openingId}
        signedIn={!!user}
        onSelect={(id) => { void openConversation(id); }}
        onDelete={deleteConversation}
        onClearAll={clearConversations}
        onNew={startNewConversation}
      />

      {/* ─── Content ─────────────────────────────────────────── */}
      <div className="flex-1 flex flex-col items-center" style={{ paddingBottom: '20px' }}>
        <div className="w-full" style={{ maxWidth: viewMode === 'ai' ? '800px' : undefined }}>
          {!query && !(viewMode === 'ai' && (chatHistory.length > 0 || aiLoading)) ? (
            /* ─── Suggestions — shown when no query yet, unless a thread is
                   open. A conversation resumed from the history sheet lives
                   in state, not the URL: on mobile you reach /search with no
                   ?q= at all, and the thread was being hidden behind this. ─── */
            <div className="flex flex-col items-center animate-fade-in" style={{ gap: '32px', paddingTop: '40px' }}>
              <div className="flex flex-col items-center" style={{ gap: '8px' }}>
                <Wand2 size={28} color="#D4AF37" strokeWidth={1.5} />
                <h2 style={{ fontSize: '18px', fontWeight: 800, color: 'var(--text-primary)', textAlign: 'center' }}>
                  What are you looking for?
                </h2>
                <p style={{ fontSize: '13px', color: 'var(--text-muted)', textAlign: 'center', maxWidth: '300px' }}>
                  Search for products or ask our AI stylist anything about fashion
                </p>
              </div>

              <div className="flex flex-col w-full" style={{ gap: '12px', maxWidth: '400px' }}>
                <span style={{ fontSize: '11px', fontWeight: 800, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                  Try asking
                </span>
                {[
                  "A comfortable wedding attire for hot weather",
                  "Show me red dresses under 50k",
                  "Cargo pants",
                  "Silk agbada for a naming ceremony",
                  "Ankara styles for a date night",
                ].map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => {
                      setQuery(suggestion);
                      // Same reason as the listener above: a same-route
                      // router.push hangs here; the History API does not.
                      window.history.pushState(null, '', `/search?q=${encodeURIComponent(suggestion)}`);
                    }}
                    className="flex items-center transition-colors text-left"
                    style={{
                      padding: '14px 20px',
                      gap: '12px',
                      background: 'var(--bg-surface-elevated)',
                      borderRadius: '16px',
                      border: '1px solid var(--border-glass)',
                      cursor: 'pointer',
                      fontSize: '13px',
                      fontWeight: 600,
                      color: 'var(--text-primary)',
                    }}
                  >
                    <Search size={14} color="var(--text-muted)" className="flex-shrink-0" />
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            viewMode === 'search' ? renderSearchResults() : renderAIResponse()
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Page Export ──────────────────────────────────────────────
export default function SearchPage() {
  return (
    <Suspense fallback={
      <div className="min-h-[50vh] flex items-center justify-center">
        <span className="w-8 h-8 rounded-full border-2 border-[var(--border-glass)] border-t-[var(--brand-brown)] animate-spin"></span>
      </div>
    }>
      <SearchContent />
    </Suspense>
  );
}
