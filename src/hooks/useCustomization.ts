'use client';

import { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { collarAllowed, lengthsThatSuit, sleeveSuits } from '@/lib/style-clashes';
import { useApp } from '@/context/AppContext';
import { useUpload } from '@/hooks/useUpload';
import { useStyleLibrary } from '@/hooks/useStyleLibrary';
import { useFabricLibrary } from '@/hooks/useFabricLibrary';
import { api } from '@/lib/api';
import { pollJobStatus } from '@/lib/pollJobStatus';
import {
  GENERATION_COST,
  ACCESSORIES,
  FIT_OPTIONS,
  LENGTH_OPTIONS,
  garmentHasLength,
  type SectionId,
  type ClothingType,
  type DesignGender,
  type ExtraFabricRole,
  type PhotoFabrics,
  photoFabricsFrom,
  type StudioExtraFabric,
  FABRIC_COLOR_NAMES,
  type Garment,
  garmentOf,
  designCategoryFor,
  hasOptionalTrousers,
  pieceNames,
  fullBodyStylesFor,
} from '@/data/studio-options';
import type { DesignSelections } from '@/components/studio/SaveDesignModal';

// ═══════════════════════════════════════════════════════════════
//  useCustomization Hook
//  Shared state & handlers for bespoke studio and product customization.
// ═══════════════════════════════════════════════════════════════

export type CustomizationMode = 'studio' | 'product';

export interface UseCustomizationOptions {
  mode: CustomizationMode;
  defaultSection?: SectionId;
  initialDesignName?: string;
  initialClothingType?: ClothingType;
  initialGender?: DesignGender;
  /** The garment picked on the start screen ("Kaftan", "Skirts", "Pants"). */
  initialGarment?: string;
}

// A customer-supplied external fabric applied via "Use Fabric": its image drives
// image generation and it shows pre-selected in the fabric tool sheet.
export interface AppliedFabric {
  id?: string;
  image?: string;
  name?: string;
}

export interface EditGarmentPayload {
  base_image_url: string;
  fabric_image_url?: string;
  accessory_image_url?: string;
  addon_image_url?: string;
  garment_type?: string;
  base_color?: string;
  pattern?: string;
  fit?: string;
  style_notes?: string;
  metadata_json?: unknown;
  /** 'back' turns the base image round: the same garment from behind. */
  view?: 'front' | 'back';
}

export interface CustomizationState {
  // Design setup
  designName: string;
  setDesignName: (name: string) => void;
  designGender: DesignGender | null;
  setDesignGender: (gender: DesignGender) => void;
  clothingType: ClothingType | null;
  setClothingType: (type: ClothingType) => void;
  /** The garment picked on the start screen (Agbada, Dresses…), when known. */
  garment: Garment | null;
  /** The category the design saves as ("Agbada", not "Dresses"). */
  designCategory: string;
  /** Agbada and kaftan: whether the outfit includes trousers (on by default). */
  withTrousers: boolean;
  setWithTrousers: (on: boolean) => void;
  /**
   * The garment has a separate bottom piece: a set, a suit, or an agbada or
   * kaftan with its trousers. It can then have its own bottom fabric.
   */
  hasBottomPiece: boolean;
  /** What the two pieces are called ("agbada" + "trousers"), when it has a bottom. */
  pieces: { top: string; bottom: string } | null;
  /** Every choice, as a saved design or a quote request records it. */
  selectionsForSave: DesignSelections;

  // Selections
  selectedSilhouette: string | null;
  setSelectedSilhouette: (id: string | null) => void;
  selectedNeckline: string | null;
  setSelectedNeckline: (id: string | null) => void;
  selectedSleeve: string | null;
  setSelectedSleeve: (id: string | null) => void;
  selectedCollar: string | null;
  setSelectedCollar: (id: string | null) => void;
  selectedSkirt: string | null;
  setSelectedSkirt: (id: string | null) => void;
  selectedTrouser: string | null;
  setSelectedTrouser: (id: string | null) => void;
  selectedFullBody: string | null;
  setSelectedFullBody: (id: string | null) => void;
  selectedFabric: string | null;
  setSelectedFabric: (id: string | null) => void;
  // Customer-supplied external fabric ("Use Fabric") — image drives generation,
  // shown pre-selected in the fabric tool sheet, overrides the catalog fabric.
  appliedFabric: AppliedFabric | null;
  setAppliedFabric: (fabric: AppliedFabric | null) => void;
  // The garment's other fabrics (contrast, lining), one per role.
  extraFabrics: StudioExtraFabric[];
  /** Add the role, or change its fabric (null = the tailor chooses). */
  setExtraFabric: (role: ExtraFabricRole, fabricId: string | null) => void;
  /** Just a colour for this slot: the tailor sources the fabric. */
  setExtraFabricColor: (role: ExtraFabricRole, color: string | null) => void;
  removeExtraFabric: (role: ExtraFabricRole) => void;
  setExtraFabrics: (list: StudioExtraFabric[]) => void;
  /** As the design saves them: only real fabric ids, else "tailor chooses". */
  extraFabricsForSave: StudioExtraFabric[];
  /** Fabrics read from the reference photo, with the closest in-stock ones. */
  photoFabrics: PhotoFabrics | null;
  setPhotoFabrics: (p: PhotoFabrics | null) => void;
  selectedColor: string | null;
  setSelectedColor: (id: string | null) => void;
  selectedAccessories: string[];
  toggleAccessory: (id: string) => void;
  setSelectedAccessories: (ids: string[]) => void;
  selectedAddons: Record<string, string>;
  selectAddon: (addonName: string, variantName: string) => void;
  selectedFit: string | null;
  setSelectedFit: (id: string | null) => void;
  /** Where the hem falls (null = the tailor decides). Dresses and skirts. */
  selectedLength: string | null;
  setSelectedLength: (id: string | null) => void;
  /** Whether this garment offers a length choice. */
  lengthApplies: boolean;
  // Whose body the garment is for — the NAME of one of the customer's saved
  // measurement sets (picked in the Fit section; null = active set).
  measurementSetName: string | null;
  setMeasurementSetName: (name: string | null) => void;
  referenceImages: string[];  // Cloudinary URLs (or blob URLs as preview fallback)
  setReferenceImages: (images: string[]) => void;
  removeReference: (index: number) => void;
  handleFileUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  /**
   * Set by the studio page: photos picked under Photo & Notes go through the
   * page's one photo path (upload, read, pick styles), like a drop or paste.
   */
  setPhotoUploadHandler: (handler: ((files: File[]) => void) | null) => void;
  /** Style names the last photo reading picked; shown on Style until dismissed. */
  photoFound: string[];
  setPhotoFound: (names: string[]) => void;
  isUploading: boolean;
  uploadStatus: string | null;
  uploadError: string | null;
  userPrompt: string;
  setUserPrompt: (value: string) => void;
  suggestedPrompt: string | null;
  isAnalyzing: boolean;

  // Panel navigation
  expandedSection: string;
  setExpandedSection: (section: string) => void;
  toggleSection: (section: string) => void;

  // Generation (studio mode)
  generatedImages: string[];
  setGeneratedImages: (images: string[]) => void;
  activeImageIndex: number;
  setActiveImageIndex: (index: number) => void;
  isGenerating: boolean;
  handleGenerate: () => Promise<void>;
  // Product mode: generate a preview of the configured garment via the
  // edit-garment image API (distinct from studio's generate-outfit).
  generateProductPreview: (
    payload: EditGarmentPayload,
    onImage?: (url: string) => void,
  ) => Promise<void>;
  /** The front of the version on screen (what refines and saves work from). */
  currentImage: string | null;
  /** What the canvas shows: the back view when it's switched on, else the front. */
  displayImage: string | null;
  /** Back views by the front version they were made from. */
  backViews: Record<string, string>;
  setBackViews: (views: Record<string, string>) => void;
  showingBack: boolean;
  setShowingBack: (on: boolean) => void;
  /** Make (or remake) the back of the version on screen. */
  makeBackView: () => Promise<void>;
  isMakingBack: boolean;
  /** Delete a version (and its back view). It never reaches a tailor. */
  removeVersion: (index: number) => void;
  /** Back views of the versions being saved, for the design record. */
  backViewsForSave: { front: string; back: string }[];
  tokenBalance: number;
  editTokenCost: number; // real edit_garment_token_price from platform settings
  /** Real outfit_generation_token_price from platform settings (admin-set). */
  generationCost: number;
  /** analyze_reference_token_price: what reading a reference photo costs. */
  analyzeCost: number;
  /**
   * The versions to save or send to tailors, oldest first with the one on
   * screen LAST. Save and quote requests reverse this list, so the chosen
   * version becomes the design's cover (design_images[0]).
   */
  imagesForSave: string[];
  /** Change the version on screen in plain words ("make the sleeves longer"). */
  refineCurrent: (instruction: string) => Promise<void>;
  /** Run again whatever was last tried (Generate, a refine or a back view) —
   *  used after buying tokens, so a refine isn't replaced by a full Generate. */
  retryLast: () => void;
  /** True while a refine (not a fresh Generate) is running. */
  isRefining: boolean;
  /** Fill the style, fabric and fit choices at random for this garment. */
  surpriseMe: () => void;
  /** Plain names of what's picked (styles, fabric, fit), for the line above
   *  Generate, so nobody spends tokens on the wrong combination. */
  selectionSummary: string[];
  generationError: string | null;
  insufficientTokensInfo: { show: boolean; balance: number; cost: number };
  dismissInsufficientTokens: () => void;

  // Save modal
  showSaveModal: boolean;
  setShowSaveModal: (show: boolean) => void;

  // Mode
  mode: CustomizationMode;
}

// Marks "the last thing tried was a back view" for retryLast.
const BACK_VIEW = '\u0000back-view';

export function useCustomization({
  mode = 'studio',
  defaultSection = 'styles',
  initialDesignName = '',
  initialClothingType,
  initialGender,
  initialGarment,
}: UseCustomizationOptions): CustomizationState {
  const { user, deductTokens } = useApp();
  const { uploadOutfitImages, isUploading, uploadStatus, uploadError } = useUpload();
  const { all: styleLibrary } = useStyleLibrary();
  // Real fabrics vendors have for sale — the studio picks from these so
  // generation applies an actual, fetchable fabric.
  const { fabrics: fabricLibrary } = useFabricLibrary();

  // ── Design setup ────────────────────────────────────────────
  const [designName, setDesignName] = useState(initialDesignName);
  const [designGender, setDesignGender] = useState<DesignGender | null>(initialGender ?? null);
  const [clothingType, setClothingType] = useState<ClothingType | null>(initialClothingType ?? null);
  const garment = useMemo(() => garmentOf(initialGarment), [initialGarment]);
  const [withTrousers, setWithTrousersState] = useState(true);

  // ── Selections ──────────────────────────────────────────────
  const [selectedSilhouette, setSelectedSilhouette] = useState<string | null>(null);
  const [selectedNeckline, setSelectedNeckline] = useState<string | null>(null);
  const [selectedSleeve, setSelectedSleeve] = useState<string | null>(null);
  const [selectedCollar, setSelectedCollar] = useState<string | null>(null);
  const [selectedSkirt, setSelectedSkirt] = useState<string | null>(null);
  const [selectedTrouser, setSelectedTrouser] = useState<string | null>(null);
  const [selectedFullBody, setSelectedFullBody] = useState<string | null>(null);
  const [selectedFabric, setSelectedFabric] = useState<string | null>(null);
  const [appliedFabric, setAppliedFabricState] = useState<AppliedFabric | null>(null);
  const setAppliedFabric = useCallback((fabric: AppliedFabric | null) => {
    setAppliedFabricState(fabric);
    // Pre-select it in the fabric tool sheet so the choice is reflected in the UI.
    if (fabric?.id) setSelectedFabric(fabric.id);
  }, []);
  const [extraFabrics, setExtraFabrics] = useState<StudioExtraFabric[]>([]);
  const [photoFabrics, setPhotoFabrics] = useState<PhotoFabrics | null>(null);
  const setExtraFabric = useCallback((role: ExtraFabricRole, fabricId: string | null) => {
    setExtraFabrics((prev) => {
      const next = prev.filter((x) => x.role !== role);
      // Contrast before lining, whatever order they were added in.
      return [...next, { role, fabric: fabricId, color: null }].sort((a, b) => a.role.localeCompare(b.role));
    });
  }, []);
  // A slot is a fabric or a colour, never both.
  const setExtraFabricColor = useCallback((role: ExtraFabricRole, color: string | null) => {
    setExtraFabrics((prev) => {
      const next = prev.filter((x) => x.role !== role);
      return [...next, { role, fabric: null, color }].sort((a, b) => a.role.localeCompare(b.role));
    });
  }, []);
  const removeExtraFabric = useCallback((role: ExtraFabricRole) => {
    setExtraFabrics((prev) => prev.filter((x) => x.role !== role));
  }, []);
  const extraFabricsForSave = useMemo(
    () =>
      extraFabrics.map((x) => ({
        role: x.role,
        fabric: x.fabric && /^[0-9a-f]{24}$/i.test(x.fabric) ? x.fabric : null,
        color: x.fabric ? null : (x.color ?? null),
      })),
    [extraFabrics],
  );
  // Leaving the trousers off drops their style and their own fabric.
  const setWithTrousers = useCallback((on: boolean) => {
    setWithTrousersState(on);
    if (!on) {
      setSelectedTrouser(null);
      setExtraFabrics((prev) => prev.filter((x) => x.role !== 'bottom'));
    }
  }, []);
  const hasBottomPiece =
    clothingType === 'two_piece' || (hasOptionalTrousers(garment) && withTrousers);
  const pieces = hasBottomPiece ? pieceNames(garment, !!selectedSkirt) : null;
  const designCategory = designCategoryFor(garment, clothingType);
  const [selectedColor, setSelectedColor] = useState<string | null>(null);
  const [selectedAccessories, setSelectedAccessories] = useState<string[]>([]);
  const [selectedFit, setSelectedFit] = useState<string | null>('fit1');
  const [selectedLength, setSelectedLength] = useState<string | null>(null);
  const lengthApplies = garmentHasLength(garment);
  const selLengthOption = lengthApplies
    ? LENGTH_OPTIONS.find((l) => l.id === selectedLength)
    : undefined;
  const [measurementSetName, setMeasurementSetName] = useState<string | null>(null);
  const [referenceImages, setReferenceImages] = useState<string[]>([]);
  const [selectedAddons, setSelectedAddons] = useState<Record<string, string>>({});
  const [userPrompt, setUserPrompt] = useState('');
  const [suggestedPrompt, setSuggestedPrompt] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  // ── Panel navigation ────────────────────────────────────────
  const [expandedSection, setExpandedSection] = useState<string>(defaultSection);

  // ── Generation (studio only) ────────────────────────────────
  const [generatedImages, setGeneratedImages] = useState<string[]>([]);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [insufficientTokensInfo, setInsufficientTokensInfo] = useState<{ show: boolean; balance: number; cost: number }>({ show: false, balance: 0, cost: 0 });
  const [showSaveModal, setShowSaveModal] = useState(false);
  // The last refine asked for, so buying tokens mid-refine retries the refine.
  // BACK_VIEW means the last thing tried was a back view.
  const lastRefine = useRef<string | null>(null);
  const [backViews, setBackViews] = useState<Record<string, string>>({});
  const [showingBack, setShowingBack] = useState(false);
  const [isMakingBack, setIsMakingBack] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const photoUploadRef = useRef<((files: File[]) => void) | null>(null);
  const setPhotoUploadHandler = useCallback((handler: ((files: File[]) => void) | null) => {
    photoUploadRef.current = handler;
  }, []);
  const [photoFound, setPhotoFound] = useState<string[]>([]);

  // ── Live token balance from API ──────────────────────────────
  const [tokenBalance, setTokenBalance] = useState(user?.tokenBalance ?? 0);
  // Real edit-garment cost (default matches backend edit_garment_token_price).
  const [editTokenCost, setEditTokenCost] = useState(45);
  // Shown on the Generate button; the admin can change it, so never hard-code.
  const [generationCost, setGenerationCost] = useState(GENERATION_COST);
  // Reading a reference photo (admin-set; 0 = free). Shown when a photo is
  // dragged over the studio, so a drop never charges by surprise.
  const [analyzeCost, setAnalyzeCost] = useState(10);

  useEffect(() => {
    api.get('/token/balance').then((res) => {
      const bal = res.data?.data?.tokens ?? res.data?.tokens ?? 0;
      setTokenBalance(bal);
    }).catch(() => {});
    api.get('/users/platform-settings').then((res) => {
      const c = res.data?.data?.edit_garment_token_price ?? res.data?.edit_garment_token_price;
      if (typeof c === 'number' && c > 0) setEditTokenCost(c);
      const g = res.data?.data?.outfit_generation_token_price ?? res.data?.outfit_generation_token_price;
      if (typeof g === 'number' && g > 0) setGenerationCost(g);
      const a = res.data?.data?.analyze_reference_token_price ?? res.data?.analyze_reference_token_price;
      if (typeof a === 'number' && a >= 0) setAnalyzeCost(a);
    }).catch(() => {});
  }, []);

  // ── Handlers ────────────────────────────────────────────────

  const toggleSection = useCallback((section: string) => {
    setExpandedSection((prev) => (prev === section ? '' : section));
  }, []);

  const toggleAccessory = useCallback((id: string) => {
    setSelectedAccessories((prev) =>
      prev.includes(id) ? prev.filter((a) => a !== id) : [...prev, id]
    );
  }, []);

  const selectAddon = useCallback((addonName: string, variantName: string) => {
    setSelectedAddons((prev) => {
      // Toggle off if same variant selected again
      if (prev[addonName] === variantName) {
        const next = { ...prev };
        delete next[addonName];
        return next;
      }
      return { ...prev, [addonName]: variantName };
    });
  }, []);

  const handleFileUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    // In the studio, hand the photos to the page's photo path so they pick
    // styles the same way a drop, paste or the start overlay does.
    if (photoUploadRef.current) {
      const picked = Array.from(files);
      e.target.value = '';
      photoUploadRef.current(picked);
      return;
    }

    const fileArray = Array.from(files);

    // Check total count (max 3)
    const remaining = 3 - referenceImages.length;
    const toUpload = fileArray.slice(0, remaining);
    if (toUpload.length === 0) return;

    // Upload to Cloudinary via backend
    const results = await uploadOutfitImages(toUpload);
    if (results.length > 0) {
      const urls = results.map((r) => r.imageUrl);
      setReferenceImages((prev) => [...prev, ...urls]);

      // Auto-analyze first uploaded reference to get AI suggested prompt
      const firstUrl = urls[0];
      if (firstUrl && !suggestedPrompt) {
        setIsAnalyzing(true);
        try {
          const analyzeRes = await api.post('/measurements/analyze-reference', { image_url: firstUrl });
          const jobId = analyzeRes.data?.data?.jobId ?? analyzeRes.data?.jobId;
          if (jobId) {
            const result = await pollJobStatus(jobId);
            const fromPhoto = photoFabricsFrom(result);
            if (fromPhoto) setPhotoFabrics(fromPhoto);
            if (result?.suggested_prompt) {
              setSuggestedPrompt(result.suggested_prompt);
              console.log('[Analyze] AI suggested prompt:', result.suggested_prompt);
            }
          }
        } catch (err) {
          console.warn('[Analyze] Reference analysis failed (non-blocking):', err);
        } finally {
          setIsAnalyzing(false);
        }
      }
    }

    e.target.value = '';
  }, [referenceImages.length, uploadOutfitImages, suggestedPrompt]);

  const removeReference = useCallback((index: number) => {
    setReferenceImages((prev) => prev.filter((_, i) => i !== index));
  }, []);

  // One click, one charge. isGenerating is React state, so it only turns true
  // on the next render: a second click before then (while the token check is
  // still out) used to start and pay for a second image. The ref is set on
  // the click itself and every paid action (generate, refine, back view)
  // goes through it.
  const busyRef = useRef(false);
  const once = useCallback(async (work: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setIsGenerating(true);
    try {
      await work();
    } finally {
      busyRef.current = false;
      setIsGenerating(false);
    }
  }, []);

  const runGenerate = useCallback(async () => {
    if (mode !== 'studio') return;
    lastRefine.current = null;

    setGenerationError(null);

    // ── 1. Check token balance ──────────────────────────────────
    // What this generation costs, for the local balance shown after it.
    let spend = generationCost;
    try {
      const [balanceRes, settingsRes] = await Promise.all([
        api.get('/token/balance'),
        api.get('/users/platform-settings'),
      ]);
      const balance = balanceRes.data?.tokens ?? balanceRes.data?.data?.tokens ?? 0;
      const cost =
        settingsRes.data?.outfit_generation_token_price ??
        settingsRes.data?.data?.outfit_generation_token_price ??
        GENERATION_COST;
      if (typeof cost === 'number' && cost > 0) {
        setGenerationCost(cost);
        spend = cost;
      }

      console.log('[Generate] Token check — balance:', balance, 'cost:', cost, 'raw balance:', balanceRes.data, 'raw settings:', settingsRes.data);

      if (balance < cost) {
        setInsufficientTokensInfo({ show: true, balance, cost });
        return;
      }
    } catch {
      // If token check fails (e.g. not logged in), continue — the API will 400 anyway
    }

    // ── 2. Resolve style names + descriptions from API cache ────
    const findStyle = (id: string | null) => {
      if (!id) return undefined;
      return styleLibrary.find((s) => s._id === id);
    };

    // ── 3. Build construction metadata ──────────────────────────
    const construction: Record<string, string> = {};

    const silhouetteStyle = findStyle(selectedSilhouette);
    if (silhouetteStyle) construction.silhouette = silhouetteStyle.name;

    const neckStyle = findStyle(selectedNeckline);
    if (neckStyle) {
      construction.neckline = neckStyle.description
        ? `${neckStyle.name} — ${neckStyle.description}`
        : neckStyle.name;
    }

    const sleeveStyle = findStyle(selectedSleeve);
    if (sleeveStyle) {
      construction.sleeve = sleeveStyle.description
        ? `${sleeveStyle.name} — ${sleeveStyle.description}`
        : sleeveStyle.name;
    }

    const collarStyle = findStyle(selectedCollar);
    if (collarStyle) {
      construction.collar = collarStyle.description
        ? `${collarStyle.name} — ${collarStyle.description}`
        : collarStyle.name;
    }

    const skirtStyle = findStyle(selectedSkirt);
    if (skirtStyle) {
      construction.skirt_style = skirtStyle.description
        ? `${skirtStyle.name} — ${skirtStyle.description}`
        : skirtStyle.name;
    }

    const trouserStyle = findStyle(selectedTrouser);
    if (trouserStyle) {
      construction.trouser_style = trouserStyle.description
        ? `${trouserStyle.name} — ${trouserStyle.description}`
        : trouserStyle.name;
    }

    const fullBodyStyle = findStyle(selectedFullBody);
    if (fullBodyStyle) {
      construction.full_body_style = fullBodyStyle.description
        ? `${fullBodyStyle.name} — ${fullBodyStyle.description}`
        : fullBodyStyle.name;
    }

    // ── 4. Resolve fabric + accessory images for references ─────
    // Only real, fetchable URLs may be sent as references — the studio's
    // placeholder FABRICS use local /image/* paths the backend/Space can't load,
    // which made the generator hallucinate a fabric. Drop those.
    const isRemoteUrl = (u?: string) =>
      !!u && (/^https?:\/\//i.test(u) || u.startsWith('data:'));
    const configReferences: string[] = [];
    const selFabric = fabricLibrary.find((f) => f.id === selectedFabric);
    // A customer-supplied external ("Use Fabric") fabric image takes priority
    // over the catalog fabric, so the generated outfit is rendered with the
    // customer's own fabric.
    const fabricImageUrl =
      appliedFabric?.image && isRemoteUrl(appliedFabric.image)
        ? appliedFabric.image
        : selFabric?.image && isRemoteUrl(selFabric.image)
          ? selFabric.image
          : undefined;
    if (fabricImageUrl) configReferences.push(fabricImageUrl);
    const selAccs = selectedAccessories
      .map((id) => ACCESSORIES.find((a) => a.id === id))
      .filter(Boolean);

    // ── 5. Resolve fit ──────────────────────────────────────────
    const selFit = FIT_OPTIONS.find((f) => f.id === selectedFit);

    // ── 6. Build garment type string ────────────────────────────
    const genderPrefix = designGender === 'female' ? 'female' : 'male';
    // The garment by name when it is known. (Not plain "male_agbada": the
    // backend has a schema under that key that adds chest embroidery.)
    const GARMENT_TYPE: Record<Garment, string> = {
      tops: 'top', shirts: 'shirt', dresses: 'dress', skirts: 'skirt', pants: 'trousers',
      jumpsuits: 'jumpsuit', sets: 'two_piece_set', suits: 'suit',
      kaftan: withTrousers ? 'kaftan_with_trousers' : 'kaftan',
      agbada: withTrousers ? 'agbada_three_piece' : 'agbada_robe_and_inner_top',
    };
    const garmentType = garment
      ? `${genderPrefix}_${GARMENT_TYPE[garment]}`
      : clothingType
        ? `${genderPrefix}_${clothingType === 'two_piece' ? 'two_piece_set' : clothingType}`
        : genderPrefix;

    // ── 7. Assemble full config (must match GarmentConfigDto) ────
    // Backend reads: config.garmentType, config.constructionSelections, etc.
    const constructionSelections: Record<string, string> = {};

    // Map to CONSTRUCTION_SCHEMAS field keys
    if (silhouetteStyle) constructionSelections.silhouette = silhouetteStyle.name;
    if (neckStyle) constructionSelections.neckline = neckStyle.name;
    if (sleeveStyle) constructionSelections.sleeve_style = sleeveStyle.name;
    if (collarStyle) constructionSelections.collar = collarStyle.name;
    if (skirtStyle) constructionSelections.skirt_style = skirtStyle.name;
    if (trouserStyle) constructionSelections.trouser_style = trouserStyle.name;
    if (fullBodyStyle) constructionSelections.full_body_style = fullBodyStyle.name;
    // Passed through to the generator's metadata as-is.
    if (selLengthOption) constructionSelections.hemline = selLengthOption.prompt;

    const config: Record<string, unknown> = {
      garmentType: garmentType,
      gender: genderPrefix,
      view: 'front',
      constructionSelections,
    };

    if (selFit) {
      config.fit = selFit.label.toLowerCase();
      if (selFit.desc) config.fitNotes = selFit.desc;
    }

    // Fabric + accessory image URLs as inspiration (real URLs only)
    const inspirationUrls: string[] = [];
    if (fabricImageUrl) {
      config.fabricRefId = fabricImageUrl;
      inspirationUrls.push(fabricImageUrl);
    }

    if (inspirationUrls.length > 0 || configReferences.length > 0) {
      config.inspirationImageUrls = [...inspirationUrls, ...configReferences];
    }

    if (selAccs.length > 0) {
      // Add accessory names as aesthetic keywords for the AI
      config.aestheticKeywords = selAccs.map((a) => a!.name);
    }

    // ── 8. Call generate endpoint ────────────────────────────────
    setIsGenerating(true);

    // Debug: log the full config so you can verify every selection
    console.log('[Generate] Full config:', JSON.stringify(config, null, 2));
    console.log('[Generate] Reference images:', referenceImages);
    console.log('[Generate] User prompt:', userPrompt);

    // With no fabric picked, the colour the customer chose is the only hint
    // about the cloth, so it goes in the prompt.
    const colourName = selectedColor
      ? FABRIC_COLOR_NAMES[selectedColor.toUpperCase()] ?? selectedColor
      : null;
    // A garment with a separate bottom (a set, a suit, an agbada or kaftan
    // with trousers): say so, and say what each piece is made of when the
    // bottom differs.
    const isSet = hasBottomPiece;
    const { top: topWord, bottom: bottomWord } = pieceNames(garment, !!selectedSkirt);
    const bottom = isSet ? extraFabrics.find((x) => x.role === 'bottom') : undefined;
    const bottomFabric = bottom?.fabric ? fabricLibrary.find((f) => f.id === bottom.fabric) : undefined;
    const bottomColour = bottom?.color
      ? FABRIC_COLOR_NAMES[bottom.color.toUpperCase()] ?? bottom.color
      : null;
    const bottomWords = bottomFabric
      ? [bottomFabric.name, (bottomFabric.colors ?? []).map((c) => c.name).filter(Boolean).join(' and ')]
          .filter(Boolean)
          .join(', ')
      : bottomColour;
    // The set's bottom fabric goes to the generator as its own picture (the
    // backend labels it); words alone lost its print.
    if (isSet) config.bottomPiece = bottomWord;
    if (bottomFabric?.image && isRemoteUrl(bottomFabric.image)) {
      config.bottomFabricRefId = bottomFabric.image;
    }

    // What the outfit is, in words the generator can't misread.
    const GARMENT_SENTENCE: Partial<Record<Garment, string>> = {
      agbada: withTrousers
        ? 'A three-piece agbada: a wide, flowing outer robe worn over a long inner top, with trousers.'
        : 'An agbada: a wide, flowing outer robe worn over a long inner top. No trousers showing.',
      kaftan: withTrousers
        ? 'A kaftan: a long tunic top worn with trousers.'
        : 'A kaftan: a long tunic top.',
      dresses: 'A one-piece dress.',
      jumpsuits: 'A jumpsuit: one piece, the top joined to trouser legs.',
      suits: 'A suit: a tailored jacket with trousers.',
    };
    const garmentSentence =
      (garment && GARMENT_SENTENCE[garment]) ||
      (isSet ? `A two-piece set: a separate top and ${bottomWord}.` : '');
    const promptWithColour = [
      userPrompt.trim(),
      garmentSentence,
      !fabricImageUrl && colourName
        ? bottom
          ? `Make the ${topWord} ${colourName}.`
          : `Make the main fabric ${colourName}.`
        : '',
      bottom
        ? bottomWords
          ? `The ${bottomWord} use a different fabric from the ${topWord}: ${bottomWords}.`
          : `The ${bottomWord} use a different fabric from the ${topWord}.`
        : '',
    ].filter(Boolean).join(' ');

    // Send the picked fabric (and any config reference images) as ACTUAL
    // reference images too — otherwise the generator only sees the customer's
    // uploaded references and ignores the fabric.
    const combinedReferenceUrls = Array.from(
      new Set([...referenceImages, ...configReferences]),
    ).filter(isRemoteUrl);

    try {
      const genRes = await api.post('/measurements/generate-outfit', {
        config,
        userPrompt: promptWithColour || undefined,
        reference_image_urls: combinedReferenceUrls.length > 0 ? combinedReferenceUrls : undefined,
      });

      const jobId = genRes.data?.data?.jobId ?? genRes.data?.jobId;
      if (!jobId) throw new Error('No job ID returned from generation');

      // ── 9. Poll for result ──────────────────────────────────────
      const result = await pollJobStatus(jobId);

      // ── 10. Add generated image ─────────────────────────────────
      if (result.image_url) {
        setGeneratedImages((prev) => {
          const updated = [...prev, result.image_url];
          setActiveImageIndex(updated.length - 1);
          return updated;
        });
        setShowingBack(false);
      }

      // Refresh token balance from API after generation
      api.get('/token/balance').then((res) => {
        const bal = res.data?.data?.tokens ?? res.data?.tokens ?? 0;
        setTokenBalance(bal);
      }).catch(() => {});
      deductTokens(spend); // Also update context for profile display
    } catch (err: any) {
      console.error('[Generate] Error:', err?.message);
      if (err?.response) {
        console.error('[Generate] HTTP Error:', err.response.status, JSON.stringify(err.response.data, null, 2));
      }
      const message =
        err?.response?.data?.message ||
        err?.message ||
        'Generation failed. Please try again.';
      setGenerationError(message);
    } finally {
      setIsGenerating(false);
    }
  }, [
    mode, designGender, clothingType, userPrompt,
    garment, withTrousers, hasBottomPiece,
    selectedSilhouette, selectedNeckline, selectedSleeve, selectedCollar,
    selectedSkirt, selectedTrouser, selectedFullBody,
    selectedFabric, selectedColor, selectedAccessories, selectedFit, extraFabrics,
    referenceImages, styleLibrary, fabricLibrary, deductTokens, generationCost,
    selLengthOption,
  ]);

  // Product-mode preview via the edit-garment image API. The caller (product
  // page / customize panel) builds the payload from the product + selections.
  const runProductPreview = useCallback(async (
    payload: EditGarmentPayload,
    // Where the result goes; by default it becomes a new version.
    onImage?: (url: string) => void,
  ) => {
    setGenerationError(null);

    if (!payload.base_image_url) {
      setGenerationError('No base image to customize.');
      return;
    }

    // Token check (edit-garment is token-gated)
    try {
      const [balanceRes, settingsRes] = await Promise.all([
        api.get('/token/balance'),
        api.get('/users/platform-settings'),
      ]);
      const balance = balanceRes.data?.data?.tokens ?? balanceRes.data?.tokens ?? 0;
      const cost =
        settingsRes.data?.data?.edit_garment_token_price ??
        settingsRes.data?.edit_garment_token_price ??
        editTokenCost;
      if (balance < cost) {
        setInsufficientTokensInfo({ show: true, balance, cost });
        return;
      }
    } catch {
      // If the check fails (e.g. not logged in) continue — the API will 400.
    }

    setIsGenerating(true);
    try {
      const res = await api.post('/measurements/edit-garment-image', payload);
      const jobId = res.data?.data?.jobId ?? res.data?.jobId;
      if (!jobId) throw new Error('No job ID returned from edit-garment');

      const result = await pollJobStatus(jobId);
      if (result.image_url && onImage) {
        onImage(result.image_url);
      } else if (result.image_url) {
        setGeneratedImages((prev) => {
          const updated = [...prev, result.image_url];
          setActiveImageIndex(updated.length - 1);
          return updated;
        });
        setShowingBack(false);
      } else {
        throw new Error('Preview generated but no image was returned.');
      }

      // Refresh token balance after the spend
      api.get('/token/balance').then((r) => {
        const bal = r.data?.data?.tokens ?? r.data?.tokens ?? 0;
        setTokenBalance(bal);
      }).catch(() => {});
    } catch (err: any) {
      const message =
        err?.response?.data?.message ||
        err?.message ||
        'Preview generation failed. Please try again.';
      setGenerationError(message);
    } finally {
      setIsGenerating(false);
    }
  }, [editTokenCost]);

  const handleGenerate = useCallback(() => once(runGenerate), [once, runGenerate]);
  const generateProductPreview = useCallback(
    (payload: EditGarmentPayload, onImage?: (url: string) => void) =>
      once(() => runProductPreview(payload, onImage)),
    [once, runProductPreview],
  );

  const currentImage = generatedImages[activeImageIndex] ?? null;
  const currentBack = currentImage ? backViews[currentImage] : undefined;
  const displayImage = showingBack && currentBack ? currentBack : currentImage;

  // The fabric on the design, as a URL the image editor can fetch.
  const fabricImageForEdits = useMemo(() => {
    const isRemote = (u?: string) => !!u && /^https?:\/\//i.test(u);
    const img = isRemote(appliedFabric?.image)
      ? appliedFabric?.image
      : fabricLibrary.find((f) => f.id === selectedFabric)?.image;
    return isRemote(img) ? img : undefined;
  }, [appliedFabric, fabricLibrary, selectedFabric]);

  // What the garment is, in words, for the image editor. It must always be
  // sent: the backend falls back to "women's flare mini dress" otherwise.
  const garmentWords = useMemo(() => {
    const who = designGender === 'male' ? "men's" : "women's";
    const raw = (initialGarment || '').toLowerCase();
    const named: Record<string, string> = {
      tops: 'top', shirts: 'shirt', blouses: 'blouse', dresses: 'dress', skirts: 'skirt',
      pants: 'trousers', trousers: 'trousers', jumpsuits: 'jumpsuit', sets: 'two-piece set',
      suits: 'suit', kaftan: 'kaftan', agbada: 'agbada',
    };
    const byType: Record<string, string> = { top: 'top', bottom: 'trousers', full_body: 'outfit' };
    if (garment === 'agbada') {
      return `${who} agbada (outer robe over an inner top${withTrousers ? ', with trousers' : ''})`;
    }
    if (garment === 'kaftan') return `${who} kaftan${withTrousers ? ' with trousers' : ''}`;
    if (clothingType === 'two_piece' && garment !== 'suits') {
      return `${who} two-piece set (top and ${selectedSkirt ? 'skirt' : 'trousers'})`;
    }
    // "women's midi dress": the editor keeps the length the customer chose.
    const lengthWord = selLengthOption ? `${selLengthOption.word} ` : '';
    return `${who} ${lengthWord}${named[raw] ?? (clothingType ? byType[clothingType] : 'outfit')}`;
  }, [designGender, clothingType, initialGarment, selectedSkirt, garment, withTrousers, selLengthOption]);

  const [isRefining, setIsRefining] = useState(false);
  const refineCurrent = useCallback(async (instruction: string) => {
    const note = instruction.trim();
    if (!currentImage || !note) return;
    lastRefine.current = note;
    setIsRefining(true);
    // Refining while the back is on screen changes the back: it replaces that
    // version's back view instead of becoming a new version.
    const front = currentImage;
    const onBack = showingBack && !!backViews[front];
    try {
      await generateProductPreview(
        {
          base_image_url: onBack ? backViews[front] : front,
          // The design's real fabric, so the editor keeps the print.
          fabric_image_url: fabricImageForEdits,
          garment_type: garmentWords,
          fit: FIT_OPTIONS.find((f) => f.id === selectedFit)?.label.toLowerCase() ?? '',
          style_notes: `Change only this and keep everything else exactly as it is: ${note}`,
        },
        onBack ? (url) => setBackViews((prev) => ({ ...prev, [front]: url })) : undefined,
      );
    } finally {
      setIsRefining(false);
    }
  }, [currentImage, garmentWords, selectedFit, generateProductPreview, fabricImageForEdits, showingBack, backViews]);

  const makeBackView = useCallback(async () => {
    if (!currentImage) return;
    lastRefine.current = BACK_VIEW;
    const front = currentImage;
    setIsMakingBack(true);
    try {
      await generateProductPreview(
        {
          base_image_url: front,
          fabric_image_url: fabricImageForEdits,
          garment_type: garmentWords,
          fit: FIT_OPTIONS.find((f) => f.id === selectedFit)?.label.toLowerCase() ?? '',
          // What they asked for may say something about the back ("open back").
          style_notes: userPrompt.trim(),
          view: 'back',
        },
        (url) => {
          setBackViews((prev) => ({ ...prev, [front]: url }));
          setShowingBack(true);
        },
      );
    } finally {
      setIsMakingBack(false);
    }
  }, [currentImage, fabricImageForEdits, garmentWords, selectedFit, userPrompt, generateProductPreview]);

  const removeVersion = useCallback((index: number) => {
    const gone = generatedImages[index];
    if (gone === undefined) return;
    const remaining = generatedImages.filter((_, i) => i !== index);
    setGeneratedImages(remaining);
    // Keep the same version on screen; deleting the one on screen shows the
    // one before it (or the next, if it was the first).
    setActiveImageIndex((active) => {
      if (index < active) return active - 1;
      if (index > active) return active;
      return Math.max(0, Math.min(active - 1 < 0 ? 0 : active - 1, remaining.length - 1));
    });
    setBackViews((prev) => {
      const next = { ...prev };
      delete next[gone];
      return next;
    });
    if (index === activeImageIndex) setShowingBack(false);
  }, [generatedImages, activeImageIndex]);

  const surpriseMe = useCallback(() => {
    const pick = <T,>(arr: T[]): T | undefined =>
      arr.length ? arr[Math.floor(Math.random() * arr.length)] : undefined;
    const forThem = styleLibrary.filter(
      (st) => st.is_active !== false && (!designGender || st.gender === designGender || st.gender === 'unisex'),
    );
    type Style = (typeof forThem)[number];
    // Picks go in order (outfit, neckline, then what has to suit them), so
    // a later pick can avoid clashing with an earlier one (lib/style-clashes).
    const choose = (cat: string, ok: (st: Style) => boolean = () => true): Style | null =>
      pick(forThem.filter((st) => st.category === cat && ok(st))) ?? null;
    const idOf = (st: Style | null | undefined) => st?._id ?? null;
    const raw = (initialGarment || '').toLowerCase();
    let outfit: Style | null = null;
    let skirt: Style | null = null;
    // The garment's own full-body styles (an agbada's robes, a dress's styles).
    const outfitOf = () =>
      pick(fullBodyStylesFor(garment, forThem.filter((st) => st.category === 'full_body'))) ?? null;
    // Neckline, then a sleeve that suits it; a collar only where one can go.
    const top = (collar: 'pick' | 'none' | 'leave') => {
      const neck = choose('neckline');
      setSelectedNeckline(idOf(neck));
      setSelectedSleeve(idOf(choose('sleeve', (sl) => sleeveSuits(sl, neck, outfit))));
      if (collar === 'none') setSelectedCollar(null);
      if (collar === 'pick') {
        setSelectedCollar(collarAllowed(neck, outfit) ? idOf(choose('collar')) : null);
      }
    };

    if (garment === 'agbada' || garment === 'kaftan') {
      outfit = outfitOf();
      setSelectedFullBody(idOf(outfit));
      top(garment === 'kaftan' ? 'pick' : 'none');
      setSelectedSkirt(null);
      setSelectedTrouser(withTrousers ? idOf(choose('trouser')) : null);
    } else if (garment === 'dresses') {
      // A dress style or a skirt shape, not both: a mermaid gown already
      // decides its skirt.
      outfit = Math.random() < 0.5 ? outfitOf() : null;
      setSelectedFullBody(idOf(outfit));
      top('leave');
      skirt = outfit ? null : choose('skirt');
      setSelectedSkirt(idOf(skirt));
      setSelectedTrouser(null);
    } else if (garment === 'jumpsuits') {
      outfit = outfitOf();
      setSelectedFullBody(idOf(outfit));
      top('leave');
      setSelectedSkirt(null);
      setSelectedTrouser(idOf(choose('trouser')));
    } else if (garment === 'suits') {
      setSelectedNeckline(null);
      setSelectedSleeve(null);
      setSelectedCollar(idOf(choose('collar')));
      setSelectedSkirt(null);
      setSelectedTrouser(idOf(choose('trouser')));
    } else if (clothingType === 'top') {
      top('pick');
    } else if (clothingType === 'bottom') {
      // A skirt design gets a skirt style, trousers get a trouser style.
      if (raw === 'skirts') {
        skirt = choose('skirt');
        setSelectedSkirt(idOf(skirt));
      } else setSelectedTrouser(idOf(choose('trouser')));
    } else if (clothingType === 'two_piece') {
      top('pick');
      // Women's sets are as often a skirt as trousers; men's are trousers.
      skirt = designGender === 'female' && Math.random() < 0.5 ? choose('skirt') : null;
      setSelectedSkirt(idOf(skirt));
      setSelectedTrouser(skirt ? null : idOf(choose('trouser')));
    } else {
      outfit = choose('full_body');
      setSelectedFullBody(idOf(outfit));
      top('leave');
    }
    // Keep a fabric the customer brought ("Use my fabric"); otherwise pick one.
    if (!appliedFabric) {
      const fabric = pick(fabricLibrary)?.id ?? null;
      setSelectedFabric(fabric);
      if (fabric) setSelectedColor(null);
    }
    setSelectedFit(pick(FIT_OPTIONS)?.id ?? null);
    if (garmentHasLength(garment)) {
      // A ball gown is floor-length, a bodycon mini or knee.
      const suits = lengthsThatSuit(outfit, skirt);
      setSelectedLength(pick(LENGTH_OPTIONS.filter((l) => !suits || suits.includes(l.id)))?.id ?? null);
    }
  }, [styleLibrary, fabricLibrary, designGender, clothingType, initialGarment, appliedFabric, garment, withTrousers]);

  const selectionSummary = useMemo(() => {
    const styleName = (id: string | null) =>
      id ? styleLibrary.find((st) => st._id === id)?.name : undefined;
    const fabricName =
      appliedFabric?.name ?? fabricLibrary.find((f) => f.id === selectedFabric)?.name;
    return [
      styleName(selectedFullBody),
      styleName(selectedSilhouette),
      styleName(selectedNeckline),
      styleName(selectedSleeve),
      styleName(selectedCollar),
      styleName(selectedSkirt),
      styleName(selectedTrouser),
      fabricName,
      ...extraFabrics.map((x) => {
        const name = x.fabric
          ? fabricLibrary.find((f) => f.id === x.fabric)?.name
          : x.color
            ? FABRIC_COLOR_NAMES[x.color.toUpperCase()] ?? x.color
            : undefined;
        return name ? `${name} (${x.role})` : undefined;
      }),
      FIT_OPTIONS.find((f) => f.id === selectedFit)?.label,
      selLengthOption ? `${selLengthOption.label} length` : undefined,
    ].filter((x): x is string => !!x);
  }, [
    styleLibrary, fabricLibrary, appliedFabric, selectedFabric, selectedFit, extraFabrics, selLengthOption,
    selectedFullBody, selectedSilhouette, selectedNeckline, selectedSleeve,
    selectedCollar, selectedSkirt, selectedTrouser,
  ]);

  // One record of every choice, so a save, a quote request and Order Now all
  // tell the tailor the same thing.
  const selectionsForSave = useMemo<DesignSelections>(() => ({
    neckline: selectedNeckline,
    sleeve: selectedSleeve,
    silhouette: selectedSilhouette,
    collar: selectedCollar,
    skirt: selectedSkirt ?? undefined,
    trouser: selectedTrouser ?? undefined,
    full_body: selectedFullBody ?? undefined,
    // Only an agbada or kaftan can leave its trousers off.
    no_trousers: hasOptionalTrousers(garment) && !withTrousers ? true : undefined,
    fabric: selectedFabric,
    extra_fabrics: extraFabricsForSave,
    color: selectedColor,
    fit: selectedFit,
    length: selLengthOption?.id,
    accessories: selectedAccessories.length ? selectedAccessories : undefined,
    measurement_set: measurementSetName || undefined,
    userPrompt,
  }), [
    selectedNeckline, selectedSleeve, selectedSilhouette, selectedCollar, selectedSkirt,
    selectedTrouser, selectedFullBody, garment, withTrousers, selectedFabric,
    extraFabricsForSave, selectedColor, selectedFit, selectedAccessories,
    measurementSetName, userPrompt, selLengthOption,
  ]);

  return {
    designName, setDesignName,
    designGender, setDesignGender,
    clothingType, setClothingType,
    garment, designCategory,
    withTrousers, setWithTrousers,
    hasBottomPiece, pieces,
    selectionsForSave,
    selectedSilhouette, setSelectedSilhouette,
    selectedNeckline, setSelectedNeckline,
    selectedSleeve, setSelectedSleeve,
    selectedCollar, setSelectedCollar,
    selectedSkirt, setSelectedSkirt,
    selectedTrouser, setSelectedTrouser,
    selectedFullBody, setSelectedFullBody,
    selectedFabric, setSelectedFabric,
    appliedFabric, setAppliedFabric,
    extraFabrics, setExtraFabric, setExtraFabricColor, removeExtraFabric, setExtraFabrics, extraFabricsForSave,
    photoFabrics, setPhotoFabrics,
    selectedColor, setSelectedColor,
    selectedAccessories, toggleAccessory, setSelectedAccessories,
    selectedAddons, selectAddon,
    selectedFit, setSelectedFit,
    selectedLength, setSelectedLength, lengthApplies,
    measurementSetName, setMeasurementSetName,
    referenceImages, setReferenceImages, removeReference,
    handleFileUpload, fileInputRef, setPhotoUploadHandler,
    photoFound, setPhotoFound,
    isUploading, uploadStatus, uploadError,
    userPrompt, setUserPrompt, suggestedPrompt, isAnalyzing,
    expandedSection, setExpandedSection, toggleSection,
    generatedImages, setGeneratedImages, activeImageIndex,
    setActiveImageIndex: useCallback((i: number) => {
      setActiveImageIndex(i);
      setShowingBack(false);
    }, []),
    isGenerating, handleGenerate, generateProductPreview, currentImage, tokenBalance,
    displayImage,
    backViews, setBackViews,
    showingBack, setShowingBack,
    makeBackView, isMakingBack,
    removeVersion,
    backViewsForSave: useMemo(
      () => generatedImages
        .filter((front) => backViews[front])
        .map((front) => ({ front, back: backViews[front] })),
      [generatedImages, backViews],
    ),
    editTokenCost,
    generationCost,
    analyzeCost,
    refineCurrent,
    isRefining,
    retryLast: () => {
      if (lastRefine.current === BACK_VIEW) void makeBackView();
      else if (lastRefine.current) void refineCurrent(lastRefine.current);
      else void handleGenerate();
    },
    surpriseMe,
    selectionSummary,
    imagesForSave: useMemo(() => {
      const current = generatedImages[activeImageIndex];
      if (!current) return generatedImages;
      return [...generatedImages.filter((_, i) => i !== activeImageIndex), current];
    }, [generatedImages, activeImageIndex]),
    generationError,
    insufficientTokensInfo,
    dismissInsufficientTokens: useCallback(() => setInsufficientTokensInfo({ show: false, balance: 0, cost: 0 }), []),
    showSaveModal, setShowSaveModal,
    mode,
  };
}
