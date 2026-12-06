'use client';

import React, { useRef, useState } from 'react';
import { Loader2, Upload, Check } from 'lucide-react';
import { api } from '@/lib/api';
import { useUpload } from '@/hooks/useUpload';
import { isStoreFaultReason, type CustomerReturn } from '@/hooks/useCustomerReturns';
import { cardStyle } from '../styles';

const fieldStyle: React.CSSProperties = {
  width: '100%',
  height: '42px',
  padding: '0 12px',
  borderRadius: '10px',
  border: '1px solid var(--border-glass)',
  background: 'var(--bg-surface)',
  color: 'var(--text-primary)',
  fontSize: '13px',
};

/**
 * The store approved the return: the customer sends it back and says so.
 * When the store got the order wrong, what they paid to send it (with a
 * receipt) comes back with the refund, up to the limit; otherwise the cost
 * is theirs (backend returns/return-delivery.ts).
 */
export function ReturnSentForm({ ret, onSent }: { ret: CustomerReturn; onSent: () => void }) {
  const storeFault = isStoreFaultReason(ret.reason);
  const [tracking, setTracking] = useState('');
  const [cost, setCost] = useState('');
  const [receipt, setReceipt] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const { uploadOutfitImages, isUploading, uploadError } = useUpload();

  const addReceipt = async (files: FileList | null) => {
    if (!files?.length) return;
    const [res] = await uploadOutfitImages([files[0]]);
    if (res?.imageUrl) setReceipt(res.imageUrl);
  };

  const submit = async () => {
    const amount = storeFault && cost.trim() ? Number(cost.replace(/[^\d.]/g, '')) : 0;
    if (amount > 0 && !receipt) {
      setError('Add a photo of the receipt so we can refund what you paid.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await api.patch(`/returns/${ret._id}/sent`, {
        ...(tracking.trim() ? { tracking_number: tracking.trim() } : {}),
        ...(amount > 0 ? { cost: Math.round(amount), receipt_url: receipt } : {}),
      });
      onSent();
    } catch (e) {
      const msg = (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(msg || 'Could not save that. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ ...cardStyle, padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div>
        <p style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>Send the items back</p>
        <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '4px 0 0', lineHeight: 1.5 }}>
          {storeFault
            ? 'The store will refund the items, the delivery you paid, and what you pay to send them back (keep the receipt).'
            : 'Send the items back as you received them. You pay to send them back, and the store refunds the items once they arrive.'}
        </p>
      </div>

      <input
        style={fieldStyle}
        placeholder="Tracking number (optional)"
        value={tracking}
        onChange={(e) => setTracking(e.target.value)}
      />

      {storeFault && (
        <>
          <input
            style={fieldStyle}
            inputMode="numeric"
            placeholder="What you paid to send it, in ₦ (optional)"
            value={cost}
            onChange={(e) => setCost(e.target.value)}
          />
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => addReceipt(e.target.files)} />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={isUploading}
            className="flex items-center justify-center"
            style={{ ...fieldStyle, gap: '8px', cursor: 'pointer', borderStyle: 'dashed' }}
          >
            {isUploading ? <Loader2 size={14} className="animate-spin" /> : receipt ? <Check size={14} /> : <Upload size={14} />}
            {receipt ? 'Receipt added' : 'Add a photo of the receipt'}
          </button>
        </>
      )}

      {(error || uploadError) && (
        <p style={{ fontSize: '11.5px', color: '#DC2626', margin: 0 }}>{error || uploadError}</p>
      )}

      <button
        type="button"
        onClick={submit}
        disabled={saving || isUploading}
        className="flex items-center justify-center transition-all hover:opacity-90"
        style={{
          height: '44px',
          borderRadius: '12px',
          border: 'none',
          background: 'var(--brand-brown)',
          color: '#fff',
          fontSize: '13px',
          fontWeight: 700,
          cursor: 'pointer',
          gap: '8px',
          opacity: saving ? 0.7 : 1,
        }}
      >
        {saving && <Loader2 size={14} className="animate-spin" />}
        I&apos;ve sent it back
      </button>
    </div>
  );
}
