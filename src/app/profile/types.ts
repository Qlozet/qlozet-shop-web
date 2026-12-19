// ─── Profile Page Types ──────────────────────────────────────
export type ActiveSection =
  | 'welcome'
  | 'personal-info'
  | 'address-book'
  | 'add-address'
  | 'wallet'
  | 'wallet-detail'
  | 'fund-wallet'
  | 'fund-wallet-success'
  | 'buy-tokens'
  | 'confirm-token-purchase'
  | 'token-purchase-success'
  | 'orders'
  | 'order-detail'
  | 'order-item-detail'
  | 'return-order'
  | 'track-order'
  | 'track-return'
  | 'measurements'
  | 'measurement-detail'
  | 'add-measurement'
  | 'measurement-form'
  | 'measurement-results'
  | 'account-security'
  | 'change-password'
  | 'notifications'
  | 'following'
  | 'reserved-fabric'
  | 'open-store';

export type OrderStatus =
  | 'Pending'
  | 'Processing'
  | 'Shipped'
  | 'Delivered'
  | 'Returned'
  | 'Refused';

// ─── Measurement Types (aligned with backend MeasurementInputDto) ──
export interface MeasurementValues {
  chest: number;
  waist: number;
  hip: number;
  shoulder_breadth: number;
  arm_length: number;
  leg_length: number;
  bicep: number;
  forearm: number;
  thigh: number;
  calf: number;
  wrist: number;
  ankle: number;
  height: number;
  shoulder_to_crotch: number;
}

export const MEASUREMENT_LABELS: Record<keyof MeasurementValues, string> = {
  chest: 'Chest',
  waist: 'Waist',
  hip: 'Hips',
  // The model's value is the straight line between the shoulder bones, not a
  // tailor's seam-to-seam width; the label says so, so manual entries match.
  shoulder_breadth: 'Shoulder Breadth',
  arm_length: 'Arm Length',
  leg_length: 'Leg Length',
  bicep: 'Bicep',
  forearm: 'Forearm',
  thigh: 'Thigh',
  calf: 'Calf',
  wrist: 'Wrist',
  ankle: 'Ankle',
  height: 'Height',
  shoulder_to_crotch: 'Torso Length',
};

/**
 * Where the tape goes, for the points people measure differently. These match
 * the definitions the AI estimate uses (BodyM / ANSUR), so a typed value and
 * an estimated one mean the same thing to the tailor. Shown under the label.
 */
export const MEASUREMENT_HINTS: Partial<Record<keyof MeasurementValues, string>> = {
  chest: 'Around the fullest part of the chest, tape level.',
  waist: 'Around the natural waist, just above the navel.',
  hip: 'Around the fullest part of the hips and seat.',
  shoulder_breadth: 'Straight line between the two shoulder bones, across the back. Not along a shirt seam.',
  arm_length: 'Shoulder bone to wrist bone, arm relaxed at your side.',
  leg_length: 'From the crotch straight down to the floor.',
  shoulder_to_crotch: 'Top of the shoulder, down the front, to the crotch.',
  bicep: 'Around the fullest part of the upper arm, arm relaxed.',
  forearm: 'Around the fullest part of the forearm.',
  thigh: 'Around the fullest part of the thigh, just below the crotch.',
  calf: 'Around the fullest part of the calf.',
  wrist: 'Around the wrist bone.',
  ankle: 'Around the ankle bone.',
  height: 'Standing straight against a wall, without shoes.',
};

export const EMPTY_MEASUREMENTS: MeasurementValues = {
  chest: 0, waist: 0, hip: 0, shoulder_breadth: 0,
  arm_length: 0, leg_length: 0, bicep: 0, forearm: 0,
  thigh: 0, calf: 0, wrist: 0, ankle: 0,
  height: 0, shoulder_to_crotch: 0,
};

// ── Tailoring measurements ──────────────────────────────────────
// Derived by the AI prediction alongside the 14 body points: the numbers a
// tailor actually cuts from (inseam, sleeve length, nape-to-waist…). Each
// carries a confidence tier the UI surfaces as a chip.
export type TailoringTier =
  | 'input'
  | 'predicted'
  | 'measured'
  | 'estimated'
  | 'rough';

