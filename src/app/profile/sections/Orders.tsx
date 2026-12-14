'use client';

import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Image from 'next/image';
import {
  Package, ChevronRight, ArrowLeft, MessageCircle, Ruler, Truck,
  RotateCcw, Loader2, Store, ShoppingBag, Star, ShieldCheck,
  BadgeCheck, Clock,
} from 'lucide-react';
import { thumb } from '@/lib/thumb';
import { api } from '@/lib/api';
import { toast } from 'sonner';
import { cardStyle, statusColors } from '../styles';
import { useCustomerOrders, fetchCustomerOrder } from '../useCustomerOrders';
import { consumeDeepLink } from '@/lib/deep-link';
import { useOrderAgain } from '@/hooks/useOrderAgain';
import type { ActiveSection, Order, OrderStatus, ProductType } from '../types';
import { WriteReviewModal } from '@/components/WriteReviewModal';
import { ReportProblemModal } from '@/components/ReportProblemModal';
import { MeasurementQuestionsCard } from '@/components/MeasurementQuestionsCard';
import { OrderChatModal } from '@/components/chat/OrderChatModal';
import { PaymentConfirmDialog } from '@/components/PaymentConfirmDialog';
import { useConfirm } from '@/components/ConfirmDialog';
import { OrderAgreementView } from '@/components/OrderAgreementView';
import { useWallet } from '@/hooks/useWallet';
import { useUnreadOrderMessages } from '@/hooks/useUnreadOrderMessages';
import { useCustomerReturns, findReturnFor, RETURN_STATUS_LABELS } from '@/hooks/useCustomerReturns';
import {
  FIT_AREAS,
  FIT_AREA_LABELS,
  FIT_PROBLEM_LABELS,
  MAX_FIT_ISSUES,
  describeFitIssue,
  problemsFor,
  type FitArea,
  type FitProblem,
} from '@/lib/fit-feedback';

// ─── Tokens ──────────────────────────────────────────────────
const INK = 'var(--text-primary)';
const ESPRESSO = 'var(--brand-fill)';
const BROWN = 'var(--brand-brown)';
const MUTE = 'var(--text-secondary)';
const FAINT = 'var(--text-muted)';

const TYPE_META: Record<ProductType, { label: string; bg: string; text: string }> = {
  'custom': { label: 'Custom', bg: 'rgba(249,115,22,0.1)', text: '#EA6A0E' },
  'ready-to-wear': { label: 'Ready to Wear', bg: 'rgba(34,197,94,0.1)', text: '#16A34A' },
  'fabric': { label: 'Fabric', bg: 'rgba(139,69,19,0.1)', text: '#8B4513' },
  'accessories': { label: 'Accessory', bg: 'rgba(184,148,31,0.12)', text: '#B8941F' },
  'bespoke': { label: 'Bespoke', bg: 'rgba(99,102,241,0.1)', text: '#5B5FD6' },
};

const ngn = (n?: number) => `₦${Math.round(n || 0).toLocaleString()}`;

// ─── Atoms ───────────────────────────────────────────────────
function Thumb({ src, alt, w, h, radius = 12, icon = 18 }: {
  src?: string; alt: string; w: number; h: number; radius?: number; icon?: number;
}) {
  return (
    <div className="flex-shrink-0 overflow-hidden flex items-center justify-center"
      style={{ width: w, height: h, borderRadius: radius, background: 'var(--bg-surface-elevated)' }}>
      {src
        ? <Image src={src} alt={alt} width={w} height={h} style={{ objectFit: 'cover', width: '100%', height: '100%' }} />
        : <Package size={icon} color="var(--text-muted)" />}
    </div>
  );
}

function TypePill({ type }: { type: ProductType }) {
  const m = TYPE_META[type];
  return (
    <span style={{ fontSize: '9px', fontWeight: 800, color: m.text, background: m.bg, padding: '3px 9px', borderRadius: '100px', textTransform: 'uppercase', letterSpacing: '0.05em', whiteSpace: 'nowrap' }}>
      {m.label}
    </span>
  );
}

function StatusPill({ status, big }: { status: OrderStatus; big?: boolean }) {
  const c = statusColors[status] ?? { bg: 'var(--bg-surface-elevated)', text: 'var(--text-secondary)' };
  return (
    <span style={{ fontSize: big ? '11px' : '9px', fontWeight: 800, color: c.text, background: c.bg, padding: big ? '5px 12px' : '3px 10px', borderRadius: '100px', textTransform: 'uppercase', letterSpacing: '0.05em', whiteSpace: 'nowrap' }}>
      {status}
    </span>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span style={{ fontSize: '10px', fontWeight: 600, color: 'var(--text-secondary)', background: 'var(--bg-surface-elevated)', padding: '4px 10px', borderRadius: '8px', textTransform: 'capitalize' }}>
      {children}
    </span>
  );
}

function KV({ label, value, strong }: { label: string; value: React.ReactNode; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between" style={{ gap: '12px' }}>
      <span style={{ fontSize: '12px', color: MUTE }}>{label}</span>
      <span style={{ fontSize: strong ? '13px' : '12px', fontWeight: strong ? 800 : 600, color: INK, textAlign: 'right' }}>{value}</span>
    </div>
  );
}

