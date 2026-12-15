'use client';

import React, { useState, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { guardedLeave } from '@/lib/leave-guard';
import { landPicture, watchCardPresses } from '@/lib/peek';
import { watchPictures } from '@/lib/picture-fade';
import Link from 'next/link';
import { useApp } from '@/context/AppContext';
import { Footer } from '@/components/Footer';
import { QlozetLogo } from '@/components/QlozetLogo';
import { 
  Home, 
  Compass, 
  Sparkles, 
  Heart, 
  ShoppingCart, 
  User, 
  Search, 
  X,
  LogOut,
  ArrowRight,
  Image as ImageIcon,
  Scissors,
  Package,
  ChevronDown,
  Wand2,
  LayoutGrid
} from 'lucide-react';

// Same width as Tailwind's `lg`, where the two layouts swap.
const DESKTOP = '(min-width: 1024px)';
const watchDesktop = (onChange: () => void) => {
  const query = window.matchMedia(DESKTOP);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};

/**
 * Which of the two layouts should hold the page. The server can't know, so
 * the first paint has both (CSS hides one); from then on only the layout on
 * screen does, or every page would load and fetch twice. A layout that has
 * been shown keeps its page, so turning a tablet and back loses nothing.
 */
function usePageSlots() {
  const desktop = useSyncExternalStore<boolean | null>(
    watchDesktop,
    () => window.matchMedia(DESKTOP).matches,
    () => null,
  );
  const [shown, setShown] = useState({ mobile: false, desktop: false });
  if (desktop === true && !shown.desktop) setShown({ ...shown, desktop: true });
  if (desktop === false && !shown.mobile) setShown({ ...shown, mobile: true });
  return {
    mobile: desktop !== true || shown.mobile,
    desktop: desktop !== false || shown.desktop,
  };
}

/** The main tabs. Each keeps its place: leave Home halfway down, come back to it there. */
const TABS = new Set(['/', '/discover', '/bespoke', '/cart', '/wishlist', '/profile']);

/**
 * The page scrolls inside its own box on desktop and inside <body> on phones.
 * The browser looks after neither: a new page opened part-way down, or slid
 * there, and Back lost its place. New pages start at the top; Back, Forward
 * and the main tabs go back to where they were. Returns a way to glide to the
 * top, for tapping the tab that is already open.
 */
function usePageScroll(box: React.RefObject<HTMLDivElement | null>, pathname: string) {
  const places = useRef(new Map<string, number>());
  const goingBackTo = useRef<string | null>(null);

  useEffect(() => {
    const onPop = () => {
      goingBackTo.current = window.location.pathname;
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useLayoutEffect(() => {
    const seen = places.current;
    const keep = goingBackTo.current === pathname || TABS.has(pathname);
    const top = keep ? (seen.get(pathname) ?? 0) : 0;
    goingBackTo.current = null;
    const scrollers = [box.current, document.body].filter((el) => el !== null);
    // 'instant', because <body> is set to scroll smoothly.
    const put = () => {
      for (const el of scrollers) el.scrollTo({ top, behavior: 'instant' });
    };
    put();

    // A page still filling in can be too short for its place at first: keep
    // trying for a moment, until it fits or the person scrolls themselves.
    // Meanwhile the clipped positions aren't taken as the new place.
    let settling = top > 0;
    let frames = 0;
    let frame = 0;
    const stop = () => {
      settling = false;
      cancelAnimationFrame(frame);
    };
    const settle = () => {
      if (!settling) return;
      const there = scrollers.some((el) => Math.abs(el.scrollTop - top) <= 1);
      if (there || ++frames > 45) return stop();
      put();
      frame = requestAnimationFrame(settle);
    };
    if (settling) frame = requestAnimationFrame(settle);
    const byHand = ['wheel', 'touchstart', 'keydown', 'mousedown'] as const;
    for (const type of byHand) window.addEventListener(type, stop, { passive: true });

    const onScroll = (e: Event) => {
      if (settling) return;
      const el = e.currentTarget as HTMLElement;
      seen.set(pathname, el.scrollTop);
    };
    for (const el of scrollers) el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      stop();
      for (const type of byHand) window.removeEventListener(type, stop);
      for (const el of scrollers) el.removeEventListener('scroll', onScroll);
    };
  }, [box, pathname]);

  return () => {
    for (const el of [box.current, document.body]) el?.scrollTo({ top: 0, behavior: 'smooth' });
  };
}

interface CustomerShellProps {
  children: React.ReactNode;
}

const SEARCH_SUGGESTIONS = [
  "A comfortable wedding attire hot weather",
  "Cargo pants",
  "Silk agbada"
];

export const CustomerShell: React.FC<CustomerShellProps> = ({ children }) => {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout, cart, gender, setGender } = useApp();
  const slots = usePageSlots();

  useEffect(watchCardPresses, []);
  useEffect(watchPictures, []);

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  // Tapped the round search button on this page: it grows into the bar
  // right away, before /search arrives.
  const [searchOpeningOn, setSearchOpeningOn] = useState<string | null>(null);
  const [isSearchFocused, setIsSearchFocused] = useState(false);

  // Track top search visibility on Home page gender selection screen
  const [isTopSearchVisible, setIsTopSearchVisible] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const toTop = usePageScroll(scrollContainerRef, pathname);
  // Tapping the tab that is already open takes the page back to its top.
  const topIfHere = (href: string) => (e: React.MouseEvent) => {
    if (pathname !== href) return;
    e.preventDefault();
    toTop();
  };
  // After the scroll is in place, so the picture flies to where things are.
  useEffect(() => landPicture(pathname), [pathname]);

  useEffect(() => {
    if (pathname !== '/') {
      setIsTopSearchVisible(false);
      return;
    }

    let observer: IntersectionObserver | null = null;
    let timeoutId: NodeJS.Timeout | null = null;

    const setupObserver = () => {
      const container = scrollContainerRef.current;
      // The page can be in BOTH the mobile and desktop layout branches (see
      // usePageSlots), so #homepage-top-search can exist twice. getElementById would
      // return the first (mobile) copy, which is display:none on desktop and thus
      // never intersects. Query WITHIN the desktop scroll container to observe the
      // visible one.
      const el = container?.querySelector('#homepage-top-search') ?? null;
      if (el && container) {
        observer = new IntersectionObserver(
          ([entry]) => {
            setIsTopSearchVisible(entry.isIntersecting);
          },
          { 
            root: container,
            threshold: 0 
          }
        );
        observer.observe(el);
      } else {
        timeoutId = setTimeout(setupObserver, 100);
      }
    };

    setupObserver();

    return () => {
      if (observer) {
        observer.disconnect();
      }
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
    };
  }, [pathname]);

  const isAuthPage = pathname.startsWith('/auth');
  const isSearchPage = pathname.startsWith('/search');
  // Once a page arrives (or the push was dropped and you went elsewhere),
  // the bar follows the page again.
  if (searchOpeningOn !== null && searchOpeningOn !== pathname) setSearchOpeningOn(null);
  const searchOpen = isSearchPage || searchOpeningOn === pathname;
  const isStudio = pathname.startsWith('/bespoke/studio');
  // A store page: the old /vendor/<id> link or the store's /s/<address>.
  // It draws its own full-bleed, vendor-themed layout, so the shell steps back.
  const isVendorPage = pathname.startsWith('/vendor') || pathname.startsWith('/s/');
  // The old /products/<id> link or the product's /p/<name>-<code>.
  const isProductDetailPage = /^\/(products|p)\/[^/]+$/.test(pathname);

  const cartCount = cart.reduce((acc, item) => acc + item.quantity, 0);

  // Cart bounce animation on count change
  const prevCartCount = useRef(cartCount);
  const [cartBounce, setCartBounce] = useState(false);
  useEffect(() => {
    if (cartCount > prevCartCount.current) {
      setCartBounce(true);
      const t = setTimeout(() => setCartBounce(false), 400);
      return () => clearTimeout(t);
    }
    prevCartCount.current = cartCount;
  }, [cartCount]);

  if (isAuthPage) {
    return <div className="min-h-screen bg-[#F5F5F5] relative overflow-hidden">{children}</div>;
  }

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      if (isSearchPage) {
        // On search page: dispatch event so the page can route to search or AI
        window.dispatchEvent(new CustomEvent('shell-search', { detail: searchQuery.trim() }));
        setSearchQuery('');
      } else {
        guardedLeave(() => router.push(`/search?q=${encodeURIComponent(searchQuery)}`));
      }
      setIsSearchFocused(false);
    }
  };

  const handleSuggestionClick = (suggestion: string) => {
    setIsSearchFocused(false);
    if (isSearchPage) {
      // Same path as a typed search: a push to the route we are already on
      // does not reliably re-read the query, so the page is told directly.
      window.dispatchEvent(new CustomEvent('shell-search', { detail: suggestion }));
      setSearchQuery('');
      return;
    }
    setSearchQuery(suggestion);
    guardedLeave(() => router.push(`/search?q=${encodeURIComponent(suggestion)}`));
  };

  // Bottom tab items for mobile
  const mobileTabItems = [
    { href: '/', label: 'HOME', icon: Home, match: pathname === '/' },
    { href: '/discover', label: 'DISCOVER', icon: LayoutGrid, match: pathname.startsWith('/discover') },
    { href: '/bespoke', label: 'BESPOKE', icon: Scissors, match: pathname.startsWith('/bespoke') },
    { href: '/cart', label: 'CART', icon: ShoppingCart, match: pathname === '/cart' },
    { href: user ? '/profile' : '/auth/login', label: 'PROFILE', icon: User, match: pathname === '/profile' },
  ];


  return (
    <>
      {/* ═══════════════════════════════════════════════════════════════
          MOBILE LAYOUT (< lg)
          ═══════════════════════════════════════════════════════════════ */}
      <div
        className="lg:hidden flex flex-col min-h-screen font-body hide-scrollbar"
        style={{ background: 'var(--bg-surface)', color: 'var(--text-primary)' }}
      >
        
        {/* ── Mobile Top Bar ── */}
        {!isStudio && !isVendorPage && (
        <header
          className="flex items-center justify-between flex-shrink-0 sticky top-0 z-50 backdrop-blur-md"
          style={{ padding: '20px 20px 12px 20px', borderBottom: '1px solid var(--border-glass)', background: 'var(--bg-surface)' }}
        >
          {/* Left — Gender Toggle */}
          <button
            onClick={() => setGender(gender === 'male' ? 'female' : 'male')}
            className="flex items-center"
            style={{ gap: '4px', fontSize: '12px', fontWeight: 800, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}
          >
            {gender === 'male' ? 'MEN' : 'WOMEN'}
            <ChevronDown size={14} strokeWidth={2.5} />
          </button>

          {/* Center — QLOZET Logo */}
          <Link href="/" className="absolute left-1/2 -translate-x-1/2">
            <QlozetLogo width={42} color="var(--brand-fill)" />
          </Link>

          {/* Right — Action Icons */}
          <div className="flex items-center" style={{ gap: '16px' }}>
            <Link href="/wishlist" className="relative" style={{ color: 'var(--text-primary)' }}>
              <Heart size={20} strokeWidth={1.8} />
            </Link>
          </div>
        </header>
        )}

        {/* ── Mobile Content ── */}
        <main className="flex-1 overflow-y-auto hide-scrollbar" style={{ paddingBottom: isStudio || isVendorPage ? '0' : isSearchPage ? '140px' : '72px' }}>
          <div style={{ padding: isStudio || isVendorPage ? '0' : '24px 20px 20px 20px' }} data-page>
            {slots.mobile && children}
          </div>
          {!isSearchPage && !isStudio && !isVendorPage && (
            <div style={{ padding: '20px' }}>
              <Footer />
            </div>
          )}
        </main>

        {/* ── Search: one piece that is the round button on other pages and
             grows into the bar above the tab bar on /search (and shrinks
             back when you leave). The magnifier stays put; the field opens
             out around it. Tapped, it starts growing at once, before the
             page arrives. ── */}
        {!isStudio && (
        <div
          className="search-morph"
          data-open={searchOpen ? 'true' : 'false'}
          style={{
            position: 'fixed',
            zIndex: 50,
            bottom: searchOpen ? '84px' : '90px',
            right: searchOpen ? '12px' : '20px',
            width: searchOpen ? 'calc(100% - 24px)' : '52px',
            height: searchOpen ? '56px' : '52px',
            borderRadius: '50px',
            overflow: 'hidden',
            background: 'var(--bg-base)',
            boxShadow: searchOpen
              ? '0 4px 20px rgba(0,0,0,0.08), 0 1px 4px rgba(0,0,0,0.04)'
              : '0 4px 20px rgba(0,0,0,0.12), 0 1px 4px rgba(0,0,0,0.08)',
            border: '1px solid var(--border-glass)',
          }}
        >
          <form
            onSubmit={handleSearchSubmit}
            className="flex items-center"
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: 0,
              width: 'calc(100vw - 26px)',
              padding: '8px 8px 8px 16px',
              gap: '8px',
            }}
          >
            <Search
              size={18}
              strokeWidth={2}
              className="search-morph-icon flex-shrink-0"
              color={searchOpen ? '#AAAAAA' : 'var(--text-primary)'}
            />
            <div className="search-morph-field flex items-center flex-1" style={{ gap: '8px', minWidth: 0 }}>
              <input
                type="text"
                value={searchQuery}
                tabIndex={searchOpen ? 0 : -1}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Ask anything about fashion..."
                className="flex-1 bg-transparent border-none outline-none text-[14px] font-medium placeholder-[#999]"
                style={{ color: 'var(--text-primary)', backgroundColor: 'transparent', border: 'none', outline: 'none', boxShadow: 'none', WebkitAppearance: 'none', padding: 0, minWidth: 0 }}
              />
              {searchQuery && (
                <button type="button" tabIndex={searchOpen ? 0 : -1} onClick={() => setSearchQuery('')} className="flex-shrink-0" style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '4px' }}>
                  <X size={16} color="#AAAAAA" />
                </button>
              )}
              <button
                type="submit"
                tabIndex={searchOpen ? 0 : -1}
                className="flex items-center justify-center flex-shrink-0 transition-transform active:scale-90"
                style={{
                  width: '38px',
                  height: '38px',
                  borderRadius: '50%',
                  background: 'var(--brand-fill)',
                  border: 'none',
                  cursor: 'pointer',
                }}
              >
                <ArrowRight size={18} strokeWidth={2.5} color="var(--brand-fill-text)" />
              </button>
            </div>
          </form>
          {!searchOpen && (
            <button
              aria-label="Search"
              onClick={() => guardedLeave(() => {
                setSearchOpeningOn(pathname);
                router.push('/search');
              })}
              className="search-morph-tap"
              style={{ position: 'absolute', inset: 0, background: 'transparent', border: 'none', cursor: 'pointer' }}
            />
          )}
        </div>
        )}

        {/* ── Mobile Bottom Tab Bar ── */}
        {!isStudio && (
        <nav
          className="fixed bottom-0 left-0 right-0 z-50 flex items-center justify-around"
          style={{ height: '64px', borderRadius: '50px', margin: '0 12px 10px 12px', boxShadow: 'var(--shadow-md)', paddingBottom: 'env(safe-area-inset-bottom)', background: 'var(--bg-base)', border: '1px solid var(--border-glass)' }}
        >
          {mobileTabItems.map((tab) => {
            const IconComp = tab.icon;
            return (
              <Link
                key={tab.href + tab.label}
                href={tab.href}
                onClick={topIfHere(tab.href)}
                className="flex items-center justify-center"
                style={{ flex: 1, padding: '8px 0' }}
              >
                {/* Keyed on being open, so the icon pops each time its tab opens. */}
                <div
                  key={tab.match ? 'open' : 'closed'}
                  className={`relative flex items-center justify-center transition-transform active:scale-90${tab.match ? ' tab-pop' : ''}`}
                >
                  {tab.label === 'CART' && cartCount > 0 ? (
                    <div
                      className="flex items-center justify-center relative"
                      style={{
                        width: '40px',
                        height: '40px',
                        borderRadius: '50%',
                        background: 'var(--brand-fill)',
                        transition: 'transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1)',
                        transform: cartBounce ? 'scale(1.25)' : 'scale(1)',
                      }}
                    >
                      <ShoppingCart size={18} color="var(--brand-fill-text)" fill="var(--brand-fill-text)" strokeWidth={0} />
                      <span
                        className="absolute flex items-center justify-center font-bold"
                        style={{
                          top: '-4px', right: '-4px',
                          width: '16px', height: '16px',
                          borderRadius: '50%',
                          background: 'var(--brand-fill-text)',
                          fontSize: '9px',
                          color: 'var(--brand-fill)',
                          lineHeight: 1,
                          border: '2px solid var(--brand-fill)',
                        }}
                      >
                        {cartCount}
                      </span>
                    </div>
                  ) : (
                    <IconComp
                      size={24}
                      strokeWidth={tab.match ? 0 : 1.6}
                      fill={tab.match ? 'var(--brand-fill)' : 'none'}
                      color={tab.match ? 'var(--brand-fill)' : '#AAAAAA'}
                    />
                  )}
                </div>
              </Link>
            );
          })}
        </nav>
        )}
      </div>

      {/* ═══════════════════════════════════════════════════════════════
          DESKTOP LAYOUT (≥ lg) — unchanged
          ═══════════════════════════════════════════════════════════════ */}
      <div className="hidden lg:flex h-screen overflow-hidden font-body" style={{ padding: '24px 24px 24px 0', background: 'var(--bg-app)', color: 'var(--text-primary)' }}>
        
        {/* 1. SIDEBAR (Left Navigation) - On grey background */}
        <aside className="w-[100px] flex-shrink-0 flex flex-col items-center justify-between py-8" style={{ paddingTop: '32px', paddingBottom: '32px' }}>
          
          {/* Logo */}
          <Link href="/" className="flex items-center justify-center">
            <QlozetLogo width={46} color="var(--brand-fill)" />
          </Link>

          {/* Navigation Icons */}
          <nav className="flex flex-col gap-6">
            <Link 
              href="/" 
              onClick={topIfHere('/')}
              className={`p-3 rounded-2xl flex items-center justify-center transition-all ${pathname === '/' ? 'text-brand' : 'text-gray-400 hover:text-brand'}`}
            >
              <Home key={String(pathname === '/')} className={pathname === '/' ? 'tab-pop' : undefined} size={22} fill={pathname === '/' ? 'currentColor' : 'none'} strokeWidth={pathname === '/' ? 0 : 2} />
            </Link>
            
            <Link 
              href="/discover" 
              onClick={topIfHere('/discover')}
              className={`p-3 rounded-2xl flex items-center justify-center transition-all ${pathname.startsWith('/discover') ? 'text-brand' : 'text-gray-400 hover:text-brand'}`}
            >
              <LayoutGrid key={String(pathname.startsWith('/discover'))} className={pathname.startsWith('/discover') ? 'tab-pop' : undefined} size={22} fill={pathname.startsWith('/discover') ? 'currentColor' : 'none'} strokeWidth={pathname.startsWith('/discover') ? 0 : 2} />
            </Link>

            <Link 
              href="/bespoke" 
              onClick={topIfHere('/bespoke')}
              className={`p-3 rounded-2xl flex items-center justify-center transition-all ${pathname.startsWith('/bespoke') ? 'text-brand' : 'text-gray-400 hover:text-brand'}`}
            >
              <Scissors key={String(pathname.startsWith('/bespoke'))} className={pathname.startsWith('/bespoke') ? 'tab-pop' : undefined} size={22} fill={pathname.startsWith('/bespoke') ? 'currentColor' : 'none'} strokeWidth={pathname.startsWith('/bespoke') ? 0 : 2} />
            </Link>

            <Link 
              href="/wishlist" 
              onClick={topIfHere('/wishlist')}
              className={`p-3 rounded-2xl flex items-center justify-center transition-all ${pathname === '/wishlist' ? 'text-brand' : 'text-gray-400 hover:text-brand'}`}
            >
              <Heart key={String(pathname === '/wishlist')} className={pathname === '/wishlist' ? 'tab-pop' : undefined} size={22} fill={pathname === '/wishlist' ? 'currentColor' : 'none'} strokeWidth={pathname === '/wishlist' ? 0 : 2} />
            </Link>

            <Link 
              href="/cart" 
              onClick={topIfHere('/cart')}
              className="flex items-center justify-center transition-all"
              style={{ padding: '3px' }}
            >
              {cartCount > 0 ? (
                <div
                  className="flex items-center justify-center relative"
                  style={{
                    width: '42px',
                    height: '42px',
                    borderRadius: '50%',
                    background: 'var(--brand-fill)',
                    transition: 'transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1)',
                    transform: cartBounce ? 'scale(1.25)' : 'scale(1)',
                  }}
                >
                  <ShoppingCart size={20} color="var(--brand-fill-text)" fill="var(--brand-fill-text)" strokeWidth={0} />
                  <span
                    className="absolute flex items-center justify-center font-bold"
                    style={{
                      top: '-3px', right: '-3px',
                      width: '18px', height: '18px',
                      borderRadius: '50%',
                      background: 'var(--brand-fill-text)',
                      fontSize: '10px',
                      color: 'var(--brand-fill)',
                      lineHeight: 1,
                      border: '2px solid var(--brand-fill)',
                    }}
                  >
                    {cartCount}
                  </span>
                </div>
              ) : (
                <div key={String(pathname === '/cart')} className={`p-3${pathname === '/cart' ? ' tab-pop' : ''}`}>
                  <ShoppingCart size={22} fill={pathname === '/cart' ? 'currentColor' : 'none'} strokeWidth={pathname === '/cart' ? 0 : 2} color={pathname === '/cart' ? 'var(--brand-fill)' : '#9CA3AF'} />
                </div>
              )}
            </Link>
          </nav>

          {/* User Account / Profile */}
          <div className="flex flex-col gap-6 items-center">
            <Link 
              href={user ? '/profile' : '/auth/login'} 
              onClick={topIfHere('/profile')}
              className={`p-3 rounded-2xl flex items-center justify-center transition-all ${pathname === '/profile' ? 'text-brand' : 'text-gray-400 hover:text-brand'}`}
            >
              <User key={String(pathname === '/profile')} className={pathname === '/profile' ? 'tab-pop' : undefined} size={22} fill={pathname === '/profile' ? 'currentColor' : 'none'} strokeWidth={pathname === '/profile' ? 0 : 2} />
            </Link>
          </div>
        </aside>

        {/* Main Structural Container - Big White Card */}
        <div
          ref={scrollContainerRef}
          className={`flex-1 ${isVendorPage ? 'border-none' : 'border'} rounded-[40px] shadow-xl flex flex-col ${isStudio ? 'overflow-hidden' : 'overflow-y-auto'} relative hide-scrollbar`}
          style={{ background: 'var(--bg-surface)', ...(isVendorPage ? {} : { borderColor: 'var(--border-glass)' }) }}
        >
          <main className={`flex-1 flex flex-col w-full h-full min-h-min ${isStudio ? 'overflow-hidden' : ''}`} style={{ padding: isStudio || isVendorPage ? '0' : '40px' }}>
            <div className="flex-1 flex flex-col" data-page>
              {slots.desktop && children}
            </div>
            {!isSearchPage && !isStudio && !isVendorPage && (
              <div className="w-full" style={{ marginTop: 'auto', paddingTop: '80px' }}>
                <Footer />
              </div>
            )}
          </main>

          {/* ── Sticky Search Bar — fixed at bottom center of this container ── */}
          {!isStudio && !isVendorPage && (
          <div
            className="sticky z-40 flex justify-center"
            style={{
              bottom: '24px',
              padding: '0 40px',
              pointerEvents: 'none',
              opacity: isTopSearchVisible ? 0 : 1,
              transform: isTopSearchVisible ? 'translateY(100px)' : 'translateY(0)',
              transition: 'opacity 0.4s cubic-bezier(0.16, 1, 0.3, 1), transform 0.4s cubic-bezier(0.16, 1, 0.3, 1)',
            }}
          >
            <div className="w-full max-w-[600px] relative" style={{ pointerEvents: isTopSearchVisible ? 'none' : 'auto' }}>
              
              {/* Drop-Up Suggestions — appears ABOVE the search bar.
                  preventDefault on pointerdown keeps the input from blurring
                  when a suggestion is tapped — otherwise the blur handler
                  hides the panel (pointer-events-none) before the tap's
                  click event lands, and every suggestion needs two taps. */}
              <div
                onPointerDown={(e) => e.preventDefault()}
                className={`absolute left-0 w-full rounded-[24px] shadow-[0_-8px_40px_rgba(0,0,0,0.1)] border flex flex-col transition-all origin-bottom ${isSearchFocused ? 'opacity-100 scale-y-100 translate-y-0' : 'opacity-0 scale-y-95 translate-y-2 pointer-events-none'}`}
                style={{ bottom: '100%', marginBottom: '12px', padding: '24px', gap: '20px', transitionDuration: '0.35s', background: 'var(--bg-base)', borderColor: 'var(--border-glass)' }}
              >
                <div className="flex flex-col text-left" style={{ gap: '12px' }}>
                  <span className="text-[13px] font-extrabold tracking-wide ml-2" style={{ color: 'var(--text-primary)' }}>Suggestions</span>
                  <div className="flex flex-col items-start" style={{ gap: '10px' }}>
                    {SEARCH_SUGGESTIONS.map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        onClick={() => handleSuggestionClick(suggestion)}
                        className="text-[13px] font-medium rounded-full transition-colors text-left"
                        style={{ padding: '10px 20px', background: 'var(--bg-surface-elevated)', color: 'var(--text-secondary)' }}
                      >
                        {suggestion}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-[16px]" style={{ padding: '16px 20px', marginTop: '8px', background: 'var(--bg-surface-elevated)' }}>
                  <p className="text-[11.5px] leading-[1.6] font-semibold text-left" style={{ color: 'var(--text-muted)' }}>
                    Learn more on how we use your data to give you a personalized experience. Recommendation are information purposes only.
                  </p>
                </div>
              </div>

              {/* Search Bar */}
              <form
                onSubmit={handleSearchSubmit}
                className={`w-full rounded-full flex items-center transition-all duration-300 ${isSearchFocused ? 'shadow-[0_4px_30px_rgba(0,0,0,0.12)]' : 'shadow-[0_4px_20px_rgba(0,0,0,0.06)]'}`}
                style={{ padding: '6px 6px 6px 24px', border: '1px solid var(--border-glass)', background: 'var(--bg-base)' }}
              >
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onFocus={() => setIsSearchFocused(true)}
                  onBlur={() => setTimeout(() => setIsSearchFocused(false), 200)}
                  placeholder="What are you looking for today?"
                  className="flex-1 bg-transparent border-none outline-none text-[14px] font-medium placeholder-[#999] text-center focus:text-left"
                  style={{ color: 'var(--text-primary)', backgroundColor: 'transparent', border: 'none', outline: 'none', boxShadow: 'none', WebkitAppearance: 'none' }}
                />
                <button
                  type="submit"
                  className="w-[40px] h-[40px] rounded-full flex items-center justify-center transition-transform active:scale-95 shrink-0"
                  style={{ marginLeft: '12px', background: 'var(--brand-fill)', color: 'var(--brand-fill-text)' }}
                >
                  <ArrowRight size={18} strokeWidth={2.5} />
                </button>
              </form>
            </div>
          </div>
          )}
        </div>

      </div>
    </>
  );
};
