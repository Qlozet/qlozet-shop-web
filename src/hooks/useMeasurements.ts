'use client';

import { useState, useEffect, useCallback } from 'react';
import { api } from '@/lib/api';
import { trackEventDirect } from '@/hooks/useTrackEvent';
import { useApp } from '@/context/AppContext';
import type {
  MeasurementProfile,
  MeasurementValues,
  TailoringMeasurement,
  TailoringMeta,
  TailoringTier,
  FitNote,
} from '@/app/profile/types';
import { EMPTY_MEASUREMENTS, tailoringLabel } from '@/app/profile/types';

// ─── Body shape, in the person's own words ────────────────────
// Four optional descriptors sent with height/weight/gender; the backend
// nudges the model's estimate towards where the weight actually sits.
export interface BodyShape {
  build?: 'slim' | 'average' | 'broad';
  stomach?: 'flat' | 'average' | 'slightly_protruding' | 'protruding';
  shoulders?: 'narrow' | 'average' | 'broad';
  legs?: 'short' | 'average' | 'long';
  thighs?: 'slim' | 'average' | 'full';
}

// ─── Backend response shape ───────────────────────────────────
interface BackendMeasurementSet {
  _id?: string;
  name: string;
  unit: 'cm' | 'inch';
  active?: boolean;
  is_active?: boolean;
  measurements: Record<string, number>;
  inputs?: Record<string, unknown> | null;
  tailoring_meta?: TailoringMeta | null;
  fit_notes?: FitNote[];
}

// ─── Gradio DataFrame label → MeasurementValues key mapping ───
const GRADIO_LABEL_MAP: Record<string, keyof MeasurementValues> = {
  'chest': 'chest',
  'waist': 'waist',
  'hips': 'hip',
  'hip': 'hip',
  'shoulder width': 'shoulder_breadth',
  'shoulder breadth': 'shoulder_breadth',
  'shoulder_breadth': 'shoulder_breadth',
  'shoulder-breadth': 'shoulder_breadth',
  'arm length': 'arm_length',
  'arm_length': 'arm_length',
  'arm-length': 'arm_length',
  'leg length': 'leg_length',
  'leg_length': 'leg_length',
  'leg-length': 'leg_length',
  'upper arm': 'bicep',
  'bicep': 'bicep',
  'forearm': 'forearm',
  'upper leg': 'thigh',
  'thigh': 'thigh',
  'calf': 'calf',
  'wrist': 'wrist',
  'ankle': 'ankle',
  'height': 'height',
  'torso length': 'shoulder_to_crotch',
  'shoulder to crotch': 'shoulder_to_crotch',
  'shoulder_to_crotch': 'shoulder_to_crotch',
  'shoulder-to-crotch': 'shoulder_to_crotch',
};

// ─── Normalize a label: lowercase, trim, hyphens→underscores ──
function normalizeLabel(raw: string): string {
  return raw.toLowerCase().trim().replace(/-/g, '_');
}

// ─── Parse Gradio DataFrame into MeasurementValues ────────────
function parseDataFrame(data: any): MeasurementValues {
  const result: MeasurementValues = { ...EMPTY_MEASUREMENTS };

  // Newest shape: { cm: { 'arm-length': 50.4, ... }, in: {...}, derived: [...] }
  // — cm is canonical; the kebab-case keys normalize through the label map.
  if (data?.cm && typeof data.cm === 'object' && !Array.isArray(data.cm)) {
    return parseDataFrame(data.cm);
  }

  // Format: { headers: ["Measurement", "cm", "inches"], data: [["Chest", 95.2, 37.5], ...] }
  if (data?.headers && data?.data && Array.isArray(data.data)) {
    const cmIndex = data.headers.findIndex((h: string) =>
      h.toLowerCase() === 'cm' || h.toLowerCase() === 'centimeters'
    );
    const valueCol = cmIndex >= 0 ? cmIndex : 1;

    for (const row of data.data) {
      if (!Array.isArray(row) || row.length < 2) continue;
      const label = normalizeLabel(String(row[0]));
      const key = GRADIO_LABEL_MAP[label] || (label in result ? label as keyof MeasurementValues : undefined);
      if (key && typeof row[valueCol] === 'number') {
        (result as unknown as Record<string, number>)[key] = Math.round(row[valueCol] * 100) / 100;
      }
    }
    return result;
  }

  // Fallback: direct key-value object (e.g. { chest: 95.2, waist: 78.1 })
  if (typeof data === 'object' && data !== null) {
    for (const [key, val] of Object.entries(data)) {
      const normalized = normalizeLabel(key);
      const mappedKey = GRADIO_LABEL_MAP[normalized] || (normalized in result ? normalized as keyof MeasurementValues : null);
      if (mappedKey && typeof val === 'number') {
        (result as unknown as Record<string, number>)[mappedKey] = Math.round(val * 100) / 100;
      }
    }
  }

  return result;
}

