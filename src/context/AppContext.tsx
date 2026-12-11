'use client';

import { toast } from 'sonner';
import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { api } from '@/lib/api';
import { forgetRemembered } from '@/lib/remembered';
import { trackEventDirect } from '@/hooks/useTrackEvent';
import {
  getProductName,
  getProductImage,
  getProductPrice,
} from '@/lib/api-types';
import type { ApiProduct, CartSelections } from '@/lib/api-types';
import { garmentKindOf, type GarmentKind } from '@/lib/garment-measurements';
import { currentRef } from '@/lib/ref';

// Definitions
export interface User {
  id: string;
  name: string;
  username: string;
  email: string;
  phone: string;
  address: string;
  dob: string;
  tokenBalance: number;
  /** The currency they chose to see prices in (CurrencyContext); null until they choose. */
  displayCurrency?: 'NGN' | 'USD' | null;
}

export interface CartItem {
  id: string;
  title: string;
  price: number;
  image: string;
  quantity: number;
  size?: string;
  color?: string;
  kind: 'clothing' | 'fabric' | 'accessory';
  extra?: string; // yards for fabric, dimensions for accessories
  selections?: CartSelections;
  applied_fabric_id?: string;
  applied_fabric_yards?: number;
  applied_fabric_size?: string;
  note?: string;
  /** Saved measurement-set NAME a custom garment is sewn to (Fit section). */
  measurement_set?: string;
  /**
   * What a made-to-measure garment is (agbada, trousers…), from its taxonomy,
   * so checkout can say which measurements it still needs. Unset for
   * ready-to-wear, other kinds, and garments we can't tell.
   */
  garment?: GarmentKind;
  /** The server's id for this line (items[]._id); absent until it is saved. */
  line_id?: string;
  /**
   * The line's identity, fixed when it is first added. The server stores it,
   * so a line read back from the server keeps the same identity even though
   * its selections come back in a different shape.
   */
  line_key?: string;
}

/**
 * Identity of a cart LINE. Two entries of the same product but a different
 * size / colour / selections / applied fabric are distinct lines — keying by
 * product `id` alone would merge them and drop the second variant. The order
 * payload still sends the bare product `id`; only line identity uses this.
 */
export function cartLineId(
  item: Pick<
    CartItem,
    'id' | 'size' | 'color' | 'applied_fabric_id' | 'selections' | 'measurement_set'
  > & { line_key?: string },
): string {
  if (item.line_key) return item.line_key;
  return [
    item.id,
    item.size ?? '',
    item.color ?? '',
    item.applied_fabric_id ?? '',
    item.selections ? JSON.stringify(item.selections) : '',
    // Who the garment is sewn FOR is part of the line's identity: the same
    // agbada in the same size for Dad and for Mum must be TWO lines, or the
    // second person's measurement set silently collapses into the first.
    item.measurement_set ?? '',
  ].join('|');
}

export interface TryOnJob {
  id: string;
  type: 'prediction' | 'outfit' | 'mask';
  status: 'pending' | 'processing' | 'completed' | 'failed';
  createdAt: string;
  payload: any;
  result?: string; // Generated image or measurement data
}

export interface FabricReservation {
  id: string;
  fabricId: string;
  fabricName: string;
  fabricImage: string;
  fabricPrice: number;
  eventName: string;
  totalYards: number;
  claimedYards: number;
  deadline: string;
  createdAt: string;
  organizerName: string;
  status: 'active' | 'completed' | 'expired';
}

export interface RecentItem {
  id: string;
  image: string;
  href: string;
}

