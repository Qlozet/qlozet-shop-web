'use client';

import React from 'react';
import { Camera, X } from 'lucide-react';

/**
 * "From your photo: V-Neck · Bishop Sleeve" at the top of Style, after a
 * reference photo is read: what it picked, where it can be changed. Stays
 * until dismissed or the styles are cleared.
 */
export const PhotoFoundCard: React.FC<{ names: string[]; onDismiss: () => void }> = ({ names, onDismiss }) => (
  <div style={{ padding: '20px 20px 0' }}>
    <div
      className="flex items-start"
      style={{
        gap: '10px',
        padding: '12px 8px 12px 14px',
        borderRadius: '14px',
        border: '1px solid var(--border-glass)',
        background: 'var(--bg-surface-elevated)',
      }}
    >
      <Camera size={16} color="var(--brand-brown)" style={{ marginTop: '2px', flexShrink: 0 }} />
      <div className="flex-1 min-w-0">
        <p style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>From your photo</p>
        <p style={{ fontSize: '13px', color: 'var(--text-primary)', lineHeight: 1.4, marginTop: '2px' }}>
          {names.join(' · ')}
        </p>
        <p style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
          Pick a different style below to change it.
        </p>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Hide"
        className="flex items-center justify-center transition-colors hover:bg-[var(--bg-base)]"
        style={{ width: '28px', height: '28px', borderRadius: '50%', flexShrink: 0, cursor: 'pointer' }}
      >
        <X size={14} color="var(--text-muted)" />
      </button>
    </div>
  </div>
);