export interface TailoringMeasurement {
  name: string;
  label: string;
  value_cm: number;
  tier: TailoringTier;
  /** Expected absolute error in cm (per the model's held-out set), if known. */
  mae_cm?: number | null;
  method?: string;
}

/** Per-measurement provenance, keyed by name — persisted with the set. */
export type TailoringMeta = Record<
  string,
  { tier?: TailoringTier; mae_cm?: number | null; method?: string }
>;

/** Display labels; unknown keys fall back to a humanized name. */
export const TAILORING_LABELS: Record<string, string> = {
  inseam: 'Inside Leg (Inseam)',
  outseam: 'Outside Leg (Outseam)',
  // Two different lengths, about 20 cm apart: never label either just "Sleeve".
  sleeve_length: 'Sleeve (Neck to Wrist)',
  shoulder_to_wrist: 'Sleeve (Shoulder to Wrist)',
  shoulder_width: 'Shoulder Width (seam to seam)',
  across_back: 'Across Back',
  nape_to_waist: 'Back Length (Nape–Waist)',
  neck: 'Neck',
  neck_base: 'Neck Base',
  knee: 'Knee',
  mid_thigh: 'Mid Thigh',
  lower_thigh: 'Lower Thigh',
  belly_waist: 'Belly Waist',
  top_hip: 'High Hip',
  under_bust: 'Under Bust',
  waist_height: 'Waist Height',
  ankle_height: 'Ankle Height',
  neck_height: 'Neck Height',
};

export const tailoringLabel = (key: string): string =>
  TAILORING_LABELS[key] ??
  key.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/** Tier → chip copy + colors. Keep the science in tooltips, not on screen. */
export const TIER_META: Record<TailoringTier, { label: string; color: string; bg: string }> = {
  input: { label: 'Entered', color: 'var(--text-muted)', bg: 'var(--bg-surface-elevated)' },
  predicted: { label: 'Predicted', color: '#166534', bg: 'rgba(34,197,94,0.12)' },
  measured: { label: 'Measured', color: '#166534', bg: 'rgba(34,197,94,0.12)' },
  estimated: { label: 'Calculated', color: 'var(--text-muted)', bg: 'var(--bg-surface-elevated)' },
  rough: { label: 'Verify', color: '#92400E', bg: 'rgba(245,158,11,0.15)' },
};

export interface MeasurementProfile {
  id: string;
  name: string;
  isDefault: boolean;
  unit: 'cm' | 'inch';
  values: MeasurementValues;
  /** Extra tailoring keys stored on the set beyond the core 14 (cm). */
  tailoring?: Record<string, number>;
  /** Per-measurement { tier, mae_cm, method } persisted with the set. */
  tailoringMeta?: TailoringMeta;
  /** Prediction inputs (height/weight_kg/gender/variant…) for audit. */
  inputs?: Record<string, unknown>;
  /** How earlier pieces made to this set fit; every tailor sees them. */
  fitNotes?: FitNote[];
}

/** One area an earlier piece was off (backend common/utils/fit-notes.ts). */
export interface FitNote {
  area: string;
  problem: string;
  garment?: string | null;
  order_reference?: string | null;
  created_at?: string | null;
}

export type ProductType = 'custom' | 'ready-to-wear' | 'fabric' | 'accessories' | 'bespoke';

export interface OrderItemPricing {
  base: number;
  styles_total: number;
  fabric_total: number;
  /** Marketplace fabric applied to the garment — its own charge. */
  external_fabric?: number;
  variant_total: number;
  accessories_total: number;
  addons_total: number;
  before_discount: number;
  discount: number;
  final: number;
}

