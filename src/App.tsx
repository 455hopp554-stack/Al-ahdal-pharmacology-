import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  BarChart3,
  Barcode,
  BookOpen,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  CloudUpload,
  DatabaseBackup,
  Download,
  FileText,
  FolderTree,
  GitCompareArrows,
  GraduationCap,
  Heart,
  History,
  Home,
  Menu,
  Moon,
  NotebookPen,
  Pill,
  Plus,
  Redo2,
  RefreshCw,
  Repeat,
  Search,
  ShieldAlert,
  Sparkles,
  Sun,
  Undo2,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  AppView,
  DrugFull,
  DrugSearchFilters,
  SyncSummaryStats,
} from './types/pharmacology';
import type {
  SfdaPriceLookupResult,
  SmartCapturedImage,
  SmartDrugDraft,
} from './types/smartEntry';
import {
  formatLocalDeviceTimestamps,
  generateId,
  getSyncMeta,
  loadFullSnapshot,
  normalizeText,
  recordDrugView,
  reorderCategorySibling,
  saveSyncedSettings,
  seedInitialGeneralPharmacologyIfNeeded,
  setDrugsMarketAvailabilityBulk,
  toggleDrugMarketAvailability,
  toggleFavorite,
  type SnapshotData,
} from './db/database';
import { sfdaResultToMeta } from './utils/sfdaPriceTracker';
import type { OpenFdaLabelSnippet } from './utils/openFdaLookup';
import { getCategoryPath } from './utils/categoriesTree';
import { matchesBilingualQuery } from './utils/bilingualSearch';
import { sortDrugsMarketAvailableFirst } from './utils/drugSorting';
import { stripRichTextFormatting } from './utils/richText';
import { runEnglishAutoCapMigrationIfNeeded } from './utils/englishMigration';
import {
  getUndoUiState,
  performRedo,
  performUndo,
  subscribeUndoState,
  type UndoUiState,
} from './utils/undoManager';
import { useOnlineStatus, usePWAInstall } from './hooks/usePWAInstall';
import {
  applyDeferredPwaUpdate,
  getPwaUpdateState,
  setPwaAutoReloadPaused,
  setPwaBeforeReloadHook,
  subscribePwaUpdateState,
  type PwaUpdateState,
} from './utils/pwaUpdater';
import {
  clearDraftImages,
  clearDrugFormDraft,
  clearSmartEntryDraft,
  loadPersistedNavState,
  savePersistedNavState,
} from './utils/appSessionPersistence';
import {
  getInitialOrLiveSyncState,
  subscribeLazyCloudSync,
} from './services/cloudSyncLazy';
import { BrandLogo } from './components/BrandLogo';
import { BarcodeCartIcon } from './components/BarcodeCartIcon';
import { BarcodePrintPortal } from './components/RealBarcodeDisplay';
import { EmergencyPrintPortal } from './components/EmergencyPrintPortal';
import type { CategoryModalState } from './components/CategoryModal';
import type { SmartEntryApplyPayload } from './components/SmartDrugEntryModal';
import { VoiceSearchButton } from './components/VoiceSearchButton';
import { HomeView } from './views/HomeView';
import { CategoriesView } from './views/CategoriesView';
import { DrugsSearchView } from './views/DrugsSearchView';
import { ImageLightboxModal } from './components/ImageLightboxModal';
import {
  subscribeDrugImageLightbox,
  type DrugLightboxRequest,
} from './utils/drugLightboxBridge';

function lazyWithRetry<T extends React.ComponentType<any>>(
  loader: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    try {
      return await loader();
    } catch (firstErr) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw firstErr;
      }
      await new Promise((resolve) => setTimeout(resolve, 350));
      try {
        return await loader();
      } catch {
        if ('serviceWorker' in navigator && navigator.serviceWorker.getRegistration) {
          void navigator.serviceWorker
            .getRegistration()
            .then((reg) => reg?.update())
            .catch(() => {});
        }
        throw firstErr;
      }
    }
  });
}

const CategoryModal = lazyWithRetry(() =>
  import('./components/CategoryModal').then((m) => ({ default: m.CategoryModal }))
);
const BarcodeScannerModal = lazyWithRetry(() =>
  import('./components/BarcodeScannerModal').then((m) => ({ default: m.BarcodeScannerModal }))
);
const SmartDrugEntryModal = lazyWithRetry(() =>
  import('./components/SmartDrugEntryModal').then((m) => ({ default: m.SmartDrugEntryModal }))
);
const DrugFullSheetView = lazyWithRetry(() =>
  import('./components/DrugFullSheetView').then((m) => ({ default: m.DrugFullSheetView }))
);
const SyncStatusModal = lazyWithRetry(() =>
  import('./components/SyncStatusModal').then((m) => ({ default: m.SyncStatusModal }))
);

const DashboardView = lazyWithRetry(() =>
  import('./views/DashboardView').then((m) => ({ default: m.DashboardView }))
);
const DrugFormView = lazyWithRetry(() =>
  import('./views/DrugFormView').then((m) => ({ default: m.DrugFormView }))
);
const DrugDetailView = lazyWithRetry(() =>
  import('./views/DrugDetailView').then((m) => ({ default: m.DrugDetailView }))
);
const FavoritesView = lazyWithRetry(() =>
  import('./views/FavoritesView').then((m) => ({ default: m.FavoritesView }))
);
const CompareView = lazyWithRetry(() =>
  import('./views/CompareView').then((m) => ({ default: m.CompareView }))
);
const NotesView = lazyWithRetry(() =>
  import('./views/NotesView').then((m) => ({ default: m.NotesView }))
);
const HistoryView = lazyWithRetry(() =>
  import('./views/HistoryView').then((m) => ({ default: m.HistoryView }))
);
const BackupView = lazyWithRetry(() =>
  import('./views/BackupView').then((m) => ({ default: m.BackupView }))
);
const InteractionCheckerView = lazyWithRetry(() =>
  import('./views/InteractionCheckerView').then((m) => ({ default: m.InteractionCheckerView }))
);
const ExpiryBatchView = lazyWithRetry(() =>
  import('./views/ExpiryBatchView').then((m) => ({ default: m.ExpiryBatchView }))
);
const ReferencesView = lazyWithRetry(() =>
  import('./views/ReferencesView').then((m) => ({ default: m.ReferencesView }))
);
const AlternativesView = lazyWithRetry(() =>
  import('./views/AlternativesView').then((m) => ({ default: m.AlternativesView }))
);
const EmergencyPosView = lazyWithRetry(() =>
  import('./views/EmergencyPosView').then((m) => ({ default: m.EmergencyPosView }))
);
const EmergencySalesLogView = lazyWithRetry(() =>
  import('./views/EmergencySalesLogView').then((m) => ({ default: m.EmergencySalesLogView }))
);
const GeneralPharmacologyView = lazyWithRetry(() =>
  import('./views/GeneralPharmacologyView').then((m) => ({
    default: m.GeneralPharmacologyView,
  }))
);

const SuspenseFallbackWithWatchdog: React.FC<{ onGoHome: () => void }> = ({ onGoHome }) => {
  const [stalled, setStalled] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setStalled(true), 5000);
    return () => window.clearTimeout(timer);
  }, []);

  if (!stalled) {
    return (
      <div className="py-16 text-center text-sm text-slate-500 dark:text-slate-400">
        جاري فتح القسم...
      </div>
    );
  }

  const handleForceRefresh = () => {
    const w = window as Window & { __pharmaForceRefresh?: () => void };
    if (typeof w.__pharmaForceRefresh === 'function') {
      w.__pharmaForceRefresh();
    } else {
      window.location.reload();
    }
  };

  return (
    <div className="my-10 max-w-md mx-auto rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-white dark:bg-slate-900 p-6 text-center space-y-3 shadow-sm">
      <RefreshCw className="w-7 h-7 text-amber-600 mx-auto" />
      <div className="text-base font-bold text-slate-900 dark:text-white">
        استغرق فتح هذا القسم وقتاً أطول من المعتاد
      </div>
      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
        قد يكون هناك تحديث جديد للتطبيق لم يكتمل تحميله بعد. يمكنك تحديث الصفحة أو العودة للرئيسية دون فقدان بياناتك.
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
        <button
          type="button"
          onClick={handleForceRefresh}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>تحديث الصفحة وتطبيق التحديث</span>
        </button>
        <button
          type="button"
          onClick={onGoHome}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold"
        >
          <Home className="w-3.5 h-3.5" />
          <span>العودة للرئيسية</span>
        </button>
      </div>
    </div>
  );
};

class LazyViewErrorBoundary extends React.Component<
  { children: React.ReactNode; onGoHome?: () => void },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode; onGoHome?: () => void }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }
  override render() {
    if (this.state.hasError) {
      const handleForceRefresh = () => {
        const w = window as Window & { __pharmaForceRefresh?: () => void };
        if (typeof w.__pharmaForceRefresh === 'function') {
          w.__pharmaForceRefresh();
        } else {
          window.location.reload();
        }
      };
      return (
        <div className="my-10 max-w-md mx-auto rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-white dark:bg-slate-900 p-6 text-center space-y-3 shadow-sm">
          <WifiOff className="w-8 h-8 text-amber-600 mx-auto" />
          <div className="text-base font-bold text-slate-900 dark:text-white">
            تعذر فتح هذا القسم حالياً
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            تحقق من اتصال الإنترنت أو حدّث التطبيق لتنزيل ملفات القسم بأمان دون فقدان بياناتك.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false })}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
            >
              <RefreshCw className="w-4 h-4" />
              <span>إعادة المحاولة</span>
            </button>
            <button
              type="button"
              onClick={handleForceRefresh}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 hover:bg-sky-100 text-xs font-semibold"
            >
              <span>تحديث ذاكرة التطبيق</span>
            </button>
            {this.props.onGoHome && (
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false });
                  this.props.onGoHome?.();
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold"
              >
                <Home className="w-3.5 h-3.5" />
                <span>الرئيسية</span>
              </button>
            )}
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const ModalLoadingFallback: React.FC<{ onClose: () => void; label?: string }> = ({
  onClose,
  label = 'جاري فتح النافذة...',
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xs rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 text-center space-y-3 shadow-2xl">
        <div className="text-sm font-semibold text-slate-700 dark:text-slate-200">{label}</div>
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          إغلاق
        </button>
      </div>
    </div>
  );
};