function Section({ title, right, children, pad = '16px 18px' }: {
  title?: string; right?: React.ReactNode; children: React.ReactNode; pad?: string;
}) {
  return (
    <div style={cardStyle}>
      <div className="flex flex-col" style={{ padding: pad, gap: '12px' }}>
        {title && (
          <div className="flex items-center justify-between">
            <span style={{ fontSize: '11px', fontWeight: 800, color: INK, textTransform: 'uppercase', letterSpacing: '0.08em' }}>{title}</span>
            {right}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

const apiErrMsg = (err: unknown, fallback: string) => {
  const anyErr = err as { response?: { data?: { message?: string | string[] } } };
  const msg = anyErr?.response?.data?.message;
  return (Array.isArray(msg) ? msg[0] : msg) || fallback;
};

// ─── Pre-ship approval (bespoke) ─────────────────────────────
// The tailor photographs the finished piece and the customer approves before
// it ships. No response for 72 hours auto-clears the gate on the backend.
// ─── Deposit + balance (bespoke) ─────────────────────────────
// Accepting a quote paid the deposit; the balance is asked for when the
// tailor sends photos of the finished piece, and paying it approves them.
const owesBalance = (plan?: Order['paymentPlan']) =>
  !!plan && (plan.status === 'deposit_paid' || plan.status === 'awaiting_balance');

function PaymentPlanCard({ order }: { order: Order }) {
  const plan = order.paymentPlan;
  if (!plan) return null;
  const naira = (n: number) => `₦${Math.round(n).toLocaleString()}`;
  const due = plan.balance_due_at ? new Date(plan.balance_due_at) : null;
  const line = (label: string, value: string, tone?: string) => (
    <div className="flex items-center justify-between" style={{ fontSize: '12.5px' }}>
      <span style={{ color: MUTE }}>{label}</span>
      <span style={{ fontWeight: 700, color: tone ?? INK }}>{value}</span>
    </div>
  );
  return (
    <Section title="Payment">
      <div className="flex flex-col" style={{ gap: '6px' }}>
        {line(`Deposit (${plan.deposit_percent}%)`, plan.status === 'awaiting_deposit' ? `${naira(plan.deposit_amount)} due` : `${naira(plan.deposit_amount)} paid`, plan.status === 'awaiting_deposit' ? undefined : '#2D6A4F')}
        {line(
          'Balance',
          plan.status === 'paid'
            ? `${naira(plan.balance_amount)} paid`
            : plan.status === 'forfeited'
              ? 'Not paid'
              : naira(plan.balance_amount),
          plan.status === 'paid' ? '#2D6A4F' : plan.status === 'forfeited' ? '#C0362C' : undefined,
        )}
        {line('Total', naira(plan.quote_total))}
      </div>
      <p style={{ fontSize: '12px', color: MUTE, lineHeight: 1.6, margin: 0 }}>
        {plan.status === 'deposit_paid' && 'Your tailor is making your outfit. You pay the balance when they send photos of the finished piece.'}
        {plan.status === 'awaiting_balance' && (due
          ? `Your outfit is ready. Pay the balance by ${due.toDateString()} and the tailor ships it.`
          : 'Your tailor is making the changes you asked for. You pay the balance once you’re happy with the new photos.')}
        {plan.status === 'paid' && 'Paid in full.'}
        {plan.status === 'forfeited' && 'The balance wasn’t paid in time, so the order was closed. The deposit covered the tailor’s work.'}
        {plan.status === 'awaiting_deposit' && 'Waiting for the deposit payment to go through.'}
      </p>
    </Section>
  );
}

function PreshipCard({ order, refetch }: { order: Order; refetch: () => void }) {
  const [preship, setPreship] = useState(order.preship ?? null);
  const [requesting, setRequesting] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'approve' | 'changes' | 'wallet' | 'card' | null>(null);
  const [choosingPay, setChoosingPay] = useState(false);
  const [confirmPay, setConfirmPay] = useState<'wallet' | 'card' | null>(null);
  const { walletBalance, refresh: refreshWallet } = useWallet();
  const plan = order.paymentPlan;
  const balanceDue = owesBalance(plan);

  if (!preship) return null;
  // Once shipped/delivered the checkpoint is history — don't clutter the page.
  if (preship.status !== 'pending_review' && (order.status === 'Shipped' || order.status === 'Delivered')) return null;

  const decide = async (approve: boolean) => {
    setBusy(approve ? 'approve' : 'changes');
    try {
      const res = await api.post(`/orders/${order.orderNumber}/preship/review`, {
        approve,
        note: note.trim() || undefined,
      });
      setPreship(res.data?.data ?? {
        ...preship,
        status: approve ? 'approved' : 'changes_requested',
        customer_note: note.trim() || null,
      });
      setRequesting(false);
      setNote('');
      toast.success(approve ? 'Approved. The tailor will ship your piece.' : 'Change request sent to the tailor.');
      refetch();
    } catch (err) {
      toast.error(apiErrMsg(err, 'Could not send your review. Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  // Deposit orders: paying the balance is the approval. Runs from the confirm
  // dialog; throws a readable message so the dialog can show it.
  const payBalance = async (method: 'wallet' | 'card'): Promise<'done' | 'redirected'> => {
    setBusy(method);
    try {
      const res = await api.post(`/orders/${order.orderNumber}/pay-balance`, { payment_method: method });
      const payment = res.data?.data?.payment;
      const url = payment?.authorization_url || payment?.paymentUrl;
      if (method === 'card') {
        if (!url) throw new Error('Could not open the card payment page. Please try again.');
        try { sessionStorage.setItem('pending_bespoke_payment', 'balance'); } catch {}
        window.location.href = url;
        return 'redirected';
      }
      return 'done';
    } catch (err) {
      if (err instanceof Error && !(err as { response?: unknown }).response) throw err;
      throw new Error(apiErrMsg(err, 'Could not take the payment. You were not charged.'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Section title="Pre-ship Approval">
      {preship.status === 'approved' && (
        <div className="flex items-center" style={{ gap: '8px', fontSize: '12px', fontWeight: 700, color: '#2D6A4F' }}>
          <BadgeCheck size={15} /> You approved. The tailor is shipping your piece.
        </div>
      )}
      {preship.status === 'changes_requested' && (
        <div className="flex flex-col" style={{ gap: '6px' }}>
          <div className="flex items-center" style={{ gap: '8px', fontSize: '12px', fontWeight: 700, color: '#EA6A0E' }}>
            <RotateCcw size={14} /> Changes requested. Waiting for the tailor to resubmit.
          </div>
          {preship.customer_note && (
            <p style={{ fontSize: '12px', color: MUTE, margin: 0 }}>&ldquo;{preship.customer_note}&rdquo;</p>
          )}
        </div>
      )}
      {preship.status === 'pending_review' && (
        <p style={{ fontSize: '12.5px', color: MUTE, lineHeight: 1.6, margin: 0 }}>
          {balanceDue && plan
            ? `Your outfit is finished! Check the photos below. Pay the ₦${Math.round(plan.balance_amount).toLocaleString()} balance to approve it and the tailor ships it, or tell them what to adjust.`
            : <>Your outfit is finished! Check the photos below. Approve it to ship, or
          tell the tailor what to adjust. If you don&apos;t respond within 72 hours it
          ships automatically.</>}
        </p>
      )}

      {preship.photos?.length > 0 && (
        <div className="flex flex-wrap" style={{ gap: '8px' }}>
          {preship.photos.map((url, i) => (
            <a key={i} href={url} target="_blank" rel="noreferrer" style={{ display: 'block' }}>
              <Image src={url} alt={`Finished piece ${i + 1}`} width={72} height={88}
                style={{ width: '72px', height: '88px', objectFit: 'cover', borderRadius: '10px', border: '1px solid var(--border-glass)' }} />
            </a>
          ))}
        </div>
      )}
      {preship.note && (
        <p style={{ fontSize: '12px', color: MUTE, margin: 0, fontStyle: 'italic' }}>
          Tailor&apos;s note: {preship.note}
        </p>
      )}

      {preship.status === 'pending_review' && (
        <div className="flex flex-col" style={{ gap: '10px' }}>
          {requesting && (
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="What should the tailor adjust? (e.g. sleeves feel long)"
              rows={2}
              style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--border-glass)', background: 'var(--bg-surface-elevated)', fontSize: '12.5px', color: INK, resize: 'vertical', outline: 'none' }}
            />
          )}
          <div className="flex" style={{ gap: '8px' }}>
            {!requesting && balanceDue && plan ? (
              choosingPay ? (
                <>
                  <button onClick={() => setConfirmPay('wallet')} disabled={busy !== null}
                    className="flex-1 flex items-center justify-center transition-opacity hover:opacity-90 disabled:opacity-60"
                    style={{ gap: '6px', padding: '11px', borderRadius: '10px', background: 'var(--brand-fill)', color: 'var(--brand-fill-text)', border: 'none', cursor: 'pointer', fontSize: '11px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    {busy === 'wallet' && <Loader2 size={13} className="animate-spin" />}
                    From wallet
                  </button>
                  <button onClick={() => setConfirmPay('card')} disabled={busy !== null}
                    className="flex-1 flex items-center justify-center transition-opacity hover:opacity-90 disabled:opacity-60"
                    style={{ gap: '6px', padding: '11px', borderRadius: '10px', border: '1.5px solid var(--brand-fill)', background: 'none', color: INK, cursor: 'pointer', fontSize: '11px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    {busy === 'card' && <Loader2 size={13} className="animate-spin" />}
                    By card
                  </button>
                  <button onClick={() => setChoosingPay(false)} disabled={busy !== null}
                    style={{ padding: '11px 14px', borderRadius: '10px', border: '1px solid var(--border-glass)', background: 'none', cursor: 'pointer', fontSize: '11px', fontWeight: 700, color: MUTE, textTransform: 'uppercase' }}>
                    Back
                  </button>
                </>
              ) : (
                <>
                  <button onClick={() => setChoosingPay(true)} disabled={busy !== null}
                    className="flex-1 flex items-center justify-center transition-opacity hover:opacity-90 disabled:opacity-60"
                    style={{ gap: '6px', padding: '11px', borderRadius: '10px', background: 'var(--brand-fill)', color: 'var(--brand-fill-text)', border: 'none', cursor: 'pointer', fontSize: '11px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    <BadgeCheck size={14} />
                    Approve &amp; pay ₦{Math.round(plan.balance_amount).toLocaleString()}
                  </button>
                  <button onClick={() => setRequesting(true)} disabled={busy !== null}
                    className="flex-1 transition-all hover:opacity-90 disabled:opacity-60"
                    style={{ padding: '11px', borderRadius: '10px', border: '1px solid var(--border-glass)', background: 'none', cursor: 'pointer', fontSize: '11px', fontWeight: 700, color: INK, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    Request Changes
                  </button>
                </>
              )
            ) : !requesting ? (
              <>
                <button onClick={() => decide(true)} disabled={busy !== null}
                  className="flex-1 flex items-center justify-center transition-opacity hover:opacity-90 disabled:opacity-60"
                  style={{ gap: '6px', padding: '11px', borderRadius: '10px', background: 'var(--brand-fill)', color: 'var(--brand-fill-text)', border: 'none', cursor: 'pointer', fontSize: '11px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  {busy === 'approve' ? <Loader2 size={13} className="animate-spin" /> : <BadgeCheck size={14} />}
                  Approve
                </button>
                <button onClick={() => setRequesting(true)} disabled={busy !== null}
                  className="flex-1 transition-all hover:opacity-90 disabled:opacity-60"
                  style={{ padding: '11px', borderRadius: '10px', border: '1px solid var(--border-glass)', background: 'none', cursor: 'pointer', fontSize: '11px', fontWeight: 700, color: INK, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Request Changes
                </button>
              </>
            ) : (
              <>
                <button onClick={() => decide(false)} disabled={busy !== null || !note.trim()}
                  className="flex-1 flex items-center justify-center transition-opacity hover:opacity-90 disabled:opacity-60"
                  style={{ gap: '6px', padding: '11px', borderRadius: '10px', background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)', cursor: 'pointer', fontSize: '11px', fontWeight: 800, color: '#EF4444', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  {busy === 'changes' && <Loader2 size={13} className="animate-spin" />}
                  Send Change Request
                </button>
                <button onClick={() => { setRequesting(false); setNote(''); }} disabled={busy !== null}
                  className="transition-all hover:opacity-90"
                  style={{ padding: '11px 16px', borderRadius: '10px', border: '1px solid var(--border-glass)', background: 'none', cursor: 'pointer', fontSize: '11px', fontWeight: 700, color: MUTE, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Back
                </button>
              </>
            )}
          </div>
        </div>
      )}
      {confirmPay && plan && (
        <PaymentConfirmDialog
          open
          onClose={() => setConfirmPay(null)}
          title="Approve and pay the balance"
          amount={plan.balance_amount}
          method={confirmPay}
          walletBalance={confirmPay === 'wallet' ? walletBalance : undefined}
          lines={[
            { label: 'Order', value: `#${order.orderNumber}` },
            { label: 'Quote', value: `₦${Math.round(plan.quote_total).toLocaleString()}` },
            { label: 'Deposit paid', value: `₦${Math.round(plan.deposit_amount).toLocaleString()}` },
          ]}
          note="Paying approves the finished piece from the photos, and the tailor ships it."
          onConfirm={() => payBalance(confirmPay)}
          success={{
            title: 'Balance paid',
            body: 'Your outfit is fully paid and approved. The tailor will ship it now; you can follow it under Track Order.',
          }}
          onDone={() => {
            setChoosingPay(false);
            refetch();
            refreshWallet?.();
          }}
        />
      )}
    </Section>
  );
}

/** A paid order with at least one listing (bespoke designs are made, not reordered). */
function canOrderAgain(order: Order): boolean {
  return (
    order.paymentStatus === 'paid' &&
    order.type !== 'bespoke' &&
    order.items.some((i) => !!i.productId && i.productType !== 'bespoke')
  );
}

// ─── Fit feedback (made to fit, post-delivery) ───────────────
// Bespoke orders and orders with a custom line. One rating per order; it
// aggregates onto the vendor's fit track record. When it wasn't perfect the
// customer can say where (optional), so the tailor's cut can be learned from.
const FIT_OPTIONS = [
  { value: 'perfect', label: 'Fits perfectly', color: '#2D6A4F' },
  { value: 'minor_issues', label: 'Minor issues', color: '#EA6A0E' },
  { value: 'poor', label: 'Poor fit', color: '#EF4444' },
] as const;

function FitFeedbackCard({ order, refetch }: { order: Order; refetch: () => void }) {
  const [given, setGiven] = useState(order.fitFeedback ?? null);
  const [fit, setFit] = useState<'perfect' | 'minor_issues' | 'poor' | null>(null);
  const [comment, setComment] = useState('');
  const [issues, setIssues] = useState<Partial<Record<FitArea, FitProblem>>>({});
  const [openArea, setOpenArea] = useState<FitArea | null>(null);
  // Keep the issues as fit notes the next tailor sees (on by default; the
  // customer can untick it, and remove notes later under Measurements).
  const [remember, setRemember] = useState(true);
  const [sending, setSending] = useState(false);
  const picked = Object.entries(issues).map(([area, problem]) => ({ area: area as FitArea, problem: problem as FitProblem }));

  // Tap an area to see its two problems; tap a problem to set it, again to clear.
  const pickProblem = (area: FitArea, problem: FitProblem) => {
    setIssues((cur) => {
      const next = { ...cur };
      if (next[area] === problem) delete next[area];
      else if (next[area] || Object.keys(next).length < MAX_FIT_ISSUES) next[area] = problem;
      return next;
    });
    setOpenArea(null);
  };

  if (given) {
    const opt = FIT_OPTIONS.find((o) => o.value === given.fit);
    return (
      <Section title="How did it fit?">
        <div className="flex items-center" style={{ gap: '8px', fontSize: '12px', fontWeight: 700, color: opt?.color ?? INK }}>
          <BadgeCheck size={15} /> You said: {opt?.label ?? given.fit}. Thanks, this helps us match you better.
        </div>
        {(given.issues?.length ?? 0) > 0 && (
          <div className="flex flex-wrap" style={{ gap: '6px' }}>
            {given.issues!.map((i) => (
              <span key={i.area} style={{ padding: '5px 10px', borderRadius: '100px', fontSize: '11px', fontWeight: 700, background: 'var(--bg-surface-elevated)', border: '1px solid var(--border-glass)', color: MUTE }}>
                {describeFitIssue(i)}
              </span>
            ))}
          </div>
        )}
      </Section>
    );
  }

  const submit = async () => {
    if (!fit) return;
    setSending(true);
    try {
      const sentIssues = fit === 'perfect' ? [] : picked;
      const res = await api.post(`/orders/${order.orderNumber}/fit-feedback`, {
        fit,
        comment: comment.trim() || undefined,
        ...(sentIssues.length ? { issues: sentIssues, save_fit_notes: remember } : {}),
      });
      setGiven(res.data?.data ?? { fit, comment: comment.trim() || null, issues: sentIssues });
      const saved = res.data?.data?.fit_notes_saved;
      toast.success(
        saved?.set_name
          ? `Thanks. Your next tailor will see this with your ${saved.set_name} measurements.`
          : 'Thanks for the fit feedback!',
      );
      refetch();
    } catch (err) {
      toast.error(apiErrMsg(err, 'Could not save your feedback. Please try again.'));
    } finally {
      setSending(false);
    }
  };

  return (
    <Section title="How did it fit?">
      <p style={{ fontSize: '12.5px', color: MUTE, lineHeight: 1.6, margin: 0 }}>
        Your honest answer goes on this tailor’s fit record, so other shoppers can see how well their pieces fit. If it doesn’t fit, check your saved measurements too.
      </p>
      <div className="flex flex-wrap" style={{ gap: '8px' }}>
        {FIT_OPTIONS.map((o) => {
          const active = fit === o.value;
          return (
            <button key={o.value} onClick={() => setFit(o.value)}
              className="transition-all active:scale-95"
              style={{ padding: '9px 16px', borderRadius: '100px', fontSize: '12px', fontWeight: 700, cursor: 'pointer',
                background: active ? o.color : 'var(--bg-surface-elevated)', color: active ? '#fff' : MUTE,
                border: active ? 'none' : '1px solid var(--border-glass)' }}>
              {o.label}
            </button>
          );
        })}
      </div>
      {fit && fit !== 'perfect' && (
        <div className="flex flex-col" style={{ gap: '8px' }}>
          <span style={{ fontSize: '12px', fontWeight: 700, color: INK }}>
            Where was it off? <span style={{ fontWeight: 500, color: MUTE }}>(optional)</span>
          </span>
          <div className="flex flex-wrap" style={{ gap: '6px' }}>
            {FIT_AREAS.map((area) => {
              const problem = issues[area];
              const open = openArea === area;
              const full = !problem && picked.length >= MAX_FIT_ISSUES;
              return (
                <button key={area} type="button" disabled={full}
                  onClick={() => setOpenArea(open ? null : area)}
                  className="transition-all active:scale-95 disabled:opacity-40"
                  style={{ padding: '6px 12px', borderRadius: '100px', fontSize: '11.5px', fontWeight: 700, cursor: full ? 'not-allowed' : 'pointer',
                    background: problem ? INK : 'var(--bg-surface-elevated)', color: problem ? 'var(--bg-surface)' : open ? INK : MUTE,
                    border: problem ? 'none' : open ? `1px solid ${INK}` : '1px solid var(--border-glass)' }}>
                  {FIT_AREA_LABELS[area]}{problem ? `: ${FIT_PROBLEM_LABELS[problem]}` : ''}
                </button>
              );
            })}
          </div>
          {openArea && (
            <div className="flex items-center flex-wrap" style={{ gap: '6px' }}>
              <span style={{ fontSize: '11.5px', color: MUTE }}>{FIT_AREA_LABELS[openArea]}:</span>
              {problemsFor(openArea).map((p) => {
                const active = issues[openArea] === p;
                return (
                  <button key={p} type="button" onClick={() => pickProblem(openArea, p)}
                    className="transition-all active:scale-95"
                    style={{ padding: '6px 12px', borderRadius: '100px', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer',
                      background: active ? INK : 'var(--bg-surface-elevated)', color: active ? 'var(--bg-surface)' : INK,
                      border: active ? 'none' : '1px solid var(--border-glass)' }}>
                    {FIT_PROBLEM_LABELS[p]}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
      {fit && fit !== 'perfect' && picked.length > 0 && (
        <label className="flex items-start" style={{ gap: '8px', cursor: 'pointer' }}>
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)}
            style={{ marginTop: '2px', accentColor: 'var(--brand-fill)', width: 15, height: 15, flexShrink: 0 }} />
          <span style={{ fontSize: '12px', color: INK, lineHeight: 1.5 }}>
            <b>Remember this for my next tailor</b>
            <span style={{ display: 'block', color: MUTE }}>
              They see it with your measurements, which stay as they are. You can remove it any time under Measurements.
            </span>
          </span>
        </label>
      )}
      {fit && fit !== 'perfect' && (
        <textarea
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Anything else? (optional)"
          rows={2}
          style={{ width: '100%', padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--border-glass)', background: 'var(--bg-surface-elevated)', fontSize: '12.5px', color: INK, resize: 'vertical', outline: 'none' }}
        />
      )}
      {fit && (
        <button onClick={submit} disabled={sending}
          className="w-full flex items-center justify-center transition-opacity hover:opacity-90 disabled:opacity-60"
          style={{ gap: '8px', padding: '12px', borderRadius: '12px', background: 'var(--brand-fill)', color: 'var(--brand-fill-text)', border: 'none', cursor: 'pointer', fontSize: '12px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
          {sending && <Loader2 size={14} className="animate-spin" />}
          {sending ? 'Sending…' : 'Submit Feedback'}
        </button>
      )}
    </Section>
  );
}

// Ordered → Processing → Shipped → Delivered (from the real order status).
function Progress({ status }: { status: OrderStatus }) {
  const reached = status === 'Delivered' ? 3 : status === 'Shipped' ? 2 : status === 'Processing' ? 1 : 0;
  const refused = status === 'Refused';
  const steps = ['Ordered', 'Processing', 'Shipped', 'Delivered'];
  if (refused) {
    return (
      <div className="flex items-center" style={{ gap: '10px', padding: '4px 0' }}>
        <div style={{ width: 22, height: 22, borderRadius: '50%', background: 'rgba(239,68,68,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <RotateCcw size={12} color="#EF4444" />
        </div>
        <span style={{ fontSize: '12px', fontWeight: 700, color: '#EF4444' }}>Order cancelled / refused</span>
      </div>
    );
  }
  return (
    <div className="flex items-center">
      {steps.map((step, i) => {
        const done = i <= reached;
        return (
          <React.Fragment key={step}>
            <div className="flex flex-col items-center" style={{ gap: '5px', flex: 'none', width: 56 }}>
              <div style={{ width: 22, height: 22, borderRadius: '50%', background: done ? ESPRESSO : 'var(--border-glass)', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'all .2s' }}>
                {done && <span style={{ color: 'var(--brand-fill-text)', fontSize: '10px', fontWeight: 800 }}>✓</span>}
              </div>
              <span style={{ fontSize: '9px', fontWeight: done ? 700 : 500, color: done ? INK : FAINT, textAlign: 'center' }}>{step}</span>
            </div>
            {i < 3 && <div style={{ flex: 1, height: 2, background: i < reached ? ESPRESSO : 'var(--border-glass)', marginBottom: 18, borderRadius: 2 }} />}
          </React.Fragment>
        );
      })}
    </div>
  );
}

/**
 * Where a refund goes, as the customer reads it: a card payment in another
 * currency goes back to that card in that currency (at the rate locked at
 * checkout); everything else to the naira wallet. Mirrors the backend's
 * refund-words.ts.
 */
function refundLine(o: Order, naira: number): string {
  if (o.paidByCard) {
    const value = Math.round(naira * o.paidByCard.rate * 100) / 100;
    let amount: string;
    try {
      amount = new Intl.NumberFormat('en-US', { style: 'currency', currency: o.paidByCard.currency }).format(value);
    } catch {
      amount = `${o.paidByCard.currency} ${value.toFixed(2)}`;
    }
    return `${amount} will be refunded to the card you paid with.`;
  }
  return `₦${naira.toLocaleString()} will be refunded to your wallet.`;
}

function BackBtn({ onClick }: { onClick: () => void }) {
  return (
    <button onClick={onClick} className="hidden lg:flex items-center justify-center self-start transition-all active:scale-90"
      style={{ width: 36, height: 36, borderRadius: '50%', background: 'var(--bg-surface-elevated)', border: 'none', cursor: 'pointer' }}>
      <ArrowLeft size={18} color={INK} />
    </button>
  );
}

// ─── Component ───────────────────────────────────────────────
interface OrdersSectionProps {
  activeSection: ActiveSection;
  setActiveSection: (s: ActiveSection) => void;
  selectedOrder: Order | null;
  setSelectedOrder: (o: Order | null) => void;
  selectedItemIdx: number;
  setSelectedItemIdx: (i: number) => void;
  onRequestReturn: () => void;
}

export default function OrdersSection({
  activeSection, setActiveSection, selectedOrder, setSelectedOrder,
  selectedItemIdx, setSelectedItemIdx, onRequestReturn,
}: OrdersSectionProps) {
  const [orderFilter, setOrderFilter] = useState<'All' | OrderStatus>('All');
  const [reviewFor, setReviewFor] = useState<{ productId: string; name: string; image: string } | null>(null);
  // `shipped`: on its way but not delivered, so the only problem that can be
  // reported is a parcel that has not arrived.
  const [disputeFor, setDisputeFor] = useState<{ orderReference: string; businessId: string; name: string; image: string; shipped?: boolean; madeToFit?: boolean } | null>(null);
  const [cancellingRef, setCancellingRef] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirm();
  const [chatFor, setChatFor] = useState<{ orderReference: string; vendorName?: string; canSend: boolean } | null>(null);
  const { orders, loading, loadingMore, error, totalItems, hasMore, loadMore, refetch } = useCustomerOrders();
  const { orderAgain, busy: reorderBusy } = useOrderAgain();

  // A link that opens one order (a notification): ?tab=orders&order=REF,
  // optionally &view=track for its delivery timeline or &view=chat for the
  // tailor's messages. Opened once per link,
  // so going back to the list doesn't spring it open again.
  const searchParams = useSearchParams();
  const linkedRef = searchParams.get('order');
  const linkedView = searchParams.get('view');
  const linkNonce = searchParams.get('n');
  useEffect(() => {
    if (!linkedRef || loading) return;
    if (!consumeDeepLink(`order:${linkedRef}:${linkNonce ?? ''}`)) return;
    const inList = orders.find((o) => o.orderNumber === linkedRef);
    Promise.resolve(inList ?? fetchCustomerOrder(linkedRef)).then((order) => {
      if (!order) {
        toast.error('We couldn’t find that order.');
        return;
      }
      setSelectedOrder(order);
      setSelectedItemIdx(0);
      if (linkedView === 'chat') {
        // The chat lives on the item screen.
        setActiveSection('order-item-detail');
        setChatFor({
          orderReference: order.orderNumber,
          vendorName: order.items[0]?.vendor,
          canSend: order.status === 'Processing' || order.status === 'Shipped',
        });
        return;
      }
      setActiveSection(linkedView === 'track' ? 'track-order' : 'order-detail');
      // "How did it fit?": bring its card into view once the order is open.
      if (linkedView === 'fit') {
        setTimeout(() => {
          document.getElementById('fit-feedback')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 350);
      }
    });
  }, [linkedRef, linkedView, linkNonce, loading, orders, setSelectedOrder, setSelectedItemIdx, setActiveSection]);
  // Return requests — powers the item-level return-status banner.
  const { returns: myReturns } = useCustomerReturns();

  // Unread chat counts for every order at once, so a tailor's reply shows on
  // the list instead of only inside the thread. Refreshed when a thread is
  // closed, because opening it marks that side read on the server.
  const { perOrder: unreadByOrder, refresh: refreshUnread } =
    useUnreadOrderMessages(true);

  // Chat is a bespoke-only channel; sending opens while the order is in
  // production ("Processing") or in transit ("Shipped").
  const chatCanSend = (o: Order) => o.status === 'Processing' || o.status === 'Shipped';

  // Cancellation is only offered before an order ships.
  const canCancel = (o: Order) => o.status === 'Pending' || o.status === 'Processing';

  const handleCancelOrder = async (o: Order) => {
    if (!canCancel(o)) return;
    setCancellingRef(o.orderNumber);
    // Ask the server what cancelling would refund and keep, so the customer
    // decides with the real numbers in front of them.
    let message = `Cancel order ${o.orderNumber}? You'll be refunded to ${o.paidByCard ? 'the card you paid with' : 'your wallet'}.`;
    try {
      const res = await api.get(`/orders/customer/cancel-preview/${o.orderNumber}`);
      const q = res.data?.data ?? res.data;
      if (q && q.cancellable === false) {
        toast.error(q.reason || 'This order can no longer be cancelled.');
        setCancellingRef(null);
        return;
      }
      const keptDelivery = Number(q?.kept_delivery) || 0;
      if (q && (q.fee_total > 0 || keptDelivery > 0)) {
        type Line = { name: string; fee: number; kind?: string };
        const lines: Line[] = q.lines ?? [];
        const list = (ls: Line[]) =>
          ls.map((l) => `• ${l.name}: ₦${Number(l.fee).toLocaleString()}`).join('\n');
        // Older backends send no kind: every line was the tailor's work share.
        const work = lines.filter((l) => (l.kind ?? 'work') === 'work');
        const fabric: Line[] = lines.filter((l) => l.kind && l.kind !== 'work');
        if (keptDelivery > 0) {
          fabric.push({ name: 'Its delivery to your tailor', fee: keptDelivery, kind: 'delivery' });
        }
        const parts: string[] = [];
        if (work.length) {
          parts.push(
            `Your tailor has already started work, so ${q.fee_percent}% of these pieces is kept to cover it:\n${list(work)}`
          );
        }
        if (fabric.length) {
          parts.push(
            `The fabric has already been sent to your tailor, so it isn't refunded:\n${list(fabric)}`
          );
        }
        message =
          `Cancel order ${o.orderNumber}?\n\n` +
          parts.join('\n\n') +
          `\n\n${refundLine(o, Number(q.refund_total))}`;
      } else if (q && q.paid_total > 0) {
        message = `Cancel order ${o.orderNumber}? ${refundLine(o, Number(q.refund_total))}`;
      }
    } catch {
      /* fall back to the plain confirmation; the server still applies its rules */
    }
    // The question is the title; the details (fee lines, refund) go under it.
    const question = `Cancel order ${o.orderNumber}?`;
    const ok = await confirm({
      title: question,
      message: message.startsWith(question) ? message.slice(question.length).trim() : message,
      confirmLabel: 'Cancel order',
      cancelLabel: 'Keep order',
      danger: true,
    });
    if (!ok) {
      setCancellingRef(null);
      return;
    }
    try {
      const res = await api.patch(`/orders/customer/cancel/${o.orderNumber}`);
      const done = res.data?.message;
      if (done) toast.success(done);
      refetch();
      setActiveSection('orders');
    } catch (err: unknown) {
      const anyErr = err as { response?: { data?: { message?: string | string[] } } };
      const msg = anyErr?.response?.data?.message;
      toast.error((Array.isArray(msg) ? msg[0] : msg) || 'Could not cancel this order. Please try again.');
    } finally {
      setCancellingRef(null);
    }
  };
  const filtered = orderFilter === 'All' ? orders : orders.filter((o) => o.status === orderFilter);

  const paymentLabel = (o: Order) => {
    if (o.refundStatus === 'refunded') return { label: 'Refunded', ...statusColors['Refused'] };
    if (o.refundStatus === 'partial') return { label: 'Partially refunded', ...statusColors['Refused'] };
    if (o.paymentStatus === 'paid') return { label: 'Paid', ...statusColors['Delivered'] };
    return { label: 'Unpaid', ...statusColors['Pending'] };
  };

  // Rendered by both the item and the order screens. It used to live only in
  // the item screen, so the order screen's Report a Problem did nothing.
  const disputeModal = disputeFor ? (
    <ReportProblemModal
      isOpen
      onClose={() => setDisputeFor(null)}
      orderReference={disputeFor.orderReference}
      businessId={disputeFor.businessId}
      productName={disputeFor.name}
      productImage={disputeFor.image}
      notYetDelivered={disputeFor.shipped}
      madeToFit={disputeFor.madeToFit}
    />
  ) : null;

  // ═══════════════ ITEM DETAIL ═══════════════
  if (activeSection === 'order-item-detail' && selectedOrder) {
    const order = selectedOrder;
    const item = order.items[selectedItemIdx] || order.items[0];
    if (!item) { setActiveSection('order-detail'); return null; }
    const t = item.productType;
    const isBespoke = t === 'bespoke';
    const isCustom = t === 'custom';
    const isFabric = t === 'fabric';
    const hasTailoring = isCustom || isBespoke;
    // Bespoke choices live on the design, plus the fabric actually used (on
    // the item, with yards and its real picture — it replaces any fabric the
    // studio noted); custom choices live on the item.
    const usedFabric = (item.choices ?? []).filter((c) => c.kind === 'fabric');
    const designChoices = isBespoke
      ? [
          ...(order.bespoke?.choices ?? []).filter((c) => !(usedFabric.length && c.kind === 'fabric')),
          ...usedFabric,
        ]
      : (item.choices ?? []);

    // Real payment breakdown from the frozen snapshot; else just the item total.
    const p = item.pricing;
    const rows: [string, string][] = p
      ? ([
          p.base ? ['Base', ngn(p.base)] : null,
          p.variant_total ? ['Item', ngn(p.variant_total)] : null,
          p.fabric_total ? ['Fabric', ngn(p.fabric_total)] : null,
          p.styles_total ? ['Styles', ngn(p.styles_total)] : null,
          p.accessories_total ? ['Accessories', ngn(p.accessories_total)] : null,
          p.addons_total ? ['Add-ons', ngn(p.addons_total)] : null,
          p.discount ? ['Discount', `-${ngn(p.discount)}`] : null,
          // The marketplace fabric is charged as its own line and is not in
          // `final`, so without this row the breakdown is short by exactly
          // what the fabric cost — a receipt that does not match the amount
          // that left the customer's account.
          p.external_fabric
            ? ['Fabric you chose', ngn(p.external_fabric)]
            : null,
        ].filter(Boolean) as [string, string][])
      : [['Item total', ngn(item.price)]];

    return (
      <div className="animate-fade-in flex flex-col" style={{ gap: '16px' }}>
        <BackBtn onClick={() => setActiveSection('order-detail')} />

        {/* Hero */}
        <div style={cardStyle}>
          <div className="flex" style={{ padding: '16px', gap: '14px' }}>
            <Thumb src={item.image} alt={item.name} w={108} h={128} icon={24} />
            <div className="flex-1 min-w-0 flex flex-col" style={{ gap: '8px' }}>
              <div className="flex items-start justify-between" style={{ gap: '10px' }}>
                <span className="min-w-0" style={{ fontSize: '16px', fontWeight: 700, color: INK, lineHeight: 1.25 }}>{item.name}</span>
                <StatusPill status={order.status} />
              </div>
              <div className="flex items-center flex-wrap" style={{ gap: '6px' }}>
                <TypePill type={t} />
                {isBespoke && order.bespoke?.category && <Chip>{order.bespoke.category}</Chip>}
                {isBespoke && order.bespoke?.gender && <Chip>{order.bespoke.gender}</Chip>}
              </div>
              <div className="flex items-center flex-wrap" style={{ gap: '18px', marginTop: 'auto' }}>
                {item.size !== '—' && (
                  <div className="flex flex-col" style={{ gap: '2px' }}>
                    <span style={{ fontSize: '10px', color: FAINT }}>{isFabric ? 'Length' : 'Size'}</span>
                    <span style={{ fontSize: '13px', fontWeight: 700, color: INK }}>{item.size}</span>
                  </div>
                )}
                <div className="flex flex-col" style={{ gap: '2px' }}>
                  <span style={{ fontSize: '10px', color: FAINT }}>Qty</span>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: INK }}>{item.qty}</span>
                </div>
                <div className="flex flex-col" style={{ gap: '2px', marginLeft: 'auto' }}>
                  <span style={{ fontSize: '10px', color: FAINT }}>Price</span>
                  <span style={{ fontSize: '15px', fontWeight: 800, color: INK }}>{ngn(item.price)}</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Progress */}
        <Section title="Order Progress">
          <Progress status={order.status} />
          {(order.tracking || order.courier) && (
            <div className="flex items-center justify-between" style={{ borderTop: '1px solid var(--border-glass)', paddingTop: '10px', gap: '12px' }}>
              <span style={{ fontSize: '11px', color: MUTE }}>{order.courier || 'Courier'}</span>
              <span style={{ fontSize: '11px', fontWeight: 700, color: BROWN, fontFamily: 'monospace', wordBreak: 'break-all', textAlign: 'right' }}>{order.tracking || 'Pending'}</span>
            </div>
          )}
        </Section>

        {/* Two columns */}
        <div className="flex flex-col lg:flex-row" style={{ gap: '16px' }}>
          <div className="flex-1 flex flex-col min-w-0" style={{ gap: '16px' }}>
            {/* Bespoke design details */}
            {hasTailoring && (designChoices.length > 0 || (isBespoke && order.bespoke && (order.bespoke.images.length > 0 || order.bespoke.referenceImages.length > 0 || order.bespoke.notes))) && (
              <Section title="Design Details">
                {/* Selected design choices (styles, fabric, colour…) */}
                {designChoices.length > 0 && (
                  <div className="flex flex-col" style={{ gap: '2px' }}>
                    {designChoices.map((c, i) => (
                      <div key={`${c.kind}-${i}`} className="flex items-center" style={{ gap: '11px', padding: '7px 0', borderTop: i > 0 ? '1px solid var(--border-glass)' : 'none' }}>
                        {c.image ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img loading="lazy" decoding="async" src={thumb(c.image, 42)} alt={c.name} style={{ width: 42, height: 42, borderRadius: 9, objectFit: 'cover', background: 'var(--bg-surface-elevated)', flexShrink: 0 }} />
                        ) : c.swatch ? (
                          <div style={{ width: 42, height: 42, borderRadius: 9, background: c.swatch, border: '1px solid var(--border-glass)', flexShrink: 0 }} />
                        ) : (
                          <div className="flex items-center justify-center" style={{ width: 42, height: 42, borderRadius: 9, background: 'var(--bg-surface-elevated)', flexShrink: 0, fontSize: 18 }}>
                            {c.emoji || <Package size={16} color="var(--text-muted)" />}
                          </div>
                        )}
                        <div className="flex flex-col min-w-0">
                          <span style={{ fontSize: '9px', fontWeight: 700, color: FAINT, textTransform: 'uppercase', letterSpacing: '0.07em' }}>{c.label}</span>
                          <span style={{ fontSize: '13px', fontWeight: 600, color: INK, textTransform: 'capitalize', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Customer note (bespoke) */}
                {isBespoke && order.bespoke?.notes && (
                  <p style={{ fontSize: '12px', color: MUTE, lineHeight: 1.6, borderTop: designChoices.length > 0 ? '1px solid var(--border-glass)' : 'none', paddingTop: designChoices.length > 0 ? '10px' : 0 }}>{order.bespoke.notes}</p>
                )}

                {/* Design + reference image galleries (bespoke) */}
                {isBespoke && order.bespoke && ([['Design', order.bespoke.images], ['References', order.bespoke.referenceImages]] as const)
                  .filter(([, imgs]) => imgs.length > 0)
                  .map(([label, imgs]) => (
                    <div key={label} className="flex flex-col" style={{ gap: '6px' }}>
                      <span style={{ fontSize: '10px', fontWeight: 700, color: FAINT, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{label}</span>
                      <div className="flex flex-wrap" style={{ gap: '8px' }}>
                        {imgs.map((img, i) => <Thumb key={i} src={img} alt={`${label} ${i + 1}`} w={66} h={82} radius={10} />)}
                      </div>
                    </div>
                  ))}
              </Section>
            )}

            {/* Measurements (tailoring) */}
            {hasTailoring && (
              <Section title="Measurements">
                <div className="flex items-center" style={{ gap: '10px' }}>
                  <div style={{ width: 36, height: 36, borderRadius: 10, background: ESPRESSO, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <Ruler size={16} color="var(--brand-fill-text)" />
                  </div>
                  <span style={{ fontSize: '11px', color: MUTE, lineHeight: 1.5 }}>
                    {item.measurementSetName ? (
                      <>Sewn to <b style={{ color: INK }}>{item.measurementSetName}</b>&apos;s measurements, locked at order time, so later edits to the profile don&apos;t affect this garment.</>
                    ) : (
                      'The measurements saved to your profile are used to tailor this order.'
                    )}
                  </span>
                </div>
                <button onClick={() => setActiveSection('measurements')} className="w-full transition-all hover:opacity-90"
                  style={{ padding: '10px', border: '1px solid var(--border-glass)', borderRadius: '10px', background: 'none', cursor: 'pointer', fontSize: '11px', fontWeight: 700, color: INK, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  View Measurements
                </button>
              </Section>
            )}

            {/* Fabric detail */}
            {isFabric && (
              <Section title="Fabric">
                <div className="flex items-start" style={{ gap: '12px' }}>
                  <div style={{ width: 44, height: 44, borderRadius: 10, background: item.fabric, flexShrink: 0, border: '1px solid var(--border-glass)' }} />
                  <div className="flex flex-col" style={{ gap: '2px' }}>
                    <span style={{ fontSize: '14px', fontWeight: 700, color: INK }}>{item.size}</span>
                    <span style={{ fontSize: '10px', color: FAINT }}>Includes cutting allowance</span>
                  </div>
                </div>
              </Section>
            )}

            {/* Vendor */}
            {item.vendor && (
              <Section>
                <div className="flex items-center justify-between">
                  <div className="flex items-center min-w-0" style={{ gap: '10px' }}>
                    <div className="overflow-hidden flex items-center justify-center flex-shrink-0" style={{ width: 34, height: 34, borderRadius: '50%', background: 'var(--bg-surface-elevated)' }}>
                      {item.vendorLogo
                        ? <Image src={item.vendorLogo} alt={item.vendor} width={34} height={34} style={{ objectFit: 'cover', width: '100%', height: '100%' }} />
                        : <Store size={15} color={MUTE} />}
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span style={{ fontSize: '12px', fontWeight: 700, color: INK, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.vendor}</span>
                      <span style={{ fontSize: '10px', color: FAINT }}>Vendor</span>
                    </div>
                  </div>
                  {!order.bespoke && item.productId && order.paymentStatus === 'paid' && (
                    <button
                      onClick={() => orderAgain(order.orderNumber, item.itemId)}
                      disabled={reorderBusy === `${order.orderNumber}:${item.itemId ?? ''}`}
                      className="flex items-center transition-all hover:opacity-80 flex-shrink-0 disabled:opacity-60"
                      style={{ gap: '6px', padding: '7px 14px', borderRadius: '100px', border: '1px solid var(--border-glass)', background: 'none', cursor: 'pointer', fontSize: '11px', fontWeight: 600, color: INK }}>
                      <RotateCcw size={13} /> Order again
                    </button>
                  )}
                  {order.bespoke && (
                    <button
                      onClick={() => setChatFor({ orderReference: order.orderNumber, vendorName: item.vendor, canSend: chatCanSend(order) })}
                      className="flex items-center transition-all hover:opacity-80 flex-shrink-0"
                      style={{ gap: '6px', padding: '7px 14px', borderRadius: '100px', border: '1px solid var(--border-glass)', background: 'none', cursor: 'pointer', fontSize: '11px', fontWeight: 600, color: INK }}>
                      <MessageCircle size={13} /> Message
                      {(unreadByOrder[order.orderNumber] ?? 0) > 0 && (
                        <span style={{ minWidth: '15px', padding: '0 4px', borderRadius: '100px', background: 'var(--accent, #2C1810)', color: '#fff', fontSize: '9px', fontWeight: 800, lineHeight: '15px', textAlign: 'center' }}>
                          {unreadByOrder[order.orderNumber]! > 9 ? '9+' : unreadByOrder[order.orderNumber]}
                        </span>
                      )}
                    </button>
                  )}
                </div>
              </Section>
            )}
          </div>

          <div className="flex-1 flex flex-col min-w-0" style={{ gap: '16px' }}>
            <Section title="Payment">
              {rows.map(([l, v]) => <KV key={l} label={l} value={v} />)}
              <div style={{ borderTop: '1px solid var(--border-glass)', paddingTop: '8px' }}>
                <KV label="Total" value={ngn(item.price)} strong />
              </div>
            </Section>

            {/* Review — only for delivered catalog products (bespoke has none) */}
            {order.status === 'Delivered' && item.productId && !isBespoke && (
              <Section title="Rate your purchase">
                <button
                  onClick={() => setReviewFor({ productId: item.productId!, name: item.name, image: item.image })}
                  className="w-full flex items-center justify-center transition-opacity hover:opacity-90"
                  style={{ gap: '8px', padding: '12px', borderRadius: '12px', background: 'var(--brand-fill)', color: 'var(--brand-fill-text)', border: 'none', cursor: 'pointer', fontSize: '12px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em' }}
                >
                  <Star size={15} fill="var(--brand-fill-text)" /> Write a review
                </button>
              </Section>
            )}

            <Section title="Support">
              {/* This item's own parcel decides: delivered → any problem;
                  on its way → only "never arrived" (the backend checks it is
                  overdue). Payouts and returns are per parcel, so another
                  vendor's parcel still travelling must not block this. */}
              {(() => {
                const parcel = order.parcels?.find((p) => p.businessId && p.businessId === item.businessId);
                const itemDelivered = order.status === 'Delivered' || parcel?.status === 'delivered';
                const itemOnItsWay = !itemDelivered && (order.status === 'Shipped' || parcel?.status === 'in_transit' || parcel?.status === 'shipped' || parcel?.status === 'failed');
                const can = (itemDelivered || itemOnItsWay) && Boolean(item.businessId);
                return (
                  <button
                    onClick={() => {
                      if (can && item.businessId) {
                        setDisputeFor({ orderReference: order.orderNumber, businessId: item.businessId, name: item.name, image: item.image, shipped: !itemDelivered, madeToFit: Boolean(item.measurementSetName) || order.type === 'bespoke' });
                      }
                    }}
                    disabled={!can}
                    className="w-full transition-all hover:opacity-90 disabled:opacity-50"
                    style={{ padding: '10px', border: '1px solid var(--border-glass)', borderRadius: '10px', background: 'none', cursor: can ? 'pointer' : 'not-allowed', fontSize: '11px', fontWeight: 700, color: INK, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    {itemOnItsWay ? 'Parcel not arrived?' : 'Report a Problem'}
                  </button>
                );
              })()}
              {/* Live return status for THIS item (from GET /returns/my). */}
              {(() => {
                const activeReturn = item.productId
                  ? findReturnFor(myReturns, order.orderNumber, item.productId)
                  : undefined;
                if (!activeReturn) return null;
                const done = activeReturn.status === 'refund_processed' || activeReturn.status === 'closed';
                const rejected = activeReturn.status === 'vendor_rejected';
                return (
                  <div style={{ padding: '10px 12px', borderRadius: '10px', border: '1px solid var(--border-glass)', background: 'var(--bg-surface-elevated)' }}>
                    <p style={{ fontSize: '11.5px', fontWeight: 700, margin: 0, color: rejected ? '#EF4444' : done ? '#2D6A4F' : 'var(--text-primary)' }}>
                      {RETURN_STATUS_LABELS[activeReturn.status] ?? 'Return in progress'}
                    </p>
                    {!rejected && (
                      <button onClick={() => setActiveSection('track-return')}
                        style={{ marginTop: '6px', padding: 0, background: 'none', border: 'none', cursor: 'pointer', fontSize: '11px', fontWeight: 700, color: BROWN, textDecoration: 'underline', textUnderlineOffset: '2px' }}>
                        Track Return
                      </button>
                    )}
                  </div>
                );
              })()}
              {/* Returns are only valid after delivery (backend also enforces a
                  return window), never for tailored/bespoke items, and not
                  while a return is already in flight for this item. */}
              {!hasTailoring && (order.status === 'Delivered' || order.parcels?.some((p) => p.businessId && p.businessId === item.businessId && p.status === 'delivered')) && !(item.productId && findReturnFor(myReturns, order.orderNumber, item.productId) && ['requested','vendor_approved','return_shipped','received'].includes(findReturnFor(myReturns, order.orderNumber, item.productId)!.status)) && (
                <button onClick={onRequestReturn} className="w-full transition-all hover:opacity-90"
                  style={{ padding: '10px', border: '1px solid rgba(239,68,68,0.2)', borderRadius: '10px', background: 'rgba(239,68,68,0.04)', cursor: 'pointer', fontSize: '11px', fontWeight: 700, color: '#EF4444', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Request Return
                </button>
              )}
            </Section>
          </div>
        </div>

        {/* Track button */}
        <button onClick={() => setActiveSection('track-order')}
          className="flex items-center justify-center transition-all hover:opacity-90 active:scale-[0.99]"
          style={{ gap: '8px', padding: '14px', borderRadius: '14px', background: ESPRESSO, color: 'var(--brand-fill-text)', fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', border: 'none', cursor: 'pointer' }}>
          <Truck size={16} /> Track Order
        </button>

        {reviewFor && (
          <WriteReviewModal
            isOpen
            onClose={() => setReviewFor(null)}
            productId={reviewFor.productId}
            productName={reviewFor.name}
            productImage={reviewFor.image}
          />
        )}

        {disputeModal}
        {confirmDialog}

        {chatFor && (
          <OrderChatModal
            isOpen
            onClose={() => {
              setChatFor(null);
              // Reading the thread marked it read server-side.
              void refreshUnread();
            }}
            orderReference={chatFor.orderReference}
            vendorName={chatFor.vendorName}
            canSend={chatFor.canSend}
          />
        )}
      </div>
    );
  }

  // ═══════════════ ORDER DETAIL ═══════════════
  if (activeSection === 'order-detail' && selectedOrder) {
    // Re-resolve from the live list so a refetch (e.g. after approving
    // pre-ship photos) is reflected without reopening the order.
    const order = orders.find((o) => o.orderNumber === selectedOrder.orderNumber) ?? selectedOrder;
    const pay = paymentLabel(order);
    const isBespokeOrder = order.type === 'bespoke' || order.items.some((i) => i.productType === 'bespoke');
    return (
      <div className="animate-fade-in flex flex-col" style={{ gap: '16px' }}>
        <BackBtn onClick={() => setActiveSection('orders')} />

        {/* Summary header */}
        <div style={cardStyle}>
          <div className="flex flex-col" style={{ padding: '18px', gap: '14px' }}>
            <div className="flex items-start justify-between" style={{ gap: '12px' }}>
              <div className="flex flex-col min-w-0" style={{ gap: '3px' }}>
                <span style={{ fontSize: '15px', fontWeight: 800, color: INK, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{order.orderNumber}</span>
                <span style={{ fontSize: '12px', color: MUTE }}>Placed {order.date}</span>
              </div>
              <StatusPill status={order.status} big />
            </div>
            <div className="flex items-center justify-between" style={{ borderTop: '1px solid var(--border-glass)', paddingTop: '12px' }}>
              <div className="flex items-center" style={{ gap: '6px' }}>
                <ShoppingBag size={14} color={MUTE} />
                <span style={{ fontSize: '12px', color: MUTE }}>{order.items.length} item{order.items.length === 1 ? '' : 's'}</span>
              </div>
              <span style={{ fontSize: '18px', fontWeight: 800, color: INK }}>{ngn(order.total)}</span>
            </div>
          </div>
        </div>

        {/* A tailor's question about the measurements, before cutting. */}
        {(isBespokeOrder || order.items.some((i) => i.measurementSetName)) && (
          <MeasurementQuestionsCard orderReference={order.orderNumber} />
        )}

        {/* Bespoke: approve the finished piece before it ships. Keyed on the
            preship state so a fresh submission remounts with the new photos. */}
        {isBespokeOrder && order.agreement && <OrderAgreementView agreement={order.agreement} />}
        {isBespokeOrder && order.paymentPlan && <PaymentPlanCard order={order} />}
        {isBespokeOrder && order.preship && (
          <PreshipCard key={`${order.orderNumber}-${order.preship.status}-${order.preship.submitted_at ?? ''}`} order={order} refetch={refetch} />
        )}

        {/* Bespoke: post-delivery fit rating (once per order). */}
        {(order.madeToFit || isBespokeOrder) && order.status === 'Delivered' && (
          <div id="fit-feedback" style={{ scrollMarginTop: '90px' }}>
            <FitFeedbackCard key={`fit-${order.orderNumber}`} order={order} refetch={refetch} />
          </div>
        )}

        {/* Items */}
        <span style={{ fontSize: '11px', fontWeight: 800, color: INK, textTransform: 'uppercase', letterSpacing: '0.08em', paddingLeft: '2px' }}>Items</span>
        {order.items.map((item, i) => (
          <button key={i} onClick={() => { setSelectedItemIdx(i); setActiveSection('order-item-detail'); }}
            className="w-full text-left transition-all hover:opacity-95 active:scale-[0.995]" style={{ ...cardStyle, cursor: 'pointer' }}>
            <div className="flex items-center" style={{ padding: '14px', gap: '14px' }}>
              <Thumb src={item.image} alt={item.name} w={58} h={70} />
              <div className="flex-1 min-w-0 flex flex-col" style={{ gap: '6px' }}>
                <span style={{ fontSize: '13px', fontWeight: 700, color: INK, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.name}</span>
                <div className="flex items-center flex-wrap" style={{ gap: '6px' }}>
                  <TypePill type={item.productType} />
                  {item.size !== '—' && <span style={{ fontSize: '11px', color: MUTE }}>· {item.size}</span>}
                  <span style={{ fontSize: '11px', color: MUTE }}>· Qty {item.qty}</span>
                </div>
              </div>
              <div className="flex items-center flex-shrink-0" style={{ gap: '8px' }}>
                <span style={{ fontSize: '13px', fontWeight: 700, color: INK }}>{ngn(item.price)}</span>
                <ChevronRight size={16} color="var(--text-muted)" />
              </div>
            </div>
          </button>
        ))}

        {/* Order again: every listing on this order back in the cart, as it was. */}
        {canOrderAgain(order) && (
          <button
            onClick={() => orderAgain(order.orderNumber)}
            disabled={reorderBusy === `${order.orderNumber}:`}
            className="w-full flex items-center justify-center transition-opacity hover:opacity-90 disabled:opacity-60"
            style={{ gap: '8px', padding: '12px', borderRadius: '12px', background: 'var(--brand-fill)', color: 'var(--brand-fill-text)', border: 'none', cursor: 'pointer', fontSize: '12px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em' }}
          >
            {reorderBusy === `${order.orderNumber}:` ? <Loader2 size={15} className="animate-spin" /> : <RotateCcw size={15} />}
            Order again
          </button>
        )}

        {/* Payment */}
        <Section title="Payment" right={<span style={{ fontSize: '10px', fontWeight: 800, color: pay.text, background: pay.bg, padding: '3px 10px', borderRadius: '100px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{pay.label}</span>}>
          <KV label="Items total" value={ngn(order.subtotal ?? order.total)} />
          <KV label="Delivery fees" value={ngn(order.shippingFee ?? 0)} />
          <div style={{ borderTop: '1px solid var(--border-glass)', paddingTop: '8px' }}>
            <KV label="Total" value={ngn(order.total)} strong />
          </div>
        </Section>

        <Section title="Support">
          {/* Disputes are per-vendor: a single-vendor order can be reported
              directly; a multi-vendor order needs the specific item opened. */}
          {(order.status === 'Delivered' || order.status === 'Shipped') && (
            <button
              onClick={() => {
                const vendorIds = Array.from(new Set(order.items.map((i) => i.businessId).filter(Boolean)));
                if (vendorIds.length === 1 && vendorIds[0]) {
                  setDisputeFor({ orderReference: order.orderNumber, businessId: vendorIds[0]!, name: `Order ${order.orderNumber}`, image: order.images[0] ?? '', shipped: order.status === 'Shipped', madeToFit: order.type === 'bespoke' || order.items.some((i) => i.measurementSetName) });
                } else {
                  toast('This order has multiple vendors', { description: 'Open the item you have an issue with to report it.' });
                }
              }}
              className="w-full transition-all hover:opacity-90"
              style={{ padding: '10px', border: '1px solid var(--border-glass)', borderRadius: '10px', background: 'none', cursor: 'pointer', fontSize: '11px', fontWeight: 700, color: INK, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              {order.status === 'Shipped' ? 'Parcel not arrived?' : 'Report a Problem'}
            </button>
          )}
          {canCancel(order) && (
            <button
              onClick={() => handleCancelOrder(order)}
              disabled={cancellingRef === order.orderNumber}
              className="w-full flex items-center justify-center gap-2 transition-all hover:opacity-90 disabled:opacity-60"
              style={{ padding: '10px', border: '1px solid rgba(239,68,68,0.2)', borderRadius: '10px', background: 'rgba(239,68,68,0.04)', cursor: cancellingRef === order.orderNumber ? 'wait' : 'pointer', fontSize: '11px', fontWeight: 700, color: '#EF4444', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              {cancellingRef === order.orderNumber && <Loader2 size={13} className="animate-spin" />}
              {cancellingRef === order.orderNumber ? 'Cancelling…' : 'Cancel Order'}
            </button>
          )}
        </Section>
        {disputeModal}
        {confirmDialog}
      </div>
    );
  }

  // ═══════════════ ORDERS LIST ═══════════════
  return (
    <div className="animate-fade-in flex flex-col" style={{ gap: '16px' }}>
      {confirmDialog}
      {/* Header card — mirrors the My Measurement landing header, including
          its side info card (Fabric Usage there, On-Time Promise here). */}
      <div style={cardStyle}>
        <div className="flex flex-col lg:flex-row lg:items-start" style={{ padding: '24px 20px', gap: '16px' }}>
          <div className="flex-1">
            <Package size={32} color={INK} strokeWidth={1.5} style={{ marginBottom: '12px' }} />
            <div className="flex items-center" style={{ gap: '10px' }}>
              <h3 style={{ fontSize: '18px', fontWeight: 800, color: INK, textTransform: 'uppercase', letterSpacing: '0.02em' }}>My Orders</h3>
              {!loading && !error && (
                <span style={{ fontSize: '11px', fontWeight: 800, color: BROWN, background: 'rgba(70,40,20,0.08)', padding: '3px 9px', borderRadius: '100px' }}>{orderFilter === 'All' && totalItems > orders.length ? `${orders.length} of ${totalItems}` : filtered.length}</span>
              )}
            </div>
            <p style={{ fontSize: '13px', color: MUTE, lineHeight: 1.6, marginTop: '4px', marginBottom: 0 }}>
              Track deliveries, request returns and review your purchases.
            </p>
          </div>

          {/* On-Time Promise — surfaces the automatic late-SHIPPING
              compensation the platform pays into the wallet. It is measured
              against the vendor's ship-by deadline; courier delays after
              pickup are not compensated, so the copy must not say "delivers". */}
          <div style={{ background: 'var(--bg-surface-elevated)', borderRadius: '16px', padding: '16px 20px', border: '1px solid var(--border-glass)', maxWidth: '260px' }}>
            <div className="flex items-center" style={{ gap: '8px', marginBottom: '8px' }}>
              <div className="flex items-center justify-center" style={{ width: '22px', height: '22px', borderRadius: '50%', background: 'rgba(212,175,55,0.15)' }}>
                <ShieldCheck size={11} color="#D4AF37" />
              </div>
              <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>On-Time Promise</span>
            </div>
            <p style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
              If a vendor ships your order late, we automatically credit compensation to your wallet. No need to ask.
            </p>
          </div>
        </div>
      </div>

      {/* Filter chips */}
      <div className="flex items-center" style={{ gap: '8px', overflowX: 'auto', paddingBottom: '2px', scrollbarWidth: 'none' }}>
        {(['All', 'Processing', 'Shipped', 'Delivered', 'Returned', 'Refused'] as const).map((f) => {
          const active = f === orderFilter;
          return (
            <button key={f} onClick={() => setOrderFilter(f)}
              className="transition-all active:scale-95"
              style={{ flex: 'none', padding: '7px 14px', borderRadius: '100px', fontSize: '12px', fontWeight: 700, cursor: 'pointer',
                background: active ? ESPRESSO : 'var(--bg-surface-elevated)', color: active ? 'var(--brand-fill-text)' : MUTE,
                border: active ? 'none' : '1px solid var(--border-glass)' }}>
              {f}
            </button>
          );
        })}
      </div>

      {loading && (
        <div className="flex items-center justify-center" style={{ padding: '48px 0', gap: '10px' }}>
          <Loader2 size={20} color={BROWN} className="animate-spin" />
          <span style={{ fontSize: '13px', color: MUTE }}>Loading your orders…</span>
        </div>
      )}

      {!loading && error && (
        <div style={{ ...cardStyle, padding: '32px', textAlign: 'center' }}>
          <p style={{ fontSize: '13px', color: '#EF4444', fontWeight: 600 }}>{error}</p>
        </div>
      )}

      {!loading && !error && filtered.length === 0 && (
        <div style={{ ...cardStyle, padding: '52px 28px', textAlign: 'center' }}>
          <div className="flex items-center justify-center" style={{ width: 56, height: 56, borderRadius: '50%', background: 'var(--bg-surface-elevated)', margin: '0 auto 14px' }}>
            <Package size={24} color="var(--text-muted)" />
          </div>
          <p style={{ fontSize: '14px', fontWeight: 700, color: INK, marginBottom: '4px' }}>
            {orderFilter === 'All' ? 'No orders yet' : `No ${orderFilter.toLowerCase()} orders`}
          </p>
          <p style={{ fontSize: '12px', color: MUTE }}>
            {orderFilter === 'All' ? 'Your orders will appear here once you make a purchase.' : 'Try a different filter.'}
          </p>
        </div>
      )}

      {!loading && !error && filtered.map((order) => {
        const first = order.items[0];
        const cover = order.images[0] || first?.image;
        const more = order.items.length - 1;
        return (
          <button key={order.id} onClick={() => { setSelectedOrder(order); setActiveSection('order-detail'); }}
            className="w-full text-left transition-all hover:opacity-95 active:scale-[0.995]" style={{ ...cardStyle, cursor: 'pointer' }}>
            <div className="flex items-center" style={{ padding: '14px', gap: '14px' }}>
              <Thumb src={cover} alt={first?.name || 'Order'} w={60} h={72} />
              <div className="flex-1 min-w-0 flex flex-col" style={{ gap: '6px' }}>
                <div className="flex items-center" style={{ gap: '8px', minWidth: 0 }}>
                  <span style={{ fontSize: '13px', fontWeight: 700, color: INK, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{first?.name || 'Order'}</span>
                  {more > 0 && <span style={{ fontSize: '11px', color: FAINT, flexShrink: 0 }}>+{more}</span>}
                </div>
                <div className="flex items-center" style={{ gap: '8px', minWidth: 0 }}>
                  <StatusPill status={order.status} />
                  <span style={{ fontSize: '11px', color: MUTE, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{order.orderNumber} · {order.date}</span>
                  {order.madeToFit && order.status === 'Delivered' && !order.fitFeedback && (
                    <span className="flex-shrink-0" style={{ padding: '2px 8px', borderRadius: '100px', border: '1px solid var(--border-glass)', color: INK, fontSize: '10px', fontWeight: 700, whiteSpace: 'nowrap' }}>
                      How did it fit?
                    </span>
                  )}
                  {(unreadByOrder[order.orderNumber] ?? 0) > 0 && (
                    <span
                      title={`${unreadByOrder[order.orderNumber]} unread message${unreadByOrder[order.orderNumber] === 1 ? '' : 's'}`}
                      className="flex items-center flex-shrink-0"
                      style={{ gap: '3px', padding: '2px 7px', borderRadius: '100px', background: 'var(--accent, #2C1810)', color: '#fff', fontSize: '10px', fontWeight: 700, lineHeight: 1.4 }}
                    >
                      <MessageCircle size={9} />
                      {unreadByOrder[order.orderNumber]! > 9 ? '9+' : unreadByOrder[order.orderNumber]}
                    </span>
                  )}
                </div>
              </div>
              <div className="flex flex-col items-end flex-shrink-0" style={{ gap: '10px' }}>
                <span style={{ fontSize: '14px', fontWeight: 800, color: INK }}>{ngn(order.total)}</span>
                <ChevronRight size={16} color="var(--text-muted)" />
              </div>
            </div>
          </button>
        );
      })}

      {/* Load more — quiet outline button, only while the server has more */}
      {!loading && !error && hasMore && (
        <button
          onClick={loadMore}
          disabled={loadingMore}
          className="self-center flex items-center justify-center transition-all hover:bg-[var(--bg-surface-elevated)] active:scale-[0.98]"
          style={{ gap: '8px', marginTop: '4px', padding: '12px 32px', borderRadius: '100px', border: '1.5px solid var(--border-glass)', background: 'var(--bg-base)', fontSize: '12px', fontWeight: 800, color: INK, textTransform: 'uppercase', letterSpacing: '0.06em', cursor: loadingMore ? 'wait' : 'pointer' }}
        >
          {loadingMore && <Loader2 size={14} className="animate-spin" />}
          {loadingMore ? 'Loading…' : `Load more (${Math.max(totalItems - orders.length, 0)} left)`}
        </button>
      )}
    </div>
  );
}