const TIERS: TailoringTier[] = ['input', 'predicted', 'measured', 'estimated', 'rough'];

interface ParsedPrediction {
  values: MeasurementValues;
  tailoring: TailoringMeasurement[];
  /** Provenance for EVERY measurement (core 14 included), keyed by name. */
  meta: TailoringMeta;
  inputs?: Record<string, unknown>;
}

// ─── Parse the prediction payload (schema v2, with v1 fallbacks) ──
// v2: { schema_version: 2, inputs, measurements: [{name,label,value_cm,tier,
// mae_cm,method}], by_name, cm, in }. The core-14 names route into `values`;
// everything else becomes a tailoring row. v1's `derived` array and the bare
// cm map still parse for older Space deploys.
function parsePrediction(data: any): ParsedPrediction {
  const values = parseDataFrame(data);
  const meta: TailoringMeta = {};
  const tailoring: TailoringMeasurement[] = [];

  const rows = Array.isArray(data?.measurements)
    ? data.measurements
    : Array.isArray(data?.derived)
      ? data.derived
      : [];

  for (const d of rows) {
    const name = typeof d?.name === 'string' ? normalizeLabel(d.name) : '';
    const value = typeof d?.value_cm === 'number' ? d.value_cm : NaN;
    if (!name || !Number.isFinite(value) || value <= 0) continue;

    const tier: TailoringTier = TIERS.includes(d?.tier) ? d.tier : 'estimated';
    meta[name] = {
      tier,
      mae_cm: typeof d?.mae_cm === 'number' ? d.mae_cm : null,
      method: typeof d?.method === 'string' ? d.method : undefined,
    };

    const coreKey = GRADIO_LABEL_MAP[name] || (name in EMPTY_MEASUREMENTS ? name : undefined);
    if (coreKey) {
      // Core 14 — v2 lists them in `measurements` too; keep values in sync.
      (values as unknown as Record<string, number>)[coreKey] =
        Math.round(value * 100) / 100;
      continue;
    }
    tailoring.push({
      name,
      label: tailoringLabel(name),
      value_cm: Math.round(value * 10) / 10,
      tier,
      mae_cm: typeof d?.mae_cm === 'number' ? d.mae_cm : null,
      method: typeof d?.method === 'string' ? d.method : undefined,
    });
  }

  return {
    values,
    tailoring,
    meta,
    inputs:
      data?.inputs && typeof data.inputs === 'object' ? data.inputs : undefined,
  };
}

// ─── Map backend data to frontend type ────────────────────────
function mapToProfile(set: BackendMeasurementSet, index: number): MeasurementProfile {
  const values: MeasurementValues = { ...EMPTY_MEASUREMENTS };
  const tailoring: Record<string, number> = {};

  if (set.measurements) {
    for (const [key, val] of Object.entries(set.measurements)) {
      if (key in values) {
        (values as unknown as Record<string, number>)[key] = val;
      } else if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
        // Tailoring keys saved beyond the core 14 (inseam, sleeve_length…).
        tailoring[key] = val;
      }
    }
  }

  return {
    id: set._id || `set_${index}`,
    name: set.name || `Measurement ${index + 1}`,
    isDefault: set.active || set.is_active || false,
    unit: set.unit || 'cm',
    values,
    tailoring: Object.keys(tailoring).length ? tailoring : undefined,
    tailoringMeta: set.tailoring_meta ?? undefined,
    inputs: set.inputs ?? undefined,
    fitNotes: set.fit_notes?.length ? set.fit_notes : undefined,
  };
}

/**
 * What this shopper's next quick estimate costs in tokens. The first one is
 * free, so a new shopper sees 0. Falls back to the price setting on an older
 * server.
 */
export async function estimateCost(): Promise<number> {
  try {
    const res = await api.get('/measurements/estimate-cost');
    const d = res.data?.data ?? res.data;
    if (typeof d?.cost === 'number') return d.cost;
  } catch {
    /* older server: use the setting */
  }
  const settingsRes = await api.get('/users/platform-settings');
  return Number(
    settingsRes.data?.run_prediction_token_price ??
    settingsRes.data?.data?.run_prediction_token_price ??
    0,
  );
}

