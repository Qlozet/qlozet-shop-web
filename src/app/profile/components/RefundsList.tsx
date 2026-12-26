'use client';

import React, { useState } from 'react';
import { CreditCard, Wallet as WalletIcon, Landmark } from 'lucide-react';
import { cardStyle } from '../styles';
import { useCustomerRefunds, type CustomerRefund } from '@/hooks/useCustomerRefunds';

// Where each refund went, in plain words. Shown on the wallet page only once
// the shopper has had a refund.

const DESTINATION: Record<CustomerRefund['destination'], { label: string; Icon: typeof CreditCard }> = {
  card: { label: 'Back to the card you paid with', Icon: CreditCard },
  wallet: { label: 'Into your Qlozet wallet', Icon: WalletIcon },
  bank_transfer: { label: 'By bank transfer from Qlozet', Icon: Landmark },
};

function statusLine(r: CustomerRefund): { text: string; waiting: boolean } {
  if (r.status === 'waiting_for_transfer') {
    return { text: 'Waiting for the Qlozet team to send it to your bank account.', waiting: true };
  }
  if (r.status === 'refunded') {
    return r.destination === 'card'
      ? { text: 'Refunded. Your bank may take a few working days to show it.', waiting: false }
      : { text: 'Refunded', waiting: false };
  }
  return { text: 'Processing', waiting: true };
}

const SHOWN = 4;

export default function RefundsList() {
  const { refunds } = useCustomerRefunds();
  const [showAll, setShowAll] = useState(false);
  if (!refunds.length) return null;

  const list = showAll ? refunds : refunds.slice(0, SHOWN);

  return (
    <div className="flex flex-col" style={{ gap: '12px' }}>
      <h4 style={{ fontSize: '13px', fontWeight: 800, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.06em', margin: 0 }}>
        Refunds
      </h4>
      <div style={{ ...cardStyle }}>
        {list.map((r, i) => {
          const dest = DESTINATION[r.destination] ?? DESTINATION.wallet;
          const status = statusLine(r);
          const date = new Date(r.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
          return (
            <div
              key={r.reference}
              className="flex items-start justify-between"
              style={{ padding: '16px 20px', gap: '12px', borderBottom: i < list.length - 1 ? '1px solid var(--border-glass)' : 'none' }}
            >
              <div className="flex items-start" style={{ gap: '14px', minWidth: 0 }}>
                <div
                  className="flex items-center justify-center flex-shrink-0"
                  style={{ width: '38px', height: '38px', borderRadius: '12px', background: 'rgba(45,106,79,0.08)' }}
                >
                  <dest.Icon size={16} color="#2D6A4F" strokeWidth={2} />
                </div>
                <div className="flex flex-col" style={{ gap: '3px', minWidth: 0 }}>
                  <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>{dest.label}</span>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                    {date}
                    {r.order_reference ? ` · Order ${r.order_reference}` : ''}
                  </span>
                  <span style={{ fontSize: '11px', fontWeight: 600, color: status.waiting ? '#B45309' : 'var(--text-secondary)', lineHeight: 1.5 }}>
                    {status.text}
                  </span>
                </div>
              </div>
              <span className="flex-shrink-0" style={{ fontSize: '13px', fontWeight: 700, color: '#2D6A4F' }}>
                +₦{Number(r.amount || 0).toLocaleString()}
              </span>
            </div>
          );
        })}
      </div>
      {refunds.length > SHOWN && (
        <button
          onClick={() => setShowAll((v) => !v)}
          className="w-full transition-all hover:opacity-80 active:scale-[0.98]"
          style={{ padding: '12px', borderRadius: '12px', background: 'rgba(70,40,20,0.06)', color: 'var(--brand-brown)', fontSize: '12px', fontWeight: 700, border: 'none', cursor: 'pointer' }}
        >
          {showAll ? 'Show fewer' : `Show all ${refunds.length} refunds`}
        </button>
      )}
    </div>
  );
}
