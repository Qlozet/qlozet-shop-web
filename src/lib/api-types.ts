// ═══════════════════════════════════════════════════════════════
//  Qlozet Shop — Backend API Type Definitions
//  Mirrors the exact shapes returned by qlozet-backend endpoints.
// ═══════════════════════════════════════════════════════════════

// ─── Shared / Primitive Types ─────────────────────────────────

export interface ApiProductImage {
  url: string;
  public_id?: string;
  alt?: string;
  width?: number;
  height?: number;
  is_primary?: boolean;
  hotspots?: ApiStyleHotspot[];
}

export interface ApiVariant {
  name?: string;
  size?: string;
  /** Accessory variants are keyed by colour as well as size. */
  color?: { name?: string; hex?: string };
  sku?: string;
  price: number;
  stock: number;
  yard_per_order?: number;
  images?: ApiProductImage[];
  _id?: string;
}

export interface ApiColorVariant {
  _id?: string;
  name?: string;
  color_name?: string;
  hex?: string;
  hex_code?: string;
  images?: ApiProductImage[];
  variants?: ApiVariant[];
}

export interface ApiTaxonomy {
  product_type?: string;
  categories?: string[];
  audience?: string;
  attributes?: string[];
}

export interface ApiTag {
  name: string;
  slug: string;
  type: 'system' | 'custom';
}

export interface ApiRating {
  user: string;
  value: number;
  comment?: string;
}

// ─── Kind-Specific Sub-Documents ──────────────────────────────

export interface ApiStyleHotspot {
  x: number;
  y: number;
  label: string;
  description?: string;
  field_key?: string;
  anchor?: string;
  zIndex?: number;
}

export interface ApiStyle {
  _id?: string;
  name: string;
  description?: string;
  images?: ApiProductImage[];
  hotspots?: ApiStyleHotspot[];
  categories?: string[];
  attributes?: string[];
  type?: string;
  style_code?: string;
  price?: number;
  min_width_cm?: number;
  /** The style in the listing photos for its part (see lib/style-defaults). */
  is_default?: boolean;
}

export interface ApiClothing {
  type: 'customize' | 'non_customize';
  name: string;
  description?: string;
  turnaround_days: number;
  taxonomy: ApiTaxonomy;
  status?: string;
  images?: ApiProductImage[];
  styles?: ApiStyle[];
  accessories?: ApiAccessorySubDoc[];
  color_variants?: ApiColorVariant[];
  fabrics?: ApiFabricSubDoc[];
  addons?: ApiAddon[];
  accepts_external_fabric?: boolean;
}

export interface ApiAddonVariant {
  _id?: string;
  name: string;
  price: number;
  color_hex?: string;
  image_url?: string;
}

export interface ApiAddon {
  _id?: string;
  name: string;
  display_type: 'colour' | 'picture';
  variants: ApiAddonVariant[];
}

export interface ApiFabricSubDoc {
  _id: string;
  name: string;
  description?: string;
  price?: number;
  product_type?: string;
  price_per_yard?: number;
  yard_length?: number;
  width?: number;
  pattern?: string;
  colors?: { name: string; hex: string }[];
  min_cut?: number;
  /** 'yard' (default), 'piece' (whole pieces only) or 'both'. */
  sold_by?: 'yard' | 'piece' | 'both';
  /** Yards in one piece and its price, when sold by the piece. */
  piece_yards?: number | null;
  piece_price?: number | null;
  images?: ApiProductImage[];
  variants?: ApiVariant[];
  taxonomy?: ApiTaxonomy;
}

export interface ApiAccessorySubDoc {
  _id: string;
  name: string;
  description?: string;
  price?: number;
  in_stock?: boolean;
  images?: ApiProductImage[];
  variants?: ApiVariant[];
  taxonomy?: ApiTaxonomy;
}

// ─── Populated Business Reference ─────────────────────────────
// Embedded in ApiProduct when the backend populates the business field.

export interface ApiBusinessRef {
  _id: string;
  business_name: string;
  business_logo_url?: string;
  business_logo_svg_url?: string;
  cover_image_url?: string;
  theme_color?: string;
  description?: string;
}

// ─── Availability (computed server-side) ──────────────────────
export type StockState = 'in_stock' | 'low_stock' | 'out_of_stock';