export interface OrderItem {
  name: string;
  image: string;
  fabric: string;
  size: string;
  qty: number;
  price: number;
  productType: ProductType;
  vendor?: string;
  vendorLogo?: string;
  vendorRating?: string;
  /** Frozen itemized pricing snapshot from the backend (real numbers). */
  pricing?: OrderItemPricing;
  /** Custom (customize) item's design choices — populated styles/fabric/etc. */
  choices?: DesignChoice[];
  /** Name of the measurement set this garment was locked to at order time
   *  (e.g. "Dad") — from the per-item body_profile snapshot. */
  measurementSetName?: string;
  /** The order line's own id (Order again for one item). */
  itemId?: string;
  /** Catalog product id — used to review the item after delivery. */
  productId?: string;
  /** Vendor business id — used to scope a return request to the right vendor. */
  businessId?: string;
}

export interface PreshipReview {
  photos: string[];
  note?: string | null;
  status: 'pending_review' | 'approved' | 'changes_requested';
  submitted_at?: string;
  reviewed_at?: string | null;
  customer_note?: string | null;
}

/** Bespoke deposit + balance (backend orders/bespoke-payment-plan.ts). */
export interface PaymentPlanView {
  kind: 'deposit';
  quote_total: number;
  deposit_percent: number;
  deposit_amount: number;
  balance_amount: number;
  status: 'awaiting_deposit' | 'deposit_paid' | 'awaiting_balance' | 'paid' | 'forfeited';
  balance_due_at?: string | null;
  balance_paid_at?: string | null;
}

export interface Order {
  /** Order type from the backend ('standard' | 'bespoke' | ...). */
  type?: string;
  /** Bespoke orders paid as a deposit, then a balance at the pre-ship photos. */
  paymentPlan?: PaymentPlanView | null;
  /** Bespoke: the order agreement both sides agreed to, frozen at the deposit. */
  agreement?: import('@/components/OrderAgreementView').OrderAgreement | null;
  /** Bespoke pre-ship checkpoint — photos the tailor sent for approval. */
  preship?: PreshipReview | null;
  /** Post-delivery fit feedback, once given; `issues` say where it was off. */
  fitFeedback?: {
    fit: string;
    comment?: string | null;
    issues?: { area: string; problem: string }[];
  } | null;
  /** Bespoke, or has a custom line: made to the customer's measurements. */
  madeToFit?: boolean;
  id: string;
  orderNumber: string;
  date: string;
  total: number;
  status: OrderStatus;
  images: string[];
  items: OrderItem[];
  /** Real order-level figures (present for API-backed orders). */
  subtotal?: number;
  shippingFee?: number;
  tracking?: string;
  courier?: string;
  /** One per vendor delivery, each with its own courier and timeline. */
  parcels?: Parcel[];
  paymentStatus?: 'unpaid' | 'paid';
  refundStatus?: 'none' | 'partial' | 'refunded';
  /** Paid by card in another currency (Stripe): refunds go back to that card, at this rate. */
  paidByCard?: { currency: string; rate: number };
  /** Bespoke design attached to a custom outfit order (real data). */
  bespoke?: {
    name?: string;
    /** Free-text note the customer left (parsed out of the design payload). */
    notes?: string;
    category?: string;
    gender?: string;
    images: string[];
    referenceImages: string[];
    /** Structured design selections (styles, fabric, colour…) with name/image. */
    choices: DesignChoice[];
  };
}

export interface ParcelEvent {
  status: string;
  at: string;
  message?: string | null;
}

export interface Parcel {
  id: string;
  /** The vendor sending this parcel (matches OrderItem.businessId). */
  businessId?: string;
  vendor?: string;
  courier?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  status?: string;
  events: ParcelEvent[];
}

export interface DesignChoice {
  kind: string;
  label: string;
  name: string;
  image?: string;
  emoji?: string;
  swatch?: string;
}

export interface Transaction {
  id: string;
  type: 'points-earned' | 'points-spent' | 'ngn-deposit' | 'ngn-spent';
  description: string;
  date: string;
  amount: string;
  isPositive: boolean;
  detail?: {
    title: string;
    subtitle: string;
    image?: string;
    rewardPts: string;
    brands?: string[];
    usedBy?: string;
  };
}

export interface AddressEntry {
  id: string;
  name: string;
  lines: string[];
  isDefault: boolean;
}
