'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { Check, Loader2, Ruler, X } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { estimateCost, useMeasurements } from '@/hooks/useMeasurements';
import { InsufficientTokensModal } from '@/components/studio/InsufficientTokensModal';
import { ADD_MEASUREMENTS_HREF } from '@/lib/usable-measurements';

/**
 * The quickest way to a first set of measurements: height, weight and
 * gender, estimated and saved in one go. Offered as the last (skippable)
 * step of onboarding, and as a sheet wherever a made-to-measure piece needs
 * measurements (the product page's Fit panel, checkout), so nobody is sent
 * away to their profile mid-purchase. A shopper's first estimate is free.
 * Photo of a tailor's book, a scan and typing them in stay one link away.
 */
export function QuickFit({
  onStored,
  onSaved,
  onSkip,
  skipLabel = 'Skip for now',
  doneLabel = 'Continue',
}: {
  /** Right after the set is saved. */
  onStored?: () => void;
  /** After the set is saved and the person taps Continue. */
  onSaved?: () => void;
  /** Shows a skip button when given. */
  onSkip?: () => void;
  skipLabel?: string;
  doneLabel?: string;
}) {
  const { gender: knownGender } = useApp();
  const {
    profiles,
    runPrediction,
    isPredicting,
    predictionError,
    insufficientTokens,
    dismissInsufficientTokens,
    saveMeasurement,
  } = useMeasurements();

  const [heightUnit, setHeightUnit] = useState<'cm' | 'ft'>('cm');
  const [cm, setCm] = useState('');
  const [ft, setFt] = useState('');
  const [inch, setInch] = useState('');
  const [weightUnit, setWeightUnit] = useState<'kg' | 'lbs'>('kg');
  const [weight, setWeight] = useState('');
  // Their own pick, else who they said they shop for.
  const [pickedGender, setGender] = useState<'male' | 'female' | null>(null);
  const gender = pickedGender ?? knownGender;
  const [cost, setCost] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedAs, setSavedAs] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    estimateCost().then(setCost).catch(() => setCost(null));
  }, []);

  const heightCm =
    heightUnit === 'cm'
      ? parseFloat(cm)
      : (parseFloat(ft) || 0) * 30.48 + (parseFloat(inch) || 0) * 2.54;
  const weightKg =
    weightUnit === 'kg' ? parseFloat(weight) : Math.round(parseFloat(weight) * 0.45359237 * 10) / 10;
  const ready = heightCm >= 100 && heightCm <= 250 && weightKg >= 25 && weightKg <= 300;
  const busy = isPredicting || saving;

  /** "My estimate", or "My estimate 2" if that name is taken. */
  const freeName = () => {
    const taken = new Set(profiles.map((p) => p.name.toLowerCase()));
    let name = 'My estimate';
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `My estimate ${n}`;
    return name;
  };

  const run = async () => {
    if (!ready || busy) return;
    setError(null);
    const result = await runPrediction(Math.round(heightCm * 10) / 10, weightKg, gender);
    if (!result) return; // the hook shows the error or the top-up modal
    const name = freeName();
    setSaving(true);
    const ok = await saveMeasurement(
      name,
      'cm',
      result.values,
      result.tailoring.length ? Object.fromEntries(result.tailoring.map((t) => [t.name, t.value_cm])) : undefined,
      Object.keys(result.meta).length ? result.meta : undefined,
      result.inputs,
    );
    setSaving(false);
    if (ok) {
      setSavedAs(name);
      onStored?.();
    }
    else setError("We worked out your measurements but couldn't save them. Please try again.");
  };

  const label: React.CSSProperties = { fontSize: '11px', fontWeight: 800, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.06em' };
  const input: React.CSSProperties = { width: '100%', padding: '12px 14px', borderRadius: '12px', border: '1px solid var(--border-glass)', fontSize: '14px', fontWeight: 500, color: 'var(--text-primary)', background: 'var(--bg-surface-elevated)', outline: 'none' };
  const toggle = (active: boolean, side: 'l' | 'r'): React.CSSProperties => ({
    padding: '5px 12px', fontSize: '11px', fontWeight: 700, cursor: 'pointer', border: '1px solid var(--border-glass)',
    borderRadius: side === 'l' ? '8px 0 0 8px' : '0 8px 8px 0',
    background: active ? 'var(--brand-fill)' : 'var(--bg-surface-elevated)',
    color: active ? 'var(--brand-fill-text)' : 'var(--text-muted)',
  });
  const primary: React.CSSProperties = { width: '100%', padding: '14px', borderRadius: '14px', border: 'none', background: 'var(--brand-fill)', color: 'var(--brand-fill-text)', fontSize: '13px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' };
  const ghost: React.CSSProperties = { width: '100%', padding: '12px', borderRadius: '14px', border: '1px solid var(--border-glass)', background: 'none', color: 'var(--text-secondary)', fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', cursor: 'pointer' };

  if (savedAs) {
    return (
      <div className="flex flex-col" style={{ gap: '16px' }}>
        <div className="flex items-start" style={{ gap: '12px', padding: '16px', borderRadius: '16px', background: 'rgba(6,78,59,0.08)', border: '1px solid rgba(6,78,59,0.2)' }}>
          <span className="flex items-center justify-center" style={{ flex: 'none', width: '28px', height: '28px', borderRadius: '50%', background: '#064E3B' }}>
            <Check size={16} color="#FFF" strokeWidth={3} />
          </span>
          <div style={{ fontSize: '13px', lineHeight: 1.6, color: 'var(--text-primary)' }}>
            <strong>Saved as &ldquo;{savedAs}&rdquo;.</strong> These are estimates, so your tailor may check a few
            with you. You can fine-tune them any time in Profile, Measurements.
          </div>
        </div>
        {onSaved && (
          <button type="button" onClick={onSaved} style={primary}>
            {doneLabel}
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col" style={{ gap: '18px' }}>
      <div className="flex" style={{ gap: '12px' }}>
        <div className="flex-1 flex flex-col" style={{ gap: '6px', minWidth: 0 }}>
          <div className="flex items-center justify-between">
            <span style={label}>Height</span>
            <span className="flex">
              <button type="button" onClick={() => setHeightUnit('cm')} style={toggle(heightUnit === 'cm', 'l')}>CM</button>
              <button type="button" onClick={() => setHeightUnit('ft')} style={toggle(heightUnit === 'ft', 'r')}>FT</button>
            </span>
          </div>
          {heightUnit === 'cm' ? (
            <input inputMode="decimal" placeholder="e.g. 170" value={cm} onChange={(e) => setCm(e.target.value)} style={input} aria-label="Height in centimetres" />
          ) : (
            <div className="flex" style={{ gap: '6px' }}>
              <input inputMode="numeric" placeholder="ft" value={ft} onChange={(e) => setFt(e.target.value)} style={input} aria-label="Feet" />
              <input inputMode="numeric" placeholder="in" value={inch} onChange={(e) => setInch(e.target.value)} style={input} aria-label="Inches" />
            </div>
          )}
        </div>
        <div className="flex-1 flex flex-col" style={{ gap: '6px', minWidth: 0 }}>
          <div className="flex items-center justify-between">
            <span style={label}>Weight</span>
            <span className="flex">
              <button type="button" onClick={() => setWeightUnit('kg')} style={toggle(weightUnit === 'kg', 'l')}>KG</button>
              <button type="button" onClick={() => setWeightUnit('lbs')} style={toggle(weightUnit === 'lbs', 'r')}>LBS</button>
            </span>
          </div>
          <input inputMode="decimal" placeholder={weightUnit === 'kg' ? 'e.g. 70' : 'e.g. 155'} value={weight} onChange={(e) => setWeight(e.target.value)} style={input} aria-label={`Weight in ${weightUnit}`} />
        </div>
      </div>

      <div className="flex flex-col" style={{ gap: '6px' }}>
        <span style={label}>Body</span>
        <div className="flex" style={{ gap: '8px' }}>
          {(['female', 'male'] as const).map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => setGender(g)}
              style={{
                flex: 1, padding: '11px', borderRadius: '12px', fontSize: '13px', fontWeight: 700, cursor: 'pointer',
                border: gender === g ? '2px solid var(--brand-fill)' : '1px solid var(--border-glass)',
                background: gender === g ? 'var(--brand-brown-tint, rgba(139,90,43,0.1))' : 'var(--bg-surface-elevated)',
                color: 'var(--text-primary)',
              }}
            >
              {g === 'female' ? 'Women’s' : 'Men’s'}
            </button>
          ))}
        </div>
      </div>

      {(error || predictionError) && (
        <p role="alert" style={{ fontSize: '12px', color: '#B91C1C', lineHeight: 1.5, margin: 0 }}>{error || predictionError}</p>
      )}

      <div className="flex flex-col" style={{ gap: '10px' }}>
        <button type="button" onClick={run} disabled={!ready || busy} style={{ ...primary, opacity: !ready || busy ? 0.55 : 1, cursor: !ready || busy ? 'default' : 'pointer' }}>
          {busy ? <Loader2 size={16} className="animate-spin" /> : <Ruler size={16} />}
          {busy ? 'Working it out…' : 'Get my measurements'}
        </button>
        <p style={{ fontSize: '11px', color: 'var(--text-muted)', textAlign: 'center', margin: 0 }}>
          {cost === 0 ? 'Free. Takes about 30 seconds.' : cost ? `${cost} tokens. Takes about 30 seconds.` : 'Takes about 30 seconds.'}
        </p>
        {onSkip && (
          <button type="button" onClick={onSkip} style={ghost}>
            {skipLabel}
          </button>
        )}
      </div>

      <p style={{ fontSize: '12px', color: 'var(--text-secondary)', textAlign: 'center', margin: 0, lineHeight: 1.6 }}>
        Have a tailor&rsquo;s book or a tape measure?{' '}
        <Link href={ADD_MEASUREMENTS_HREF} style={{ color: 'var(--brand-brown)', fontWeight: 700 }}>
          Other ways to add them
        </Link>
      </p>

      <InsufficientTokensModal
        isOpen={!!insufficientTokens}
        balance={insufficientTokens?.balance ?? 0}
        cost={insufficientTokens?.cost ?? 0}
        purpose="estimate your measurements"
        actionLabel="Get my measurements"
        onClose={dismissInsufficientTokens}
        onPurchaseComplete={() => {
          dismissInsufficientTokens();
          void run();
        }}
      />
    </div>
  );
}

/** QuickFit in a sheet over the page: the product page and checkout. */
export function QuickFitSheet({
  open,
  onClose,
  onSaved,
  title = 'Add your measurements',
  intro = 'This piece is made to fit, so your tailor needs your size. A quick estimate gets you started.',
}: {
  open: boolean;
  onClose: () => void;
  /** After saving: refresh what the page knows about measurements. */
  onSaved: () => void;
  title?: string;
  intro?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-fit-title"
      className="fixed inset-0 flex items-end sm:items-center justify-center"
      style={{ zIndex: 10050, background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(4px)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="relative w-full animate-fade-in"
        style={{ maxWidth: '440px', maxHeight: '92vh', overflowY: 'auto', borderRadius: '20px', background: 'var(--bg-base)', boxShadow: '0 24px 80px rgba(0,0,0,0.2)', padding: '24px', margin: '0 auto' }}
      >
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="absolute flex items-center justify-center"
          style={{ top: '16px', right: '16px', width: '32px', height: '32px', borderRadius: '50%', border: '1px solid var(--border-glass)', background: 'var(--bg-base)', cursor: 'pointer', color: 'var(--text-secondary)' }}
        >
          <X size={16} />
        </button>
        <h2 id="quick-fit-title" style={{ fontSize: '18px', fontWeight: 800, margin: '0 40px 6px 0', color: 'var(--text-primary)' }}>{title}</h2>
        <p style={{ fontSize: '13px', lineHeight: 1.6, color: 'var(--text-secondary)', margin: '0 0 20px' }}>{intro}</p>
        <QuickFit onStored={onSaved} onSaved={onClose} doneLabel="Done" />
      </div>
    </div>,
    document.body,
  );
}