interface AppContextType {
  user: User | null;
  gender: 'male' | 'female';
  setGender: (g: 'male' | 'female') => void;
  genderSelected: boolean;
  setGenderSelected: (v: boolean) => void;
  isInitialized: boolean;
  followedVendors: string[];
  toggleFollowVendor: (id: string) => void;
  login: (email: string, name?: string) => void;
  authenticateUser: (email: string, password: string) => Promise<User>;
  /** isNewUser: this sign-in created the shopping account (send them to onboarding). */
  authenticateWithGoogle: (idToken: string) => Promise<{ user: User; isNewUser: boolean }>;
  logout: () => void;
  demoLogin: () => void;
  cart: CartItem[];
  addToCart: (item: Omit<CartItem, 'quantity'>) => void;
  removeFromCart: (id: string) => void;
  updateQuantity: (id: string, qty: number) => void;
  /**
   * The cart's Edit: swap one line's choices for new ones, keeping its
   * quantity and place. If the new choices match another line, the two merge.
   */
  replaceCartLine: (lineId: string, item: Omit<CartItem, 'quantity'>) => void;
  clearCart: () => void;
  /** Show the account's cart again (after the server changed it, e.g. Order again). */
  reloadCart: () => Promise<void>;
  wishlist: string[];
  toggleWishlist: (id: string) => void;
  jobs: TryOnJob[];
  addJob: (job: Omit<TryOnJob, 'id' | 'createdAt' | 'status'>) => string;
  updateJobStatus: (id: string, status: TryOnJob['status'], result?: string) => void;
  deductTokens: (amount: number) => boolean;
  addTokens: (amount: number) => void;
  reservations: FabricReservation[];
  createReservation: (reservation: Omit<FabricReservation, 'id' | 'createdAt' | 'claimedYards' | 'status'>) => string;
  claimReservation: (id: string, yards: number) => boolean;
  recentlyViewed: RecentItem[];
  addRecentlyViewed: (item: RecentItem) => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

// ─── Helper: map a backend cart item (populated product_id) → frontend CartItem ──
function mapBackendCartItem(item: any): CartItem {
  const p: ApiProduct | null = item.product_id && typeof item.product_id === 'object' ? item.product_id : null;
  return {
    id: p?._id ?? (typeof item.product_id === 'string' ? item.product_id : ''),
    title: p ? getProductName(p) : 'Product',
    price: item.unit_price ?? (p ? getProductPrice(p) : 0),
    image: p ? getProductImage(p) : '',
    quantity: item.quantity ?? 1,
    kind: p?.kind ?? 'clothing',
    // Carry through selections from backend
    selections: item.selections ?? undefined,
    applied_fabric_id: item.applied_fabric_id ?? undefined,
    applied_fabric_yards: item.applied_fabric_yards ?? undefined,
    applied_fabric_size: item.applied_fabric_size ?? undefined,
    note: item.note ?? undefined,
    size: item.size ?? undefined,
    color: item.color ?? undefined,
    measurement_set: item.measurement_set ?? undefined,
    garment:
      p?.kind === 'clothing' && p.clothing?.type === 'customize'
        ? garmentKindOf(p.clothing.taxonomy) ?? undefined
        : undefined,
    line_id: item._id ? String(item._id) : undefined,
    // Legacy server lines have no key; their product id was their identity.
    line_key:
      item.line_key ??
      (p?._id ?? (typeof item.product_id === 'string' ? item.product_id : undefined)),
  };
}

/** The body the API takes to add a cart line. */
function cartLinePayload(item: Omit<CartItem, 'quantity'>, quantity: number) {
  return {
    productId: item.id,
    quantity,
    lineKey: cartLineId(item),
    ...(item.size ? { size: item.size } : {}),
    ...(item.color ? { color: item.color } : {}),
    ...(item.measurement_set ? { measurementSet: item.measurement_set } : {}),
    ...(item.selections ? { selections: item.selections } : {}),
    ...(item.applied_fabric_id ? { appliedFabricId: item.applied_fabric_id } : {}),
    ...(item.applied_fabric_yards ? { appliedFabricYards: item.applied_fabric_yards } : {}),
    ...(item.applied_fabric_size ? { appliedFabricSize: item.applied_fabric_size } : {}),
    ...(item.note ? { note: item.note } : {}),
  };
}

/** Unwrap { data: cart } | cart and map its lines. */
function cartFromResponse(raw: unknown): CartItem[] {
  type Shape = { data?: unknown; cart?: unknown; items?: unknown[] };
  const body = ((raw as Shape)?.data ?? raw) as Shape;
  const cart = (body?.cart ?? body) as Shape;
  return (cart?.items ?? []).map(mapBackendCartItem);
}

/**
 * Set while a signed-out shopper builds a cart in this browser. At the next
 * sign-in that cart is moved into the account once and the flag is cleared;
 * a signed-in browser never pushes its copy to the server again, which is
 * what brought removed items back.
 */
const GUEST_CART_FLAG = 'qlozet_cart_is_guest';

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Global States
  const [user, setUser] = useState<User | null>(null);
  const [gender, setGenderState] = useState<'male' | 'female'>('female');
  const [genderSelected, setGenderSelectedState] = useState(false);
  const [isInitialized, setIsInitialized] = useState(false);
  const [followedVendors, setFollowedVendors] = useState<string[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  // Handlers read the cart synchronously (which line is being removed); a
  // state updater runs later, so reading inside one gave an empty answer and
  // the remove was never sent.
  const cartRef = useRef<CartItem[]>([]);
  useEffect(() => {
    cartRef.current = cart;
  }, [cart]);

  /** Show the server's cart and cache it in this browser. */
  const applyServerCart = (raw: unknown) => {
    const items = cartFromResponse(raw);
    setCart(items);
    localStorage.setItem('qlozet_cart', JSON.stringify(items));
    return items;
  };

  /** Re-read the account's cart, e.g. after a change the server refused. */
  const reloadServerCart = async () => {
    try {
      const res = await api.get('/cart');
      applyServerCart(res.data);
    } catch {
      /* keep what is on screen */
    }
  };

  /**
   * Signed in, the account's cart is the cart. A cart built while signed out
   * in this browser is merged in once (POST /cart/merge adds only lines the
   * account lacks, so a repeat cannot double anything), then this browser's
   * copy is just a cache of the server's.
   */
  const syncCartWithAccount = async () => {
    const guestFlag = localStorage.getItem(GUEST_CART_FLAG) === '1';
    const localRaw = localStorage.getItem('qlozet_cart');
    const localCart: CartItem[] = localRaw ? JSON.parse(localRaw) : [];
    try {
      if (guestFlag && localCart.length) {
        const res = await api.post('/cart/merge', {
          items: localCart.map((item) => cartLinePayload(item, item.quantity)),
        });
        localStorage.removeItem(GUEST_CART_FLAG);
        applyServerCart(res.data);
        const skipped = (res.data?.data ?? res.data)?.skipped ?? [];
        if (skipped.length) {
          toast.message(
            `${skipped.length} item${skipped.length === 1 ? ' is' : 's are'} no longer available and ${skipped.length === 1 ? 'was' : 'were'} left out of your cart.`,
          );
        }
        return;
      }
      localStorage.removeItem(GUEST_CART_FLAG);
      const res = await api.get('/cart');
      applyServerCart(res.data);
    } catch {
      /* offline or the API is down: keep the cached cart on screen */
    }
  };
  const [wishlist, setWishlist] = useState<string[]>([]);
  const [jobs, setJobs] = useState<TryOnJob[]>([]);
  const [reservations, setReservations] = useState<FabricReservation[]>([]);
  const [recentlyViewed, setRecentlyViewed] = useState<RecentItem[]>([]);

  // Track whether the user is authenticated for fire-and-forget API calls
  const isAuthenticated = useRef(false);

  // Seed demo details on initial load
  useEffect(() => {
    const savedUser = localStorage.getItem('qlozet_user');
    const savedCart = localStorage.getItem('qlozet_cart');
    const savedWish = localStorage.getItem('qlozet_wishlist');
    const savedJobs = localStorage.getItem('qlozet_jobs');
    const savedGender = localStorage.getItem('qlozet_gender');
    const savedGenderSelected = localStorage.getItem('qlozet_gender_selected');
    const savedFollowed = localStorage.getItem('qlozet_followed_vendors');

    if (savedUser) {
      setUser(JSON.parse(savedUser));
      setGenderSelectedState(true); // logged-in users always have gender set
    }
    if (savedCart) setCart(JSON.parse(savedCart));
    if (savedWish) {
      const parsed = JSON.parse(savedWish);
      setWishlist([...new Set(parsed as string[])]);
    }
    if (savedJobs) setJobs(JSON.parse(savedJobs));
    if (savedGender) setGenderState(savedGender as 'male' | 'female');
    if (savedGenderSelected === 'true') setGenderSelectedState(true);
    if (savedFollowed) setFollowedVendors(JSON.parse(savedFollowed));
    const savedRecent = localStorage.getItem('qlozet_recently_viewed');
    if (savedRecent) setRecentlyViewed(JSON.parse(savedRecent));

    // Validate active backend session on load
    const token = localStorage.getItem('qlozet_access_token');
    if (token) {
      api.get('/users/me')
        .then((res) => {
          const userProfile = res.data.data || res.data;
          const mappedUser: User = {
            id: userProfile._id || userProfile.id,
            name: userProfile.full_name || userProfile.name,
            username: userProfile.username || '',
            email: userProfile.email,
            phone: userProfile.phone_number || userProfile.phone || '',
            address: userProfile.address || '',
            dob: userProfile.dob || '',
            tokenBalance: userProfile.tokenBalance ?? 0,
            displayCurrency: userProfile.display_currency ?? null,
          };
          setUser(mappedUser);
          localStorage.setItem('qlozet_user', JSON.stringify(mappedUser));
          isAuthenticated.current = true;

          // ── Sync followed vendors from the account ────────────
          // Follows are account-level (POST /users/:id/follow), not
          // per-browser: without this, a vendor followed on the laptop
          // never shows on the phone. Local guest follows are pushed up,
          // then the merged list becomes the truth.
          api.get('/users/me/following-businesses', { params: { page: 1, size: 100 } })
            .then((folRes) => {
              const payload = folRes.data?.data ?? folRes.data;
              const rows = payload?.data ?? payload?.rows ?? [];
              const backendIds: string[] = (Array.isArray(rows) ? rows : [])
                .map((b: any) => b?._id)
                .filter(Boolean);
              const localRaw = localStorage.getItem('qlozet_followed_vendors');
              const localIds: string[] = localRaw ? JSON.parse(localRaw) : [];
              const guestOnly = localIds.filter((id) => !backendIds.includes(id));
              for (const id of guestOnly) {
                api.post(`/users/${id}/follow`).catch(() => { /* resyncs next load */ });
              }
              const merged = [...new Set([...backendIds, ...guestOnly])];
              setFollowedVendors(merged);
              saveState('qlozet_followed_vendors', merged);
            })
            .catch(() => { /* keep the local list */ });

          // Fetch real token balance from dedicated endpoint
          api.get('/token/balance').then((tokenRes) => {
            const realBalance = tokenRes.data?.data?.tokens ?? tokenRes.data?.tokens ?? 0;
            const userWithBalance = { ...mappedUser, tokenBalance: realBalance };
            setUser(userWithBalance);
            localStorage.setItem('qlozet_user', JSON.stringify(userWithBalance));
          }).catch(() => { /* token fetch failed, keep default */ });

          // ── Sync Cart & Wishlist from backend ─────────────────
          void syncCartWithAccount();

          Promise.allSettled([
            api.get('/users/wishlist'),
          ]).then(([wishResult]) => {
            // -- Wishlist sync --
            if (wishResult.status === 'fulfilled') {
              const backendWishlist = wishResult.value.data;
              // Backend returns array of populated products or IDs
              const raw = Array.isArray(backendWishlist?.data) ? backendWishlist.data : (Array.isArray(backendWishlist) ? backendWishlist : []);
              const ids: string[] = [...new Set<string>(raw.map((item: any) => typeof item === 'string' ? item : item._id).filter(Boolean))];
              setWishlist(ids);
              saveState('qlozet_wishlist', ids);
            }
          });
        })
        .catch(() => {
          // Clean logout on token expiration / error
          logout();
        })
        .finally(() => {
          setIsInitialized(true);
        });
    } else {
      setIsInitialized(true);
    }

    // Register auto-refresh failure handler
    const handleAuthFailedEvent = () => {
      logout();
    };
    window.addEventListener('qlozet_auth_failed', handleAuthFailedEvent);

    // Load or seed reservations
    const savedReservations = localStorage.getItem('qlozet_reservations');
    if (savedReservations) {
      setReservations(JSON.parse(savedReservations));
    } else {
      // Seed demo reservations
      const demoReservations: FabricReservation[] = [
        {
          id: 'res_demo_1',
          fabricId: 'prod_5',
          fabricName: 'Ankara Wax Print, Rust Orange',
          fabricImage: '/image/ankara.png',
          fabricPrice: 35000,
          eventName: 'Adebayo Wedding',
          totalYards: 60,
          claimedYards: 38,
          deadline: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
          createdAt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString(),
          organizerName: 'Kemi Ayomi',
          status: 'active',
        },
        {
          id: 'res_demo_2',
          fabricId: 'prod_6',
          fabricName: 'Golden Brocade Lace',
          fabricImage: '/image/fabric-1.jpg',
          fabricPrice: 75000,
          eventName: 'Okonkwo Family Reunion',
          totalYards: 30,
          claimedYards: 30,
          deadline: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(),
          createdAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(),
          organizerName: 'Chidi Okonkwo',
          status: 'completed',
        },
      ];
      setReservations(demoReservations);
      saveState('qlozet_reservations', demoReservations);
    }


    return () => {
      window.removeEventListener('qlozet_auth_failed', handleAuthFailedEvent);
    };
  }, []);

  // Wrapped setters that also persist
  const setGender = (g: 'male' | 'female') => {
    setGenderState(g);
    localStorage.setItem('qlozet_gender', g);
  };

  const setGenderSelected = (v: boolean) => {
    setGenderSelectedState(v);
    localStorage.setItem('qlozet_gender_selected', String(v));
  };

  const toggleFollowVendor = (id: string) => {
    const exists = followedVendors.includes(id);
    const updated = exists
      ? followedVendors.filter((v) => v !== id)
      : [...followedVendors, id];
    setFollowedVendors(updated);
    saveState('qlozet_followed_vendors', updated);
    // Persist to the account so follows travel across devices; the local
    // state already reflects the intent, and the next login resyncs.
    if (isAuthenticated.current) {
      (exists
        ? api.delete(`/users/${id}/unfollow`)
        : api.post(`/users/${id}/follow`)
      ).catch(() => undefined);
    }
  };

  // Persistent Storage Sync
  const saveState = (key: string, data: any) => {
    localStorage.setItem(key, JSON.stringify(data));
  };


  const login = (email: string, name: string = 'Kemi Ayomi') => {
    const savedUserStr = localStorage.getItem('qlozet_user');
    let userProfile: User;
    if (savedUserStr) {
      try {
        const parsed = JSON.parse(savedUserStr);
        userProfile = {
          id: parsed._id || parsed.id || 'usr_' + Math.random().toString(36).substr(2, 9),
          name: parsed.full_name || parsed.name || name,
          username: parsed.username || '',
          email: parsed.email || email,
          phone: parsed.phone_number || parsed.phone || '+234 811 234 5677',
          address: parsed.address || '13c Hallen Estate, Abuja, Nigeria',
          dob: parsed.dob || '1995-05-20',
          tokenBalance: parsed.tokenBalance ?? 250,
        };
      } catch (e) {
        userProfile = createMockUser(email, name);
      }
    } else {
      userProfile = createMockUser(email, name);
    }
    setUser(userProfile);
    saveState('qlozet_user', userProfile);
  };

  const createMockUser = (email: string, name: string): User => ({
    id: 'usr_' + Math.random().toString(36).substr(2, 9),
    name,
    username: '',
    email,
    phone: '+234 811 234 5677',
    address: '13c Hallen Estate, Abuja, Nigeria',
    dob: '1995-05-20',
    tokenBalance: 250,
  });

  const demoLogin = () => {
    const demoUser: User = {
      id: 'usr_demo',
      name: 'Kemi Ayomi',
      username: 'kemi_ayomi',
      email: 'customer@example.com',
      phone: '+234 811 234 5677',
      address: '13c Hallen Estate, Abuja, Nigeria',
      dob: '1995-05-20',
      tokenBalance: 250,
    };
    setUser(demoUser);
    saveState('qlozet_user', demoUser);
    localStorage.setItem('qlozet_user_id', 'usr_demo');
  };

  /**
   * Everything that happens once the API has accepted a sign-in, whichever
   * route it came through: store the tokens, load the profile, map it, then
   * top up the real token balance. Shared so a Google sign-in cannot drift
   * from a password one.
   */
  const completeSignIn = async (loginData: any): Promise<User> => {
    // A new account must never see the last one's remembered pages.
    forgetRemembered();
    localStorage.setItem('qlozet_access_token', loginData.token.access_token);
    localStorage.setItem('qlozet_refresh_token', loginData.token.refresh_token);
    localStorage.setItem('qlozet_user_id', loginData.user._id || loginData.user.id);

    const profileRes = await api.get('/users/me');
    const userProfile = profileRes.data.data || profileRes.data;

    const mappedUser: User = {
      id: userProfile._id || userProfile.id,
      name: userProfile.full_name || userProfile.name,
      username: userProfile.username || '',
      email: userProfile.email,
      phone: userProfile.phone_number || userProfile.phone || '',
      address: userProfile.address || '',
      dob: userProfile.dob || '',
      tokenBalance: userProfile.tokenBalance ?? 0,
      displayCurrency: userProfile.display_currency ?? null,
    };

    setUser(mappedUser);
    localStorage.setItem('qlozet_user', JSON.stringify(mappedUser));
    isAuthenticated.current = true;
    void syncCartWithAccount();

    // Fetch real token balance from dedicated endpoint
    try {
      const tokenRes = await api.get('/token/balance');
      const realBalance = tokenRes.data?.data?.tokens ?? tokenRes.data?.tokens ?? 0;
      const userWithBalance = { ...mappedUser, tokenBalance: realBalance };
      setUser(userWithBalance);
      localStorage.setItem('qlozet_user', JSON.stringify(userWithBalance));
      return userWithBalance;
    } catch {
      return mappedUser;
    }
  };

  const authenticateUser = async (email: string, password: string): Promise<User> => {
    const res = await api.post('/auth/login/customer', { email, password });
    return completeSignIn(res.data.data);
  };

  /**
   * Google hands the browser an ID token; the API verifies it and creates the
   * account on first use, so one call covers both signing up and signing in.
   */
  const authenticateWithGoogle = async (idToken: string): Promise<{ user: User; isNewUser: boolean }> => {
    const res = await api.post('/auth/google', { id_token: idToken, ref: currentRef() });
    const user = await completeSignIn(res.data.data);
    return { user, isNewUser: res.data?.data?.is_new_user === true };
  };

  const logout = () => {
    forgetRemembered();
    setUser(null);
    isAuthenticated.current = false;
    localStorage.removeItem('qlozet_user');
    localStorage.removeItem('qlozet_access_token');
    localStorage.removeItem('qlozet_refresh_token');
    localStorage.removeItem('qlozet_user_id');
    // The cart belongs to the account; leaving it here would put this
    // person's items into whoever signs in on this browser next.
    setCart([]);
    localStorage.removeItem('qlozet_cart');
    localStorage.removeItem(GUEST_CART_FLAG);
  };

  // Cart Handlers
  //
  // Signed in: change the line on screen at once, send the change, then show
  // the cart the server returns. If the server refuses, say so and show the
  // server's cart again, so the screen never drifts from the account.
  // Signed out: the cart lives in this browser until sign-in.
  const writeLocal = (updated: CartItem[]) => {
    saveState('qlozet_cart', updated);
    if (!isAuthenticated.current) localStorage.setItem(GUEST_CART_FLAG, '1');
  };

  const addToCart = (newItem: Omit<CartItem, 'quantity'>) => {
    const lineKey = cartLineId(newItem);
    const keyed = { ...newItem, line_key: lineKey };
    setCart((prev) => {
      const existing = prev.find((i) => cartLineId(i) === lineKey);
      const updated = existing
        ? prev.map((i) => (cartLineId(i) === lineKey ? { ...i, quantity: i.quantity + 1 } : i))
        : [...prev, { ...keyed, quantity: 1 }];
      writeLocal(updated);
      return updated;
    });
    if (isAuthenticated.current) {
      api
        .post('/cart/add', cartLinePayload(keyed, 1))
        .then((res) => applyServerCart(res.data))
        .catch((error) => {
          const msg = error.response?.data?.message || error.message;
          toast.error(`Could not add this to your cart: ${msg}`);
          void reloadServerCart();
        });
    }
    // Track add_to_cart event
    if (user?.id) {
      trackEventDirect(user.id, {
        eventType: 'add_to_cart',
        properties: { itemId: newItem.id, price: newItem.price },
        context: { surface: 'product_page' },
      });
    }
  };

  const removeFromCart = (lineId: string) => {
    const target = cartRef.current.find((i) => cartLineId(i) === lineId);
    if (!target) return;
    const updated = cartRef.current.filter((i) => cartLineId(i) !== lineId);
    cartRef.current = updated;
    setCart(updated);
    writeLocal(updated);

    if (isAuthenticated.current) {
      const request = async () => {
        let serverLineId = target.line_id;
        if (!serverLineId) {
          // Added a moment ago and not saved yet: find its server line by key.
          const res = await api.get('/cart');
          const fresh = cartFromResponse(res.data);
          serverLineId = fresh.find((i) => cartLineId(i) === lineId)?.line_id;
          if (!serverLineId) return res;
        }
        return api.delete(`/cart/lines/${serverLineId}`);
      };
      request()
        .then((res) => res && applyServerCart(res.data))
        .catch((error) => {
          const msg = error.response?.data?.message || error.message;
          toast.error(`Could not remove ${target.title}: ${msg}`);
          void reloadServerCart();
        });
    }
    // Track remove_from_cart event
    if (user?.id) {
      trackEventDirect(user.id, {
        eventType: 'remove_from_cart',
        properties: { itemId: target.id },
      });
    }
  };

  const updateQuantity = (lineId: string, qty: number) => {
    const quantity = Math.max(1, Math.min(999, Math.floor(qty) || 1));
    const target = cartRef.current.find((i) => cartLineId(i) === lineId);
    if (!target) return;
    const updated = cartRef.current.map((i) =>
      cartLineId(i) === lineId ? { ...i, quantity } : i,
    );
    cartRef.current = updated;
    setCart(updated);
    writeLocal(updated);

    if (isAuthenticated.current && target.line_id) {
      api
        .patch(`/cart/lines/${target.line_id}`, { quantity })
        .then((res) => applyServerCart(res.data))
        .catch((error) => {
          const msg = error.response?.data?.message || error.message;
          toast.error(`Could not change the quantity: ${msg}`);
          void reloadServerCart();
        });
    }
  };

  const replaceCartLine = (lineId: string, newItem: Omit<CartItem, 'quantity'>) => {
    const target = cartRef.current.find((i) => cartLineId(i) === lineId);
    if (!target) {
      addToCart(newItem);
      return;
    }
    // The new identity comes from the new choices, not the old fixed key.
    const fresh: Omit<CartItem, 'quantity'> = { ...newItem };
    delete fresh.line_key;
    delete fresh.line_id;
    const newKey = cartLineId(fresh);
    const keyed = { ...fresh, line_key: newKey };
    const twin = cartRef.current.find((i) => i !== target && cartLineId(i) === newKey);
    const updated = twin
      ? cartRef.current
          .filter((i) => i !== target)
          .map((i) => (i === twin ? { ...i, quantity: i.quantity + target.quantity } : i))
      : cartRef.current.map((i) =>
          i === target ? { ...keyed, line_id: target.line_id, quantity: target.quantity } : i,
        );
    cartRef.current = updated;
    setCart(updated);
    writeLocal(updated);

    if (isAuthenticated.current) {
      const request = async () => {
        let serverLineId = target.line_id;
        if (!serverLineId) {
          // Added a moment ago and not saved yet: find its server line by key.
          const res = await api.get('/cart');
          serverLineId = cartFromResponse(res.data).find((i) => cartLineId(i) === lineId)?.line_id;
          if (!serverLineId) return null;
        }
        // Same body as an add, less the product and quantity the line keeps.
        const body: Partial<ReturnType<typeof cartLinePayload>> = cartLinePayload(keyed, target.quantity);
        delete body.productId;
        delete body.quantity;
        return api.put(`/cart/lines/${serverLineId}`, body);
      };
      request()
        .then((res) => {
          if (res) applyServerCart(res.data);
          else void reloadServerCart();
        })
        .catch((error) => {
          const msg = error.response?.data?.message || error.message;
          toast.error(`Could not update ${target.title}: ${msg}`);
          void reloadServerCart();
        });
    }
  };

  const clearCart = () => {
    setCart([]);
    cartRef.current = [];
    localStorage.removeItem('qlozet_cart');
    localStorage.removeItem(GUEST_CART_FLAG);
    if (isAuthenticated.current) {
      api.delete('/cart/clear').catch(() => {
        void reloadServerCart();
      });
    }
  };

  // Wishlist Handlers
  const toggleWishlist = (id: string) => {
    // Check current state BEFORE updating
    const exists = wishlist.includes(id);

    // Optimistic local update
    setWishlist((prev) => {
      const dedupedPrev = [...new Set(prev)];
      const updated = exists ? dedupedPrev.filter((w) => w !== id) : [...dedupedPrev, id];
      saveState('qlozet_wishlist', updated);
      return updated;
    });

    // Sync to backend (toggle endpoint) — OUTSIDE the state updater
    if (isAuthenticated.current) {
      api.post(`/products/${id}/wishlist`)
        .then((res) => {
          console.log('[Wishlist] toggle success:', id, res.data);
        })
        .catch((err) => {
          console.error('[Wishlist] toggle FAILED:', id, err?.response?.status, err?.response?.data);
          // Rollback: revert the optimistic update
          setWishlist((current) => {
            const rolledBack = exists
              ? [...new Set([...current, id])]
              : current.filter((w) => w !== id);
            saveState('qlozet_wishlist', rolledBack);
            return rolledBack;
          });
        });
    }

    // Track wishlist event
    if (user?.id) {
      trackEventDirect(user.id, {
        eventType: exists ? 'wishlist_remove' : 'wishlist_add',
        properties: { itemId: id },
      });
      // save_item is the event the recommender weighs (taste profile and
      // trending, 2.0); wishlist_add on its own is stored but weighs nothing.
      if (!exists) {
        trackEventDirect(user.id, {
          eventType: 'save_item',
          properties: { itemId: id },
          context: { surface: 'wishlist' },
        });
      }
    }
  };

  // Token Credit Balance operations
  const deductTokens = (amount: number): boolean => {
    if (!user || user.tokenBalance < amount) return false;
    const updatedUser = { ...user, tokenBalance: user.tokenBalance - amount };
    setUser(updatedUser);
    saveState('qlozet_user', updatedUser);
    return true;
  };

  const addTokens = (amount: number) => {
    if (!user) return;
    const updatedUser = { ...user, tokenBalance: user.tokenBalance + amount };
    setUser(updatedUser);
    saveState('qlozet_user', updatedUser);
  };

  // Background Try-On Job processing
  const addJob = (job: Omit<TryOnJob, 'id' | 'createdAt' | 'status'>): string => {
    const id = 'job_' + Math.random().toString(36).substr(2, 9);
    const newJob: TryOnJob = {
      ...job,
      id,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    
    setJobs((prev) => {
      const updated = [newJob, ...prev];
      saveState('qlozet_jobs', updated);
      return updated;
    });

    // Simulate Background Execution Timeline
    setTimeout(() => {
      updateJobStatus(id, 'processing');
      
      setTimeout(() => {
        // Mock successful rendering after 8 seconds
        let resultUrl = '';
        if (job.type === 'prediction') {
          resultUrl = JSON.stringify({
            height: '168 cm',
            bust: '91 cm',
            waist: '71 cm',
            hips: '96 cm',
            gender: 'female',
          });
        } else if (job.type === 'outfit') {
          // Generates high-fidelity fashion render placeholder
          resultUrl = 'https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?q=80&w=1000';
        }
        updateJobStatus(id, 'completed', resultUrl);
      }, 5000);
    }, 2000);

    return id;
  };

  const updateJobStatus = (id: string, status: TryOnJob['status'], result?: string) => {
    setJobs((prev) => {
      const updated = prev.map((j) => (j.id === id ? { ...j, status, ...(result ? { result } : {}) } : j));
      saveState('qlozet_jobs', updated);
      return updated;
    });
  };

  // ── Fabric Reservations ──────────────────────────────────────────
  const createReservation = (reservation: Omit<FabricReservation, 'id' | 'createdAt' | 'claimedYards' | 'status'>): string => {
    const id = 'res_' + Math.random().toString(36).substr(2, 9);
    const newReservation: FabricReservation = {
      ...reservation,
      id,
      claimedYards: 0,
      status: 'active',
      createdAt: new Date().toISOString(),
    };
    setReservations((prev) => {
      const updated = [newReservation, ...prev];
      saveState('qlozet_reservations', updated);
      return updated;
    });
    return id;
  };

  const claimReservation = (id: string, yards: number): boolean => {
    let success = false;
    setReservations((prev) => {
      const updated = prev.map((r) => {
        if (r.id === id && r.status === 'active' && r.claimedYards + yards <= r.totalYards) {
          success = true;
          const newClaimed = r.claimedYards + yards;
          return {
            ...r,
            claimedYards: newClaimed,
            status: newClaimed >= r.totalYards ? 'completed' as const : 'active' as const,
          };
        }
        return r;
      });
      saveState('qlozet_reservations', updated);
      return updated;
    });
    return success;
  };

  // ── Recently Viewed ─────────────────────────────────────────────
  const addRecentlyViewed = (item: RecentItem) => {
    setRecentlyViewed((prev) => {
      const filtered = prev.filter((i) => i.id !== item.id);
      const updated = [item, ...filtered].slice(0, 12);
      saveState('qlozet_recently_viewed', updated);
      return updated;
    });
  };

  return (
    <AppContext.Provider
      value={{
        user,
        gender,
        setGender,
        genderSelected,
        setGenderSelected,
        isInitialized,
        followedVendors,
        toggleFollowVendor,
        login,
        authenticateUser,
        authenticateWithGoogle,
        logout,
        demoLogin,
        cart,
        addToCart,
        removeFromCart,
        updateQuantity,
        replaceCartLine,
        clearCart,
        wishlist,
        toggleWishlist,
        jobs,
        addJob,
        updateJobStatus,
        deductTokens,
        addTokens,
        reservations,
        createReservation,
        claimReservation,
        recentlyViewed,
        addRecentlyViewed,
        reloadCart: reloadServerCart,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp must be used inside an AppProvider');
  return context;
};
