'use client';

import React, { Suspense, useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useApp } from '@/context/AppContext';
import { useCustomization } from '@/hooks/useCustomization';
import { StudioHeader } from '@/components/studio/StudioHeader';
import { StudioCanvas } from '@/components/studio/StudioCanvas';
import { FloatingToolbar } from '@/components/studio/FloatingToolbar';
import { MobileBottomSheet } from '@/components/studio/MobileBottomSheet';
import { DesktopConfigPanel } from '@/components/studio/DesktopConfigPanel';
import { SaveDesignModal } from '@/components/studio/SaveDesignModal';
import { UnsavedDesignDialog } from '@/components/studio/UnsavedDesignDialog';
import { useLeaveGuard } from '@/lib/leave-guard';
import { Loader2, Sparkles, X, Camera } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { pollJobStatus } from '@/lib/pollJobStatus';
import { MAX_REFERENCES, droppedImageUrl, imageFilesFrom, isPhotoDrag, planReferenceAdds } from '@/lib/studio-drop';
import { makeShareCard } from '@/lib/shareCard';
import { useBespokeDesigns, extraFabricsPayload, type CreateDesignPayload } from '@/hooks/useBespokeDesigns';
import { rememberFabrics, toFabricOption } from '@/hooks/useFabricLibrary';

import { type ClothingType, type DesignGender, choiceId, enrichSelections, photoFabricsFrom } from '@/data/studio-options';
import type { ExtraFabricRole } from '@/data/studio-options';
import { useConfirm } from '@/components/ConfirmDialog';

// ═══════════════════════════════════════════════════════════════
//  STUDIO CONTENT
// ═══════════════════════════════════════════════════════════════

// One /use call per template per page load: CustomerShell mounts the studio
// TWICE (mobile + desktop layout branches), and without this cache each
// instance would increment the template's uses counter.
const templateFetchCache: Record<string, Promise<any>> = {};
function fetchTemplateUse(id: string): Promise<any> {
  if (!templateFetchCache[id]) {
    templateFetchCache[id] = api
      .post(`/bespoke/templates/${id}/use`)
      .then((res) => res.data?.data ?? res.data);
  }
  return templateFetchCache[id];
}

// Same reason as templateFetchCache: both studio instances read the photo,
// but the photo is only sent for reading once.
type ReferenceAnalysis = {
  matched_styles?: Record<string, { style_id?: string; style_name?: string }>;
  suggested_prompt?: string;
  fabrics?: unknown;
  fabric_matches?: unknown;
  fabric_sets?: unknown;
};
const analysisCache: Record<string, Promise<ReferenceAnalysis | null>> = {};
function analyzeOnce(url: string): Promise<ReferenceAnalysis | null> {
  if (!analysisCache[url]) {
    analysisCache[url] = (async () => {
      const res = await api.post('/measurements/analyze-reference', { image_url: url });
      const jobId = res?.data?.data?.jobId || res?.data?.jobId;
      if (jobId) return (await pollJobStatus(jobId)) ?? null;
      return (res?.data?.data ?? res?.data ?? null) as ReferenceAnalysis | null;
    })();
    // A failed read can be retried.
    analysisCache[url].catch(() => delete analysisCache[url]);
  }
  return analysisCache[url];
}

