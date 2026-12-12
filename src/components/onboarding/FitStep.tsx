'use client';

import React from 'react';
import { QuickFit } from '@/components/QuickFit';

/**
 * Onboarding's last step, and optional: a first set of measurements from a
 * quick estimate, so made-to-measure pieces can go straight to checkout
 * later. Skipping is one tap; the Fit panel and checkout offer the same
 * estimate again when a piece needs it.
 */
export function FitStep({ wide, onDone }: { wide?: boolean; onDone: () => void }) {
  return (
    <div className="animate-fade-in flex flex-col flex-1" style={{ gap: wide ? '24px' : '20px' }}>
      <div>
        <h1
          style={{
            fontSize: wide ? '32px' : '22px',
            fontWeight: 800,
            color: 'var(--text-primary)',
            fontFamily: 'var(--font-display)',
            lineHeight: 1.2,
            marginBottom: '8px',
            textTransform: wide ? undefined : 'uppercase',
          }}
        >
          Get your fit sorted
        </h1>
        <p style={{ fontSize: wide ? '14px' : '12px', color: 'var(--text-muted)', lineHeight: 1.6 }}>
          Many pieces on Qlozet are made to your size. Tell us your height and weight and we&rsquo;ll estimate
          your measurements, so you&rsquo;re ready when you find one you love. Optional, and you can change
          them any time.
        </p>
      </div>
      <QuickFit onSaved={onDone} onSkip={onDone} doneLabel="Start shopping" />
    </div>
  );
}