class LazyModalBoundary extends React.Component<
  { children: React.ReactNode; onClose: () => void },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode; onClose: () => void }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }
  override render() {
    if (this.state.hasError) {
      return (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              this.setState({ hasError: false });
              this.props.onClose();
            }
          }}
        >
          <div className="w-full max-w-sm rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-white dark:bg-slate-900 p-5 text-center space-y-3 shadow-2xl">
            <WifiOff className="w-7 h-7 text-amber-600 mx-auto" />
            <div className="text-sm font-bold text-slate-900 dark:text-white">
              تعذر تحميل هذه النافذة حالياً
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              تأكد من الاتصال أو أعد المحاولة دون فقدان بياناتك.
            </p>
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false })}
                className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
              >
                إعادة المحاولة
              </button>
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false });
                  this.props.onClose();
                }}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const DEFAULT_FILTERS: DrugSearchFilters = {
  query: '',
  categoryId: 'all',
  includeSubcategories: true,
  dosageForm: '',
  administration: '',
  country: '',
  favoritesOnly: false,
  hasAlternativesOnly: false,
  hasImagesOnly: false,
  marketAvailability: 'all',
  sortBy: 'newest',
};

export default function App() {
  const [snapshot, setSnapshot] = useState<SnapshotData>({
    categories: [],
    drugs: [],
    alternatives: [],
    favorites: [],
    marketAvailability: [],
    notes: [],
    noteAttachments: [],
    batches: [],
    references: [],
    interactionRules: [],
    changeHistory: [],
    recentlyViewed: [],
    emergencySales: [],
    emergencySaleItems: [],
    emergencySaleAudits: [],
    emergencyCatalogItems: [],
    gpSections: [],
    gpTopics: [],
    gpAttachments: [],
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [initialNav] = useState(() => loadPersistedNavState());
  const initialScrollYRef = useRef<number>(initialNav?.scrollY ?? 0);
  const scrollRestoredRef = useRef<boolean>(false);

  const [view, setView] = useState<AppView>(() => initialNav?.view ?? 'home');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(
    () => initialNav?.selectedCategoryId ?? null
  );
  const [activeDrugId, setActiveDrugId] = useState<string | null>(
    () => initialNav?.activeDrugId ?? null
  );
  const [sheetDrugId, setSheetDrugId] = useState<string | null>(
    () => initialNav?.sheetDrugId ?? null
  );
  const [cardLightbox, setCardLightbox] = useState<DrugLightboxRequest | null>(null);
  const [editingDrugId, setEditingDrugId] = useState<string | null>(
    () => initialNav?.editingDrugId ?? null
  );
  const [presetCategoryId, setPresetCategoryId] = useState<string | null>(
    () => initialNav?.presetCategoryId ?? null
  );
  const [presetBarcode, setPresetBarcode] = useState<string | null>(
    () => initialNav?.presetBarcode ?? null
  );
  const [contextDrugId, setContextDrugId] = useState<string | null>(
    () => initialNav?.contextDrugId ?? null
  );

  const [filters, setFilters] = useState<DrugSearchFilters>(() => {
    const f = initialNav?.filters;
    if (!f || typeof f !== 'object') return DEFAULT_FILTERS;
    return {
      query: typeof f.query === 'string' ? f.query : DEFAULT_FILTERS.query,
      categoryId: typeof f.categoryId === 'string' ? f.categoryId : DEFAULT_FILTERS.categoryId,
      includeSubcategories:
        typeof f.includeSubcategories === 'boolean'
          ? f.includeSubcategories
          : DEFAULT_FILTERS.includeSubcategories,
      dosageForm: typeof f.dosageForm === 'string' ? f.dosageForm : DEFAULT_FILTERS.dosageForm,
      administration:
        typeof f.administration === 'string' ? f.administration : DEFAULT_FILTERS.administration,
      country: typeof f.country === 'string' ? f.country : DEFAULT_FILTERS.country,
      favoritesOnly:
        typeof f.favoritesOnly === 'boolean' ? f.favoritesOnly : DEFAULT_FILTERS.favoritesOnly,
      hasAlternativesOnly:
        typeof f.hasAlternativesOnly === 'boolean'
          ? f.hasAlternativesOnly
          : DEFAULT_FILTERS.hasAlternativesOnly,
      hasImagesOnly:
        typeof f.hasImagesOnly === 'boolean' ? f.hasImagesOnly : DEFAULT_FILTERS.hasImagesOnly,
      marketAvailability:
        f.marketAvailability === 'available' ||
        f.marketAvailability === 'unavailable' ||
        f.marketAvailability === 'all'
          ? f.marketAvailability
          : DEFAULT_FILTERS.marketAvailability,
      sortBy:
        f.sortBy === 'newest' ||
        f.sortBy === 'brand' ||
        f.sortBy === 'generic' ||
        f.sortBy === 'price_asc' ||
        f.sortBy === 'price_desc'
          ? f.sortBy
          : DEFAULT_FILTERS.sortBy,
    };
  });
  const [compareIds, setCompareIds] = useState<string[]>([]);

  const [categoryModal, setCategoryModal] = useState<CategoryModalState>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  // Keep transient smart-entry modal closed on cold startup so a modal never traps launch;
  // any in-progress smart draft remains safely stored and auto-restores when reopened.
  const [smartEntryOpen, setSmartEntryOpen] = useState(false);
  const [smartEntryHasManualInput, setSmartEntryHasManualInput] = useState(() =>
    Boolean(initialNav?.smartEntryHasManualInput)
  );
  const [smartEntryInitialBarcode, setSmartEntryInitialBarcode] = useState<string | null>(null);
  const [pendingSmartDraft, setPendingSmartDraft] = useState<SmartEntryApplyPayload | null>(null);
  const [pendingFallbackImages, setPendingFallbackImages] = useState<SmartCapturedImage[] | null>(
    null
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Global Search Suggestions
  const [globalQuery, setGlobalQuery] = useState(() => initialNav?.globalQuery ?? '');
  const [searchFocused, setSearchFocused] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  // Light / Dark Mode
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const saved = localStorage.getItem('pharmacology_theme');
    if (saved) return saved === 'dark';
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  // PWA & Offline status + Cloud Sync
  const isOnline = useOnlineStatus();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showInstallGuide, setShowInstallGuide] = useState(false);
  const [pwaUpdate, setPwaUpdate] = useState<PwaUpdateState>(() => getPwaUpdateState());
  const [syncStats, setSyncStats] = useState<SyncSummaryStats>(() => getInitialOrLiveSyncState());
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [undoUi, setUndoUi] = useState<UndoUiState>(() => getUndoUiState());
  const [undoToast, setUndoToast] = useState<string | null>(null);

  useEffect(() => subscribePwaUpdateState(setPwaUpdate), []);
  useEffect(() => subscribeUndoState(() => setUndoUi(getUndoUiState())), []);
  useEffect(() => {
    if (!undoToast) return;
    const t = window.setTimeout(() => setUndoToast(null), 3200);
    return () => window.clearTimeout(t);
  }, [undoToast]);

  const latestNavRef = useRef({
    view,
    selectedCategoryId,
    activeDrugId,
    sheetDrugId,
    editingDrugId,
    presetCategoryId,
    presetBarcode,
    contextDrugId,
    filters,
    globalQuery,
    smartEntryOpen,
    smartEntryHasManualInput,
  });

  latestNavRef.current = {
    view,
    selectedCategoryId,
    activeDrugId,
    sheetDrugId,
    editingDrugId,
    presetCategoryId,
    presetBarcode,
    contextDrugId,
    filters,
    globalQuery,
    smartEntryOpen,
    smartEntryHasManualInput,
  };

  const flushNavPersistence = useCallback(() => {
    savePersistedNavState({
      ...latestNavRef.current,
      scrollY: typeof window !== 'undefined' ? window.scrollY : 0,
    });
  }, []);

  useEffect(() => {
    flushNavPersistence();
  }, [
    flushNavPersistence,
    view,
    selectedCategoryId,
    activeDrugId,
    sheetDrugId,
    editingDrugId,
    presetCategoryId,
    presetBarcode,
    contextDrugId,
    filters,
    globalQuery,
    smartEntryOpen,
    smartEntryHasManualInput,
  ]);

  useEffect(() => {
    setPwaBeforeReloadHook(flushNavPersistence);
    return () => setPwaBeforeReloadHook(null);
  }, [flushNavPersistence]);

  useEffect(() => {
    const shouldPause =
      view !== 'home' ||
      smartEntryOpen ||
      scannerOpen ||
      Boolean(categoryModal) ||
      syncModalOpen ||
      Boolean(sheetDrugId) ||
      Boolean(cardLightbox) ||
      showInstallGuide;
    setPwaAutoReloadPaused(shouldPause);
  }, [
    view,
    smartEntryOpen,
    scannerOpen,
    categoryModal,
    syncModalOpen,
    sheetDrugId,
    cardLightbox,
    showInstallGuide,
  ]);

  useEffect(() => {
    return subscribeDrugImageLightbox((req) => {
      setCardLightbox(req);
    });
  }, []);

  // Safety guard: guarantee document scroll is never left stuck hidden when no scroll-locking modal is open
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (document.documentElement.style.overflow === 'hidden') {
      document.documentElement.style.overflow = '';
    }
    if (!smartEntryOpen && document.body.style.overflow === 'hidden') {
      document.body.style.overflow = '';
    }
  }, [smartEntryOpen, view]);

  useEffect(() => {
    if (!mobileMenuOpen && !showInstallGuide) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showInstallGuide) setShowInstallGuide(false);
        else if (mobileMenuOpen) setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileMenuOpen, showInstallGuide]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let scrollTimer: number | null = null;
    const handleScroll = () => {
      if (scrollTimer !== null) return;
      scrollTimer = window.setTimeout(() => {
        scrollTimer = null;
        flushNavPersistence();
      }, 150);
    };
    const handleVisibilityOrHide = () => {
      if (document.visibilityState === 'hidden') {
        flushNavPersistence();
      }
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('pagehide', flushNavPersistence);
    window.addEventListener('beforeunload', flushNavPersistence);
    document.addEventListener('visibilitychange', handleVisibilityOrHide);
    return () => {
      if (scrollTimer !== null) window.clearTimeout(scrollTimer);
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('pagehide', flushNavPersistence);
      window.removeEventListener('beforeunload', flushNavPersistence);
      document.removeEventListener('visibilitychange', handleVisibilityOrHide);
    };
  }, [flushNavPersistence]);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
      localStorage.setItem('pharmacology_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('pharmacology_theme', 'light');
    }
  }, [isDark]);

  const refreshData = useCallback(async () => {
    try {
      await seedInitialGeneralPharmacologyIfNeeded().catch(() => false);
      await runEnglishAutoCapMigrationIfNeeded().catch(() => null);
      const data = await loadFullSnapshot();
      setSnapshot(data);
      setLoadError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر قراءة قاعدة البيانات المحلية';
      setLoadError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshData();
    void getSyncMeta<{ theme?: 'light' | 'dark'; compareIds?: string[] }>('synced_settings')
      .then((saved) => {
        if (saved?.compareIds && Array.isArray(saved.compareIds)) {
          setCompareIds(saved.compareIds);
        }
        if (saved?.theme === 'dark' || saved?.theme === 'light') {
          setIsDark(saved.theme === 'dark');
        }
      })
      .catch(() => {
        // Ignore initial settings read failure
      });

    const unsubCloud = subscribeLazyCloudSync({
      onStats: setSyncStats,
      onRemoteDataChanged: () => {
        void refreshData();
      },
      onRemoteSettingsChanged: (remoteSettings) => {
        if (remoteSettings.theme === 'dark' || remoteSettings.theme === 'light') {
          setIsDark(remoteSettings.theme === 'dark');
        }
        if (Array.isArray(remoteSettings.compareIds)) {
          setCompareIds(remoteSettings.compareIds);
        }
      },
    });

    return () => {
      unsubCloud();
    };
  }, [refreshData]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (loading) return;
    if (view === 'drug-detail' && (!activeDrugId || !snapshot.drugs.some((d) => d.id === activeDrugId))) {
      setActiveDrugId(null);
      setView('drugs');
    } else if (view === 'drug-form' && editingDrugId && !snapshot.drugs.some((d) => d.id === editingDrugId)) {
      setEditingDrugId(null);
      setView('drugs');
    }
    if (sheetDrugId && !snapshot.drugs.some((d) => d.id === sheetDrugId)) {
      setSheetDrugId(null);
    }
    if (selectedCategoryId && !snapshot.categories.some((c) => c.id === selectedCategoryId)) {
      setSelectedCategoryId(null);
    }
  }, [loading, view, activeDrugId, editingDrugId, sheetDrugId, selectedCategoryId, snapshot.drugs, snapshot.categories]);

  useEffect(() => {
    if (loading || scrollRestoredRef.current) return;
    scrollRestoredRef.current = true;
    const targetY = initialScrollYRef.current;
    if (targetY <= 0 || typeof window === 'undefined') return;
    const rafId = window.requestAnimationFrame(() => {
      window.scrollTo({ top: targetY, behavior: 'auto' });
    });
    const timerId = window.setTimeout(() => {
      if (Math.abs(window.scrollY - targetY) > 40) {
        window.scrollTo({ top: targetY, behavior: 'auto' });
      }
    }, 150);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
    };
  }, [loading]);

  // Staggered idle background prewarming in production only (avoids flooding Vite dev server or mobile connections)
  useEffect(() => {
    if (loading || typeof window === 'undefined' || import.meta.env.DEV) return;
    let cancelled = false;
    const loaders: Array<() => Promise<unknown>> = [
      () => import('./views/DrugDetailView'),
      () => import('./views/DrugFormView'),
      () => import('./components/DrugFullSheetView'),
      () => import('./components/CategoryModal'),
      () => import('./components/SmartDrugEntryModal'),
      () => import('./components/BarcodeScannerModal'),
      () => import('./components/SyncStatusModal'),
      () => import('./views/DashboardView'),
      () => import('./views/AlternativesView'),
      () => import('./views/InteractionCheckerView'),
      () => import('./views/ExpiryBatchView'),
      () => import('./views/ReferencesView'),
      () => import('./views/FavoritesView'),
      () => import('./views/CompareView'),
      () => import('./views/NotesView'),
      () => import('./views/HistoryView'),
      () => import('./views/BackupView'),
      () => import('./views/EmergencyPosView'),
      () => import('./views/EmergencySalesLogView'),
      () => import('./views/GeneralPharmacologyView'),
    ];
    const prewarm = async () => {
      for (let i = 0; i < loaders.length; i += 2) {
        if (cancelled) return;
        await Promise.allSettled(loaders.slice(i, i + 2).map((fn) => fn()));
        if (cancelled) return;
        await new Promise((r) => window.setTimeout(r, 350));
      }
    };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const idleId = w.requestIdleCallback(() => void prewarm(), { timeout: 3000 });
      return () => {
        cancelled = true;
        w.cancelIdleCallback?.(idleId);
      };
    }
    const timer = window.setTimeout(() => void prewarm(), 1500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [loading]);

  const openDrugDetail = useCallback(
    (drugId: string) => {
      setSheetDrugId(null);
      setActiveDrugId(drugId);
      setView('drug-detail');
      setSearchFocused(false);
      setMobileMenuOpen(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      void recordDrugView(drugId).then(() => refreshData());
    },
    [refreshData]
  );

  const openDrugSheet = useCallback(
    (drugId: string) => {
      setSheetDrugId(drugId);
      setSearchFocused(false);
      setMobileMenuOpen(false);
      void recordDrugView(drugId).then(() => refreshData());
    },
    [refreshData]
  );

  const openDrugForm = (options?: {
    drugId?: string | null;
    categoryId?: string | null;
    barcode?: string | null;
  }) => {
    clearDrugFormDraft();
    void clearDraftImages('form');
    setPendingSmartDraft(null);
    setPendingFallbackImages(null);
    setEditingDrugId(options?.drugId || null);
    setPresetCategoryId(options?.categoryId ?? null);
    setPresetBarcode(options?.barcode ?? null);
    setView('drug-form');
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openSmartEntryModal = (hasManualInput = false, initialBarcode?: string | null) => {
    setSmartEntryHasManualInput(hasManualInput);
    setSmartEntryInitialBarcode(initialBarcode ?? null);
    setSmartEntryOpen(true);
    setMobileMenuOpen(false);
  };

  const handleCreateDrugFromBarcodeWithPrefill = (
    code: string,
    sfdaPrefill?: SfdaPriceLookupResult | null
  ) => {
    if (!sfdaPrefill || (!sfdaPrefill.product && !sfdaPrefill.officialPrice)) {
      openDrugForm({ barcode: code });
      return;
    }
    const p = sfdaPrefill.product;
    const sfdaMeta = sfdaResultToMeta(sfdaPrefill);
    const sourceUrl = sfdaPrefill.sourceUrl || '';
    const sourceName = sfdaPrefill.sourceName || 'SFDA';
    const extMeta = {
      origin: 'external' as const,
      sourceName,
      sourceUrl,
      sourceDate: sfdaPrefill.updatedAt || '',
      needsReview: false,
    };
    const fieldSources: SmartDrugDraft['fieldSources'] = {
      barcode: { origin: 'packaging', sourceName: 'ماسح الباركود', needsReview: false },
    };
    if (p?.brandName) fieldSources.brandName = extMeta;
    if (p?.genericName) fieldSources.genericName = extMeta;
    if (p?.strength) fieldSources.strength = extMeta;
    if (p?.dosageForm) fieldSources.dosageForm = extMeta;
    if (p?.manufacturer) fieldSources.manufacturer = extMeta;
    if (p?.packSize) fieldSources.packSize = extMeta;
    if (sfdaPrefill.registrationNumber) {
      fieldSources.registrationNumber = extMeta;
    }
    if (sfdaPrefill.officialPrice) fieldSources.price = extMeta;

    const draft: SmartDrugDraft = {
      id: generateId(),
      recognitionMode: 'barcode',
      confidence: sfdaPrefill.officialPrice ? 'high' : 'medium',
      confidenceScore: sfdaPrefill.officialPrice ? 85 : 65,
      confidenceReason: 'بيانات مستوردة مباشرة من سجل الباركود وSFDA قبل الحفظ.',
      brandName: p?.brandName || '',
      genericName: p?.genericName || '',
      ingredients: p?.genericName
        ? [{ name: p.genericName, strength: p.strength || '' }]
        : [],
      fullComposition: p?.genericName ? `${p.genericName} ${p.strength || ''}`.trim() : '',
      excipients: '',
      packSize: p?.packSize || '',
      dosageForm: p?.dosageForm || '',
      strength: p?.strength || '',
      dosage: '',
      adultDose: '',
      pediatricDose: '',
      weightBasedDose: '',
      geriatricDose: '',
      renalDose: '',
      hepaticDose: '',
      dosingFrequency: '',
      treatmentDuration: '',
      maxDose: '',
      administration: '',
      administrationInstructions: '',
      overdoseManagement: '',
      mechanismOfAction: '',
      pharmacodynamics: '',
      pharmacokinetics: '',
      indications: '',
      contraindications: '',
      warningsAndPrecautions: '',
      sideEffects: '',
      adverseReactions: '',
      pregnancy: '',
      lactation: '',
      pediatricUse: '',
      geriatricUse: '',
      renalImpairment: '',
      hepaticImpairment: '',
      overdose: '',
      monitoringParameters: '',
      interactions: [],
      manufacturer: p?.manufacturer || '',
      marketingCompany: '',
      countryOfOrigin: '',
      registrationNumber: sfdaPrefill.registrationNumber || '',
      price: sfdaPrefill.officialPrice || '',
      currency: sfdaPrefill.officialPrice ? sfdaPrefill.currency || 'SAR' : '',
      pharmacistNotes: '',
      barcode: code,
      categorySuggestion: null,
      suggestedAlternativesNote: '',
      images: [],
      fieldSources,
      fieldsNeedingReview: [],
      externalSources: sfdaPrefill.sources || [],
      sfdaPriceMeta: sfdaMeta,
      createdAt: new Date().toISOString(),
    };

    clearDrugFormDraft();
    void clearDraftImages('form');
    setEditingDrugId(null);
    setPresetCategoryId(null);
    setPresetBarcode(code);
    setPendingFallbackImages(null);
    setPendingSmartDraft({ draft, mergePolicy: 'overwrite' });
    setView('drug-form');
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCreateDrugFromLeaflet = (leaflet: OpenFdaLabelSnippet) => {
    const ar = leaflet.arabicSections || {};
    const en = leaflet.englishSections || {};
    const pick = (key: string, fallback = '') =>
      (ar[key] && ar[key].trim()) || (en[key] && en[key].trim()) || fallback;

    const extMeta = {
      origin: 'external' as const,
      sourceName: 'OpenFDA / DailyMed',
      sourceUrl: leaflet.fdaUrl,
      sourceDate: leaflet.effectiveDate,
      needsReview: false,
    };

    const indications = pick('indications', leaflet.indicationsText);
    const dosage = pick('dosage');
    const contraindications = pick('contraindications');
    const warningsAndPrecautions = [pick('boxedWarning'), pick('warnings')]
      .filter(Boolean)
      .join('\n\n');
    const adverseReactions = pick('adverseReactions');
    const mechanismOfAction = pick('pharmacology');
    const pharmacokinetics = pick('pharmacokinetics');
    const overdose = pick('overdosage');
    const pregnancy = pick('specialPopulations');

    const fieldSources: SmartDrugDraft['fieldSources'] = {};
    if (leaflet.brandName) fieldSources.brandName = extMeta;
    if (leaflet.genericName) fieldSources.genericName = extMeta;
    if (leaflet.manufacturer) fieldSources.manufacturer = extMeta;
    if (leaflet.dosageForm) fieldSources.dosageForm = extMeta;
    if (leaflet.route) fieldSources.administration = extMeta;
    if (indications) fieldSources.indications = extMeta;
    if (dosage) fieldSources.dosage = extMeta;
    if (contraindications) fieldSources.contraindications = extMeta;
    if (warningsAndPrecautions) fieldSources.warningsAndPrecautions = extMeta;
    if (adverseReactions) {
      fieldSources.sideEffects = extMeta;
      fieldSources.adverseReactions = extMeta;
    }
    if (mechanismOfAction) fieldSources.mechanismOfAction = extMeta;
    if (pharmacokinetics) fieldSources.pharmacokinetics = extMeta;
    if (overdose) fieldSources.overdose = extMeta;
    if (pregnancy) fieldSources.pregnancy = extMeta;

    const substances =
      leaflet.substances && leaflet.substances.length > 0
        ? leaflet.substances
        : leaflet.genericName
          ? [leaflet.genericName]
          : [];

    const draft: SmartDrugDraft = {
      id: generateId(),
      recognitionMode: 'barcode',
      confidence: 'high',
      confidenceScore: 90,
      confidenceReason: 'مستورد مباشرة من النشرة الدوائية الرسمية لـ U.S. FDA / DailyMed.',
      brandName: leaflet.brandName || '',
      genericName: leaflet.genericName || '',
      ingredients: substances.map((name) => ({ name, strength: '' })),
      fullComposition: substances.join(' + '),
      excipients: '',
      packSize: '',
      dosageForm: leaflet.dosageForm || '',
      strength: '',
      dosage,
      adultDose: '',
      pediatricDose: '',
      weightBasedDose: '',
      geriatricDose: '',
      renalDose: '',
      hepaticDose: '',
      dosingFrequency: '',
      treatmentDuration: '',
      maxDose: '',
      administration: leaflet.route || '',
      administrationInstructions: '',
      overdoseManagement: overdose,
      mechanismOfAction,
      pharmacodynamics: '',
      pharmacokinetics,
      indications,
      contraindications,
      warningsAndPrecautions,
      sideEffects: adverseReactions,
      adverseReactions,
      pregnancy,
      lactation: '',
      pediatricUse: '',
      geriatricUse: '',
      renalImpairment: '',
      hepaticImpairment: '',
      overdose,
      monitoringParameters: '',
      interactions: [],
      manufacturer: leaflet.manufacturer || '',
      marketingCompany: '',
      countryOfOrigin: '',
      registrationNumber: '',
      price: '',
      currency: '',
      pharmacistNotes: '',
      barcode: '',
      categorySuggestion: null,
      suggestedAlternativesNote: '',
      images: [],
      fieldSources,
      fieldsNeedingReview: [],
      externalSources: [
        {
          sourceName: 'DailyMed / U.S. FDA Label',
          sourceType: 'DailyMed',
          publicationTitle: `${leaflet.brandName || leaflet.genericName} (${leaflet.genericName})`,
          url: leaflet.fdaUrl,
          publishedDate: leaflet.effectiveDate,
          supportedSections: Object.keys(en).filter((k) => Boolean(en[k])),
        },
      ],
      englishSections: en,
      createdAt: new Date().toISOString(),
    };

    clearDrugFormDraft();
    void clearDraftImages('form');
    setEditingDrugId(null);
    setPresetCategoryId(null);
    setPresetBarcode(null);
    setPendingFallbackImages(null);
    setPendingSmartDraft({ draft, mergePolicy: 'overwrite' });
    setView('drug-form');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleToggleTheme = () => {
    const nextDark = !isDark;
    setIsDark(nextDark);
    void saveSyncedSettings({
      theme: nextDark ? 'dark' : 'light',
      compareIds,
    });
  };

  const handleToggleFavorite = async (drugId: string) => {
    await toggleFavorite(drugId);
    await refreshData();
  };

  const handleToggleMarketAvailability = async (drugId: string) => {
    await toggleDrugMarketAvailability(drugId);
    await refreshData();
  };

  const handleBulkSetMarketAvailability = async (drugIds: string[], available: boolean) => {
    await setDrugsMarketAvailabilityBulk(drugIds, available);
    await refreshData();
  };

  const handleToggleCompare = (drugId: string) => {
    setCompareIds((prev) => {
      const next = prev.includes(drugId)
        ? prev.filter((id) => id !== drugId)
        : [...prev, drugId];
      void saveSyncedSettings({
        theme: isDark ? 'dark' : 'light',
        compareIds: next,
      });
      return next;
    });
  };

  const handleClearCompare = () => {
    setCompareIds([]);
    void saveSyncedSettings({
      theme: isDark ? 'dark' : 'light',
      compareIds: [],
    });
  };

  const handleUndoClick = async () => {
    const res = await performUndo();
    if (!res.performed) return;
    if (res.kind === 'db') {
      await refreshData();
    }
    setUndoToast(`تم التراجع خطوة للخلف: ${res.label}`);
  };

  const handleRedoClick = async () => {
    const res = await performRedo();
    if (!res.performed) return;
    if (res.kind === 'db') {
      await refreshData();
    }
    setUndoToast(`تمت الإعادة: ${res.label}`);
  };

  // Global live search suggestions
  const searchSuggestions = useMemo(() => {
    const q = normalizeText(globalQuery);
    if (!q) return { drugs: [] as DrugFull[], categories: [] as typeof snapshot.categories };

    const matchedDrugs = sortDrugsMarketAvailableFirst(
      snapshot.drugs.filter((d) => {
        const catNames = getCategoryPath(d.categoryId, snapshot.categories)
          .map((c) => `${c.nameAr} ${c.nameEn}`)
          .join(' ');
        const ings = d.ingredients.map((i) => i.name).join(' ');
        const extraBarcodes = (d.barcodes || []).map((b) => b.code).join(' ');
        const hay = `${d.brandName} ${d.genericName} ${ings} ${d.manufacturer} ${catNames} ${stripRichTextFormatting(d.indications)} ${d.barcode} ${extraBarcodes}`;
        return matchesBilingualQuery(hay, globalQuery);
      })
    ).slice(0, 6);

    const matchedCats = snapshot.categories
      .filter((c) => matchesBilingualQuery(`${c.nameAr} ${c.nameEn}`, globalQuery))
      .slice(0, 4);

    return { drugs: matchedDrugs, categories: matchedCats };
  }, [globalQuery, snapshot.drugs, snapshot.categories]);

  const activeDrug = useMemo(
    () => snapshot.drugs.find((d) => d.id === activeDrugId) || null,
    [snapshot.drugs, activeDrugId]
  );

  const sheetDrug = useMemo(
    () => snapshot.drugs.find((d) => d.id === sheetDrugId) || null,
    [snapshot.drugs, sheetDrugId]
  );

  const editingDrug = useMemo(
    () => snapshot.drugs.find((d) => d.id === editingDrugId) || null,
    [snapshot.drugs, editingDrugId]
  );

  const todayLocalDate = formatLocalDeviceTimestamps().saleDateLocal;
  const activeEmergencySaleIds = useMemo(
    () =>
      new Set(
        snapshot.emergencySales
          .filter((s) => s.status !== 'deleted')
          .map((s) => s.id)
      ),
    [snapshot.emergencySales]
  );
  const emergencyTodayCount = useMemo(
    () =>
      snapshot.emergencySales.filter(
        (s) => s.status !== 'deleted' && s.saleDateLocal === todayLocalDate
      ).length,
    [snapshot.emergencySales, todayLocalDate]
  );
  const emergencyPendingCount = useMemo(
    () =>
      snapshot.emergencySaleItems.filter(
        (item) =>
          activeEmergencySaleIds.has(item.saleId) && item.titanStatus === 'pending'
      ).length,
    [snapshot.emergencySaleItems, activeEmergencySaleIds]
  );

  const navItems: Array<{
    id: AppView;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    { id: 'home', label: 'الرئيسية', icon: <Home className="w-4 h-4" /> },
    {
      id: 'general-pharmacology',
      label: 'المقدمة (General Pharmacology)',
      icon: <GraduationCap className="w-4 h-4" />,
      badge: snapshot.gpTopics.length || undefined,
    },
    {
      id: 'categories',
      label: 'التصنيفات الدوائية',
      icon: <FolderTree className="w-4 h-4" />,
      badge: snapshot.categories.length || undefined,
    },
    {
      id: 'drugs',
      label: 'الأدوية والبحث',
      icon: <Pill className="w-4 h-4" />,
      badge: snapshot.drugs.length || undefined,
    },
    {
      id: 'interactions',
      label: 'فاحص التداخلات',
      icon: <ShieldAlert className="w-4 h-4" />,
      badge: snapshot.interactionRules.length || undefined,
    },
    {
      id: 'alternatives',
      label: 'البدائل',
      icon: <Repeat className="w-4 h-4" />,
      badge: snapshot.alternatives.length || undefined,
    },
    {
      id: 'compare',
      label: 'مقارنة الأدوية',
      icon: <GitCompareArrows className="w-4 h-4" />,
      badge: compareIds.length || undefined,
    },
    {
      id: 'expiry',
      label: 'الصلاحيات والتشغيلات',
      icon: <CalendarClock className="w-4 h-4" />,
      badge: snapshot.batches.filter((b) => b.status === 'active').length || undefined,
    },
    { id: 'dashboard', label: 'لوحة الإحصائيات', icon: <BarChart3 className="w-4 h-4" /> },
    {
      id: 'notes',
      label: 'دفتر الملاحظات',
      icon: <NotebookPen className="w-4 h-4" />,
      badge: snapshot.notes.length || undefined,
    },
    {
      id: 'favorites',
      label: 'المفضلة',
      icon: <Heart className="w-4 h-4" />,
      badge: snapshot.favorites.length || undefined,
    },
    {
      id: 'history',
      label: 'سجل التعديلات',
      icon: <History className="w-4 h-4" />,
    },
    {
      id: 'references',
      label: 'المراجع الطبية',
      icon: <BookOpen className="w-4 h-4" />,
      badge: snapshot.references.length || undefined,
    },
    {
      id: 'emergency-pos',
      label: 'تسجيل المبيعات وقت الطوارئ',
      icon: <BarcodeCartIcon className="w-4 h-4" />,
      badge: emergencyTodayCount || undefined,
    },
    {
      id: 'emergency-sales-log',
      label: 'سجل مبيعات وقت الطوارئ',
      icon: <ClipboardList className="w-4 h-4" />,
      badge: emergencyPendingCount || undefined,
    },
    {
      id: 'backup',
      label: 'النسخ الاحتياطي',
      icon: <DatabaseBackup className="w-4 h-4" />,
    },
  ];

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      <div className="px-5 py-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
        <button
          type="button"
          onClick={() => {
            setView('home');
            setMobileMenuOpen(false);
          }}
          className="text-right focus:outline-none"
        >
          <BrandLogo />
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          aria-label="إغلاق القائمة"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {navItems.map((item) => {
          const isActive =
            view === item.id ||
            (item.id === 'drugs' && (view === 'drug-detail' || view === 'drug-form'));
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setContextDrugId(null);
                setView(item.id);
                setMobileMenuOpen(false);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 font-semibold'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
              }`}
            >
              <span className="flex items-start gap-2.5 min-w-0 flex-1">
                <span
                  className={`mt-0.5 shrink-0 ${
                    isActive ? 'text-sky-600 dark:text-sky-400' : 'text-slate-400'
                  }`}
                >
                  {item.icon}
                </span>
                <span className="text-right leading-snug whitespace-normal break-words">
                  {item.label}
                </span>
              </span>
              {item.badge !== undefined && (
                <span className="text-xs font-mono tabular-nums text-slate-400 dark:text-slate-500 shrink-0">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2">
        <button
          type="button"
          onClick={() => {
            setScannerOpen(true);
            setMobileMenuOpen(false);
          }}
          className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-emerald-600/30 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/80 dark:hover:bg-emerald-900/40 text-xs font-semibold"
        >
          <Barcode className="w-4 h-4" />
          <span>فتح ماسح الباركود</span>
        </button>

        {!isInstalled && (
          <button
            type="button"
            onClick={() => {
              if (isInstallable) {
                void install();
              } else {
                setShowInstallGuide(true);
              }
            }}
            className="w-full flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
          >
            <Download className="w-3.5 h-3.5" />
            <span>تثبيت التطبيق على الهاتف</span>
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      <div className="app-shell-root min-h-screen w-full max-w-full overflow-x-clip flex bg-slate-50 dark:bg-[#090E17] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:block w-72 shrink-0 bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-white dark:bg-slate-900 h-full shadow-2xl z-10">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className={`flex-1 min-w-0 flex flex-col ${sheetDrug ? 'no-print' : ''}`}>
        {/* Top Bar */}
        <header className="no-print sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800 px-2.5 sm:px-6 py-2.5 sm:py-3">
          <div className="max-w-7xl mx-auto flex flex-wrap sm:flex-nowrap items-center justify-between gap-x-1.5 gap-y-2.5 sm:gap-5">
            {/* Mobile Menu + Logo */}
            <div className="flex items-center gap-1.5 lg:hidden shrink-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="w-8 h-9 sm:w-9 flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 shrink-0"
                aria-label="القائمة"
              >
                <Menu className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>
              <BrandLogo compact />
            </div>

            {/* Global Instant Search */}
            <div
              ref={searchBoxRef}
              className="relative order-last basis-full sm:order-none sm:basis-auto sm:flex-1 min-w-0 max-w-2xl"
            >
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setFilters({ ...DEFAULT_FILTERS, query: globalQuery });
                  setSearchFocused(false);
                  setView('drugs');
                }}
                className="relative flex items-center"
              >
                <Search className="w-4 h-4 text-slate-400 absolute right-3.5 pointer-events-none" />
                <input
                  type="text"
                  value={globalQuery}
                  onFocus={() => setSearchFocused(true)}
                  onChange={(e) => {
                    setGlobalQuery(e.target.value);
                    setSearchFocused(true);
                  }}
                  placeholder="بحث شامل: الاسم العلمي، التجاري، المادة الفعالة، الشركة..."
                  className="w-full pr-10 pl-28 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
                <div className="absolute left-1.5 flex items-center gap-0.5">
                  {globalQuery && (
                    <button
                      type="button"
                      onClick={() => setGlobalQuery('')}
                      className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      title="مسح البحث"
                      aria-label="مسح البحث"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <VoiceSearchButton
                    onTranscript={(text) => {
                      setGlobalQuery(text);
                      setSearchFocused(true);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setScannerOpen(true)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-sky-600 dark:hover:text-sky-400"
                    title="البحث بالباركود"
                    aria-label="البحث بالباركود"
                  >
                    <Barcode className="w-4 h-4" />
                  </button>
                </div>
              </form>

              {/* Autocomplete Dropdown */}
              {searchFocused &&
                globalQuery.trim().length > 0 &&
                (searchSuggestions.drugs.length > 0 || searchSuggestions.categories.length > 0) && (
                  <div className="absolute top-full right-0 left-0 mt-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl overflow-y-auto max-h-[70vh] z-40">
                    {searchSuggestions.categories.length > 0 && (
                      <div className="p-2 border-b border-slate-100 dark:border-slate-800">
                        <div className="px-2 py-1 text-[11px] font-semibold text-slate-400">
                          التصنيفات المطابقة
                        </div>
                        {searchSuggestions.categories.map((cat) => (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => {
                              setSelectedCategoryId(cat.id);
                              setView('categories');
                              setSearchFocused(false);
                            }}
                            className="w-full text-right px-3 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-sky-700 dark:text-sky-400 flex flex-col sm:flex-row sm:items-start justify-between gap-1 sm:gap-3"
                          >
                            <span
                              dir="auto"
                              className="min-w-0 flex-1 leading-snug whitespace-normal break-words [overflow-wrap:anywhere] text-right"
                            >
                              {cat.nameAr}
                            </span>
                            {cat.nameEn && (
                              <span
                                dir="ltr"
                                className="text-slate-400 text-[11px] sm:text-xs leading-snug whitespace-normal break-words [overflow-wrap:anywhere] text-right sm:text-left sm:max-w-[45%]"
                              >
                                {cat.nameEn}
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}

                    {searchSuggestions.drugs.length > 0 && (
                      <div className="p-2">
                        <div className="px-2 py-1 text-[11px] font-semibold text-slate-400">
                          الأدوية المقترحة
                        </div>
                        {searchSuggestions.drugs.map((d) => (
                          <div
                            key={d.id}
                            className="w-full px-2 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between gap-2"
                          >
                            <button
                              type="button"
                              onClick={() => openDrugDetail(d.id)}
                              className="min-w-0 flex-1 text-right px-1 py-0.5 flex items-center justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`text-xs font-semibold truncate rounded ${
                                      d.isMarketAvailable
                                        ? 'bg-yellow-200 dark:bg-yellow-400/35 text-slate-950 dark:text-yellow-100 px-1'
                                        : 'text-slate-900 dark:text-white'
                                    }`}
                                  >
                                    {d.brandName || d.genericName}
                                  </span>
                                  {d.isMarketAvailable && (
                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-yellow-100 dark:bg-yellow-500/25 border border-yellow-400 dark:border-yellow-500/60 text-amber-900 dark:text-yellow-200 text-[10px] font-bold shrink-0">
                                      <BadgeCheck className="w-3 h-3 text-amber-700 dark:text-yellow-300" />
                                      <span>متوفر</span>
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate flex flex-wrap items-center gap-1">
                                  {d.genericName && (
                                    <span
                                      className={
                                        d.isMarketAvailable
                                          ? 'bg-yellow-200 dark:bg-yellow-400/35 text-slate-950 dark:text-yellow-100 px-1 rounded font-semibold'
                                          : undefined
                                      }
                                    >
                                      {d.genericName}
                                    </span>
                                  )}
                                  {[d.strength, d.dosageForm, d.manufacturer].filter(Boolean).length > 0 && (
                                    <span>
                                      {d.genericName ? '· ' : ''}
                                      {[d.strength, d.dosageForm, d.manufacturer]
                                        .filter(Boolean)
                                        .join(' · ')}
                                    </span>
                                  )}
                                </div>
                              </div>
                              {d.price && (
                                <span className="text-xs font-mono text-emerald-700 dark:text-emerald-400 shrink-0">
                                  {d.price} {d.currency}
                                </span>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => openDrugSheet(d.id)}
                              className="p-1.5 rounded-lg border border-sky-200 dark:border-sky-800/70 bg-sky-50/80 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 hover:bg-sky-100 shrink-0"
                              title="استعراض الورقة الكاملة للدواء"
                              aria-label={`استعراض الورقة الكاملة لـ ${d.brandName || d.genericName}`}
                            >
                              <FileText className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setFilters({ ...DEFAULT_FILTERS, query: globalQuery });
                        setSearchFocused(false);
                        setView('drugs');
                      }}
                      className="w-full py-2 text-center text-xs font-semibold text-sky-700 dark:text-sky-400 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-100 dark:border-slate-800 hover:bg-sky-50 dark:hover:bg-sky-950/30"
                    >
                      عرض كل نتائج البحث عن "{globalQuery}"
                    </button>
                  </div>
                )}
            </div>

            {/* Right Actions */}
            <div className="flex items-center gap-1 sm:gap-2 shrink-0">
              {/* Persistent Top-of-Screen Multi-Step Undo / Redo Arrows */}
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={!undoUi.canUndo || undoUi.busy}
                  onClick={() => void handleUndoClick()}
                  className={`relative flex items-center justify-center gap-1 w-8 h-9 sm:w-auto sm:h-10 sm:px-2.5 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    undoUi.canUndo
                      ? 'border-amber-300 dark:border-amber-700 bg-amber-50/90 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/60 shadow-xs'
                      : 'border-slate-200 dark:border-slate-800 text-slate-300 dark:text-slate-600 cursor-not-allowed'
                  }`}
                  title={
                    undoUi.canUndo
                      ? `تراجع للخلف (${undoUi.undoCount}): ${undoUi.undoLabel}`
                      : 'لا توجد خطوات للتراجع عنها حالياً'
                  }
                  aria-label="تراجع خطوة للخلف"
                >
                  <Undo2 className="w-4 h-4 shrink-0" />
                  <span className="hidden md:inline">تراجع</span>
                  {undoUi.undoCount > 0 && (
                    <span className="max-sm:absolute max-sm:-top-1.5 max-sm:-left-1 max-sm:min-w-[16px] max-sm:h-4 max-sm:px-1 max-sm:flex max-sm:items-center max-sm:justify-center max-sm:rounded-full max-sm:text-[9px] sm:px-1 sm:py-0.5 sm:rounded bg-amber-600 text-white text-[10px] font-mono leading-none">
                      {undoUi.undoCount}
                    </span>
                  )}
                </button>

                {undoUi.canRedo && (
                  <button
                    type="button"
                    disabled={undoUi.busy}
                    onClick={() => void handleRedoClick()}
                    className="flex items-center justify-center w-8 h-9 sm:w-10 sm:h-10 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
                    title={`إعادة الخطوة (${undoUi.redoCount}): ${undoUi.redoLabel}`}
                    aria-label="إعادة الخطوة"
                  >
                    <Redo2 className="w-4 h-4" />
                  </button>
                )}
              </div>

              {!isInstalled && (
                <button
                  type="button"
                  onClick={() => {
                    if (isInstallable) {
                      void install();
                    } else {
                      setShowInstallGuide(true);
                    }
                  }}
                  className="hidden sm:flex items-center gap-1.5 h-10 px-3 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50/70 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/60 text-xs font-semibold whitespace-nowrap shrink-0"
                  title="تثبيت التطبيق على الشاشة الرئيسية"
                >
                  <Download className="w-4 h-4" />
                  <span>تثبيت</span>
                </button>
              )}

              {/* Dedicated Cloud Sync Button (Mobile + Desktop) */}
              <button
                type="button"
                onClick={() => setSyncModalOpen(true)}
                className={`relative flex items-center justify-center gap-1.5 w-8 h-9 sm:w-auto sm:h-10 sm:px-3 rounded-xl border text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  syncStats.state === 'synced'
                    ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50'
                    : syncStats.state === 'syncing'
                      ? 'border-sky-300 dark:border-sky-700 bg-sky-50/80 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300'
                      : syncStats.state === 'error'
                        ? 'border-rose-300 dark:border-rose-700 bg-rose-50/80 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/50'
                        : 'border-amber-300 dark:border-amber-700 bg-amber-50/80 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50'
                }`}
                title="حالة المزامنة السحابية بين الجوال والكمبيوتر"
                aria-label="حالة المزامنة السحابية"
              >
                {syncStats.state === 'synced' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
                {syncStats.state === 'syncing' && <RefreshCw className="w-4 h-4 shrink-0 animate-spin" />}
                {syncStats.state === 'error' && <AlertTriangle className="w-4 h-4 shrink-0" />}
                {syncStats.state === 'pending' && <CloudUpload className="w-4 h-4 shrink-0" />}
                <span className="hidden sm:inline">المزامنة</span>
                {(syncStats.pendingCount > 0 || syncStats.conflictsCount > 0) &&
                  syncStats.state !== 'syncing' && (
                    <span className="max-sm:absolute max-sm:-top-1.5 max-sm:-left-1 max-sm:min-w-[16px] max-sm:h-4 max-sm:px-1 max-sm:flex max-sm:items-center max-sm:justify-center max-sm:rounded-full max-sm:text-[9px] sm:px-1.5 sm:py-0.5 sm:rounded-md bg-amber-600 text-white text-[10px] font-mono leading-none">
                      {syncStats.pendingCount + syncStats.conflictsCount}
                    </span>
                  )}
              </button>

              <button
                type="button"
                onClick={handleToggleTheme}
                className="flex items-center justify-center w-8 h-9 sm:w-10 sm:h-10 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
                title={isDark ? 'التبديل للوضع النهاري' : 'التبديل للوضع الليلي'}
                aria-label="تبديل المظهر"
              >
                {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={() => openSmartEntryModal(false)}
                className="flex items-center justify-center gap-1.5 w-8 h-9 sm:w-auto sm:h-10 sm:px-3 rounded-xl border border-indigo-300 dark:border-indigo-700 bg-indigo-50/80 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0"
                title="الإدخال الذكي بالذكاء الاصطناعي"
                aria-label="الإدخال الذكي بالذكاء الاصطناعي"
              >
                <Sparkles className="w-4 h-4 shrink-0" />
                <span className="hidden xl:inline">الإدخال الذكي بالذكاء الاصطناعي</span>
                <span className="hidden sm:inline xl:hidden">إدخال ذكي</span>
              </button>

              <button
                type="button"
                onClick={() => openDrugForm()}
                className="flex items-center justify-center gap-1 sm:gap-1.5 h-9 sm:h-10 px-2 sm:px-3.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">إضافة دواء</span>
                <span className="sm:hidden">دواء</span>
              </button>
            </div>
          </div>
          {undoToast && (
            <div
              role="status"
              aria-live="polite"
              className="max-w-7xl mx-auto mt-2 px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs font-semibold flex items-center justify-between gap-2"
            >
              <span className="flex items-center gap-1.5">
                <Undo2 className="w-3.5 h-3.5 shrink-0" />
                <span>{undoToast}</span>
              </span>
              <button
                type="button"
                onClick={() => setUndoToast(null)}
                className="p-0.5 rounded hover:bg-amber-200/50 dark:hover:bg-amber-900"
                aria-label="إغلاق"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {loading ? (
            <div className="py-20 text-center text-sm text-slate-500 dark:text-slate-400">
              جاري تحميل الموسوعة الدوائية...
            </div>
          ) : loadError ? (
            <div className="my-10 max-w-md mx-auto rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-white dark:bg-slate-900 p-6 text-center space-y-3 shadow-sm">
              <AlertTriangle className="w-8 h-8 text-rose-600 mx-auto" />
              <div className="text-base font-bold text-slate-900 dark:text-white">
                تعذر تحميل قاعدة البيانات المحلية
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {loadError}
              </p>
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  setLoadError(null);
                  void refreshData();
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
              >
                <RefreshCw className="w-4 h-4" />
                <span>إعادة المحاولة</span>
              </button>
            </div>
          ) : (
            <LazyViewErrorBoundary key={view} onGoHome={() => setView('home')}>
              <Suspense
                fallback={
                  <SuspenseFallbackWithWatchdog onGoHome={() => setView('home')} />
                }
              >
              {view === 'home' && (
                <HomeView
                  categories={snapshot.categories}
                  drugs={snapshot.drugs}
                  recentlyViewed={snapshot.recentlyViewed}
                  compareIds={compareIds}
                  onAddCategory={() =>
                    setCategoryModal({ mode: 'create', parentId: null, levelMode: 'main' })
                  }
                  onAddDrug={() => openDrugForm()}
                  onOpenSmartEntry={() => openSmartEntryModal(false)}
                  onOpenScanner={() => setScannerOpen(true)}
                  onOpenBackup={() => setView('backup')}
                  onOpenCategories={(catId) => {
                    setSelectedCategoryId(catId || null);
                    setView('categories');
                  }}
                  onOpenDrugsSearch={(q) => {
                    setFilters({ ...DEFAULT_FILTERS, query: q || '' });
                    setView('drugs');
                  }}
                  onOpenDrugDetail={openDrugDetail}
                  onOpenFullSheet={openDrugSheet}
                  onOpenFavorites={() => setView('favorites')}
                  onOpenDashboard={() => setView('dashboard')}
                  onOpenAlternatives={() => {
                    setContextDrugId(null);
                    setView('alternatives');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  onOpenInteractions={() => {
                    setContextDrugId(null);
                    setView('interactions');
                  }}
                  onOpenExpiry={() => {
                    setContextDrugId(null);
                    setView('expiry');
                  }}
                  onOpenReferences={() => {
                    setContextDrugId(null);
                    setView('references');
                  }}
                  onToggleFavorite={handleToggleFavorite}
                  onToggleCompare={handleToggleCompare}
                  onToggleMarketAvailable={handleToggleMarketAvailability}
                  onOpenEmergencyPos={() => {
                    setContextDrugId(null);
                    setView('emergency-pos');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  onOpenEmergencySalesLog={() => {
                    setContextDrugId(null);
                    setView('emergency-sales-log');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  emergencyTodayCount={emergencyTodayCount}
                  emergencyPendingCount={emergencyPendingCount}
                />
              )}

              {view === 'general-pharmacology' && (
                <GeneralPharmacologyView
                  sections={snapshot.gpSections}
                  topics={snapshot.gpTopics}
                  attachments={snapshot.gpAttachments}
                  onDataChanged={refreshData}
                />
              )}

              {view === 'dashboard' && (
                <DashboardView
                  categories={snapshot.categories}
                  drugs={snapshot.drugs}
                  alternatives={snapshot.alternatives}
                  favorites={snapshot.favorites}
                  batches={snapshot.batches}
                  references={snapshot.references}
                  interactionRules={snapshot.interactionRules}
                  notes={snapshot.notes}
                  onNavigate={(targetView) => {
                    setContextDrugId(null);
                    setView(targetView);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  onOpenDrug={openDrugDetail}
                  onOpenFullSheet={openDrugSheet}
                  onEditDrug={(id) => openDrugForm({ drugId: id })}
                  onExportBackup={async () => {
                    const { downloadJsonBackup, exportDatabaseBackup } = await import('./db/backup');
                    const backup = await exportDatabaseBackup();
                    downloadJsonBackup(backup);
                  }}
                />
              )}

              {view === 'categories' && (
                <CategoriesView
                  categories={snapshot.categories}
                  drugs={snapshot.drugs}
                  selectedCategoryId={selectedCategoryId}
                  compareIds={compareIds}
                  onSelectCategory={setSelectedCategoryId}
                  onCreateCategory={(parentId, levelMode) =>
                    setCategoryModal({ mode: 'create', parentId, levelMode })
                  }
                  onEditCategory={(category) => setCategoryModal({ mode: 'edit', category })}
                  onMoveCategory={(category) => setCategoryModal({ mode: 'move', category })}
                  onDeleteCategory={(category) => setCategoryModal({ mode: 'delete', category })}
                  onReorderCategory={async (categoryId, direction) => {
                    const changed = await reorderCategorySibling(categoryId, direction);
                    if (changed) {
                      await refreshData();
                    }
                  }}
                  onAddDrugInCategory={(catId) => openDrugForm({ categoryId: catId })}
                  onOpenDrug={openDrugDetail}
                  onOpenFullSheet={openDrugSheet}
                  onToggleFavorite={handleToggleFavorite}
                  onToggleCompare={handleToggleCompare}
                  onToggleMarketAvailable={handleToggleMarketAvailability}
                />
              )}

              {view === 'drugs' && (
                <DrugsSearchView
                  categories={snapshot.categories}
                  drugs={snapshot.drugs}
                  alternatives={snapshot.alternatives}
                  filters={filters}
                  compareIds={compareIds}
                  onChangeFilters={setFilters}
                  onResetFilters={() => setFilters(DEFAULT_FILTERS)}
                  onAddDrug={() => openDrugForm()}
                  onOpenSmartEntry={() => openSmartEntryModal(false)}
                  onOpenDrug={openDrugDetail}
                  onOpenFullSheet={openDrugSheet}
                  onToggleFavorite={handleToggleFavorite}
                  onToggleCompare={handleToggleCompare}
                  onToggleMarketAvailable={handleToggleMarketAvailability}
                  onBulkSetMarketAvailable={handleBulkSetMarketAvailability}
                  onDataChanged={refreshData}
                />
              )}

              {view === 'alternatives' && (
                <AlternativesView
                  drugs={snapshot.drugs}
                  categories={snapshot.categories}
                  alternatives={snapshot.alternatives}
                  compareIds={compareIds}
                  initialDrugId={contextDrugId}
                  onOpenDrug={openDrugDetail}
                  onOpenFullSheet={openDrugSheet}
                  onToggleCompare={handleToggleCompare}
                  onDataChanged={refreshData}
                />
              )}

              {view === 'drug-form' && (
                <DrugFormView
                  categories={snapshot.categories}
                  allDrugs={snapshot.drugs}
                  allAlternatives={snapshot.alternatives}
                  editingDrug={editingDrug}
                  presetCategoryId={presetCategoryId}
                  presetBarcode={presetBarcode}
                  smartDraft={pendingSmartDraft}
                  fallbackImages={pendingFallbackImages}
                  onClearSmartDraft={() => {
                    setPendingSmartDraft(null);
                    setPendingFallbackImages(null);
                  }}
                  onOpenSmartEntry={(hasManual) => openSmartEntryModal(hasManual)}
                  onDataChanged={refreshData}
                  onSaved={async (savedId) => {
                    setPendingSmartDraft(null);
                    setPendingFallbackImages(null);
                    await refreshData();
                    await openDrugDetail(savedId);
                  }}
                  onOpenExistingDrug={openDrugDetail}
                  onCancel={() => {
                    setPendingSmartDraft(null);
                    setPendingFallbackImages(null);
                    if (editingDrugId) setView('drug-detail');
                    else setView('home');
                  }}
                />
              )}

              {view === 'drug-detail' && activeDrug && (
                <DrugDetailView
                  drug={activeDrug}
                  categories={snapshot.categories}
                  allDrugs={snapshot.drugs}
                  allAlternatives={snapshot.alternatives}
                  notes={snapshot.notes}
                  history={snapshot.changeHistory}
                  batches={snapshot.batches}
                  references={snapshot.references}
                  isCompared={compareIds.includes(activeDrug.id)}
                  onBack={() => setView('drugs')}
                  onEdit={(id) => openDrugForm({ drugId: id })}
                  onOpenDrug={openDrugDetail}
                  onOpenFullSheet={openDrugSheet}
                  onCreateDrugWithBarcode={(code) => openDrugForm({ barcode: code })}
                  onOpenCategory={(catId) => {
                    setSelectedCategoryId(catId);
                    setView('categories');
                  }}
                  onToggleFavorite={handleToggleFavorite}
                  onToggleCompare={handleToggleCompare}
                  onToggleMarketAvailable={handleToggleMarketAvailability}
                  onOpenAlternatives={(id) => {
                    setContextDrugId(id);
                    setView('alternatives');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  onCheckInteractions={(id) => {
                    setContextDrugId(id);
                    setView('interactions');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  onOpenExpiry={(id) => {
                    setContextDrugId(id);
                    setView('expiry');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  onOpenReferences={(id) => {
                    setContextDrugId(id);
                    setView('references');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  onDataChanged={refreshData}
                />
              )}

              {view === 'interactions' && (
                <InteractionCheckerView
                  drugs={snapshot.drugs}
                  interactionRules={snapshot.interactionRules}
                  initialDrugId={contextDrugId}
                  onOpenDrug={openDrugDetail}
                  onDataChanged={refreshData}
                />
              )}

              {view === 'expiry' && (
                <ExpiryBatchView
                  drugs={snapshot.drugs}
                  batches={snapshot.batches}
                  initialDrugId={contextDrugId}
                  onOpenDrug={openDrugDetail}
                  onDataChanged={refreshData}
                />
              )}

              {view === 'references' && (
                <ReferencesView
                  drugs={snapshot.drugs}
                  references={snapshot.references}
                  initialDrugId={contextDrugId}
                  onOpenDrug={openDrugDetail}
                  onCreateDrugFromLeaflet={handleCreateDrugFromLeaflet}
                  onDataChanged={refreshData}
                />
              )}

              {view === 'favorites' && (
                <FavoritesView
                  drugs={snapshot.drugs}
                  categories={snapshot.categories}
                  compareIds={compareIds}
                  onOpenDrug={openDrugDetail}
                  onOpenFullSheet={openDrugSheet}
                  onToggleFavorite={handleToggleFavorite}
                  onToggleCompare={handleToggleCompare}
                  onToggleMarketAvailable={handleToggleMarketAvailability}
                  onBrowseDrugs={() => setView('drugs')}
                />
              )}

              {view === 'compare' && (
                <CompareView
                  drugs={snapshot.drugs}
                  categories={snapshot.categories}
                  alternatives={snapshot.alternatives}
                  compareIds={compareIds}
                  onToggleCompare={handleToggleCompare}
                  onClearCompare={handleClearCompare}
                  onOpenDrug={openDrugDetail}
                />
              )}

              {view === 'notes' && (
                <NotesView
                  notes={snapshot.notes}
                  noteAttachments={snapshot.noteAttachments}
                  drugs={snapshot.drugs}
                  onOpenDrug={openDrugDetail}
                  onDataChanged={refreshData}
                />
              )}

              {view === 'history' && (
                <HistoryView
                  history={snapshot.changeHistory}
                  onOpenDrug={openDrugDetail}
                  onDataChanged={refreshData}
                />
              )}

              {view === 'backup' && (
                <BackupView
                  categories={snapshot.categories}
                  drugs={snapshot.drugs}
                  onDataChanged={refreshData}
                />
              )}

              {view === 'emergency-pos' && (
                <EmergencyPosView
                  drugs={snapshot.drugs}
                  catalogItems={snapshot.emergencyCatalogItems}
                  todaySalesCount={emergencyTodayCount}
                  pendingTitanCount={emergencyPendingCount}
                  actorName={syncStats.userEmail || 'الصيدلي المحلي'}
                  actorUid={syncStats.userUid || undefined}
                  isOnline={isOnline}
                  onDataChanged={refreshData}
                  onOpenSalesLog={() => {
                    setView('emergency-sales-log');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  onOpenDrugDetail={openDrugDetail}
                />
              )}

              {view === 'emergency-sales-log' && (
                <EmergencySalesLogView
                  sales={snapshot.emergencySales}
                  items={snapshot.emergencySaleItems}
                  catalogItems={snapshot.emergencyCatalogItems}
                  audits={snapshot.emergencySaleAudits}
                  drugs={snapshot.drugs}
                  actorName={syncStats.userEmail || 'الصيدلي المحلي'}
                  actorUid={syncStats.userUid || undefined}
                  onDataChanged={refreshData}
                  onOpenPos={() => {
                    setView('emergency-pos');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  onOpenDrugDetail={openDrugDetail}
                  onCreateDrugWithBarcode={(code) => openDrugForm({ barcode: code })}
                />
              )}
            </Suspense>
            </LazyViewErrorBoundary>
          )}
        </main>
      </div>

      {/* PWA Auto-Update Notification */}
      {pwaUpdate.status !== 'idle' && (
        <div
          role="status"
          aria-live="polite"
          className={`no-print fixed bottom-4 right-4 z-50 flex items-center gap-3 rounded-xl px-4 py-3 text-xs font-semibold shadow-xl border max-w-sm ${
            pwaUpdate.status === 'applying'
              ? 'bg-emerald-700 text-white border-emerald-500'
              : pwaUpdate.status === 'ready'
                ? 'bg-slate-900 text-white border-sky-500'
                : 'bg-sky-700 text-white border-sky-500'
          }`}
        >
          <RefreshCw
            className={`w-4 h-4 shrink-0 ${pwaUpdate.status === 'ready' ? '' : 'animate-spin'}`}
          />
          <div className="space-y-0.5 flex-1 min-w-0">
            <div className="font-bold">
              {pwaUpdate.status === 'downloading'
                ? 'جاري تنزيل تحديث جديد للتطبيق'
                : pwaUpdate.status === 'ready'
                  ? 'يتوفر تحديث جاهز للتطبيق'
                  : 'جاري تطبيق التحديث الجديد'}
            </div>
            <div className="text-[11px] opacity-90">{pwaUpdate.message}</div>
          </div>
          {pwaUpdate.status === 'ready' && (
            <button
              type="button"
              onClick={() => applyDeferredPwaUpdate()}
              className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-bold shrink-0"
            >
              تحديث الآن
            </button>
          )}
        </div>
      )}

      {/* Offline Banner */}
      {!isOnline && (
        <div className="no-print fixed bottom-4 left-4 z-40 flex items-center gap-2 rounded-xl bg-amber-600 text-white px-3.5 py-2 text-xs font-semibold shadow-lg">
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>
            وضع عدم الاتصال — حفظ وبحث محلي
            {syncStats.pendingCount > 0 ? ` (${syncStats.pendingCount} بانتظار المزامنة)` : ''}
          </span>
        </div>
      )}

      {/* Modals */}
      {syncModalOpen && (
        <LazyModalBoundary onClose={() => setSyncModalOpen(false)}>
          <Suspense fallback={<ModalLoadingFallback onClose={() => setSyncModalOpen(false)} />}>
            <SyncStatusModal
              open={syncModalOpen}
              stats={syncStats}
              onClose={() => setSyncModalOpen(false)}
            />
          </Suspense>
        </LazyModalBoundary>
      )}

      {categoryModal && (
        <LazyModalBoundary onClose={() => setCategoryModal(null)}>
          <Suspense fallback={<ModalLoadingFallback onClose={() => setCategoryModal(null)} />}>
            <CategoryModal
              state={categoryModal}
              categories={snapshot.categories}
              drugs={snapshot.drugs}
              onClose={() => setCategoryModal(null)}
              onSuccess={refreshData}
            />
          </Suspense>
        </LazyModalBoundary>
      )}

      {scannerOpen && (
        <LazyModalBoundary onClose={() => setScannerOpen(false)}>
          <Suspense fallback={<ModalLoadingFallback onClose={() => setScannerOpen(false)} />}>
            <BarcodeScannerModal
              open={scannerOpen}
              mode="lookup"
              drugs={snapshot.drugs}
              onClose={() => setScannerOpen(false)}
              onSelectDrug={openDrugDetail}
              onCreateDrugWithBarcode={handleCreateDrugFromBarcodeWithPrefill}
              onOpenSmartEntryWithBarcode={(code) => {
                setScannerOpen(false);
                openSmartEntryModal(false, code);
              }}
              onDataChanged={refreshData}
            />
          </Suspense>
        </LazyModalBoundary>
      )}

      {smartEntryOpen && (
        <LazyModalBoundary
          onClose={() => {
            setSmartEntryInitialBarcode(null);
            setSmartEntryOpen(false);
          }}
        >
          <Suspense
            fallback={
              <ModalLoadingFallback
                onClose={() => {
                  setSmartEntryInitialBarcode(null);
                  setSmartEntryOpen(false);
                }}
              />
            }
          >
            <SmartDrugEntryModal
              open={smartEntryOpen}
              drugs={snapshot.drugs}
              categories={snapshot.categories}
              hasExistingManualInput={view === 'drug-form' && smartEntryHasManualInput}
              initialBarcode={smartEntryInitialBarcode}
              onClose={() => {
                clearSmartEntryDraft();
                void clearDraftImages('smart');
                setSmartEntryInitialBarcode(null);
                setSmartEntryOpen(false);
              }}
              onApplyDraft={(payload) => {
                clearSmartEntryDraft();
                void clearDraftImages('smart');
                setPendingFallbackImages(null);
                setPendingSmartDraft(payload);
                if (view !== 'drug-form') {
                  clearDrugFormDraft();
                  void clearDraftImages('form');
                  setEditingDrugId(null);
                  setPresetCategoryId(null);
                  setPresetBarcode(payload.draft.barcode || null);
                  setView('drug-form');
                }
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onOpenExistingDrug={openDrugDetail}
              onDataChanged={refreshData}
              onFallbackManual={(opts) => {
                clearSmartEntryDraft();
                void clearDraftImages('smart');
                setPendingSmartDraft(null);
                setPendingFallbackImages(opts?.images || null);
                if (view !== 'drug-form') {
                  clearDrugFormDraft();
                  void clearDraftImages('form');
                  setEditingDrugId(null);
                  setPresetCategoryId(null);
                  setPresetBarcode(opts?.barcode || null);
                  setView('drug-form');
                } else if (opts?.barcode) {
                  setPresetBarcode(opts.barcode);
                }
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          </Suspense>
        </LazyModalBoundary>
      )}

      {showInstallGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowInstallGuide(false);
          }}
        >
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-3 shadow-xl">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {isIOS ? 'تثبيت التطبيق على iPhone / iPad' : 'تثبيت التطبيق على هاتف Android'}
            </h3>
            {isIOS ? (
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                1. افتح التطبيق في متصفح <strong>Safari</strong>.
                <br />
                2. اضغط على زر <strong>المشاركة (Share)</strong> في شريط المتصفح.
                <br />
                3. اختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.
              </p>
            ) : (
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                1. افتح الرابط عبر متصفح <strong>Google Chrome</strong> على هاتف Android.
                <br />
                2. اضغط على أيقونة القائمة <strong>(⋮)</strong> في أعلى المتصفح.
                <br />
                3. اختر <strong>تثبيت التطبيق (Install App)</strong> أو{' '}
                <strong>الإضافة إلى الشاشة الرئيسية (Add to Home screen)</strong>.
              </p>
            )}
            <button
              type="button"
              onClick={() => setShowInstallGuide(false)}
              className="w-full py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold"
            >
              حسناً
            </button>
          </div>
        </div>
      )}

      {sheetDrug && (
        <LazyModalBoundary onClose={() => setSheetDrugId(null)}>
          <Suspense fallback={<ModalLoadingFallback onClose={() => setSheetDrugId(null)} />}>
            <DrugFullSheetView
              drug={sheetDrug}
              categories={snapshot.categories}
              allDrugs={snapshot.drugs}
              allAlternatives={snapshot.alternatives}
              notes={snapshot.notes}
              history={snapshot.changeHistory}
              batches={snapshot.batches}
              references={snapshot.references}
              isCompared={compareIds.includes(sheetDrug.id)}
              onClose={() => setSheetDrugId(null)}
              onEdit={(id) => {
                setSheetDrugId(null);
                openDrugForm({ drugId: id });
              }}
              onOpenFullSheet={openDrugSheet}
              onOpenDetail={openDrugDetail}
              onOpenCategory={(catId) => {
                setSheetDrugId(null);
                setSelectedCategoryId(catId);
                setView('categories');
              }}
              onToggleFavorite={handleToggleFavorite}
              onToggleCompare={handleToggleCompare}
              onToggleMarketAvailable={handleToggleMarketAvailability}
              onCheckInteractions={(id) => {
                setSheetDrugId(null);
                setContextDrugId(id);
                setView('interactions');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onDataChanged={refreshData}
            />
          </Suspense>
        </LazyModalBoundary>
      )}
      </div>
      {cardLightbox && (
        <ImageLightboxModal
          open={Boolean(cardLightbox)}
          images={cardLightbox.images}
          initialIndex={cardLightbox.initialIndex}
          onClose={() => setCardLightbox(null)}
        />
      )}
      <BarcodePrintPortal />
      <EmergencyPrintPortal />
    </>
  );
}