function StudioContent() {
  const { user } = useApp();
  const searchParams = useSearchParams();

  const designName = searchParams.get('name') || 'Untitled Design';
  const rawType = searchParams.get('type');
  const rawGender = searchParams.get('gender');
  const method = searchParams.get('method');
  const designId = searchParams.get('designId');

  // Map garment categories from the modal to clothing types
  const typeMap: Record<string, ClothingType> = {
    tops: 'top', shirts: 'top', blouses: 'top',
    dresses: 'full_body', jumpsuits: 'full_body', kaftan: 'full_body', agbada: 'full_body', sets: 'two_piece', suits: 'two_piece',
    skirts: 'bottom', pants: 'bottom', trousers: 'bottom',
  };
  const clothingType = rawType ? (typeMap[rawType.toLowerCase()] || undefined) : undefined;

  // Map gender from modal (men/women) to API gender
  const genderMap: Record<string, DesignGender> = { men: 'male', women: 'female', male: 'male', female: 'female', unisex: 'unisex' };
  const designGender = rawGender ? (genderMap[rawGender.toLowerCase()] || undefined) : undefined;

  const customization = useCustomization({
    mode: 'studio',
    initialDesignName: designName,
    initialClothingType: clothingType,
    initialGender: designGender,
    initialGarment: rawType ?? undefined,
  });

  // ─── Applied "Use Fabric" fabric ─────────────────────────────
  // UseFabricModal routes here as /bespoke/studio?fabric=<id>&design=<img>.
  // Fetch the chosen fabric and feed it into the studio so it is pre-selected
  // in the fabric tool sheet AND used as the fabric for image generation
  // (previously this param was ignored, so generation used catalog fabrics only).
  const appliedFabricId = searchParams.get('fabric');
  useEffect(() => {
    if (!appliedFabricId) return;
    let cancelled = false;
    api
      .get(`/products/${appliedFabricId}`)
      .then((res) => {
        const fab = res.data?.data ?? res.data;
        const img = fab?.fabric?.images?.[0] ?? fab?.images?.[0];
        if (!cancelled) {
          customization.setAppliedFabric({
            id: appliedFabricId,
            image: typeof img === 'string' ? img : img?.url,
            name: fab?.fabric?.name ?? fab?.name,
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appliedFabricId]);

  // The bespoke "apply fabric to one of your designs" path passes the chosen
  // design's image as ?design=<url>. Seed it as a reference image so generation
  // is based on that design (together with the applied fabric above) instead of
  // starting from a blank studio.
  const appliedDesignImage = searchParams.get('design');
  useEffect(() => {
    if (!appliedDesignImage) return;
    customization.setReferenceImages([appliedDesignImage]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appliedDesignImage]);

  // ─── Refresh survival ───────────────────────────────────────
  // After the first save, the design id is remembered per-tab against this
  // exact studio URL, so a hard refresh reloads the saved design instead of
  // a blank studio. sessionStorage (not the URL) so the remount key is never
  // disturbed mid-save; new-design URLs carry a nonce (`s=`) so a fresh
  // design can never collide with an old resume entry.
  const resumeKey = `qlozet-studio-saved:${searchParams.toString()}`;
  const [resumeId] = useState<string | null>(() => {
    if (designId || typeof window === 'undefined') return null;
    try {
      return sessionStorage.getItem(resumeKey);
    } catch {
      return null;
    }
  });
  const loadId = designId ?? resumeId;

  // ─── Load saved design when one is referenced ───────────────
  const [designLoaded, setDesignLoaded] = useState(false);

  useEffect(() => {
    if (!loadId || designLoaded) return;

    const loadDesign = async () => {
      try {
        const res = await api.get(`/bespoke/designs/${loadId}`);
        const raw = res?.data;
        console.log('[Studio] Raw API response:', JSON.stringify(raw));

        // Unwrap NestJS response interceptor: { statusCode, message, data: { ... } }
        let payload = raw;
        if (payload?.statusCode && payload?.data) {
          payload = payload.data;
        }
        // payload is now either { design, quotes } or the design itself
        if (payload?.data && !payload?.design_images) {
          // Another wrapper level
          payload = payload.data;
        }

        const design = payload?.design || payload;
        console.log('[Studio] Resolved design:', design?.name, 'images:', design?.design_images?.length);

        // Load generated images onto the canvas
        // Saved newest-first with the chosen version as the cover; the
        // studio keeps versions oldest-first, so flip and show the cover.
        if (design?.design_images?.length > 0) {
          customization.setGeneratedImages([...design.design_images].reverse());
          customization.setActiveImageIndex(design.design_images.length - 1);
        }
        if (Array.isArray(design?.back_views) && design.back_views.length > 0) {
          const views: Record<string, string> = {};
          for (const v of design.back_views) if (v?.front && v?.back) views[v.front] = v.back;
          customization.setBackViews(views);
        }

        // Its fabrics come populated: remember them so the fabric section
        // can show them even when they are not on the first catalogue page.
        {
          const populated = [design?.fabric, ...((design?.extra_fabrics ?? []) as { fabric?: unknown }[]).map((x) => x?.fabric)]
            .filter((f): f is { _id: string } => !!f && typeof f === 'object' && '_id' in (f as object));
          if (populated.length) rememberFabrics(populated.map((f) => toFabricOption(f as never)));
          if (Array.isArray(design?.extra_fabrics)) {
            customization.setExtraFabrics(
              (design.extra_fabrics as { role: ExtraFabricRole; fabric?: string | { _id?: string } | null; color?: string | null }[])
                .filter((x) => x?.role === 'contrast' || x?.role === 'lining' || x?.role === 'bottom')
                .map((x) => ({
                  role: x.role,
                  fabric: typeof x.fabric === 'string' ? x.fabric : (x.fabric?._id ?? null),
                  color: x.color ?? null,
                })),
            );
          }
        }

        // Load reference images
        if (design?.reference_images?.length > 0) {
          customization.setReferenceImages(design.reference_images);
        }

        // Restore selections from description JSON
        if (design?.description) {
          try {
            const parsed = JSON.parse(design.description);
            const sel = parsed?.selections;

            if (sel) {
              if (sel.neckline) customization.setSelectedNeckline(sel.neckline);
              if (sel.sleeve) customization.setSelectedSleeve(sel.sleeve);
              if (sel.silhouette) customization.setSelectedSilhouette(sel.silhouette);
              if (sel.collar) customization.setSelectedCollar(sel.collar);
              if (typeof sel.skirt === 'string') customization.setSelectedSkirt(sel.skirt);
              if (typeof sel.trouser === 'string') customization.setSelectedTrouser(sel.trouser);
              if (typeof sel.full_body === 'string') customization.setSelectedFullBody(sel.full_body);
              if (sel.no_trousers === true) customization.setWithTrousers(false);
              if (sel.fabric) customization.setSelectedFabric(sel.fabric);
              // Older designs saved a default colour beside the fabric; the fabric wins.
              if (sel.color && !sel.fabric) customization.setSelectedColor(sel.color);
              if (choiceId(sel.fit)) customization.setSelectedFit(choiceId(sel.fit));
              if (choiceId(sel.length)) customization.setSelectedLength(choiceId(sel.length));
              // Embellishments are saved enriched ({id, name, emoji}[]) —
              // restore the raw ids the panel selects on.
              if (Array.isArray(sel.accessories)) {
                customization.setSelectedAccessories(
                  sel.accessories
                    .map((a: { id?: string } | string) =>
                      typeof a === 'string' ? a : a?.id,
                    )
                    .filter((x: unknown): x is string => typeof x === 'string'),
                );
              }
              if (sel.measurement_set) customization.setMeasurementSetName(sel.measurement_set);
              console.log('[Studio] Restored selections:', sel);
            }

            // Restore user prompt
            if (sel?.userPrompt) {
              customization.setUserPrompt(sel.userPrompt);
            } else if (parsed?.notes) {
              customization.setUserPrompt(parsed.notes);
            }
          } catch {
            // Not JSON — treat as plain text prompt
            customization.setUserPrompt(design.description);
          }
        }

        setDesignLoaded(true);
      } catch (err) {
        console.error('[Studio] Failed to load design:', err);
        setDesignLoaded(true); // Don't retry on error
      }
    };

    loadDesign();
  }, [loadId, designLoaded, customization]);

  // ─── Header actions: Save / Duplicate / Share / Delete ───────
  const { createDesign, cancelDesign } = useBespokeDesigns();
  const [duplicating, setDuplicating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  // Phones: the bottom sheet is at its lowest, so the versions bar hides.
  const [sheetLowest, setSheetLowest] = useState(false);
  // The saved design this studio session points at. Starts as the URL param;
  // set after the first Save so subsequent saves update instead of duplicating.
  // ─── Seed from a platform template (?template=<id>) ─────────
  // Templates preload the canvas and selections; the customer then tweaks
  // and saves a design of their OWN — the template itself is never mutated.
  const templateId = searchParams.get('template');
  const [templateLoaded, setTemplateLoaded] = useState(false);
  useEffect(() => {
    if (!templateId || loadId || templateLoaded) return;
    let cancelled = false;
    (async () => {
      try {
        const t = await fetchTemplateUse(templateId);
        if (cancelled || !t) return;
        if (Array.isArray(t.design_images) && t.design_images.length > 0) {
          customization.setGeneratedImages([...t.design_images].reverse());
          customization.setActiveImageIndex(t.design_images.length - 1);
        }
        if (Array.isArray(t.reference_images) && t.reference_images.length > 0) {
          customization.setReferenceImages(t.reference_images.slice(0, 3));
        }
        // The backs the stylist drew, so the customer can turn it round too.
        if (Array.isArray(t.back_views) && t.back_views.length > 0) {
          const views: Record<string, string> = {};
          for (const v of t.back_views) if (v?.front && v?.back) views[v.front] = v.back;
          customization.setBackViews(views);
        }
        if (t.description) {
          try {
            const parsed = JSON.parse(t.description);
            const sel = parsed?.selections;
            if (sel) {
              if (sel.neckline) customization.setSelectedNeckline(sel.neckline);
              if (sel.sleeve) customization.setSelectedSleeve(sel.sleeve);
              if (sel.silhouette) customization.setSelectedSilhouette(sel.silhouette);
              if (sel.collar) customization.setSelectedCollar(sel.collar);
              if (sel.color) customization.setSelectedColor(sel.color);
              if (choiceId(sel.fit)) customization.setSelectedFit(choiceId(sel.fit));
              if (choiceId(sel.length)) customization.setSelectedLength(choiceId(sel.length));
              // An agbada or kaftan template made without trousers.
              if (sel.no_trousers === true) customization.setWithTrousers(false);
              if (Array.isArray(sel.accessories)) {
                customization.setSelectedAccessories(
                  sel.accessories
                    .map((a: { id?: string } | string) =>
                      typeof a === 'string' ? a : a?.id,
                    )
                    .filter((x: unknown): x is string => typeof x === 'string'),
                );
              }
            }
            if (parsed?.userPrompt) customization.setUserPrompt(parsed.userPrompt);
          } catch {
            /* description not JSON — images alone still seed the studio */
          }
        }
      } catch (err) {
        console.warn('[Studio] Template load failed:', err);
      } finally {
        if (!cancelled) setTemplateLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [templateId, loadId, templateLoaded]);

  const [savedId, setSavedId] = useState<string | null>(designId ?? resumeId);

  // ─── Unsaved-design guard ───────────────────────────────────
  // What leaving would lose: the versions, which one is the cover, and the
  // back views. The baseline is what was on the canvas once the studio
  // finished opening (blank, a saved design, or a template), then each save.
  const designSig = JSON.stringify([customization.imagesForSave, customization.backViewsForSave]);
  const designSigRef = useRef(designSig);
  useEffect(() => {
    designSigRef.current = designSig;
  });
  const studioReady = loadId ? designLoaded : templateId ? templateLoaded : true;
  const [savedSig, setSavedSig] = useState<string | null>(null);
  if (studioReady && savedSig === null) setSavedSig(designSig);
  const isDirty =
    studioReady &&
    savedSig !== null &&
    designSig !== savedSig &&
    customization.generatedImages.length > 0;
  // Where the shopper was heading when we asked; run after Save or Discard.
  const pendingLeaveRef = useRef<(() => void) | null>(null);
  const [showLeaveDialog, setShowLeaveDialog] = useState(false);
  const allowLeaveRef = useRef<() => void>(() => {});

  const buildPayload = useCallback(
    (name: string): CreateDesignPayload => {
      // Studio fabrics are REAL fabric products (fabric library / applied
      // "use my fabric") — persist the id so the design, and later the order,
      // carry the actual fabric for the tailor. Static placeholder ids are
      // filtered out by the Mongo-id shape check.
      const fabricId =
        customization.selectedFabric &&
        /^[0-9a-f]{24}$/i.test(customization.selectedFabric)
          ? customization.selectedFabric
          : undefined;
      return {
        name,
        category: customization.designCategory,
        gender: customization.designGender === 'male' ? 'men' : 'women',
        fabric_id: fabricId,
        extra_fabrics: extraFabricsPayload(customization.extraFabricsForSave),
        design_images: [...customization.imagesForSave].reverse(),
        back_views: customization.backViewsForSave,
        reference_images: customization.referenceImages.length
          ? customization.referenceImages
          : undefined,
        description: JSON.stringify({
          notes: '',
          selections: enrichSelections(customization.selectionsForSave),
        }),
      };
    },
    [customization],
  );

  // Save opens the SAME name/notes modal as the desktop "Save Design" button
  // — one save flow everywhere. The modal reports the saved id back so later
  // saves update rather than duplicate. NOTE: deliberately no URL stamping —
  // the studio remounts on any search-param change (see KeyedStudioContent),
  // so rewriting the URL here would blow the studio away mid-save.
  const handleDesignSaved = useCallback(
    (id: string) => {
      setSavedId((prev) => prev ?? id);
      setSavedSig(designSigRef.current);
      // Saved from the leave prompt: go where they were heading once the
      // "saved" note has shown.
      const go = pendingLeaveRef.current;
      pendingLeaveRef.current = null;
      if (go) setTimeout(go, 900);
      // Survive a hard refresh: this tab's studio URL now resumes the design.
      try {
        sessionStorage.setItem(resumeKey, id);
      } catch {
        /* private mode — refresh just starts blank, as before */
      }
    },
    [resumeKey],
  );

  const handleShare = useCallback(async () => {
    const img = customization.currentImage || customization.generatedImages[0];
    if (!img) {
      toast.error('Generate a design first. There is nothing to share yet.');
      return;
    }
    const name = (customization.designName || designName || 'My Qlozet design').trim();

    // A branded picture first: the design with the Qlozet band. Phones share
    // it as a file; elsewhere it downloads. If it can't be drawn, share the
    // image link as before.
    const card = await makeShareCard(img, name);
    if (card) {
      const fileName = `${name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'qlozet-design'}.png`;
      const file = new File([card], fileName, { type: 'image/png' });
      try {
        if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: name, text: `${name}, designed on Qlozet` });
          return;
        }
      } catch (e: unknown) {
        if ((e as { name?: string })?.name === 'AbortError') return; // closed the share sheet
      }
      const href = URL.createObjectURL(card);
      const a = document.createElement('a');
      a.href = href;
      a.download = fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(href), 2000);
      toast.success('Picture saved', { description: 'Post it or send it to anyone.' });
      return;
    }

    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({
          title: name,
          text: `${name}, designed in Qlozet Bespoke Studio`,
          url: img,
        });
        return;
      }
      await navigator.clipboard.writeText(img);
      toast.success('Image link copied', { description: 'Paste it anywhere to share.' });
    } catch (e: any) {
      if (e?.name === 'AbortError') return; // user closed the share sheet
      try {
        await navigator.clipboard.writeText(img);
        toast.success('Image link copied', { description: 'Paste it anywhere to share.' });
      } catch {
        toast.error('Could not share the design.');
      }
    }
  }, [customization, designName]);

  const handleDelete = useCallback(async () => {
    if (!savedId || deleting) return;
    const sure = await confirm({
      title: 'Delete this design?',
      message: 'Any open quote requests will be declined. This can’t be undone.',
      confirmLabel: 'Delete design',
      cancelLabel: 'Keep it',
      danger: true,
    });
    if (!sure) return;
    setDeleting(true);
    const ok = await cancelDesign(savedId);
    if (ok) {
      try {
        sessionStorage.removeItem(resumeKey); // a refresh must not resume it
      } catch {
        /* ignore */
      }
      toast.success('Design deleted');
      allowLeaveRef.current();
      setTimeout(() => {
        window.location.href = '/bespoke';
      }, 600);
    } else {
      toast.error('Could not delete. Designs already in production can’t be removed.');
      setDeleting(false);
    }
  }, [savedId, deleting, cancelDesign]);

  const handleDuplicate = useCallback(async () => {
    if (duplicating || customization.generatedImages.length === 0) return;
    setDuplicating(true);
    try {
      const baseName = (customization.designName || designName || 'My design').trim();
      const created = await createDesign(buildPayload(`${baseName} (Copy)`));
      if (created?._id) {
        toast.success('Design duplicated', {
          description: `“${baseName} (Copy)” is in My Designs. Opening it…`,
        });
        // Brief pause so the toast lands before the hard navigation (which the
        // studio needs to re-initialise cleanly on the copy). The copy holds
        // everything on the canvas, so leaving is not asked about.
        allowLeaveRef.current();
        setTimeout(() => {
          window.location.href = `/bespoke/studio?designId=${created._id}&name=${encodeURIComponent(`${baseName} (Copy)`)}`;
        }, 900);
        return;
      }
      toast.error('Could not duplicate the design. Please try again.');
      setDuplicating(false);
    } catch {
      toast.error('Could not duplicate the design. Please try again.');
      setDuplicating(false);
    }
  }, [duplicating, customization, createDesign, designName, buildPayload]);

  // ─── Reference Upload Overlay ────────────────────────────────
  // A photo picked on the start screen arrives already uploaded as ?ref=.
  const refParam = searchParams.get('ref');
  const [showRefOverlay, setShowRefOverlay] = useState(method === 'reference' || !!refParam);

  // CustomerShell mounts the page TWICE (mobile + desktop layout branches,
  // each display:none'd by breakpoint). The overlay portals to <body>, which
  // escapes that hiding — so only the instance whose branch is actually
  // visible may render it, or two identical modals stack up.
  const studioRootRef = useRef<HTMLDivElement | null>(null);
  const [inVisibleLayout, setInVisibleLayout] = useState(false);
  useEffect(() => {
    const check = () =>
      setInVisibleLayout(!!studioRootRef.current && studioRootRef.current.offsetParent !== null);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  // Only the visible studio guards leaving (the hidden twin never changes).
  const { allowLeave } = useLeaveGuard(inVisibleLayout && !!user, isDirty, (go) => {
    pendingLeaveRef.current = go;
    setShowLeaveDialog(true);
  });
  useEffect(() => {
    allowLeaveRef.current = allowLeave;
  });
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeStatus, setAnalyzeStatus] = useState<string | null>(null);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [detectedStyles, setDetectedStyles] = useState<string[]>([]);
  const refFileInput = useRef<HTMLInputElement | null>(null);

  // Upload a single file to Cloudinary via backend
  const uploadToCloudinary = useCallback(async (file: File): Promise<string | null> => {
    const formData = new FormData();
    formData.append('files', file);
    const res = await api.post('/uploads/outfits', formData, {
      headers: { 'Content-Type': undefined as unknown as string },
    });
    const results = res.data?.data || res.data;
    return results?.[0]?.imageUrl || results?.[0]?.image_url || null;
  }, []);

  // Read a photo's styles and apply them: auto-selects the matched styles and
  // fills the notes. Used by the in-studio upload and by ?ref=.
  const analyzeReference = useCallback(async (url: string, addAsReference = false) => {
    if (addAsReference && !customization.referenceImages.includes(url)) {
      customization.setReferenceImages([...customization.referenceImages, url].slice(0, 3));
    }
    setIsAnalyzing(true);
    setAnalyzeError(null);
    setAnalyzeStatus('Reading the styles in your photo…');
    try {
      const result = await analyzeOnce(url);
      const matched = result?.matched_styles || {};
      const detected: string[] = [];
      // The backend keys matches by style category (matchMetadataToStyles):
      // whole-garment styles come as full_body, plus skirt and trouser.
      // 'silhouette' is the older key. Bodice, hemline and back have no
      // studio slot yet.
      const apply: [string, (id: string | null) => void][] = [
        ['full_body', customization.setSelectedFullBody],
        ['silhouette', customization.setSelectedSilhouette],
        ['neckline', customization.setSelectedNeckline],
        ['sleeve', customization.setSelectedSleeve],
        ['collar', customization.setSelectedCollar],
        ['skirt', customization.setSelectedSkirt],
        ['trouser', customization.setSelectedTrouser],
      ];
      const twoPiece = customization.clothingType === 'two_piece';
      for (const [key, set] of apply) {
        const m = matched[key];
        if (!m?.style_name) continue;
        // A set's bottom is a skirt or trousers, not both (as when tapped).
        if (key === 'trouser' && twoPiece && matched.skirt?.style_name) continue;
        set(m.style_id || m.style_name);
        detected.push(m.style_name);
      }
      const styleNames = [...detected];
      if (result?.suggested_prompt) customization.setUserPrompt(result.suggested_prompt);
      // The fabrics in the photo: shown as "From your photo" in Fabric.
      const fromPhoto = photoFabricsFrom(result);
      if (fromPhoto) {
        customization.setPhotoFabrics(fromPhoto);
        const main = fromPhoto.fabrics.find((f) => f.role === 'main');
        if (main?.description) detected.push(main.description);
      }
      setDetectedStyles(detected);
      setAnalyzeStatus(null);
      // Open where the result can be checked: Style with a "From your photo"
      // card when styles were picked, else Photo & Notes with the description.
      customization.setPhotoFound(styleNames);
      if (styleNames.length > 0) {
        customization.setExpandedSection('styles');
      } else {
        customization.setExpandedSection('reference');
        toast.info(
          result?.suggested_prompt
            ? "We couldn't match styles in your photo. Its description is under Photo & Notes."
            : "We couldn't match styles in your photo. Pick them yourself, or describe what you want.",
        );
      }
      // Show what was found briefly, then get out of the way.
      setTimeout(() => setShowRefOverlay(false), detected.length > 0 ? 2500 : 0);
    } catch (err: any) {
      console.error('[Studio] Reference analysis error:', err);
      setAnalyzeError(
        err?.response?.data?.message ||
          "We couldn't read the styles in that photo. It's kept under Photo & Notes, so you can pick styles yourself.",
      );
    } finally {
      setIsAnalyzing(false);
    }
  }, [customization]);

  // Photos from the picker, a drop or a paste: add them as references (3 at
  // most) and read the first, showing progress in the reference overlay.
  const addReferencePhotos = useCallback(async (files: File[]) => {
    const photos = imageFilesFrom(files);
    if (photos.length === 0) {
      toast.error('Only photos can be added.');
      return;
    }
    if (isAnalyzing) {
      toast.info('Still reading your last photo. Add the next one when it is done.');
      return;
    }
    const { take, skipped } = planReferenceAdds(photos, customization.referenceImages.length);
    if (take.length === 0) {
      toast.error(`A design holds up to ${MAX_REFERENCES} photos. Remove one under Photo & Notes first.`);
      return;
    }

    setShowRefOverlay(true);
    setDetectedStyles([]);
    setIsAnalyzing(true);
    setAnalyzeStatus(take.length > 1 ? `Uploading ${take.length} photos…` : 'Uploading your photo…');
    setAnalyzeError(null);
    const urls: string[] = [];
    for (const file of take) {
      try {
        const url = await uploadToCloudinary(file);
        if (url) urls.push(url);
      } catch {
        // counted below
      }
    }
    if (urls.length === 0) {
      setIsAnalyzing(false);
      setAnalyzeError("We couldn't upload that photo. Check your connection and try again.");
      return;
    }
    // Keep the photos as design references however the reading goes — they
    // must show up in Photo & Notes and travel with the design.
    const next = [...customization.referenceImages];
    for (const url of urls) if (!next.includes(url)) next.push(url);
    customization.setReferenceImages(next.slice(0, MAX_REFERENCES));
    if (skipped > 0) {
      toast.info(`${skipped} photo${skipped > 1 ? 's' : ''} not added: a design holds up to ${MAX_REFERENCES}.`);
    }
    // Only the first is read, so one drop never charges more than once.
    await analyzeReference(urls[0]);
  }, [customization, uploadToCloudinary, analyzeReference, isAnalyzing]);

  const handleReferenceUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;
    await addReferencePhotos(files.slice(0, 1));
  }, [addReferencePhotos]);

  // An image dragged from another site arrives as its address. Fetch it; most
  // sites allow that, some don't, and then the customer saves it first.
  const addPhotoFromUrl = useCallback(async (url: string) => {
    try {
      const res = await fetch(url);
      const blob = await res.blob();
      if (!res.ok || !blob.type.startsWith('image/')) throw new Error('not an image');
      const ext = blob.type.split('/')[1]?.split('+')[0] || 'jpg';
      await addReferencePhotos([new File([blob], `photo.${ext}`, { type: blob.type })]);
    } catch {
      setShowRefOverlay(true);
      setAnalyzeError("We couldn't take that image straight from the other site. Save it to your device first, then drop it here.");
    }
  }, [addReferencePhotos]);

  // ─── Drop or paste a photo anywhere on the studio ─────────────
  // Without this, a dropped file makes the browser open it, leaving the
  // studio and any unsaved design. Only the visible studio listens (the page
  // is mounted twice, once per layout).
  const [photoDragOver, setPhotoDragOver] = useState(false);
  const addPhotosRef = useRef(addReferencePhotos);
  const addUrlRef = useRef(addPhotoFromUrl);
  useEffect(() => {
    addPhotosRef.current = addReferencePhotos;
    addUrlRef.current = addPhotoFromUrl;
  });
  // Photo & Notes' "choose one" goes through the same path.
  const { setPhotoUploadHandler } = customization;
  useEffect(() => {
    setPhotoUploadHandler((files) => void addPhotosRef.current(files));
    return () => setPhotoUploadHandler(null);
  }, [setPhotoUploadHandler]);
  useEffect(() => {
    if (!inVisibleLayout) return;
    let depth = 0;
    // Images and links on the page itself are draggable; those aren't photos
    // being brought in.
    let fromPage = false;
    const onStart = () => { fromPage = true; };
    const onEnd = () => { fromPage = false; };
    const wanted = (e: DragEvent) => !fromPage && isPhotoDrag(e.dataTransfer?.types);
    const onEnter = (e: DragEvent) => {
      if (!wanted(e)) return;
      e.preventDefault();
      depth += 1;
      setPhotoDragOver(true);
    };
    const onOver = (e: DragEvent) => {
      if (!wanted(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const onLeave = (e: DragEvent) => {
      if (!wanted(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setPhotoDragOver(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!wanted(e)) return;
      e.preventDefault();
      depth = 0;
      setPhotoDragOver(false);
      const dt = e.dataTransfer;
      if (!dt) return;
      const files = imageFilesFrom(dt.files);
      if (files.length > 0) {
        void addPhotosRef.current(files);
        return;
      }
      if (dt.files.length > 0) {
        toast.error('Only photos can be added.');
        return;
      }
      const url = droppedImageUrl((type) => dt.getData(type));
      if (url) void addUrlRef.current(url);
      else toast.error('Only photos can be added.');
    };
    // A copied image or a screenshot, pasted with Ctrl+V / Cmd+V. Text pastes
    // are left alone.
    const onPaste = (e: ClipboardEvent) => {
      const files = imageFilesFrom(e.clipboardData?.files);
      if (files.length === 0) return;
      e.preventDefault();
      void addPhotosRef.current(files);
    };
    window.addEventListener('dragstart', onStart);
    window.addEventListener('dragend', onEnd);
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragover', onOver);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('drop', onDrop);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('dragstart', onStart);
      window.removeEventListener('dragend', onEnd);
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('paste', onPaste);
      setPhotoDragOver(false);
    };
  }, [inVisibleLayout]);

  // Photo from the start screen: add it and read it as the studio opens.
  useEffect(() => {
    if (!refParam) return;
    // Next tick, so the studio has painted before the reading starts.
    const t = setTimeout(() => void analyzeReference(refParam, true), 0);
    return () => clearTimeout(t);
    // Once per studio (the studio remounts whenever its URL changes).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refParam]);

  return (
    <div
      ref={studioRootRef}
      className="relative w-full h-full overflow-hidden flex flex-col lg:flex-row"
      style={{
        backgroundColor: 'var(--bg-surface)',
        backgroundImage: 'radial-gradient(var(--border-glass) 1.5px, transparent 1.5px)',
        backgroundSize: '24px 24px',
        minHeight: 'calc(100vh - 130px)',
      }}
    >
      {/* Floating Headers (Desktop + Mobile) */}
      <StudioHeader
        designName={designName}
        tokenBalance={customization.tokenBalance}
        hasImages={customization.generatedImages.length > 0}
        onSave={() => customization.setShowSaveModal(true)}
        onDuplicate={handleDuplicate}
        duplicating={duplicating}
        onShare={handleShare}
        onDelete={handleDelete}
        deleting={deleting}
        canDelete={!!savedId}
      />

      {/* Canvas Area */}
      <StudioCanvas
        currentImage={customization.currentImage}
        isGenerating={customization.isGenerating}
        referenceImages={customization.referenceImages}
        isLoading={!!loadId && !designLoaded}
        versions={customization.generatedImages}
        activeIndex={customization.activeImageIndex}
        onSelectVersion={customization.setActiveImageIndex}
        onDeleteVersion={customization.removeVersion}
        isRefining={customization.isRefining}
        summary={customization.selectionSummary}
        displayImage={customization.displayImage}
        hasBack={!!(customization.currentImage && customization.backViews[customization.currentImage])}
        showingBack={customization.showingBack}
        onShowBack={customization.setShowingBack}
        onMakeBack={user ? () => void customization.makeBackView() : undefined}
        isMakingBack={customization.isMakingBack}
        backCost={customization.editTokenCost}
        hideMobileBar={sheetLowest}
      />

      {/* Desktop Floating Toolbar */}
      <div style={!user ? { opacity: 0.4, pointerEvents: 'none', userSelect: 'none' } : undefined}>
        <FloatingToolbar customization={customization} />
      </div>

      {/* Mobile Bottom Sheet */}
      <div style={!user ? { opacity: 0.4, pointerEvents: 'none', userSelect: 'none' } : undefined}>
        <MobileBottomSheet customization={customization} designId={savedId} onDesignSaved={handleDesignSaved} onLowestChange={setSheetLowest} />
      </div>

      {/* Desktop Config Panel & CTAs */}
      <div style={!user ? { opacity: 0.4, pointerEvents: 'none', userSelect: 'none' } : undefined}>
        <DesktopConfigPanel customization={customization} designId={savedId} onDesignSaved={handleDesignSaved} />
      </div>

      {/* Save modal — page level so it opens on BOTH desktop and mobile. It
          used to render inside the lg-hidden desktop panel, which made every
          mobile Save entry point a dead end. */}
      <SaveDesignModal
        isOpen={customization.showSaveModal}
        onClose={() => {
          customization.setShowSaveModal(false);
          pendingLeaveRef.current = null; // closed without saving: stay
        }}
        designName={customization.designName}
        category={customization.designCategory}
        gender={customization.designGender === 'male' ? 'men' : 'women'}
        designImages={customization.imagesForSave}
        backViews={customization.backViewsForSave}
        referenceImages={customization.referenceImages}
        selections={customization.selectionsForSave}
        designId={savedId}
        onSaved={handleDesignSaved}
      />

      <UnsavedDesignDialog
        isOpen={showLeaveDialog && inVisibleLayout}
        image={customization.currentImage}
        isSavedBefore={!!savedId}
        onSave={() => {
          setShowLeaveDialog(false);
          customization.setShowSaveModal(true);
        }}
        onDiscard={() => {
          setShowLeaveDialog(false);
          const go = pendingLeaveRef.current;
          pendingLeaveRef.current = null;
          go?.();
        }}
        onKeepEditing={() => {
          setShowLeaveDialog(false);
          pendingLeaveRef.current = null;
        }}
      />

      {/* ─── Sign In CTA for Guest Users ─── */}
      {!user && (
        <div
          className="fixed z-[100] flex flex-col sm:flex-row items-center justify-between shadow-xl animate-fade-in text-center sm:text-left"
          style={{
            bottom: '24px',
            left: '50%',
            transform: 'translateX(-50%)',
            width: 'calc(100% - 32px)',
            maxWidth: '520px',
            background: 'rgba(44, 24, 16, 0.96)',
            backdropFilter: 'blur(12px)',
            borderRadius: '20px',
            padding: '16px 24px',
            border: '1px solid rgba(255, 255, 255, 0.12)',
            fontFamily: 'Outfit, sans-serif',
            gap: '16px',
            pointerEvents: 'auto',
          }}
        >
          <div className="flex flex-col" style={{ gap: '4px' }}>
            <p style={{ fontSize: '13px', fontWeight: 800, color: '#FFF', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Preview Mode
            </p>
            <p style={{ fontSize: '11px', color: 'rgba(255, 255, 255, 0.75)', lineHeight: 1.4 }}>
              You are viewing a design template. Sign in first to customize details, choose fabrics, and generate or save designs.
            </p>
          </div>
          <Link
            href="/auth/login"
            className="flex-shrink-0 transition-all hover:opacity-90 active:scale-[0.98] w-full sm:w-auto text-center"
            style={{
              padding: '12px 24px',
              borderRadius: '10px',
              background: '#FFFFFF',
              color: '#2C1810',
              fontSize: '12px',
              fontWeight: 800,
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
              textDecoration: 'none',
              display: 'inline-block',
            }}
          >
            Sign In
          </Link>
        </div>
      )}

      {/* ─── Photo being dragged over the studio ─── */}
      {/* pointer-events:none so it never steals the drag events it reports. */}
      {photoDragOver && inVisibleLayout && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center pointer-events-none"
          style={{ background: 'rgba(0,0,0,0.45)', backdropFilter: 'blur(3px)', padding: '24px' }}
        >
          <div
            className="flex flex-col items-center text-center"
            style={{
              maxWidth: '420px', width: '100%', padding: '40px 28px', borderRadius: '24px',
              border: '2px dashed var(--brand-fill)', background: 'var(--bg-base)', gap: '10px',
            }}
          >
            <Camera size={36} color="var(--brand-brown)" />
            <p style={{ fontSize: '18px', fontWeight: 800, color: 'var(--text-primary)' }}>
              {customization.referenceImages.length >= MAX_REFERENCES
                ? 'This design already has 3 photos'
                : 'Drop your photo to read its styles'}
            </p>
            <p style={{ fontSize: '13px', color: 'var(--text-muted)', lineHeight: 1.5 }}>
              {customization.referenceImages.length >= MAX_REFERENCES
                ? 'Remove one under Photo & Notes, then drop this one.'
                : customization.analyzeCost > 0
                  ? `Reading it uses ${customization.analyzeCost} tokens.`
                  : 'Reading it is free.'}
            </p>
          </div>
        </div>,
        document.body,
      )}

      {/* ─── Reference Upload Overlay ─── */}
      {/* Portaled to <body>: rendered in-page it sat under the mobile header
          and the z-50 bottom sheet. z-[100] matches the hub's NewDesignModal. */}
      {showRefOverlay && inVisibleLayout && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center"
          style={{ background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(6px)' }}
        >
          <div
            className="relative w-full animate-fade-in"
            style={{ maxWidth: '440px', margin: '20px', borderRadius: '24px', background: 'var(--bg-base)', boxShadow: '0 24px 80px rgba(0,0,0,0.2)', overflow: 'hidden' }}
          >
            {/* Close */}
            <button
              onClick={() => setShowRefOverlay(false)}
              className="absolute top-4 right-4 z-10 flex items-center justify-center transition-all hover:bg-[var(--bg-surface-elevated)] active:scale-90"
              style={{ width: '32px', height: '32px', borderRadius: '50%', border: '1px solid var(--border-glass)', background: 'var(--bg-surface-elevated)', cursor: 'pointer' }}
            >
              <X size={14} color="var(--text-secondary)" />
            </button>

            <div style={{ padding: '32px 28px' }}>
              {/* Detected styles success */}
              {detectedStyles.length > 0 && !isAnalyzing ? (
                <div className="flex flex-col items-center" style={{ gap: '16px', padding: '20px 0' }}>
                  <Sparkles size={40} color="#D4AF37" />
                  <h3 style={{ fontSize: '18px', fontWeight: 900, color: 'var(--text-primary)', textAlign: 'center' }}>
                    Styles Detected!
                  </h3>
                  <div className="flex flex-wrap justify-center" style={{ gap: '8px' }}>
                    {detectedStyles.map((s, i) => (
                      <span key={i} style={{
                        padding: '6px 14px', borderRadius: '100px',
                        background: 'rgba(44,24,16,0.06)', fontSize: '11px',
                        fontWeight: 700, color: 'var(--brand-brown)',
                      }}>
                        ✓ {s}
                      </span>
                    ))}
                  </div>
                  <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Auto-applied to your design</p>
                </div>
              ) : (
                <div className="flex flex-col" style={{ gap: '20px' }}>
                  <div>
                    <h3 style={{ fontSize: '20px', fontWeight: 900, color: 'var(--text-primary)', textTransform: 'uppercase', lineHeight: 1.2 }}>
                      Upload Your<br />Reference
                    </h3>
                    <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginTop: '8px', lineHeight: 1.6 }}>
                      Our AI will analyze your photo and auto-select matching styles
                    </p>
                  </div>

                  {/* Upload zone */}
                  <div
                    onClick={!isAnalyzing ? () => refFileInput.current?.click() : undefined}
                    className={`flex flex-col items-center justify-center transition-all ${
                      isAnalyzing ? 'opacity-60 cursor-not-allowed' : 'hover:border-[var(--brand-fill)] cursor-pointer'
                    }`}
                    style={{
                      padding: '40px 20px', borderRadius: '16px',
                      border: '2px dashed var(--border-glass)', background: 'var(--bg-surface-elevated)',
                    }}
                  >
                    {isAnalyzing ? (
                      <>
                        <Loader2 size={32} color="var(--brand-brown)" className="animate-spin" style={{ marginBottom: '12px' }} />
                        <p style={{ fontSize: '13px', fontWeight: 600, color: 'var(--brand-brown)', textAlign: 'center' }}>
                          {analyzeStatus || 'Analyzing...'}
                        </p>
                      </>
                    ) : (
                      <>
                        <Camera size={32} color="var(--text-muted)" style={{ marginBottom: '12px' }} />
                        <p style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-secondary)', textAlign: 'center' }}>
                          Drop your reference photo here or{' '}
                          <span style={{ color: 'var(--brand-brown)', textDecoration: 'underline' }}>browse</span>
                        </p>
                        <p style={{ fontSize: '10px', color: 'var(--text-muted)', marginTop: '6px' }}>
                          PNG, JPG up to 10MB
                        </p>
                      </>
                    )}
                  </div>

                  <input
                    ref={refFileInput}
                    type="file"
                    accept="image/*"
                    onChange={handleReferenceUpload}
                    style={{ display: 'none' }}
                  />

                  {/* Error */}
                  {analyzeError && (
                    <p style={{ fontSize: '11px', color: '#DC2626', padding: '0 4px' }}>
                      ⚠ {analyzeError}
                    </p>
                  )}

                  {/* Skip */}
                  <button
                    onClick={() => setShowRefOverlay(false)}
                    className="w-full transition-all hover:opacity-70"
                    style={{
                      padding: '12px', borderRadius: '14px', background: 'none',
                      color: 'var(--text-muted)', fontSize: '12px', fontWeight: 600,
                      border: '1px solid var(--border-glass)', cursor: 'pointer',
                    }}
                  >
                    Skip and design from scratch
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
      {confirmDialog}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
//  PAGE EXPORT
// ═══════════════════════════════════════════════════════════════

// Next's App Router does NOT remount a page when only its search params
// change — so "new design" navigations reused the previous design's studio
// state (images, selections, saved id) wholesale. Keying by the full query
// string forces a clean remount whenever the studio's identity changes.
function KeyedStudioContent() {
  const searchParams = useSearchParams();
  return <StudioContent key={searchParams.toString()} />;
}

export default function BespokeStudioPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[50vh] flex items-center justify-center">
          <span className="w-8 h-8 rounded-full border-2 border-[var(--border-glass)] border-t-[var(--brand-fill)] animate-spin" />
        </div>
      }
    >
      <KeyedStudioContent />
    </Suspense>
  );
}