export interface ApiVariantAvailability {
  _id: string;
  label?: string;
  color?: string;
  size?: string;
  stock: number;
  state: StockState;
}

export interface ApiAvailability {
  state: StockState;
  in_stock: boolean;
  low_stock: boolean;
  made_to_order?: boolean;
  total_stock?: number;
  fabric?: {
    yard_length: number;
    min_cut: number;
    low_yards: number;
    available: boolean;
    /** Whole pieces left, for a fabric sold by the piece. */
    pieces_available?: number;
  };
  variants?: ApiVariantAvailability[];
}

// ─── Top-Level Product Document ───────────────────────────────
// Returned by GET /products and GET /products/:id

export interface ApiProduct {
  _id: string;
  /** Short code in the shop address /p/<name>-<code>; missing on old products until backfilled. */
  code?: string;
  kind: 'clothing' | 'fabric' | 'accessory';
  base_price: number;
  status: 'active' | 'draft' | 'archived';
  business: ApiBusinessRef; // Populated vendor info
  average_rating: number;
  total_ratings?: number;
  tags: ApiTag[];
  collections: string[];
  ratings: ApiRating[];
  size_guide?: string;
  applied_discount?: string;
  discounted_price?: number;
  discount_percentage?: number;
  /** Made-to-order clothing: what the default styles add to base_price. */
  default_styles_price?: number;
  /**
   * Set by the server on card lists: what the product page opens at (first
   * colour, its first size, default styles, discount as checkout applies it).
   */
  listing_price?: number;
  /** The same before any discount (struck through when higher). */
  listing_price_before_discount?: number;
  scheduled_activation_date?: string;
  seo?: Record<string, unknown>;
  metafields?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;

  // Kind-specific — only one is non-null per product
  clothing?: ApiClothing;
  fabric?: ApiFabricSubDoc;
  accessory?: ApiAccessorySubDoc;

  /** Computed per-variant stock availability (PDP + listings). */
  availability?: ApiAvailability;
}

// ─── Pagination Wrappers ──────────────────────────────────────

/** Products pagination (GET /products) */
export interface ApiProductPaginated {
  total_items: number;
  data: ApiProduct[];
  total_pages: number;
  current_page: number;
  has_next_page: boolean;
  has_previous_page: boolean;
  page_size: number;
}

/** Business pagination (GET /business/public) — different shape! */
export interface ApiBusinessPaginated {
  data: ApiBusinessPublic[];
  total: number;
  page: number;
  pages: number;
}

// ─── Business / Vendor Types ──────────────────────────────────

/**
 * Vendor social HANDLES, not URLs — the link is built in lib/social.ts.
 *
 * This was declared twice in this file. TypeScript merges duplicate
 * interfaces, so the effective type gained `facebook`, `website` and `email`,
 * none of which the backend stores: `social_links.email` typechecked happily
 * and was forever undefined, which is how the vendor panel ended up showing
 * an invented "help@vendor.com".
 */
export interface ApiSocialLinks {
  instagram?: string;
  twitter?: string;
  pinterest?: string;
  youtube?: string;
  tiktok?: string;
}

export interface ApiBusinessPublic {
  _id: string;
  business_name: string;
  /** Shop address: /s/<slug>. Missing on stores not given one yet. */
  slug?: string | null;
  business_logo_url?: string;
  business_logo_svg_url?: string;
  cover_image_url?: string;
  theme_color?: string;
  description?: string;
  business_category?: string;
  business_address?: string;
  city?: string;
  state?: string;
  country?: string;
  website?: string;
  social_links?: ApiSocialLinks;
  average_rating?: number;
  total_ratings?: number;
  total_items_sold?: number;
  success_rate?: number;
  is_featured?: boolean;
  year_founded?: string;
  /** True when the vendor currently has at least one active discounted product. */
  has_active_discount?: boolean;
  /** Count of the vendor's active products (0 → empty shop). */
  total_products?: number;
  /** Takes made-to-measure (bespoke) requests; missing means yes. */
  accepts_bespoke?: boolean;
  /**
   * What the store says it sells: made_to_measure, ready_to_wear, fabric,
   * accessories. Empty for stores that haven't answered yet.
   */
  offerings?: string[];
  createdAt: string;
}

