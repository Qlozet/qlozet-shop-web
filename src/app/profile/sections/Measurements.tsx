'use client';

import React, { useState, useEffect } from 'react';
import { ArrowLeft, Ruler, ChevronRight, ChevronDown, Plus, Minus, Trash2, Sparkles, ArrowRight, Loader2, AlertCircle, Camera, Shirt, X } from 'lucide-react';
import { describeFitIssue } from '@/lib/fit-feedback';
import { api } from '@/lib/api';
import { cardStyle } from '../styles';
import type { ActiveSection, MeasurementProfile, MeasurementValues, TailoringMeta, TailoringTier } from '../types';
import { MEASUREMENT_LABELS, MEASUREMENT_HINTS, EMPTY_MEASUREMENTS, TIER_META, tailoringLabel } from '../types';
import { useMeasurements, type BodyShape } from '@/hooks/useMeasurements';
import { InsufficientTokensModal } from '@/components/studio/InsufficientTokensModal';
import { MeasurementSkeleton } from '../components/Skeleton';
import { useApp } from '@/context/AppContext';

// ─── Field keys for iteration ──────────────────────────────────
const MEASUREMENT_KEYS = Object.keys(MEASUREMENT_LABELS) as (keyof MeasurementValues)[];

// ─── Unit conversion helpers ────────────────────────────────────
const CM_PER_INCH = 2.54;
/** Convert a cm value to the display unit, rounded to 1 decimal */
const toDisplay = (cmValue: number, displayUnit: 'cm' | 'inch'): number =>
  displayUnit === 'inch'
    ? Math.round((cmValue / CM_PER_INCH) * 10) / 10
    : Math.round(cmValue * 10) / 10;
/** Convert a display-unit value back to cm */
const toCm = (displayValue: number, displayUnit: 'cm' | 'inch'): number =>
  displayUnit === 'inch'
    ? Math.round(displayValue * CM_PER_INCH * 100) / 100
    : displayValue;

// ─── Props ─────────────────────────────────────────────────────
interface MeasurementsSectionProps {
  activeSection: ActiveSection;
  setActiveSection: (s: ActiveSection) => void;
}

type MeasurementMethod = 'scan' | 'no-scan' | 'manual';