// ─── Hook ─────────────────────────────────────────────────────
export function useMeasurements() {
  const { user } = useApp();
  const [profiles, setProfiles] = useState<MeasurementProfile[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Prediction state
  const [isPredicting, setIsPredicting] = useState(false);
  const [predictionResult, setPredictionResult] = useState<MeasurementValues | null>(null);
  const [predictionError, setPredictionError] = useState<string | null>(null);
  // Set when the estimate costs tokens the person does not have. The form
  // opens the same top-up modal the bespoke studio uses, then retries.
  const [insufficientTokens, setInsufficientTokens] = useState<{ balance: number; cost: number } | null>(null);
  const dismissInsufficientTokens = useCallback(() => setInsufficientTokens(null), []);

  // ─── Fetch all profiles ─────────────────────────────────────
  const fetchProfiles = useCallback(async () => {
    // Signed out: there are no saved sets to load.
    if (!user?.id) {
      setProfiles([]);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const res = await api.get('/measurements/users/sets');
      console.log('[Measurements] fetchProfiles raw response:', JSON.stringify(res?.data));
      const wrapper = res?.data?.data || res?.data || {};
      // Backend returns { sets: [...], total, full_name, ... } — extract the sets array
      const setsArray = wrapper?.sets || (Array.isArray(wrapper) ? wrapper : []);
      const list: BackendMeasurementSet[] = Array.isArray(setsArray) ? setsArray : [];
      console.log('[Measurements] fetchProfiles parsed list:', list.length, 'profiles');
      setProfiles(list.map((s, i) => mapToProfile(s, i)));
    } catch (err: any) {
      console.error('[Measurements] fetchProfiles error:', err);
      setError('Failed to load measurements');
      setProfiles([]);
    } finally {
      setIsLoading(false);
    }
  }, [user?.id]);

  // Load on mount
  useEffect(() => {
    fetchProfiles();
  }, [fetchProfiles]);

  // ─── AI Prediction (synchronous — no polling) ───────────────
  const runPrediction = useCallback(async (
    height_cm: number,
    weight: number,
    gender: 'male' | 'female',
    notes?: string,
    shape?: BodyShape,
  ): Promise<ParsedPrediction | null> => {
    setIsPredicting(true);
    setPredictionError(null);
    setPredictionResult(null);
    setInsufficientTokens(null);

    // Ask before spending: the estimate is priced by a platform setting
    // (0 = free). Short, the form shows the top-up modal instead of a
    // red error the person cannot act on.
    let knownBalance: number | null = null;
    let knownCost = 0;
    try {
      const [balanceRes, cost] = await Promise.all([
        api.get('/token/balance'),
        estimateCost(),
      ]);
      const balance = Number(balanceRes.data?.tokens ?? balanceRes.data?.data?.tokens ?? 0);
      knownBalance = balance;
      knownCost = cost;
      if (cost > 0 && balance < cost) {
        setInsufficientTokens({ balance, cost });
        setIsPredicting(false);
        return null;
      }
    } catch {
      // The server enforces the price anyway; a failed pre-check just means
      // we learn about a shortfall from its 400 below.
    }

    try {
      const res = await api.post('/measurements/run-prediction', {
        height_cm,
        weight,
        gender,
        notes: notes || '',
        ...(shape ?? {}),
      });

      const data = res?.data?.data || res?.data;
      console.log('[Measurements] run-prediction response:', JSON.stringify(data));

      const result = parsePrediction(data);
      setPredictionResult(result.values);

      // Track event
      if (user?.id) {
        trackEventDirect(user.id, {
          eventType: 'measurement_created',
          properties: { method: 'ai_prediction', height_cm, weight, gender },
        });
      }

      return result;
    } catch (err: any) {
      const status = err?.response?.status;
      const serverMsg = String(err?.response?.data?.message ?? '');
      if (status === 400 && /insufficient tokens/i.test(serverMsg)) {
        // The pre-check missed it (race, or it failed) - same modal, same retry.
        setInsufficientTokens({ balance: knownBalance ?? 0, cost: knownCost });
        return null;
      }
      let msg = serverMsg || err?.message || 'Prediction failed';
      if (status === 400 && !serverMsg) msg = 'Please check your height, weight and gender and try again.';
      if (status === 500) msg = 'The AI prediction service is temporarily unavailable. Please try again later.';
      console.error('[Measurements] runPrediction error:', msg);
      setPredictionError(msg);
      return null;
    } finally {
      setIsPredicting(false);
    }
  }, [user?.id]);

  // ─── Save a measurement set ─────────────────────────────────
  // `tailoring` rides in the same measurements map (open-keyed server-side);
  // the order snapshot copies it wholesale, so vendors sew from these too.
  const saveMeasurement = useCallback(async (
    name: string,
    unit: 'cm' | 'inch',
    values: MeasurementValues,
    tailoring?: Record<string, number>,
    meta?: TailoringMeta,
    inputs?: Record<string, unknown>,
    /** How the set was taken, when the server can't tell (e.g. 'photo'). */
    method?: 'manual' | 'photo',
  ): Promise<boolean> => {
    try {
      // Values are ALWAYS held in cm internally (steppers convert only for
      // display), so the stored unit must be 'cm' regardless of the display
      // toggle — saving `unit: 'inch'` labeled cm numbers as inches and made
      // the vendor's converter inflate every measurement by 2.54×.
      void unit;
      const body = {
        name,
        unit: 'cm' as const,
        measurements: tailoring ? { ...values, ...tailoring } : values,
        ...(meta ? { tailoring_meta: meta } : {}),
        ...(inputs ? { inputs } : {}),
        ...(method ? { method } : {}),
      };
      console.log('[Measurements] saveMeasurement request:', JSON.stringify(body));
      const res = await api.post('/measurements/users', body);
      console.log('[Measurements] saveMeasurement response:', res?.status, JSON.stringify(res?.data));

      if (user?.id) {
        trackEventDirect(user.id, {
          eventType: 'measurement_created',
          properties: { method: method ?? 'manual', name },
        });
      }

      await fetchProfiles();
      return true;
    } catch (err: any) {
      console.error('[Measurements] saveMeasurement error:', err);
      setError(err?.response?.data?.message || 'Failed to save measurement');
      return false;
    }
  }, [fetchProfiles, user?.id]);

  // ─── Update an existing measurement set ─────────────────────
  const updateMeasurement = useCallback(async (
    name: string,
    unit: 'cm' | 'inch',
    values: MeasurementValues,
    tailoring?: Record<string, number>,
    meta?: TailoringMeta,
  ): Promise<boolean> => {
    try {
      // Same cm-canonical rule as saveMeasurement — display unit never
      // touches storage.
      void unit;
      const body = {
        unit: 'cm' as const,
        measurements: tailoring ? { ...values, ...tailoring } : values,
        ...(meta ? { tailoring_meta: meta } : {}),
      };
      console.log('[Measurements] updateMeasurement request:', name, JSON.stringify(body));
      const res = await api.patch(`/measurements/users/sets/${encodeURIComponent(name)}`, body);
      console.log('[Measurements] updateMeasurement response:', res?.status, JSON.stringify(res?.data));

      if (user?.id) {
        trackEventDirect(user.id, {
          eventType: 'measurement_updated',
          properties: { name },
        });
      }

      await fetchProfiles();
      return true;
    } catch (err: any) {
      console.error('[Measurements] updateMeasurement error:', err);
      setError(err?.response?.data?.message || 'Failed to update measurement');
      return false;
    }
  }, [fetchProfiles, user?.id]);

  // ─── Delete a measurement set ───────────────────────────────
  const deleteProfile = useCallback(async (name: string): Promise<boolean> => {
    try {
      await api.delete(`/measurements/users/sets/${encodeURIComponent(name)}`);
      setProfiles(prev => prev.filter(p => p.name !== name));
      return true;
    } catch (err: any) {
      console.error('[Measurements] deleteProfile error:', err);
      setError('Failed to delete measurement');
      return false;
    }
  }, []);

  // ─── Remove one fit note from a set ─────────────────────────
  const removeFitNote = useCallback(async (name: string, area: string): Promise<FitNote[] | null> => {
    try {
      const res = await api.delete(
        `/measurements/users/sets/${encodeURIComponent(name)}/fit-notes/${encodeURIComponent(area)}`,
      );
      const body = res?.data?.data ?? res?.data ?? {};
      const left: FitNote[] = Array.isArray(body?.fit_notes) ? body.fit_notes : [];
      setProfiles(prev => prev.map(p => (p.name === name ? { ...p, fitNotes: left.length ? left : undefined } : p)));
      return left;
    } catch (err) {
      console.error('[Measurements] removeFitNote error:', err);
      const msg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(msg || 'Failed to remove the note');
      return null;
    }
  }, []);

  // ─── Set a profile as default/active ────────────────────────
  const setDefault = useCallback(async (name: string): Promise<boolean> => {
    // Optimistic update
    setProfiles(prev => prev.map(p => ({ ...p, isDefault: p.name === name })));

    try {
      await api.patch(`/measurements/users/sets/${encodeURIComponent(name)}/activate`);
      return true;
    } catch (err: any) {
      console.error('[Measurements] setDefault error:', err);
      setError('Failed to set default');
      await fetchProfiles(); // revert
      return false;
    }
  }, [fetchProfiles]);

  return {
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
  };
}