/** Returned by GET /business/public/:id (adds computed fields) */
export interface ApiBusinessPublicDetail extends ApiBusinessPublic {
  total_products: number;
  followers_count: number;
  successful_deliveries?: number;
  /**
   * True when the vendor already has as many orders in progress as their
   * capacity setting allows. Their items are blocked at checkout preview, so
   * the storefront says so up front rather than letting it surprise anyone.
   */
  at_capacity?: boolean;
  /** Verified by Qlozet (the platform's verification tier). */
  verified?: boolean;
}

// ─── Ratings / Reviews ────────────────────────────────────────

export interface ApiProductRatingsResponse {
  average_rating: number;
  total_ratings: number;
  distribution: Record<string, number>;
  reviews: ApiRating[];
}

export interface ApiVendorReview {
  product_id: string;
  product_name: string;
  user: { _id: string; full_name: string };
  value: number;
  comment?: string;
}

export interface ApiVendorReviewsResponse {
  reviews: ApiVendorReview[];
  total: number;
  page: number;
  pages: number;
}

// ─── Collections ──────────────────────────────────────────────

export interface ApiCollection {
  _id: string;
  name?: string;
  title?: string;
  slug?: string;
  description?: string;
  image?: ApiProductImage;
  cover_image?: string;
  is_active?: boolean;
  products?: ApiProduct[];
  product_count?: number;
  is_featured?: boolean;
  createdAt?: string;
}

// ─── Taxonomy ─────────────────────────────────────────────────

export interface ApiTaxonomyNode {
  _id: string;
  name: string;
  slug: string;
  kind?: string;
  parent?: string;
  children?: ApiTaxonomyNode[];
}

// ─── Recommendations ──────────────────────────────────────────

export type ReasonCode =
  | 'STYLE_MATCH'
  | 'AESTHETIC_MATCH'
  | 'TRUSTED_VENDOR'
  | 'FAST_ETA'
  | 'PRICE_FIT'
  | 'FIT_COMPATIBLE'
  | 'TRENDING';

export interface ApiFeedItem {
  itemId: string;
  position: number;
  stream: string;
  reasonCodes: ReasonCode[];
  explanations: string[];
  name: string;
  price: number;
  vendor: string;
  /** Full populated product object (hydrated by backend) */
  product?: ApiProduct;
}

export interface ApiVendorFeedItem {
  vendorId: string;
  vendorName: string;
  vendorLogo?: string;
  vendorScore: number;
  reasonCodes: string[];
  explanations: string[];
  products: ApiFeedItem[];
  successRate?: number;
  isFeatured?: boolean;
}

export interface ApiFeedResponse {
  requestId: string;
  items: ApiFeedItem[];
  stream?: string;
}

export interface ApiVendorFeedResponse {
  requestId: string;
  vendors: ApiVendorFeedItem[];
}

/** A store behind the stylist's picks (backend ask-stores.ts). */
export interface ApiStylistStore {
  business_id: string;
  business_name: string;
  slug: string | null;
  business_logo_url: string | null;
  cover_image_url: string | null;
  city: string | null;
  state: string | null;
  verified: boolean;
  accepts_bespoke: boolean;
  /** How many of the answer's products come from this store. */
  picks: number;
  product_ids: string[];
  average_rating: number;
  total_ratings: number;
}

export interface ApiAskResponse {
  reply: string;
  products: ApiProduct[];
  /** The stores behind the picks, best pick's store first. Absent from older backends. */
  stores?: ApiStylistStore[];
  tokensUsed: number;
  /** The saved thread this exchange belongs to; send it back to continue it. Null for signed-out callers. */
  conversation_id?: string | null;
}

/** One row of the stylist history list. */
export interface ApiAskConversationSummary {
  _id: string;
  title: string;
  message_count: number;
  last_message_at: string;
  createdAt: string;
}

/** A saved stylist conversation, with the products each reply showed. */
export interface ApiAskConversation {
  _id: string;
  title: string;
  last_message_at: string;
  messages: {
    role: 'user' | 'assistant';
    content: string;
    at: string;
    products: ApiProduct[];
    stores?: ApiStylistStore[];
  }[];
}

// ─── Query Parameter Types ────────────────────────────────────