export default function MeasurementsSection({ activeSection, setActiveSection }: MeasurementsSectionProps) {
  const { gender } = useApp();
  const {
    profiles,
    isLoading,
    error,
    fetchProfiles,
    runPrediction,
    isPredicting,
    predictionResult,
    predictionError,
    insufficientTokens,
    dismissInsufficientTokens,
    setPredictionResult,
    saveMeasurement,
    updateMeasurement,
    deleteProfile,
    setDefault,
    removeFitNote,
  } = useMeasurements();

  const [selectedProfile, setSelectedProfile] = useState<MeasurementProfile | null>(null);
  const [selectedMethod, setSelectedMethod] = useState<MeasurementMethod>('no-scan');
  const [unit, setUnit] = useState<'cm' | 'inch'>('cm');
  const [isEditing, setIsEditing] = useState(false);
  const [editValues, setEditValues] = useState<MeasurementValues>({ ...EMPTY_MEASUREMENTS });
  // Tailoring measurements (inseam, sleeve length…) — derived by the AI
  // beside the 14 body points, editable, saved into the same set.
  const [tailoringValues, setTailoringValues] = useState<Record<string, number>>({});
  const [tailoringTiers, setTailoringTiers] = useState<Record<string, TailoringTier>>({});
  // Full per-measurement provenance ({tier, mae_cm, method}) + prediction
  // inputs from the v2 payload — persisted with the set for the vendor's grid.
  const [predMeta, setPredMeta] = useState<TailoringMeta | undefined>(undefined);
  const [predInputs, setPredInputs] = useState<Record<string, unknown> | undefined>(undefined);
  const [isSaving, setIsSaving] = useState(false);
  const [saveProfileName, setSaveProfileName] = useState('');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  // ─── Fill from a photo (a tailor's measurement book or a document) ───
  // The server reads it; nothing is saved until the customer saves the form.
  const [photoPeople, setPhotoPeople] = useState<PhotoPerson[] | null>(null);
  const [photoApplied, setPhotoApplied] = useState<PhotoPerson | null>(null);
  const [photoFactor, setPhotoFactor] = useState(1);
  const [photoNote, setPhotoNote] = useState('');
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [isReadingPhoto, setIsReadingPhoto] = useState(false);
  const photoInputRef = React.useRef<HTMLInputElement | null>(null);

  /** Put one person's numbers into the form (factor re-reads the unit). */
  const applyPhotoPerson = (person: PhotoPerson, factor = 1) => {
    const core: Partial<MeasurementValues> = {};
    const tailoring: Record<string, number> = {};
    for (const [key, v] of Object.entries(person.values)) {
      const cm = Math.round(v.value_cm * factor * 10) / 10;
      if ((MEASUREMENT_KEYS as string[]).includes(key)) core[key as keyof MeasurementValues] = cm;
      else tailoring[key] = cm;
    }
    setEditValues((prev) => ({ ...prev, ...core }));
    setTailoringValues((prev) => ({ ...prev, ...tailoring }));
    setPhotoApplied(person);
    setPhotoFactor(factor);
    setPhotoPeople(null);
    // Show it the way the book was written.
    setUnit(factor === 1 ? person.unit : person.unit === 'cm' ? 'inch' : 'cm');
  };

  const readPhoto = async (file: File) => {
    setPhotoError(null);
    setIsReadingPhoto(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await api.post('/measurements/read-photo', form, {
        headers: { 'Content-Type': undefined as unknown as string },
      });
      const reading: PhotoReading | undefined = res.data?.data ?? res.data;
      if (!reading?.is_measurements || !reading.people?.length) {
        setPhotoError("We couldn't find measurements in that photo. Try a clearer, closer shot of the page.");
        return;
      }
      setPhotoNote(reading.note || '');
      if (reading.people.length > 1) setPhotoPeople(reading.people);
      else applyPhotoPerson(reading.people[0]);
    } catch (err: unknown) {
      const message = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setPhotoError(
        message ||
          "We couldn't read that photo just now. Try again, or type your measurements in.",
      );
    } finally {
      setIsReadingPhoto(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  };

  /** "The book was in cm, not inches" (or the other way), when it was guessed. */
  const flipPhotoUnit = () => {
    if (!photoApplied) return;
    // Back to the server's reading, or the other unit: values read as inches
    // were ×2.54, so as cm they are ÷2.54 (and the other way round).
    const other = photoApplied.unit === 'inch' ? 1 / 2.54 : 2.54;
    applyPhotoPerson(photoApplied, photoFactor === 1 ? other : 1);
  };

  const clearPhoto = () => {
    setPhotoApplied(null);
    setPhotoPeople(null);
    setPhotoNote('');
    setPhotoError(null);
    setPhotoFactor(1);
  };

  const photoFlag = (key: string): PhotoValue | undefined => photoApplied?.values[key];

  // No-scan form fields
  const [heightUnit, setHeightUnit] = useState<'cm' | 'ft'>('cm');
  const [heightCmValue, setHeightCmValue] = useState('');
  const [heightFt, setHeightFt] = useState('');
  const [heightIn, setHeightIn] = useState('');
  const [formWeight, setFormWeight] = useState('');
  // Weight gets the same unit treatment as height: entered in kg or lbs,
  // always converted to kg before it reaches the AI prediction.
  const [weightUnit, setWeightUnit] = useState<'kg' | 'lbs'>('kg');
  const [formGender, setFormGender] = useState<'male' | 'female'>(gender);
  // Body shape: optional, defaults to "average" everywhere, which sends nothing.
  const [formShape, setFormShape] = useState<Required<BodyShape>>({
    build: 'average',
    stomach: 'average',
    shoulders: 'average',
    legs: 'average',
    thighs: 'average',
  });

  // Sync gender from app context
  useEffect(() => { setFormGender(gender); }, [gender]);

  // ─── Helper: get height in cm from current inputs ───────────
  const getHeightCm = (): number => {
    if (heightUnit === 'cm') {
      return Math.round(parseFloat(heightCmValue) || 0);
    }
    const ft = parseInt(heightFt) || 0;
    const inches = parseInt(heightIn) || 0;
    return Math.round((ft * 30.48) + (inches * 2.54));
  };

  // ─── Shared: Fabric Usage info card ─────────────────────────
  const FabricUsageCard = () => (
    <div style={{ background: 'var(--bg-surface-elevated)', borderRadius: '16px', padding: '16px 20px', border: '1px solid var(--border-glass)', maxWidth: '260px' }}>
      <div className="flex items-center" style={{ gap: '8px', marginBottom: '8px' }}>
        <div className="flex items-center justify-center" style={{ width: '22px', height: '22px', borderRadius: '50%', background: 'rgba(212,175,55,0.15)' }}>
          <Sparkles size={10} color="#D4AF37" />
        </div>
        <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>Fabric Usage</span>
      </div>
      <p style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
        We&apos;ll automatically calculate and apply the right amount of fabric you need for your custom or bespoke design.
      </p>
    </div>
  );

  // ─── Shared: Measurement Header Card ────────────────────────
  const MeasurementHeaderCard = () => (
    <div style={cardStyle}>
      <div className="flex flex-col lg:flex-row lg:items-start" style={{ padding: '24px 20px', gap: '16px' }}>
        <div className="flex-1">
          <Ruler size={32} color="var(--text-primary)" strokeWidth={1.5} style={{ marginBottom: '12px' }} />
          <h3 style={{ fontSize: '18px', fontWeight: 800, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.02em' }}>
            My Measurement
          </h3>
        </div>
        <FabricUsageCard />
      </div>
    </div>
  );

  // ─── Shared: Stepper Row ────────────────────────────────────
  // Label plus, where the tape could go two ways, one line saying where it goes.
  const MeasurementLabel = ({ fieldKey }: { fieldKey: keyof MeasurementValues }) => {
    const hint = MEASUREMENT_HINTS[fieldKey];
    return (
      <div className="flex flex-col" style={{ gap: '2px', minWidth: 0 }}>
        <span style={{ fontSize: '14px', fontWeight: 500, color: 'var(--text-primary)' }}>{MEASUREMENT_LABELS[fieldKey]}</span>
        {hint && (
          <span style={{ fontSize: '11px', lineHeight: 1.35, color: 'var(--text-muted)' }}>{hint}</span>
        )}
      </div>
    );
  };

  const StepperRow = ({ fieldKey, value, displayUnit, onChange, flag }: {
    fieldKey: keyof MeasurementValues;
    value: number; // always stored in cm
    displayUnit: 'cm' | 'inch';
    onChange: (key: keyof MeasurementValues, cmVal: number) => void;
    /** Filled from a photo: what was written, and whether it read clearly. */
    flag?: PhotoValue;
  }) => {
    const displayed = toDisplay(value, displayUnit);
    const step = displayUnit === 'inch' ? 0.25 : 0.5;
    return (
      <div className="flex items-center justify-between" style={{ padding: '16px 20px', borderBottom: '1px solid var(--border-glass)', gap: '12px', ...(flag && !flag.clear ? { background: 'rgba(245,158,11,0.08)' } : {}) }}>
        <div className="flex flex-col" style={{ gap: '4px', minWidth: 0 }}>
          <MeasurementLabel fieldKey={fieldKey} />
          {flag && <PhotoChip flag={flag} />}
        </div>
        <div className="flex items-center shrink-0" style={{ gap: '0' }}>
          <button
            onClick={() => onChange(fieldKey, toCm(Math.max(0, Math.round((displayed - step) * 100) / 100), displayUnit))}
            className="flex items-center justify-center transition-all active:scale-90"
            style={{ width: '32px', height: '32px', borderRadius: '50%', border: '1px solid var(--border-glass)', background: 'none', cursor: 'pointer' }}
          >
            <Minus size={14} color="var(--text-primary)" />
          </button>
          <span style={{ width: '56px', textAlign: 'center', fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>
            {displayed || 0}
          </span>
          <button
            onClick={() => onChange(fieldKey, toCm(Math.round((displayed + step) * 100) / 100, displayUnit))}
            className="flex items-center justify-center transition-all active:scale-90"
            style={{ width: '32px', height: '32px', borderRadius: '50%', border: '1px solid var(--border-glass)', background: 'none', cursor: 'pointer' }}
          >
            <Plus size={14} color="var(--text-primary)" />
          </button>
        </div>
      </div>
    );
  };

  // ─── Shared: Tailoring Row (generic key + optional tier chip) ──
  const TailoringRow = ({ name, cmValue, tier, mae, displayUnit, editable, onChange, flag }: {
    flag?: PhotoValue;
    name: string;
    cmValue: number;
    tier?: TailoringTier;
    /** Expected absolute error in cm, when the model knows it. */
    mae?: number | null;
    displayUnit: 'cm' | 'inch';
    editable: boolean;
    onChange?: (name: string, cmVal: number) => void;
  }) => {
    const displayed = toDisplay(cmValue, displayUnit);
    const step = displayUnit === 'inch' ? 0.25 : 0.5;
    const meta = tier ? TIER_META[tier] : null;
    const maeNote = typeof mae === 'number' ? ` Typical error: ±${mae} cm.` : '';
    return (
      <div className="flex items-center justify-between" style={{ padding: '16px 20px', borderBottom: '1px solid var(--border-glass)', gap: '10px', ...(flag && !flag.clear ? { background: 'rgba(245,158,11,0.08)' } : {}) }}>
        <div className="flex items-center flex-wrap" style={{ gap: '8px', minWidth: 0 }}>
          <span style={{ fontSize: '14px', fontWeight: 500, color: 'var(--text-primary)' }}>{tailoringLabel(name)}</span>
          {flag && <PhotoChip flag={flag} />}
          {meta && (
            <span
              title={(tier === 'rough' ? 'A rough estimate. Please double-check this one.' : tier === 'measured' ? 'Measured from your silhouette.' : 'Calculated from your other measurements.') + maeNote}
              style={{ fontSize: '9px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', padding: '3px 8px', borderRadius: '100px', color: meta.color, background: meta.bg, whiteSpace: 'nowrap' }}
            >
              {meta.label}
            </span>
          )}
        </div>
        {editable && onChange ? (
          <div className="flex items-center" style={{ gap: '0', flexShrink: 0 }}>
            <button
              onClick={() => onChange(name, toCm(Math.max(0, Math.round((displayed - step) * 100) / 100), displayUnit))}
              className="flex items-center justify-center transition-all active:scale-90"
              style={{ width: '32px', height: '32px', borderRadius: '50%', border: '1px solid var(--border-glass)', background: 'none', cursor: 'pointer' }}
            >
              <Minus size={14} color="var(--text-primary)" />
            </button>
            <span style={{ width: '56px', textAlign: 'center', fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>
              {displayed || 0}
            </span>
            <button
              onClick={() => onChange(name, toCm(Math.round((displayed + step) * 100) / 100, displayUnit))}
              className="flex items-center justify-center transition-all active:scale-90"
              style={{ width: '32px', height: '32px', borderRadius: '50%', border: '1px solid var(--border-glass)', background: 'none', cursor: 'pointer' }}
            >
              <Plus size={14} color="var(--text-primary)" />
            </button>
          </div>
        ) : (
          <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)', flexShrink: 0 }}>
            {displayed || 0} {displayUnit === 'inch' ? 'in' : 'cm'}
          </span>
        )}
      </div>
    );
  };

  // ═══════════════════════════════════════════════════════════════
  //  ADD MEASUREMENT — Method Selection
  // ═══════════════════════════════════════════════════════════════
  if (activeSection === 'add-measurement') {
    return (
      <div className="animate-fade-in flex flex-col" style={{ gap: '24px' }}>
        <button
          onClick={() => setActiveSection('measurements')}
          className="hidden lg:flex items-center justify-center self-start transition-all active:scale-90"
          style={{ width: '36px', height: '36px', background: 'none', border: 'none', cursor: 'pointer' }}
        >
          <ArrowLeft size={20} color="var(--text-primary)" />
        </button>

        {/* One card, like the other profile sections */}
        <div className="flex flex-col" style={{ ...cardStyle, padding: '24px 20px', gap: '20px' }}>
        <div className="flex flex-col" style={{ gap: '8px' }}>
          <h3 style={{ fontSize: '18px', fontWeight: 800, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.02em', lineHeight: 1.4 }}>
            What is your clothing size?
          </h3>
          <p style={{ fontSize: '14px', color: 'var(--text-secondary)', lineHeight: 1.6, maxWidth: '400px' }}>
            We use a special customization feature to get the most accurate sizes
          </p>
        </div>

        {/* Method Options */}
        <div className="flex flex-col" style={{ gap: '12px' }}>
          {[
            // Body scanning hidden for now (the scan screen below stays).
            // { key: 'scan' as MeasurementMethod, label: 'Get Scanned' },
            { key: 'no-scan' as MeasurementMethod, label: 'Estimate from height & weight' },
            { key: 'manual' as MeasurementMethod, label: 'Manually input your sizes' },
          ].map((opt) => (
            <button
              key={opt.key}
              onClick={() => setSelectedMethod(opt.key)}
              className="flex items-center justify-between w-full transition-all"
              style={{
                padding: '18px 20px',
                borderRadius: '16px',
                border: selectedMethod === opt.key ? '2px solid var(--brand-fill)' : '1px solid var(--border-glass)',
                // Inset on the card: one step up from the card's ground.
                background: 'var(--bg-surface-elevated)',
                cursor: 'pointer',
              }}
            >
              <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>{opt.label}</span>
              <div
                style={{
                  width: '24px', height: '24px', borderRadius: '50%',
                  border: selectedMethod === opt.key ? 'none' : '2px solid var(--border-glass)',
                  background: selectedMethod === opt.key ? 'var(--brand-fill)' : 'transparent',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}
              >
                {selectedMethod === opt.key && (
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M2.5 6L5 8.5L9.5 3.5" stroke="var(--brand-fill-text)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
                )}
              </div>
            </button>
          ))}
        </div>

        {/* Feature info card */}
        <div style={{ background: 'var(--bg-surface-elevated)', borderRadius: '16px', padding: '20px', border: '1px solid var(--border-glass)' }}>
          <div className="flex items-center" style={{ gap: '8px', marginBottom: '10px' }}>
            <div className="flex items-center justify-center" style={{ width: '24px', height: '24px', borderRadius: '50%', background: 'rgba(212,175,55,0.15)' }}>
              <Sparkles size={12} color="#D4AF37" />
            </div>
            <span style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-primary)' }}>AI-Powered Sizing</span>
          </div>
          <p style={{ fontSize: '13px', color: 'var(--text-muted)', lineHeight: 1.6, marginBottom: '10px' }}>
            Our AI estimates 14 body measurements from your height, weight and build. It’s a good starting point, not a tape measure: check the ones marked Verify, and correct any you know. Your tailor sees that these are estimates.
          </p>
        </div>
        </div>

        {/* Continue Button */}
        <button
          onClick={() => setActiveSection('measurement-form')}
          className="w-full transition-all hover:opacity-90 active:scale-[0.98]"
          style={{ padding: '16px', borderRadius: '14px', background: 'var(--brand-fill)', color: 'var(--brand-fill-text)', fontSize: '12px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.12em', border: 'none', cursor: 'pointer' }}
        >
          Continue
        </button>
      </div>
    );
  }

  // ═══════════════════════════════════════════════════════════════
  //  MEASUREMENT FORM — Scan / No Scans / Manual
  // ═══════════════════════════════════════════════════════════════
  if (activeSection === 'measurement-form') {
    const isScan = selectedMethod === 'scan';
    const isManual = selectedMethod === 'manual';

    // ─── Scan → Download App ─────────────────────────────────
    if (isScan) {
      return (
        <div className="animate-fade-in flex flex-col" style={{ gap: '24px' }}>
          <button onClick={() => setActiveSection('add-measurement')} className="hidden lg:flex items-center justify-center self-start transition-all active:scale-90" style={{ width: '36px', height: '36px', background: 'none', border: 'none', cursor: 'pointer' }}>
            <ArrowLeft size={20} color="var(--text-primary)" />
          </button>
          <div className="relative overflow-hidden" style={{ borderRadius: '20px', background: 'linear-gradient(135deg, #1A1208 0%, #2C1810 40%, #3D2517 100%)', padding: '36px 32px', minHeight: '200px' }}>
            <div className="absolute inset-0" style={{ opacity: 0.15, background: 'repeating-linear-gradient(60deg, transparent, transparent 20px, rgba(212,175,55,0.3) 20px, rgba(212,175,55,0.3) 22px), repeating-linear-gradient(-60deg, transparent, transparent 20px, rgba(180,100,30,0.3) 20px, rgba(180,100,30,0.3) 22px)' }} />
            <div className="relative z-10 flex flex-col" style={{ gap: '16px' }}>
              <h3 style={{ fontSize: '20px', fontWeight: 800, color: '#FFFFFF', textTransform: 'uppercase', letterSpacing: '0.04em', lineHeight: 1.3 }}>
                Download the App
              </h3>
              <p style={{ fontSize: '14px', color: 'rgba(255,255,255,0.7)', lineHeight: 1.6, maxWidth: '380px' }}>
                Download the Qlozet app to use our Body Scanning feature.
              </p>
              <div className="flex flex-wrap" style={{ gap: '12px', marginTop: '8px' }}>
                <button className="flex items-center transition-all hover:opacity-90 active:scale-95" style={{ gap: '10px', padding: '12px 24px', borderRadius: '12px', background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.15)', cursor: 'pointer' }}>
                  <span style={{ fontSize: '13px', fontWeight: 600, color: '#FFFFFF' }}>Get on Android</span>
                </button>
                <button className="flex items-center transition-all hover:opacity-90 active:scale-95" style={{ gap: '10px', padding: '12px 24px', borderRadius: '12px', background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.15)', cursor: 'pointer' }}>
                  <span style={{ fontSize: '13px', fontWeight: 600, color: '#FFFFFF' }}>Get on iPhone</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    }

    // ─── No-Scan Form (AI Prediction) ────────────────────────
    if (!isManual) {
      const handlePredict = async () => {
        const heightCm = getHeightCm();
        const entered = parseFloat(formWeight);
        if (!heightCm || !entered) return;
        // Canonical unit is kg — lbs entries convert on the way out.
        const weight =
          weightUnit === 'lbs'
            ? Math.round(entered * 0.45359237 * 10) / 10
            : entered;

        const shape: BodyShape = Object.fromEntries(
          Object.entries(formShape).filter(([, v]) => v !== 'average'),
        );
        const result = await runPrediction(heightCm, weight, formGender, undefined, shape);
        if (result) {
          setEditValues(result.values);
          setTailoringValues(
            Object.fromEntries(result.tailoring.map((t) => [t.name, t.value_cm])),
          );
          setTailoringTiers(
            Object.fromEntries(result.tailoring.map((t) => [t.name, t.tier])),
          );
          setPredMeta(Object.keys(result.meta).length ? result.meta : undefined);
          setPredInputs(result.inputs);
          setActiveSection('measurement-results');
        }
      };

      return (
        <div className="animate-fade-in flex flex-col" style={{ gap: '24px' }}>
          <button onClick={() => setActiveSection('add-measurement')} className="hidden lg:flex items-center justify-center self-start transition-all active:scale-90" style={{ width: '36px', height: '36px', background: 'none', border: 'none', cursor: 'pointer' }}>
            <ArrowLeft size={20} color="var(--text-primary)" />
          </button>

          {/* The questions sit in one card, like the other profile sections */}
          <div className="flex flex-col" style={{ ...cardStyle, padding: '24px 20px', gap: '24px' }}>
          <div>
            <h3 style={{ fontSize: '18px', fontWeight: 800, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.02em', lineHeight: 1.4 }}>
              Answer the questions below<br />to get your measurement.
            </h3>
            <p style={{ fontSize: '14px', color: 'var(--text-secondary)', lineHeight: 1.6, marginTop: '12px', maxWidth: '420px' }}>
              Our AI will predict your body measurements from just your height, weight, and gender.
            </p>
          </div>

          {/* Height + Weight */}
          <div className="flex" style={{ gap: '12px' }}>
            <div className="flex-1 flex flex-col" style={{ gap: '6px' }}>
              <label style={{ fontSize: '11px', fontWeight: 800, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Height</label>
              {/* Unit toggle */}
              <div className="flex" style={{ gap: '0', marginBottom: '6px' }}>
                {(['cm', 'ft'] as const).map(u => (
                  <button
                    key={u}
                    onClick={() => setHeightUnit(u)}
                    style={{
                      padding: '6px 14px', fontSize: '11px', fontWeight: 700,
                      textTransform: 'uppercase', letterSpacing: '0.06em', cursor: 'pointer',
                      border: '1px solid var(--border-glass)',
                      borderRadius: u === 'cm' ? '8px 0 0 8px' : '0 8px 8px 0',
                      background: heightUnit === u ? 'var(--brand-fill)' : 'var(--bg-surface-elevated)',
                      color: heightUnit === u ? 'var(--brand-fill-text)' : 'var(--text-muted)',
                    }}
                  >
                    {u === 'cm' ? 'CM' : 'FT / IN'}
                  </button>
                ))}
              </div>
              {/* Input fields */}
              {heightUnit === 'cm' ? (
                <input
                  type="number"
                  value={heightCmValue}
                  onChange={(e) => setHeightCmValue(e.target.value)}
                  placeholder="170"
                  className="w-full"
                  style={{ padding: '14px 16px', borderRadius: '12px', border: '1px solid var(--border-glass)', fontSize: '14px', fontWeight: 500, color: 'var(--text-primary)', background: 'var(--bg-surface-elevated)', outline: 'none' }}
                />
              ) : (
                <div className="flex" style={{ gap: '8px' }}>
                  <div className="flex-1 relative">
                    <input
                      type="number"
                      value={heightFt}
                      onChange={(e) => setHeightFt(e.target.value)}
                      placeholder="5"
                      className="w-full"
                      style={{ padding: '14px 16px', paddingRight: '32px', borderRadius: '12px', border: '1px solid var(--border-glass)', fontSize: '14px', fontWeight: 500, color: 'var(--text-primary)', background: 'var(--bg-surface-elevated)', outline: 'none' }}
                    />
                    <span style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' }}>ft</span>
                  </div>
                  <div className="flex-1 relative">
                    <input
                      type="number"
                      value={heightIn}
                      onChange={(e) => setHeightIn(e.target.value)}
                      placeholder="7"
                      className="w-full"
                      style={{ padding: '14px 16px', paddingRight: '28px', borderRadius: '12px', border: '1px solid var(--border-glass)', fontSize: '14px', fontWeight: 500, color: 'var(--text-primary)', background: 'var(--bg-surface-elevated)', outline: 'none' }}
                    />
                    <span style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' }}>in</span>
                  </div>
                </div>
              )}
            </div>
            {/* Weight — beside height: the two numeric, unit-toggled inputs
                pair up, and the wide gender buttons get their own row below. */}
            <div className="flex-1 flex flex-col" style={{ gap: '6px' }}>
              <label style={{ fontSize: '11px', fontWeight: 800, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Weight</label>
              {/* Unit toggle — mirrors the height CM / FT·IN switch */}
              <div className="flex" style={{ gap: '0', marginBottom: '6px' }}>
                {(['kg', 'lbs'] as const).map(u => (
                  <button
                    key={u}
                    onClick={() => setWeightUnit(u)}
                    style={{
                      padding: '6px 14px', fontSize: '11px', fontWeight: 700,
                      textTransform: 'uppercase', letterSpacing: '0.06em', cursor: 'pointer',
                      border: '1px solid var(--border-glass)',
                      borderRadius: u === 'kg' ? '8px 0 0 8px' : '0 8px 8px 0',
                      background: weightUnit === u ? 'var(--brand-fill)' : 'var(--bg-surface-elevated)',
                      color: weightUnit === u ? 'var(--brand-fill-text)' : 'var(--text-muted)',
                    }}
                  >
                    {u.toUpperCase()}
                  </button>
                ))}
              </div>
              <div className="relative w-full">
                <input
                  type="number"
                  value={formWeight}
                  onChange={(e) => setFormWeight(e.target.value)}
                  placeholder={weightUnit === 'kg' ? '70' : '154'}
                  className="w-full"
                  style={{ padding: '14px 16px', paddingRight: '44px', borderRadius: '12px', border: '1px solid var(--border-glass)', fontSize: '14px', fontWeight: 500, color: 'var(--text-primary)', background: 'var(--bg-surface-elevated)', outline: 'none' }}
                />
                <span style={{ position: 'absolute', right: '14px', top: '50%', transform: 'translateY(-50%)', fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)' }}>{weightUnit}</span>
              </div>
            </div>
          </div>

          {/* Gender */}
          <div className="flex flex-col" style={{ gap: '6px' }}>
            <label style={{ fontSize: '11px', fontWeight: 800, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Gender</label>
            <div className="flex" style={{ gap: '8px' }}>
              {(['male', 'female'] as const).map(g => (
                <button
                  key={g}
                  onClick={() => setFormGender(g)}
                  className="flex-1 transition-all"
                  style={{
                    padding: '14px', borderRadius: '12px',
                    border: formGender === g ? '2px solid var(--brand-fill)' : '1px solid var(--border-glass)',
                    background: 'var(--bg-surface-elevated)',
                    fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)',
                    cursor: 'pointer', textTransform: 'capitalize',
                  }}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>

          {/* Body shape - where the weight sits. The model only knows
              height, weight and gender; these move its estimate. */}
          {(
            [
              { key: 'build', label: 'Build', options: [['slim', 'Slim'], ['average', 'Average'], ['broad', 'Broad']] },
              { key: 'stomach', label: 'Stomach', options: [['flat', 'Flat'], ['average', 'Average'], ['slightly_protruding', 'Slightly out'], ['protruding', 'Rounded']] },
              { key: 'shoulders', label: 'Shoulders', options: [['narrow', 'Narrow'], ['average', 'Average'], ['broad', 'Broad']] },
              { key: 'legs', label: 'Legs', options: [['short', 'Short'], ['average', 'Average'], ['long', 'Long']] },
              { key: 'thighs', label: 'Thighs', options: [['slim', 'Slim'], ['average', 'Average'], ['full', 'Full']] },
            ] as { key: keyof BodyShape; label: string; options: [string, string][] }[]
          ).map((row) => (
            <div key={row.key} className="flex flex-col" style={{ gap: '6px' }}>
              <label style={{ fontSize: '11px', fontWeight: 800, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                {row.label}
                <span style={{ marginLeft: '6px', fontWeight: 500, textTransform: 'none', letterSpacing: 0, color: 'var(--text-muted)' }}>optional</span>
              </label>
              <div className="flex" style={{ gap: '8px' }}>
                {row.options.map(([value, label]) => {
                  const active = formShape[row.key] === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setFormShape((prev) => ({ ...prev, [row.key]: value }))}
                      className="flex-1 transition-all"
                      style={{
                        padding: '10px 6px', borderRadius: '12px',
                        border: active ? '2px solid var(--brand-fill)' : '1px solid var(--border-glass)',
                        background: 'var(--bg-surface-elevated)',
                        fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)',
                        cursor: 'pointer',
                      }}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          </div>

          {/* Error */}
          {predictionError && (
            <div className="flex items-center" style={{ gap: '8px', padding: '12px 16px', borderRadius: '12px', background: '#FEF2F2', border: '1px solid #FECACA' }}>
              <AlertCircle size={16} color="#DC2626" />
              <span style={{ fontSize: '13px', color: '#DC2626', fontWeight: 500 }}>{predictionError}</span>
            </div>
          )}

          {/* Submit */}
          <button
            onClick={handlePredict}
            disabled={isPredicting || !getHeightCm() || !formWeight}
            className="w-full flex items-center justify-center transition-all hover:opacity-90 active:scale-[0.98]"
            style={{
              padding: '16px', borderRadius: '14px',
              background: isPredicting || !getHeightCm() || !formWeight ? 'var(--bg-surface-elevated)' : 'var(--brand-fill)',
              color: 'var(--brand-fill-text)', fontSize: '12px', fontWeight: 800, textTransform: 'uppercase',
              letterSpacing: '0.12em', border: 'none',
              cursor: isPredicting || !getHeightCm() || !formWeight ? 'not-allowed' : 'pointer',
              gap: '10px',
            }}
          >
            {isPredicting ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                Analyzing your body...
              </>
            ) : (
              'Get Measurement'
            )}
          </button>

          {/* Not enough tokens: the studio's top-up modal, then the estimate runs itself. */}
          <InsufficientTokensModal
            isOpen={!!insufficientTokens}
            balance={insufficientTokens?.balance ?? 0}
            cost={insufficientTokens?.cost ?? 0}
            purpose="estimate your measurements"
            actionLabel="Get Measurement"
            onClose={dismissInsufficientTokens}
            onPurchaseComplete={() => {
              dismissInsufficientTokens();
              void handlePredict();
            }}
          />
        </div>
      );
    }

    // ─── Manual Input Form ───────────────────────────────────
    return (
      <div className="animate-fade-in flex flex-col" style={{ gap: '20px' }}>
        <button onClick={() => setActiveSection('add-measurement')} className="hidden lg:flex items-center justify-center self-start transition-all active:scale-90" style={{ width: '36px', height: '36px', background: 'none', border: 'none', cursor: 'pointer' }}>
          <ArrowLeft size={20} color="var(--text-primary)" />
        </button>

        <MeasurementHeaderCard />

        {/* Title + Unit */}
        <div className="flex flex-col" style={{ gap: '4px' }}>
          <span style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>New measurement</span>
          {/* Tailors add their own room for the fit, so the numbers must be the body. */}
          <span style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
            Enter your body measurements, not the size of a garment. Your tailor adds room for the fit.
          </span>
        </div>

        {/* Unit selector */}
        <div className="relative" style={{ width: 'fit-content' }}>
          <select
            value={unit}
            onChange={(e) => setUnit(e.target.value as 'cm' | 'inch')}
            style={{ padding: '10px 36px 10px 14px', borderRadius: '10px', border: '1px solid var(--border-glass)', fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', background: 'var(--bg-surface-elevated)', appearance: 'none', cursor: 'pointer', outline: 'none' }}
          >
            <option value="cm">Centimeters</option>
            <option value="inch">Inches</option>
          </select>
          <ChevronDown size={14} color="var(--text-muted)" style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
        </div>

        {/* Fill from a photo of a measurement book or a document */}
        <div style={{ ...cardStyle, padding: '16px 20px' }}>
          <input
            ref={photoInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void readPhoto(f);
            }}
          />
          <div className="flex items-start" style={{ gap: '12px' }}>
            <Camera size={20} color="var(--text-primary)" style={{ flexShrink: 0, marginTop: '2px' }} />
            <div className="flex flex-col" style={{ gap: '4px', flex: 1, minWidth: 0 }}>
              <span style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-primary)' }}>Have a tailor&apos;s measurement book?</span>
              <span style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
                Take a photo of the page (or upload a PDF) and we&apos;ll fill the numbers in for you to check. The photo isn&apos;t kept.
              </span>
              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                disabled={isReadingPhoto}
                className="flex items-center justify-center self-start transition-all active:scale-[0.98]"
                style={{ marginTop: '8px', padding: '10px 16px', borderRadius: '12px', border: '1px solid var(--border-glass)', background: 'var(--bg-surface-elevated)', fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)', cursor: isReadingPhoto ? 'wait' : 'pointer', gap: '8px' }}
              >
                {isReadingPhoto ? <><Loader2 size={14} className="animate-spin" /> Reading your photo...</> : photoApplied ? 'Use another photo' : 'Fill from a photo'}
              </button>
            </div>
          </div>

          {photoError && (
            <div className="flex items-start" style={{ marginTop: '12px', gap: '8px', fontSize: '12px', color: '#B91C1C', lineHeight: 1.5 }}>
              <AlertCircle size={14} style={{ flexShrink: 0, marginTop: '2px' }} /> {photoError}
            </div>
          )}

          {photoPeople && (
            <div className="flex flex-col" style={{ marginTop: '14px', gap: '8px' }}>
              <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-primary)' }}>This page has more than one person. Which one is you?</span>
              {photoPeople.map((p, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => applyPhotoPerson(p)}
                  className="flex items-center justify-between w-full"
                  style={{ padding: '12px 14px', borderRadius: '12px', border: '1px solid var(--border-glass)', background: 'var(--bg-base)', cursor: 'pointer', fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}
                >
                  <span>{p.label}</span>
                  <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 500 }}>{Object.keys(p.values).length} measurements</span>
                </button>
              ))}
            </div>
          )}

          {photoApplied && (
            <div className="flex flex-col" style={{ marginTop: '14px', gap: '8px', fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
              <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
                We filled in {Object.keys(photoApplied.values).length} measurements. Check each one against the page{Object.values(photoApplied.values).some((v) => !v.clear) ? ', especially the ones marked Check' : ''}.
              </span>
              {photoApplied.unit_guessed && (
                <span>
                  The page didn&apos;t say inches or cm, so we read it as {unit === 'inch' ? 'inches' : 'cm'}.{' '}
                  <button type="button" onClick={flipPhotoUnit} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--text-primary)', fontWeight: 700, textDecoration: 'underline', cursor: 'pointer', fontSize: '12px' }}>
                    It was in {unit === 'inch' ? 'cm' : 'inches'}
                  </button>
                </span>
              )}
              {photoApplied.unmatched.length > 0 && (
                <span>Not filled in (no matching field): {photoApplied.unmatched.join(', ')}. Your tailor can ask you about these.</span>
              )}
              <span>Some tailors write the size of the clothes, with room added, not of the body. If a number looks generous, check it with a tape.</span>
              {photoNote && <span>{photoNote}</span>}
              <button type="button" onClick={() => { clearPhoto(); setEditValues({ ...EMPTY_MEASUREMENTS }); setTailoringValues({}); }} style={{ alignSelf: 'flex-start', background: 'none', border: 'none', padding: 0, color: 'var(--text-muted)', textDecoration: 'underline', cursor: 'pointer', fontSize: '12px' }}>
                Clear and start again
              </button>
            </div>
          )}
        </div>

        {/* Stepper rows */}
        <div style={cardStyle}>
          <div className="flex flex-col">
            {MEASUREMENT_KEYS.map((key) => (
              <StepperRow
                key={key}
                fieldKey={key}
                value={editValues[key]}
                displayUnit={unit}
                onChange={(k, v) => setEditValues(prev => ({ ...prev, [k]: v }))}
                flag={photoFlag(key)}
              />
            ))}
          </div>
        </div>

        {/* Tailoring points read from the photo (sleeve, neck…) */}
        {Object.keys(tailoringValues).length > 0 && (
          <div style={cardStyle}>
            <div className="flex flex-col">
              {Object.entries(tailoringValues).map(([name, cmVal]) => (
                <TailoringRow
                  key={name}
                  name={name}
                  cmValue={cmVal}
                  displayUnit={unit}
                  editable
                  onChange={(n, v) => setTailoringValues(prev => ({ ...prev, [n]: v }))}
                  flag={photoFlag(name)}
                />
              ))}
            </div>
          </div>
        )}

        {/* Profile name */}
        <div className="flex flex-col" style={{ gap: '6px' }}>
          <label style={{ fontSize: '11px', fontWeight: 800, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Profile Name</label>
          <input
            type="text"
            value={saveProfileName}
            onChange={(e) => setSaveProfileName(e.target.value)}
            placeholder="e.g. My measurements"
            className="w-full"
            style={{ padding: '14px 16px', borderRadius: '12px', border: '1px solid var(--border-glass)', fontSize: '14px', fontWeight: 500, color: 'var(--text-primary)', background: 'var(--bg-surface-elevated)', outline: 'none' }}
          />
        </div>

        {/* Save */}
        <button
          onClick={async () => {
            if (!saveProfileName.trim()) return;
            setIsSaving(true);
            const fromPhoto = !!photoApplied;
            const ok = await saveMeasurement(
              saveProfileName.trim(),
              unit,
              editValues,
              Object.keys(tailoringValues).length ? tailoringValues : undefined,
              undefined,
              undefined,
              fromPhoto ? 'photo' : undefined,
            );
            setIsSaving(false);
            if (ok) {
              setEditValues({ ...EMPTY_MEASUREMENTS });
              setTailoringValues({});
              clearPhoto();
              setSaveProfileName('');
              setActiveSection('measurements');
            }
          }}
          disabled={isSaving || !saveProfileName.trim()}
          className="w-full flex items-center justify-center transition-all hover:opacity-90 active:scale-[0.98]"
          style={{
            padding: '16px', borderRadius: '14px',
            background: isSaving || !saveProfileName.trim() ? 'var(--bg-surface-elevated)' : 'var(--brand-fill)',
            color: 'var(--brand-fill-text)', fontSize: '12px', fontWeight: 800, textTransform: 'uppercase',
            letterSpacing: '0.12em', border: 'none',
            cursor: isSaving || !saveProfileName.trim() ? 'not-allowed' : 'pointer',
            gap: '10px',
          }}
        >
          {isSaving ? <><Loader2 size={16} className="animate-spin" /> Saving...</> : 'Save Measurement'}
        </button>
      </div>
    );
  }

  // ═══════════════════════════════════════════════════════════════
  //  AI PREDICTION RESULTS — Review & Save
  // ═══════════════════════════════════════════════════════════════
  if (activeSection === 'measurement-results') {
    return (
      <div className="animate-fade-in flex flex-col" style={{ gap: '20px' }}>
        <button onClick={() => setActiveSection('measurement-form')} className="hidden lg:flex items-center justify-center self-start transition-all active:scale-90" style={{ width: '36px', height: '36px', background: 'none', border: 'none', cursor: 'pointer' }}>
          <ArrowLeft size={20} color="var(--text-primary)" />
        </button>

        {/* Success badge */}
        <div className="flex items-center" style={{ gap: '10px', padding: '14px 18px', borderRadius: '14px', background: '#F0FDF4', border: '1px solid #BBF7D0' }}>
          <div className="flex items-center justify-center" style={{ width: '28px', height: '28px', borderRadius: '50%', background: '#22C55E' }}>
            <svg width="14" height="14" viewBox="0 0 12 12" fill="none"><path d="M2.5 6L5 8.5L9.5 3.5" stroke="#FFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </div>
          <div>
            <span style={{ fontSize: '14px', fontWeight: 700, color: '#166534', display: 'block' }}>AI Prediction Complete</span>
            <span style={{ fontSize: '12px', color: '#4ADE80' }}>Review and adjust your measurements below</span>
          </div>
        </div>

        <MeasurementHeaderCard />

        {/* Unit selector */}
        <div className="flex items-center justify-between">
          <span style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>Your predicted measurements</span>
          <div className="relative" style={{ width: 'fit-content' }}>
            <select
              value={unit}
              onChange={(e) => setUnit(e.target.value as 'cm' | 'inch')}
              style={{ padding: '8px 32px 8px 12px', borderRadius: '10px', border: '1px solid var(--border-glass)', fontSize: '12px', fontWeight: 600, color: 'var(--text-primary)', background: 'var(--bg-surface-elevated)', appearance: 'none', cursor: 'pointer', outline: 'none' }}
            >
              <option value="cm">cm</option>
              <option value="inch">inch</option>
            </select>
            <ChevronDown size={12} color="var(--text-muted)" style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
          </div>
        </div>

        {/* Editable measurement rows */}
        <div style={cardStyle}>
          <div className="flex flex-col">
            {MEASUREMENT_KEYS.map((key) => (
              <StepperRow
                key={key}
                fieldKey={key}
                value={editValues[key]}
                displayUnit={unit}
                onChange={(k, v) => setEditValues(prev => ({ ...prev, [k]: v }))}
              />
            ))}
          </div>
        </div>

        {/* Tailoring measurements — what a tailor actually cuts from */}
        {Object.keys(tailoringValues).length > 0 && (
          <>
            <div className="flex flex-col" style={{ gap: '3px' }}>
              <span style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>Tailoring measurements</span>
              <span style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
                Derived for your tailor. Amber ones are estimates worth double-checking.
              </span>
            </div>
            <div style={cardStyle}>
              <div className="flex flex-col">
                {Object.entries(tailoringValues).map(([name, cmVal]) => (
                  <TailoringRow
                    key={name}
                    name={name}
                    cmValue={cmVal}
                    tier={tailoringTiers[name]}
                    mae={predMeta?.[name]?.mae_cm}
                    displayUnit={unit}
                    editable
                    onChange={(n, v) => setTailoringValues(prev => ({ ...prev, [n]: v }))}
                  />
                ))}
              </div>
            </div>
          </>
        )}

        {/* Profile name input */}
        <div className="flex flex-col" style={{ gap: '6px' }}>
          <label style={{ fontSize: '11px', fontWeight: 800, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Profile Name</label>
          <input
            type="text"
            value={saveProfileName}
            onChange={(e) => setSaveProfileName(e.target.value)}
            placeholder="e.g. My measurements"
            className="w-full"
            style={{ padding: '14px 16px', borderRadius: '12px', border: '1px solid var(--border-glass)', fontSize: '14px', fontWeight: 500, color: 'var(--text-primary)', background: 'var(--bg-surface-elevated)', outline: 'none' }}
          />
        </div>

        {/* Save button */}
        <button
          onClick={async () => {
            if (!saveProfileName.trim()) return;
            setIsSaving(true);
            const ok = await saveMeasurement(
              saveProfileName.trim(),
              unit,
              editValues,
              Object.keys(tailoringValues).length ? tailoringValues : undefined,
              predMeta,
              predInputs,
            );
            setIsSaving(false);
            if (ok) {
              setEditValues({ ...EMPTY_MEASUREMENTS });
              setTailoringValues({});
              setTailoringTiers({});
              setPredMeta(undefined);
              setPredInputs(undefined);
              setSaveProfileName('');
              setPredictionResult(null);
              setActiveSection('measurements');
            }
          }}
          disabled={isSaving || !saveProfileName.trim()}
          className="w-full flex items-center justify-center transition-all hover:opacity-90 active:scale-[0.98]"
          style={{
            padding: '16px', borderRadius: '14px',
            background: isSaving || !saveProfileName.trim() ? 'var(--bg-surface-elevated)' : 'var(--brand-fill)',
            color: 'var(--brand-fill-text)', fontSize: '12px', fontWeight: 800, textTransform: 'uppercase',
            letterSpacing: '0.12em', border: 'none',
            cursor: isSaving || !saveProfileName.trim() ? 'not-allowed' : 'pointer',
            gap: '10px',
          }}
        >
          {isSaving ? <><Loader2 size={16} className="animate-spin" /> Saving...</> : <><Sparkles size={14} /> Save Measurement</>}
        </button>
      </div>
    );
  }

  // ═══════════════════════════════════════════════════════════════
  //  MEASUREMENT DETAIL — View / Edit a profile
  // ═══════════════════════════════════════════════════════════════
  if (activeSection === 'measurement-detail' && selectedProfile) {
    const profile = selectedProfile;

    return (
      <div className="animate-fade-in flex flex-col" style={{ gap: '20px' }}>
        <button
          onClick={() => { setIsEditing(false); setShowDeleteConfirm(false); setActiveSection('measurements'); }}
          className="hidden lg:flex items-center justify-center self-start transition-all active:scale-90"
          style={{ width: '36px', height: '36px', background: 'none', border: 'none', cursor: 'pointer' }}
        >
          <ArrowLeft size={20} color="var(--text-primary)" />
        </button>

        <MeasurementHeaderCard />

        {/* Profile name + Actions */}
        <div className="flex items-center justify-between">
          <span style={{ fontSize: '16px', fontWeight: 700, color: 'var(--text-primary)' }}>{profile.name}</span>
          <div className="flex items-center" style={{ gap: '8px' }}>
            {isEditing ? (
              <>
                {!profile.isDefault && (
                  <button
                    onClick={async () => { await setDefault(profile.name); setSelectedProfile({ ...profile, isDefault: true }); }}
                    className="transition-all hover:opacity-80 active:scale-95"
                    style={{ padding: '6px 14px', borderRadius: '6px', background: 'var(--bg-surface-elevated)', border: 'none', cursor: 'pointer', fontSize: '10px', fontWeight: 700, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.06em' }}
                  >
                    Set Default
                  </button>
                )}
                <button
                  onClick={() => setShowDeleteConfirm(true)}
                  className="flex items-center justify-center transition-all hover:opacity-80 active:scale-95"
                  style={{ width: '36px', height: '36px', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'none', cursor: 'pointer' }}
                >
                  <Trash2 size={16} color="var(--text-muted)" />
                </button>
              </>
            ) : (
              <button
                onClick={() => { setIsEditing(true); setEditValues({ ...profile.values }); setTailoringValues({ ...(profile.tailoring ?? {}) }); }}
                className="transition-all hover:opacity-80 active:scale-95"
                style={{ padding: '8px 20px', borderRadius: '8px', background: 'var(--brand-fill)', border: 'none', cursor: 'pointer', fontSize: '10px', fontWeight: 700, color: 'var(--brand-fill-text)', textTransform: 'uppercase', letterSpacing: '0.08em' }}
              >
                Edit
              </button>
            )}
          </div>
        </div>

        {/* Delete confirmation */}
        {showDeleteConfirm && (
          <div style={{ padding: '16px', borderRadius: '14px', background: '#FEF2F2', border: '1px solid #FECACA' }}>
            <p style={{ fontSize: '13px', color: '#991B1B', fontWeight: 600, marginBottom: '12px' }}>
              Are you sure you want to delete &quot;{profile.name}&quot;?
            </p>
            <div className="flex" style={{ gap: '8px' }}>
              <button
                onClick={async () => {
                  const ok = await deleteProfile(profile.name);
                  if (ok) { setShowDeleteConfirm(false); setActiveSection('measurements'); }
                }}
                className="flex-1 transition-all hover:opacity-90"
                style={{ padding: '10px', borderRadius: '8px', background: '#DC2626', color: '#FFF', border: 'none', cursor: 'pointer', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase' }}
              >
                Delete
              </button>
              <button
                onClick={() => setShowDeleteConfirm(false)}
                className="flex-1 transition-all hover:opacity-90"
                style={{ padding: '10px', borderRadius: '8px', background: 'var(--bg-surface-elevated)', color: 'var(--text-primary)', border: 'none', cursor: 'pointer', fontSize: '11px', fontWeight: 700, textTransform: 'uppercase' }}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Unit selector */}
        <div className="relative" style={{ width: 'fit-content' }}>
          <select
            value={unit}
            onChange={(e) => setUnit(e.target.value as 'cm' | 'inch')}
            style={{ padding: '10px 36px 10px 14px', borderRadius: '10px', border: '1px solid var(--border-glass)', fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)', background: 'var(--bg-surface-elevated)', appearance: 'none', cursor: 'pointer', outline: 'none' }}
          >
            <option value="cm">Centimeters</option>
            <option value="inch">Inches</option>
          </select>
          <ChevronDown size={14} color="var(--text-muted)" style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
        </div>

        {/* Measurement table */}
        <div style={cardStyle}>
          <div className="flex flex-col">
            {MEASUREMENT_KEYS.map((key) => {
              const cmValue = isEditing ? editValues[key] : profile.values[key];
              return isEditing ? (
                <StepperRow
                  key={key}
                  fieldKey={key}
                  value={cmValue || 0}
                  displayUnit={unit}
                  onChange={(k, v) => setEditValues(prev => ({ ...prev, [k]: v }))}
                />
              ) : (
                <div
                  key={key}
                  className="flex items-center justify-between"
                  style={{ padding: '16px 20px', borderBottom: '1px solid var(--border-glass)' }}
                >
                  <MeasurementLabel fieldKey={key} />
                  <span className="shrink-0" style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>{toDisplay(cmValue || 0, unit)} {unit === 'inch' ? 'in' : 'cm'}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Tailoring measurements stored on this set */}
        {(() => {
          const t = isEditing ? tailoringValues : (profile.tailoring ?? {});
          if (Object.keys(t).length === 0) return null;
          return (
            <>
              <span style={{ fontSize: '14px', fontWeight: 700, color: 'var(--text-primary)' }}>Tailoring measurements</span>
              <div style={cardStyle}>
                <div className="flex flex-col">
                  {Object.entries(t).map(([name, cmVal]) => (
                    <TailoringRow
                      key={name}
                      name={name}
                      cmValue={cmVal}
                      displayUnit={unit}
                      editable={isEditing}
                      onChange={(n, v) => setTailoringValues(prev => ({ ...prev, [n]: v }))}
                    />
                  ))}
                </div>
              </div>
            </>
          );
        })()}

        {/* Fit notes: what the customer said about earlier pieces */}
        {!isEditing && (profile.fitNotes?.length ?? 0) > 0 && (
          <>
            <div className="flex flex-col" style={{ gap: '4px' }}>
              <span className="flex items-center" style={{ gap: '8px', fontSize: '14px', fontWeight: 700, color: 'var(--text-primary)' }}>
                <Shirt size={15} /> Notes for your tailor
              </span>
              <span style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
                From your fit check-ins. Every tailor who makes something to these measurements sees them, so the next piece fits better. Your numbers above stay as they are.
              </span>
            </div>
            <div style={cardStyle}>
              <div className="flex flex-col">
                {profile.fitNotes!.map((note) => (
                  <div key={note.area} className="flex items-center justify-between" style={{ padding: '14px 20px', borderBottom: '1px solid var(--border-glass)', gap: '12px' }}>
                    <div className="flex flex-col" style={{ gap: '2px' }}>
                      <span style={{ fontSize: '13.5px', fontWeight: 600, color: 'var(--text-primary)' }}>{describeFitIssue(note)}</span>
                      {note.created_at && (
                        <span style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                          From your order{note.order_reference ? ` ${note.order_reference}` : ''}, {new Date(note.created_at).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove the note: ${describeFitIssue(note)}`}
                      onClick={async () => {
                        const left = await removeFitNote(profile.name, note.area);
                        if (left) setSelectedProfile({ ...profile, fitNotes: left.length ? left : undefined });
                      }}
                      className="flex items-center justify-center shrink-0 transition-all hover:opacity-80 active:scale-95"
                      style={{ width: '32px', height: '32px', borderRadius: '8px', border: '1px solid var(--border-glass)', background: 'none', cursor: 'pointer' }}
                    >
                      <X size={14} color="var(--text-muted)" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {/* Save edits */}
        {isEditing && (
          <button
            onClick={async () => {
              setIsSaving(true);
              const ok = await updateMeasurement(
                profile.name,
                unit,
                editValues,
                Object.keys(tailoringValues).length ? tailoringValues : undefined,
                profile.tailoringMeta,
              );
              setIsSaving(false);
              if (ok) { setIsEditing(false); setActiveSection('measurements'); }
            }}
            disabled={isSaving}
            className="w-full flex items-center justify-center transition-all hover:opacity-90 active:scale-[0.98]"
            style={{
              padding: '16px', borderRadius: '14px',
              background: isSaving ? 'var(--bg-surface-elevated)' : 'var(--brand-fill)',
              color: 'var(--brand-fill-text)', fontSize: '12px', fontWeight: 800, textTransform: 'uppercase',
              letterSpacing: '0.12em', border: 'none',
              cursor: isSaving ? 'not-allowed' : 'pointer', gap: '10px',
            }}
          >
            {isSaving ? <><Loader2 size={16} className="animate-spin" /> Saving...</> : 'Save Changes'}
          </button>
        )}
      </div>
    );
  }

  // ═══════════════════════════════════════════════════════════════
  //  MEASUREMENTS LIST — Default view
  // ═══════════════════════════════════════════════════════════════
  return (
    <div className="animate-fade-in flex flex-col" style={{ gap: '20px' }}>
      {/* Header card */}
      <div style={cardStyle}>
        <div className="flex flex-col lg:flex-row lg:items-start" style={{ padding: '24px 20px', gap: '16px' }}>
          <div className="flex-1">
            <Ruler size={32} color="var(--text-primary)" strokeWidth={1.5} style={{ marginBottom: '12px' }} />
            <h3 style={{ fontSize: '18px', fontWeight: 800, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.02em', marginBottom: '16px' }}>
              My Measurement
            </h3>
            <button
              onClick={() => setActiveSection('add-measurement')}
              className="transition-all hover:opacity-90 active:scale-[0.98]"
              style={{ padding: '12px 24px', borderRadius: '10px', background: 'var(--brand-fill)', color: 'var(--brand-fill-text)', fontSize: '11px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.1em', border: 'none', cursor: 'pointer' }}
            >
              Add Measurement
            </button>
          </div>
          <FabricUsageCard />
        </div>
      </div>

      {/* Loading state */}
      {isLoading && (
        <MeasurementSkeleton />
      )}

      {/* Error state */}
      {error && !isLoading && (
        <div className="flex items-center" style={{ gap: '8px', padding: '14px 16px', borderRadius: '12px', background: '#FEF2F2', border: '1px solid #FECACA' }}>
          <AlertCircle size={16} color="#DC2626" />
          <span style={{ fontSize: '13px', color: '#DC2626', fontWeight: 500 }}>{error}</span>
          <button onClick={fetchProfiles} style={{ marginLeft: 'auto', fontSize: '12px', fontWeight: 700, color: '#DC2626', background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline' }}>
            Retry
          </button>
        </div>
      )}

      {/* Empty state */}
      {!isLoading && !error && profiles.length === 0 && (
        <div className="flex flex-col items-center" style={{ padding: '40px 20px', gap: '12px' }}>
          <Ruler size={40} color="var(--text-muted)" strokeWidth={1} />
          <p style={{ fontSize: '14px', color: 'var(--text-muted)', textAlign: 'center', lineHeight: 1.6 }}>
            No measurements saved yet.<br />Add your first measurement to get started.
          </p>
        </div>
      )}

      {/* Saved profiles */}
      {!isLoading && profiles.length > 0 && (
        <div className="flex flex-col" style={{ gap: '10px' }}>
          {profiles.map((p) => (
            <button
              key={p.id}
              onClick={() => { setSelectedProfile(p); setIsEditing(false); setUnit(p.unit); setActiveSection('measurement-detail'); }}
              className="w-full flex items-center justify-between transition-all hover:bg-[var(--bg-surface-elevated)] active:scale-[0.99]"
              style={{ padding: '18px 20px', borderRadius: '16px', border: '1px solid var(--border-glass)', background: 'var(--bg-base)', cursor: 'pointer' }}
            >
              <span style={{ fontSize: '14px', fontWeight: 600, color: 'var(--text-primary)' }}>{p.name}</span>
              <div className="flex items-center" style={{ gap: '10px' }}>
                {p.isDefault && (
                  <span style={{ fontSize: '9px', fontWeight: 800, color: 'var(--text-primary)', background: 'var(--bg-surface-elevated)', padding: '4px 12px', borderRadius: '4px', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                    Default
                  </span>
                )}
                <ChevronRight size={16} color="var(--text-muted)" />
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Fill from a photo: the server's reading (values in cm) ─────
interface PhotoValue {
  value_cm: number;
  /** As written on the page, e.g. "Ch 38". */
  written_as: string;
  clear: boolean;
}
interface PhotoPerson {
  label: string;
  /** The unit the server read the page in (written, or worked out). */
  unit: 'cm' | 'inch';
  unit_guessed: boolean;
  values: Record<string, PhotoValue>;
  unmatched: string[];
}
interface PhotoReading {
  is_measurements: boolean;
  people: PhotoPerson[];
  note: string;
}

/** "From photo" (read clearly) or "Check" (unclear), with what was written. */
function PhotoChip({ flag }: { flag: PhotoValue }) {
  return (
    <span
      title={flag.written_as ? `On the page: ${flag.written_as}` : undefined}
      style={{
        alignSelf: 'flex-start',
        fontSize: '9px',
        fontWeight: 800,
        textTransform: 'uppercase',
        letterSpacing: '0.05em',
        padding: '3px 8px',
        borderRadius: '100px',
        whiteSpace: 'nowrap',
        color: flag.clear ? 'var(--text-muted)' : '#92400E',
        background: flag.clear ? 'var(--bg-surface-elevated)' : 'rgba(245,158,11,0.15)',
      }}
    >
      {flag.clear ? 'From photo' : 'Check'}
      {flag.written_as ? ` · ${flag.written_as}` : ''}
    </span>
  );
}
