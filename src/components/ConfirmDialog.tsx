'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, X } from 'lucide-react';

export interface ConfirmOptions {
  /** e.g. "Delete this design?" */
  title: string;
  /** What happens if they go ahead. Line breaks are kept. */
  message?: React.ReactNode;
  /** The go-ahead button, e.g. "Delete design". */
  confirmLabel?: string;
  /** The back-out button. */
  cancelLabel?: string;
  /** Red go-ahead button, for things that can't be undone. */
  danger?: boolean;
}

/**
 * Qlozet's own "are you sure?" box, in place of the browser's confirm()
 * (a grey system popup that names the site's address and looks like a
 * warning from the browser, not from us).
 *
 *   const [confirm, confirmDialog] = useConfirm();
 *   if (!(await confirm({ title: 'Delete this design?', danger: true }))) return;
 *   …
 *   return <>{…}{confirmDialog}</>;
 */
export function useConfirm(): [(opts: ConfirmOptions) => Promise<boolean>, React.ReactNode] {
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const finish = useCallback((ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setOpts(null);
  }, []);

  const confirm = useCallback((next: ConfirmOptions) => {
    resolver.current?.(false); // a second ask replaces the first
    setOpts(next);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  // Leaving the page with the box open counts as "no".
  useEffect(() => () => resolver.current?.(false), []);

  const dialog = opts ? <ConfirmDialog {...opts} onCancel={() => finish(false)} onConfirm={() => finish(true)} /> : null;
  return [confirm, dialog];
}

function ConfirmDialog({
  title,
  message,
  confirmLabel = 'Yes, continue',
  cancelLabel = 'Go back',
  danger = false,
  onCancel,
  onConfirm,
}: ConfirmOptions & { onCancel: () => void; onConfirm: () => void }) {
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    confirmRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      className="fixed inset-0 flex items-center justify-center"
      style={{ zIndex: 10060, background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(4px)', padding: '16px' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        className="relative w-full animate-fade-in"
        style={{ maxWidth: '400px', borderRadius: '20px', background: 'var(--bg-base)', boxShadow: '0 24px 80px rgba(0,0,0,0.2)', padding: '24px' }}
      >
        <button
          type="button"
          aria-label="Close"
          onClick={onCancel}
          className="absolute flex items-center justify-center"
          style={{ top: '16px', right: '16px', width: '32px', height: '32px', borderRadius: '50%', border: '1px solid var(--border-glass)', background: 'var(--bg-base)', cursor: 'pointer', color: 'var(--text-secondary)' }}
        >
          <X size={16} />
        </button>

        <div className="flex flex-col" style={{ gap: '14px' }}>
          <div className="flex items-center" style={{ gap: '10px', paddingRight: '36px' }}>
            {danger && <AlertTriangle size={20} color="#B91C1C" style={{ flex: 'none' }} />}
            <h2 id="confirm-dialog-title" style={{ fontSize: '17px', fontWeight: 800, margin: 0, color: 'var(--text-primary)' }}>
              {title}
            </h2>
          </div>

          {message && (
            <div style={{ fontSize: '13px', lineHeight: 1.6, color: 'var(--text-secondary)', whiteSpace: 'pre-line' }}>{message}</div>
          )}

          <div className="flex" style={{ gap: '8px', marginTop: '4px' }}>
            <button
              type="button"
              onClick={onCancel}
              className="transition-opacity hover:opacity-90"
              style={{ flex: 1, padding: '12px', borderRadius: '12px', border: '1px solid var(--border-glass)', background: 'none', color: 'var(--text-primary)', fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', cursor: 'pointer' }}
            >
              {cancelLabel}
            </button>
            <button
              ref={confirmRef}
              type="button"
              onClick={onConfirm}
              className="transition-opacity hover:opacity-90"
              style={{ flex: 1.4, padding: '12px', borderRadius: '12px', border: 'none', background: danger ? '#B91C1C' : '#064E3B', color: '#FFF', fontSize: '12px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', cursor: 'pointer' }}
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