export interface ProductQueryParams {
  page?: number;
  size?: number;
  kind?: 'clothing' | 'fabric' | 'accessory';
  search?: string;
  status?: 'active' | 'draft' | 'archived';
  business_id?: string;
  product_type?: string;
  category?: string;
  audience?: string;
  /** Clothing type filter: customize (bespoke) vs non_customize (ready-to-wear). */
  type?: 'customize' | 'non_customize';
  /** Price range on the effective (discounted-or-base) price. */
  minPrice?: number;
  maxPrice?: number;
  /** Only products with an active discount. */
  on_sale?: boolean;
  /** Only products currently in stock. */
  in_stock?: boolean;
  sortBy?: 'rating' | 'date' | 'relevance' | 'price';
  order?: 'asc' | 'desc';
}

export interface VendorQueryParams {
  page?: number;
  limit?: number;
  search?: string;
  /** Only vendors who take bespoke work — for the quote-request picker. */
  bespoke?: boolean;
  /** Order: 'active' (most sold, the default), 'newest', or 'name' (A to Z). */
  sort?: 'active' | 'newest' | 'name';
}

// ─── Vendor Collection Pagination ─────────────────────────────

export interface ApiCollectionPaginated {
  total_items: number;
  data: ApiCollection[];
  total_pages: number;
  current_page: number;
  has_next_page: boolean;
  has_previous_page: boolean;
  page_size: number;
}

// ─── Vendor Discounts ─────────────────────────────────────────

export type DiscountType =
  | 'percentage'
  | 'fixed'
  | 'store_wide'
  | 'flash_percentage'
  | 'flash_fixed'
  | 'category_specific';

export interface ApiDiscount {
  _id: string;
  type: DiscountType;
  value: number;
  title?: string;
  description?: string;
  start_date?: string;
  end_date?: string;
  is_active: boolean;
}

export interface FeedQueryParams {
  limit?: number;
  budgetMax?: number;
  deadlineDays?: number;
  category?: string;
  gender?: string;
  /** Only sale items, still ranked for this shopper (For You). */
  onSale?: boolean;
}

export interface ApiSizeMeasurement {
  body_part: string;
  min: number;
  max: number;
}

export interface ApiSizeDefinition {
  label: string;
  sort_order: number;
  measurements: ApiSizeMeasurement[];
}

export interface ApiFitAllowance {
  body_part: string;
  value: number;
}

export interface ApiFitType {
  name: string;
  label: string;
  description: string;
  allowances: ApiFitAllowance[];
}

export interface ApiSizeGuide {
  _id: string;
  title: string;
  description?: string;
  unit: string;
  body_parts: string[];
  sizes: ApiSizeDefinition[];
  fit_types?: ApiFitType[];
}

export interface ApiSizeBreakdown {
  body_part: string;
  customer_value: number;
  range: string;
  fits: boolean;
  note: string | null;
}

export interface ApiGarmentMeasurement {
  body_part: string;
  body_range: string;
  garment_range: string;
  ease: number;
  fit_label: string;
}

export interface ApiSizeRecommendation {
  recommended_size: string;
  confidence: number;
  unit: string;
  breakdown: ApiSizeBreakdown[];
  garment_measurements?: ApiGarmentMeasurement[];
}

// ═══════════════════════════════════════════════════════════════
//  Helper Extractors
//  Pure functions to pull common display values from backend
//  shapes. Not normalizers — just convenience getters.
// ═══════════════════════════════════════════════════════════════

/** Get the display name for any product kind */
export function getProductName(p: ApiProduct): string {
  if (p.kind === 'clothing' && p.clothing) return p.clothing.name;
  if (p.kind === 'fabric' && p.fabric) return p.fabric.name;
  if (p.kind === 'accessory' && p.accessory) return p.accessory.name;
  return 'Untitled Product';
}

/**
 * What the default styles add to a made-to-order listing (0 otherwise): the
 * listing price is the outfit as pictured, not the craftsmanship alone.
 */
export function getDefaultStylesPrice(p: ApiProduct): number {
  if (p.kind !== 'clothing' || p.clothing?.type !== 'customize') return 0;
  return Math.max(0, Number(p.default_styles_price) || 0);
}

/** The craftsmanship price alone (discounted when on sale), without styles. */
export function getCraftPrice(p: ApiProduct): number {
  if (p.discounted_price != null && p.discounted_price > 0) return p.discounted_price;
  return p.base_price;
}

/** A server listing price, when this product came with one. */
function serverListingPrice(p: ApiProduct): { now: number; before: number } | null {
  const now = Number(p.listing_price);
  if (p.listing_price == null || !Number.isFinite(now)) return null;
  const before = Number(p.listing_price_before_discount);
  return { now, before: Number.isFinite(before) && before > 0 ? before : now };
}

/**
 * The card price: what the product page opens at. The server's listing
 * price when sent; otherwise discounted (or base) price + default styles.
 */
export function getProductPrice(p: ApiProduct): number {
  const listed = serverListingPrice(p);
  if (listed) return listed.now;
  return getCraftPrice(p) + getDefaultStylesPrice(p);
}

/**
 * What a listed price buys, when it is not one item: fabric is priced per
 * yard, or per piece when sold only by the piece (its listing price is the
 * piece price). Undefined for clothing and accessories.
 */
export function getPriceUnit(p: ApiProduct): string | undefined {
  if (p.kind !== 'fabric') return undefined;
  return p.fabric?.sold_by === 'piece' ? '/piece' : '/yd';
}

/** Get the original price (before discount). Returns base_price. */
export function getProductOriginalPrice(p: ApiProduct): number {
  const listed = serverListingPrice(p);
  if (listed) return listed.before;
  return p.base_price + getDefaultStylesPrice(p);
}

/** Check if product has an active discount */
export function hasDiscount(p: ApiProduct): boolean {
  const listed = serverListingPrice(p);
  if (listed) return listed.before > listed.now;
  return (
    p.discounted_price != null &&
    p.discounted_price > 0 &&
    p.discounted_price < p.base_price
  );
}

/** Get the first image URL for any product kind */
export function getProductImage(p: ApiProduct): string {
  const images = getProductImages(p);
  return images[0] ?? '';
}

/** Get all image URLs for any product kind */
export function getProductImages(p: ApiProduct): string[] {
  let imgs: ApiProductImage[] = [];
  if (p.kind === 'clothing' && p.clothing?.images) {
    imgs = p.clothing.images;
  } else if (p.kind === 'fabric' && p.fabric?.images) {
    imgs = p.fabric.images;
  } else if (p.kind === 'accessory' && p.accessory?.images) {
    imgs = p.accessory.images;
  }
  return imgs.map((img) => img.url).filter(Boolean);
}

/** Get the product description */
export function getProductDescription(p: ApiProduct): string {
  if (p.kind === 'clothing') return p.clothing?.description ?? '';
  if (p.kind === 'fabric') return p.fabric?.description ?? '';
  if (p.kind === 'accessory') return p.accessory?.description ?? '';
  return '';
}

/** Get the taxonomy (categories, product_type, audience, attributes) */
export function getProductTaxonomy(p: ApiProduct): ApiTaxonomy | null {
  if (p.kind === 'clothing') return p.clothing?.taxonomy ?? null;
  if (p.kind === 'fabric') return p.fabric?.taxonomy ?? null;
  if (p.kind === 'accessory') return p.accessory?.taxonomy ?? null;
  return null;
}

/** Get available colors as { name, hex } pairs */
export function getProductColors(p: ApiProduct): { name: string; hex: string }[] {
  if (p.kind === 'clothing' && p.clothing?.color_variants) {
    return p.clothing.color_variants.map((cv) => ({
      name: cv.name || cv.color_name || '',
      hex: cv.hex || cv.hex_code || '',
    }));
  }
  if (p.kind === 'fabric' && p.fabric?.colors) {
    return p.fabric.colors;
  }
  if (p.kind === 'accessory' && p.accessory?.variants) {
    // Accessory variants are a flat colour+size list, so the same colour
    // repeats once per size - de-duplicate by name.
    const seen = new Map<string, { name: string; hex: string }>();
    for (const v of p.accessory.variants) {
      const name = v.color?.name ?? '';
      if (!name || seen.has(name)) continue;
      seen.set(name, { name, hex: v.color?.hex ?? '' });
    }
    return Array.from(seen.values());
  }
  return [];
}

/** Get available sizes */
export function getProductSizes(p: ApiProduct): string[] {
  if (p.kind === 'clothing' && p.clothing?.color_variants) {
    const sizes = new Set<string>();
    for (const cv of p.clothing.color_variants) {
      for (const v of cv.variants ?? []) {
        if (v.size) sizes.add(v.size);
      }
    }
    return Array.from(sizes);
  }
  if (p.kind === 'fabric' && p.fabric?.variants) {
    return p.fabric.variants.map((v) => v.size).filter(Boolean) as string[];
  }
  if (p.kind === 'accessory' && p.accessory?.variants) {
    // Was `v.name`, a field accessory variants have never had, so this always
    // returned [] and the size pills never rendered.
    return Array.from(
      new Set(
        p.accessory.variants.map((v) => v.size).filter(Boolean) as string[],
      ),
    );
  }
  return [];
}

/** Get the product type label (e.g. "CUSTOMIZABLE", "FABRIC YARD", "ACCESSORY") */
export function getProductTag(p: ApiProduct): string {
  if (p.kind === 'clothing' && p.clothing?.type === 'customize') return 'CUSTOMIZABLE';
  if (p.kind === 'fabric') return 'FABRIC YARD';
  if (p.kind === 'accessory') return 'ACCESSORY';
  if (p.tags?.length > 0 && p.tags[0]?.name) return p.tags[0].name.toUpperCase();
  return '';
}

/**
 * The vendor's making time: made-to-order clothing only. A ready-to-wear
 * piece ships within the platform's standard time, so it has none of its own
 * (older listings carry a stray 2 from the vendor form).
 */
export function getTurnaroundDays(p: ApiProduct): number | null {
  if (p.kind === 'clothing' && p.clothing?.type === 'customize') {
    return p.clothing.turnaround_days || null;
  }
  return null;
}

/** Get fabric price per yard (fabric only) */
export function getFabricPricePerYard(p: ApiProduct): number | null {
  if (p.kind === 'fabric' && p.fabric?.price_per_yard != null) {
    return p.fabric.price_per_yard;
  }
  return null;
}

// ═══════════════════════════════════════════════════════════════
//  Cart Selections
//  Mirrors backend OrderItemSelectionsDto for add-to-cart
// ═══════════════════════════════════════════════════════════════

export interface CartColorVariantSelection {
  color_variant_id: string;
  size?: string;
  quantity?: number;
}

export interface CartFabricSelection {
  fabric_id: string;
  yardage?: number;
  size?: string;
  quantity?: number;
  /** Whole pieces of a fabric sold by the piece. */
  pieces?: number;
}

export interface CartStyleSelection {
  style_id: string;
}

export interface CartAccessorySelection {
  accessory_id: string;
  // Optional: the variant only pins stock. Accessories are priced at their base
  // price, so an accessory without a variant is still a valid selection.
  variant_id?: string;
  quantity?: number;
}

export interface CartAddonSelection {
  addon_id: string;
  variant_id: string;
  quantity?: number;
}

export interface CartSelections {
  color_variant_selections?: CartColorVariantSelection[];
  fabric_selections?: CartFabricSelection[];
  style_selections?: CartStyleSelection[];
  accessory_selections?: CartAccessorySelection[];
  addon_selections?: CartAddonSelection[];
}

// ═══════════════════════════════════════════════════════════════
//  Checkout Preview
//  Response from POST /orders/checkout-preview
// ═══════════════════════════════════════════════════════════════

export interface CourierRate {
  courier_id: string | number;
  courier_name: string;
  courier_image: string;
  service_code: string;
  rate_amount: number;
  delivery_eta: string;
  delivery_eta_time: string;
  insurance_fee: number;
  insurance_code: string;
  /** YYYY-MM-DD: vendor's making time + this courier's days on the road. */
  arrives_from?: string;
  arrives_to?: string;
  transit_days?: { min: number; max: number } | null;
}

export interface VendorShippingRate {
  business_id: string;
  business_name: string;
  items: { product_id: string; product_name: string }[];
  request_token: string;
  /** Days before this vendor's parcel is ready to ship. */
  making_days?: { min: number; max: number };
  rates: CourierRate[];
  cheapest_rate: number;
  fastest_rate: number;
}

export interface FabricTransferRate {
  fabric_vendor_id: string;
  fabric_vendor_name: string;
  tailor_vendor_id: string;
  tailor_vendor_name: string;
  fabric_product_id: string;
  fabric_name: string;
  fabric_yards: number;
  request_token: string;
  rates: CourierRate[];
  cheapest_rate: number;
  fastest_rate: number;
}

export interface UnavailableItem {
  product_id: string;
  product_name: string;
  reason: string;
}

export interface CheckoutPreviewResponse {
  vendor_shipping: VendorShippingRate[];
  fabric_transfers: FabricTransferRate[];
  total_shipping_fee: number;
  subtotal: number;
  total: number;
  /** Cart lines no longer purchasable — block checkout when non-empty. */
  unavailable_items?: UnavailableItem[];
}

// ═══════════════════════════════════════════════════════════════
//  Create Order
//  Payload for POST /orders
// ═══════════════════════════════════════════════════════════════

export interface OrderItemPayload {
  product_id: string;
  note?: string;
  quantity?: number;
  selections: CartSelections;
  // Customer-supplied external fabric ("use my own fabric") applied to this
  // clothing item, carried through so the backend persists it on the order.
  applied_fabric_id?: string;
  applied_fabric_yards?: number;
  /** Saved measurement-set NAME this garment is sewn to (per-item snapshot). */
  measurement_set_name?: string;
}

export interface SelectedShipping {
  business_id: string;
  request_token: string;
  courier_id: string;
  service_code: string;
  courier_name: string;
  shipping_fee: number;
}

export interface SelectedFabricTransfer {
  fabric_vendor_id: string;
  tailor_vendor_id: string;
  fabric_product_id: string;
  fabric_yards: number;
  request_token: string;
  courier_id: string;
  service_code: string;
  courier_name: string;
  shipping_fee: number;
}

export interface CreateOrderPayload {
  items: OrderItemPayload[];
  selected_shipping?: SelectedShipping[];
  selected_fabric_transfers?: SelectedFabricTransfer[];
  address_id?: string;
  payment_method?: 'paystack' | 'wallet';
  /** Charge currency — 'USD' routes the card charge to Stripe (Phase 3). */
  currency?: string;
  /** Saved measurement set to snapshot for custom items (defaults to active). */
  measurement_set_name?: string;
}

// ═══════════════════════════════════════════════════════════════
//  Order Response
//  Returned from POST /orders
// ═══════════════════════════════════════════════════════════════

// POST /orders returns { order, transaction, payment }. For a card order the
// Paystack authorization URL is `payment.paymentUrl` (NOT a top-level
// authorization_url); for a wallet order `payment` carries the wallet result.
export interface OrderResponse {
  order?: {
    _id?: string;
    reference?: string;
    status?: string;
    total?: number;
    subtotal?: number;
    shipping_fee?: number;
    type?: string;
  };
  transaction?: {
    reference?: string;
    amount?: number;
    status?: string;
    metadata?: Record<string, unknown>;
  };
  payment?: {
    // Paystack (card) branch
    paymentUrl?: string; // authorization URL to redirect to
    reference?: string;
    access_code?: string;
    amount?: number;
    // Wallet branch
    method?: string;
    paid?: boolean;
    wallet_balance_after?: number;
    // Stripe (international card) branch
    processor?: string;
    authorization_url?: string;
    charge_currency?: string;
    charge_amount_minor?: number;
  };
  // Legacy top-level fields — kept optional for backward-compat only.
  reference?: string;
  authorization_url?: string;
}

// ═══════════════════════════════════════════════════════════════
//  Customer Orders (GET /orders/customer)
//  Paginated list of the logged-in customer's orders. The product is
//  populated with just the fields the profile needs to render.
// ═══════════════════════════════════════════════════════════════

export type ApiOrderStatus =
  | 'pending'
  | 'in_review'
  | 'processing'
  | 'in_transit'
  | 'completed'
  | 'cancelled'
  | 'returned';

/** Product as populated on an order item (subset of ApiProduct). */
export interface ApiOrderProduct {
  _id: string;
  kind?: 'clothing' | 'fabric' | 'accessory';
  base_price?: number;
  clothing?: {
    name?: string;
    type?: 'customize' | 'non_customize';
    images?: ApiProductImage[];
    // Embedded catalogs a customize item's selections point into (by _id).
    styles?: ApiOrderEmbeddedOption[];
    fabrics?: ApiOrderEmbeddedOption[];
    accessories?: ApiOrderEmbeddedOption[];
  };
  accessory?: { name?: string; images?: ApiProductImage[] };
  fabric?: { name?: string; images?: ApiProductImage[] };
}

// A style/fabric/accessory embedded on a clothing product (the target of a
// customize item's selection ids).
export interface ApiOrderEmbeddedOption {
  _id?: string;
  name?: string;
  images?: ApiProductImage[];
}

export interface ApiOrderItemPricing {
  base: number;
  styles_total: number;
  /** Fabric chosen from the garment's own options. */
  fabric_total: number;
  /**
   * Fabric applied from the marketplace, charged as its own line and left out
   * of `final` because it is the fabric vendor's revenue. Without it the
   * customer's rows do not sum to what they paid.
   */
  external_fabric?: number;
  variant_total: number;
  accessories_total: number;
  addons_total: number;
  before_discount: number;
  discount: number;
  final: number;
}

export interface ApiOrderVariantSelection {
  size?: string;
  quantity?: number;
  price?: number;
  total_amount?: number;
}

export interface ApiOrderFabricSelection {
  yardage?: number;
  quantity?: number;
  price?: number;
  total_amount?: number;
  // Id into the product's embedded clothing.fabrics (not a standalone Fabric).
  fabric_id?: string;
}

/** The marketplace fabric applied to a garment, as the order populates it. */
export interface ApiAppliedFabric {
  _id?: string;
  fabric?: { name?: string; images?: ApiProductImage[] };
  business?: { business_name?: string } | string | null;
}

export interface ApiOrderItem {
  product: ApiOrderProduct | string | null;
  applied_fabric?: ApiAppliedFabric | string | null;
  applied_fabric_yards?: number;
  business?: { _id: string; business_name?: string; business_logo_url?: string } | string | null;
  color_variant_selections?: ApiOrderVariantSelection[];
  fabric_selections?: ApiOrderFabricSelection[];
  style_selections?: { quantity?: number; price?: number; total_amount?: number; style_id?: string }[];
  accessory_selections?: { quantity?: number; price?: number; total_amount?: number; accessory_id?: string }[];
  addon_selections?: { quantity?: number; price?: number; total_amount?: number }[];
  note?: string;
  total_price?: number;
  pricing?: ApiOrderItemPricing;
}

export interface ApiOrderShipment {
  _id?: string;
  business?: string | { _id?: string; business_name?: string };
  courier_name?: string;
  tracking_number?: string;
  /** Public tracking page, when the courier aggregator provides one. */
  tracking_url?: string | null;
  status?: string;
  shipment_type?: string;
  rejected?: boolean;
  shipped_at?: string;
  delivered_at?: string;
  /** Every courier update, oldest first (status is the courier's own word). */
  tracking_events?: { status: string; at: string; message?: string | null }[];
}

export interface ApiBespokeDesign {
  _id?: string;
  name?: string;
  category?: string;
  gender?: string;
  design_images?: string[];
  reference_images?: string[];
  description?: string;
}

export interface ApiCustomerOrder {
  _id: string;
  reference?: string;
  status: ApiOrderStatus;
  type?: 'standard' | 'bespoke';
  subtotal: number;
  shipping_fee: number;
  total: number;
  items: ApiOrderItem[];
  shipments?: ApiOrderShipment[];
  bespoke_design?: ApiBespokeDesign | string | null;
  payment_status?: 'unpaid' | 'paid';
  refund_status?: 'none' | 'partial' | 'refunded';
  /** 'stripe' = paid by card in another currency; its refunds go back to that card. */
  processor?: 'paystack' | 'flutterwave' | 'stripe';
  /** Naira → presentment rate locked at checkout. */
  fx_rate?: number;
  presentment_currency?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ApiCustomerOrdersPaginated {
  data: ApiCustomerOrder[];
  total_items: number;
  total_pages: number;
  current_page: number;
  has_next_page: boolean;
  has_previous_page: boolean;
  page_size: number;
}
